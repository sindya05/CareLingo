import DemoBanner from '../../components/DemoBanner';

const DEMO = [
  { id: 1, patient: 'Aunty Mei Ling', doctor: 'Dr. Aisyah Tan — General', date: 'Wed, 10 Dec 2026', time: '09:30', status: 'Confirmed' },
  { id: 2, patient: 'Uncle Rama', doctor: 'Dr. Priya Nair — Orthopaedics', date: 'Thu, 18 Dec 2026', time: '14:00', status: 'Confirmed' },
];

export default function FamilyAppointments() {
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>Appointment Management</h1></div>
      <DemoBanner>Demonstration data. Booking on behalf of patients arrives with the database (Phase 5+).</DemoBanner>

      <div className="grid" style={{ gap: '0.8rem', marginBottom: '1.4rem' }}>
        {DEMO.map((a) => (
          <div className="list-item" key={a.id}>
            <span className="icon">🩺</span>
            <div className="body">
              <div className="title">{a.patient}</div>
              <div className="sub">{a.doctor}</div>
              <div className="sub">📅 {a.date} · 🕐 {a.time}</div>
            </div>
            <span className="badge badge-ok">{a.status}</span>
          </div>
        ))}
      </div>

      <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={() => alert('Demo: remote booking on behalf of a patient requires the appointment database (Phase 5).')}>
        ➕ Book appointment on behalf
      </button>
    </div>
  );
}
