import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import { doc, onSnapshot, collection, query, where } from 'firebase/firestore';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';
import {
  createFamilyInvitation,
  updateFamilyLinkStatus,
  updateFamilyPermissions,
  createAssistanceRequest,
  setAssistanceRequestStatus,
  getFamilyLinksForPatient,
  listAssistanceRequests,
} from '../../services/familyBridgeClient';

const PERMISSION_LABELS = {
  view_appointments: 'See my upcoming appointments',
  view_appointment_history: 'See my appointment history',
  book_appointments: 'Book appointments for me',
  reschedule_appointments: 'Reschedule appointments for me',
  cancel_appointments: 'Cancel appointments for me',
  view_queue: 'See my queue number',
  view_scanned_appointments: 'See my scanned appointment cards',
  manage_reminders: 'Set appointment reminders for me',
  receive_reminders: 'Receive appointment reminders',
  receive_queue_updates: 'Receive queue alerts',
  receive_assistance_requests: 'Receive my requests for help',
};

const RELATIONSHIP_LABELS = {
  son: 'son', daughter: 'daughter', husband: 'husband', wife: 'wife',
  grandson: 'grandson', granddaughter: 'granddaughter', brother: 'brother',
  sister: 'sister', relative: 'relative', trusted_caregiver: 'trusted caregiver', other: 'carer',
};

const ASSISTANCE_TYPES = [
  ['book_appointment', '📅 Help me book an appointment'],
  ['understand_card', '📄 Help me understand my card'],
  ['manage_visit', '🏥 Help me manage my visit'],
  ['transportation', '🚗 Help with transportation'],
  ['contact_me', '📞 Please contact me'],
  ['other', '❓ Other assistance'],
];

const STATUS_LABELS = {
  pending: 'Waiting for reply',
  acknowledged: 'Acknowledged',
  in_progress: 'In progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

function timeAgo(ts) {
  if (!ts?.seconds) return '';
  const s = Math.floor(Date.now() / 1000 - ts.seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function FamilyBridgePage() {
  const { user } = useAuth();
  const { language } = useApp();
  const tts = useCareLingoTts({ language: language || 'en' });
  const [links, setLinks] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [invitation, setInvitation] = useState(null);
  const [showPermissions, setShowPermissions] = useState(null);
  const [permissionDraft, setPermissionDraft] = useState({});
  const [assistanceType, setAssistanceType] = useState(null);
  const [assistanceMsg, setAssistanceMsg] = useState('');
  const [sentNote, setSentNote] = useState(null); // {ok, text}
  const [busy, setBusy] = useState(false);
  const [revokeTarget, setRevokeTarget] = useState(null); // link awaiting revoke confirmation

  // Realtime links (fallback to one-shot fetch when Firebase is off)
  useEffect(() => {
    if (!firebaseReady || !user?.uid) {
      getFamilyLinksForPatient().then((d) => { setLinks(d.links || []); setLoading(false); })
        .catch((e) => { setError(e.message); setLoading(false); });
      return;
    }
    const q = query(collection(db, 'familyLinks'), where('patientUid', '==', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      setLinks(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
      setLoading(false);
    }, (e) => { setError(e.message); setLoading(false); });
    return unsub;
  }, [user?.uid]);

  // Realtime assistance requests
  useEffect(() => {
    if (!firebaseReady || !user?.uid) {
      listAssistanceRequests('patient').then((d) => setRequests(d.requests || []))
        .catch(() => setRequests([]));
      return;
    }
    const q = query(collection(db, 'assistanceRequests'), where('patientUid', '==', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setRequests(rows);
    }, () => {});
    return unsub;
  }, [user?.uid]);

  const active = links.filter((l) => l.status === 'active');
  const pending = links.filter((l) => l.status === 'pending');

  const generateInvitation = async () => {
    setError('');
    try {
      const res = await createFamilyInvitation();
      setInvitation(res);
    } catch (e) { setError(e.message); }
  };

  const setStatus = async (linkId, status) => {
    setBusy(true);
    try {
      await updateFamilyLinkStatus(linkId, status);
      if (status === 'revoked') setRevokeTarget(null);
      await getFamilyLinksForPatient().catch(() => {});
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const savePermissions = async (linkId) => {
    setBusy(true);
    try {
      await updateFamilyPermissions(linkId, permissionDraft);
      setShowPermissions(null);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const sendAssistance = async () => {
    setBusy(true);
    setError('');
    try {
      await createAssistanceRequest({ type: assistanceType, message: assistanceMsg });
      setSentNote({ ok: true, text: 'Request sent — your family will be notified straight away.' });
      setAssistanceType(null);
      setAssistanceMsg('');
    } catch (e) {
      if (e.code === 'no_eligible_recipient') {
        setSentNote({
          ok: false,
          text: 'No family member can receive this request yet. Open “Choose what they can do” for a family member and tick “Receive my requests for help”, then send it again.',
        });
      } else {
        setError(e.message);
      }
    }
    setBusy(false);
    setTimeout(() => setSentNote(null), 8000);
  };

  const speakReply = (r) => {
    const label = ASSISTANCE_TYPES.find(([t]) => t === r.type)?.[1] || r.type;
    const status = STATUS_LABELS[r.status] || r.status;
    const text = r.response
      ? `Your family replied about "${label}": ${r.response}. Status: ${status}.`
      : `Your request "${label}" is ${status}. No reply yet.`;
    tts.stop();
    tts.speak(text);
  };

  return (
    <div className="page" style={{ maxWidth: 680 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>👨‍👩‍👧</span><h1>Family Bridge</h1></div>
      {user?.name && <p style={{ color: 'var(--muted)', marginTop: -8 }}>Let your family help you, {user.name}. 👋</p>}

      {error && (
        <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>
      )}

      {/* Step 1: generate invitation */}
      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <h3>➕ Add a family member</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>
          Tap the button, then read the code to your family member. They enter it in their
          Family Portal to send you a request.
        </p>
        {!invitation ? (
          <button className="btn btn-primary" onClick={generateInvitation}>🔢 Show my invitation code</button>
        ) : (
          <div style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '2.2rem', fontWeight: 800, letterSpacing: '0.25em', color: 'var(--teal-700)', margin: '0.6rem 0' }}>
              {invitation.code}
            </div>
            <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
              This code works once and expires in 15 minutes.
            </p>
            <button className="btn btn-ghost" onClick={() => setInvitation(null)}>Close</button>
          </div>
        )}
      </div>

      {/* Step 2: pending requests */}
      {pending.length > 0 && (
        <div className="card" style={{ marginBottom: '1.2rem', borderColor: '#fbbf24', background: '#fffbeb' }}>
          <h3>⏳ Waiting for your approval</h3>
          {pending.map((link) => (
            <div key={link.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.6rem', padding: '0.5rem 0', flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600 }}>
                {link.caregiverName || 'Someone'} wants to be your {RELATIONSHIP_LABELS[link.relationship] || 'carer'}
              </span>
              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button className="btn btn-primary" disabled={busy} style={{ minHeight: 44 }} onClick={() => setStatus(link.id, 'active')}>✅ Allow</button>
                <button className="btn btn-danger" disabled={busy} style={{ minHeight: 44 }} onClick={() => setStatus(link.id, 'rejected')}>✖ No</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Connected family */}
      <h2 style={{ fontSize: '1.2rem' }}>My family members</h2>
      {loading && <div className="card empty-state">⏳ Loading…</div>}
      {!loading && active.length === 0 && (
        <div className="card empty-state">
          <div className="big">👨‍👩‍👧</div>
          <p>No family members connected yet.<br />Use your invitation code above to add one.</p>
        </div>
      )}
      {active.map((link) => {
        const perms = Object.keys(PERMISSION_LABELS).filter((p) => link.permissions?.[p]);
        const canReceive = !!link.permissions?.receive_assistance_requests;
        return (
          <div className="card" style={{ marginBottom: '0.9rem' }} key={link.id}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                <div className="person-avatar">{(link.caregiverName || '?').charAt(0).toUpperCase()}</div>
                <div>
                  <div style={{ fontWeight: 700 }}>{link.caregiverName || 'Family member'}</div>
                  <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
                    My {RELATIONSHIP_LABELS[link.relationship] || 'carer'} · can: {perms.length ? perms.map((p) => PERMISSION_LABELS[p].toLowerCase()).join(', ') : 'nothing yet'}
                  </div>
                </div>
              </div>
              <span className="badge badge-ok">Connected</span>
            </div>
            {!canReceive && (
              <div className="notice" style={{ marginTop: 8, fontSize: '0.9rem' }}>
                💡 They cannot receive your help requests yet — tick “Receive my requests for help” below.
              </div>
            )}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 10 }}>
              <button
                className="btn btn-secondary"
                style={{ minHeight: 44 }}
                onClick={() => { setShowPermissions(showPermissions === link.id ? null : link.id); setPermissionDraft({ ...(link.permissions || {}) }); }}
              >
                ⚙️ Choose what they can do
              </button>
              <button className="btn btn-danger" style={{ minHeight: 44 }} disabled={busy} onClick={() => setRevokeTarget(link)}>🚫 Remove</button>
            </div>
            {showPermissions === link.id && (
              <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 12 }}>
                {Object.entries(PERMISSION_LABELS).map(([key, label]) => (
                  <label key={key} style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', padding: '0.35rem 0', fontSize: '1rem' }}>
                    <input
                      type="checkbox"
                      checked={permissionDraft[key] === true}
                      onChange={(e) => setPermissionDraft({ ...permissionDraft, [key]: e.target.checked })}
                      style={{ width: 20, height: 20 }}
                    />
                    {label}
                  </label>
                ))}
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: 10 }}>
                  <button className="btn btn-primary" disabled={busy} onClick={() => savePermissions(link.id)}>💾 Save</button>
                  <button className="btn btn-ghost" onClick={() => setShowPermissions(null)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        );
      })}

      {/* Request assistance */}
      <div className="card" style={{ marginTop: '1.4rem' }}>
        <h3>🙋 Ask my family for help</h3>
        {active.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>Connect a family member first, then you can ask them for help here.</p>
        ) : (
          <>
            <div className="grid grid-2">
              {ASSISTANCE_TYPES.map(([type, label]) => (
                <button
                  key={type}
                  className={`lang-card ${assistanceType === type ? 'selected' : ''}`}
                  style={{ fontSize: '1rem', padding: '0.9rem' }}
                  onClick={() => setAssistanceType(type)}
                >
                  {label}
                </button>
              ))}
            </div>
            {assistanceType && (
              <div style={{ marginTop: 10 }}>
                <textarea
                  className="input"
                  placeholder="Add a message (optional)…"
                  rows={2}
                  value={assistanceMsg}
                  onChange={(e) => setAssistanceMsg(e.target.value)}
                  style={{ marginBottom: 8, width: '100%' }}
                />
                <button className="btn btn-primary" disabled={busy} onClick={sendAssistance}>📤 Send request</button>
              </div>
            )}
            {sentNote && (
              <div className="notice" style={{
                marginTop: 10,
                borderColor: sentNote.ok ? '#bbf7d0' : '#fde68a',
                background: sentNote.ok ? '#f0fdf4' : '#fffbeb',
                color: sentNote.ok ? '#166534' : '#92400e',
              }}>
                {sentNote.ok ? '✅ ' : '💡 '}{sentNote.text}
              </div>
            )}
          </>
        )}
      </div>

      {/* My assistance requests — live status + caregiver replies */}
      {requests.length > 0 && (
        <div className="card" style={{ marginTop: '1.2rem' }}>
          <h3>📋 My help requests</h3>
          {requests.map((r) => {
            const undeliverable = Array.isArray(r.recipients) && r.recipients.length === 0
              && ['pending', 'acknowledged', 'in_progress'].includes(r.status);
            return (
              <div key={r.id} style={{ padding: '0.6rem 0', borderBottom: '1px solid var(--line)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span>
                    {ASSISTANCE_TYPES.find(([t]) => t === r.type)?.[1] || r.type}
                    {r.message ? ` — “${r.message}”` : ''}
                  </span>
                  <span className={`badge ${r.status === 'completed' ? 'badge-ok' : ''}`}>{STATUS_LABELS[r.status] || r.status}</span>
                </div>
                {undeliverable && (
                  <div className="notice" style={{ marginTop: 6, borderColor: '#fde68a', background: '#fffbeb', color: '#92400e', fontSize: '0.9rem' }}>
                    ⚠️ This older request could not be delivered — no family member had “Receive my requests for help” at the time.
                  </div>
                )}
                {r.response && (
                  <div style={{ marginTop: 6, padding: '0.5rem 0.7rem', background: 'var(--bg, #f0f9ff)', borderRadius: 8, fontSize: '0.95rem' }}>
                    💬 <strong>Family reply:</strong> {r.response} <span style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>· {timeAgo(r.updatedAt)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                  {r.response && (
                    <button className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', minHeight: 40 }} onClick={() => speakReply(r)}>
                      🔊 Listen to reply
                    </button>
                  )}
                  {undeliverable && (
                    <button
                      className="btn btn-secondary" style={{ minHeight: 40 }}
                      disabled={busy}
                      onClick={async () => {
                        setBusy(true);
                        try {
                          await createAssistanceRequest({ type: r.type, message: r.message || '' });
                          await setAssistanceRequestStatus(r.id, 'cancelled', 'patient');
                          setSentNote({ ok: true, text: 'Request re-sent to your authorised family members.' });
                        } catch (e) {
                          setSentNote({ ok: false, text: e.code === 'no_eligible_recipient'
                            ? 'Still nobody can receive it — grant “Receive my requests for help” to a family member first.'
                            : e.message });
                        }
                        setBusy(false);
                        setTimeout(() => setSentNote(null), 8000);
                      }}
                    >
                      📤 Resend
                    </button>
                  )}
                  {(r.status === 'pending' || r.status === 'acknowledged' || r.status === 'in_progress') && (
                    <button className="btn btn-ghost" style={{ padding: '0.3rem 0.8rem', minHeight: 40 }} onClick={async () => { await setAssistanceRequestStatus(r.id, 'cancelled', 'patient'); }}>
                      Cancel request
                    </button>
                  )}
                  <span style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>{timeAgo(r.createdAt)}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Revoke confirmation */}
      {revokeTarget && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => !busy && setRevokeTarget(null)}>
          <div className="card" style={{ maxWidth: 440, width: '100%' }} onClick={(e) => e.stopPropagation()}>
            <h3>🚫 Remove {revokeTarget.caregiverName || 'this family member'}?</h3>
            <div className="notice" style={{ margin: '0.5rem 0 0.8rem', borderColor: '#fecaca', background: '#fef2f2' }}>
              They will immediately lose ALL access: they can no longer see your appointments,
              queue, scanned cards or receive your help requests. Their dashboard will clear
              automatically. Your appointments and history are not deleted.
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="btn btn-danger" disabled={busy} onClick={() => setStatus(revokeTarget.id, 'revoked')}>Yes, remove access</button>
              <button className="btn btn-ghost" onClick={() => setRevokeTarget(null)} disabled={busy}>Keep access</button>
            </div>
          </div>
        </div>
      )}

      <DemoBanner>
        Family Bridge connects you to real family accounts with your permission.
        You choose exactly what each person can see and do.
      </DemoBanner>
    </div>
  );
}
