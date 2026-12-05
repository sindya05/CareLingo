import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import {
  getLiveRequests, acceptLiveRequest, getLiveMessages, sendLiveMessage,
  updateLiveRequestStatus, getCallbackRequests, updateCallbackRequest,
  setStaffAvailability, getMyAvailability, markLiveMessagesRead,
} from '../../services/clinicAssistanceClient';

const CATEGORIES = [
  ['appointment_booking', '📅 Appointment booking'],
  ['reschedule_cancel', '🔄 Reschedule / cancel'],
  ['queue_assistance', '🔢 Queue assistance'],
  ['clinic_info', 'ℹ️ Clinic information'],
  ['hospital_navigation', '🧭 Hospital navigation'],
  ['registration_help', '👤 Registration help'],
  ['card_assistance', '🎫 Appointment card help'],
  ['general_enquiry', '💬 General enquiry'],
  ['other', '❓ Other'],
];

const STATUS_LABELS = {
  pending: 'Pending', acknowledged: 'Acknowledged', in_progress: 'In progress',
  waiting_for_patient: 'Waiting for patient', resolved: 'Resolved', cancelled: 'Cancelled',
};

const CALLBACK_STATUSES = ['pending', 'accepted', 'scheduled', 'completed', 'unable_to_reach', 'cancelled'];
const AVAILABILITY = ['available', 'busy', 'away', 'offline'];

function timeAgo(ts) {
  if (!ts?.seconds) return '';
  const s = Math.floor(Date.now() / 1000 - ts.seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return new Date(ts.toDate()).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export default function AdminHumanAssistance() {
  const { user } = useAuth();
  const [requests, setRequests] = useState([]);
  const [callbacks, setCallbacks] = useState([]);
  const [availability, setAvailability] = useState('offline');
  const [openReqId, setOpenReqId] = useState(null);
  const [thread, setThread] = useState(null);
  const [reply, setReply] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const threadRef = useRef(null);
  const acceptedRef = useRef({});

  // Live: staff-assistance requests (staff role via backend)
  useEffect(() => {
    let unsub = null;
    const setup = async () => {
      const { collection, query, where, onSnapshot } = await import('firebase/firestore');
      const { db, firebaseReady } = await import('../../firebase/config');
      if (!firebaseReady) return;
      const q1 = query(collection(db, 'clinicAssistanceRequests'));
      unsub = onSnapshot(q1, (s) => {
        const rows = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
        setRequests(rows);
      }, (e) => setError(e.message));
    };
    setup();
    return () => { if (unsub) unsub(); };
  }, []);

  // Live: thread messages for the open conversation
  useEffect(() => {
    if (!openReqId) return;
    let u1 = null, u2 = null;
    (async () => {
      const { collection, doc, onSnapshot } = await import('firebase/firestore');
      const { db } = await import('../../firebase/config');
      u1 = onSnapshot(collection(db, 'clinicAssistanceRequests', openReqId, 'messages'), (s) => {
        const rows = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        rows.sort((a, b) => (a.createdAt?.seconds || 0) - (b.createdAt?.seconds || 0));
        setThread({ id: openReqId, messages: rows });
        markLiveMessagesRead(openReqId).catch(() => {});
      }, (e) => setError(e.message));
      u2 = onSnapshot(doc(db, 'clinicAssistanceRequests', openReqId), (d) => {
        if (d.exists()) setThread((t) => ({ ...(t || { id: openReqId, messages: [] }), id: openReqId, status: d.data().status, ...d.data() }));
      }, () => {});
    })();
    return () => { if (u1) u1(); if (u2) u2(); };
  }, [openReqId]);

  useEffect(() => {
    if (threadRef.current) threadRef.current.scrollTop = threadRef.current.scrollHeight;
  }, [thread]);

  // Load callbacks + my availability
  const loadStaffData = async () => {
    try {
      const cb = await getCallbackRequests('staff');
      setCallbacks(cb.requests || []);
      const av = await getMyAvailability();
      if (av?.status) setAvailability(av.status);
    } catch (e) { setError(e.message); }
  };
  useEffect(() => { loadStaffData(); }, []);

  const accept = async (r) => {
    setError('');
    try {
      await acceptLiveRequest(r.id, user?.name);
      acceptedRef.current[r.id] = true;
      setOpenReqId(r.id);
    } catch (e) {
      // Concurrency: another staff member accepted first
      setError(e.code === 'already_assigned' ? 'Another staff member already accepted this request.' : e.message);
    }
  };

  const setReplyStatus = async (status) => {
    setError('');
    try {
      await updateLiveRequestStatus(openReqId, status, 'staff');
    } catch (e) { setError(e.message); }
  };

  const sendReply = async () => {
    if (!reply.trim() || sending) return;
    setSending(true);
    setError('');
    try {
      await sendLiveMessage(openReqId, reply, null, 'en');
      setReply('');
    } catch (e) { setError(e.message); }
    setSending(false);
  };

  const setCallbackStatus = async (cb, status) => {
    setError('');
    try { await updateCallbackRequest(cb.id, status); await loadStaffData(); } catch (e) { setError(e.message); }
  };

  const changeAvailability = async (status) => {
    setError('');
    try { await setStaffAvailability(status); setAvailability(status); } catch (e) { setError(e.message); }
  };

  const filtered = requests.filter((r) =>
    (statusFilter === 'all' || r.status === statusFilter) &&
    (categoryFilter === 'all' || r.category === categoryFilter));

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const activeCount = requests.filter((r) => ['acknowledged', 'in_progress', 'waiting_for_patient'].includes(r.status)).length;
  const resolvedCount = requests.filter((r) => ['resolved', 'cancelled'].includes(r.status)).length;
  const cbPending = callbacks.filter((c) => c.status === 'pending' || c.status === 'accepted' || c.status === 'scheduled').length;

  return (
    <div className="page" style={{ maxWidth: 760 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🙋</span><h1>Human Assistance</h1></div>

      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c', marginBottom: 10 }}>⚠️ {error}</div>}

      {/* Staff availability */}
      <div className="card" style={{ marginBottom: '1rem' }}>
        <h3>🟢 My availability</h3>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {AVAILABILITY.map((s) => (
            <button key={s} className={`btn ${availability === s ? 'btn-primary' : 'btn-secondary'}`} style={{ minHeight: 44 }} onClick={() => changeAvailability(s)}>
              {s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
        <p style={{ color: 'var(--muted)', fontSize: '0.85rem', marginTop: 8 }}>
          Patients see “Staff available” only when at least one staff member is set to Available.
        </p>
      </div>

      {/* Summary */}
      <div className="grid grid-4" style={{ marginBottom: '1rem' }}>
        <div className="card" style={{ textAlign: 'center' }}><div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{pendingCount}</div>New</div>
        <div className="card" style={{ textAlign: 'center' }}><div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{activeCount}</div>Active</div>
        <div className="card" style={{ textAlign: 'center' }}><div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{cbPending}</div>Callbacks</div>
        <div className="card" style={{ textAlign: 'center' }}><div style={{ fontSize: '1.6rem', fontWeight: 700 }}>{resolvedCount}</div>Resolved</div>
      </div>

      {/* Callback requests */}
      <h2 style={{ fontSize: '1.2rem' }}>📲 Callback requests</h2>
      {callbacks.length === 0 && <div className="card empty-state">No callback requests.</div>}
      {callbacks.map((c) => (
        <div className="card" style={{ marginBottom: '0.8rem' }} key={c.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <strong>📞 {c.phone}</strong> · {c.patientName || 'Patient'}
              <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>{c.reason || 'No reason given'}{c.preferredTime ? ` · prefers ${c.preferredTime}` : ''}</div>
              <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>{timeAgo(c.createdAt)}</div>
            </div>
            <span className="badge">{c.status}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            <a className="btn btn-primary" style={{ minHeight: 44, textDecoration: 'none' }} href={`tel:${c.phone}`}>📞 Call patient</a>
            {CALLBACK_STATUSES.filter((st) => st !== c.status).map((st) => (
              <button key={st} className="btn btn-secondary" style={{ minHeight: 44 }} onClick={() => setCallbackStatus(c, st)}>
                {st.replace(/_/g, ' ')}
              </button>
            ))}
          </div>
        </div>
      ))}

      {/* Assistance requests */}
      <h2 style={{ fontSize: '1.2rem' }}>💬 Assistance requests</h2>
      <div style={{ display: 'flex', gap: 8, marginBottom: 10, flexWrap: 'wrap' }}>
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} style={{ maxWidth: 200 }}>
          <option value="all">All statuses</option>
          {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} style={{ maxWidth: 220 }}>
          <option value="all">All categories</option>
          {CATEGORIES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}
        </select>
      </div>

      {filtered.length === 0 && <div className="card empty-state">No requests match the filters.</div>}
      {filtered.map((r) => (
        <div className="card" style={{ marginBottom: '0.9rem', borderColor: r.status === 'pending' ? '#60a5fa' : undefined }} key={r.id}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap' }}>
            <div>
              <strong>👴 {r.patientName || 'Patient'}</strong>
              <div>{CATEGORIES.find(([c]) => c === r.category)?.[1] || r.category}</div>
              {r.initialMessage && <div style={{ color: 'var(--muted)', fontStyle: 'italic' }}>“{r.initialMessage}”</div>}
              <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>
                {timeAgo(r.createdAt)}{r.assignedStaffName ? ` · assigned to ${r.assignedStaffName}` : ' · unassigned'}{r.patientLanguage && r.patientLanguage !== 'en' ? ` · patient language: ${r.patientLanguage}` : ''}
              </div>
            </div>
            <span className="badge">{STATUS_LABELS[r.status] || r.status}</span>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
            {r.status === 'pending' && !r.assignedStaffUid && (
              <button className="btn btn-primary" style={{ minHeight: 44 }} onClick={() => accept(r)}>✅ Accept request</button>
            )}
            <button className="btn btn-secondary" style={{ minHeight: 44 }} onClick={() => setOpenReqId(openReqId === r.id ? null : r.id)}>
              {openReqId === r.id ? '🔼 Close conversation' : '💬 Open conversation'}
            </button>
            {r.assignedStaffUid === user?.uid && ['acknowledged', 'in_progress', 'waiting_for_patient'].includes(r.status) && (
              <>
                <button className="btn btn-secondary" style={{ minHeight: 44 }} onClick={() => setReplyStatus('waiting_for_patient')}>⏳ Waiting for patient</button>
                <button className="btn btn-primary" style={{ minHeight: 44 }} onClick={() => setReplyStatus('resolved')}>✅ Mark resolved</button>
              </>
            )}
          </div>

          {openReqId === r.id && (
            <div style={{ marginTop: 10 }}>
              <div ref={threadRef} style={{ maxHeight: 260, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 10, padding: 8, background: '#f8fafc' }}>
                {thread?.id === r.id && thread.messages
                  ? thread.messages.map((m) => (
                    <div key={m.id} style={{ textAlign: m.senderRole === 'staff' ? 'right' : 'left', marginBottom: 8 }}>
                      <div style={{ fontSize: '0.78rem', color: 'var(--muted)' }}>{m.senderName || m.senderRole} · {timeAgo(m.createdAt)}</div>
                      <div style={{ display: 'inline-block', padding: '0.4rem 0.7rem', borderRadius: 10, background: m.senderRole === 'staff' ? '#0d9488' : '#fff', color: m.senderRole === 'staff' ? '#fff' : '#1f2937', border: m.senderRole === 'staff' ? 'none' : '1px solid var(--line)' }}>
                        {m.translation?.text || m.text}
                      </div>
                      {m.senderRole !== 'staff' && m.translation && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Original: {m.text}</div>
                      )}
                      {m.senderRole === 'staff' && m.translation && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>Original: {m.text}</div>
                      )}
                    </div>
                  ))
                  : <p style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>Loading messages…</p>}
              </div>
              {r.assignedStaffUid === user?.uid && !['resolved', 'cancelled'].includes(r.status) && (
                <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'flex-end' }}>
                  <textarea className="input" rows={2} style={{ flex: 1 }} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to the patient…" />
                  <button className="btn btn-primary" style={{ minHeight: 48 }} disabled={sending || !reply.trim()} onClick={sendReply}>📤 Send</button>
                </div>
              )}
              {r.assignedStaffUid && r.assignedStaffUid !== user?.uid && (
                <div className="notice" style={{ marginTop: 8, fontSize: '0.9rem' }}>
                  This request is assigned to {r.assignedStaffName}.
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
