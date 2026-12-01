import { Link } from 'react-router-dom';
import DemoBanner from '../../components/DemoBanner';

const DEMO_FAMILY = [
  { id: 1, name: 'Sarah (Daughter)', access: 'View appointments · Book on behalf', status: 'Connected' },
  { id: 2, name: 'Michael (Son)', access: 'View appointments', status: 'Pending consent' },
];

export default function FamilyBridgePage() {
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>👨‍👩‍👧</span><h1>Family Bridge</h1></div>
      <DemoBanner>Demonstration family links. Real caregiver linking with consent arrives in Phase 7.</DemoBanner>

      <h2 style={{ fontSize: '1.2rem' }}>Connected family members</h2>
      <div className="grid" style={{ gap: '0.8rem', marginBottom: '1.4rem' }}>
        {DEMO_FAMILY.map((f) => (
          <div className="person-card" key={f.id}>
            <div className="person-avatar">{f.name.charAt(0)}</div>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 700 }}>{f.name}</div>
              <div style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>{f.access}</div>
            </div>
            <span className={`badge ${f.status === 'Connected' ? 'badge-ok' : 'badge-warn'}`}>{f.status}</span>
          </div>
        ))}
      </div>

      <div className="notice" style={{ marginBottom: '1.4rem' }}>
        🔐 Family members can only see what you allow. You can revoke access at any time
        (permissions management arrives in Phase 7).
      </div>

      <Link to="/app/help" className="btn btn-secondary">Need help managing family access?</Link>
    </div>
  );
}
