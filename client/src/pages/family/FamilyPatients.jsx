import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import { getLinkedPatients, redeemInvitation } from '../../services/familyBridgeClient';

const RELATIONSHIPS = [
  ['son', 'Son'], ['daughter', 'Daughter'], ['husband', 'Husband'], ['wife', 'Wife'],
  ['grandson', 'Grandson'], ['granddaughter', 'Granddaughter'], ['brother', 'Brother'],
  ['sister', 'Sister'], ['relative', 'Relative'], ['trusted_caregiver', 'Trusted caregiver'], ['other', 'Other'],
];

export default function FamilyPatients() {
  const { user } = useAuth();
  const [patients, setPatients] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [relationship, setRelationship] = useState('');
  const [linkMsg, setLinkMsg] = useState(null); // {ok, text}

  const load = async () => {
    try {
      const data = await getLinkedPatients();
      setPatients(data.patients || []);
    } catch (e) { setError(e.message); }
    setLoading(false);
  };
  useEffect(() => { load(); }, []);

  const submitCode = async (e) => {
    e.preventDefault();
    setError('');
    setLinkMsg(null);
    if (!code.trim() || !relationship) {
      setLinkMsg({ ok: false, text: 'Enter the invitation code and choose your relationship.' });
      return;
    }
    try {
      const res = await redeemInvitation(code.trim().toUpperCase(), relationship);
      setLinkMsg({ ok: true, text: 'Request sent! The patient must approve it in their CareLingo app before you can see anything.' });
      setCode('');
      setRelationship('');
      load();
    } catch (err) {
      const messages = {
        invitation_not_found: 'That code was not found. Check it with your family member.',
        invitation_expired: 'That code has expired (codes last 15 minutes). Ask for a new one.',
        invitation_already_used: 'That code was already used. Ask for a new one.',
        link_already_exists: 'You are already linked to this patient.',
        cannot_link_self: 'You cannot link to your own account.',
        invalid_relationship: 'Please choose your relationship.',
      };
      setLinkMsg({ ok: false, text: messages[err.code] || err.message });
    }
  };

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>👴</span><h1>My Patients</h1></div>

      {error && (
        <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>
      )}

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <h3>🔗 Link a patient</h3>
        <p style={{ color: 'var(--muted)', fontSize: '0.95rem' }}>
          Ask your family member to open <strong>Family Bridge</strong> in their CareLingo app and
          show you their invitation code. Enter it here.
        </p>
        <form onSubmit={submitCode}>
          <div className="field">
            <label htmlFor="code">Invitation code</label>
            <input
              id="code" className="input" placeholder="e.g. 7KD2M9XQ" maxLength={12}
              value={code} onChange={(e) => setCode(e.target.value.toUpperCase())}
              style={{ letterSpacing: '0.2em', fontWeight: 700, textTransform: 'uppercase' }}
            />
          </div>
          <div className="field">
            <label htmlFor="rel">You are their…</label>
            <select id="rel" className="select" value={relationship} onChange={(e) => setRelationship(e.target.value)}>
              <option value="">— Choose relationship —</option>
              {RELATIONSHIPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <button className="btn btn-primary" type="submit">🔗 Send link request</button>
          {linkMsg && (
            <div className="notice" style={{
              marginTop: 10,
              borderColor: linkMsg.ok ? '#bbf7d0' : '#fecaca',
              background: linkMsg.ok ? '#f0fdf4' : '#fef2f2',
              color: linkMsg.ok ? '#166534' : '#b91c1c',
            }}>
              {linkMsg.ok ? '✅ ' : '⚠️ '}{linkMsg.text}
            </div>
          )}
        </form>
      </div>

      <h2 style={{ fontSize: '1.2rem' }}>Connected patients</h2>
      {loading && <div className="card empty-state">⏳ Loading…</div>}
      {!loading && patients.length === 0 && (
        <div className="card empty-state"><div className="big">👴</div><p>No patients connected yet.</p></div>
      )}
      {patients.map((p) => {
        const perms = Object.keys(p.permissions || {}).filter((k) => p.permissions[k]);
        return (
          <div className="card" style={{ marginBottom: '0.9rem' }} key={p.linkId}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.8rem' }}>
                <div className="person-avatar">{(p.patientName || '?').charAt(0).toUpperCase()}</div>
                <div>
                  <div style={{ fontWeight: 700 }}>{p.patientName || 'Patient'}</div>
                  <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>
                    {RELATIONSHIPS.find(([v]) => v === p.relationship)?.[1] || p.relationship}
                  </div>
                </div>
              </div>
              <span className="badge badge-ok">Connected</span>
            </div>
            <p style={{ color: 'var(--muted)', fontSize: '0.9rem', marginTop: 8 }}>
              Granted access: {perms.length ? perms.map((k) => k.replace(/_/g, ' ')).join(', ') : 'nothing yet — the patient has not granted any permissions'}
            </p>
          </div>
        );
      })}

      <DemoBanner>
        Access always requires the patient's approval. You see only the permissions they grant.
      </DemoBanner>
    </div>
  );
}
