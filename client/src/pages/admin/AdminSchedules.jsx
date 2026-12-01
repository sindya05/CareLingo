const DEMO_SLOTS = [
  { id: 'S-1', doctor: 'Dr. Aisyah Tan', day: 'Mon–Fri', times: '09:00, 09:30, 10:00, 11:00, 14:00, 15:30', capacity: 6, booked: 4 },
  { id: 'S-2', doctor: 'Dr. Rajan Kumar', day: 'Tue, Thu', times: '09:00, 09:30, 10:00, 11:00', capacity: 4, booked: 2 },
  { id: 'S-3', doctor: 'Dr. Priya Nair', day: 'Wed, Fri', times: '10:00, 11:00, 14:00, 15:00, 16:00', capacity: 5, booked: 5 },
];

export default function AdminSchedules() {
  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Schedule Management</h1>
        <button className="btn btn-primary" onClick={() => alert('Demo: slot creation requires the AppointmentSlots collection (Phase 5).')}>
          ➕ Add availability
        </button>
      </div>
      <div className="table-wrap">
        <table className="data">
          <thead>
            <tr><th>ID</th><th>Doctor</th><th>Days</th><th>Slot times</th><th>Capacity</th><th>Booked (today)</th><th>Availability</th></tr>
          </thead>
          <tbody>
            {DEMO_SLOTS.map((s) => (
              <tr key={s.id}>
                <td>{s.id}</td><td><strong>{s.doctor}</strong></td><td>{s.day}</td><td>{s.times}</td>
                <td>{s.capacity}</td><td>{s.booked}</td>
                <td>
                  <span className={`badge ${s.booked >= s.capacity ? 'badge-warn' : 'badge-ok'}`}>
                    {s.booked >= s.capacity ? 'Fully booked' : `${s.capacity - s.booked} slots free`}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
