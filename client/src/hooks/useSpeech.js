import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Web Speech API speech recognition (speech-to-text).
 * Browser support: Chrome/Edge (Chromium) implement webkitSpeechRecognition well;
 * Firefox and Safari support is limited/absent — callers must handle unsupported.
 * The selected recognition language maps from CareLingo's language codes.
 */
const STT_LOCALES = { en: 'en-MY', ms: 'ms-MY', ta: 'ta-IN', zh: 'zh-CN' };

export function useSpeechRecognition({ language, onResult }) {
  const [supported] = useState(() =>
    typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
  );
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);
  const recRef = useRef(null);
  const finalRef = useRef('');
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    if (!supported) return;
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.lang = STT_LOCALES[language] || 'en-MY';

    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) finalRef.current += r[0].transcript;
        else interim += r[0].transcript;
      }
      setTranscript((finalRef.current + ' ' + interim).trim());
    };
    rec.onerror = (event) => {
      const code = event.error;
      const messages = {
        'not-allowed': 'Microphone permission denied. Please allow microphone access in your browser settings.',
        'service-not-allowed': 'Microphone service blocked. Check browser permissions.',
        'no-speech': "I didn't catch that. Please try speaking again.",
        'audio-capture': 'No microphone found. Please connect a microphone.',
        network: 'Speech recognition network error. Please try again.',
      };
      setError(messages[code] || `Speech recognition error: ${code}`);
      // onend does not always fire after onerror — force-stop the engine and reset
      // listening state, delivering any transcript captured before the failure.
      try { rec.stop(); } catch { /* already stopped */ }
      try { rec.abort(); } catch { /* noop */ }
      setListening(false);
      const finalText = finalRef.current.trim();
      if (finalText && onResultRef.current) onResultRef.current(finalText);
      finalRef.current = '';
    };
    rec.onend = () => {
      setListening(false);
      const finalText = finalRef.current.trim();
      if (finalText && onResultRef.current) onResultRef.current(finalText);
      finalRef.current = '';
    };
    recRef.current = rec;
    return () => {
      try { rec.abort(); } catch { /* noop */ }
    };
  }, [supported, language]);

  const start = useCallback(() => {
    if (!supported || listening) return;
    setError(null);
    setTranscript('');
    finalRef.current = '';
    try {
      recRef.current.start();
      setListening(true);
    } catch {
      // start() throws if already started — safe to ignore
    }
  }, [supported, listening]);

  const stop = useCallback(() => {
    if (!supported || !listening) return;
    try { recRef.current.stop(); } catch { /* noop */ }
    setListening(false);
  }, [supported, listening]);

  return { supported, listening, transcript, error, start, stop, setTranscript };
}

/**
 * Web Speech API speech synthesis (text-to-speech).
 * Voice availability per language varies by OS/browser — checked at runtime;
 * unavailable languages fall back to the default voice with a warning flag.
 */
export function useSpeechSynthesis() {
  const [supported] = useState(() => typeof window !== 'undefined' && 'speechSynthesis' in window);
  const [voices, setVoices] = useState([]);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    if (!supported) return;
    const load = () => setVoices(window.speechSynthesis.getVoices());
    load();
    window.speechSynthesis.onvoiceschanged = load;
    return () => { window.speechSynthesis.onvoiceschanged = null; };
  }, [supported]);

  const pickVoice = useCallback((lang) => {
    const prefixes = { en: ['en-MY', 'en-SG', 'en-GB', 'en'], ms: ['ms-MY', 'ms'], ta: ['ta-IN', 'ta'], zh: ['zh-CN', 'zh-TW', 'zh'] };
    for (const p of prefixes[lang] || ['en']) {
      const v = voices.find((voice) => voice.lang.toLowerCase().startsWith(p.toLowerCase()));
      if (v) return { voice: v, exact: p.includes('-') };
    }
    return { voice: null, exact: false };
  }, [voices]);

  const speak = useCallback((text, { lang = 'en', rate = 0.9, onEnd } = {}) => {
    if (!supported || !text) return { voiceFound: false };
    window.speechSynthesis.cancel();
    const { voice, exact } = pickVoice(lang);
    const utter = new SpeechSynthesisUtterance(text);
    if (voice) utter.voice = voice;
    utter.lang = voice?.lang || { en: 'en-MY', ms: 'ms-MY', ta: 'ta-IN', zh: 'zh-CN' }[lang] || 'en-MY';
    utter.rate = rate;
    utter.pitch = 1;
    utter.onstart = () => setSpeaking(true);
    utter.onend = () => { setSpeaking(false); onEnd?.(); };
    utter.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utter);
    return { voiceFound: Boolean(voice), exact };
  }, [supported, pickVoice]);

  const stopSpeaking = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setSpeaking(false);
  }, [supported]);

  const pause = useCallback(() => {
    if (supported) window.speechSynthesis.pause();
  }, [supported]);

  const resume = useCallback(() => {
    if (supported) window.speechSynthesis.resume();
  }, [supported]);

  return { supported, voices, speaking, speak, stopSpeaking, pause, resume };
}
