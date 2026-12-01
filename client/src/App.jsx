import { useState, useEffect } from 'react';
import './App.css';

const BACKEND_URL = 'http://localhost:5000/api/health';

function App() {
  const [health, setHealth] = useState(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    fetch(BACKEND_URL)
      .then((res) => res.json())
      .then((data) => setHealth(data))
      .catch(() => setError(true));
  }, []);

  const features = [
    { icon: '🎙️', title: 'AI Voice Assistant', desc: 'Speak naturally in English, BM, Tamil or Mandarin — the AI understands you.' },
    { icon: '👩‍⚕️', title: 'Virtual Receptionist', desc: 'A friendly receptionist that books appointments through conversation.' },
    { icon: '🎫', title: 'Card Scanner', desc: 'Scan physical appointment cards and save them digitally.' },
    { icon: '🔢', title: 'Digital Queue', desc: 'See your queue number and waiting time in real time.' },
    { icon: '👨‍👩‍👧', title: 'Family Bridge', desc: 'Let trusted family members help you remotely.' },
    { icon: '🧭', title: 'Voice Navigator', desc: 'Step-by-step voice directions inside the hospital.' },
  ];

  return (
    <div className="app">
      <header className="hero">
        <div className="badge">ILMUcode Jom Bina Hackathon 2026</div>
        <h1>Care<span className="accent">Lingo</span></h1>        <p className="tagline">Healthcare begins with your voice.</p>
        <p className="subtitle">
          An intelligent healthcare accessibility platform that lets elderly patients book
          appointments, track queues and navigate hospitals through natural voice conversation.
        </p>
        <div className="status-card">
          {health ? (
            <span className="status ok">✅ Backend connected — {health.service} v{health.version}</span>
          ) : error ? (
            <span className="status err">⚠️ Backend not reachable — start the server on port 5000</span>
          ) : (
            <span className="status">⏳ Checking backend connection…</span>
          )}
        </div>
      </header>

      <main className="grid">
        {features.map((f) => (
          <div className="card" key={f.title}>
            <div className="icon">{f.icon}</div>
            <h3>{f.title}</h3>
            <p>{f.desc}</p>
          </div>
        ))}
      </main>

      <footer>
        <p>Phase 1 — Development environment verified. Three portals coming in Phase 2.</p>
      </footer>
    </div>
  );
}

export default App;
