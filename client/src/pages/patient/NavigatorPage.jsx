import { useMemo, useState } from 'react';
import DemoBanner from '../../components/DemoBanner';
import { useApp } from '../../context/AppContext';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';
import { buildSteps, roomById } from '../../utils/navigation';

/* Demonstration hospital floor plan (Level 1) — clearly labelled demo.
   Coordinates are on a 600x360 canvas. Route geometry lives in utils/navigation.js. */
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

/* Simple corridor graph (adjacency) for the map's route rendering. The turn-by-turn
   engine in utils/navigation.js uses the same graph data. */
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

const center = (r) => ({ cx: r.x + r.w / 2, cy: r.y + r.h / 2 });

/** Turn arrow glyph per computed turn. */
const TURN_ICON = { left: '⬅️', right: '➡️', uturn: '🔄', straight: '⬆️' };

/** Localized sentence for one navigation step (deterministic templates). */
function stepSentence(step, lang, roomName) {
  const L = {
    en: {
      start: (o) => o ? `Start at ${roomName} and walk towards your next landmark.` : `Start at ${roomName}. Walk towards the next landmark shown on the map.`,
      pass: (name) => `Walk straight past ${name}, continuing along the corridor.`,
      turnL: (name) => `Turn left at ${name}.`,
      turnR: (name) => `Turn right at ${name}.`,
      uturn: (name) => `Turn around at ${name} and walk back the way you came.`,
      arrive: `You have arrived at ${roomName}.`,
      towards: (name) => `Walk towards ${name}.`,
    },
    ms: {
      start: (o) => o ? `Mula di ${roomName} dan berjalan ke mercu tanda seterusnya.` : `Mula di ${roomName}. Berjalan ke mercu tanda seterusnya pada peta.`,
      pass: (name) => `Terus berjalan melepasi ${name}.`,
      turnL: (name) => `Belok kiri di ${name}.`,
      turnR: (name) => `Belok kanan di ${name}.`,
      uturn: (name) => `Berhenti dan berpatah balik di ${name}.`,
      arrive: `Anda telah tiba di ${roomName}.`,
      towards: (name) => `Berjalan ke arah ${name}.`,
    },
    ta: {
      start: (o) => o ? `${roomName} இல் தொடங்கி அடுத்த அடையாளத்தை நோக்கி நடந்து செல்லுங்கள்.` : `${roomName} இல் தொடங்குங்கள். வரைபடத்தில் காட்டப்பட்ட அடுத்த அடையாளத்தை நோக்கி நடந்து செல்லுங்கள்.`,
      pass: (name) => `${name} ஐத் தாண்டி நேராக நடந்து செல்லுங்கள்.`,
      turnL: (name) => `${name} இல் இடதுபுறம் திரும்புங்கள்.`,
      turnR: (name) => `${name} இல் வலதுபுறம் திரும்புங்கள்.`,
      uturn: (name) => `${name} இல் திரும்பி வந்த வழியில் செல்லுங்கள்.`,
      arrive: `${roomName} ஐ அடைந்தீர்கள்.`,
      towards: (name) => `${name} ஐ நோக்கி நடந்து செல்லுங்கள்.`,
    },
    zh: {
      start: (o) => o ? `从${roomName}出发，朝下一个地标走。` : `从${roomName}出发。朝地图上显示的下一个地标走。`,
      pass: (name) => `直走经过${name}，继续沿走廊走。`,
      turnL: (name) => `在${name}左转。`,
      turnR: (name) => `在${name}右转。`,
      uturn: (name) => `在${name}掉头，沿来路往回走。`,
      arrive: `您已到达${roomName}。`,
      towards: (name) => `朝${name}方向走。`,
    },
  }[lang] || {};
  const turnText = { L: 'turnL', R: 'turnR' };
  switch (step.kind) {
    case 'start': return L.start ? L.start(step.orientationKnown) : '';
    case 'pass': return L.pass ? L.pass(roomName) : '';
    case 'turn':
      if (step.uturn) return L.uturn ? L.uturn(roomName) : '';
      return step.turn === 'left' ? L.turnL(roomName) : step.turn === 'right' ? L.turnR(roomName) : '';
    case 'arrive': return L.arrive || '';
    default: return '';
  }
}

export default function NavigatorPage() {
  const [start, setStart] = useState('entrance');
  const [dest, setDest] = useState('');
  const [lang, setLang] = useState('en');
  const [guided, setGuided] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const [recoverAt, setRecoverAt] = useState('');
  const { language } = useApp();
  const tts = useCareLingoTts({ language: language || 'en' });
  const uiLang = lang; // instruction language selector retained for explicit choice

  const route = useMemo(() => (dest ? findRoute(start, dest) : null), [start, dest]);
  const steps = useMemo(() => (route && route.length > 1 ? buildSteps(route) : []), [route]);

  const sentenceFor = (step) => {
    if (!step) return '';
    const nameOf = (id) => (roomById(id)?.name || '');
    if (step.kind === 'start') {
      return stepSentence(step, uiLang, nameOf(step.fromId));
    }
    if (step.kind === 'arrive') return stepSentence(step, uiLang, nameOf(step.toId));
    return stepSentence(step, uiLang, nameOf(step.viaId || step.fromId));
  };

  const speakStep = (i) => { const s = sentenceFor(steps[i]); if (s) { tts.stop(); tts.speak(s); } };
  const speakAll = () => { const all = steps.map((_, i) => sentenceFor(steps[i])).join(' '); if (all) { tts.stop(); tts.speak(all); } };
  const speakDirections = speakAll;

  const choose = (id) => {
    if (!dest) setDest(id);
    else setStart(id);
  };

  const reset = () => { setStart('entrance'); setDest(''); setGuided(false); setStepIdx(0); setRecovering(false); };

  const startGuided = () => { setStepIdx(0); setGuided(true); speakStep(0); };
  const nextStep = () => { if (stepIdx < steps.length - 1) { setStepIdx(stepIdx + 1); speakStep(stepIdx + 1); } };
  const prevStep = () => { if (stepIdx > 0) { setStepIdx(stepIdx - 1); speakStep(stepIdx - 1); } };
  const confirmArrived = () => { if (stepIdx < steps.length - 1) { setStepIdx(stepIdx + 1); } };

  // Lost recovery: recalculate from a chosen nearby landmark
  const recoverFrom = (roomId) => {
    if (!roomId || !dest) return;
    setStart(roomId);
    setRecovering(false);
    setGuided(true);
    setStepIdx(0);
  };

  const roomById = (id) => ROOMS.find((r) => r.id === id);
  const routePoints = route ? route.map((id) => center(roomById(id))) : null;
  const pathD = routePoints ? 'M ' + routePoints.map((p) => `${p.cx} ${p.cy}`).join(' L ') : '';

  const greeting = {
    en: 'Tap your destination on the map or pick below.',
    ms: 'Ketuk destinasi anda pada peta atau pilih di bawah.',
    ta: 'வரைபடத்தில் உங்கள் இலக்கைத் தட்டவும் அல்லது கீழே தேர்வு செய்யவும்.',
    zh: '點擊地圖上的目的地或在下方選擇。',
  };

  const NAV_UI = {
    title: { en: 'Hospital Voice Navigator', ms: 'Panduan Suara Hospital', ta: 'மருத்துவமனை குரல் வழிகாட்டி', zh: '医院语音导航' },
    startLabel: { en: 'Starting location', ms: 'Lokasi mula', ta: 'தொடக்க இடம்', zh: '起点' },
    destLabel: { en: 'Destination', ms: 'Destinasi', ta: 'இலக்கு', zh: '目的地' },
    destChoose: { en: '— choose destination —', ms: '— pilih destinasi —', ta: '— இலக்கைத் தேர்வு செய்யவும் —', zh: '— 选择目的地 —' },
    langLabel: { en: 'Instruction language', ms: 'Bahasa arahan', ta: 'அறிவுறுத்தல் மொழி', zh: '指示语言' },
    reset: { en: '↺ Reset', ms: '↺ Set semula', ta: '↺ மீட்டமை', zh: '↺ 重置' },
    startNav: { en: '🧭 Start Navigation', ms: '🧭 Mula navigasi', ta: '🧭 வழிசெலுத்தலைத் தொடங்கு', zh: '🧭 开始导航' },
    next: { en: 'Next ➡️', ms: 'Seterusnya ➡️', ta: 'அடுத்து ➡️', zh: '下一步 ➡️' },
    prev: { en: '⬅️ Previous', ms: '⬅️ Sebelum', ta: '⬅️ முந்தைய', zh: '⬅️ 上一步' },
    repeat: { en: '🔁 Repeat current', ms: '🔁 Ulang semula', ta: '🔁 மீண்டும் கேள்', zh: '🔁 重复当前' },
    fullRoute: { en: '🔊 Listen to full route', ms: '🔊 Dengar penuh', ta: '🔊 முழு வழியைக் கேள்', zh: '🔊 听全程' },
    imLost: { en: '🙋 I am lost', ms: '🙋 Saya sesat', ta: '🙋 எனக்கு வழி தெரியவில்லை', zh: '🙋 我迷路了' },
    humanHelp: { en: 'Get human help', ms: 'Dapatkan bantuan manusia', ta: 'மனித உதவி பெறுங்கள்', zh: '获取人工帮助' },
    arrived: { en: '📍 Arrived', ms: '📍 Tiba', ta: '📍 வந்தடைந்தது', zh: '📍 到达' },
    stepOf: (a, b) => ({ en: `Step ${a} of ${b}`, ms: `Langkah ${a} / ${b}`, ta: `படி ${a} / ${b}`, zh: `第 ${a} 步，共 ${b} 步` })[uiLang],
    youAreHere: { en: 'You are already at this location. 📍', ms: 'Anda sudah berada di lokasi ini. 📍', ta: 'நீங்கள் ஏற்கனவே இந்த இடத்தில் இருக்கிறீர்கள். 📍', zh: '您已经在这个位置。📍' },
    lostTitle: { en: 'Which landmark can you see?', ms: 'Mercu tanda mana yang anda boleh lihat?', ta: 'எந்த அடையாளத்தை நீங்கள் காண்கிறீர்கள்?', zh: '您能看到哪个地标？' },
    lostConfirm: { en: 'Recalculate from here', ms: 'Kira semula dari sini', ta: 'இங்கிருந்து மீண்டும் கணக்கிடு', zh: '从这里重新计算' },
    lostCancel: { en: 'Cancel', ms: 'Batal', ta: 'ரத்து', zh: '取消' },
    legend: { en: '🟡 Yellow = destination · 🟢 Green = start · 🔴 Dotted red = calculated route', ms: '🟡 Kuning = destinasi · 🟢 Hijau = mula · 🔴 Merah putus-putus = laluan', ta: '🟡 மஞ்சள் = இலக்கு · 🟢 பச்சை = தொடக்கம் · 🔴 சிவப்பு புள்ளிகள் = வழி', zh: '🟡 黄色 = 目的地 · 🟢 绿色 = 起点 · 🔴 红色虚线 = 路线' },
  };

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🧭</span><h1>{NAV_UI.title[uiLang]}</h1></div>
      <DemoBanner>
        Demonstration floor plan: <strong>CareLingo Demo Hospital — Level 1</strong>. Route calculation
        works between these locations. No live indoor positioning is provided.
      </DemoBanner>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div>
          <div className="map-canvas">
            <svg viewBox="0 0 600 340" role="img" aria-label="Demonstration hospital floor plan, level 1">
              <rect x="8" y="8" width="584" height="324" rx="14" fill="#f8fafc" stroke="#cbd5e1" />
              <text x="20" y="34" fontSize="15" fontWeight="700" fill="#0f766e">CareLingo Demo Hospital — Level 1</text>
              {route && <path d={pathD} className="route-line" />}
              {ROOMS.map((r) => {
                const currentStep = guided && steps[stepIdx];
                const isCurrent = currentStep && (currentStep.toId === r.id || currentStep.fromId === r.id || currentStep.viaId === r.id);
                const cls =
                  `map-room ${r.id === dest ? 'dest' : ''} ${r.id === start && r.id !== dest ? 'selected' : ''} ${isCurrent ? 'map-room-current' : ''}`;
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
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem', marginTop: 8 }}>{NAV_UI.legend[uiLang]}</p>
        </div>

        <div>
          <div className="card" style={{ marginBottom: '1rem' }}>
            <p style={{ fontWeight: 700 }}>{greeting[uiLang]}</p>
            <div className="field">
              <label htmlFor="nav-start">{NAV_UI.startLabel[uiLang]}</label>
              <select id="nav-start" className="select" value={start} onChange={(e) => setStart(e.target.value)}>
                {ROOMS.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div className="field">
              <label htmlFor="nav-dest">{NAV_UI.destLabel[uiLang]}</label>
              <select id="nav-dest" className="select" value={dest} onChange={(e) => setDest(e.target.value)}>
                <option value="">{NAV_UI.destChoose[uiLang]}</option>
                {ROOMS.filter((r) => r.id !== start).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap' }}>
              <button className="btn btn-ghost" onClick={reset}>{NAV_UI.reset[uiLang]}</button>
            </div>
          </div>

          <div className="field">
            <label htmlFor="nav-lang">{NAV_UI.langLabel[uiLang]}</label>
            <select id="nav-lang" className="select" value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="en">English</option>
              <option value="ms">Bahasa Melayu</option>
              <option value="ta">தமிழ்</option>
              <option value="zh">中文</option>
            </select>
          </div>

          {route && route.length > 1 && !guided && (
            <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
              <button className="btn btn-primary btn-lg" onClick={startGuided}>{NAV_UI.startNav[uiLang]}</button>
              <button className="btn btn-secondary" onClick={speakDirections}>{NAV_UI.fullRoute[uiLang]}</button>
            </div>
          )}

          {guided && steps.length > 0 && (
            <div className="card" style={{ borderColor: 'var(--teal-500)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span className="badge">{NAV_UI.stepOf(Math.min(stepIdx + 1, steps.length), steps.length)}</span>
                <span style={{ fontSize: '2rem' }} aria-hidden="true">
                  {steps[stepIdx].kind === 'arrive' ? '📍' : steps[stepIdx].turn ? TURN_ICON[steps[stepIdx].turn] : '⬆️'}
                </span>
              </div>
              <div style={{ height: 10, background: 'var(--line)', borderRadius: 999, overflow: 'hidden', margin: '0.6rem 0' }}>
                <div style={{ width: `${Math.round(((stepIdx + 1) / steps.length) * 100)}%`, height: '100%', background: 'linear-gradient(90deg, var(--teal-500), var(--blue-500))', transition: 'width 0.3s' }} />
              </div>
              <p style={{ fontWeight: 700, fontSize: '1.15rem' }}>{sentenceFor(steps[stepIdx])}</p>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
                {stepIdx > 0 && <button className="btn btn-secondary" onClick={prevStep}>{NAV_UI.prev[uiLang]}</button>}
                <button className="btn btn-ghost" onClick={() => speakStep(stepIdx)}>{NAV_UI.repeat[uiLang]}</button>
                {stepIdx < steps.length - 1
                  ? <button className="btn btn-primary" onClick={nextStep}>{NAV_UI.next[uiLang]}</button>
                  : <button className="btn btn-primary" onClick={() => { setGuided(false); setStepIdx(0); }}>{NAV_UI.arrived[uiLang]}</button>}
              </div>
              <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
                <button className="btn btn-ghost" onClick={() => { tts.stop(); setRecovering(true); }}>{NAV_UI.imLost[uiLang]}</button>
                <button className="btn btn-ghost" onClick={speakAll}>{NAV_UI.fullRoute[uiLang]}</button>
              </div>
            </div>
          )}

          {recovering && (
            <div className="notice" style={{ marginTop: '0.8rem', borderColor: '#fde68a', background: '#fffbeb', color: '#92400e' }}>
              <p style={{ fontWeight: 700 }}>{NAV_UI.lostTitle[uiLang]}</p>
              <select className="select" value={recoverAt} onChange={(e) => setRecoverAt(e.target.value)}>
                <option value="">{NAV_UI.destChoose[uiLang]}</option>
                {ROOMS.filter((r) => r.id !== start).map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" disabled={!recoverAt} onClick={() => recoverFrom(recoverAt)}>{NAV_UI.lostConfirm[uiLang]}</button>
                <button className="btn btn-ghost" onClick={() => setRecovering(false)}>{NAV_UI.lostCancel[uiLang]}</button>
              </div>
            </div>
          )}

          {!guided && route && route.length > 1 && (
            <div className="grid" style={{ gap: '0.7rem' }}>
              {steps.map((s, i) => (
                <div className="dir-step" key={i} style={i === 0 ? { borderColor: 'var(--teal-500)' } : undefined}>
                  <span className="dir-arrow" aria-hidden="true">{s.kind === 'arrive' ? '📍' : s.kind === 'start' ? '🚶' : s.turn ? TURN_ICON[s.turn] : '⬆️'}</span>
                  <div>
                    <div style={{ fontWeight: 700 }}>{i + 1}. {sentenceFor(s)}</div>
                  </div>
                </div>
              ))}
              <button className="btn btn-secondary" onClick={speakDirections}>🔁 Repeat instructions (voice)</button>
              <button className="btn btn-danger" onClick={() => { window.location.hash = '#/app/help'; }}>🙋 I am lost — get human help</button>
            </div>
          )}
          {dest && route && route.length === 1 && (
            <div className="notice">{NAV_UI.youAreHere[uiLang]}</div>
          )}
        </div>
      </div>
    </div>
  );
}
