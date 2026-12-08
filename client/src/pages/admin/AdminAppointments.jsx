import { apiUrl } from '../../utils/apiBase';
import { useEffect, useState } from 'react';

async function adminFetch(path, options = {}) {
  const { auth } = await import('../../firebase/config');
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(apiUrl(path), { ...options, headers: { Authorization: 'Bearer ' + token, ...(options.headers || {}) } });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Request failed (' + res.status + ')');
  }
  return res.json();
}

export default function AdminAppointments() {
  const [rows, setRows] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [filter, setFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');

  const load = async () => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams();
      if (filter !== 'all') qs.set('status', filter);
      if (dateFilter) qs.set('date', dateFilter);
      const d = await adminFetch('/api/admin/appointments?' + qs.toString());
      setRows(d.appointments || []);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { load(); }, [filter, dateFilter]);

  const flash = (ok, text) => { setNotice({ ok, text }); setTimeout(() => setNotice(null), 5000); };

  const cancel = async (a) => {
    try {
      await adminFetch('/api/admin/appointments/' + encodeURIComponent(a.id) + '/cancel', { method: 'PUT' });
      flash(true, 'Appointment ' + a.reference + ' cancelled. The patient has been notified.');
      await load();
    } catch (e) { flash(false, e.message); }
  };

  const FILTERS = [
    ['all', 'All'], ['confirmed', 'Confirmed'], ['cancelled', 'Cancelled'],
  ];

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Appointment Management</h1>
        <span className="badge">live data</span>
      </div>
      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && (
        <div className="notice" style={{ borderColor: notice.ok ? '#86efac' : '#fde68a', background: notice.ok ? '#f0fdf4' : '#fffbeb', color: notice.ok ? '#166534' : '#92400e' }}>
          {notice.ok ? '✅ ' : '⚠️ '}{notice.text}
        </div>
      )}

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <div style={{ display: 'flex', gap: '0.7rem', flexWrap: 'wrap', alignItems: 'end' }}>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="afilter">Status</label>
            <select id="afilter" className="select" value={filter} onChange={(e) => setFilter(e.target.value)}>
              {FILTERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="adate">Date</label>
            <input id="adate" type="date" className="input" value={dateFilter} onChange={(e) => setDateFilter(e.target.value)} />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="card empty-state">⏳ Loading appointments…</div>
      ) : rows && rows.length > 0 ? (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Ref</th><th>Doctor</th><th>Date</th><th>Time</th><th>Status</th><th>Source</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.reference}</strong></td>
                  <td>{a.doctorName || '—'}</td>
                  <td>{a.date}</td>
                  <td>{a.time}</td>
                  <td><span className={`badge ${a.status === 'confirmed' ? 'badge-ok' : a.status === 'cancelled' ? 'badge-warn' : ''}`}>{a.status}</span></td>
                  <td style={{ fontSize: '0.82rem', color: 'var(--muted)' }}>{a.source === 'ai_receptionist' ? 'AI' : a.createdBy ? 'Family' : 'Patient'}</td>
                  <td>
                    {a.status === 'confirmed' && (
                      <button className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', minHeight: 36, color: 'var(--danger)' }} onClick={() => cancel(a)}>
                        Cancel
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="card empty-state">No appointments match the filters.</div>
      )}
      <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 10 }}>
        Cancelling is status-management only — no deletion. The patient receives a cancellation notification.
      </p>
    </div>
  );
}
