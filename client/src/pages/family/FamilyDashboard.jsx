import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';
import { useApp } from '../../context/AppContext';
import { getLinkedPatients, respondToAssistanceRequest, setAssistanceRequestStatus } from '../../services/familyBridgeClient';

const RELATIONSHIP_LABELS = {
  son: 'Son', daughter: 'Daughter', husband: 'Husband', wife: 'Wife',
  grandson: 'Grandson', granddaughter: 'Granddaughter', brother: 'Brother',
  sister: 'Sister', relative: 'Relative', trusted_caregiver: 'Trusted caregiver', other: 'Caregiver',
};

const ASSISTANCE_TYPE_LABELS = {
  book_appointment: '📅 Help booking an appointment',
  understand_card: '📄 Help understanding a card',
  manage_visit: '🏥 Help managing a visit',
  transportation: '🚗 Transportation help',
  contact_me: '📞 Please contact me',
  other: '❓ Other assistance',
};

const STATUS_LABELS = {
  pending: 'New', acknowledged: 'Acknowledged', in_progress: 'In progress',
  completed: 'Completed', cancelled: 'Cancelled',
};

// Contextual action per assistance type: shown only when the caregiver holds the permission
const TYPE_ACTIONS = [
  { type: 'book_appointment', label: '📅 Book appointment', permission: 'book_appointments', to: (uid) => `/family/appointments?patient=${uid}` },
  { type: 'understand_card', label: '📄 View scanned cards', permission: 'view_scanned_appointments', to: (uid) => `/family/appointments?patient=${uid}` },
  { type: 'manage_visit', label: '🔢 Check queue', permission: 'view_queue', to: (uid) => `/family/appointments?patient=${uid}&tab=queue` },
  { type: 'transportation', label: '📅 Check appointment time', permission: 'view_appointments', to: (uid) => `/family/appointments?patient=${uid}` },
  { type: 'contact_me', label: '📞 Call the patient', permission: null, to: null },
];

function timeAgo(ts) {
  if (!ts?.seconds) return '';
  const s = Math.floor(Date.now() / 1000 - ts.seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return new Date(ts.toDate()).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function FamilyDashboard() {
  const { user } = useAuth();
  const { language } = useApp();
  const tts = useCareLingoTts({ language: language || 'en' });
  const [patients, setPatients] = useState([]);
  const [requests, setRequests] = useState([]);
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [respondTo, setRespondTo] = useState(null); // requestId being answered
  const [responseText, setResponseText] = useState('');
  const [busy, setBusy] = useState(false);

  // Linked patients — realtime. The backend list resolves patient names via the
  // Admin SDK (rules-independent); the familyLinks onSnapshot then merges the
  // LIVE permissions/status so grant/revoke changes reflect instantly.
  useEffect(() => {
    // One-shot backend load for names + baseline
    getLinkedPatients().then((d) => setPatients(d.patients || []))
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));

    if (!firebaseReady || !user?.uid) return;
    const q = query(collection(db, 'familyLinks'), where('caregiverUid', '==', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const links = snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((l) => l.status === 'active');
      setPatients((prev) => {
        const byUid = Object.fromEntries(prev.map((p) => [p.patientUid, p]));
        return links.map((l) => ({
          linkId: l.id,
          patientUid: l.patientUid,
          patientName: l.patientName || byUid[l.patientUid]?.patientName || null,
          relationship: l.relationship,
          permissions: l.permissions || {},
        }));
      });
      if (!loading) setLoading(false);
    }, (e) => setError(e.message));
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  // Realtime: assistance requests addressed to this caregiver
  useEffect(() => {
    if (!firebaseReady || !user?.uid) return;
    const q = query(collection(db, 'assistanceRequests'), where('recipients', 'array-contains', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setRequests(rows);
    }, (e) => setError(e.message));
    return unsub;
  }, [user?.uid]);

  // Realtime: notifications (drives the unread badge)
  useEffect(() => {
    if (!firebaseReady || !user?.uid) return;
    const q = query(collection(db, 'notifications'), where('recipientUid', '==', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setNotifications(rows);
    }, () => {});
    return unsub;
  }, [user?.uid]);

  const patientByUid = Object.fromEntries(patients.map((p) => [p.patientUid, p]));
  const unread = notifications.filter((n) => !n.read).length;
  const openRequests = requests.filter((r) => ['pending', 'acknowledged', 'in_progress'].includes(r.status));

  const respond = async (r, status, text) => {
    setBusy(true);
    try {
      if (text !== undefined && text !== null && text !== '') {
        await respondToAssistanceRequest(r.id, text);
      }
      if (status) await setAssistanceRequestStatus(r.id, status, 'caregiver');
      setRespondTo(null);
      setResponseText('');
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const speakRequest = (r) => {
    const pname = r.patientName || patientByUid[r.patientUid]?.patientName || 'Your family member';
    const label = ASSISTANCE_TYPE_LABELS[r.type] || r.type;
    tts.stop();
    tts.speak(`${pname} needs help: ${label}. ${r.message || ''} Status: ${STATUS_LABELS[r.status] || r.status}.`);
  };

  return (
    <div className="page">
      <div className="page-title">
        <span style={{ fontSize: '1.8rem' }}>🏠</span><h1>Family Dashboard</h1>
        {unread > 0 && <span className="badge badge-ok" style={{ marginLeft: 10, fontSize: '1rem' }}>🔔 {unread} new</span>}
      </div>
      {user?.name && <p style={{ color: 'var(--muted)', marginTop: -8 }}>Welcome back, {user.name}. 👋</p>}

      {error && (
        <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>
      )}

      {/* Incoming assistance requests — always visible, live */}
      <h2 style={{ fontSize: '1.2rem' }}>🙋 Incoming assistance requests</h2>
      {requests.length === 0 ? (
        <div className="card empty-state" style={{ marginBottom: '1.2rem' }}>
          <div className="big">🙋</div>
          <p>
            No assistance requests right now.<br />
            When {patients.length ? 'your linked patient' : 'a linked patient'} asks for help, it appears here instantly.
          </p>
        </div>
      ) : openRequests.length === 0 ? (
        <div className="card empty-state" style={{ marginBottom: '1.2rem' }}>All requests handled. 👍</div>
      ) : (
        openRequests.map((r) => {
          const patient = patientByUid[r.patientUid];
          const rel = patient ? RELATIONSHIP_LABELS[patient.relationship] || patient.relationship : null;
          return (
            <div className="card" style={{ marginBottom: '0.9rem', borderColor: r.status === 'pending' ? '#60a5fa' : undefined }} key={r.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>
                    👴 {r.patientName || patient?.patientName || 'Patient'}
                    {rel && <span style={{ color: 'var(--muted)', fontWeight: 400 }}> · your {rel.toLowerCase()}</span>}
                  </div>
                  <div>{ASSISTANCE_TYPE_LABELS[r.type] || r.type}</div>
                  {r.message && <div style={{ color: 'var(--muted)', fontStyle: 'italic' }}>“{r.message}”</div>}
                  <div style={{ color: 'var(--muted)', fontSize: '0.85rem', marginTop: 2 }}>
                    {timeAgo(r.createdAt)} · <span className="badge">{STATUS_LABELS[r.status] || r.status}</span>
                  </div>
                  {r.response && (
                    <div style={{ marginTop: 6, fontSize: '0.92rem', color: 'var(--teal-700)' }}>
                      💬 You replied: {r.response}
                    </div>
                  )}
                </div>
                <button className="btn btn-ghost" style={{ minHeight: 44 }} onClick={() => speakRequest(r)}>🔊</button>
              </div>

              {respondTo === r.id ? (
                <div style={{ marginTop: 10 }}>
                  <textarea
                    className="input" rows={2} autoFocus
                    placeholder="Write a short reply for the patient…"
                    value={responseText} onChange={(e) => setResponseText(e.target.value)}
                    style={{ width: '100%', marginBottom: 8 }}
                  />
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <button className="btn btn-primary" disabled={busy || !responseText.trim()} onClick={() => respond(r, 'acknowledged', responseText)}>📤 Send reply</button>
                    <button className="btn btn-ghost" onClick={() => { setRespondTo(null); setResponseText(''); }}>Cancel</button>
                  </div>
                </div>
              ) : (
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 10 }}>
                  <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy} onClick={() => { setRespondTo(r.id); setResponseText(''); }}>💬 Respond</button>
                  {r.status === 'pending' && (
                    <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy} onClick={() => respond(r, 'acknowledged')}>👁 Acknowledge</button>
                  )}
                  {/* Contextual action — only when this caregiver holds the permission */}
                  {TYPE_ACTIONS.filter((a) => a.type === r.type && (!a.permission || patient?.permissions?.[a.permission])).map((a) => (
                    <Link className="btn btn-primary" style={{ minHeight: 44 }} key={a.label} to={a.to(r.patientUid)}>{a.label}</Link>
                  ))}
                  <button className="btn btn-primary" style={{ minHeight: 44 }} disabled={busy} onClick={() => respond(r, 'completed')}>✅ Mark completed</button>
                </div>
              )}
              {r.type === 'book_appointment' && patient && !patient.permissions?.book_appointments && (
                <div className="notice" style={{ marginTop: 8, fontSize: '0.9rem' }}>
                  🔒 You cannot book for {patient.patientName} — they have not granted booking permission.
                </div>
              )}
            </div>
          );
        })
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
                    My {RELATIONSHIP_LABELS[p.relationship] || 'relative'} ·{' '}
                    {perms.length === 0
                      ? 'no permissions granted yet — the patient has not chosen what you can do'
                      : `${perms.length} permission${perms.length === 1 ? '' : 's'}`}
                  </div>
                </div>
              </div>
              {perms.length > 0 && (
                <p style={{ color: 'var(--muted)', fontSize: '0.88rem', margin: '0 0 0.6rem' }}>
                  {perms.map((k) => k.replace(/_/g, ' ')).join(' · ')}
                </p>
              )}
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                {p.permissions?.view_appointments && <Link className="btn btn-secondary" style={{ minHeight: 44 }} to={`/family/appointments?patient=${p.patientUid}`}>📅 Appointments</Link>}
                {p.permissions?.view_queue && <Link className="btn btn-secondary" style={{ minHeight: 44 }} to={`/family/appointments?patient=${p.patientUid}&tab=queue`}>🔢 Queue</Link>}
              </div>
            </div>
          );
        })}
      </div>

      <h2 style={{ fontSize: '1.2rem' }}>Quick actions</h2>
      <div className="grid grid-4">
        <Link className="shortcut" to="/family/patients"><span className="sc-icon">👴</span>Patients</Link>
        <Link className="shortcut" to="/family/appointments"><span className="sc-icon">📅</span>Appointments</Link>
        <Link className="shortcut" to="/family/notifications"><span className="sc-icon">🔔</span>Notifications{unread > 0 ? ` (${unread})` : ''}</Link>
        <Link className="shortcut" to="/family/permissions"><span className="sc-icon">🔐</span>Permissions</Link>
      </div>

      <DemoBanner>
        CareLingo Family Bridge — you only see what each patient has explicitly allowed you to.
      </DemoBanner>
    </div>
  );
}
