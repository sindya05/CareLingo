/**
 * Local protocol shim: exposes the Anthropic Messages API on localhost and forwards
 * to the ILMU AI OpenAI-compatible endpoint — INCLUDING tool definitions and tool
 * calls, so agentic clients (Claude Code) can use tools over ILMU credits.
 * Run: node server/scripts/ilmu-anthropic-shim.js   (listens on :4111)
 */
const http = require('http');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../../.env') });

const PORT = process.env.SHIM_PORT || 4111;

function flatten(content) {
  if (Array.isArray(content)) return content.map((b) => b.text || '').join('');
  return String(content ?? '');
}

const server = http.createServer(async (req, res) => {
  if (!req.url.includes('/messages')) { res.writeHead(404); res.end('{}'); return; }
  let body = '';
  req.on('data', (c) => { body += c; });
  req.on('end', async () => {
    try {
      const m = JSON.parse(body);
      const sys = m.system ? (Array.isArray(m.system) ? m.system.map((b) => b.text || '').join('\n') : String(m.system)) : undefined;

      // Convert Anthropic messages (with tool_use / tool_result blocks) to OpenAI format
      const messages = [];
      if (sys) messages.push({ role: 'system', content: sys });
      for (const msg of (m.messages || []).map(x => ({ ...x, content: x.content }))) {
        if (msg.role === 'assistant') {
          const toolUses = (msg.content || []).filter((b) => b.type === 'tool_use');
          const text = flatten(msg.content);
          if (toolUses.length) {
            messages.push({
              role: 'assistant',
              content: text || null,
              tool_calls: toolUses.map((t) => ({ id: t.id, type: 'function', function: { name: t.name, arguments: JSON.stringify(t.input || {}) } })),
            });
          } else {
            messages.push({ role: 'assistant', content: text });
          }
        } else if (msg.role === 'user') {
          const toolResults = Array.isArray(msg.content) ? msg.content.filter((b) => b.type === 'tool_result') : [];
          if (toolResults.length) {
            for (const tr of toolResults) {
              messages.push({ role: 'tool', tool_call_id: tr.tool_use_id, content: tr.content ? flatten(tr.content) : '' });
            }
            const others = (msg.content || []).filter((b) => b.type !== 'tool_result');
            if (others.length) messages.push({ role: 'user', content: flatten(others) });
          } else {
            messages.push({ role: 'user', content: flatten(msg.content) });
          }
        }
      }

      const payload = {
        model: process.env.ILMU_AI_MODEL,
        max_tokens: Math.min(m.max_tokens || 4096, 8000),
        messages,
      };
      if (m.tools?.length) {
        payload.tools = m.tools.map((t) => ({
          type: 'function',
          function: { name: t.name, description: t.description || '', parameters: t.input_schema || { type: 'object' } },
        }));
      }

      const out = await fetch(process.env.ILMU_AI_API_URL + '/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + process.env.ILMU_AI_API_KEY },
        body: JSON.stringify(payload),
      });
      const j = await out.json();
      const choice = j.choices?.[0]?.message || {};
      const content = [];
      if (choice.content) content.push({ type: 'text', text: choice.content });
      for (const tc of choice.tool_calls || []) {
        let input = {};
        try { input = JSON.parse(tc.function?.arguments || '{}'); } catch { /* keep {} */ }
        content.push({ type: 'tool_use', id: tc.id || ('call_' + Date.now()), name: tc.function?.name, input });
      }
      if (!content.length) content.push({ type: 'text', text: '' });
      const stop = (choice.tool_calls?.length) ? 'tool_use' : 'end_turn';
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        id: 'shim-' + Date.now(), type: 'message', role: 'assistant', model: process.env.ILMU_AI_MODEL,
        content, stop_reason: stop,
        usage: { input_tokens: j.usage?.prompt_tokens || 0, output_tokens: j.usage?.completion_tokens || 0 },
      }));
    } catch (e) { res.writeHead(502, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ type: 'error', error: { message: e.message } })); }
  });
});
// Bind ONLY to loopback — never exposed to the network or in production deployments
server.listen(PORT, '127.0.0.1', () => console.log('[ILMU shim] Anthropic-protocol endpoint (tools supported) on http://localhost:' + PORT + ' -> ' + process.env.ILMU_AI_API_URL));
