import { useCallback, useEffect, useRef, useState } from 'react';
import { synthesizeSpeech, transcribeAudio } from '../services/aiClient';

/**
 * ILMU TTS (primary) + Web Speech synthesis (fallback).
 *
 * SPEECH PLAYBACK PATTERN — proven by the Audio Diagnostic panel:
 *   1. Fetch audio → create Blob → create object URL
 *   2. new Audio(objectUrl) → play() → wait for 'ended' event
 *   3. On ANY failure, fall back to browser speechSynthesis
 *   4. Only revoke the object URL after playback has fully ended
 *
 * The object URL must NOT be revoked while audio is still playing — revoking it
 * mid-playback silently kills the audio. This was the root cause of the
 * "receptionist produces no audible speech" regression.
 */
export function useCareLingoTts({ language, slow }) {
  const [ilmuAvailable, setIlmuAvailable] = useState(true);
  const [speaking, setSpeaking] = useState(false);
  const [lastError, setLastError] = useState(null);
  const audioRef = useRef(null);
  const urlRef = useRef(null);
  const webSpeech = useWebSpeechSynthesis();
  const speedRef = useRef(1.0);
  speedRef.current = slow ? 0.8 : 1.0;
  const langRef = useRef(language);
  langRef.current = language;

  // Stop all audio (ILMU audio element + browser speechSynthesis)
  const stopAll = useCallback(() => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
    webSpeech.stop();
    setSpeaking(false);
  }, []);

  // Language changed → stop current playback
  useEffect(() => { stopAll(); }, [language, stopAll]);

  /** Play an audio blob URL through an Audio element, resolving when playback ends. */
  const playAudioUrl = useCallback((url) => {
    return new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audioRef.current = audio;
      let settled = false;
      audio.onended = () => { if (!settled) { settled = true; resolve(); } };
      audio.onerror = () => { if (!settled) { settled = true; reject(new Error('audio_playback_failed')); } };
      audio.play().then(() => {}).catch((e) => {
        if (!settled) { settled = true; reject(new Error('audio_autoplay_blocked')); }
      });
    });
  }, []);

  /** Speak text via ILMU TTS, returning the object URL for later cleanup. */
  const speakIlmu = useCallback(async (text) => {
    const url = await synthesizeSpeech({ text, language: langRef.current, speed: speedRef.current });
    urlRef.current = url;
    // NOTE: Do NOT revoke the URL here — it must stay alive while audio plays.
    // It is revoked in stopAll() or when the next playback replaces it.
    await playAudioUrl(url);
  }, [playAudioUrl]);

  const speak = useCallback(async (text, { onEnd, lang: overrideLang } = {}) => {
    stopAll();
    setLastError(null);
    setSpeaking(true);
    const lang = overrideLang || langRef.current;
    const ws = webSpeech;
    try {
      // Tamil: browser speechSynthesis ta-IN is PRIMARY (Pallavi voice detected);
      // ILMU TTS is fallback when no Tamil browser voice is available.
      if (lang === 'ta' && ws.supported) {
        const { voice } = ws.pickVoice('ta');
        if (voice) {
          ws.speak(text, { lang: 'ta', rate: speedRef.current, onEnd });
          return;
        }
        // No Tamil browser voice → fall through to ILMU TTS
      }
      if (ilmuAvailable) {
        await speakIlmu(text);
      } else {
        ws.speak(text, { lang, rate: speedRef.current, onEnd });
      }
    } catch (err) {
      const code = err.code || err.message;
      if (['audio_autoplay_blocked', 'audio_playback_failed', 'speech_out_of_credits', 'speech_busy', 'speech_upstream_error', 'ai_not_configured'].includes(code) ||
          [402, 502, 503].includes(err.status)) {
        setIlmuAvailable(false);
        setLastError(code);
        // Fall back to browser speechSynthesis
        ws.speak(text, { lang, rate: speedRef.current, onEnd });
      } else {
        setLastError(code);
      }
    } finally {
      setSpeaking(false);
      onEnd?.();
    }
  }, [ilmuAvailable, speakIlmu, stopAll, webSpeech]);

  const pause = useCallback(() => {
    if (audioRef.current) audioRef.current.pause();
    else webSpeech.pause();
  }, [webSpeech]);

  const resume = useCallback(() => {
    if (audioRef.current) audioRef.current.play().catch(() => {});
    else webSpeech.resume();
  }, [webSpeech]);

  // Unmount-only cleanup — never fires on renders
  useEffect(() => () => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
  }, []);

  return { speaking, stop: stopAll, pause, resume, speak, ilmuAvailable, lastError, webSpeech, ttsProvider: ilmuAvailable ? 'ILMU' : 'browser' };
}

/** Web Speech synthesis wrapper (fallback path). */
function useWebSpeechSynthesis() {
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;
  const [voices, setVoices] = useState([]);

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

  const speak = useCallback((text, { lang = 'en', rate = 1.0, onEnd } = {}) => {
    if (!supported) { onEnd?.(); return { voiceFound: false }; }
    window.speechSynthesis.cancel();
    const { voice } = pickVoice(lang);
    const utter = new SpeechSynthesisUtterance(text);
    if (voice) utter.voice = voice;
    utter.lang = voice?.lang || lang;
    utter.rate = Math.min(1.2, Math.max(0.8, rate));
    utter.onend = () => onEnd?.();
    utter.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utter);
    return { voiceFound: Boolean(voice) };
  }, [supported, pickVoice]);

  const stop = useCallback(() => { if (supported) window.speechSynthesis.cancel(); }, [supported]);
  const pause = useCallback(() => { if (supported) window.speechSynthesis.pause(); }, [supported]);
  const resume = useCallback(() => { if (supported) window.speechSynthesis.resume(); }, [supported]);

  return { supported, voices, pickVoice, speak, stop, pause, resume };
}

/**
 * Voice input: ILMU ASR (primary, cross-browser via MediaRecorder) with
 * Web Speech recognition as fallback on Chromium.
 */
const STT_LOCALES = { en: 'en-MY', ms: 'ms-MY', ta: 'ta-IN', zh: 'zh-CN' };
const MAX_RECORD_MS = 60000;

export function useVoiceInput({ language, onTranscript, consentGiven }) {
  const webSpeechSupported = typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
  const mediaRecorderSupported = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  const [mode, setMode] = useState(null);
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const chunksRef = useRef([]);
  const wsRef = useRef(null);
  const wsFinalRef = useRef('');
  const supersededRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const langRef = useRef(language);
  langRef.current = language;

  const pickMime = () => {
    const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/aac'];
    return candidates.find((c) => MediaRecorder.isTypeSupported(c)) || '';
  };

  const cleanupStream = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
  };

  const cancelAll = useCallback(() => {
    supersededRef.current = true;
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try { recorderRef.current.onstop = null; recorderRef.current.stop(); } catch { /* noop */ }
    }
    recorderRef.current = null;
    if (wsRef.current) {
      try { wsRef.current.onend = null; wsRef.current.onresult = null; wsRef.current.abort(); } catch { /* noop */ }
      wsRef.current = null;
    }
    cleanupStream();
    setRecording(false);
    setProcessing(false);
  }, []);

  useEffect(() => { cancelAll(); setTranscript(''); setError(null); }, [language, cancelAll]);
  useEffect(() => { if (!consentGiven) cancelAll(); }, [consentGiven, cancelAll]);

  const stop = useCallback(() => {
    setRecording(false);
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    if (wsRef.current) { try { wsRef.current.stop(); } catch { /* noop */ } }
    setRecording(false);
  }, []);

  const startIlmu = useCallback(async () => {
    const mime = pickMime();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (supersededRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
    streamRef.current = stream;
    chunksRef.current = [];
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
    recorder.onstop = async () => {
      cleanupStream();
      setRecording(false);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      chunksRef.current = [];
      if (supersededRef.current) return;
      if (blob.size < 2000) return;
      setProcessing(true);
      try {
        const { text } = await transcribeAudio({ blob, language: langRef.current, mimeType: blob.type });
        if (!supersededRef.current && onTranscriptRef.current) onTranscriptRef.current(text);
      } catch (err) {
        if (supersededRef.current) return;
        if (err.code === 'asr_no_speech') setError("I couldn't hear any speech. Please try again.");
        else if (err.code === 'speech_out_of_credits') setError('Voice service is out of credits. Please type your message instead.');
        else setError(err.message || 'Speech recognition failed. Please try again.');
      } finally {
        setProcessing(false);
      }
    };
    recorder.onerror = () => { cleanupStream(); setRecording(false); setError('Recording failed. Please try again.'); };
    recorder.start();
    setRecording(true);
    timerRef.current = setTimeout(() => {
      if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    }, MAX_RECORD_MS);
  }, []);

  const startWebSpeech = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = STT_LOCALES[langRef.current] || 'en-MY';
    wsFinalRef.current = '';
    supersededRef.current = false;
    rec.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const r = event.results[i];
        if (r.isFinal) wsFinalRef.current += r[0].transcript;
        else interim += r[0].transcript;
      }
      setTranscript((wsFinalRef.current + ' ' + interim).trim());
    };
    rec.onerror = (event) => {
      const messages = {
        'not-allowed': 'Microphone permission denied. Please allow microphone access in your browser settings.',
        'service-not-allowed': 'Microphone service blocked. Check browser permissions.',
        'no-speech': "I didn't catch that. Please try again.",
        'audio-capture': 'No microphone found. Please connect a microphone.',
        network: 'Speech recognition network error. Please try again, or type your message.',
      };
      setError(messages[event.error] || `Speech recognition error: ${event.error}`);
      setRecording(false);
      try { rec.stop(); rec.abort(); } catch { /* noop */ }
      const finalText = wsFinalRef.current.trim();
      if (finalText && onTranscriptRef.current) onTranscriptRef.current(finalText);
      wsFinalRef.current = '';
    };
    rec.onend = () => {
      setRecording(false);
      const finalText = wsFinalRef.current.trim();
      if (finalText && onTranscriptRef.current) onTranscriptRef.current(finalText);
      wsFinalRef.current = '';
    };
    wsRef.current = rec;
    rec.start();
    setRecording(true);
  }, []);

  const start = useCallback(async () => {
    if (recording) return;
    if (!consentGiven) { setError('Please allow voice features first.'); return; }
    setError(null);
    setTranscript('');
    supersededRef.current = false;
    if (recorderRef.current || wsRef.current || streamRef.current) cancelAll();
    try {
      if (mediaRecorderSupported) {
        setMode('ilmu');
        await startIlmu();
      } else if (webSpeechSupported) {
        setMode('webspeech');
        startWebSpeech();
      } else {
        setError('Voice input is not supported in this browser. Please type your message.');
      }
    } catch (err) {
      const name = err?.name || '';
      if (name === 'NotAllowedError') setError('Microphone permission denied. Please allow microphone access and try again.');
      else if (name === 'NotFoundError') setError('No microphone found. Please connect a microphone.');
      else setError('Could not start recording: ' + (err.message || 'unknown error'));
      cleanupStream();
      setRecording(false);
    }
  }, [recording, consentGiven, mediaRecorderSupported, webSpeechSupported, startIlmu, startWebSpeech, cancelAll]);

  const submitTranscript = useCallback(() => {
    const t = transcript.trim();
    if (!t) return null;
    setTranscript('');
    return t;
  }, [transcript]);

  return {
    supported: mediaRecorderSupported || webSpeechSupported,
    webSpeechSupported,
    mode, recording, processing, transcript, error,
    setTranscript, start, stop, cancelAll, submitTranscript,
  };
}
