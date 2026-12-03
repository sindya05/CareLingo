import { useEffect, useRef, useState } from 'react';

/**
 * The CareLingo virtual receptionist avatar.
 * Visual-only: `state` drives listening/thinking/speaking animations.
 * No real speech or AI is connected yet (Phase 4).
 */
export default function Receptionist({ state = 'idle', size = 168, taskLabel }) {
  const classes = ['receptionist'];
  if (state === 'speaking') classes.push('speaking');
  if (state === 'thinking') classes.push('thinking');
  if (state === 'listening') classes.push('listening');

  const chipText = {
    idle: '😊 Ready to help',
    listening: '👂 Listening…',
    thinking: '💭 Understanding your request…',
    processing: taskLabel ? `🔎 ${taskLabel}` : '🔎 Checking information…',
    performing: taskLabel ? `⚙️ ${taskLabel}` : '⚙️ Doing it for you…',
    speaking: '💬 Speaking…',
    error: '😔 Something went wrong — please try again',
  }[state] || '😊 Ready to help';

  return (
    <div className="avatar-stage">
      <div className={classes.join(' ')} style={{ width: size, height: size }} role="img" aria-label={`Receptionist is ${state}`}>
        <div className="eyes">
          <span className="eye" />
          <span className="eye" />
        </div>
        <div className="mouth" />
      </div>
      <span className={`state-chip ${state}`}>{chipText}</span>
    </div>
  );
}

/** Animated voice waveform. `active` animates the bars. */
export function VoiceWave({ active }) {
  return (
    <div className={`wave ${active ? 'active' : ''}`} aria-hidden="true">
      {Array.from({ length: 7 }).map((_, i) => (
        <span key={i} />
      ))}
    </div>
  );
}

/** Large round microphone button. */
export function MicButton({ active, onClick, label = 'Talk to the receptionist' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (active && ref.current) ref.current.focus();
  }, [active]);
  return (
    <button
      ref={ref}
      className={`mic-btn ${active ? 'on' : ''}`}
      onClick={onClick}
      aria-pressed={active}
      aria-label={label}
    >
      🎙️
    </button>
  );
}
