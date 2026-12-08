import { apiUrl } from '../../utils/apiBase';
import { useEffect, useState } from 'react';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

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

/** Schedule management: edit doctor working days with clash impact preview. */
export default function AdminSchedules() {
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null);
  const [editing, setEditing] = useState(null); // { id, name, workingDays[] }
  const [impact, setImpact] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try { setDoctors((await adminFetch('/api/admin/doctors')).doctors); } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const flash = (ok, text) => { setNotice({ ok, text }); setTimeout(() => setNotice(null), 7000); };

  const beginEdit = (d) => {
    setEditing({ id: d.id, name: d.name, workingDays: [...d.workingDays] });
    setImpact(null);
  };

  // Live clash preview whenever the draft days change
  useEffect(() => {
    if (!editing) { setImpact(null); return; }
    const id = setTimeout(async () => {
      try {
        setImpact(await adminFetch('/api/admin/doctors/' + editing.id + '/schedule-impact?workingDays=' + editing.workingDays.join(',')));
      } catch { setImpact(null); }
    }, 400);
    return () => clearTimeout(id);
  }, [editing]);

  const toggleDay = (day) => {
    setEditing((s) => ({ ...s, workingDays: s.workingDays.includes(day) ? s.workingDays.filter((x) => x !== day) : [...s.workingDays, day] }));
  };

  const save = async () => {
    if (!editing.workingDays.length) { flash(false, 'A doctor needs at least one working day.'); return; }
    setBusy(true);
    try {
      await adminFetch('/api/admin/doctors/' + editing.id, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workingDays: editing.workingDays }),
      });
      flash(true, 'Schedule saved for ' + editing.name + '. Booking availability updated immediately.');
      setEditing(null);
      await load();
    } catch (e) { flash(false, e.message); }
    setBusy(false);
  };

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Schedule Management</h1>
        <span className="badge">live data</span>
      </div>
      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && (
        <div className="notice" style={{ borderColor: notice.ok ? '#86efac' : '#fde68a', background: notice.ok ? '#f0fdf4' : '#fffbeb', color: notice.ok ? '#166534' : '#92400e' }}>
          {notice.ok ? '✅ ' : '⚠️ '}{notice.text}
        </div>
      )}

      {loading ? (
        <div className="card empty-state">⏳ Loading schedules…</div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Doctor</th><th>Department</th><th>Working days</th><th>Hours</th><th>Actions</th></tr></thead>
            <tbody>
              {doctors.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong></td>
                  <td>{d.department}</td>
                  <td>{editing === null || editing.id !== d.id ? d.workingDays.map((x) => DAY_LABEL[x]).join(', ') : (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {DAYS.map((day) => (
                        <button key={day} type="button" className={`btn ${editing.workingDays.includes(day) ? 'btn-primary' : 'btn-ghost'}`} style={{ padding: '0.2rem 0.5rem', minHeight: 32, fontSize: '0.8rem' }} onClick={() => toggleDay(day)}>
                          {DAY_LABEL[day]}
                        </button>
                      ))}
                    </div>
                  )}</td>
                  <td>{d.workingHours || '—'}</td>
                  <td>
                    {editing && editing.id === d.id ? (
                      <button className="btn btn-primary" style={{ minHeight: 36, padding: '0.2rem 0.8rem' }} disabled={busy} onClick={save}>Save</button>
                    ) : (
                      <button className="btn btn-secondary" style={{ minHeight: 36, padding: '0.2rem 0.8rem' }} onClick={() => beginEdit(d)}>Edit days</button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && impact && (
        <div className={`notice`} style={{ marginTop: 12, borderColor: impact.clashCount ? '#fde68a' : '#86efac', background: impact.clashCount ? '#fffbeb' : '#f0fdf4', color: impact.clashCount ? '#92400e' : '#166534' }}>
          {impact.clashCount === 0
            ? '✅ No upcoming confirmed appointments fall on removed days — safe to save.'
            : '⚠️ ' + impact.clashCount + ' upcoming confirmed appointment(s) fall on removed days: '
              + impact.clashes.map((c) => c.reference + ' (' + c.date + ')').join(', ')
              + '. Saving will NOT cancel them, but patients cannot reschedule onto removed days. Consider contacting affected patients.'}
        </div>
      )}
      <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 10 }}>
        Slot times follow the clinic schedule (09:00–18:00, 30-minute slots). Schedule changes never
        silently cancel existing confirmed appointments.
      </p>
    </div>
  );
}
