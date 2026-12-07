import { useEffect, useState } from 'react';
import { getAdminStats, adminCallNext, adminSkipAbsent } from '../../services/adminClient';

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // {ok, text}

  const load = async () => {
    try { setStats(await getAdminStats()); } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const flash = (ok, text) => { setNotice({ ok, text }); setTimeout(() => setNotice(null), 5000); };

  const callNext = async () => {
    setError(''); setNotice(null);
    try { const r = await adminCallNext(); flash(true, `Now serving #${r.number}.`); await load(); }
    catch (e) { flash(false, e.code === 'queue_not_open' ? 'The queue has not opened today.' : e.message); }
  };
  const skipAbsent = async () => {
    setError(''); setNotice(null);
    try { const r = await adminSkipAbsent(); flash(true, `Skipped #${r.number} (marked absent).`); await load(); }
    catch (e) { flash(false, e.code === 'queue_not_open' ? 'The queue has not opened today.' : e.message); }
  };

  const today = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Dashboard</h1>
        <span className="badge">{today} · live data</span>
      </div>

      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && (
        <div className="notice" style={{ borderColor: notice.ok ? '#86efac' : '#fde68a', background: notice.ok ? '#f0fdf4' : '#fffbeb', color: notice.ok ? '#166534' : '#92400e' }}>
          {notice.ok ? '✅ ' : '⚠️ '}{notice.text}
        </div>
      )}

      {loading ? (
        <div className="card empty-state">⏳ Loading live statistics…</div>
      ) : stats ? (
        <>
          <div className="grid grid-4" style={{ marginBottom: '1.6rem' }}>
            <div className="stat"><div className="num">{stats.appointmentsToday}</div><div className="label">Appointments today</div></div>
            <div className="stat blue"><div className="num">{stats.activeQueueEntries}</div><div className="label">Patients in queue</div></div>
            <div className="stat"><div className="num">{stats.doctorsAvailable}</div><div className="label">Doctors active</div></div>
            <div className="stat blue"><div className="num">{stats.pendingHumanAssistance}</div><div className="label">Human Assistance open</div></div>
          </div>
          <div className="grid grid-4" style={{ marginBottom: '1.6rem' }}>
            <div className="stat"><div className="num">{stats.patients}</div><div className="label">Registered patients</div></div>
            <div className="stat blue"><div className="num">{stats.caregivers}</div><div className="label">Registered caregivers</div></div>
            <div className="stat"><div className="num">{stats.pendingCallbacks}</div><div className="label">Pending callbacks</div></div>
            <div className="stat blue"><div className="num">{stats.currentServing == null ? '—' : '#' + stats.currentServing}</div><div className="label">Now serving</div></div>
          </div>

          <div className="card">
            <h3>Queue control — live ({stats.activeQueueEntries} waiting{stats.currentServing != null ? `, serving #${stats.currentServing}` : ''})</h3>
            <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>
              Calling next advances the queue and marks the number served. Patients see the updated
              number on their queue page and receive queue notifications. Skipping marks the number absent.
            </p>
            <div className="grid grid-2">
              <button className="btn btn-primary" onClick={callNext}>📢 Call next patient</button>
              <button className="btn btn-secondary" onClick={skipAbsent}>⏭️ Skip absent</button>
            </div>
          </div>
        </>
      ) : (
        <div className="card empty-state">Statistics unavailable — check the API connection.</div>
      )}
    </div>
  );
}
