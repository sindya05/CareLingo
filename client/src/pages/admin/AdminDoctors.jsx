import { useEffect, useState } from 'react';
import { getAdminDoctors, updateAdminDoctor } from '../../services/adminClient';

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };

export default function AdminDoctors() {
  const [doctors, setDoctors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // {ok, text}
  const [editing, setEditing] = useState(null); // doctor id
  const [draft, setDraft] = useState(null); // { name, department, workingDays[] }

  const load = async () => {
    try { setDoctors((await getAdminDoctors()).doctors); } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const flash = (ok, text) => { setNotice({ ok, text }); setTimeout(() => setNotice(null), 5000); };

  const beginEdit = (d) => {
    setEditing(d.id);
    setDraft({ name: d.name, department: d.department, workingDays: [...d.workingDays] });
  };

  const save = async (id) => {
    setError('');
    try {
      await updateAdminDoctor(id, draft);
      setEditing(null);
      flash(true, 'Doctor updated. Booking availability reflects the change immediately.');
      await load();
    } catch (e) { flash(false, e.message); }
  };

  const toggleActive = async (d) => {
    setError('');
    try {
      await updateAdminDoctor(d.id, { active: !d.active });
      flash(true, `${d.name} ${d.active ? 'deactivated (cannot be booked)' : 'reactivated'}.`);
      await load();
    } catch (e) { flash(false, e.message); }
  };

  const toggleDay = (day) => {
    setDraft((s) => ({ ...s, workingDays: s.workingDays.includes(day) ? s.workingDays.filter((x) => x !== day) : [...s.workingDays, day] }));
  };

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Doctor Management</h1>
        <span className="badge">live data</span>
      </div>
      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && (
        <div className="notice" style={{ borderColor: notice.ok ? '#86efac' : '#fde68a', background: notice.ok ? '#f0fdf4' : '#fffbeb', color: notice.ok ? '#166534' : '#92400e' }}>
          {notice.ok ? '✅ ' : '⚠️ '}{notice.text}
        </div>
      )}

      {loading ? (
        <div className="card empty-state">⏳ Loading doctors…</div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr><th>Name</th><th>Department</th><th>Working days</th><th>Hours</th><th>Status</th><th>Actions</th></tr>
            </thead>
            <tbody>
              {doctors.map((d) => (
                <tr key={d.id}>
                  <td><strong>{d.name}</strong></td>
                  <td>{editing === d.id ? (
                    <input className="input" style={{ minWidth: 140 }} value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })} />
                  ) : d.department}</td>
                  <td>{editing === d.id ? (
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                      {DAYS.map((day) => (
                        <button key={day} type="button" className={`btn ${draft.workingDays.includes(day) ? 'btn-primary' : 'btn-ghost'}`} style={{ padding: '0.2rem 0.5rem', minHeight: 32, fontSize: '0.8rem' }} onClick={() => toggleDay(day)}>
                          {DAY_LABEL[day]}
                        </button>
                      ))}
                    </div>
                  ) : d.workingDays.map((x) => DAY_LABEL[x]).join(', ')}</td>
                  <td>{d.workingHours || '—'}</td>
                  <td>
                    <span className={`badge ${d.active && d.worksToday ? 'badge-ok' : d.active ? '' : 'badge-warn'}`}>
                      {!d.active ? 'Inactive' : d.worksToday ? 'On duty' : 'Off today'}
                    </span>
                  </td>
                  <td>
                    {editing === d.id ? (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn btn-primary" style={{ minHeight: 36, padding: '0.2rem 0.8rem' }} onClick={() => save(d.id)}>Save</button>
                        <button className="btn btn-ghost" style={{ minHeight: 36, padding: '0.2rem 0.8rem' }} onClick={() => setEditing(null)}>Cancel</button>
                      </div>
                    ) : (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button className="btn btn-secondary" style={{ minHeight: 36, padding: '0.2rem 0.8rem' }} onClick={() => beginEdit(d)}>Edit</button>
                        <button className={`btn ${d.active ? 'btn-ghost' : 'btn-primary'}`} style={{ minHeight: 36, padding: '0.2rem 0.8rem' }} onClick={() => toggleActive(d)}>
                          {d.active ? 'Deactivate' : 'Reactivate'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 10 }}>
        Deactivation is used instead of deletion so existing appointment history and references stay intact.
        Changes affect booking availability immediately.
      </p>
    </div>
  );
}
