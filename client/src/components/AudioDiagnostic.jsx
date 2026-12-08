/**
 * Audio diagnostic panel — lets the patient (and developer) test each step of the
 * audio pipeline independently and see the exact result including browser errors.
 * Accessible from the receptionist and scanner pages.
 */
import { apiUrl } from '../utils/apiBase';
import { useRef, useState } from 'react';
import { synthesizeSpeech } from '../services/aiClient';

const STEPS = [
  { id: 'local', label: '1. Play a local tone (tests browser audio output)' },
  { id: 'ilmu', label: '2. Play ILMU TTS audio directly (tests speech API)' },
  { id: 'backend', label: '3. Play via backend endpoint (tests authenticated pipeline)' },
  { id: 'browser_tts', label: '4. Play via browser speechSynthesis (tests fallback voice)' },
  { id: 'async_play', label: '5. Play after async request (tests autoplay policy)' },
];

export default function AudioDiagnostic({ language = 'en', onClose }) {
  const [results, setResults] = useState({});
  const [running, setRunning] = useState(null);

  const setResult = (id, status, detail) => {
    setResults((prev) => ({ ...prev, [id]: { status, detail, time: new Date().toLocaleTimeString() } }));
  };

  const runTest = async (id) => {
    setRunning(id);
    try {
      if (id === 'local') {
        // Generate a 1-second tone using Web Audio API
        const ctx = new (window.AudioContext || window.webkitAudioContext)();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.connect(gain); gain.connect(ctx.destination);
        osc.frequency.value = 440;
        gain.gain.value = 0.3;
        osc.start();
        await new Promise((r) => setTimeout(r, 1000));
        osc.stop();
        ctx.close();
        setResult(id, '✅ Tone played successfully', 'Browser audio output is working.');
      } else if (id === 'ilmu') {
        const url = await synthesizeSpeech({ text: 'This is a direct ILMU TTS test.', language, speed: 1.0 });
        const audio = new Audio(url);
        await new Promise((res, rej) => {
          audio.onended = res;
          audio.onerror = () => rej(new Error('audio element error'));
          audio.play().then(() => {}).catch((e) => rej(new Error(`play() blocked: ${e.name || e.message}`)));
        });
        URL.revokeObjectURL(url);
        setResult(id, '✅ ILMU TTS audio played', 'Speech API and playback working.');
      } else if (id === 'backend') {
        const token = await (await import('../firebase/config')).auth.currentUser?.getIdToken();
        const r = await fetch(apiUrl('/api/ai/speak'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ text: 'This is the backend endpoint test.', language, speed: 1.0 }),
        });
        const blob = await r.blob();
        if (!r.ok) {
          const j = await blob.text().catch(() => '{}');
          throw new Error(`HTTP ${r.status}: ${j.slice(0, 100)}`);
        }
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        await new Promise((res, rej) => {
          audio.onended = res;
          audio.onerror = () => rej(new Error('audio element error'));
          audio.play().then(() => {}).catch((e) => rej(new Error(`play() blocked: ${e.name || e.message}`)));
        });
        URL.revokeObjectURL(url);
        setResult(id, `✅ Backend audio played (${blob.size} bytes, ${r.headers.get('content-type')})`, 'Authenticated pipeline working.');
      } else if (id === 'browser_tts') {
        const voices = window.speechSynthesis.getVoices();
        const taVoice = voices.find((v) => v.lang.startsWith('ta'));
        const utter = new SpeechSynthesisUtterance('This is the browser speech synthesis test.');
        utter.lang = language === 'ta' ? 'ta-IN' : language === 'ms' ? 'ms-MY' : language === 'zh' ? 'zh-CN' : 'en-MY';
        if (taVoice && language === 'ta') utter.voice = taVoice;
        await new Promise((res, rej) => {
          utter.onend = res;
          utter.onerror = (e) => rej(new Error(`speechSynthesis error: ${e.error || 'unknown'}`));
          window.speechSynthesis.speak(utter);
        });
        setResult(id, '✅ Browser TTS played', `Voices available: ${voices.length}. Tamil voice: ${taVoice ? taVoice.name : 'NOT INSTALLED'}.`);
      } else if (id === 'async_play') {
        // Simulate the real flow: async fetch → create audio → play (tests autoplay policy)
        const url = await synthesizeSpeech({ text: 'This tests playback after an async request.', language, speed: 1.0 });
        await new Promise((r) => setTimeout(r, 500)); // simulate delay
        const audio = new Audio(url);
        await new Promise((res, rej) => {
          audio.onended = res;
          audio.onerror = () => rej(new Error('audio element error'));
          audio.play().then(() => {}).catch((e) => rej(new Error(`play() blocked: ${e.name || e.message}`)));
        });
        URL.revokeObjectURL(url);
        setResult(id, '✅ Async playback succeeded', 'Autoplay policy is not blocking playback in this session.');
      }
    } catch (err) {
      setResult(id, `❌ FAILED: ${err.message || err.name || 'unknown error'}`, err.stack?.slice(0, 150) || '');
    } finally {
      setRunning(null);
    }
  };

  return (
    <div className="card" style={{ marginBottom: '1.2rem' }}>
      <h3>🔧 Audio Diagnostic Panel</h3>
      <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>
        Run each test in order to find exactly where audio playback fails. Click a test to run it.
      </p>
      {STEPS.map((step) => (
        <div key={step.id} style={{ marginBottom: '0.8rem', padding: '0.6rem', border: '1px solid var(--line)', borderRadius: 8 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ fontWeight: 600, fontSize: '0.95rem' }}>{step.label}</span>
            <button className="btn btn-secondary" style={{ padding: '0.3rem 0.8rem', minHeight: 36 }} onClick={() => runTest(step.id)} disabled={running !== null}>
              {running === step.id ? '⏳ Running…' : '▶ Run test'}
            </button>
          </div>
          {results[step.id] && (
            <div style={{ marginTop: 6, fontSize: '0.9rem', color: results[step.id].status.startsWith('✅') ? 'var(--ok)' : 'var(--danger)' }}>
              {results[step.id].status} <span style={{ color: 'var(--muted)', fontSize: '0.8rem' }}>({results[step.id].time})</span>
              {results[step.id].detail && <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>{results[step.id].detail}</div>}
            </div>
          )}
        </div>
      ))}
      <button className="btn btn-ghost" onClick={onClose}>✖ Close diagnostics</button>
    </div>
  );
}
