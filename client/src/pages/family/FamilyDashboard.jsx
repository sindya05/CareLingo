import { Link } from 'react-router-dom';
import DemoBanner from '../../components/DemoBanner';
import { useAuth } from '../../context/AuthContext';

const DEMO_PATIENTS = [
  { id: 1, name: 'Aunty Mei Ling', age: 74, next: 'Dr. Aisyah Tan — Wed 10 Dec, 09:30', queue: 12, serving: 8 },
  { id: 2, name: 'Uncle Rama', age: 79, next: 'Dr. Priya Nair — Thu 18 Dec, 14:00', queue: null, serving: null },
];

export default function FamilyDashboard() {
  const { user } = useAuth();
  return (
    <div className="page">
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🏠</span><h1>Family Dashboard</h1></div>
      {user?.name && (
        <p style={{ color: 'var(--muted)', marginTop: -8 }}>Welcome back, {user.name}. 👋</p>
      )}
      <DemoBanner>
        Caregiver dashboard demo — you are logged in as a <strong>demonstration family member</strong>.
        Real caregiver accounts, consent and linking arrive in Phase 7.
      </DemoBanner>

      <h2 style={{ fontSize: '1.2rem' }}>Linked patients</h2>
      <div className="grid grid-2" style={{ marginBottom: '1.6rem' }}>
        {DEMO_PATIENTS.map((p) => (
          <div className="card card-hover" key={p.id}>
            <div className="person-card" style={{ boxShadow: 'none', padding: 0, marginBottom: '0.8rem' }}>
              <div className="person-avatar">{p.name.charAt(0)}</div>
              <div>
                <div style={{ fontWeight: 800 }}>{p.name}</div>
                <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>Age {p.age} · Mother</div>
              </div>
            </div>
            <p style={{ margin: 0 }}><strong>Next appointment:</strong><br />{p.next}</p>
            {p.queue ? (
              <div className="notice" style={{ marginTop: '0.8rem' }}>
                🔢 Queue: <strong>#{p.queue}</strong> · serving #{p.serving} ·{' '}
                <Link to="/family/appointments">monitor</Link>
              </div>
            ) : (
              <div className="notice" style={{ marginTop: '0.8rem' }}>Not in a queue right now.</div>
            )}
          </div>
        ))}
      </div>

      <h2 style={{ fontSize: '1.2rem' }}>Quick actions</h2>
      <div className="grid grid-4">
        <Link className="shortcut" to="/family/appointments"><span className="sc-icon">📅</span>Appointments</Link>
        <Link className="shortcut" to="/family/patients"><span className="sc-icon">👴</span>Patients</Link>
        <Link className="shortcut" to="/family/notifications"><span className="sc-icon">🔔</span>Notifications</Link>
        <Link className="shortcut" to="/family/permissions"><span className="sc-icon">🔐</span>Permissions</Link>
      </div>
    </div>
  );
}
