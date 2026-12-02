import { useEffect, useState } from 'react';
import DemoBanner from '../../components/DemoBanner';
import { getLinkedPatients } from '../../services/familyBridgeClient';

// Read-only view: permissions are GRANTED by the patient, never set by the caregiver.
const PERMISSION_LABELS = {
  view_appointments: 'See upcoming appointments',
  book_appointments: 'Book appointments',
  reschedule_appointments: 'Reschedule appointments',
  cancel_appointments: 'Cancel appointments',
  view_queue: 'See queue number',
  view_scanned_appointments: 'See scanned appointment cards',
  manage_reminders: 'Set reminders',
  receive_reminders: 'Receive reminders',
  receive_queue_updates: 'Receive queue alerts',
  receive_assistance_requests: 'Receive assistance requests',
};

export default function FamilyPermissions() {
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const data = await getLinkedPatients();
        setPatients(data.patients || []);
      } catch (e) { setError(e.message); }
      setLoading(false);
    })();
  }, []);

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🔐</span><h1>Permissions</h1></div>
      <div className="notice" style={{ marginBottom: '1rem' }}>
        🔐 Permissions are chosen by the patient. To request more access, ask them to update
        “Choose what they can do” in their Family Bridge page.
      </div>

      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {loading && <div className="card empty-state">⏳ Loading…</div>}
      {!loading && patients.length === 0 && (
        <div className="card empty-state"><div className="big">🔗</div><p>Link a patient first.</p></div>
      )}
      {patients.map((p) => {
        const perms = Object.keys(p.permissions || {}).filter((k) => p.permissions[k]);
        return (
          <div className="card" style={{ marginBottom: '0.9rem' }} key={p.linkId}>
            <h3>👴 {p.patientName || 'Patient'}</h3>
            {perms.length === 0 ? (
              <p style={{ color: 'var(--muted)' }}>No permissions granted yet.</p>
            ) : (
              perms.map((k) => (
                <div key={k} style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.25rem 0' }}>
                  <span>✅</span><span>{PERMISSION_LABELS[k] || k.replace(/_/g, ' ')}</span>
                </div>
              ))
            )}
          </div>
        );
      })}

      <DemoBanner>
        You can never change your own permissions — the patient is always in control.
      </DemoBanner>
    </div>
  );
}
