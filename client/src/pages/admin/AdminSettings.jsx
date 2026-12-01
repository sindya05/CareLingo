export default function AdminSettings() {
  return (
    <div style={{ maxWidth: 640 }}>
      <div className="admin-header"><h1 style={{ margin: 0 }}>Settings</h1></div>

      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Clinic profile</h3>
        <div className="field"><label htmlFor="cname">Clinic name</label><input id="cname" className="input" defaultValue="CareLingo Demo Clinic (KL)" disabled /></div>
        <div className="field"><label htmlFor="caddr">Address</label><input id="caddr" className="input" defaultValue="123 Jalan Sejahtera, Kuala Lumpur" disabled /></div>
        <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>Editing requires the database (Phase 3+).</p>
      </div>

      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>Staff access</h3>
        <p style={{ color: 'var(--muted)' }}>
          Administrator accounts and role-based access control will be implemented with Firebase
          Authentication in Phase 3. Until then this portal is an open demo.
        </p>
        <button className="btn btn-secondary" onClick={() => alert('Demo: staff management arrives with authentication (Phase 3).')}>
          👥 Manage staff (coming Phase 3)
        </button>
      </div>

      <div className="card">
        <h3>Queue policy</h3>
        <div className="field">
          <label htmlFor="qpol">Queue number issuance</label>
          <select id="qpol" className="select" disabled>
            <option>At appointment booking (demo)</option>
            <option>On clinic check-in</option>
          </select>
        </div>
        <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>Policy becomes configurable in Phase 5.</p>
      </div>
    </div>
  );
}
