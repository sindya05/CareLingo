const DEMO_DOCTORS = [
  { id: 'D-01', name: 'Dr. Aisyah Tan', dept: 'General Practice', days: 'Mon–Fri', hours: '09:00–17:00', status: 'On duty' },
  { id: 'D-02', name: 'Dr. Rajan Kumar', dept: 'Cardiology', days: 'Tue, Thu', hours: '09:00–13:00', status: 'On duty' },
  { id: 'D-03', name: 'Dr. Lim Wei Ming', dept: 'General Practice', days: 'Mon–Sat', hours: '08:30–16:30', status: 'Off today' },
  { id: 'D-04', name: 'Dr. Priya Nair', dept: 'Orthopaedics', days: 'Wed, Fri', hours: '10:00–18:00', status: 'On duty' },
];

export default function AdminDoctors() {
  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Doctor Management</h1>
        <button className="btn btn-primary" onClick={() => alert('Demo: doctor creation requires the database (Phase 3+).')}>➕ Add doctor</button>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>ID</th><th>Name</th><th>Department</th><th>Working days</th><th>Hours</th><th>Status</th></tr>
          </thead>
          <tbody>
            {DEMO_DOCTORS.map((d) => (
              <tr key={d.id}>
                <td>{d.id}</td><td><strong>{d.name}</strong></td><td>{d.dept}</td><td>{d.days}</td><td>{d.hours}</td>
                <td><span className={`badge ${d.status === 'On duty' ? 'badge-ok' : ''}`}>{d.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
