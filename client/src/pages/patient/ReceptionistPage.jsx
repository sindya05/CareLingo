import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Receptionist, { VoiceWave, MicButton } from '../../components/Receptionist';
import DemoBanner from '../../components/DemoBanner';
import { useApp, LANGUAGES } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useSpeechRecognition, useSpeechSynthesis } from '../../hooks/useSpeech';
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

const DEST_ROUTES = {
  pharmacy: '/app/navigator',
  consultation: '/app/navigator',
  counter: '/app/navigator',
  toilets: '/app/navigator',
  lifts: '/app/navigator',
  waiting: '/app/navigator',
};

export default function ReceptionistPage() {
  const navigate = useNavigate();
  const { language, setLanguage, conversation, addMessage, clearConversation } = useApp();
  const { user, demoMode } = useAuth();
  const [state, setState] = useState('idle'); // idle | listening | thinking | speaking | error
  const [textInput, setTextInput] = useState('');
  const [slowSpeech, setSlowSpeech] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false); // consent-gated
  const [aiLive, setAiLive] = useState(null); // null unknown, true/false
  const [notice, setNotice] = useState('');
  const [lastAiText, setLastAiText] = useState('');
  const [correctionFor, setCorrectionFor] = useState(null); // transcript being corrected
  const logRef = useRef(null);
  const historyRef = useRef([]);

  const tts = useSpeechSynthesis();
  const stt = useSpeechRecognition({
    language,
    onResult: (text) => submitMessage(text),
  });

  // Check whether real AI is configured (server-side)
  useEffect(() => {
    aiStatus()
      .then((s) => setAiLive(Boolean(s.aiConfigured)))
      .catch(() => setAiLive(false));
  }, []);

  // Keep animation states in sync with real speech activity
  useEffect(() => {
    if (tts.speaking) setState('speaking');
    else if (state === 'speaking') setState('idle');
  }, [tts.speaking]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (stt.listening) setState('listening');
    else if (state === 'listening') setState('idle');
  }, [stt.listening]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [conversation]);

  // Execute a recognised intent against existing app routes.
  // Booking/queue actions are Phase 5 — we announce that instead of faking success.
  const executeIntent = (result) => {
    const { intent, entities } = result;

    // Language change is executed immediately (safe, local)
    if (intent === 'change_language' && entities.language) {
      setLanguage(entities.language);
      return true;
    }
    if (intent === 'repeat') {
      setTimeout(() => repeatLast(), 400);
      return true;
    }
    if (NAV_TARGETS[intent]) {
      navigate(NAV_TARGETS[intent]);
      return true;
    }
    if (intent === 'navigate_route' && entities.destination && DEST_ROUTES[entities.destination]) {
      navigate(DEST_ROUTES[entities.destination]);
      return true;
    }
    if (intent.startsWith('navigate_') && DEST_ROENTS_FALLBACK(intent)) {
      navigate('/app/navigator');
      return true;
    }
    if (['book_appointment', 'reschedule_appointment', 'cancel_appointment'].includes(intent)) {
      setNotice('📋 Appointment actions become fully functional in Phase 5 — nothing has been booked. Opening the booking page so you can see the current demo flow.');
      return false;
    }
    if (intent === 'check_queue') {
      setNotice('🔢 The queue shown on the Queue page is demonstration data — live queue numbers arrive in Phase 5.');
      return false;
    }
    return false;
  };

  const DEST_ROENTS_FALLBACK = (intent) =>
    ['navigate_pharmacy', 'navigate_consultation', 'navigate_counter', 'navigate_toilets', 'navigate_lifts', 'navigate_waiting'].includes(intent);

  const submitMessage = async (text) => {
    const msg = text.trim();
    if (!msg || state === 'thinking') return; // prevent duplicate submissions
    tts.stopSpeaking();
    addMessage('user', msg);
    historyRef.current.push({ role: 'user', text: msg });
    setState('thinking');
    setNotice('');

    try {
      const result = await sendReceptionistMessage({
        message: msg,
        language,
        history: historyRef.current.slice(-10),
      });
      addMessage('ai', result.reply);
      historyRef.current.push({ role: 'ai', text: result.reply });
      setLastAiText(result.reply);

      const handled = executeIntent(result);
      if (handled) {
        setState('idle');
      } else {
        // Speak the reply (only with consent) and show speaking state while audio plays
        if (autoSpeak && tts.supported) {
          tts.speak(result.reply, { lang: language, rate: slowSpeech ? 0.6 : 0.9 });
        } else {
          setState('idle');
        }
      }
    } catch (err) {
      setState('error');
      const friendly = err.code === 'ai_not_configured'
        ? 'The AI service is not configured on the server yet.'
        : err.message || 'Something went wrong. Please try again.';
      addMessage('ai', `⚠️ ${friendly}`);
      setTimeout(() => setState('idle'), 2500);
    }
  };

  const toggleMic = () => {
    if (stt.listening) {
      stt.stop();
    } else {
      if (tts.speaking) tts.stopSpeaking();
      stt.start();
    }
  };

  const repeatLast = () => {
    if (!lastAiText || !tts.supported) {
      setNotice('Nothing to repeat yet, or voice playback is unsupported in this browser.');
      return;
    }
    tts.speak(lastAiText, { lang: language, rate: slowSpeech ? 0.6 : 0.9 });
  };

  const clearAll = () => {
    clearConversation();
    historyRef.current = [];
    setLastAiText('');
    setNotice('');
    tts.stopSpeaking();
  };

  const micStatus = stt.listening ? 'Listening… tap to stop' : 'Tap to speak';

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <DemoBanner>
        {aiLive === false && (
          <>AI service not configured on the server — replies are unavailable right now.</>
        )}
        {aiLive && (
          <>🤖 <strong>Live ILMU AI</strong> integration. Appointment bookings/queue numbers become
          real in Phase 5 — the assistant will never claim a booking was made.</>
        )}
        {aiLive === null && <>Checking AI service…</>}
      </DemoBanner>

      {stt.error && (
        <div className="notice" style={{ marginBottom: '1rem', borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>
          🎙️ {stt.error}
        </div>
      )}
      {!stt.supported && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          ℹ️ Voice input is not supported in this browser. Please use <strong>Chrome or Edge</strong> on
          desktop/Android, or type your message below — everything also works by text.
        </div>
      )}
      {notice && <div className="notice" style={{ marginBottom: '1rem' }}>{notice}</div>}

      <Receptionist state={state} />
      <div style={{ display: 'flex', justifyContent: 'center', margin: '0.8rem 0 1.2rem' }}>
        <VoiceWave active={state === 'listening' || state === 'speaking'} />
      </div>

      <p style={{ textAlign: 'center', color: 'var(--muted)', fontSize: '0.95rem', minHeight: 24 }}>
        🎙️ {micStatus}
        {stt.transcript && stt.listening && (
          <span style={{ display: 'block', color: 'var(--teal-700)', fontWeight: 600 }}>"{stt.transcript}"</span>
        )}
      </p>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginBottom: '1.2rem' }}>
        <MicButton active={stt.listening} onClick={toggleMic} disabled={state === 'thinking'} />
      </div>

      {/* Correct recognised speech before sending */}
      {stt.transcript && !stt.listening && (
        <div className="card" style={{ marginBottom: '1.2rem' }}>
          <p style={{ fontWeight: 600, marginBottom: 6 }}>Did we hear you correctly?</p>
          <input
            className="input"
            value={stt.transcript}
            onChange={(e) => stt.setTranscript(e.target.value)}
            aria-label="Correct the recognised speech"
          />
          <div style={{ display: 'flex', gap: '0.7rem', marginTop: '0.8rem' }}>
            <button
              className="btn btn-primary"
              onClick={() => { const t = stt.transcript; stt.setTranscript(''); submitMessage(t); }}
              disabled={!stt.transcript.trim()}
            >
              ✅ Send
            </button>
            <button className="btn btn-ghost" onClick={() => stt.setTranscript('')}>✖ Discard</button>
          </div>
        </div>
      )}

      <div className="grid grid-2" style={{ marginBottom: '1.4rem' }}>
        <button className="btn btn-secondary" onClick={repeatLast} disabled={!lastAiText}>🔁 Repeat instruction</button>
        <button
          className="btn btn-secondary"
          onClick={() => setSlowSpeech((s) => !s)}
          aria-pressed={slowSpeech}
        >
          🐢 Slow speech: {slowSpeech ? 'ON' : 'OFF'}
        </button>
        <button
          className="btn btn-secondary"
          onClick={() => setAutoSpeak((s) => !s)}
          aria-pressed={autoSpeak}
          disabled={!tts.supported}
        >
          🔊 Auto read-aloud: {autoSpeak ? 'ON' : 'OFF'}
        </button>
        {tts.speaking ? (
          <button className="btn btn-danger" onClick={() => tts.stopSpeaking()}>⏹ Stop voice</button>
        ) : (
          <button className="btn btn-ghost" onClick={pauseResumeSafe(tts)}>⏸ Pause voice</button>
        )}
      </div>

      <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', marginBottom: '1.4rem', flexWrap: 'wrap' }}>
        <label htmlFor="tts-lang" style={{ fontWeight: 600 }}>Voice language:</label>
        <select
          id="tts-lang"
          className="select"
          style={{ maxWidth: 220 }}
          value={language || 'en'}
          onChange={(e) => setLanguage(e.target.value)}
        >
          {LANGUAGES.map((l) => (
            <option key={l.code} value={l.code}>{l.native} ({l.enName})</option>
          ))}
        </select>
        {tts.supported && (() => {
          const { voice, exact } = tts.pickVoice ? tts.pickVoice(language || 'en') : { voice: null, exact: false };
          return voice ? (
            <span className={`badge ${exact ? 'badge-ok' : 'badge-warn'}`}>
              {exact ? `Voice found: ${voice.name}` : `No ${language} voice — using ${voice.name}`}
            </span>
          ) : (
            <span className="badge badge-warn">No installed voice for this language</span>
          );
        })()}
      </div>

      <h2 style={{ fontSize: '1.2rem' }}>Conversation</h2>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {conversation.length === 0 && (
          <div className="empty-state">
            <div className="big">💬</div>
            <p>Press the microphone or type below. Try: "Saya nak jumpa doktor esok pagi" or "药房在哪里？"</p>
          </div>
        )}
        {conversation.map((m, i) => (
          <div key={i} className={`bubble ${m.role === 'ai' ? 'ai' : 'user'}`}>
            {m.text}
          </div>
        ))}
        {state === 'thinking' && <div className="bubble ai">💭 …</div>}
      </div>

      <form
        className="card"
        style={{ marginTop: '1rem', display: 'flex', gap: '0.7rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          const t = textInput;
          setTextInput('');
          submitMessage(t);
        }}
      >
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="Or type your message here…"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          aria-label="Type a message"
          maxLength={500}
        />
        <button type="submit" className="btn btn-primary" disabled={!textInput.trim() || state === 'thinking'}>Send</button>
      </form>

      <div style={{ display: 'flex', gap: '0.8rem', marginTop: '1.2rem', flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" onClick={clearAll} disabled={!conversation.length}>
          🗑️ Clear conversation
        </button>
        <Link to="/app/help" className="btn btn-danger">🙋 Request human assistance</Link>
      </div>

      {demoMode && (
        <div className="demo-banner" style={{ marginTop: '1.2rem' }}>
          🧪 Demo session — Firebase not configured; the AI endpoint requires a signed-in account.
        </div>
      )}
    </div>
  );
}

function pauseResumeSafe(tts) {
  return () => {
    if (tts.speaking) tts.pause();
    else tts.resume();
  };
}
