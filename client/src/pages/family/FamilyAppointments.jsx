import { useCallback, useEffect, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import { collection, query, where, onSnapshot } from 'firebase/firestore';
import {
  getLinkedPatients, getPatientAppointments, getPatientQueue,
  bookForPatient, reschedulePatientAppointment, cancelPatientAppointment,
  setAssistanceRequestStatus, checkAvailability,
} from '../../services/familyBridgeClient';

const ASSISTANCE_STATUS_LABELS = {
  pending: 'Waiting', acknowledged: 'Acknowledged', in_progress: 'In progress',
  completed: 'Completed', cancelled: 'Cancelled',
};

const PERMISSION_REQUIRED_TEXT = {
  view_appointments: 'See upcoming appointments',
  book_appointments: 'Book appointments',
  reschedule_appointments: 'Reschedule appointments',
  cancel_appointments: 'Cancel appointments',
  view_queue: 'See the queue number',
  view_scanned_appointments: 'See scanned appointment cards',
};

function friendlyDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function FamilyAppointments() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const [patients, setPatients] = useState([]);
  const [selected, setSelected] = useState(null);
  const [appts, setAppts] = useState(null);
  const [queue, setQueue] = useState(null);
  const [tab, setTab] = useState('appointments');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(null); // {ok, text}

  // Remote booking state
  const [bookDate, setBookDate] = useState('');
  const [bookTime, setBookTime] = useState('');
  const [bookDoctor, setBookDoctor] = useState('');
  const [slots, setSlots] = useState(null);
  const [doctors, setDoctors] = useState([]);
  const [busy, setBusy] = useState(false);

  // Per-appointment reschedule flow
  const [reschedAppt, setReschedAppt] = useState(null); // appointment being moved
  const [reschedDate, setReschedDate] = useState('');
  const [reschedSlots, setReschedSlots] = useState(null);
  const [reschedTime, setReschedTime] = useState('');
  const [reschedConfirm, setReschedConfirm] = useState(false);

  // Cancel confirmation
  const [cancelAppt, setCancelAppt] = useState(null);

  // Assistance requests — live
  const [requests, setRequests] = useState([]);

  useEffect(() => {
    (async () => {
      try {
        const data = await getLinkedPatients();
        const list = data.patients || [];
        setPatients(list);
        const urlPatient = params.get('patient');
        const initial = list.find((p) => p.patientUid === urlPatient) || list[0];
        if (initial) { setSelected(initial.patientUid); if (params.get('tab')) setTab(params.get('tab')); }
      } catch (e) { setError(e.message); }
      setLoading(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const loadPatientData = useCallback(async (patientUid, currentTab) => {
    setError('');
    try {
      const apptData = await getPatientAppointments(patientUid);
      setAppts({ upcoming: apptData.upcoming || [], past: apptData.past || [] });
      if (currentTab === 'queue') {
        const q = await getPatientQueue(patientUid);
        setQueue(q.queue || null);
      } else setQueue(null);
    } catch (e) {
      setError(e.message || 'Could not load patient data.');
      setAppts(null);
    }
  }, []);

  useEffect(() => {
    if (selected) loadPatientData(selected, tab);
  }, [selected, tab, loadPatientData]);

  const patient = patients.find((p) => p.patientUid === selected);
  const perms = patient?.permissions || {};
  const has = (p) => !!perms[p];
  const lockNote = (p) => `🔒 Requires the patient to grant you “${PERMISSION_REQUIRED_TEXT[p]}” permission in their Family Bridge page.`;

  const flash = (ok, text) => { setNotice({ ok, text }); setTimeout(() => setNotice(null), 8000); };

  // ---- Availability / booking ----
  const checkSlotsWith = async (dateStr, setter) => {
    setError(''); setSlots(null);
    if (!dateStr) { flash(false, 'Choose a date first.'); return; }
    setBusy(true);
    try {
      const data = await checkAvailability(dateStr);
      setter(data);
    } catch (e) { setError(e.message); }
    setBusy(false);
  };
  const checkSlots = () => checkSlotsWith(bookDate, (d) => { setSlots(d); if (d.doctors) setDoctors(d.doctors); });

  const doBook = async () => {
    setBusy(true);
    try {
      const res = await bookForPatient(selected, { date: bookDate, time: bookTime, doctorId: bookDoctor || null, patientName: patient?.patientName });
      flash(true, `✅ Booked for ${patient.patientName}: ${res.appointment.doctorName || 'doctor'} on ${friendlyDate(res.appointment.date)} at ${res.appointment.time}. Ref: ${res.appointment.reference} — the patient has been notified.`);
      setBookDate(''); setBookTime(''); setBookDoctor(''); setSlots(null);
      loadPatientData(selected, tab);
    } catch (e) {
      const messages = {
        slot_taken: 'That slot was just taken. Try another time.',
        past_date: 'That date is in the past.',
        duplicate_appointment: 'The patient already has an appointment at that exact date and time.',
        year_unclear: 'That year looked unclear — pick the full date.',
        no_active_link: 'Your link to this patient is no longer active.',
      };
      setError(messages[e.code] || e.message);
    }
    setBusy(false);
  };

  // ---- Reschedule (per-appointment flow) ----
  const openReschedule = (a) => {
    setReschedAppt(a);
    setReschedDate(''); setReschedSlots(null); setReschedTime(''); setReschedConfirm(false);
  };
  const checkReschedSlots = () => checkSlotsWith(reschedDate, setReschedSlots);
  const doReschedule = async () => {
    setBusy(true);
    try {
      const res = await reschedulePatientAppointment(selected, reschedAppt.id, { date: reschedDate, time: reschedTime });
      flash(true, `✅ Moved ${reschedAppt.reference} to ${friendlyDate(res.appointment.date)} at ${res.appointment.time}. The old slot is released and the patient has been notified.`);
      setReschedAppt(null);
      loadPatientData(selected, tab);
    } catch (e) {
      const messages = { slot_taken: 'That slot was just taken — pick another.', permission_denied: 'The patient has not granted you reschedule permission.' };
      setError(messages[e.code] || e.message);
    }
    setBusy(false);
  };

  const doCancel = async () => {
    setBusy(true);
    try {
      await cancelPatientAppointment(selected, cancelAppt.id);
      flash(true, `✅ Cancelled ${cancelAppt.reference} (${friendlyDate(cancelAppt.date)} ${cancelAppt.time}). The slot is released and the patient has been notified.`);
      setCancelAppt(null);
      loadPatientData(selected, tab);
    } catch (e) {
      const messages = { permission_denied: 'The patient has not granted you cancel permission.' };
      setError(messages[e.code] || e.message);
    }
    setBusy(false);
  };

  const setReqStatus = async (id, status, response) => {
    setBusy(true);
    try {
      await setAssistanceRequestStatus(id, status, 'caregiver', response);
    } catch (e) {
      const messages = { forbidden: 'You are not an authorised recipient of this request.' };
      setError(messages[e.code] || e.message);
    }
    setBusy(false);
  };

  if (loading) return <div className="page"><div className="card empty-state">⏳ Loading…</div></div>;

  if (patients.length === 0) {
    return (
      <div className="page" style={{ maxWidth: 640 }}>
        <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>Appointments</h1></div>
        <div className="card empty-state">
          <div className="big">🔗</div>
          <p>Link a patient first to help with their appointments.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="page" style={{ maxWidth: 780 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>Appointments & Queue</h1></div>

      {/* Patient switcher — always visible when multiple */}
      {patients.length > 1 ? (
        <div className="field" style={{ maxWidth: 340 }}>
          <label htmlFor="who">Helping</label>
          <select id="who" className="select" value={selected || ''} onChange={(e) => setSelected(e.target.value)}>
            {patients.map((p) => <option key={p.patientUid} value={p.patientUid}>{p.patientName || p.patientUid}</option>)}
          </select>
        </div>
      ) : patient && (
        <p style={{ color: 'var(--muted)' }}>Helping: <strong>{patient.patientName || 'Patient'}</strong></p>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', margin: '0.8rem 0', flexWrap: 'wrap' }}>
        <button className={`btn ${tab === 'appointments' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('appointments')}>📅 Appointments</button>
        <button
          className={`btn ${tab === 'queue' ? 'btn-primary' : 'btn-ghost'}`}
          onClick={() => has('view_queue') ? setTab('queue') : flash(false, lockNote('view_queue'))}
          title={has('view_queue') ? '' : 'Requires view_queue permission'}
        >🔢 Queue {has('view_queue') ? '' : '🔒'}</button>
        <button className={`btn ${tab === 'assistance' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('assistance')}>🙋 Help requests</button>
      </div>

      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && (
        <div className="notice" style={{
          borderColor: notice.ok ? '#bbf7d0' : '#fde68a',
          background: notice.ok ? '#f0fdf4' : '#fffbeb',
          color: notice.ok ? '#166534' : '#92400e',
        }}>{notice.text}</div>
      )}

      {tab === 'appointments' && (
        <>
          {!has('view_appointments') ? (
            <div className="card empty-state">
              <div className="big">🔒</div>
              <p>{patient?.patientName || 'The patient'} has not granted you permission to see their appointments.</p>
              <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>Ask them to open Family Bridge → “Choose what they can do” → tick “See my upcoming appointments”.</p>
            </div>
          ) : appts && (
            <>
              <h2 style={{ fontSize: '1.15rem' }}>Upcoming</h2>
              {appts.upcoming.length === 0 && <div className="card empty-state">No upcoming appointments.</div>}
              {appts.upcoming.map((a) => (
                <div className="card" style={{ marginBottom: '0.8rem' }} key={a.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                    <div>
                      <div style={{ fontWeight: 700 }}>👩‍⚕️ {a.doctorName || 'Doctor'} <span style={{ color: 'var(--muted)', fontWeight: 400 }}>({a.department || ''})</span></div>
                      <div>📅 {friendlyDate(a.date)} at {a.time}</div>
                      <div style={{ color: 'var(--muted)', fontSize: '0.9rem' }}>🔖 Ref: {a.reference}{a.bookingSource === 'family_bridge' ? ' · booked by you' : ''}</div>
                      {a.originalDate && (a.originalDate !== a.date || a.originalTime !== a.time) && (
                        <div style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>Originally {friendlyDate(a.originalDate)} {a.originalTime} · reschedule history preserved</div>
                      )}
                    </div>
                    <span className="badge badge-ok">Confirmed</span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: 10, flexWrap: 'wrap' }}>
                    <button
                      className={has('reschedule_appointments') ? 'btn btn-secondary' : 'btn btn-ghost'}
                      style={{ minHeight: 44 }}
                      disabled={busy}
                      onClick={() => has('reschedule_appointments') ? openReschedule(a) : flash(false, lockNote('reschedule_appointments'))}
                    >
                      🔄 Reschedule {has('reschedule_appointments') ? '' : '🔒'}
                    </button>
                    <button
                      className={has('cancel_appointments') ? 'btn btn-danger' : 'btn btn-ghost'}
                      style={{ minHeight: 44 }}
                      disabled={busy}
                      onClick={() => has('cancel_appointments') ? setCancelAppt(a) : flash(false, lockNote('cancel_appointments'))}
                    >
                      ✖ Cancel {has('cancel_appointments') ? '' : '🔒'}
                    </button>
                  </div>
                </div>
              ))}

              {appts.past.length > 0 && <h2 style={{ fontSize: '1.15rem' }}>Past / other</h2>}
              {appts.past.slice(0, 5).map((a) => (
                <div className="card" style={{ marginBottom: '0.6rem', opacity: 0.75 }} key={a.id}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <span>👩‍⚕️ {a.doctorName || 'Doctor'} · {friendlyDate(a.date)} {a.time}</span>
                    <span className="badge">{a.status}</span>
                  </div>
                </div>
              ))}

              {/* Booking panel — visible with lock explanation when permission missing */}
              <div className="card" style={{ marginTop: '1.2rem' }}>
                <h3>➕ Book a new appointment for {patient.patientName}</h3>
                {!has('book_appointments') ? (
                  <>
                    <p style={{ color: 'var(--muted)' }}>🔒 Requires the patient to grant you “Book appointments” permission.</p>
                    <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>Ask them to open Family Bridge → “Choose what they can do” → tick “Book appointments for me”.</p>
                  </>
                ) : (
                  <>
                    <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'flex-end' }}>
                      <div className="field" style={{ marginBottom: 0 }}>
                        <label htmlFor="bd">Date</label>
                        <input id="bd" type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={bookDate} onChange={(e) => { setBookDate(e.target.value); setSlots(null); }} />
                      </div>
                      <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy || !bookDate} onClick={checkSlots}>🔍 Check free times</button>
                    </div>
                    {slots?.slotTimes && (
                      <div className="field">
                        <label>Free times on {friendlyDate(slots.date)}</label>
                        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(90px,1fr))' }}>
                          {slots.slotTimes.map((t) => (
                            <button key={t} className={`lang-card ${bookTime === t ? 'selected' : ''}`} style={{ padding: '0.7rem 0.3rem', fontSize: '1rem' }} onClick={() => setBookTime(t)}>{t}</button>
                          ))}
                        </div>
                        {slots.slotTimes.length === 0 && <p style={{ color: 'var(--muted)' }}>No free slots that day. Try another date.</p>}
                      </div>
                    )}
                    {slots?.reason === 'clinic_closed' && (
                      <div className="notice" style={{ marginTop: 10 }}>
                        🏥 The clinic is closed on {friendlyDate(slots.date)}.
                        {slots.alternatives?.length > 0 && (
                          <>
                            <p style={{ margin: '0.5rem 0 0.3rem', fontWeight: 600 }}>Next open days:</p>
                            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                              {slots.alternatives.map((alt) => (
                                <button key={alt.date} className="btn btn-secondary" style={{ minHeight: 44 }} onClick={() => { setBookDate(alt.date); setSlots(null); setTimeout(() => checkSlotsWith(alt.date, (d) => { setSlots(d); if (d.doctors) setDoctors(d.doctors); }), 50); }}>
                                  {friendlyDate(alt.date)}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </div>
                    )}
                    {bookTime && (
                      <div>
                        <div className="notice" style={{ margin: '0.6rem 0' }}>
                          <strong>Review before booking:</strong><br />
                          👴 Patient: {patient.patientName}<br />
                          👩‍⚕️ Doctor: {doctors.find((d) => d.id === bookDoctor)?.name || 'Automatically assigned (first available)'}<br />
                          📅 {friendlyDate(bookDate)} at {bookTime} · CareLingo Demo Clinic (KL)
                        </div>
                        <button className="btn btn-primary" disabled={busy} onClick={doBook}>✅ Confirm booking</button>
                      </div>
                    )}
                  </>
                )}
              </div>
            </>
          )}
        </>
      )}

      {tab === 'queue' && (
        !has('view_queue') ? (
          <div className="card empty-state"><div className="big">🔒</div><p>{lockNote('view_queue')}</p></div>
        ) : !queue ? <div className="card empty-state">⏳ Loading queue…</div> : queue.queueOpen ? (
          <div className="card" style={{ textAlign: 'center' }}>
            <p style={{ color: 'var(--muted)' }}>{patient.patientName}'s queue</p>
            {queue.myNumber != null && <div style={{ fontSize: '3rem', fontWeight: 800, color: 'var(--teal-700)' }}>#{queue.myNumber}</div>}
            {queue.serving != null && <p>Now serving: <strong>#{queue.serving}</strong></p>}
            {queue.patientsAhead != null && <p>{queue.patientsAhead} patient(s) ahead.</p>}
          </div>
        ) : (
          <div className="card empty-state"><div className="big">🔢</div><p>{patient.patientName} is not in a queue right now.</p></div>
        )
      )}

      {tab === 'assistance' && (
        <>
          <h2 style={{ fontSize: '1.15rem' }}>Help requests from your family</h2>
          {requests.length === 0 && <div className="card empty-state"><div className="big">🙋</div><p>No help requests.</p></div>}
          {requests.map((r) => (
            <div className="card" style={{ marginBottom: '0.8rem' }} key={r.id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
                <div>
                  <div style={{ fontWeight: 700 }}>{r.patientName || 'Patient'} — {(r.type || 'other').replace(/_/g, ' ')}</div>
                  <div style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>{r.message || 'No message added.'}</div>
                  {r.response && <div style={{ color: 'var(--teal-700)', fontSize: '0.92rem' }}>💬 You replied: {r.response}</div>}
                </div>
                <span className="badge">{ASSISTANCE_STATUS_LABELS[r.status] || r.status}</span>
              </div>
              {['pending', 'acknowledged', 'in_progress'].includes(r.status) && (
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: 10, flexWrap: 'wrap' }}>
                  {r.status === 'pending' && <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy} onClick={() => setReqStatus(r.id, 'acknowledged')}>👁 Acknowledge</button>}
                  {r.status !== 'in_progress' && <button className="btn btn-primary" style={{ minHeight: 44 }} disabled={busy} onClick={() => setReqStatus(r.id, 'in_progress')}>🛠 Start helping</button>}
                  <button className="btn btn-primary" style={{ minHeight: 44 }} disabled={busy} onClick={() => setReqStatus(r.id, 'completed')}>✅ Mark completed</button>
                </div>
              )}
            </div>
          ))}
        </>
      )}

      {/* Reschedule modal */}
      {reschedAppt && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => !busy && setReschedAppt(null)}>
          <div className="card" style={{ maxWidth: 480, width: '100%', maxHeight: '85vh', overflowY: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <h3>🔄 Reschedule {reschedAppt.reference}</h3>
            <div className="notice" style={{ margin: '0.5rem 0 0.8rem' }}>
              Current: 👩‍⚕️ {reschedAppt.doctorName || 'Doctor'} · {friendlyDate(reschedAppt.date)} at {reschedAppt.time}
            </div>
            <div className="field">
              <label htmlFor="rd">New date</label>
              <input id="rd" type="date" className="input" min={new Date().toISOString().slice(0, 10)} value={reschedDate} onChange={(e) => { setReschedDate(e.target.value); setReschedSlots(null); setReschedTime(''); setReschedConfirm(false); }} />
            </div>
            <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy || !reschedDate} onClick={checkReschedSlots}>🔍 Check free times</button>
            {reschedSlots?.slotTimes && (
              <div className="field">
                <label>Free times on {friendlyDate(reschedSlots.date)}</label>
                <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(90px,1fr))' }}>
                  {reschedSlots.slotTimes.map((t) => (
                    <button key={t} className={`lang-card ${reschedTime === t ? 'selected' : ''}`} style={{ padding: '0.7rem 0.3rem', fontSize: '1rem' }} onClick={() => { setReschedTime(t); setReschedConfirm(false); }}>{t}</button>
                  ))}
                </div>
              </div>
            )}
            {reschedSlots?.reason === 'clinic_closed' && (
              <div className="notice" style={{ marginTop: 10 }}>
                🏥 Closed on {friendlyDate(reschedSlots.date)}.
                {reschedSlots.alternatives?.length > 0 && (
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: 6 }}>
                    {reschedSlots.alternatives.map((alt) => (
                      <button key={alt.date} className="btn btn-secondary" style={{ minHeight: 44 }} onClick={() => { setReschedDate(alt.date); setReschedSlots(null); setTimeout(checkReschedSlots, 50); }}>
                        {friendlyDate(alt.date)}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}
            {reschedTime && !reschedConfirm && (
              <div style={{ marginTop: 10 }}>
                <div className="notice">
                  <strong>Review:</strong> move {reschedAppt.reference} from {friendlyDate(reschedAppt.date)} {reschedAppt.time} to {friendlyDate(reschedDate)} {reschedTime}?
                </div>
                <button className="btn btn-primary" disabled={busy} onClick={() => setReschedConfirm(true)}>Review this change</button>
              </div>
            )}
            {reschedConfirm && (
              <div style={{ marginTop: 10 }}>
                <p style={{ fontWeight: 600 }}>Confirm: {friendlyDate(reschedAppt.date)} {reschedAppt.time} → {friendlyDate(reschedDate)} {reschedTime}</p>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button className="btn btn-primary" disabled={busy} onClick={doReschedule}>✅ Confirm reschedule</button>
                  <button className="btn btn-ghost" onClick={() => setReschedConfirm(false)}>Back</button>
                </div>
              </div>
            )}
            <button className="btn btn-ghost" style={{ marginTop: 10 }} onClick={() => setReschedAppt(null)} disabled={busy}>Close</button>
          </div>
        </div>
      )}

      {/* Cancel confirmation modal */}
      {cancelAppt && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: '1rem' }} onClick={() => !busy && setCancelAppt(null)}>
          <div className="card" style={{ maxWidth: 440, width: '100%' }} onClick={(e) => e.stopPropagation()}>
            <h3>✖ Cancel this appointment?</h3>
            <div className="notice" style={{ margin: '0.5rem 0 0.8rem', borderColor: '#fecaca', background: '#fef2f2' }}>
              👩‍⚕️ {cancelAppt.doctorName || 'Doctor'}<br />
              📅 {friendlyDate(cancelAppt.date)} at {cancelAppt.time}<br />
              🔖 Ref: {cancelAppt.reference}<br /><br />
              The time slot will be released and {patient.patientName} will be notified. The cancelled record is kept in history.
            </div>
            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button className="btn btn-danger" disabled={busy} onClick={doCancel}>Yes, cancel it</button>
              <button className="btn btn-ghost" onClick={() => setCancelAppt(null)} disabled={busy}>Keep appointment</button>
            </div>
          </div>
        </div>
      )}

      <DemoBanner>
        Every action here is checked against the permissions {patient ? `${patient.patientName} granted` : 'the patient granted'} — and is recorded in an audit log the clinic can review.
      </DemoBanner>
    </div>
  );
}
