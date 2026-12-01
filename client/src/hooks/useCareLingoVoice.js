import { useCallback, useEffect, useRef, useState } from 'react';
import { synthesizeSpeech, transcribeAudio } from '../services/aiClient';

/**
 * ILMU TTS (primary, works on every device) + Web Speech synthesis (fallback).
 * ILMU speed range is officially 0.8–1.2; slow mode maps to 0.8 (never 0.6).
 * Playbacks are serialised — starting a new one cancels the previous.
 */
export function useCareLingoTts({ language, slow }) {
  const [ilmuAvailable, setIlmuAvailable] = useState(true); // assume ok until a failure
  const [speaking, setSpeaking] = useState(false);
  const [lastError, setLastError] = useState(null);
  const audioRef = useRef(null);
  const urlRef = useRef(null);
  const webSpeech = useWebSpeechSynthesis();
  const speedRef = useRef(1.0);
  speedRef.current = slow ? 0.8 : 1.0; // within official 0.8–1.2

  const cleanupUrl = () => {
    if (urlRef.current) { URL.revokeObjectURL(urlRef.current); urlRef.current = null; }
  };

  const stopAll = useCallback(() => {
    if (audioRef.current) { audioRef.current.pause(); audioRef.current = null; }
    cleanupUrl();
    webSpeech.stop();
    setSpeaking(false);
  }, [webSpeech]);

  const speakIlmu = useCallback(async (text) => {
    const url = await synthesizeSpeech({ text, language, speed: speedRef.current });
    cleanupUrl();
    urlRef.current = url;
    await new Promise((resolve, reject) => {
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = resolve;
      audio.onerror = () => reject(new Error('audio_playback_failed'));
      audio.play().catch(reject);
    });
    audioRef.current = null;
    cleanupUrl();
  }, [language]);

  const speak = useCallback(async (text, { onEnd } = {}) => {
    stopAll();
    setLastError(null);
    setSpeaking(true);
    try {
      if (ilmuAvailable) {
        await speakIlmu(text);
      } else {
        // Fallback: browser voice (may be missing for some languages — flagged by caller)
        webSpeech.speak(text, { lang: language, rate: speedRef.current, onEnd });
      }
    } catch (err) {
      if (err.code === 'speech_out_of_credits' || err.code === 'speech_busy' ||
          err.code === 'speech_upstream_error' || err.code === 'ai_not_configured' ||
          err.status === 402 || err.status === 502 || err.status === 503) {
        // ILMU unavailable → permanently prefer Web Speech until reload
        setIlmuAvailable(false);
        setLastError(err.code || 'ilmu_unavailable');
        await new Promise((resolve) => {
          webSpeech.speak(text, { lang: language, rate: speedRef.current, onEnd: resolve });
        });
      } else {
        setLastError(err.code || err.message);
      }
    } finally {
      setSpeaking(false);
      onEnd?.();
    }
  }, [ilmuAvailable, speakIlmu, stopAll, webSpeech, language]);

  const pause = useCallback(() => {
    if (audioRef.current) audioRef.current.pause();
    else webSpeech.pause();
  }, [webSpeech]);

  const resume = useCallback(() => {
    if (audioRef.current) audioRef.current.play().catch(() => {});
    else webSpeech.resume();
  }, [webSpeech]);

  useEffect(() => () => stopAll(), [stopAll]);

  return { speaking, stop: stopAll, pause, resume, speak, ilmuAvailable, lastError, webSpeech };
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
    utter.rate = Math.min(1.2, Math.max(0.8, rate)); // keep within ILMU-equivalent range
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
 * - picks a supported MediaRecorder format dynamically
 * - 60 s max duration guard
 * - audio exists only in memory; the Blob is discarded after transcription
 */
const STT_LOCALES = { en: 'en-MY', ms: 'ms-MY', ta: 'ta-IN', zh: 'zh-CN' };
const MAX_RECORD_MS = 60000;

export function useVoiceInput({ language, onTranscript, consentGiven }) {
  const webSpeechSupported = typeof window !== 'undefined' && ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
  const mediaRecorderSupported = typeof window !== 'undefined' && typeof MediaRecorder !== 'undefined' && navigator.mediaDevices?.getUserMedia;

  const [mode, setMode] = useState(null);        // 'ilmu' | 'webspeech' | null (decided on start)
  const [recording, setRecording] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [error, setError] = useState(null);
  const [consentNeeded, setConsentNeeded] = useState(true);
  const recorderRef = useRef(null);
  const streamRef = useRef(null);
  const timerRef = useRef(null);
  const chunksRef = useRef([]);
  const wsRef = useRef(null);
  const wsFinalRef = useRef('');
  const doneRef = useRef(false);
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;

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

  const stop = useCallback(() => {
    if (recorderRef.current && recorderRef.current.state !== 'inactive') recorderRef.current.stop();
    if (wsRef.current) { try { wsRef.current.stop(); } catch { /* noop */ } }
    setRecording(false);
  }, []);

  const startIlmu = useCallback(async () => {
    const mime = pickMime();
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    streamRef.current = stream;
    chunksRef.current = [];
    doneRef.current = false;
    const recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
    recorder.ondataavailable = (e) => { if (e.data.size > 0) chunksRef.current.push(e.data); };
    recorder.onstop = async () => {
      cleanupStream();
      setRecording(false);
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || 'audio/webm' });
      chunksRef.current = [];
      if (blob.size < 2000 || doneRef.current) return; // too short or already superseded
      setProcessing(true);
      try {
        const { text } = await transcribeAudio({ blob, language, mimeType: blob.type });
        if (!doneRef.current && onTranscriptRef.current) onTranscriptRef.current(text);
        else setTranscript(text);
      } catch (err) {
        if (err.code === 'asr_no_speech') setError("I couldn't hear any speech. Please try again.");
        else if (err.code === 'speech_out_of_credits') setError('Voice service is out of credits. Please type your message instead.');
        else if (!doneRef.current) setError(err.message || 'Speech recognition failed. Please try again.');
      } finally {
        setProcessing(false);
      }
    };
    recorder.onerror = () => { cleanupStream(); setRecording(false); setError('Recording failed. Please try again.'); };
    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
    timerRef.current = setTimeout(() => { if (recorder.state !== 'inactive') recorder.stop(); }, MAX_RECORD_MS);
  }, [language]);

  const startWebSpeech = useCallback(() => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    const rec = new SR();
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = STT_LOCALES[language] || 'en-MY';
    wsFinalRef.current = '';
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
  }, [language]);

  const start = useCallback(async () => {
    if (recording || processing) return; // duplicate submission guard
    setError(null);
    setTranscript('');
    if (consentNeeded) { setConsentNeeded(true); return; } // caller must collect consent first
    try {
      if (mediaRecorderSupported && (ilmuOrAny() || !webSpeechSupported)) {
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
      else setError('Could not start recording. Please try again.');
      cleanupStream();
      setRecording(false);
    }
  }, [recording, processing, consentNeeded, mediaRecorderSupported, webSpeechSupported, startIlmu, startWebSpeech]);

  // Decide ILMU-vs-webspeech dynamically: prefer ILMU when MediaRecorder exists;
  // Web Speech is the fallback when getUserMedia/MediaRecorder is unavailable.
  function ilmuOrAny() { return mediaRecorderSupported; }

  const submitTranscript = useCallback(() => {
    const t = transcript.trim();
    if (!t) return null;
    setTranscript('');
    doneRef.current = true;
    if (onTranscriptRef.current) onTranscriptRef.current(t);
    return t;
  }, [transcript]);

  const grantConsent = useCallback(() => setConsentNeeded(false), []);

  return {
    supported: mediaRecorderSupported || webSpeechSupported,
    webSpeechSupported,
    mode, recording, processing, transcript, error,
    setTranscript, start, stop, submitTranscript,
    consentNeeded, grantConsent, consentNeededState: consentNeeded,
  };
}
