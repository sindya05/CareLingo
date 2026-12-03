import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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

function friendlyDate(iso) {
  if (!iso) return '';
  const d = new Date(`${iso}T00:00:00`);
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function FamilyAppointments() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [patients, setPatients] = useState([]);
  const [selected, setSelected] = useState(null); // patientUid
  const [appts, setAppts] = useState(null); // {upcoming, past}
  const [queue, setQueue] = useState(null);
  const [tab, setTab] = useState('appointments'); // appointments | queue | assistance
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Remote booking state
  const [bookDate, setBookDate] = useState('');
  const [bookTime, setBookTime] = useState('');
  const [bookDoctor, setBookDoctor] = useState('');
  const [slots, setSlots] = useState(null);
  const [busy, setBusy] = useState(false);

  // Assistance requests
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

  // Assistance requests — live via Firestore
  useEffect(() => {
    if (!firebaseReady || !user?.uid) return;
    const q = query(collection(db, 'assistanceRequests'), where('recipients', 'array-contains', user.uid));
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setRequests(rows);
    }, () => {});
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

  const checkSlotsWith = async (dateStr) => {
    setNotice('');
    setSlots(null);
    if (!dateStr) { setNotice('Choose a date first.'); return; }
    setBusy(true);
    try {
      const data = await checkAvailability(dateStr);
      setSlots(data);
    } catch (e) { setNotice(e.message); }
    setBusy(false);
  };

  const checkSlots = async () => checkSlotsWith(bookDate);

  const doBook = async () => {
    setBusy(true);
    try {
      const res = await bookForPatient(selected, { date: bookDate, time: bookTime, doctorId: bookDoctor || null, patientName: patient?.patientName });
      setNotice(`✅ Booked: ${res.appointment.doctorName || 'doctor'} on ${friendlyDate(res.appointment.date)} at ${res.appointment.time}. Ref: ${res.appointment.reference}`);
      setBookDate(''); setBookTime(''); setBookDoctor(''); setSlots(null);
      loadPatientData(selected, tab);
    } catch (e) {
      const messages = {
        slot_taken: 'That slot was just taken. Try another time.',
        past_date: 'That date is in the past.',
        duplicate_appointment: 'The patient already has an appointment at that date and time.',
        year_unclear: 'That year looked unclear — pick the full date.',
      };
      setNotice('⚠️ ' + (messages[e.code] || e.message));
    }
    setBusy(false);
  };

  const doReschedule = async (apptId) => {
    if (!bookDate || !bookTime) { setNotice('Pick a new date and time below first, then press Move on the appointment.'); return; }
    setBusy(true);
    try {
      const res = await reschedulePatientAppointment(selected, apptId, { date: bookDate, time: bookTime });
      setNotice(`✅ Moved to ${friendlyDate(res.appointment.date)} at ${res.appointment.time}.`);
      setBookDate(''); setBookTime(''); setSlots(null);
      loadPatientData(selected, tab);
    } catch (e) { setNotice('⚠️ ' + e.message); }
    setBusy(false);
  };

  const doCancel = async (apptId) => {
    setBusy(true);
    try {
      await cancelPatientAppointment(selected, apptId);
      setNotice('✅ Appointment cancelled.');
      loadPatientData(selected, tab);
    } catch (e) { setNotice('⚠️ ' + e.message); }
    setBusy(false);
  };

  const setReqStatus = async (id, status, response) => {
    setBusy(true);
    try {
      await setAssistanceRequestStatus(id, status, 'caregiver', response);
    } catch (e) { setNotice('⚠️ ' + e.message); }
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
    <div className="page" style={{ maxWidth: 760 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>Appointments & Queue</h1></div>

      {/* Patient switcher */}
      {patients.length > 1 && (
        <div className="field" style={{ maxWidth: 340 }}>
          <label htmlFor="who">Helping</label>
          <select id="who" className="select" value={selected || ''} onChange={(e) => setSelected(e.target.value)}>
            {patients.map((p) => <option key={p.patientUid} value={p.patientUid}>{p.patientName || p.patientUid}</option>)}
          </select>
        </div>
      )}

      <div style={{ display: 'flex', gap: '0.5rem', margin: '0.8rem 0' }}>
        <button className={`btn ${tab === 'appointments' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('appointments')}>📅 Appointments</button>
        {has('view_queue') && <button className={`btn ${tab === 'queue' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('queue')}>🔢 Queue</button>}
        <button className={`btn ${tab === 'assistance' ? 'btn-primary' : 'btn-ghost'}`} onClick={() => setTab('assistance')}>🙋 Help requests</button>
      </div>

      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {notice && <div className="notice">{notice}</div>}

      {tab === 'appointments' && (
        <>
          {!has('view_appointments') ? (
            <div className="card empty-state"><div className="big">🔒</div><p>{patient?.patientName} has not granted you permission to see their appointments.</p></div>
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
                    </div>
                    <span className="badge badge-ok">Confirmed</span>
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: 10, flexWrap: 'wrap' }}>
                    {has('reschedule_appointments') && <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy} onClick={() => doReschedule(a.id)}>🔄 Move to chosen slot</button>}
                    {has('cancel_appointments') && <button className="btn btn-danger" style={{ minHeight: 44 }} disabled={busy} onClick={() => doCancel(a.id)}>✖ Cancel</button>}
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

              {has('book_appointments') && (
                <div className="card" style={{ marginTop: '1.2rem' }}>
                  <h3>➕ Book a new appointment for {patient.patientName}</h3>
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
                              <button
                                key={alt.date} className="btn btn-secondary" style={{ minHeight: 44 }}
                                onClick={() => { setBookDate(alt.date); setSlots(null); setTimeout(() => checkSlotsWith(alt.date), 50); }}
                              >
                                {friendlyDate(alt.date)}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  )}
                  {bookTime && (
                    <button className="btn btn-primary" disabled={busy} onClick={doBook}>✅ Book {friendlyDate(bookDate)} at {bookTime}</button>
                  )}
                  {bookDate && bookTime && has('reschedule_appointments') && (
                    <p style={{ color: 'var(--muted)', fontSize: '0.88rem', marginTop: 8 }}>
                      Tip: use “Move to chosen slot” on an upcoming appointment to reschedule it to this date &amp; time.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'queue' && (
        !queue ? <div className="card empty-state">⏳ Loading queue…</div> : queue.queueOpen ? (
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
                  <button className="btn btn-secondary" style={{ minHeight: 44 }} disabled={busy} onClick={() => setReqStatus(r.id, 'completed')}>✅ Mark done</button>
                </div>
              )}
            </div>
          ))}
        </>
      )}

      <DemoBanner>
        Every action here is checked against the permissions {patient ? `${patient.patientName} granted` : 'the patient granted'} — and is recorded in an audit log the clinic can review.
      </DemoBanner>
    </div>
  );
}
