import { useState } from 'react';
import DemoBanner from '../../components/DemoBanner';

const INITIAL = [
  { id: 1, name: 'Aunty Mei Ling (Mother)', view: true, book: true, alerts: true },
  { id: 2, name: 'Uncle Rama (Father)', view: true, book: false, alerts: true },
];

export default function FamilyPermissions() {
  const [perms, setPerms] = useState(INITIAL);

  const toggle = (id, key) =>
    setPerms(perms.map((p) => (p.id === id ? { ...p, [key]: !p[key] } : p)));

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🔐</span><h1>Access Permissions</h1></div>
      <DemoBanner>
        Demonstration toggles only — real consent-backed permissions are enforced by the backend in Phase 7.
      </DemoBanner>

      <div className="grid" style={{ gap: '1rem' }}>
        {perms.map((p) => (
          <div className="card" key={p.id}>
            <h3 style={{ marginBottom: '0.6rem' }}>{p.name}</h3>
            {[
              ['view', '👁️ View appointments & queue'],
              ['book', '📅 Book appointments on behalf'],
              ['alerts', '🔔 Receive reminders & updates'],
            ].map(([key, label]) => (
              <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.7rem', padding: '0.5rem 0', fontSize: '1.05rem', cursor: 'pointer' }}>
                <input type="checkbox" checked={p[key]} onChange={() => toggle(p.id, key)} style={{ width: 22, height: 22 }} />
                {label}
              </label>
            ))}
            <button className="btn btn-danger" style={{ marginTop: '0.6rem' }} onClick={() => alert('Demo: access revocation is enforced by the backend in Phase 7.')}>
              Revoke all access
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
