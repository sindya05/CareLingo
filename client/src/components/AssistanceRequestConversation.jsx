import { useEffect, useRef, useState } from 'react';
import { db, firebaseReady } from '../firebase/config';
import { collection, doc, onSnapshot, query, orderBy } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { useCareLingoTts, useVoiceInput } from '../hooks/useCareLingoVoice';
import { useApp } from '../context/AppContext';

/**
 * AssistanceRequestConversation — shared by patient and caregiver portals.
 * Live Firestore thread: messages subcollection, sender names, timestamps,
 * read state, listen-aloud, and voice input (review-before-send) for replies.
 */
export default function AssistanceRequestConversation({ requestId, language: langOverride }) {
  const { user } = useAuth();
  const { language: appLanguage } = useApp();
  const language = langOverride || appLanguage || 'en';
  const tts = useCareLingoTts({ language });
  const [messages, setMessages] = useState([]);
  const [status, setStatus] = useState(null);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState('');
  const [pendingVoice, setPendingVoice] = useState(null); // recognised speech awaiting confirm
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const logRef = useRef(null);

  // Voice input (review-before-send, same architecture as the receptionist)
  const voice = useVoiceInput({
    language,
    consentGiven: true,
    onTranscript: (text) => setPendingVoice(text),
  });

  // Live thread subscription
  useEffect(() => {
    if (!firebaseReady || !requestId) return;
    const q = query(collection(db, 'assistanceRequests', requestId, 'messages'), orderBy('createdAt', 'asc'));
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      setMessages(rows);
      let u = 0;
      for (const m of rows) if (m.senderUid !== user?.uid && !m.readBy?.includes(user?.uid)) u++;
      setUnread(u);
    }, (e) => setError(e.message));
    const reqUnsub = onSnapshot(doc(db, 'assistanceRequests', requestId), (d) => {
      if (d.exists()) setStatus(d.data().status);
    }, () => {});
    return () => { unsub(); reqUnsub(); };
  }, [requestId, user?.uid]);

  // Mark read whenever new incoming messages appear
  useEffect(() => {
    if (unread > 0 && firebaseReady) {
      import('../services/familyBridgeClient').then(({ markMessagesRead }) => {
        markMessagesRead(requestId).catch(() => {});
      });
    }
  }, [unread, requestId]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [messages]);

  const send = async (text) => {
    const msg = (text || '').trim();
    if (!msg || sending) return;
    setSending(true);
    setError('');
    setDraft(''); // clear immediately — optimistic send, thread updates via listener
    setPendingVoice(null);
    try {
      const { sendMessage } = await import('../services/familyBridgeClient');
      // Translate into the recipient's language when the sender's language differs
      // from English (simple heuristic: the recipient sees their preferred language).
      const translateTo = language !== 'en' ? 'en' : null;
      await sendMessage(requestId, msg, translateTo, language);
    } catch (e) {
      setError(e.message);
    }
    setSending(false);
  };

  const listenTo = (m) => {
    const text = m.translation?.text || m.text;
    tts.stop();
    tts.speak(`${m.senderName || 'Your family member'} says: ${text}`, { lang: m.translation ? (m.translation.language === 'ta' ? 'ta' : m.translation.language) : (m.language || language) });
  };

  const closed = status === 'completed' || status === 'cancelled';

  return (
    <div>
      {/* Unread indicator */}
      {unread > 0 && (
        <div className="notice" style={{ marginBottom: 8, borderColor: '#93c5fd', background: '#eff6ff' }}>
          🔵 {unread} unread message{unread === 1 ? '' : 's'}
        </div>
      )}

      {/* Conversation history */}
      <div ref={logRef} style={{ maxHeight: 260, overflowY: 'auto', padding: '0.5rem', border: '1px solid var(--line)', borderRadius: 10, background: 'var(--bg, #f8fafc)' }}>
        {messages.length === 0 && <p style={{ color: 'var(--muted)', textAlign: 'center', padding: '1rem' }}>No messages yet.</p>}
        {messages.map((m) => (
          <div key={m.id} style={{ display: 'flex', flexDirection: m.senderUid === user?.uid ? 'row-reverse' : 'row', marginBottom: 8 }}>
            <div style={{
              maxWidth: '80%', padding: '0.5rem 0.8rem', borderRadius: 12,
              background: m.senderUid === user?.uid ? 'var(--teal-600, #0d9488)' : '#fff',
              color: m.senderUid === user?.uid ? '#fff' : 'var(--text, #1f2937)',
              border: m.senderUid === user?.uid ? 'none' : '1px solid var(--line)',
            }}>
              <div style={{ fontSize: '0.78rem', opacity: 0.85 }}>
                {m.senderName || (m.senderRole === 'patient' ? 'Patient' : 'Family')} · {m.createdAt?.toDate ? m.createdAt.toDate().toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}
                {!m.readBy?.every?.call(m.readBy || [], () => true) && m.senderUid !== user?.uid && !m.readBy?.includes(user?.uid) ? '' : ''}
              </div>
              <div style={{ fontSize: '1.02rem' }}>{m.translation?.text || m.text}</div>
              {m.translation && <div style={{ fontSize: '0.8rem', opacity: 0.8, marginTop: 4, fontStyle: 'italic' }}>Original: {m.text}</div>}
              {m.senderUid !== user?.uid && (
                <button className="btn btn-ghost" style={{ padding: '0.2rem 0.6rem', minHeight: 32, marginTop: 4, color: m.senderUid === user?.uid ? '#fff' : undefined }} onClick={() => listenTo(m)}>
                  🔊 Listen
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Reply area — disabled for closed requests (history preserved) */}
      {closed ? (
        <div className="notice" style={{ marginTop: 8, fontSize: '0.92rem' }}>
          This request is {status}. The conversation is kept for your records but new messages are disabled.
        </div>
      ) : (
        <>
          {/* Voice: recognised speech shown for review before sending */}
          {pendingVoice && (
            <div className="notice" style={{ marginTop: 8, borderColor: '#93c5fd', background: '#eff6ff' }}>
              🎙️ I heard: <strong>{pendingVoice}</strong>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <button className="btn btn-primary" style={{ minHeight: 44 }} disabled={sending} onClick={() => send(pendingVoice)}>✅ Send</button>
                <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => setPendingVoice(null)}>✖ Discard</button>
              </div>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'flex-end' }}>
            <textarea
              className="input" rows={2} value={draft}
              placeholder="Type a message, or use the microphone…"
              onChange={(e) => setDraft(e.target.value)}
              style={{ flex: 1, resize: 'vertical' }}
            />
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <button
                className={`mic-btn ${voice?.recording ? 'on' : ''}`}
                style={{ width: 52, height: 52, fontSize: '1.3rem' }}
                aria-label={voice?.recording ? 'Stop recording' : 'Speak a reply'}
                onClick={() => voice?.recording ? voice.stop() : voice.start()}
                disabled={sending}
              >🎙️</button>
              <button className="btn btn-primary" style={{ minHeight: 48 }} disabled={sending || (!draft.trim() && !pendingVoice)} onClick={() => send(pendingVoice || draft)}>
                {sending ? '…' : '📤 Send'}
              </button>
            </div>
          </div>
          {voice?.error && <div className="notice" style={{ marginTop: 6, fontSize: '0.88rem' }}>🎙️ Voice input unavailable — {voice.error}. You can type instead.</div>}
        </>
      )}

      {error && <div className="notice" style={{ marginTop: 8, borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
    </div>
  );
}
