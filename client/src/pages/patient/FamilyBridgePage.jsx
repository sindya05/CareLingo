import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import {
  createFamilyInvitation,
  getFamilyLinksForPatient,
  updateFamilyLinkStatus,
  updateFamilyPermissions,
  createAssistanceRequest,
  listAssistanceRequests,
} from '../../services/familyBridgeClient';

const PERMISSION_LABELS = {
  view_appointments: 'See upcoming appointments',
  book_appointments: 'Book appointments for me',
  reschedule_appointments: 'Reschedule appointments for me',
  cancel_appointments: 'Cancel appointments for me',
  view_queue: 'See my queue number',
  view_scanned_appointments: 'See my scanned appointment cards',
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

const ASSISTANCE_STATUS_LABELS = {
  pending: 'Waiting for reply', in_progress: 'Being handled', done: 'Done', rejected: 'Declined',
};

export default function FamilyBridgePage() {
  const { user } = useAuth();
  const [links, setLinks] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [invitation, setInvitation] = useState(null);
  const [showPermissions, setShowPermissions] = useState(null);
  const [permissionDraft, setPermissionDraft] = useState({});
  const [assistanceType, setAssistanceType] = useState(null);
  const [assistanceMsg, setAssistanceMsg] = useState('');
  const [assistanceSent, setAssistanceSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const [linkData, reqData] = await Promise.all([
        getFamilyLinksForPatient(),
        listAssistanceRequests('patient').catch(() => ({ requests: [] })),
      ]);
      setLinks(linkData.links || []);
      setRequests(reqData.requests || []);
      setError('');
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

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
      await load();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const savePermissions = async (linkId) => {
    setBusy(true);
    try {
      await updateFamilyPermissions(linkId, permissionDraft);
      setShowPermissions(null);
      await load();
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const sendAssistance = async () => {
    setBusy(true);
    try {
      await createAssistanceRequest({ type: assistanceType, message: assistanceMsg });
      setAssistanceSent(true);
      setAssistanceType(null);
      setAssistanceMsg('');
      await load();
      setTimeout(() => setAssistanceSent(false), 4000);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };

  const pending = links.filter((l) => l.status === 'pending');
  const active = links.filter((l) => l.status === 'active');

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
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 10 }}>
              <button
                className="btn btn-secondary"
                style={{ minHeight: 44 }}
                onClick={() => { setShowPermissions(showPermissions === link.id ? null : link.id); setPermissionDraft({ ...(link.permissions || {}) }); }}
              >
                ⚙️ Choose what they can do
              </button>
              <button className="btn btn-danger" style={{ minHeight: 44 }} disabled={busy} onClick={() => setStatus(link.id, 'revoked')}>🚫 Remove</button>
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
                {assistanceSent && <span className="badge badge-ok" style={{ marginLeft: 10 }}>Sent ✓</span>}
              </div>
            )}
          </>
        )}
      </div>

      {/* My assistance requests */}
      {requests.length > 0 && (
        <div className="card" style={{ marginTop: '1.2rem' }}>
          <h3>📋 My help requests</h3>
          {requests.map((r) => (
            <div key={r.id} style={{ padding: '0.5rem 0', borderBottom: '1px solid var(--line)', display: 'flex', justifyContent: 'space-between', gap: '0.5rem', flexWrap: 'wrap' }}>
              <span>{ASSISTANCE_TYPES.find(([t]) => t === r.type)?.[1] || r.type}{r.message ? ` — “${r.message}”` : ''}</span>
              <span className="badge">{ASSISTANCE_STATUS_LABELS[r.status] || r.status}</span>
            </div>
          ))}
        </div>
      )}

      <DemoBanner>
        Family Bridge connects you to real family accounts with your permission.
        You choose exactly what each person can see and do.
      </DemoBanner>
    </div>
  );
}
