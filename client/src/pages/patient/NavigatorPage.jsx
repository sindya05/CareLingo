import { useMemo, useState } from 'react';
import DemoBanner from '../../components/DemoBanner';
import { useApp } from '../../context/AppContext';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';

/* Demonstration hospital floor plan (Level 1) — clearly labelled demo.
   Coordinates are on a 600x360 canvas. */
const ROOMS = [
  { id: 'entrance', name: 'Main Entrance', x: 30, y: 150, w: 90, h: 60, icon: '🚪' },
  { id: 'counter', name: 'Registration Counter', x: 150, y: 40, w: 120, h: 55, icon: '🛎️' },
  { id: 'consultA', name: 'Consultation Room A', x: 300, y: 30, w: 130, h: 60, icon: '🩺' },
  { id: 'consultB', name: 'Consultation Room B', x: 300, y: 110, w: 130, h: 60, icon: '🩺' },
  { id: 'pharmacy', name: 'Pharmacy', x: 460, y: 40, w: 110, h: 60, icon: '💊' },
  { id: 'waiting', name: 'Waiting Area', x: 150, y: 150, w: 120, h: 60, icon: '🪑' },
  { id: 'toilets', name: 'Toilets', x: 150, y: 250, w: 120, h: 55, icon: '🚻' },
  { id: 'lifts', name: 'Lifts', x: 460, y: 250, w: 110, h: 55, icon: '🛗' },
];

/* Simple corridor graph (adjacency) for route calculation */
const CONNECTIONS = {
  entrance: ['waiting'],
  waiting: ['entrance', 'counter', 'toilets', 'consultB'],
  counter: ['waiting', 'consultA'],
  consultA: ['counter', 'consultB', 'pharmacy'],
  consultB: ['waiting', 'consultA', 'pharmacy', 'lifts'],
  pharmacy: ['consultA', 'consultB', 'lifts'],
  toilets: ['waiting', 'lifts'],
  lifts: ['consultB', 'pharmacy', 'toilets'],
};

const center = (r) => ({ cx: r.x + r.w / 2, cy: r.y + r.h / 2 });

function findRoute(fromId, toId) {
  if (fromId === toId) return [fromId];
  const prev = {};
  const visited = new Set([fromId]);
  const queue = [fromId];
  while (queue.length) {
    const cur = queue.shift();
    for (const next of CONNECTIONS[cur]) {
      if (!visited.has(next)) {
        visited.add(next);
        prev[next] = cur;
        if (next === toId) {
          const path = [toId];
          let p = toId;
          while (prev[p]) { p = prev[p]; path.unshift(p); }
          return path;
        }
        queue.push(next);
      }
    }
  }
  return null;
}

const STEP_TEXT = {
  entrance: 'Start at the Main Entrance.',
  waiting: 'Walk straight ahead to the Waiting Area.',
  counter: 'Turn left to the Registration Counter.',
  consultA: 'Continue along the corridor to Consultation Room A.',
  consultB: 'Continue along the corridor to Consultation Room B.',
  pharmacy: 'Head towards the Pharmacy at the far end.',
  toilets: 'The Toilets are just past the Waiting Area.',
  lifts: 'The Lifts are at the right-hand side of the floor.',
};

export default function NavigatorPage() {
  const [start, setStart] = useState('entrance');
  const [dest, setDest] = useState('');
  const [lang, setLang] = useState('en');
  const { language } = useApp();
  const tts = useCareLingoTts({ language: language || 'en' });

  const route = useMemo(() => (dest ? findRoute(start, dest) : null), [start, dest]);

  /** Speak the step-by-step directions aloud (browser/ILMU TTS). */
  const speakDirections = () => {
    if (!route || route.length < 2) return;
    const lines = route.map((id, i) => {
      const isLast = i === route.length - 1;
      return {
        en: `${isLast ? 'Arrive at' : 'To'} ${roomById(id).name}`,
        ms: `${isLast ? 'Tiba di' : 'Ke'} ${roomById(id).name}`,
        ta: `${isLast ? 'வந்தடையுங்கள்' : 'செல்லவும்'} ${roomById(id).name}`,
        zh: `${isLast ? '到达' : '前往'}${roomById(id).name}`,
      }[lang];
    });
    tts.stop();
    tts.speak(lines.join('. '));
  };

  const choose = (id) => {
    if (!dest) setDest(id);
    else setStart(id);
  };

  const reset = () => { setStart('entrance'); setDest(''); };

  const roomById = (id) => ROOMS.find((r) => r.id === id);
  const routePoints = route
    ? route.map((id) => center(roomById(id)))
    : null;
  const pathD = routePoints
    ? 'M ' + routePoints.map((p) => `${p.cx} ${p.cy}`).join(' L ')
    : '';

  const greeting = {
    en: 'Tap your destination on the map or pick below.',
    ms: 'Ketuk destinasi anda pada peta atau pilih di bawah.',
    ta: 'வரைபடத்தில் உங்கள் இலக்கைத் தட்டவும் அல்லது கீழே தேர்வு செய்யவும்.',
    zh: '點擊地圖上的目的地或在下方選擇。',
  }[lang];

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🧭</span><h1>Hospital Voice Navigator</h1></div>
      <DemoBanner>
        Demonstration floor plan: <strong>CareLingo Demo Hospital — Level 1</strong>. Route calculation
        works between these locations. No live indoor positioning is provided. Voice destination
        selection arrives in Phase 4.
      </DemoBanner>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div>
          <div className="map-canvas">
            <svg viewBox="0 0 600 340" role="img" aria-label="Demonstration hospital floor plan, level 1">
              <rect x="8" y="8" width="584" height="324" rx="14" fill="#f8fafc" stroke="#cbd5e1" />
              <text x="20" y="34" fontSize="15" fontWeight="700" fill="#0f766e">CareLingo Demo Hospital — Level 1</text>
              {route && <path d={pathD} className="route-line" />}
              {ROOMS.map((r) => {
                const cls =
                  `map-room ${r.id === dest ? 'dest' : ''} ${r.id === start && r.id !== dest ? 'selected' : ''}`;
                return (
                  <g key={r.id} onClick={() => choose(r.id)}>
                    <rect x={r.x} y={r.y} width={r.w} height={r.h} rx="10" className={cls} />
                    <text x={r.x + r.w / 2} y={r.y + r.h / 2 - 4} textAnchor="middle" className="map-label">
                      {r.icon}
                    </text>
                    <text x={r.x + r.w / 2} y={r.y + r.h / 2 + 14} textAnchor="middle" className="map-label">
                      {r.name.length > 18 ? r.name.slice(0, 17) + '…' : r.name}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem', marginTop: 8 }}>
            🟡 Yellow = destination · 🟢 Green = start · 🔴 Dotted red = calculated route
          </p>
        </div>

        <div>
          <div className="card" style={{ marginBottom: '1rem' }}>
            <p style={{ fontWeight: 700 }}>{greeting}</p>
            <div className="field">
              <label htmlFor="nav-start">Starting location</label>
              <select id="nav-start" className="select" value={start} onChange={(e) => setStart(e.target.value)}>
                {ROOMS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="nav-dest">Destination</label>
              <select id="nav-dest" className="select" value={dest} onChange={(e) => setDest(e.target.value)}>
                <option value="">— choose destination —</option>
                {ROOMS.filter((r) => r.id !== start).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <button className="btn btn-ghost" onClick={reset}>↺ Reset</button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="nav-lang">Instruction language</label>
            <select id="nav-lang" className="select" value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="en">English</option>
              <option value="ms">Bahasa Melayu</option>
              <option value="ta">தமிழ்</option>
              <option value="zh">中文</option>
            </select>
          </div>

          {route && route.length > 1 && (
            <div className="grid" style={{ gap: '0.7rem' }}>
              {route.map((id, i) => {
                const isLast = i === route.length - 1;
                const arrow = i === 0 ? '🚶' : isLast ? '📍' : '⬆️';
                const label = {
                  en: `${isLast ? 'Arrive at' : 'To'} ${roomById(id).name}`,
                  ms: `${isLast ? 'Tiba di' : 'Ke'} ${roomById(id).name}`,
                  ta: `${isLast ? 'வந்தடையுங்கள்' : 'செல்லவும்'} ${roomById(id).name}`,
                  zh: `${isLast ? '到达' : '前往'}${roomById(id).name}`,
                }[lang];
                return (
                  <div className="dir-step" key={id}>
                    <span className="dir-arrow" aria-hidden="true">{arrow}</span>
                    <div>
                      <div style={{ fontWeight: 700 }}>{i + 1}. {label}</div>
                      {!isLast && <div style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>{STEP_TEXT[id]}</div>}
                    </div>
                  </div>
                );
              })}
              <button className="btn btn-secondary" onClick={speakDirections}>🔁 Repeat instructions (voice)</button>
              <button className="btn btn-danger" onClick={() => { window.location.hash = '#/app/help'; }}>🙋 I am lost — get human help</button>
            </div>
          )}
          {dest && route.length === 1 && (
            <div className="notice">You are already at this location. 📍</div>
          )}
        </div>
      </div>
    </div>
  );
}
