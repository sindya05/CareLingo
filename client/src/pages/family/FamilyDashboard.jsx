import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import { getLinkedPatients, listAssistanceRequests } from '../../services/familyBridgeClient';

const RELATIONSHIP_LABELS = {
  son: 'Son', daughter: 'Daughter', husband: 'Husband', wife: 'Wife',
  grandson: 'Grandson', granddaughter: 'Granddaughter', brother: 'Brother',
  sister: 'Sister', relative: 'Relative', trusted_caregiver: 'Trusted caregiver', other: 'Caregiver',
};

const ASSISTANCE_STATUS_LABELS = {
  pending: 'Waiting', acknowledged: 'Acknowledged', in_progress: 'In progress',
  completed: 'Completed', cancelled: 'Cancelled',
};

export default function FamilyDashboard() {
  const { user } = useAuth();
  const [patients, setPatients] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    (async () => {
      try {
        const [pData, rData] = await Promise.all([
          getLinkedPatients(),
          listAssistanceRequests('caregiver').catch(() => ({ requests: [] })),
        ]);
        setPatients(pData.patients || []);
        setRequests((rData.requests || []).filter((r) => r.status === 'pending' || r.status === 'in_progress'));
        setError('');
      } catch (e) { setError(e.message); }
      setLoading(false);
    })();
  }, []);

  return (
    <div className="page">
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🏠</span><h1>Family Dashboard</h1></div>
      {user?.name && <p style={{ color: 'var(--muted)', marginTop: -8 }}>Welcome back, {user.name}. 👋</p>}

      {error && (
        <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>
      )}

      <h2 style={{ fontSize: '1.2rem' }}>Linked patients</h2>
      {loading && <div className="card empty-state">⏳ Loading…</div>}
      {!loading && patients.length === 0 && (
        <div className="card empty-state">
          <div className="big">🔗</div>
          <p>No patients linked yet.<br />Go to <strong>Patients</strong> and enter the invitation code your family member shows you.</p>
          <Link className="btn btn-primary" to="/family/patients" style={{ marginTop: '0.6rem' }}>🔗 Link a patient</Link>
        </div>
      )}
      <div className="grid grid-2" style={{ marginBottom: '1.6rem' }}>
        {patients.map((p) => {
          const perms = Object.keys(p.permissions || {}).filter((k) => p.permissions[k]);
          return (
            <div className="card card-hover" key={p.linkId}>
              <div className="person-card" style={{ boxShadow: 'none', padding: 0, marginBottom: '0.8rem' }}>
                <div className="person-avatar">{(p.patientName || '?').charAt(0).toUpperCase()}</div>
                <div>
                  <div style={{ fontWeight: 800 }}>{p.patientName || 'Patient'}</div>
                  <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
                    My {RELATIONSHIP_LABELS[p.relationship] || 'relative'} · {perms.length} permission{perms.length === 1 ? '' : 's'}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                <Link className="btn btn-secondary" style={{ minHeight: 44 }} to={`/family/appointments?patient=${p.patientUid}`}>📅 Appointments</Link>
                {p.permissions?.view_queue && <Link className="btn btn-secondary" style={{ minHeight: 44 }} to={`/family/appointments?patient=${p.patientUid}&tab=queue`}>🔢 Queue</Link>}
              </div>
            </div>
          );
        })}
      </div>

      {requests.length > 0 && (
        <>
          <h2 style={{ fontSize: '1.2rem' }}>Help requests</h2>
          <div className="grid" style={{ gap: '0.8rem', marginBottom: '1.6rem' }}>
            {requests.map((r) => (
              <div className="list-item" key={r.id}>
                <span className="icon">🙋</span>
                <div className="body">
                  <div className="title">{(r.type || 'other').replace(/_/g, ' ')} {r.status === 'in_progress' && <span className="badge badge-ok">in progress</span>}{r.status === 'pending' && <span className="badge">new</span>}</div>
                  <div className="sub">{r.message || 'No message added.'}</div>
                </div>
                <span className="badge">{ASSISTANCE_STATUS_LABELS[r.status] || r.status}</span>
              </div>
            ))}
          </div>
        </>
      )}

      <h2 style={{ fontSize: '1.2rem' }}>Quick actions</h2>
      <div className="grid grid-4">
        <Link className="shortcut" to="/family/patients"><span className="sc-icon">👴</span>Patients</Link>
        <Link className="shortcut" to="/family/appointments"><span className="sc-icon">📅</span>Appointments</Link>
        <Link className="shortcut" to="/family/notifications"><span className="sc-icon">🔔</span>Notifications</Link>
        <Link className="shortcut" to="/family/permissions"><span className="sc-icon">🔐</span>Permissions</Link>
      </div>

      <DemoBanner>
        CareLingo Family Bridge — you only see what each patient has explicitly allowed you to.
      </DemoBanner>
    </div>
  );
}
