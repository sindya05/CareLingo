import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Receptionist, { VoiceWave, MicButton } from '../../components/Receptionist';
import DemoBanner from '../../components/DemoBanner';
import { useApp, LANGUAGES } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useCareLingoTts, useVoiceInput } from '../../hooks/useCareLingoVoice';
import { sendReceptionistMessage, aiStatus } from '../../services/aiClient';

/** Route targets for navigation intents (existing Phase 2 routes). */
const NAV_TARGETS = {
  check_appointments: '/app/appointments',
  book_appointment: '/app/book',
  reschedule_appointment: '/app/appointments',
  cancel_appointment: '/app/appointments',
  check_queue: '/app/queue',
  scan_card: '/app/scan',
  family_assistance: '/app/family',
  human_assistance: '/app/help',
};

/** Large Tamil quick-action fallbacks (accessible without voice). */
const TAMIL_QUICK_ACTIONS = [
  { label: 'டாக்டர் பாக்கணும்', message: 'எனக்கு டாக்டர் பாக்கணும்' },
  { label: 'மருந்து எடுக்கணும்', message: 'எனக்கு மருந்து எடுக்கணும்' },
  { label: 'என் வரிசை எண்', message: 'என் வரிசை எண் என்ன?' },
  { label: 'மனித உதவி', message: 'எனக்கு மனித உதவி வேண்டும்' },
];

export default function ReceptionistPage() {
  const navigate = useNavigate();
  const { language, setLanguage, conversation, addMessage, clearConversation } = useApp();
  const { user, demoMode } = useAuth();
  const [state, setState] = useState('idle'); // idle|listening|processing|speaking|error
  const [textInput, setTextInput] = useState('');
  const [slowSpeech, setSlowSpeech] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false); // consent-gated read-aloud
  const [aiLive, setAiLive] = useState(null);
  const [notice, setNotice] = useState('');
  const [lastAiText, setLastAiText] = useState('');
  const [pendingTranscript, setPendingTranscript] = useState(''); // awaiting correction/confirm
  const [voiceConsent, setVoiceConsent] = useState(() => sessionStorage.getItem('cl_voice_consent') === 'yes');
  const logRef = useRef(null);
  const historyRef = useRef([]);
  const busyRef = useRef(false);

  const tts = useCareLingoTts({ language, slow: slowSpeech });

  const submitMessageRef = useRef(null);

  const voice = useVoiceInput({
    language,
    consentGiven: voiceConsent,
    onTranscript: (text) => {
      // Never auto-send: show transcript for patient review/correction first
      setPendingTranscript(text);
      setState('idle');
    },
  });

  useEffect(() => {
    aiStatus().then((s) => setAiLive(Boolean(s.aiConfigured))).catch(() => setAiLive(false));
  }, []);

  useEffect(() => {
    if (voice.recording) setState('listening');
    else if (voice.processing) setState('processing');
    else if (tts.speaking) setState('speaking');
    else if (['listening', 'processing', 'speaking'].includes(state)) setState('idle');
  }, [voice.recording, voice.processing, tts.speaking]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (voice.error) setState((s) => (s === 'listening' ? 'idle' : s));
  }, [voice.error]);

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [conversation]);

  const executeIntent = (result) => {
    const { intent, entities } = result;
    if (intent === 'change_language' && entities.language) { setLanguage(entities.language); return true; }
    if (intent === 'repeat') { setTimeout(() => repeatLast(), 400); return true; }
    if (NAV_TARGETS[intent]) { navigate(NAV_TARGETS[intent]); return true; }
    if (intent === 'navigate_route' && entities.destination) { navigate('/app/navigator'); return true; }
    if (intent.startsWith('navigate_')) { navigate('/app/navigator'); return true; }
    if (['book_appointment', 'reschedule_appointment', 'cancel_appointment'].includes(intent)) {
      setNotice('📋 Appointment actions become fully functional in Phase 5 — nothing has been booked. Opening the booking page for the demo flow.');
      return false;
    }
    if (intent === 'check_queue') {
      setNotice('🔢 The queue page shows demonstration data — live queue numbers arrive in Phase 5.');
      return false;
    }
    return false;
  };

  const speakReply = (text) => {
    if (autoSpeak && tts) {
      tts.speak(text); // 'speaking' state syncs via tts.speaking effect
    } else {
      setState('idle');
    }
  };

  const submitMessage = async (text) => {
    const msg = (text || '').trim();
    if (!msg || busyRef.current) return; // duplicate submission guard
    busyRef.current = true;
    tts.stop(); // prevent overlapping playback
    addMessage('user', msg);
    historyRef.current.push({ role: 'user', text: msg });
    setState('thinking');
    setNotice('');
    try {
      const result = await sendReceptionistMessage({ message: msg, language, history: historyRef.current.slice(-10) });
      addMessage('ai', result.reply);
      historyRef.current.push({ role: 'ai', text: result.reply });
      setLastAiText(result.reply);
      const handled = executeIntent(result);
      if (!handled) speakReply(result.reply);
      else setState('idle');
    } catch (err) {
      setState('error');
      addMessage('ai', `⚠️ ${err.message || 'Something went wrong. Please try again.'}`);
      setTimeout(() => setState('idle'), 2500);
    } finally {
      busyRef.current = false;
    }
  };
  submitMessageRef.current = submitMessage;

  const toggleMic = async () => {
    // Allow interrupting AI playback with a new recording
    if (tts.speaking) tts.stop();
    if (voice.recording) { voice.stop(); return; }
    if (voice.processing) { voice.cancelAll(); return; }
    if (!voiceConsent) return; // consent card handles this
    await voice.start();
  };

  const grantVoiceConsent = () => {
    sessionStorage.setItem('cl_voice_consent', 'yes');
    setVoiceConsent(true);
  };

  const repeatLast = () => {
    if (!lastAiText) { setNotice('Nothing to repeat yet.'); return; }
    tts.stop();
    tts.speak(lastAiText);
  };

  const clearAll = () => {
    clearConversation();
    historyRef.current = [];
    setLastAiText('');
    setNotice('');
    setPendingTranscript('');
    tts.stop();
  };

  const micLabel = voice.recording ? 'Listening… tap to stop'
    : voice.processing ? 'Processing your speech…'
    : 'Tap to speak';

  const langName = LANGUAGES.find((l) => l.code === language)?.native || 'English';
  const isTamil = language === 'ta';

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <DemoBanner>
        {aiLive === false && <>AI service not configured on the server — replies are unavailable right now.</>}
        {aiLive && <>🤖 <strong>Live ILMU AI</strong> + <strong>ILMU voice services</strong> (TTS &amp; speech recognition). Appointment bookings/queue numbers become real in Phase 5.</>}
        {aiLive === null && <>Checking AI service…</>}
      </DemoBanner>

      {/* Voice privacy consent — required once per session before any recording */}
      {!voiceConsent && (
        <div className="card" style={{ marginBottom: '1.2rem' }}>
          <h3>🎤 Allow voice features?</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.98rem' }}>
            When you use the microphone, your recording is sent securely to our speech service
            (ILMU AI) to convert it to text. Recordings are <strong>never stored</strong> by CareLingo
            and are processed only in memory. You can also type your message instead.
          </p>
          <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={grantVoiceConsent}>✅ Allow voice</button>
            <button className="btn btn-ghost" onClick={() => setNotice('Voice features stay off. You can type below — everything works by text too.')}>Not now</button>
          </div>
        </div>
      )}

      {(voice.error || tts.lastError) && (
        <div className="notice" style={{ marginBottom: '1rem', borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>
          🎙️ {voice.error || (tts.lastError === 'speech_out_of_credits' ? 'Voice playback is temporarily unavailable (service out of credits) — text display continues normally.' : 'Voice service issue — using browser fallback or text.')}
        </div>
      )}
      {!voice.supported && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          ℹ️ Voice input is not supported in this browser. Please type your message below — everything also works by text.
        </div>
      )}
      {notice && <div className="notice" style={{ marginBottom: '1rem' }}>{notice}</div>}

      <Receptionist state={state} />
      <div style={{ display: 'flex', justifyContent: 'center', margin: '0.8rem 0 1.2rem' }}>
        <VoiceWave active={state === 'listening' || state === 'speaking'} />
      </div>

      <p style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '0.95rem', minHeight: 40 }}>
        🎙️ {micLabel}
        {voice.recording && <span style={{ display: 'block', color: 'var(--blue-600)', fontWeight: 600 }}>🔴 Recording — tap the microphone to finish</span>}
      </p>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginBottom: '1.2rem' }}>
        <MicButton
          active={voice.recording}
          onClick={toggleMic}
          disabled={voice.processing || busyRef.current || !voiceConsent}
          label={voice.recording ? 'Stop recording' : 'Start recording'}
        />
      </div>

      {/* Review & correct recognised speech before submission — never auto-sent */}
      {pendingTranscript && (
        <div className="card" style={{ marginBottom: '1.2rem' }}>
          <p style={{ fontWeight: 700, marginBottom: 6 }}>We heard — please check before sending:</p>
          <input
            className="input"
            value={pendingTranscript}
            onChange={(e) => setPendingTranscript(e.target.value)}
            aria-label="Correct the recognised speech"
            style={{ fontSize: '1.15rem' }}
          />
          <div style={{ display: 'flex', gap: '0.7rem', marginTop: '0.8rem', flexWrap: 'wrap' }}>
            <button
              className="btn btn-primary"
              onClick={() => { const t = pendingTranscript; setPendingTranscript(''); submitMessage(t); }}
              disabled={!pendingTranscript.trim()}
            >
              ✅ Send
            </button>
            <button className="btn btn-ghost" onClick={() => { setPendingTranscript(''); voice.start(); }}>🔄 Try again</button>
            <button className="btn btn-ghost" onClick={() => setPendingTranscript('')}>✖ Discard</button>
          </div>
        </div>
      )}

      <div className="grid grid-2" style={{ marginBottom: '1.4rem' }}>
        <button className="btn btn-secondary" onClick={repeatLast} disabled={!lastAiText}>🔁 Repeat instruction</button>
        <button className="btn btn-secondary" onClick={() => setSlowSpeech((s) => !s)} aria-pressed={slowSpeech}>
          🐢 Slow speech: {slowSpeech ? 'ON' : 'OFF'}
        </button>
        <button className="btn btn-secondary" onClick={() => setAutoSpeak((s) => !s)} aria-pressed={autoSpeak}>
          🔊 Auto read-aloud: {autoSpeak ? 'ON' : 'OFF'}
        </button>
        {tts.speaking
          ? <button className="btn btn-danger" onClick={() => tts.stop()}>⏹ Stop voice</button>
          : <button className="btn btn-ghost" onClick={() => tts.pause()}>⏸ Pause voice</button>}
      </div>

      <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', marginBottom: '1.4rem', flexWrap: 'wrap' }}>
        <label htmlFor="tts-lang" style={{ fontWeight: 600 }}>Voice language:</label>
        <select id="tts-lang" className="select" style={{ maxWidth: 220 }} value={language || 'en'} onChange={(e) => setLanguage(e.target.value)}>
          {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.native} ({l.enName})</option>)}
        </select>
        <span className={`badge ${tts.ilmuAvailable ? 'badge-ok' : 'badge-warn'}`}>
          {tts.ilmuAvailable ? 'ILMU cloud voice' : 'Browser voice fallback'}
        </span>
        {(() => {
          // Debug badge: which speech-recognition engine the next recording will use
          const svc = voice.mode || voice.activeService;
          const labels = {
            'webspeech-ta': '🎙️ Recognition: Web Speech (ta-IN) — Tamil',
            'ilmu': '🎙️ Recognition: ILMU ASR',
            'webspeech': '🎙️ Recognition: Web Speech (browser)',
          };
          return svc ? <span className="badge">{labels[svc] || `Recognition: ${svc}`}</span> : null;
        })()}
      </div>

      {/* Tamil quick-action fallback buttons (large, accessible) */}
      {isTamil && (
        <div className="card" style={{ marginBottom: '1.4rem' }}>
          <h3>விரைவு விருப்பங்கள் (Quick actions)</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>
            குரல் அங்கீகாரம் தமிழில் சில நேரம் தவறாக இருக்கலாம் — இந்த பெரிய பொத்தான்களை பயன்படுத்தவும்.
            (Voice recognition in Tamil can be unreliable — use these large buttons instead.)
          </p>
          <div className="grid grid-2">
            {TAMIL_QUICK_ACTIONS.map((a) => (
              <button key={a.label} className="lang-card" style={{ fontSize: '1.15rem', padding: '1.1rem' }} onClick={() => submitMessage(a.message)}>
                {a.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <h2 style={{ fontSize: '1.2rem' }}>Conversation</h2>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {conversation.length === 0 && (
          <div className="empty-state">
            <div className="big">💬</div>
            <p>Press the microphone or type below. Try: "Saya nak jumpa doktor esok pagi" or "药房在哪里？"</p>
          </div>
        )}
        {conversation.map((m, i) => (
          <div key={i} className={`bubble ${m.role === 'ai' ? 'ai' : 'user'}`}>{m.text}</div>
        ))}
        {state === 'thinking' && <div className="bubble ai">💭 …</div>}
      </div>

      <form
        className="card"
        style={{ marginTop: '1rem', display: 'flex', gap: '0.7rem' }}
        onSubmit={(e) => { e.preventDefault(); const t = textInput; setTextInput(''); submitMessage(t); }}
      >
        <input
          className="input" style={{ flex: 1 }}
          placeholder="Or type your message here…"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          aria-label="Type a message"
          maxLength={500}
        />
        <button type="submit" className="btn btn-primary" disabled={!textInput.trim() || busyRef.current}>Send</button>
      </form>

      <div style={{ display: 'flex', gap: '0.8rem', marginTop: '1.2rem', flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" onClick={clearAll} disabled={!conversation.length}>🗑️ Clear conversation</button>
        <Link to="/app/help" className="btn btn-danger">🙋 Request human assistance</Link>
      </div>

      {demoMode && (
        <div className="demo-banner" style={{ marginTop: '1.2rem' }}>
          🧪 Demo session — Firebase not configured; the AI endpoints require a signed-in account.
        </div>
      )}
    </div>
  );
}
