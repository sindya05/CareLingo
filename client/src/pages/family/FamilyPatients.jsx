import DemoBanner from '../../components/DemoBanner';

const DEMO_PATIENTS = [
  { id: 1, name: 'Aunty Mei Ling', age: 74, languages: 'Mandarin, English', appointments: 2, consent: 'Full access granted' },
  { id: 2, name: 'Uncle Rama', age: 79, languages: 'Tamil, Malay', appointments: 1, consent: 'View-only access' },
];

export default function FamilyPatients() {
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>👴</span><h1>Linked Patients</h1></div>
      <DemoBanner>Demonstration patient profiles. Real links with consent management arrive in Phase 7.</DemoBanner>
      <div className="grid" style={{ gap: '0.8rem' }}>
        {DEMO_PATIENTS.map((p) => (
          <div className="card" key={p.id}>
            <div className="person-card" style={{ boxShadow: 'none', padding: 0, marginBottom: '0.7rem' }}>
              <div className="person-avatar">{p.name.charAt(0)}</div>
              <div>
                <div style={{ fontWeight: 800 }}>{p.name}</div>
                <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>Age {p.age}</div>
              </div>
            </div>
            <p style={{ margin: '0 0 0.3rem' }}>🗣️ Speaks: {p.languages}</p>
            <p style={{ margin: '0 0 0.3rem' }}>📅 Upcoming appointments: {p.appointments}</p>
            <span className={`badge ${p.consent.startsWith('Full') ? 'badge-ok' : 'badge-warn'}`}>{p.consent}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
