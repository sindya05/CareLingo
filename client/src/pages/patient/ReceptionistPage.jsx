import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Receptionist, { VoiceWave, MicButton } from '../../components/Receptionist';
import DemoBanner from '../../components/DemoBanner';
import { useApp } from '../../context/AppContext';

/**
 * AI Virtual Receptionist — the signature interface.
 * UI states (listening / thinking / speaking) are fully wired,
 * but responses come from a scripted local demo, NOT a real AI.
 * Real ILMU AI + speech services are integrated in Phase 4.
 */
export default function ReceptionistPage() {
  const { conversation, addMessage, clearConversation } = useApp();
  const [state, setState] = useState('idle');
  const [textInput, setTextInput] = useState('');
  const [slowSpeech, setSlowSpeech] = useState(false);
  const logRef = useRef(null);

  // Scripted demo replies — clearly labelled, replaced by real AI in Phase 4
  const demoReply = (input) => {
    const t = input.toLowerCase();
    if (t.includes('doctor') || t.includes('doktor') || t.includes('டாக்டர்'))
      return 'I can help you book a doctor appointment! (Demo) In the full version I will check real availability. For now, please use the Book Appointment page.';
    if (t.includes('queue') || t.includes('number'))
      return 'Your demo queue number is 12, and number 8 is being served now. Visit the My Queue page for the live view.';
    if (t.includes('medicine') || t.includes('மருந்து') || t.includes('ubat'))
      return 'You would like to get medicine — the pharmacy is on Level 1. Try the Hospital Navigation page for step-by-step directions.';
    return "I'm a demo receptionist for now — real AI conversation arrives in Phase 4. You can try Book Appointment, My Queue or Hospital Navigation from the home page.";
  };

  const send = (text) => {
    const msg = text.trim();
    if (!msg || state !== 'idle') return;
    addMessage('user', msg);
    setState('thinking');
    setTimeout(() => {
      addMessage('ai', demoReply(msg));
      setState('speaking');
      setTimeout(() => setState('idle'), 2200);
      if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
    }, 1100);
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  };

  const toggleMic = () => {
    if (state === 'listening') {
      setState('idle');
      return;
    }
    setState('listening');
    // No microphone capture yet — Web Speech API comes in Phase 4
    setTimeout(() => {
      if (state === 'listening') setState('idle');
    }, 6000);
  };

  const repeatLast = () => {
    const lastAi = [...conversation].reverse().find((m) => m.role === 'ai');
    if (lastAi) {
      setState('speaking');
      setTimeout(() => setState('idle'), 2000);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <DemoBanner>
        This is a <strong>visual demo</strong> of the Virtual Receptionist. Speech recognition, real AI
        replies and voice output are planned for Phase 4 — replies below are scripted examples.
      </DemoBanner>

      <Receptionist state={state} />
      <div style={{ display: 'flex', justifyContent: 'center', margin: '0.8rem 0 1.2rem' }}>
        <VoiceWave active={state === 'listening' || state === 'speaking'} />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginBottom: '1.5rem' }}>
        <MicButton active={state === 'listening'} onClick={toggleMic} />
      </div>

      <div className="grid grid-2" style={{ marginBottom: '1.4rem' }}>
        <button className="btn btn-secondary" onClick={repeatLast}>🔁 Repeat instruction</button>
        <button
          className="btn btn-secondary"
          onClick={() => setSlowSpeech((s) => !s)}
          aria-pressed={slowSpeech}
        >
          🐢 Slow speech: {slowSpeech ? 'ON' : 'OFF'}
        </button>
      </div>

      <h2 style={{ fontSize: '1.2rem' }}>Conversation</h2>
      <div className="chat-log" ref={logRef} aria-live="polite">
        {conversation.length === 0 && (
          <div className="empty-state">
            <div className="big">💬</div>
            <p>Your conversation will appear here. Press the microphone or type below.</p>
          </div>
        )}
        {conversation.map((m, i) => (
          <div key={i} className={`bubble ${m.role === 'ai' ? 'ai' : 'user'}`}>
            {m.text}
          </div>
        ))}
      </div>

      <form
        className="card"
        style={{ marginTop: '1rem', display: 'flex', gap: '0.7rem' }}
        onSubmit={(e) => {
          e.preventDefault();
          send(textInput);
          setTextInput('');
        }}
      >
        <input
          className="input"
          style={{ flex: 1 }}
          placeholder="Or type your message here…"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          aria-label="Type a message"
        />
        <button type="submit" className="btn btn-primary" disabled={!textInput.trim()}>Send</button>
      </form>

      <div style={{ display: 'flex', gap: '0.8rem', marginTop: '1.2rem', flexWrap: 'wrap' }}>
        <button className="btn btn-ghost" onClick={clearConversation} disabled={!conversation.length}>
          🗑️ Clear conversation
        </button>
        <Link to="/app/help" className="btn btn-danger">🙋 Request human assistance</Link>
      </div>
    </div>
  );
}
