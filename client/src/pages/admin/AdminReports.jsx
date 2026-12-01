const MONTH = [
  { label: 'Jul', appts: 410, walkins: 96 },
  { label: 'Aug', appts: 448, walkins: 88 },
  { label: 'Sep', appts: 476, walkins: 102 },
  { label: 'Oct', appts: 502, walkins: 110 },
  { label: 'Nov', appts: 531, walkins: 121 },
];

export default function AdminReports() {
  const max = Math.max(...MONTH.map((m) => m.appts));
  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Reports & Statistics</h1>
        <span className="badge">Demo data — Phase 9 delivers real reports</span>
      </div>

      <div className="grid grid-4" style={{ marginBottom: '1.6rem' }}>
        <div className="stat"><div className="num">531</div><div className="label">Appointments (Nov)</div></div>
        <div className="stat blue"><div className="num">121</div><div className="label">Walk-ins (Nov)</div></div>
        <div className="stat"><div className="num">94%</div><div className="label">On-time rate</div></div>
        <div className="stat blue"><div className="num">18m</div><div className="label">Avg. queue wait</div></div>
      </div>

      <div className="card">
        <h3>Monthly appointments (last 5 months)</h3>
        <div className="bar-chart" style={{ paddingBottom: 26 }}>
          {MONTH.map((m) => (
            <div key={m.label} className="bar" style={{ height: `${(m.appts / max) * 100}%` }}>
              <span className="val">{m.appts}</span>
              <span className="day">{m.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
