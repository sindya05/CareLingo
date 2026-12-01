const DEMO_PATIENTS = [
  { id: 'P-001', name: 'Aunty Mei Ling', age: 74, language: 'Mandarin', family: 'Sarah (daughter)', appointments: 12 },
  { id: 'P-002', name: 'Uncle Rama', age: 79, language: 'Tamil', family: 'Kumar (son)', appointments: 8 },
  { id: 'P-003', name: 'Mr. Tan Ah Kow', age: 81, language: 'Malay', family: '—', appointments: 4 },
  { id: 'P-004', name: 'Mrs. Devi Krishnan', age: 68, language: 'Tamil', family: 'Priya (daughter)', appointments: 9 },
];

export default function AdminPatients() {
  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Patient Management</h1>
        <input className="input" style={{ maxWidth: 260 }} placeholder="🔍 Search patients (demo)" />
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>ID</th><th>Name</th><th>Age</th><th>Preferred language</th><th>Linked family</th><th>Total appointments</th></tr>
          </thead>
          <tbody>
            {DEMO_PATIENTS.map((p) => (
              <tr key={p.id}>
                <td>{p.id}</td><td><strong>{p.name}</strong></td><td>{p.age}</td><td>{p.language}</td><td>{p.family}</td><td>{p.appointments}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p style={{ color: 'var(--muted)', marginTop: '0.8rem', fontSize: '0.95rem' }}>
        ⚠️ Demonstration records — no real patient data. Editing arrives with Firestore (Phase 3+).
      </p>
    </div>
  );
}
