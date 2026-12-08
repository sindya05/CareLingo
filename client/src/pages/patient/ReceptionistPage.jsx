import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Receptionist, { VoiceWave, MicButton } from '../../components/Receptionist';
import DemoBanner from '../../components/DemoBanner';
import { useApp, LANGUAGES } from '../../context/AppContext';
import { tFor } from '../../i18n/strings';
import { useAuth } from '../../context/AuthContext';
import { useCareLingoTts, useVoiceInput } from '../../hooks/useCareLingoVoice';
import { sendReceptionistMessage, aiStatus } from '../../services/aiClient';
import AudioDiagnostic from '../../components/AudioDiagnostic';

/** Route targets for NON-actionable intents only (actionable ones run in-chat). */
const NAV_TARGETS = {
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

/**
 * Shared Quick Actions — ONE config for all languages with localized labels and the
 * exact messages the deterministic pipeline understands. Every language gets the same
 * actions; no per-language business logic.
 */
const QUICK_ACTIONS = [
  { key: 'book', message: { en: 'I want to book an appointment', ms: 'Saya nak buat temu janji', ta: 'எனக்கு முன்பதிவு செய்யவும்', zh: '我要预约' }, icon: '📅' },
  { key: 'view', message: { en: 'What are my appointments?', ms: 'Apakah temu janji saya?', ta: 'என் முன்பதிவுகள் என்ன?', zh: '我的预约有哪些？' }, icon: '📋' },
  { key: 'queue', message: { en: 'What is my queue number?', ms: 'Berapa nombor giliran saya?', ta: 'என் வரிசை எண் என்ன?', zh: '我的排队号码是多少？' }, icon: '🔢' },
  { key: 'family', message: { en: 'Did my family reply?', ms: 'Adakah keluarga saya sudah balas?', ta: 'என் குடும்பம் பதிலளித்துள்ளதா?', zh: '我的家人回复了吗？' }, icon: '👨‍👩‍👧' },
  { key: 'scan', message: { en: 'Scan my appointment card', ms: 'Imbas kad temu janji saya', ta: 'என் முன்பதிவு அட்டையை ஸ்கேன் செய்யவும்', zh: '扫描我的预约卡' }, icon: '🎫' },
  { key: 'human', message: { en: 'I want to speak to clinic staff', ms: 'Saya nak bercakap dengan staf klinik', ta: 'எனக்கு கிளினிக் ஊழியருடன் பேச வேண்டும்', zh: '我想和诊所员工交谈' }, icon: '🙋' },
];

export default function ReceptionistPage() {
  const navigate = useNavigate();
  const { language, setLanguage, conversation, addMessage, clearConversation } = useApp();
  const t = tFor(language);
  const { user, demoMode } = useAuth();
  const [state, setState] = useState('idle'); // idle|listening|processing|speaking|error
  const [textInput, setTextInput] = useState('');
  const [slowSpeech, setSlowSpeech] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true); // voice mode: speaks every reply automatically
  const [voiceMode, setVoiceMode] = useState(true); // UI toggle mirroring autoSpeak (mute control)
  const [aiLive, setAiLive] = useState(null);
  const [notice, setNotice] = useState('');
  const [lastAiText, setLastAiText] = useState('');
  const [pendingTranscript, setPendingTranscript] = useState(''); // awaiting correction/confirm
  const [voiceConsent, setVoiceConsent] = useState(() => sessionStorage.getItem('cl_voice_consent') === 'yes');
  const [voiceActivated, setVoiceActivated] = useState(() => sessionStorage.getItem('cl_voice_activated') === 'yes');
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [taskLabel, setTaskLabel] = useState(null); // operation-specific processing text
  const [retryText, setRetryText] = useState(null); // last error message for the Retry button
  const logRef = useRef(null);
  const historyRef = useRef([]);
  const busyRef = useRef(false);
  const pendingNonceRef = useRef(null); // nonce of the server-side pending proposal
  const pendingExpiresRef = useRef(null);

  /** Render a structured action card inside the conversation. */
  const addActionCard = (action) => {
    if (!action) return;
    let card = null;
    if (action.action === 'confirm_booking') {
      const b = action.booking;
      if (b.available === null && b.periodOptions?.length) {
        // Preference-only proposal (patient said "morning", no exact time) — show
        // selectable available times, NOT an "unavailable" card.
        card = {
          kind: 'options',
          title: '🕘 Available ' + (b.period || '') + ' appointments — pick a time',
          rows: [
            ['Clinic', b.clinic],
            ['Date', b.date],
            ...(b.doctors?.length ? [['Doctor', b.doctors[0].name]] : []),
          ],
          selectableTimes: b.periodOptions,
        };
      } else {
        card = {
          kind: b.available ? 'confirm' : 'unavailable',
          title: b.available ? '📅 Appointment proposal — confirm?' : '📅 Requested time unavailable',
          rows: [
            ['Clinic', b.clinic],
            ['Date', b.date],
            ['Time', b.time || '—'],
            ...(b.doctors?.length ? [['Doctor', b.doctors[0].name]] : []),
          ],
          alternatives: b.available ? [] : (b.alternatives || []),
          timeNotOffered: b.timeNotOffered,
        };
      }
    } else if (action.action === 'booking_confirmed') {
      const a = action.appointment;
      card = {
        kind: 'confirmed',
        title: '✅ Appointment booked',
        rows: [
          ['Reference', a.reference],
          ['Clinic', a.clinic],
          ['Doctor', a.doctor || '—'],
          ['Date', a.date],
          ['Time', a.time],
        ],
      };
    } else if (action.action === 'cancel_done') {
      card = {
        kind: 'done',
        title: '🚫 Appointment cancelled',
        rows: [['Reference', action.appointment.reference], ['Date', action.appointment.date], ['Time', action.appointment.time]],
      };
    } else if (action.action === 'reschedule_done') {
      card = {
        kind: 'done',
        title: '📅 Appointment rescheduled',
        rows: [['Reference', action.appointment.reference], ['New date', action.appointment.date], ['New time', action.appointment.time], ['Doctor', action.appointment.doctor || '—']],
      };
    } else if (action.action === 'my_appointments' && action.rescheduleAsk) {
      // Orchestrator located the appointment — shows which one and asks for the new slot
      card = {
        kind: 'list',
        title: '📋 Appointment found — what would you like to change it to?',
        rows: (action.upcoming || []).slice(0, 4).map((a) => [`${a.date} ${a.time}`, `${a.doctorName || ''} (${a.reference})`]),
      };
    } else if (action.action === 'confirm_reschedule') {
      // Multi-step proposal: old → new, plus real alternatives when taken/closed
      card = {
        kind: action.available === false ? 'unavailable' : 'confirm',
        title: action.available === false
          ? (action.closed ? '📅 Clinic closed on the requested day' : '📅 Requested time unavailable')
          : '📅 Reschedule proposal — confirm?',
        rows: [
          ...(action.available !== false ? [
            ['From', `${action.appointment.date} ${action.appointment.time}`],
            ['To', `${action.newDate} ${action.newTime}`],
            ['Reference', action.appointment.reference],
          ] : [['Requested', `${action.newDate} ${action.newTime}`]]),
        ],
        alternatives: action.available === false ? (action.alternatives || []) : [],
      };
    } else if (action.action === 'family_list') {
      card = {
        kind: 'list',
        title: '👨‍👩‍👧 Your linked family members',
        rows: (action.family || []).map((f) => [f.name || 'Family member', (f.permissions || []).length + ' permissions']),
      };
    } else if (action.action === 'family_assistance_sent') {
      card = {
        kind: 'done',
        title: '🙋 Assistance request sent',
        rows: [
          ['Type', (action.assistanceType || 'other').replace(/_/g, ' ')],
          ['Notified', `${action.familyCount} family member(s)`],
        ],
      };
    } else if (action.action === 'notifications_list') {
      card = {
        kind: 'list',
        title: '🔔 Your notifications',
        rows: (action.notifications || []).slice(0, 4).map((n) => [n.title, n.body?.slice(0, 60) || '']),
      };
    } else if (action.action === 'my_appointments') {
      card = {
        kind: 'list',
        title: '📋 Your upcoming appointments',
        rows: (action.upcoming || []).slice(0, 4).map((a) => [`${a.date} ${a.time}`, `${a.doctorName || ''} (${a.reference})`]),
      };
    } else if (action.action === 'queue_status') {
      const q = action.queue || {};
      card = {
        kind: 'done',
        title: '🔢 Queue status',
        rows: [
          ...(q.myNumber ? [['Your number', `#${q.myNumber}`]] : []),
          ['Now serving', q.currentServing != null ? `#${q.currentServing}` : '—'],
          ...(q.patientsAhead != null ? [['Patients ahead', String(q.patientsAhead)]] : []),
          ...(q.queueOpen === false ? [['Status', 'Queue not open today']] : []),
        ],
      };
    } else if (action.action === 'checked_in') {
      card = {
        kind: 'done',
        title: '✅ Checked in',
        rows: [['Your queue number', `#${action.queue.number}`], ['Patients ahead', String(action.queue.patientsAhead)]],
      };
    } else if (action.action === 'error') {
      const msgs = {
        slot_taken: 'That time was just taken. Available alternatives:',
        past_date: 'That date is in the past.',
        invalid_date: "I couldn't understand that date.",
        no_appointment: 'You have no upcoming appointments to modify.',
        duplicate_appointment: 'You already have an appointment at that time.',
        forbidden: 'You are not allowed to modify that appointment.',
      };
      card = {
        kind: 'error',
        title: '⚠️ ' + (msgs[action.code] || 'Action failed'),
        alternatives: action.alternatives || [],
        rows: [],
      };
    }
    if (card) addMessage('card', '', card);
  };

  const tts = useCareLingoTts({ language, slow: slowSpeech });

  const submitMessageRef = useRef(null);

  const voice = useVoiceInput({
    language,
    consentGiven: voiceConsent,
    onTranscript: (text) => {
      // Never auto-send: show transcript for patient review/correction first.
      // In continuous mode, also stop the conversation loop while the patient reviews.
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
    if (intent === 'get_scanned_appointments' || intent === 'read_scanned_appointment' || intent === 'next_hospital_appointment') return false; // handled by action card
    if (intent === 'remind_scanned_appointment') { navigate('/app/scan/history'); return true; }
    if (intent === 'navigate_route' && entities.destination) { navigate('/app/navigator'); return true; }
    if (intent.startsWith('navigate_')) { navigate('/app/navigator'); return true; }
    // Actionable intents (booking/cancel/reschedule/queue/check-in) run in-chat via the
    // dispatcher — no redirect. The action card is rendered by the caller.
    return false;
  };

  const speakReply = (text, lang) => {
    if (autoSpeak && tts) {
      tts.speak(text, { lang: lang || language || 'en' }); // spoken in the reply's language
    } else {
      setState('idle');
    }
  };

  const TASK_LABELS = [
    // [regex over user text, processing label] — matches the operation the backend runs
    [/reschedul|move|change.*(appointment|time|date)|மாத்த|tukar/i, 'Rescheduling your appointment…'],
    [/cancel|batalkan|batal|取消|ரத்து/i, 'Cancelling your appointment…'],
    [/book|appointment|doctor|clinic|பாக்க|tempahan|预约/i, 'Checking appointments & availability…'],
    [/queue|number|serving|check ?in|வரிசை|nombor|排队/i, 'Retrieving queue information…'],
    [/family|daughter|son|caregiver|குடும்ப|keluarga|家人/i, 'Contacting Family Bridge…'],
    [/notif|message|reply/i, 'Retrieving your notifications…'],
    [/scan|card|அட்டை|kad/i, 'Reading your appointment cards…'],
    [/where|navigate|pharmacy|toilet|counter|எங்கே|jalan/i, 'Finding your way…'],
  ];
  const taskLabelFor = (text) => (TASK_LABELS.find(([re]) => re.test(text || '')) || [])[1] || null;

  const submitMessage = async (text) => {
    const msg = (text || '').trim();
    if (!msg || busyRef.current) return; // duplicate submission guard
    busyRef.current = true;
    tts.stop(); // prevent overlapping playback
    addMessage('user', msg);
    historyRef.current.push({ role: 'user', text: msg });
    setTaskLabel(taskLabelFor(msg));
    setState('processing');
    setNotice('');
    try {
      const result = await sendReceptionistMessage({
        message: msg, language,
        history: historyRef.current.slice(-10),
        pendingNonce: pendingNonceRef.current,
      });
      // Track ONLY the nonce — the proposal payload lives on the server
      pendingNonceRef.current = result.pendingNonce || null;
      pendingExpiresRef.current = result.pendingExpiresAt || null;
      addMessage('ai', result.reply);
      historyRef.current.push({ role: 'ai', text: result.reply });
      setLastAiText(result.reply);

      // Render structured action cards inside the conversation.
      // Avatar shows "performing" while a state-changing tool executes server-side.
      const performing = result.action && ['booking_confirmed', 'cancel_done', 'reschedule_done', 'checked_in'].includes(result.action.action);
      if (result.action) {
        addActionCard(result.action);
      }

      // Voice-first: ALWAYS speak the final reply (grounded in the real action result —
      // references, dates, statuses), even when the intent navigates. The spoken result is
      // the primary channel for elderly users.
      if (performing) {
        setTaskLabel('Completing your request…');
        setState('performing');
      }
      setRetryText(null); // success clears the retry affordance
      speakReply(result.reply, result.replyLanguage);
    } catch (err) {
      // Error recovery: keep the transcript + task context, explain simply, offer a
      // one-tap retry, and SPEAK the explanation aloud (voice-first users).
      setState('error');
      const msg = err.message || 'Something went wrong. Please try again.';
      addMessage('ai', `⚠️ ${msg}`);
      historyRef.current.push({ role: 'ai', text: `⚠️ ${msg}` });
      setLastAiText(msg);
      setRetryText(msg);
      if (autoSpeak && tts) tts.speak(msg, { lang: language || 'en' }); else setState('idle');
    } finally {
      busyRef.current = false;
      setTaskLabel(null);
    }
  };
  submitMessageRef.current = submitMessage;

  const toggleMic = async () => {
    // Allow interrupting AI playback with a new recording
    if (tts.speaking) tts.stop();
    if (voice.recording) { voice.stop(); return; }
    if (voice.processing) { voice.cancelAll(); return; }
    // One-click activation: the first microphone press grants consent, unlocks audio
    // and starts listening — no separate "Enable Voice" click required.
    if (!voiceConsent) {
      grantVoiceConsent();
      tts.unlockAudio();
      try {
        await tts.speak('Hello! I am your CareLingo voice assistant. How can I help you today?');
        sessionStorage.setItem('cl_voice_activated', 'yes');
        setVoiceActivated(true);
      } catch (err) {
        setShowDiagnostics(true);
      }
    }
    await voice.start();
  };

  const grantVoiceConsent = () => {
    sessionStorage.setItem('cl_voice_consent', 'yes');
    setVoiceConsent(true);
  };

  // ---- Voice activation: play a short welcome message within the user gesture ----
  // This unlocks browser audio playback for subsequent async-initiated audio.
  const activateVoice = async () => {
    grantVoiceConsent();
    tts.unlockAudio();
    try {
      await tts.speak('Hello! I am your CareLingo voice assistant. How can I help you today?');
      sessionStorage.setItem('cl_voice_activated', 'yes');
      setVoiceActivated(true);
    } catch (err) {
      // If playback fails, show the diagnostic panel so the patient can find the exact issue
      setShowDiagnostics(true);
    }
  };

  // ---- Continuous conversation mode: mic resumes after every spoken reply ----
  // The loop pauses while: TTS is playing, the mic is active, a transcript is pending
  // review, or a message is being processed. It resumes only when everything is idle.
  const [continuousMode, setContinuousMode] = useState(false);
  const canResumeListening = continuousMode && voiceConsent
    && !tts.speaking && !voice.recording && !voice.processing
    && !pendingTranscript && !busyRef.current;

  useEffect(() => {
    if (!canResumeListening) return;
    const timer = setTimeout(() => {
      if (continuousMode && voiceConsent && !tts.speaking && !voice.recording && !voice.processing && !pendingTranscript) {
        voice.start().catch(() => {});
      }
    }, 1200); // brief gap so the AI's tail-end audio fully flushes
    return () => clearTimeout(timer);
  }, [canResumeListening, tts.speaking, voice.recording, voice.processing, pendingTranscript, continuousMode, voiceConsent]); // eslint-disable-line react-hooks/exhaustive-deps

  const stopConversation = () => {
    setContinuousMode(false);
    voice.cancelAll();
    tts.stop();
    setState('idle');
    setNotice('');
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

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <DemoBanner>
        {aiLive === false && <>AI service not configured on the server — replies are unavailable right now.</>}
        {aiLive && <>🤖 <strong>Live ILMU AI</strong> + <strong>ILMU voice services</strong>. Connected to <strong>CareLingo Demo Clinic</strong> — a fictional demonstration clinic, not a real hospital.</>}
        {aiLive === null && <>Checking AI service…</>}
      </DemoBanner>

      {/* Voice privacy consent + activation — required once per session */}
      {!voiceConsent && (
        <div className="card" style={{ marginBottom: '1.2rem' }}>
          <h3>🎤 Enable Voice Assistant</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.98rem' }}>
            Tap the button below to activate voice. I will speak to you and listen to your voice.
            Your recordings are <strong>never stored</strong>. You can also type your message instead.
          </p>
          <button
            className="btn btn-primary btn-lg"
            style={{ width: '100%', fontSize: '1.2rem' }}
            onClick={activateVoice}
          >
            🔊 Enable Voice Assistant
          </button>
          <div style={{ marginTop: '0.6rem' }}>
            <button className="btn btn-ghost" onClick={() => { grantVoiceConsent(); setShowDiagnostics(true); }}>
              🔧 Having audio problems? Run diagnostics
            </button>
          </div>
        </div>
      )}

      {/* Voice activated confirmation — shows the patient that speech works */}
      {voiceConsent && !voiceActivated && (
        <div className="card" style={{ marginBottom: '1.2rem' }}>
          <h3>🔊 Test voice playback</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.98rem' }}>
            Tap the button to hear a short test message. This confirms your device can play the AI's voice.
          </p>
          <button
            className="btn btn-primary btn-lg"
            style={{ width: '100%', fontSize: '1.2rem' }}
            onClick={activateVoice}
          >
            🔊 Test voice playback
          </button>
          <div style={{ marginTop: '0.6rem' }}>
            <button className="btn btn-ghost" onClick={() => setShowDiagnostics(true)}>
              🔧 Audio not working? Run diagnostics
            </button>
          </div>
        </div>
      )}

      {showDiagnostics && <AudioDiagnostic language={language || 'en'} onClose={() => setShowDiagnostics(false)} />}

      {(voice.error || tts.lastError) && (() => {
        const ttsMessages = {
          speech_out_of_credits: 'Voice service is temporarily unavailable (out of credits). Text display continues normally.',
          audio_autoplay_blocked: 'Your browser blocked audio playback. Please interact with the page and try again.',
          audio_playback_failed: 'Audio playback failed. Please check your volume settings.',
          speech_busy: 'Voice service is busy. Please try again in a moment.',
          speech_upstream_error: 'Voice service had an error. Please try again.',
          ilmu_unavailable: 'Voice service is using your browser voice instead of the cloud voice.',
        };
        const code = tts.lastError;
        const msg = voice.error || (code && ttsMessages[code]) || 'Voice service issue — using browser fallback or text.';
        return (
          <div className="notice" style={{ marginBottom: '1rem', borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
            <span>🎙️ {msg}</span>
            <button className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', minHeight: 36, flexShrink: 0 }} onClick={() => { tts.stop(); tts.speak(lastAiText); }} disabled={!lastAiText}>
              🔊 Retry
            </button>
          </div>
        );
      })()}
      {!voice.supported && (
        <div className="notice" style={{ marginBottom: '1rem' }}>
          ℹ️ Voice input is not supported in this browser. Please type your message below — everything also works by text.
        </div>
      )}
      {notice && <div className="notice" style={{ marginBottom: '1rem' }}>{notice}</div>}

      <Receptionist state={state} taskLabel={taskLabel} />
      {retryText && (
        <div style={{ display: 'flex', justifyContent: 'center', margin: '0.4rem 0' }}>
          <button
            className="btn btn-secondary"
            style={{ minHeight: 48 }}
            onClick={() => {
              // Retry resends the patient's LAST message (transcript preserved in history)
              const lastUser = [...historyRef.current].reverse().find((m) => m.role === 'user');
              setRetryText(null);
              if (lastUser) submitMessageRef.current(lastUser.text);
            }}
          >
            🔄 Retry last request
          </button>
        </div>
      )}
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
        <button
          className="btn btn-secondary"
          onClick={() => { const next = !voiceMode; setVoiceMode(next); setAutoSpeak(next); }}
          aria-pressed={voiceMode}
        >
          🔊 Voice replies: {voiceMode ? 'ON' : 'MUTED'}
        </button>
        {continuousMode
          ? <button className="btn btn-danger" onClick={stopConversation}>⏹ Stop conversation</button>
          : <button
              className="btn btn-secondary"
              onClick={() => { if (!voiceConsent) { setNotice('Please allow voice features first.'); return; } setContinuousMode(true); voice.start().catch(() => {}); }}
              aria-pressed={continuousMode}
            >
              🔄 Continuous conversation: OFF
            </button>}
      </div>

      <div style={{ display: 'flex', gap: '0.7rem', alignItems: 'center', marginBottom: '1.4rem', flexWrap: 'wrap' }}>
        <label htmlFor="tts-lang" style={{ fontWeight: 600 }}>{t('ai.voiceLanguage')}</label>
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
        {(() => {
          // Debug badge: TTS playback status for debugging audible-speech issues
          if (tts.speaking) return <span className="badge badge-ok">🔊 TTS: playing audio</span>;
          if (tts.lastError) return <span className="badge badge-warn">🔊 TTS error: {tts.lastError}</span>;
          return <span className="badge badge-ok">🔊 TTS: ready ({tts.ilmuAvailable ? 'ILMU' : 'browser'})</span>;
        })()}
      </div>

      {/* Shared Quick Actions — same actions in every language (large, accessible) */}
      {(language === 'ta' || language === 'ms' || language === 'zh') && (
        <div className="card" style={{ marginBottom: '1.4rem' }}>
          <h3>
            {language === 'ta' ? 'விரைவு விருப்பங்கள்' : language === 'ms' ? 'Tindakan pantas' : '快捷操作'}
            {' (Quick actions)'}
          </h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>
            {language === 'ta'
              ? 'குரல் அங்கீகாரம் தமிழில் சில நேரம் தவறாக இருக்கலாம் — இந்த பெரிய பொத்தான்களை பயன்படுத்தவும். (Voice recognition can be unreliable — use these large buttons instead.)'
              : language === 'ms'
                ? 'Pengecaman suara mungkin tidak tepat — gunakan butang besar ini. (Voice recognition can be unreliable — use these large buttons instead.)'
                : '语音识别可能不准确 — 请使用这些大按钮。(Voice recognition can be unreliable — use these large buttons instead.)'}
          </p>
          <div className="grid grid-2">
            {QUICK_ACTIONS.map((a) => (
              <button key={a.key} className="lang-card" style={{ fontSize: '1.15rem', padding: '1.1rem', textAlign: 'left' }} onClick={() => submitMessage(a.message[language] || a.message.en)}>
                {a.icon} {a.message[language] || a.message.en}
              </button>
            ))}
          </div>
        </div>
      )}

      <h2 style={{ fontSize: '1.2rem' }}>{t('ai.conversation')}</h2>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {conversation.length === 0 && (
          <div className="empty-state">
            <div className="big">💬</div>
            <p>Press the microphone or type below. Try: "Saya nak jumpa doktor esok pagi" or "药房在哪里？"</p>
          </div>
        )}
        {conversation.map((m, i) => m.role === 'card' ? (
          <div key={i} className="card" style={{ alignSelf: 'stretch', maxWidth: '95%' }}>
            <h3 style={{ margin: '0 0 0.5rem' }}>{m.card.title}</h3>
            {m.card.rows.map((r, j) => (
              <div key={j} style={{ display: 'flex', justifyContent: 'space-between', gap: '1rem', borderBottom: '1px solid var(--line)', padding: '0.3rem 0' }}>
                <span style={{ color: 'var(--muted)' }}>{r[0]}</span>
                <span style={{ fontWeight: 600 }}>{r[1]}</span>
              </div>
            ))}
            {(m.card.alternatives || []).length > 0 && (
              <div style={{ marginTop: '0.6rem' }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Available alternatives:</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {m.card.alternatives.map((a, j) => <span key={j} className="badge">{typeof a === 'string' ? a : (a.date || a)}</span>)}
                </div>
              </div>
            )}
            {(m.card.selectableTimes || []).length > 0 && (
              <div style={{ marginTop: '0.6rem' }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Available times — tap to choose:</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                  {m.card.selectableTimes.map((tm) => (
                    <button
                      key={tm}
                      type="button"
                      className="btn btn-secondary"
                      style={{ minHeight: 44, padding: '0.3rem 0.9rem' }}
                      onClick={() => submitMessage(String(tm))}
                    >
                      🕐 {tm}
                    </button>
                  ))}
                </div>
                <div style={{ color: 'var(--muted)', fontSize: '0.88rem', marginTop: 4 }}>
                  Picking a time shows a booking proposal — nothing is booked until you confirm.
                </div>
              </div>
            )}
            {m.card.kind === 'confirm' && (
              <div style={{ marginTop: '0.8rem', color: 'var(--muted)', fontSize: '0.92rem' }}>
                Say "yes" to confirm, or tell me what to change.
              </div>
            )}
          </div>
        ) : (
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
          placeholder={t('ai.typePlaceholder')}
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          aria-label={t('ai.send')}
          maxLength={500}
        />
        <button type="submit" className="btn btn-primary" disabled={!textInput.trim() || busyRef.current}>{t('ai.send')}</button>
      </form>

      <div style={{ display: 'flex', gap: '0.8rem', marginTop: '1.2rem', flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" onClick={clearAll} disabled={!conversation.length}>{t('ai.clear')}</button>
        <Link to="/app/help" className="btn btn-danger">{t('ai.requestHuman')}</Link>
      </div>

      {demoMode && (
        <div className="demo-banner" style={{ marginTop: '1.2rem' }}>
          🧪 Demo session — Firebase not configured; the AI endpoints require a signed-in account.
        </div>
      )}
    </div>
  );
}
