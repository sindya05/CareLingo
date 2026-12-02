import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';
import { listScannedAppointments, updateScannedAppointment, deleteScannedAppointment } from '../../services/scannerClient';
import { useAuth } from '../../context/AuthContext';

const LABELS = {
  hospitalName: 'Hospital / Clinic', patientName: 'Patient', date: 'Date', time: 'Time',
  department: 'Department', doctorName: 'Doctor', reference: 'Reference', room: 'Room',
  address: 'Address', instructions: 'Instructions', handwritten: 'Handwritten notes',
};

export default function ScannedAppointmentHistory() {
  const { user } = useAuth();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(null); // record being edited
  const [editFields, setEditFields] = useState({});
  const [error, setError] = useState('');
  const tts = useCareLingoTts({ language: 'en', slow: false });

  const load = async () => {
    try {
      const res = await listScannedAppointments();
      setRows([...res.upcoming, ...res.past.filter((p) => p.status !== 'deleted')]);
    } catch (e) { setError(e.message || 'Could not load records.'); }
    setLoading(false);
  };
  useEffect(() => { if (user) load(); else setLoading(false); }, [user?.uid]);

  const speak = (rec) => {
    tts.stop();
    const parts = [`Your ${rec.hospitalName || 'hospital'} appointment`];
    if (rec.date) parts.push(`is on ${rec.date}`);
    if (rec.time) parts.push(`at ${rec.time}`);
    if (rec.department) parts.push(`in ${rec.department}`);
    if (rec.doctorName) parts.push(`with ${rec.doctorName}`);
    if (rec.reference) parts.push(`, reference ${rec.reference}`);
    tts.speak(parts.join('') + '.');
  };

  const remove = async (id) => {
    await deleteScannedAppointment(id);
    setRows(rows.filter((r) => r.id !== id));
  };

  const saveEdit = async (id) => {
    await updateScannedAppointment(id, { fields: editFields });
    setEditing(null);
    load();
  };

  const setReminder = async (id, reminder) => {
    await updateScannedAppointment(id, { reminder });
    setRows(rows.map((r) => (r.id === id ? { ...r, reminder } : r)));
  };

  const today = new Date().toISOString().slice(0, 10);
  const upcoming = rows.filter((r) => (r.confirmedDateIso || r.date || '') >= today);
  const past = rows.filter((r) => (r.confirmedDateIso || r.date || '') < today);

  const RecordCard = ({ rec }) => (
    <div className="card" style={{ marginBottom: '0.9rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>🎫 {rec.hospitalName || 'Hospital card'}</h3>
        <span className={`badge ${(rec.confirmedDateIso || rec.date || '') >= today ? 'badge-ok' : ''}`}>
          {(rec.confirmedDateIso || rec.date || '') >= today ? 'Upcoming' : 'Past'}
        </span>
      </div>
      {editing === rec.id ? (
        <>
          {Object.entries(editFields).map(([k, v]) => (
            <div className="field" key={k}>
              <label>{LABELS[k] || k}</label>
              <input className="input" value={v} onChange={(e) => setEditFields({ ...editFields, [k]: e.target.value })} />
            </div>
          ))}
          <div style={{ display: 'flex', gap: '0.6rem' }}>
            <button className="btn btn-primary" onClick={() => saveEdit(rec.id)}>💾 Save</button>
            <button className="btn btn-ghost" onClick={() => setEditing(null)}>Cancel</button>
          </div>
        </>
      ) : (
        <>
          <div style={{ lineHeight: 1.9 }}>
            {rec.patientName && <div>👤 {rec.patientName}</div>}
            {rec.date && <div>📅 {rec.date}{rec.time ? ` at ${rec.time}` : ''}</div>}
            {rec.department && <div>🏥 {rec.department}</div>}
            {rec.doctorName && <div>👩‍⚕️ {rec.doctorName}</div>}
            {rec.reference && <div>🔖 {rec.reference}</div>}
            {rec.room && <div>📍 {rec.room}</div>}
            {rec.instructions && <div style={{ color: 'var(--muted)' }}>📝 {rec.instructions}</div>}
          </div>
          <div className="field" style={{ marginTop: 10 }}>
            <label htmlFor={`rem-${rec.id}`}>Reminder</label>
            <select id={`rem-${rec.id}`} className="select" value={rec.reminder || 'none'} onChange={(e) => setReminder(rec.id, e.target.value)}>
              <option value="none">No reminder</option>
              <option value="week_before">One week before</option>
              <option value="day_before">One day before</option>
              <option value="hours_2_before">Two hours before</option>
              <option value="custom">Custom (later)</option>
            </select>
            <p style={{ color: 'var(--muted)', fontSize: '0.85rem', margin: '0.3rem 0 0' }}>
              Preference saved — notification delivery arrives in a later phase.
            </p>
          </div>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', marginTop: 8 }}>
            <button className="btn btn-secondary" onClick={() => speak(rec)}>🔊 Read aloud</button>
            <button className="btn btn-ghost" onClick={() => { setEditing(rec.id); setEditFields({ hospitalName: rec.hospitalName || '', patientName: rec.patientName || '', date: rec.date || '', time: rec.time || '', department: rec.department || '', doctorName: rec.doctorName || '', reference: rec.reference || '', room: rec.room || '', address: rec.address || '', instructions: rec.instructions || '' }); }}>✏️ Edit</button>
            <button className="btn btn-danger" onClick={() => remove(rec.id)}>🗑️ Delete</button>
          </div>
          <p style={{ color: 'var(--muted)', fontSize: '0.85rem', marginTop: 8 }}>
            📄 Scanned from an external appointment card — not a CareLingo booking.
          </p>
        </>
      )}
    </div>
  );

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🗂️</span><h1>Scanned Appointments</h1></div>
      <div className="notice" style={{ marginBottom: '1.2rem' }}>
        📄 Appointments scanned from physical hospital cards. Card photos are never stored — only the details you confirmed.
      </div>
      <Link to="/app/scan" className="btn btn-primary" style={{ marginBottom: '1.4rem' }}>➕ Scan a new card</Link>
      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {loading && <div className="card empty-state">⏳ Loading…</div>}
      {!loading && rows.length === 0 && (
        <div className="card empty-state">
          <div className="big">🗂️</div>
          <p>No scanned appointments yet.</p>
          <Link to="/app/scan" className="btn btn-primary">Scan your first card</Link>
        </div>
      )}
      {!loading && upcoming.length > 0 && <><h2 style={{ fontSize: '1.15rem' }}>Upcoming</h2>{upcoming.map((rec) => <RecordCard key={rec.id} rec={rec} />)}</>}
      {!loading && past.length > 0 && <><h2 style={{ fontSize: '1.15rem', marginTop: '1.4rem' }}>Past</h2>{past.map((rec) => <RecordCard key={rec.id} rec={rec} />)}</>}
    </div>
  );
}
