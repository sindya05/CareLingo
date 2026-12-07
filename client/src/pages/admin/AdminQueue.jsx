import { useEffect, useState } from 'react';
import { db, firebaseReady } from '../../firebase/config';
import { doc, onSnapshot } from 'firebase/firestore';
import { adminCallNext, adminSkipAbsent } from '../../services/adminClient';

/** Live queue management — reads the real Firestore queue doc and advances it via the backend. */
export default function AdminQueue() {
  const [queue, setQueue] = useState(null);
  const [loading, setLoading] = useState(firebaseReady);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // {ok, text}
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!firebaseReady) { setLoading(false); return; }
    const today = new Date().toISOString().slice(0, 10);
    const unsub = onSnapshot(doc(db, 'queues', `demo-clinic-kl_${today}`), (s) => {
      setQueue(s.exists() ? s.data() : null);
      setLoading(false);
    }, (e) => { setError(e.message); setLoading(false); });
    return unsub;
  }, []);

  const flash = (ok, text) => { setNotice({ ok, text }); setTimeout(() => setNotice(null), 5000); };

  const callNext = async () => {
    setBusy(true);
    try { const r = await adminCallNext(); flash(true, `Now serving #${r.number}.`); }
    catch (e) { flash(false, e.code === 'queue_not_open' ? 'The queue has not opened today.' : e.message); }
    setBusy(false);
  };
  const skipAbsent = async () => {
    setBusy(true);
    try { const r = await adminSkipAbsent(); flash(true, `Skipped #${r.number} (marked absent).`); }
    catch (e) { flash(false, e.code === 'queue_not_open' ? 'The queue has not opened today.' : e.message); }
    setBusy(false);
  };

  const entries = (queue?.entries || []).slice().sort((a, b) => a.number - b.number);
  const waiting = entries.filter((e) => !e.served && !e.cancelled && !e.missed);
  const serving = queue?.currentServing ?? null;

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Queue Management</h1>
        <span className="badge badge-ok">Now serving #{serving ?? '—'} · live</span>
      </div>

      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && (
        <div className="notice" style={{ borderColor: notice.ok ? '#86efac' : '#fde68a', background: notice.ok ? '#f0fdf4' : '#fffbeb', color: notice.ok ? '#166534' : '#92400e' }}>
          {notice.ok ? '✅ ' : '⚠️ '}{notice.text}
        </div>
      )}

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <div className="grid grid-2">
          <button className="btn btn-primary" onClick={callNext} disabled={busy}>📢 Call next patient</button>
          <button className="btn btn-secondary" onClick={skipAbsent} disabled={busy}>⏭️ Skip absent patient</button>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 10 }}>
          Advancing the queue updates the live Firestore document — patients and authorised family
          members see the new serving number immediately on their queue page, and queue notifications
          are evaluated for approaching/called/missed events.
        </p>
      </div>

      {loading ? (
        <div className="card empty-state">⏳ Loading queue…</div>
      ) : !queue ? (
        <div className="card empty-state">The queue has not opened today. Patients check in via the AI receptionist.</div>
      ) : (
        <div className="table-wrap">
          {entries.map((e) => (
            <div key={e.number} className={`queue-row ${e.number === serving && !e.served ? 'now' : ''}`}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                <span className="num">#{e.number}</span>
                <span style={{ fontWeight: 600 }}>{e.patientName || e.name || 'Patient'}</span>
              </div>
              <span className={`badge ${e.number === serving && !e.served ? 'badge-ok' : e.missed ? 'badge-warn' : e.served ? '' : ''}`}>
                {e.served ? 'Served' : e.missed ? 'Absent' : e.cancelled ? 'Cancelled' : e.number === serving ? 'Serving' : 'Waiting'}
              </span>
            </div>
          ))}
          {entries.length === 0 && <div className="card empty-state">No one has checked in yet today.</div>}
        </div>
      )}
    </div>
  );
}
