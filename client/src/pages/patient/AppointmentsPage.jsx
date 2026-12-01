import { Link } from 'react-router-dom';
import DemoBanner from '../../components/DemoBanner';

// Demonstration records — Firestore-backed in Phase 5
const DEMO_APPOINTMENTS = [
  { id: 1, doctor: 'Dr. Aisyah Tan', dept: 'General', clinic: 'CareLingo Demo Clinic (KL)', date: 'Wed, 10 Dec 2026', time: '09:30', status: 'Confirmed' },
  { id: 2, doctor: 'Dr. Priya Nair', dept: 'Orthopaedics', clinic: 'Hospital Sejahtera', date: 'Thu, 18 Dec 2026', time: '14:00', status: 'Confirmed' },
];

const PAST = [
  { id: 3, doctor: 'Dr. Lim Wei Ming', dept: 'General', clinic: 'Hospital Sejahtera', date: 'Mon, 3 Nov 2026', time: '11:00', status: 'Completed' },
];

export default function AppointmentsPage() {
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>My Appointments</h1></div>
      <DemoBanner>Demonstration appointment records. Real bookings from Firestore arrive in Phase 5.</DemoBanner>

      <h2 style={{ fontSize: '1.2rem' }}>Upcoming</h2>
      <div className="grid" style={{ gap: '0.8rem', marginBottom: '1.6rem' }}>
        {DEMO_APPOINTMENTS.map((a) => (
          <div className="list-item" key={a.id}>
            <span className="icon">🩺</span>
            <div className="body">
              <div className="title">{a.doctor} — {a.dept}</div>
              <div className="sub">{a.clinic}</div>
              <div className="sub">📅 {a.date} · 🕐 {a.time}</div>
            </div>
            <span className="badge badge-ok">{a.status}</span>
          </div>
        ))}
      </div>

      <h2 style={{ fontSize: '1.2rem' }}>History</h2>
      <div className="grid" style={{ gap: '0.8rem' }}>
        {PAST.map((a) => (
          <div className="list-item" key={a.id}>
            <span className="icon">🗂️</span>
            <div className="body">
              <div className="title">{a.doctor} — {a.dept}</div>
              <div className="sub">{a.clinic} · {a.date}</div>
            </div>
            <span className="badge">{a.status}</span>
          </div>
        ))}
      </div>

      <Link to="/app/book" className="btn btn-primary btn-lg" style={{ marginTop: '1.6rem', width: '100%' }}>
        ➕ Book a new appointment
      </Link>
    </div>
  );
}
