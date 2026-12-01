import { useMemo, useState } from 'react';
import DemoBanner from '../../components/DemoBanner';

// Demonstration data — replaced by Firestore-backed slots in Phase 5
const DEMO_CLINICS = ['CareLingo Demo Clinic (KL)', 'Hospital Sejahtera (Shah Alam)'];
const DEMO_DOCTORS = {
  'CareLingo Demo Clinic (KL)': ['Dr. Aisyah Tan — General', 'Dr. Rajan Kumar — Cardiology'],
  'Hospital Sejahtera (Shah Alam)': ['Dr. Lim Wei Ming — General', 'Dr. Priya Nair — Orthopaedics'],
};
const DEMO_DAYS = ['Mon 8 Dec', 'Tue 9 Dec', 'Wed 10 Dec', 'Thu 11 Dec'];
const DEMO_TIMES = ['09:00', '09:30', '10:00', '11:00', '14:00', '15:30'];

export default function BookingPage() {
  const [clinic, setClinic] = useState('');
  const [doctor, setDoctor] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('');
  const [confirmed, setConfirmed] = useState(null);

  const doctors = useMemo(() => (clinic ? DEMO_DOCTORS[clinic] : []), [clinic]);

  const step = !clinic ? 1 : !doctor ? 2 : !day ? 3 : !time ? 4 : 5;

  const confirm = () => {
    setConfirmed({ clinic, doctor, day, time, ref: 'DEMO-' + Math.floor(1000 + Math.random() * 9000) });
  };

  if (confirmed) {
    return (
      <div className="page" style={{ maxWidth: 560 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '3.4rem' }}>✅</div>
          <h1>Demo booking saved</h1>
          <p style={{ color: 'var(--muted)' }}>
            This is a <strong>local demo confirmation</strong> — nothing was written to a database yet.
          </p>
          <div style={{ textAlign: 'left', margin: '1.2rem 0', lineHeight: 2 }}>
            <div>🏥 {confirmed.clinic}</div>
            <div>👩‍⚕️ {confirmed.doctor}</div>
            <div>📅 {confirmed.day} at {confirmed.time}</div>
            <div>🔖 Ref: <strong>{confirmed.ref}</strong></div>
          </div>
          <button className="btn btn-secondary btn-lg" onClick={() => { setConfirmed(null); setClinic(''); setDoctor(''); setDay(''); setTime(''); }}>
            Book another (demo)
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>Book Appointment</h1></div>
      <DemoBanner>
        All clinics, doctors and time slots below are <strong>demonstration data</strong>. Real
        availability from Firestore arrives in Phase 5.
      </DemoBanner>

      <div className="card">
        <p style={{ fontWeight: 700, color: 'var(--teal-700)' }}>Step {Math.min(step, 4)} of 4</p>

        <div className="field">
          <label htmlFor="clinic">1. Choose clinic</label>
          <select id="clinic" className="select" value={clinic} onChange={(e) => { setClinic(e.target.value); setDoctor(''); }}>
            <option value="">— Select a clinic —</option>
            {DEMO_CLINICS.map((c) => <option key={c}>{c}</option>)}
          </select>
        </div>

        {clinic && (
          <div className="field">
            <label htmlFor="doctor">2. Choose doctor</label>
            <select id="doctor" className="select" value={doctor} onChange={(e) => { setDoctor(e.target.value); setDay(''); }}>
              <option value="">— Select a doctor —</option>
              {doctors.map((d) => <option key={d}>{d}</option>)}
            </select>
          </div>
        )}

        {doctor && (
          <div className="field">
            <label>3. Choose date</label>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(120px,1fr))' }}>
              {DEMO_DAYS.map((d) => (
                <button key={d} className={`lang-card ${day === d ? 'selected' : ''}`} style={{ padding: '0.9rem 0.5rem', fontSize: '1rem' }} onClick={() => { setDay(d); setTime(''); }}>
                  {d}
                </button>
              ))}
            </div>
          </div>
        )}

        {day && (
          <div className="field">
            <label>4. Choose time</label>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(100px,1fr))' }}>
              {DEMO_TIMES.map((t) => (
                <button key={t} className={`lang-card ${time === t ? 'selected' : ''}`} style={{ padding: '0.8rem 0.4rem', fontSize: '1.05rem' }} onClick={() => setTime(t)}>
                  {t}
                </button>
              ))}
            </div>
          </div>
        )}

        {time && (
          <div>
            <div className="notice" style={{ marginBottom: '1rem' }}>
              <strong>Review:</strong> {doctor} · {clinic}<br />{day} at {time}
            </div>
            <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={confirm}>
              ✅ Confirm booking
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
