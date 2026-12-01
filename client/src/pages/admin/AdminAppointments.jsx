import { useState } from 'react';

const DEMO_APPOINTMENTS = [
  { id: 'A-101', patient: 'Aunty Mei Ling', doctor: 'Dr. Aisyah Tan', date: '10 Dec 2026', time: '09:30', status: 'Confirmed' },
  { id: 'A-102', patient: 'Uncle Rama', doctor: 'Dr. Priya Nair', date: '18 Dec 2026', time: '14:00', status: 'Confirmed' },
  { id: 'A-103', patient: 'Walk-in #41', doctor: 'Dr. Lim Wei Ming', date: 'Today', time: '11:00', status: 'Waiting' },
  { id: 'A-104', patient: 'Mrs. Devi Krishnan', doctor: 'Dr. Aisyah Tan', date: 'Today', time: '15:30', status: 'Completed' },
];

const FILTERS = ['All', 'Waiting', 'Confirmed', 'Completed'];

export default function AdminAppointments() {
  const [filter, setFilter] = useState('All');
  const rows = DEMO_APPOINTMENTS.filter((a) => filter === 'All' || a.status === filter);

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Appointment Management</h1>
        <div style={{ display: 'flex', gap: '0.5rem' }}>
          {FILTERS.map((f) => (
            <button
              key={f}
              className={`btn ${filter === f ? 'btn-primary' : 'btn-ghost'}`}
              style={{ padding: '0.5rem 1.1rem', minHeight: 44 }}
              onClick={() => setFilter(f)}
            >
              {f}
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>Ref</th><th>Patient</th><th>Doctor</th><th>Date</th><th>Time</th><th>Status</th><th>Actions</th></tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td>{a.id}</td><td><strong>{a.patient}</strong></td><td>{a.doctor}</td><td>{a.date}</td><td>{a.time}</td>
                <td><span className={`badge ${a.status === 'Completed' ? 'badge-ok' : a.status === 'Waiting' ? 'badge-warn' : ''}`}>{a.status}</span></td>
                <td>
                  <button className="btn btn-ghost" style={{ padding: '0.35rem 0.9rem', minHeight: 38 }} onClick={() => alert('Demo: approve/complete actions write to the database in Phase 5.')}>
                    Manage
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
