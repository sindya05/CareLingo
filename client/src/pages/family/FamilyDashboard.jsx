import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import AssistanceRequestConversation from '../../components/AssistanceRequestConversation';
import { db, firebaseReady } from '../../firebase/config';
import { collection, collectionGroup, query, where, onSnapshot } from 'firebase/firestore';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';
import { useApp } from '../../context/AppContext';
import {
  getLinkedPatients, respondToAssistanceRequest, setAssistanceRequestStatus,
  requestTemporaryPermission, migrateLegacyReply, bookViaRequest, checkAvailability,
} from '../../services/familyBridgeClient';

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
  const [openConversation, setOpenConversation] = useState(null); // request id with open thread
  const [permRequested, setPermRequested] = useState({}); // requestId → asked already
  const [tempGranted, setTempGranted] = useState({}); // requestId → temporary booking permission active
  const [bookingFor, setBookingFor] = useState(null); // requestId being booked inline
  const [notice2, setNotice2] = useState(null); // {ok, text} success notice

  // Track temporary permissions via the BACKEND (the caregiver's collectionGroup
  // listener is denied by Firestore rules; the backend reads with the Admin SDK).
  useEffect(() => {
    if (!firebaseReady || !user?.uid) return;
    let cancelled = false;
    const check = async () => {
      for (const r of requests) {
        if (['completed', 'cancelled'].includes(r.status)) continue;
        try {
          const { checkTempPermission } = await import('../../services/familyBridgeClient');
          const res = await checkTempPermission(r.id);
          if (!cancelled) setTempGranted((s) => ({ ...s, [r.id]: res.granted === true }));
        } catch { /* keep last state */ }
      }
    };
    check();
    const interval = setInterval(check, 15000); // grants appear within ~15s
    return () => { cancelled = true; clearInterval(interval); };
  }, [requests, user?.uid]);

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
      {notice2 && (
        <div className="notice" style={{ borderColor: notice2.ok ? '#bbf7d0' : '#fecaca', background: notice2.ok ? '#f0fdf4' : '#fef2f2', color: notice2.ok ? '#166534' : '#b91c1c' }}>
          {notice2.ok ? '✅ ' : '⚠️ '}{notice2.text}
        </div>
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

              {/* Contextual controls — ALWAYS visible regardless of conversation state */}
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 10 }}>
                <button
                  className="btn btn-secondary" style={{ minHeight: 44 }}
                  onClick={async () => {
                    if (openConversation !== r.id) { try { await migrateLegacyReply(r.id); } catch { /* ignore */ } }
                    setOpenConversation(openConversation === r.id ? null : r.id);
                  }}
                >
                  {openConversation === r.id ? '🔼 Close conversation' : '💬 Open conversation'}
                </button>
                {r.status === 'pending' && (
                  <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy} onClick={() => respond(r, 'acknowledged')}>👁 Acknowledge</button>
                )}
                {/* Booking — needs permanent or temporary permission */}
                {r.type === 'book_appointment' && (patient?.permissions?.book_appointments || tempGranted[r.id]) && (
                  <button className="btn btn-primary" style={{ minHeight: 44 }} onClick={() => { setBookingFor(bookingFor === r.id ? null : r.id); }}>
                    {bookingFor === r.id ? '✖ Cancel booking form' : '📅 Book appointment'}
                  </button>
                )}
                {r.type === 'book_appointment' && patient && !patient.permissions?.book_appointments && !tempGranted[r.id] && (
                  <button
                    className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy || permRequested[r.id]}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await requestTemporaryPermission(r.id, 'book_appointment');
                        setPermRequested((s) => ({ ...s, [r.id]: true }));
                      } catch (e) {
                        setError(e.code === 'request_already_pending' ? 'A permission request was already sent — waiting for the patient.' : e.message);
                      }
                      setBusy(false);
                    }}
                  >
                    {permRequested[r.id] ? '⏳ Permission requested — waiting for reply' : '🔑 Request booking permission'}
                  </button>
                )}
                <button className="btn btn-primary" style={{ minHeight: 44 }} disabled={busy} onClick={() => respond(r, 'completed')}>✅ Mark completed</button>
              </div>

              {/* Permission warning — visible in both states */}
              {r.type === 'book_appointment' && patient && !patient.permissions?.book_appointments && !tempGranted[r.id] && (
                <div className="notice" style={{ marginTop: 8, fontSize: '0.9rem' }}>
                  🔒 Booking needs {patient.patientName}'s permission. Use “🔑 Request booking permission”{openConversation === r.id ? ' below the conversation' : ' above'} — they will be asked to approve it.
                </div>
              )}

              {/* Conversation — collapsible; draft is preserved because the conversation
                  component stays mounted (hidden with CSS, not unmounted) */}
              <div style={{ marginTop: 10, display: openConversation === r.id ? 'block' : 'none', borderTop: openConversation === r.id ? '1px solid var(--line)' : 'none', paddingTop: openConversation === r.id ? 10 : 0 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                  <h4 style={{ margin: 0 }}>💬 Conversation with {r.patientName || patient?.patientName || 'the patient'}</h4>
                  <button className="btn btn-ghost" style={{ minHeight: 40 }} onClick={() => setOpenConversation(null)}>🔼 Close conversation</button>
                </div>
                <AssistanceRequestConversation requestId={r.id} />
              </div>

              {/* Inline booking form (when permission granted) */}
              {bookingFor === r.id && (
                <div style={{ marginTop: 10, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
                  <InlineBookingForm
                    requestId={r.id} patientName={r.patientName || patient?.patientName || 'the patient'}
                    onDone={async (msg) => { setBookingFor(null); setNotice2({ ok: true, text: msg }); await respond(r, 'completed'); }}
                    onCancel={() => setBookingFor(null)}
                  />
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
      <div className="grid grid-features">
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

/** Inline booking form inside an assistance request (temporary/permanent permission). */
function InlineBookingForm({ requestId, patientName, onDone, onCancel }) {
  const [date, setDate] = useState('');
  const [slots, setSlots] = useState(null);
  const [time, setTime] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const check = async () => {
    setErr('');
    setSlots(null);
    if (!date) { setErr('Choose a date first.'); return; }
    setBusy(true);
    try {
      const av = await checkAvailability(date);
      setSlots(av);
    } catch (e) { setErr(e.message); }
    setBusy(false);
  };

  const book = async () => {
    setBusy(true);
    setErr('');
    try {
      const res = await bookViaRequest(requestId, { date, time, patientName });
      onDone(`Booked for ${patientName}: ${res.appointment.doctorName || 'doctor'} on ${res.appointment.date} at ${res.appointment.time}. Ref: ${res.appointment.reference}. The patient has been notified.`);
    } catch (e) {
      const messages = { slot_taken: 'That slot was just taken — pick another.', permission_denied: 'Permission is missing or expired.', request_closed: 'This request is closed.', no_permission: 'Booking permission is missing or was revoked.' };
      setErr(messages[e.code] || e.message);
    }
    setBusy(false);
  };

  return (
    <div>
      <h4 style={{ margin: '0.2rem 0 0.5rem' }}>📅 Book appointment for {patientName}</h4>
      {err && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c', marginBottom: 8 }}>⚠️ {err}</div>}
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
        <div className="field" style={{ marginBottom: 0 }}>
          <label>Date</label>
          <input type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={date} onChange={(e) => { setDate(e.target.value); setSlots(null); }} />
        </div>
        <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy || !date} onClick={check}>🔍 Check free times</button>
      </div>
      {slots?.slotTimes && (
        <div className="field">
          <label>Free times on {date}</label>
          <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(90px,1fr))' }}>
            {slots.slotTimes.map((t) => (
              <button key={t} className={`lang-card ${time === t ? 'selected' : ''}`} style={{ padding: '0.7rem 0.3rem', fontSize: '1rem' }} onClick={() => setTime(t)}>{t}</button>
            ))}
          </div>
        </div>
      )}
      {slots?.reason === 'clinic_closed' && <div className="notice" style={{ marginTop: 8 }}>🏥 Clinic closed that day. Try another.</div>}
      {time && (
        <div>
          <div className="notice" style={{ margin: '0.5rem 0' }}>
            <strong>Review:</strong> {patientName} · {date} at {time} · CareLingo Demo Clinic (KL)
          </div>
          <button className="btn btn-primary" style={{ minHeight: 48 }} disabled={busy} onClick={book}>✅ Confirm booking</button>
          <button className="btn btn-ghost" style={{ minHeight: 48 }} onClick={onCancel} disabled={busy}>Cancel</button>
        </div>
      )}
    </div>
  );
}
