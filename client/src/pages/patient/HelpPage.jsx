import { useEffect, useRef, useState } from 'react';
import { db, firebaseReady } from '../../firebase/config';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { useCareLingoTts, useVoiceInput } from '../../hooks/useCareLingoVoice';
import { tFor } from '../../i18n/strings';

/**
 * Help & Human Assistance — real human-to-human clinic support (not the AI receptionist).
 * Four options: Live chat with clinic staff, Call clinic, Request callback, History.
 * Voice input reuses the existing useVoiceInput hook; messages read aloud via TTS.
 */
const CATEGORIES = [
  ['appointment_booking', '📅 Appointment booking'],
  ['reschedule_cancel', '🔄 Reschedule / cancel'],
  ['queue_assistance', '🔢 Queue assistance'],
  ['clinic_info', 'ℹ️ Clinic information'],
  ['hospital_navigation', '🧭 Hospital navigation'],
  ['registration_help', '👤 Registration help'],
  ['card_assistance', '🎫 Appointment card help'],
  ['general_enquiry', '💬 General enquiry'],
  ['other', '❓ Other'],
];

const STATUS_LABELS = {
  pending: 'Waiting for staff', acknowledged: 'Staff joined', in_progress: 'In progress',
  waiting_for_patient: 'Waiting for you', resolved: 'Resolved', cancelled: 'Cancelled',
};

function timeAgo(ts) {
  if (!ts?.seconds) return '';
  const s = Math.floor(Date.now() / 1000 - ts.seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function HelpPage() {
  const { user } = useAuth();
  const { language } = useApp();
  const t = tFor(language);
  const tts = useCareLingoTts({ language: language || 'en' });
  const voice = useVoiceInput({
    language: language || 'en',
    consentGiven: true,
    onTranscript: (t) => setVoiceDraft(t),
  });

  const [view, setView] = useState('menu');
  const [contact, setContact] = useState(null);
  const [availability, setAvailability] = useState(null);
  const [requests, setRequests] = useState([]);
  const [openReqId, setOpenReqId] = useState(null);
  const [thread, setThread] = useState(null);
  const [showCallConfirm, setShowCallConfirm] = useState(false);
  const [callCopied, setCallCopied] = useState(false);
  const [callbackForm, setCallbackForm] = useState({ phone: '', reason: '', preferredTime: '', confirmed: false });
  const [callbackError, setCallbackError] = useState('');
  const [callbackSent, setCallbackSent] = useState(false);
  const [newCategory, setNewCategory] = useState(null);
  const [newMessage, setNewMessage] = useState('');
  const [voiceDraft, setVoiceDraft] = useState(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const threadRef = useRef(null);

  // Live: contact settings + staff availability
  useEffect(() => {
    if (!firebaseReady) return;
    const u1 = onSnapshot(doc(db, 'clinicContactSettings', 'demo-clinic-kl'), (d) => setContact(d.exists() ? d.data() : null), () => {});
    const u2 = onSnapshot(collection(db, 'staffAvailability'), (s) => {
      const staff = s.docs.map((d) => d.data());
      setAvailability({ available: staff.some((x) => x.status === 'available'), staff });
    }, () => {});
    return () => { u1(); u2(); };
  }, []);

  // Live: my assistance requests
  useEffect(() => {
    if (!firebaseReady || !user?.uid) return;
    const q = query(collection(db, 'clinicAssistanceRequests'), where('patientUid', '==', user.uid));
    const unsub = onSnapshot(q, (s) => {
      const rows = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setRequests(rows);
    }, (e) => setError(e.message));
    return unsub;
  }, [user?.uid]);

  // Live: thread messages for the open conversation.
  // The list query must filter on patientUid — the security rule proves patient
  // access from resource.data.patientUid, and Firestore requires list queries to
  // constrain any field they read.
  useEffect(() => {
    if (!openReqId || !firebaseReady || !user?.uid) return;
    const u1 = onSnapshot(query(collection(db, 'clinicAssistanceRequests', openReqId, 'messages'), where('patientUid', '==', user.uid)), (s) => {
      const rows = s.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
      setThread({ id: openReqId, messages: rows });
      import('../../services/clinicAssistanceClient').then(({ markLiveMessagesRead }) => markLiveMessagesRead(openReqId).catch(() => {}));
    }, (e) => setError(e.message));
    const u2 = onSnapshot(doc(db, 'clinicAssistanceRequests', openReqId), (d) => {
      if (d.exists()) setThread((t) => ({ ...(t || { id: openReqId, messages: [] }), id: openReqId, status: d.data().status }));
    }, () => {});
    return () => { u1(); u2(); };
  }, [openReqId]);

  useEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [thread]);

  const submitNewRequest = async () => {
    setSending(true);
    setError('');
    try {
      const { createLiveRequest } = await import('../../services/clinicAssistanceClient');
      await createLiveRequest({ category: newCategory, message: newMessage, patientName: user?.name, language });
      setNewCategory(null);
      setNewMessage('');
      setVoiceDraft(null);
      setView('chat');
    } catch (e) {
      if (e.code === 'request_already_open') setError('You already have an open request. Open it from the list above.');
      else setError(e.message);
    }
    setSending(false);
  };

  const submitCallback = async () => {
    setSending(true);
    setCallbackError('');
    try {
      const { createCallbackRequest } = await import('../../services/clinicAssistanceClient');
      await createCallbackRequest({
        phone: callbackForm.phone, reason: callbackForm.reason,
        preferredTime: callbackForm.preferredTime, preferredLanguage: language, patientName: user?.name,
      });
      setCallbackSent(true);
      setCallbackForm({ phone: '', reason: '', preferredTime: '', confirmed: false });
      setTimeout(() => { setCallbackSent(false); setView('history'); }, 2500);
    } catch (e) {
      setCallbackError(e.code === 'callback_already_open' ? 'You already have an open callback request.' : e.message);
    }
    setSending(false);
  };

  const copyPhone = async () => {
    try { await navigator.clipboard.writeText(contact?.phone || ''); setCallCopied(true); setTimeout(() => setCallCopied(false), 2000); } catch { /* clipboard unavailable */ }
  };

  const speak = (text) => { tts.stop(); tts.speak(text); };

  const openCount = requests.filter((r) => ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient'].includes(r.status)).length;
  const callDialog = contact && showCallConfirm && (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => setShowCallConfirm(false)}>
      <div className="card" style={{ maxWidth: 440, width: '100%' }} onClick={(e) => e.stopPropagation()}>
        <h3>📞 Call Clinic</h3>
        <div className="notice" style={{ margin: '0.5rem 0 0.8rem' }}>
          <strong>{contact.clinicName}</strong><br />
          📞 {contact.phone}<br />
          🕒 {contact.hours}<br /><br />
          Your phone dialler will open when you press Call. We cannot see whether the call connects.
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a className="btn btn-primary" style={{ minHeight: 48, textDecoration: 'none' }} href={`tel:${(contact.phone || '').replace(/\s/g, '')}`}>📞 Call now</a>
          <button className="btn btn-secondary" style={{ minHeight: 48 }} onClick={copyPhone}>{callCopied ? '✅ Copied' : '📋 Copy number'}</button>
          <button className="btn btn-ghost" style={{ minHeight: 48 }} onClick={() => setShowCallConfirm(false)}>Cancel</button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🙋</span><h1>{t('help.title')}</h1></div>

      {/* Clear distinction between AI receptionist, human staff, and Family Bridge */}
      <div className="notice" style={{ marginBottom: '1rem', fontSize: '0.92rem' }}>
        🤖 <strong>AI Receptionist</strong> {t('help.aiNote')} (home page → Talk).<br />
        🙋 <strong>{t('help.title')}</strong> {t('help.notAI')}<br />
        👨‍👩‍👧 <strong>{t('fb.title')}</strong> {t('help.familyNote')}
      </div>

      {view === 'menu' && (
        <>
          {contact && (
            <div className="card" style={{ marginBottom: '1rem' }}>
              <h3>🏥 {contact.clinicName || 'Clinic'}</h3>
              <p style={{ margin: '0.3rem 0' }}>📞 {contact.phone}</p>
              <p style={{ margin: '0.3rem 0', color: 'var(--muted)' }}>🕒 {contact.hours}</p>
              <p style={{ margin: '0.3rem 0' }}>
                Staff status:{' '}
                {availability?.available
                  ? <span className="badge badge-ok">🟢 Staff available</span>
                  : <span className="badge">⚪ Staff currently unavailable</span>}
              </p>
              {!availability?.available && (
                <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>
                  Staff are away — you can still leave a message, request a callback, or call the clinic.
                </p>
              )}
            </div>
          )}

          <div className="grid grid-2" style={{ marginBottom: '1rem' }}>
            <button className="lang-card" style={{ fontSize: '1rem', padding: '1rem' }} onClick={() => setView('chat')}>
              💬 <strong>{t('help.liveChat')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>{t('help.chatWithStaff')}</span>
            </button>
            <button className="lang-card" style={{ fontSize: '1rem', padding: '1rem' }} onClick={() => setShowCallConfirm(true)}>
              📞 <strong>{t('help.callClinic')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>{t('help.openDialler')}</span>
            </button>
            <button className="lang-card" style={{ fontSize: '1rem', padding: '1rem' }} onClick={() => setView('callback')}>
              📲 <strong>{t('help.callback')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>{t('help.staffCall')}</span>
            </button>
            <button className="lang-card" style={{ fontSize: '1rem', padding: '1rem' }} onClick={() => setView('history')}>
              📋 <strong>{t('help.history')}</strong><br /><span style={{ fontSize: '0.85rem', color: 'var(--muted)' }}>{t('help.pastRequests')}</span>
            </button>
          </div>

          {openCount > 0 && (
            <div className="notice" style={{ marginBottom: '1rem' }}>
              💬 You have {openCount} open conversation{openCount === 1 ? '' : 's'}.
              <button className="btn btn-secondary" style={{ marginLeft: 10, minHeight: 40 }} onClick={() => setView('chat')}>Open</button>
            </div>
          )}

          <div className="card">
            <h3>Frequently asked</h3>
            <p><strong>Can I speak any language?</strong><br />Yes — English, Bahasa Melayu, Tamil and Mandarin. Mixed sentences are fine.</p>
            <p><strong>Who am I talking to here?</strong><br />Real clinic staff — a human, not AI. Staff chat may take a few minutes; the AI receptionist answers instantly.</p>
            <p><strong>Is my family able to see this chat?</strong><br />No. Human Assistance conversations are private between you and clinic staff.</p>
            <p><strong>Is this for emergencies?</strong><br />No. For medical emergencies call <strong>999</strong> immediately.</p>
          </div>
        </>
      )}

      {/* ---- LIVE CHAT ---- */}
      {view === 'chat' && (
        <>
          <div className="page-title">
            <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => setView('menu')}>← Back</button>
            <h1 style={{ fontSize: '1.4rem', marginLeft: 10 }}>💬 Live Chat with Clinic Staff</h1>
          </div>
          <div className="notice" style={{ marginBottom: '1rem', fontSize: '0.9rem' }}>
            Staff may take a few minutes to respond. For emergencies call <strong>999</strong>.
          </div>

          {requests.filter((r) => ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient'].includes(r.status)).map((r) => (
            <div className="card" style={{ marginBottom: '1rem' }} key={r.id}>
              <h4>💬 {CATEGORIES.find(([c]) => c === r.category)?.[1] || r.category} · <span className="badge">{STATUS_LABELS[r.status] || r.status}</span></h4>
              <button
                className="btn btn-secondary" style={{ minHeight: 44, width: '100%' }}
                onClick={() => setOpenReqId(openReqId === r.id ? null : r.id)}
              >
                {openReqId === r.id ? '🔼 Close conversation' : '💬 Open conversation'}
              </button>
              {openReqId === r.id && (
                <div style={{ marginTop: 10 }}>
                  <div ref={threadRef} style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 10, padding: 8, background: '#f8fafc' }}>
                    {thread?.id === r.id && thread.messages
                      ? thread.messages.map((m) => (
                        <div key={m.id} style={{ textAlign: m.senderRole === 'patient' ? 'right' : 'left', marginBottom: 8 }}>
                          <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{m.senderName || m.senderRole} · {timeAgo(m.createdAt)}</div>
                          <div style={{ display: 'inline-block', padding: '0.4rem 0.7rem', borderRadius: 10, background: m.senderRole === 'patient' ? '#0d9488' : '#fff', color: m.senderRole === 'patient' ? '#fff' : '#1f2937', border: m.senderRole === 'patient' ? 'none' : '1px solid var(--line)' }}>
                            {m.translation?.text || m.text}
                          </div>
                          {m.senderRole !== 'patient' && (
                            <button className="btn btn-ghost" style={{ padding: '0.1rem 0.5rem', minHeight: 30 }} onClick={() => speak(m.translation?.text || m.text)}>🔊</button>
                          )}
                        </div>
                      ))
                      : <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>Loading messages…</p>}
                  </div>
                  {voiceDraft && (
                    <div className="notice" style={{ margin: '8px 0', borderColor: '#93c5fd', background: '#eff6ff' }}>
                      🎙️ I heard: <strong>{voiceDraft}</strong>
                      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                        <button className="btn btn-primary" style={{ minHeight: 44 }} disabled={sending} onClick={async () => {
                          const { sendLiveMessage } = await import('../../services/clinicAssistanceClient');
                          await sendLiveMessage(openReqId, voiceDraft, null, language);
                          setVoiceDraft(null);
                        }}>✅ Send</button>
                        <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => setVoiceDraft(null)}>✖ Try again</button>
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'flex-end' }}>
                    <textarea className="input" rows={2} style={{ flex: 1 }} value={newMessage} onChange={(e) => setNewMessage(e.target.value)} placeholder="Type a message…" />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <button type="button" className={`mic-btn ${voice?.recording ? 'on' : ''}`} style={{ width: 52, height: 52 }} aria-label="Speak a message" onClick={() => (voice?.recording ? voice.stop() : voice.start())}>🎙️</button>
                      <button className="btn btn-primary" style={{ minHeight: 48 }} disabled={sending || !newMessage.trim()} onClick={async () => {
                        const { sendLiveMessage } = await import('../../services/clinicAssistanceClient');
                        await sendLiveMessage(openReqId, newMessage, null, language);
                        setNewMessage('');
                      }}>📤</button>
                    </div>
                  </div>
                  <button className="btn btn-ghost" style={{ minHeight: 40, marginTop: 8 }} onClick={async () => {
                    const { updateLiveRequestStatus } = await import('../../services/clinicAssistanceClient');
                    await updateLiveRequestStatus(openReqId, 'cancelled', 'patient');
                    setOpenReqId(null);
                  }}>✖ Cancel this request</button>
                </div>
              )}
            </div>
          ))}

          {!requests.some((r) => ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient'].includes(r.status)) && (
            <div className="card">
              <h3>Start a new conversation</h3>
              <div className="grid grid-2">
                {CATEGORIES.map(([c, label]) => (
                  <button key={c} className={`lang-card ${newCategory === c ? 'selected' : ''}`} style={{ fontSize: '0.95rem', padding: '0.7rem' }} onClick={() => setNewCategory(c)}>{label}</button>
                ))}
              </div>
              {newCategory && (
                <div style={{ marginTop: 10 }}>
                  {voiceDraft && (
                    <div className="notice" style={{ marginBottom: 8, borderColor: '#93c5fd', background: '#eff6ff' }}>
                      🎙️ I heard: <strong>{voiceDraft}</strong>
                      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                        <button className="btn btn-primary" style={{ minHeight: 44 }} onClick={() => { setNewMessage(voiceDraft); setVoiceDraft(null); }}>✅ Use this</button>
                        <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => setVoiceDraft(null)}>✖ Try again</button>
                      </div>
                    </div>
                  )}
                  <textarea className="input" rows={3} style={{ width: '100%' }} value={newMessage} onChange={(e) => setNewMessage(e.target.value)} placeholder="Describe your issue (or use the microphone)…" />
                  <div style={{ display: 'flex', gap: 8, marginTop: 8, alignItems: 'flex-end' }}>
                    <button type="button" className={`mic-btn ${voice?.recording ? 'on' : ''}`} style={{ width: 52, height: 52 }} aria-label="Speak your issue" onClick={() => (voice?.recording ? voice.stop() : voice.start())}>🎙️</button>
                    <button className="btn btn-primary" style={{ minHeight: 48, flex: 1 }} disabled={sending || !newMessage.trim()} onClick={submitNewRequest}>
                      {sending ? 'Sending…' : '✅ Send to clinic staff'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
          <button className="btn btn-ghost" style={{ minHeight: 44, marginTop: 10 }} onClick={() => setView('menu')}>← Back to options</button>
        </>
      )}

      {/* ---- CALLBACK ---- */}
      {view === 'callback' && (
        <>
          <div className="page-title">
            <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => setView('menu')}>← Back</button>
            <h1 style={{ fontSize: '1.4rem', marginLeft: 10 }}>📲 Request a Callback</h1>
          </div>
          {callbackSent ? (
            <div className="card" style={{ textAlign: 'center' }}>
              <div style={{ fontSize: '3rem' }}>✅</div>
              <h3>Callback request sent</h3>
              <p style={{ color: 'var(--muted)' }}>Clinic staff will call you back. Track the status in My History.</p>
            </div>
          ) : (
            <div className="card">
              <div className="field">
                <label>Your phone number</label>
                <input className="input" type="tel" value={callbackForm.phone} onChange={(e) => setCallbackForm({ ...callbackForm, phone: e.target.value })} placeholder="e.g. 012-345 6789" />
              </div>
              <div className="field">
                <label>Reason (optional)</label>
                <textarea className="input" rows={2} value={callbackForm.reason} onChange={(e) => setCallbackForm({ ...callbackForm, reason: e.target.value })} placeholder="What should staff call you about?" />
              </div>
              <div className="field">
                <label>Preferred time (optional)</label>
                <input className="input" value={callbackForm.preferredTime} onChange={(e) => setCallbackForm({ ...callbackForm, preferredTime: e.target.value })} placeholder="e.g. Tomorrow morning" />
              </div>
              {callbackError && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c', marginBottom: 8 }}>⚠️ {callbackError}</div>}
              {callbackForm.phone && (
                <div className="notice" style={{ marginBottom: 10 }}>
                  <strong>Review:</strong> staff will call {callbackForm.phone}{callbackForm.preferredTime ? ` (${callbackForm.preferredTime})` : ''}.
                </div>
              )}
              <button className="btn btn-primary btn-lg" style={{ width: '100%', minHeight: 52 }} disabled={sending || !callbackForm.phone} onClick={submitCallback}>
                {sending ? 'Sending…' : '✅ Confirm callback request'}
              </button>
              <button className="btn btn-ghost" style={{ minHeight: 44, marginTop: 8, width: '100%' }} onClick={() => setView('menu')}>← Back to options</button>
            </div>
          )}
        </>
      )}

      {/* ---- HISTORY ---- */}
      {view === 'history' && (
        <>
          <div className="page-title">
            <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => setView('menu')}>← Back</button>
            <h1 style={{ fontSize: '1.4rem', marginLeft: 10 }}>📋 My Assistance History</h1>
          </div>
          {requests.length === 0 && <div className="card empty-state"><div className="big">📋</div><p>No assistance requests yet.</p></div>}
          {requests.map((r) => (
            <div className="card" style={{ marginBottom: '0.8rem' }} key={r.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
                <strong>{CATEGORIES.find(([c]) => c === r.category)?.[1] || r.category}</strong>
                <span className="badge">{STATUS_LABELS[r.status] || r.status}</span>
              </div>
              <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>{timeAgo(r.createdAt)}{r.assignedStaffName ? ` · handled by ${r.assignedStaffName}` : ''}</div>
            </div>
          ))}
        </>
      )}

      {callDialog}
    </div>
  );
}
