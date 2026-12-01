import { useState } from 'react';

const INITIAL = [
  { n: 8, name: 'Aunty Mei Ling', status: 'serving' },
  { n: 9, name: 'Walk-in #41', status: 'waiting' },
  { n: 10, name: 'Uncle Rama', status: 'waiting' },
  { n: 11, name: 'Walk-in #42', status: 'waiting' },
  { n: 12, name: 'Mrs. Devi Krishnan', status: 'waiting' },
];

export default function AdminQueue() {
  const [queue, setQueue] = useState(INITIAL);
  const [done, setDone] = useState([]);

  const servingN = queue.find((q) => q.status === 'serving')?.n;
  const nextWaiting = queue.find((q) => q.status === 'waiting');

  const callNext = () => {
    if (!nextWaiting) return;
    setQueue((prev) =>
      prev.map((q) =>
        q.status === 'serving' ? { ...q, status: 'done' } : q.n === nextWaiting.n ? { ...q, status: 'serving' } : q
      )
    );
    setDone((d) => [servingN, ...d].filter(Boolean));
  };

  const skipAbsent = () => {
    if (!nextWaiting) return;
    setQueue((prev) =>
      prev.map((q) => (q.n === nextWaiting.n ? { ...q, status: 'skipped' } : q))
    );
  };

  const complete = () => {
    setQueue((prev) => prev.map((q) => (q.status === 'serving' ? { ...q, status: 'done' } : q)));
    setDone((d) => [servingN, ...d].filter(Boolean));
  };

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Queue Management</h1>
        <span className="badge badge-ok">Now serving #{servingN ?? '—'}</span>
      </div>

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <div className="grid grid-3">
          <button className="btn btn-primary" onClick={callNext} disabled={!nextWaiting}>📢 Call next patient</button>
          <button className="btn btn-secondary" onClick={skipAbsent} disabled={!nextWaiting}>⏭️ Skip absent patient</button>
          <button className="btn btn-secondary" onClick={complete} disabled={!servingN}>✅ Mark appointment completed</button>
        </div>
      </div>

      <div className="table-wrap">
        {queue.map((q) => (
          <div key={q.n} className={`queue-row ${q.status === 'serving' ? 'now' : ''}`}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
              <span className="num">#{q.n}</span>
              <span style={{ fontWeight: 600 }}>{q.name}</span>
            </div>
            <span className={`badge ${q.status === 'serving' ? 'badge-ok' : q.status === 'skipped' ? 'badge-warn' : ''}`}>
              {q.status === 'serving' ? 'Serving' : q.status === 'waiting' ? 'Waiting' : q.status === 'skipped' ? 'Skipped' : 'Done'}
            </span>
          </div>
        ))}
      </div>
      <p style={{ color: 'var(--muted)', marginTop: '0.8rem', fontSize: '0.95rem' }}>
        ℹ️ Demo queue — changes are local to this page. Real-time sync with patient/family portals
        arrives in Phase 5. Recently completed: {done.length ? '#' + done.join(', #') : '—'}
      </p>
    </div>
  );
}
