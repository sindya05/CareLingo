const WEEK = [
  { day: 'Mon', appointments: 22 },
  { day: 'Tue', appointments: 31 },
  { day: 'Wed', appointments: 27 },
  { day: 'Thu', appointments: 38 },
  { day: 'Fri', appointments: 34 },
  { day: 'Sat', appointments: 18 },
  { day: 'Sun', appointments: 9 },
];

export default function AdminDashboard() {
  const max = Math.max(...WEEK.map((w) => w.appointments));
  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Dashboard</h1>
        <span className="badge">Tuesday, 2 December 2026 · Demo data</span>
      </div>

      <div className="grid grid-4" style={{ marginBottom: '1.6rem' }}>
        <div className="stat"><div className="num">34</div><div className="label">Appointments today</div></div>
        <div className="stat blue"><div className="num">18</div><div className="label">Patients in queue</div></div>
        <div className="stat"><div className="num">7</div><div className="label">Doctors on duty</div></div>
        <div className="stat blue"><div className="num">96%</div><div className="label">Attendance rate</div></div>
      </div>

      <div className="grid grid-2" style={{ alignItems: 'start' }}>
        <div className="card">
          <h3>Appointments this week</h3>
          <div className="bar-chart" style={{ paddingBottom: 26 }}>
            {WEEK.map((w) => (
              <div key={w.day} className="bar" style={{ height: `${(w.appointments / max) * 100}%` }}>
                <span className="val">{w.appointments}</span>
                <span className="day">{w.day}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="card">
          <h3>Live queue (demo)</h3>
          <div style={{ borderRadius: '0.8rem', overflow: 'hidden', border: '1px solid var(--line)' }}>
            {[
              { n: 8, name: 'Aunty Mei Ling', now: true },
              { n: 9, name: 'Walk-in #41', now: false },
              { n: 10, name: 'Uncle Rama', now: false },
              { n: 11, name: 'Walk-in #42', now: false },
            ].map((q) => (
              <div key={q.n} className={`queue-row ${q.now ? 'now' : ''}`}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.9rem' }}>
                  <span className="num">#{q.n}</span>
                  <span style={{ fontWeight: 600 }}>{q.name}</span>
                </div>
                {q.now ? <span className="badge badge-ok">Serving</span> : <span className="badge">Waiting</span>}
              </div>
            ))}
          </div>
          <div className="grid grid-2" style={{ marginTop: '1rem' }}>
            <button className="btn btn-primary" onClick={() => alert('Demo: "call next" will drive the real queue in Phase 5.')}>📢 Call next patient</button>
            <button className="btn btn-secondary" onClick={() => alert('Demo: skip absent patient is a Phase 5 queue action.')}>⏭️ Skip absent</button>
          </div>
        </div>
      </div>
    </div>
  );
}
