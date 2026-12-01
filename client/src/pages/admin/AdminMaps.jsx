import { Link } from 'react-router-dom';

const LOCATIONS = [
  { id: 'entrance', name: 'Main Entrance', type: 'Entry' },
  { id: 'counter', name: 'Registration Counter', type: 'Service' },
  { id: 'consultA', name: 'Consultation Room A', type: 'Consultation' },
  { id: 'consultB', name: 'Consultation Room B', type: 'Consultation' },
  { id: 'pharmacy', name: 'Pharmacy', type: 'Service' },
  { id: 'waiting', name: 'Waiting Area', type: 'Amenity' },
  { id: 'toilets', name: 'Toilets', type: 'Amenity' },
  { id: 'lifts', name: 'Lifts', type: 'Amenity' },
];

export default function AdminMaps() {
  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Hospital Map Management</h1>
        <button className="btn btn-primary" onClick={() => alert('Demo: map editing requires the HospitalMaps/NavigationLocations collections (Phase 8).')}>
          ➕ Add location
        </button>
      </div>

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <h3>CareLingo Demo Hospital — Level 1</h3>
        <p style={{ color: 'var(--muted)', margin: 0 }}>
          One demonstration floor plan with 8 interconnected locations is configured. The same plan
          powers the Patient Voice Navigator. Editing tools arrive in Phase 8.
        </p>
        <p style={{ marginTop: '0.8rem' }}>
          <Link to="/app/navigator" target="_blank" className="btn btn-secondary">🧭 Preview navigator page</Link>
        </p>
      </div>

      <div className="table-wrap">
        <table className="data">
          <thead><tr><th>Location</th><th>Type</th><th>Connected to</th></tr></thead>
          <tbody>
            {LOCATIONS.map((l) => (
              <tr key={l.id}>
                <td><strong>{l.name}</strong></td><td>{l.type}</td>
                <td>{l.id === 'entrance' ? 'Waiting Area' : l.id === 'counter' ? 'Waiting Area, Consultation A' : 'Per corridor graph'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
