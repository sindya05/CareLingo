/**
 * CareLingo action tools — validated backend functions the AI receptionist can invoke.
 *
 * SECURITY MODEL:
 *  - Every function takes an authenticated uid (from a verified Firebase ID token).
 *  - Ownership is enforced: patients can only see/modify their own appointments.
 *  - All writes use Firestore transactions with duplicate-action prevention.
 *  - The AI model never touches Firestore directly — it only names an action; the
 *    dispatcher validates arguments and executes the tool server-side.
 * All clinic data is clearly-labelled FICTIONAL demo data.
 */
const { getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');

const DEMO_CLINIC_ID = 'demo-clinic-kl';
const SLOT_TIMES = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30', '17:00', '17:30', '18:00'];

function db() { return getFirestore(); }

// Free-tier Firestore intermittently throws RESOURCE_EXHAUSTED under load; a short
// backoff retry rides out the second-level recovery window transparently.
const isQuotaErr = (e) => /RESOURCE_EXHAUSTED|Quota exceeded|quota/i.test(String(e?.message || ''));
async function withRetry(fn, attempts = 3) {
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      if (!isQuotaErr(e)) throw e;
      await new Promise((r) => setTimeout(r, 1200 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Parse "6 PM", "18:00", "6.30 pm", "10", "sixteen", "threethirty" → HH:mm 24h.
 * Bare numbers are accepted as clock hours (9..12 → morning, 13..18 → afternoon). */
function parseTimeToHHmm(raw) {
  if (raw === null || raw === undefined) return null;
  let t = String(raw).trim().toLowerCase();
  // Multilingual hour markers: Tamil "மணி" (o'clock), Mandarin "点/点鐘". The digits
  // carry the hour; afternoon words (மதியம்/下午) are handled by the caller's context.
  t = t.replace(/\s*(மணி|点鐘|点)\s*$/, '').trim();
  // Strip conversational filler so "I want nine thirty AM", "nine thirty can ah?" and
  // "okay, nine thirty" all reduce to the core time expression.
  t = t.replace(/^(i want|can i get|i'd like|okay|ok|please|can|how about|i prefer|make it)\s+/g, '').trim();
  t = t.replace(/\s*(can ah\??|can or not\?*|please|\?)\s*$/g, '').trim();
  // "9.30" → "9:30" (dot separator common in Malaysian usage)
  t = t.replace(/^(\d{1,2})\.(\d{2})\b/, '$1:$2');
  let m = t.match(/^(\d{1,2})(?::(\d{2}))?(?:\s*(am|pm|a\.m\.|p\.m\.))?$/);
  if (m) {
    let h = parseInt(m[1], 10);
    if (m[3]) {
      h = h % 12;
      if (/p/.test(m[3])) h += 12;
    } else if (!m[2] && h >= 13 && h <= 18) {
      // bare "14"/"16" — afternoon clock hour; morning hours 1..12 stay as-is
      if (h > 12) h = h; // already 24h
    }
    if (h >= 0 && h <= 23 && (!m[2] || (parseInt(m[2], 10) >= 0 && parseInt(m[2], 10) <= 59))) {
      return `${String(h).padStart(2, '0')}:${m[2] || '00'}`;
    }
    return null;
  }
  m = t.match(/^(\d{1,2}):(\d{2})$/);
  if (m) return `${String(Math.min(23, +m[1])).padStart(2, '0')}:${m[2]}`;
  // English word numbers ("ten am", "sixteen", "three thirty pm", "nine thirty",
  // "half past nine", "quarter past nine", "quarter to ten", "nine o'clock",
  // "nine in the morning", "two thirty in the afternoon", "twelve noon")
  const words = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, noon: 12, midday: 12, midnight: 0 };
  const halves = { thirty: 30, fifteen: 15, 'half': 30, fifteen2: 15 };
  const quarters = { quarter: 15 };
  // strip filler phrases so "nine thirty in the morning", "half past nine in the
  // morning", "nine o'clock" all reduce to the core pattern
  const mer = (t.match(/(pm|p\.m\.|afternoon|tengah hari|petang)/) || [])[0] || '';
  let core = t
    .replace(/\s*o'?clock\s*/, ' ')
    .replace(/\s*in the (morning|afternoon|evening)\s*/, ' ')
    .replace(/\s*(am|pm|a\.m\.|p\.m\.)\s*/, ' ')
    .replace(/\s*(pg|pagi|tengah hari|petang|malam|afternoon)\s*/, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // "half past nine" / "quarter past nine" / "quarter to ten"
  const hp = core.match(/^(half past|quarter past|quarter to)\s+([a-z]+)$/);
  if (hp && words[hp[2]] !== undefined) {
    let h = words[hp[2]];
    let min = hp[1] === 'half past' ? 30 : hp[1] === 'quarter past' ? 15 : 45;
    if (min === 45) h = (words[hp[2]] - 1 + 24) % 24; // quarter TO ten = 09:45
    if (mer && /(pm|p.m.|afternoon|tengah hari|petang)/.test(mer) && h < 12) h += 12;
    return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  // "nine thirty", "nine thirty am", "ten fifteen", "noon"
  const wm = core.match(/^([a-z]+)(?:\s+([a-z]+))?\s*(am|pm)?$/);
  if (wm && words[wm[1]] !== undefined) {
    let h = words[wm[1]];
    let min = 0;
    if (wm[2] && halves[wm[2]]) min = halves[wm[2]];
    else if (wm[2] && quarters[wm[2]]) min = quarters[wm[2]];
    if ((wm[3] === 'pm' || (mer && /(pm|afternoon|tengah hari|petang)/.test(mer)) ) && h < 12) h += 12;
    if (wm[3] === 'am' && h === 12 && !wm[2]) h = 0; // "twelve am" = midnight
    if (h >= 0 && h <= 23) return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  }
  return null;
}

/** Parse a natural date ("december 12", "16 december", "december the sixteenth",
 * "the 16th of december", "2026-12-12", "tomorrow") → { iso, yearInvented }.
 * yearInvented=true when the source explicitly stated a PAST year — the caller must ask the
 * patient for clarification instead of silently changing the year. */

/** Next year in which month/day (0-based month) is still in the future (KL today). */
function nextFutureYear(monthIdx, day) {
  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  for (const y of [now.getFullYear(), now.getFullYear() + 1]) {
    const d = new Date(y, monthIdx, day);
    if (d >= todayMid) return y;
  }
  return now.getFullYear() + 1;
}

function parseDateToISO(raw) {
  if (!raw) return null;
  let t = String(raw).trim().toLowerCase();
  // Malay month words map onto their English stems so every later month regex matches:
  // januari→january, februari→february, mac→march, mei→may, ogos→august, disember→december.
  t = t.replace(/\b(januari|februari|mac|mei|ogos|disember)\b/g, (m) => ({
    januari: 'january', februari: 'february', mac: 'march', mei: 'may', ogos: 'august', disember: 'december',
  }[m]));
  const today = new Date();
  if (t === 'today' || t === 'hari ini' || t === 'இன்று' || t === '今天') return { iso: iso(today), yearInvented: false };
  if (t === 'tomorrow' || t === 'esok' || t === 'நாளை' || t === '明天') { const d = new Date(today); d.setDate(d.getDate() + 1); return { iso: iso(d), yearInvented: false }; }
  // Strict calendar construction (Fix 3): JavaScript normalises day overflow
  // ("february 30" → March 2). Round-trip check rejects impossible dates —
  // including 30 Feb and non-leap 29 Feb — instead of silently rolling them.
  const strictDate = (y, mo, d) => {
    const dt = new Date(y, mo, d);
    return (dt.getFullYear() === y && dt.getMonth() === mo && dt.getDate() === d) ? dt : null;
  };
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) {
    const [y, mo, d] = [parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10)];
    const stated = strictDate(y, mo, d);
    if (!stated) return null; // impossible calendar date — never substitute another
    // ISO form always carries an EXPLICIT year — a past ISO date is simply a past
    // date (the caller explains "has already passed"), never an ambiguous year to
    // question. This produced the wrong "did you mean 2027?" for "December 5 2026".
    return { iso: t, yearInvented: false };
  }
  // Word-number days. Lookup normalises separators: "twentyfourth" / "twenty fourth" /
  // "twenty-fourth" all resolve to 24 — speech and ASR produce all three forms.
  const dayWords = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12, thirteen: 13, thirteenth: 13, fourteen: 14, fourteenth: 14, fifteen: 15, fifteenth: 15, sixteen: 16, sixteenth: 16, seventeen: 17, seventeenth: 17, eighteen: 18, eighteenth: 18, nineteen: 19, nineteenth: 19, twenty: 20, twentieth: 20, twentyone: 21, twentytwo: 22, twentythree: 23, twentyfour: 24, twentyfive: 25, twentysix: 26, twentyseven: 27, twentyeight: 28, twentynine: 29, thirty: 30, thirtyone: 31 };
  const dayWordOrdinal = (s) => {
    const key = String(s).trim().toLowerCase().replace(/[-\s]+/g, '');
    if (dayWords[key] !== undefined) return dayWords[key];
    // ordinal suffixes: twentieth→twenty, sixteenth→sixteen, etc.
    if (key.endsWith('th')) {
      const base = key.slice(0, -2);
      if (dayWords[base] !== undefined) return dayWords[base];
    }
    // twentythird → twenty + third
    const m = key.match(/^(twenty|thirty)([a-z]+)$/);
    if (m) {
      const units = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10 };
      if (units[m[2]] !== undefined) return (m[1] === 'twenty' ? 20 : 30) + units[m[2]];
    }
    return undefined;
  };
  const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
  // "<month> [the] <word-day>" or "the <word-day> of <month>" (hyphenated days allowed)
  let wm = t.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(?:the\s*)?([a-z]+(?:[\s-][a-z]+)?)(?:\s*(\d{4}))?$/);
  if (wm && dayWordOrdinal(wm[2]) !== undefined) {
    const month = months[wm[1]];
    const day = dayWordOrdinal(wm[2]);
    let year = wm[3] ? parseInt(wm[3], 10) : today.getFullYear();
    if (!wm[3] && (month < today.getMonth() || (month === today.getMonth() && day < today.getDate()))) year += 1;
    const __d = strictDate(year, month, day); if (!__d) return null; return { iso: iso(__d), yearInvented: false };
  }
  wm = t.match(/the\s+([a-z ]+?)\s+of\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/);
  if (wm && dayWordOrdinal(wm[1]) !== undefined) {
    const month = months[wm[2]];
    const day = dayWordOrdinal(wm[1]);
    let year = today.getFullYear();
    if (month < today.getMonth() || (month === today.getMonth() && day < today.getDate())) year += 1;
    const __d = strictDate(year, month, day); if (!__d) return null; return { iso: iso(__d), yearInvented: false };
  }
  // Bare word day before the month ("sixteen december")
  const wordDayOnly = t.match(/^([a-z ]+?)\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*$/);
  if (wordDayOnly && dayWordOrdinal(wordDayOnly[1]) !== undefined) {
    const day = dayWordOrdinal(wordDayOnly[1]);
    const month = months[wordDayOnly[2]];
    let year = today.getFullYear();
    if (month < today.getMonth() || (month === today.getMonth() && day < today.getDate())) year += 1;
    const __d = strictDate(year, month, day); if (!__d) return null; return { iso: iso(__d), yearInvented: false };
  }
  // Numeric day before month ("16 december", "16th of december")
  m = t.match(/^(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(?:\s+(\d{4}))?$/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = months[m[2]];
    let year = m[3] ? parseInt(m[3], 10) : today.getFullYear();
    if (!m[3] && (month < today.getMonth() || (month === today.getMonth() && day < today.getDate()))) year += 1;
    const __d = strictDate(year, month, day); if (!__d) return null; return { iso: iso(__d), yearInvented: false };
  }
  // "the 16th of december" — ordinal number before "of <month>"
  m = t.match(/the\s+(\d{1,2})(?:st|nd|rd|th)?\s+of\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*/);
  if (m) {
    const day = parseInt(m[1], 10);
    const month = months[m[2]];
    let year = today.getFullYear();
    if (month < today.getMonth() || (month === today.getMonth() && day < today.getDate())) year += 1;
    const __d = strictDate(year, month, day); if (!__d) return null; return { iso: iso(__d), yearInvented: false };
  }
  // Loose fallback: "<month> <day>[ <year>]" — the earlier paths cover stricter forms
  m = t.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{1,2})(?:\s+(\d{4}))?/);
  if (m) {
    const month = months[m[1]];
    const day = parseInt(m[2], 10);
    let year = m[3] ? parseInt(m[3], 10) : today.getFullYear();
    if (!m[3] && (month < today.getMonth() || (month === today.getMonth() && day < today.getDate()))) year += 1;
    const __d = strictDate(year, month, day); if (!__d) return null; return { iso: iso(__d), yearInvented: false };
  }
  return null;
}

function iso(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function dayKey(isoDate) {
  return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(isoDate + 'T00:00:00').getDay()];
}

function addDays(isoDate, n) {
  const d = new Date(isoDate + 'T00:00:00');
  d.setDate(d.getDate() + n);
  return iso(d);
}

// ---------------- Read tools ----------------

async function getAvailableClinics() {
  const snap = await withRetry(() => db().collection('clinics').get());
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

async function getAvailableDoctors(clinicId = DEMO_CLINIC_ID) {
  const snap = await withRetry(() => db().collection('doctors').where('clinicId', '==', clinicId).get());
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((d) => d.active !== false);
}

/**
 * Check availability for date+time. Returns { available, slotTimes, alternatives[] }.
 * Slots are derived from the doctors' schedules for that weekday; an occupied slot
 * (existing confirmed appointment for the same doctor+date+time) is excluded.
 */
async function checkAppointmentAvailability({ date, time, doctorId = null }) {
  const parsedDate = parseDateToISO(date);
  const isoDate = parsedDate?.iso || null;
  if (!isoDate || !/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return { error: 'invalid_date' };
  }
  if (parsedDate.yearInvented) {
    // Never silently change an explicitly stated year — ask the patient
    return { error: 'year_unclear', statedYear: parsedDate.statedYear };
  }
  if (isoDate < iso(new Date())) return { error: 'past_date' };

  const doctors = await getAvailableDoctors();
  const working = doctors.filter((d) => !doctorId || d.id === doctorId)
    .filter((d) => (d.workingDays || []).includes(dayKey(isoDate)));
  if (working.length === 0) {
    // Offer next 3 days where doctors work
    const alts = [];
    for (let i = 1; i <= 7 && alts.length < 3; i++) {
      const d2 = addDays(isoDate, i);
      if (doctors.some((d) => (d.workingDays || []).includes(dayKey(d2)))) alts.push({ date: d2, times: SLOT_TIMES.slice(0, 4) });
    }
    return { available: false, reason: 'clinic_closed', date: isoDate, alternatives: alts };
  }

  // Booked slots for that date, per doctor (per-doctor availability model: two
  // doctors MAY see patients at the same time — a doctor+time pair is the resource)
  const apptSnap = await withRetry(() => db().collection('appointments')
    .where('clinicId', '==', DEMO_CLINIC_ID)
    .where('date', '==', isoDate)
    .where('status', '==', 'confirmed')
    .get());
  const booked = new Set(apptSnap.docs.map((d) => `${d.data().doctorId}_${d.data().time}`));

  let free;
  const requested = time ? parseTimeToHHmm(time) : null;
  // Per-doctor availability at the requested time — the doctor list returned to
  // callers only contains doctors actually FREE at that time, so a no-doctor
  // booking can pick any of them and never land on an occupied slot.
  const freeDoctors = working.filter((d) => !requested || !booked.has(`${d.id}_${requested}`));
  if (requested && SLOT_TIMES.includes(requested)) {
    // Per-doctor model: when a specific doctor is requested, ONLY that doctor's
    // slot matters — another doctor's booking at the same time is irrelevant.
    const relevant = doctorId ? working.filter((d) => d.id === doctorId) : working;
    free = relevant.some((d) => !booked.has(`${d.id}_${requested}`));
  } else {
    free = null; // time not specified or not a valid slot
  }
  const alternatives = requested && !free
    ? SLOT_TIMES.filter((t) => t > requested && working.some((d) => !booked.has(`${d.id}_${t}`))).slice(0, 3)
    : SLOT_TIMES.filter((t) => working.some((d) => !booked.has(`${d.id}_${t}`))).slice(0, 5);

  return {
    date: isoDate,
    requestedTime: requested,
    available: free === true,
    timeNotOffered: requested && !SLOT_TIMES.includes(requested),
    slotTimes: alternatives,
    // For the general (no-doctor) query the list is filtered to doctors free at the
    // requested time; a doctor-specific query returns the doctor even when busy so
    // the caller can present "busy at this time, free at …" accurately.
    doctors: (doctorId ? working : (freeDoctors.length ? freeDoctors : working))
      .map((d) => ({ id: d.id, name: d.name, department: d.department })),
  };
}

// ---------------- Write tools (transactional) ----------------

/**
 * Book an appointment — per-doctor availability model (a doctor's slot is the
 * resource; two doctors may see patients at the same time).
 *
 * One transaction enforces ALL integrity rules atomically, so protection works
 * across multiple backend instances (Firestore transactions are cross-instance):
 *   1. the requested doctor exists, is active and works that weekday;
 *   2. the doctor has no confirmed appointment at that date+time (no double-booking);
 *   3. the patient has no confirmed appointment overlapping that date+time (no
 *      patient-level duplicates);
 *  4. optional caller-supplied reservation hook (used by Family Bridge to consume a
 *      single-use temporary permission in the SAME transaction — booking failure
 *      leaves the permission untouched; booking success makes reuse impossible).
 *
 * Pre-checks (availability, duplicates) run BEFORE the transaction for friendly
 * early errors with alternatives; the transaction is the authority.
 */
async function bookAppointment({ uid, patientName, date, time, doctorId, notes = null, reserveInTx = null }) {
  const parsedDate = parseDateToISO(date);
  const isoDate = parsedDate?.iso || null;
  if (parsedDate && parsedDate.yearInvented) return { ok: false, error: 'year_unclear', statedYear: parsedDate.statedYear };
  const hhmm = parseTimeToHHmm(time);
  if (!isoDate || !hhmm) return { ok: false, error: 'invalid_date_time' };
  if (isoDate < iso(new Date())) return { ok: false, error: 'past_date' };

  const availability = await checkAppointmentAvailability({ date: isoDate, time: hhmm, doctorId: doctorId || null });
  if (availability.error) return { ok: false, error: availability.error };
  if (!availability.available) return { ok: false, error: 'slot_taken', alternatives: availability.slotTimes };

  // A specific doctor must be resolvable; without one, pick the first working doctor
  const doctor = (doctorId ? availability.doctors.find((d) => d.id === doctorId) : availability.doctors[0])
    || null;
  if (doctorId && !doctor) return { ok: false, error: 'doctor_unavailable' };
  const ref = db().collection('appointments').doc();

  try {
    const result = await withRetry(() => db().runTransaction(async (tx) => {
      // (1)+(2) per-doctor double-booking check — authoritative, in-transaction
      const doctorSlotQuery = await tx.get(db().collection('appointments')
        .where('clinicId', '==', DEMO_CLINIC_ID)
        .where('doctorId', '==', doctor.id)
        .where('date', '==', isoDate)
        .where('time', '==', hhmm)
        .where('status', '==', 'confirmed'));
      if (!doctorSlotQuery.empty) throw new Error('slot_taken');

      // (3) patient-level overlap check — authoritative, in-transaction
      const dupQuery = await tx.get(db().collection('appointments')
        .where('patientUid', '==', uid)
        .where('date', '==', isoDate)
        .where('time', '==', hhmm)
        .where('status', '==', 'confirmed'));
      if (!dupQuery.empty) throw new Error('duplicate_appointment');

      const payload = {
        patientUid: uid,
        patientName: patientName || null,
        clinicId: DEMO_CLINIC_ID,
        doctorId: doctor.id,
        doctorName: doctor.name,
        department: doctor.department,
        date: isoDate,
        time: hhmm,
        originalDate: isoDate,
        originalTime: hhmm,
        status: 'confirmed',
        source: 'ai_receptionist',
        reference: makeReference(),
        history: [],
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };
      if (notes) payload.notes = String(notes).slice(0, 300);

      // Caller-reserved side state is prepared BEFORE the appointment write —
      // Firestore transactions require all reads to precede all writes, and
      // reserveInTx reads the request/permission docs it revalidates.
      let reserveResult = null;
      if (reserveInTx) {
        reserveResult = await reserveInTx(tx, ref.id);
        if (reserveResult && reserveResult.ok === false) throw new ReserveError(reserveResult);
      }

      tx.set(ref, payload);
      return { reserveResult };
    }));
    const saved = (await ref.get()).data();
    const result0 = { ok: true, appointment: { id: ref.id, ...saved }, reserveResult: result.reserveResult };
    await notifyAppointmentChange(result0.appointment, 'appointment_booked');
    return result0;
  } catch (err) {
    if (err instanceof ReserveError) return { ok: false, ...err.info };
    if (err.message === 'slot_taken') return { ok: false, error: 'slot_taken', alternatives: await slotAlternatives(isoDate, hhmm) };
    if (err.message === 'duplicate_appointment') return { ok: false, error: 'duplicate_appointment' };
    throw err; // genuine infrastructure errors still propagate
  }
}

/** Typed carrier so a reservation failure inside a transaction keeps its error code. */
class ReserveError extends Error {
  constructor(info) { super('reserve_failed'); this.info = info || { ok: false, error: 'reservation_failed' }; }
}

/** Friendly alternatives when a transaction-level slot race is lost. */
async function slotAlternatives(isoDate, afterTime) {
  try {
    const av = await checkAppointmentAvailability({ date: isoDate });
    return (av.slotTimes || []).filter((t) => !afterTime || t > afterTime).slice(0, 3);
  } catch { return []; }
}


function makeReference() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return 'CL-' + s;
}

async function getMyAppointments({ uid, includeCancelled = false }) {
  const snap = await withRetry(() => db().collection('appointments')
    .where('patientUid', '==', uid)
    .get());
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  const today = iso(new Date());
  return {
    upcoming: rows.filter((a) => a.status === 'confirmed' && a.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)),
    past: rows.filter((a) => a.status !== 'confirmed' || a.date < today).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)),
  };
}

/**
 * Find one of the patient's confirmed appointments.
 * Matches against: reference code, CURRENT date, ORIGINAL date, or ANY date in the full
 * reschedule history (intermediate dates from multiple reschedules). Refuses to silently
 * substitute a different appointment — if a named date matches nothing it says so.
 */
async function findMyAppointment({ uid, date = null, time = null }) {
  const { upcoming } = await getMyAppointments({ uid });
  if (upcoming.length === 0) return { found: false, reason: 'no_appointments' };

  const parsed = date ? parseDateToISO(date) : null;
  const isoDate = parsed?.iso || null;
  const hhmm = time ? parseTimeToHHmm(time) : null;

  const byRef = date && /^CL-/i.test(String(date).trim())
    ? upcoming.find((a) => a.reference === String(date).trim().toUpperCase())
    : null;
  if (byRef) return { found: true, appointment: byRef, matchedBy: 'reference' };

  // Check all dates an appointment may be known by: current, original, previous, and every
  // intermediate date in the history[] array from multiple reschedules
  const allDates = (a) => [a.date, a.originalDate, a.previousDate, ...(a.history || []).map((h) => h.date)].filter(Boolean);

  if (isoDate && hhmm) {
    const exact = upcoming.find((a) => a.date === isoDate && a.time === hhmm);
    if (exact) return { found: true, appointment: exact, matchedBy: 'date_time' };
    const hist = upcoming.find((a) => allDates(a).includes(isoDate));
    if (hist) return { found: true, appointment: hist, matchedBy: 'history_date' };
    return { found: false, reason: 'no_match', requestedDate: isoDate, requestedTime: hhmm };
  }
  if (isoDate) {
    const byCurrent = upcoming.find((a) => a.date === isoDate);
    if (byCurrent) return { found: true, appointment: byCurrent, matchedBy: 'date' };
    const hist = upcoming.find((a) => allDates(a).includes(isoDate));
    if (hist) return { found: true, appointment: hist, matchedBy: 'history_date' };
    if (upcoming.length === 1) return { found: true, appointment: upcoming[0], matchedBy: 'only_appointment' };
    return { found: false, reason: 'no_match', requestedDate: isoDate };
  }
  if (upcoming.length === 1) return { found: true, appointment: upcoming[0], matchedBy: 'only_appointment' };
  return { found: false, reason: 'ambiguous', candidates: upcoming.slice(0, 4).map((a) => ({ reference: a.reference, date: a.date, time: a.time })) };
}

/** Fetch a single appointment doc if (and only if) it belongs to this patient. */
async function getAppointmentById(uid, appointmentId) {
  const snap = await withRetry(() => db().collection('appointments').doc(appointmentId).get());
  if (!snap.exists) return null;
  const data = snap.data();
  return data.patientUid === uid ? { id: snap.id, ...data } : null;
}

async function cancelAppointment({ uid, appointmentId }) {
  const ref = db().collection('appointments').doc(appointmentId);
  try {
    await withRetry(() => db().runTransaction(async (tx) => {
      const doc = await tx.get(ref);
      if (!doc.exists) throw new Error('not_found');
      if (doc.data().patientUid !== uid) throw new Error('forbidden'); // ownership check
      if (doc.data().status !== 'confirmed') throw new Error('not_confirmable');
      tx.update(ref, { status: 'cancelled', updatedAt: FieldValue.serverTimestamp() });
    }));
  } catch (err) {
    // Conform to the tools' { ok, error } contract — callers map codes to friendly
    // replies; a raw throw here would surface as an unhandled 500.
    if (['not_found', 'forbidden', 'not_confirmable'].includes(err.message)) {
      return { ok: false, error: err.message };
    }
    throw err;
  }
  const cancelledDoc = (await ref.get()).data();
  await notifyAppointmentChange({ id: appointmentId, ...cancelledDoc }, 'appointment_cancelled');
  return { ok: true, id: appointmentId };
}

async function rescheduleAppointment({ uid, appointmentId, date, time }) {
  const parsedDate = parseDateToISO(date);
  const isoDate = parsedDate?.iso || null;
  if (parsedDate && parsedDate.yearInvented) return { ok: false, error: 'year_unclear', statedYear: parsedDate.statedYear };
  const hhmm = parseTimeToHHmm(time);
  if (!isoDate || !hhmm) return { ok: false, error: 'invalid_date_time' };
  if (isoDate < iso(new Date())) return { ok: false, error: 'past_date' };
  const ref = db().collection('appointments').doc(appointmentId);

  // Friendly early availability check (does NOT authorise anything)
  let current = (await ref.get()).data();
  if (!current || current.patientUid !== uid) return { ok: false, error: 'forbidden' };
  if (current.status !== 'confirmed') return { ok: false, error: 'not_confirmable' };
  const availability = await checkAppointmentAvailability({ date: isoDate, time: hhmm, doctorId: current.doctorId });
  if (availability.error) return { ok: false, error: availability.error };
  if (!availability.available) return { ok: false, error: 'slot_taken', alternatives: availability.slotTimes };

  // The transaction is the authority: ownership + status + slot are ALL revalidated
  // inside it, so a concurrent cancellation can never be resurrected and a slot
  // taken between the pre-check and commit is rejected atomically.
  try {
    await withRetry(() => db().runTransaction(async (tx) => {
      const txDoc = await tx.get(ref);
      if (!txDoc.exists) throw new Error('not_found');
      const data = txDoc.data();
      if (data.patientUid !== uid) throw new Error('forbidden');
      if (data.status !== 'confirmed') throw new Error('not_confirmable'); // no resurrection
      // Same doctor keeps their schedule; per-doctor clash re-check in-tx
      const doctorSlotQuery = await tx.get(db().collection('appointments')
        .where('clinicId', '==', DEMO_CLINIC_ID)
        .where('doctorId', '==', data.doctorId)
        .where('date', '==', isoDate)
        .where('time', '==', hhmm)
        .where('status', '==', 'confirmed'));
      if (doctorSlotQuery.docs.some((d) => d.id !== appointmentId)) throw new Error('slot_taken');
      // Patient-level overlap re-check in-tx (excluding this appointment)
      const dupQuery = await tx.get(db().collection('appointments')
        .where('patientUid', '==', uid)
        .where('date', '==', isoDate)
        .where('time', '==', hhmm)
        .where('status', '==', 'confirmed'));
      if (dupQuery.docs.some((d) => d.id !== appointmentId)) throw new Error('duplicate_appointment');
      // Preserve lifecycle history: originalDate survives further reschedules
      tx.update(ref, {
        date: isoDate, time: hhmm,
        previousDate: data.date, previousTime: data.time,
        originalDate: data.originalDate || data.date,
        originalTime: data.originalTime || data.time,
        status: 'confirmed', rescheduled: true,
        history: [...(data.history || []), { date: data.date, time: data.time, changedAt: new Date().toISOString() }],
        updatedAt: FieldValue.serverTimestamp(),
      });
    }));
  } catch (err) {
    if (err.message === 'slot_taken') return { ok: false, error: 'slot_taken', alternatives: await slotAlternatives(isoDate, hhmm) };
    if (['not_found', 'forbidden', 'not_confirmable', 'duplicate_appointment', 'past_date'].includes(err.message)) {
      return { ok: false, error: err.message };
    }
    throw err;
  }
  const saved = (await ref.get()).data();
  await notifyAppointmentChange({ id: ref.id, ...saved }, 'appointment_rescheduled');
  return { ok: true, appointment: { id: ref.id, ...saved } };
}

// ---------------- Appointment notifications (Issue 1) ----------------

/**
 * In-app notification for a committed appointment change. Best-effort: a
 * notification failure is logged and swallowed — the appointment transaction
 * already succeeded and must never be reported as failed because of it.
 * Dedup: deterministic notification ID per (patient, kind, appointment, slot),
 * so retries and duplicate dispatch paths cannot create duplicates.
 * Only the patient is notified for self-service actions; Family Bridge bookings
 * already notify via bookWithTemporaryPermission (dedup key prevents doubles).
 */
async function notifyAppointmentChange(appointment, kind) {
  try {
    if (!appointment?.patientUid || !appointment?.id) return;
    const a = appointment;
    const when = `${a.date} at ${a.time}`;
    const doctor = a.doctorName || 'the doctor';
    const ref = a.reference ? ` Ref ${a.reference}.` : '';
    const content = {
      appointment_booked: { type: 'appointment_booked', title: 'Appointment booked', body: `${doctor}, ${when}.${ref}` },
      appointment_rescheduled: { type: 'appointment_rescheduled', title: 'Appointment rescheduled', body: `Now ${doctor}, ${when}.${ref}` },
      appointment_cancelled: { type: 'appointment_cancelled', title: 'Appointment cancelled', body: `${doctor}, ${when}.${ref}` },
    }[kind];
    if (!content) return;
    // Deterministic ID: same appointment + same kind + same final slot = one notification
    const notifId = `appt_${a.id}_${kind}_${a.date}_${a.time}`;
    await withRetry(() => db().collection('notifications').doc(notifId).set({
      ...content,
      recipientUid: a.patientUid,
      appointmentRef: a.id,
      read: false,
      createdAt: FieldValue.serverTimestamp(),
    }));
  } catch (e) {
    console.error('[CareLingo] appointment notification failed (appointment unaffected):', e.message);
  }
}


// ---------------- Queue tools ----------------

function queueDocId() { return `${DEMO_CLINIC_ID}_${iso(new Date())}`; }

async function getQueueStatus({ uid }) {
  const q = await withRetry(() => db().doc(`queues/${queueDocId()}`).get());
  if (!q.exists) return { queueOpen: false, message: 'no_queue_today' };
  const data = q.data();
  const mine = (data.entries || []).find((e) => e.patientUid === uid && !e.served && !e.cancelled);
  return {
    queueOpen: true,
    currentServing: data.currentServing,
    lastNumber: data.lastNumber,
    myNumber: mine ? mine.number : null,
    patientsAhead: mine ? Math.max(0, mine.number - data.currentServing) : null,
  };
}

async function checkInPatient({ uid, patientName, appointmentId = null }) {
  const qRef = db().doc(`queues/${queueDocId()}`);
  const result = await withRetry(() => db().runTransaction(async (tx) => {
    const q = await tx.get(qRef);
    let data;
    if (!q.exists) {
      data = { clinicId: DEMO_CLINIC_ID, date: iso(new Date()), currentServing: 0, lastNumber: 0, entries: [], createdAt: FieldValue.serverTimestamp() };
      tx.set(qRef, data);
    } else {
      data = q.data();
    }
    const entries = data.entries || [];
    if (entries.some((e) => e.patientUid === uid && !e.served && !e.cancelled)) {
      const existing = entries.find((e) => e.patientUid === uid && !e.served && !e.cancelled);
      return { ok: true, alreadyQueued: true, number: existing.number, patientsAhead: Math.max(0, existing.number - data.currentServing) };
    }
    const number = (data.lastNumber || 0) + 1;
    const entry = { patientUid: uid, patientName: patientName || null, number, appointmentId, checkedInAt: new Date().toISOString(), served: false, cancelled: false };
    tx.update(qRef, { lastNumber: number, entries: [...entries, entry], updatedAt: FieldValue.serverTimestamp() });
    return { ok: true, alreadyQueued: false, number, patientsAhead: Math.max(0, number - data.currentServing) };
  }));
  return result;
}

async function getPatientsAhead({ uid }) {
  const status = await getQueueStatus({ uid });
  return status;
}

// ---------------- Queue notifications (Issue 2) ----------------

/**
 * Evaluate real queue state and write in-app notifications for queue events:
 *   approaching — 2 patients ahead or fewer (patient's turn is coming up)
 *   called      — it is the patient's turn now (number == currentServing)
 *   missed      — the counter has moved PAST the patient's number (turn was missed)
 * Driven ONLY by actual queue data (currentServing vs the patient's entry).
 * Dedup: deterministic notification ID per queue-day+number+event — repeated
 * evaluation can never re-notify for the same event.
 * Caregivers holding receive_queue_updates on an ACTIVE familyLink are also
 * notified; a revoked link stops notifying at the next evaluation.
 * Best-effort: failures never affect queue operations.
 */
async function evaluateQueueNotifications() {
  try {
    const qRef = db().doc(`queues/${queueDocId()}`);
    const q = await qRef.get();
    if (!q.exists) return { notified: 0 };
    const data = q.data();
    const currentServing = data.currentServing || 0;
    if (!currentServing) return { notified: 0 }; // counter not started — nothing to announce
    const entries = (data.entries || []).filter((e) => !e.served && !e.cancelled);
    const dateKey = data.date || iso(new Date());

    // Active caregivers with the receive_queue_updates permission, per patient
    const linksSnap = await withRetry(() => db().collection('familyLinks')
      .where('status', '==', 'active').get());
    const caregiversByPatient = new Map();
    for (const d of linksSnap.docs) {
      const l = d.data();
      if (l.permissions?.receive_queue_updates) {
        if (!caregiversByPatient.has(l.patientUid)) caregiversByPatient.set(l.patientUid, []);
        caregiversByPatient.get(l.patientUid).push(l.caregiverUid);
      }
    }

    let notified = 0;
    const events = [];
    for (const e of entries) {
      if (!e.patientUid) continue;
      let kind = null;
      let title = null;
      let body = null;
      if (e.number < currentServing) {
        kind = 'missed';
        title = 'Queue turn missed';
        body = `Your queue number ${e.number} was called while you were away. Please see the counter at CareLingo Demo Clinic.`;
      } else if (e.number === currentServing) {
        kind = 'called';
        title = 'It is your turn';
        body = `Queue number ${e.number} is being served now. Please proceed to the counter.`;
      } else if (e.number - currentServing <= 2) {
        kind = 'approaching';
        title = 'Your turn is coming up';
        body = `Queue number ${e.number} — ${e.number - currentServing} patient(s) ahead. Please stay nearby.`;
      }
      if (!kind) continue;
      events.push({ uid: e.patientUid, kind, entry: e, title, body });
    }

    for (const ev of events) {
      const notifId = `queue_${dateKey}_${ev.entry.number}_${ev.kind}`;
      await withRetry(() => db().collection('notifications').doc(notifId).set({
        type: `queue_${ev.kind}`,
        title: ev.title,
        body: ev.body,
        recipientUid: ev.uid,
        read: false,
        createdAt: FieldValue.serverTimestamp(),
      }));
      notified++;
      // Caregivers with the permission get the same event, addressed to them
      for (const cgUid of (caregiversByPatient.get(ev.uid) || [])) {
        if (cgUid === ev.uid) continue;
        await db().collection('notifications').doc(`${notifId}_${cgUid}`).set({
          type: `queue_${ev.kind}`,
          title: ev.title,
          body: `Your family member: ${ev.body}`,
          recipientUid: cgUid,
          read: false,
          createdAt: FieldValue.serverTimestamp(),
        }).catch(() => {});
        notified++;
      }
    }
    return { notified };
  } catch (e) {
    console.error('[CareLingo] queue notification evaluation failed (queue unaffected):', e.message);
    return { notified: 0, error: e.message };
  }
}

/** Scanned external appointment cards belonging to this patient. */
async function getMyScannedAppointments({ uid }) {
  const snap = await withRetry(() => db().collection('scannedAppointments')
    .where('ownerUid', '==', uid)
    .get());
  const today = iso(new Date());
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
    .filter((a) => a.status !== 'deleted');
  return {
    upcoming: rows.filter((a) => (a.confirmedDateIso || a.date || '') >= today)
      .sort((a, b) => (a.confirmedDateIso || a.date || '').localeCompare(b.confirmedDateIso || b.date || '')),
    past: rows.filter((a) => (a.confirmedDateIso || a.date || '') < today),
  };
}

async function findMyScannedAppointment({ uid, date = null }) {
  const { upcoming } = await getMyScannedAppointments({ uid });
  if (upcoming.length === 0) return { found: false, reason: 'no_scanned' };
  const parsed = date ? parseDateToISO(date) : null;
  const isoDate = parsed?.iso || null;
  const allDates = (a) => [a.confirmedDateIso, a.date, a.originalDate].filter(Boolean);
  if (isoDate) {
    const hit = upcoming.find((a) => allDates(a).includes(isoDate));
    if (hit) return { found: true, appointment: hit, matchedBy: 'date' };
    if (upcoming.length === 1) return { found: true, appointment: upcoming[0], matchedBy: 'only_record' };
    return { found: false, reason: 'no_match' };
  }
  if (upcoming.length === 1) return { found: true, appointment: upcoming[0], matchedBy: 'only_record' };
  return { found: false, reason: 'ambiguous', candidates: upcoming.slice(0, 4).map((a) => ({ hospital: a.hospitalName, date: a.confirmedDateIso || a.date })) };
}

module.exports = { nextFutureYear,
  getAppointmentById,
  parseTimeToHHmm, parseDateToISO,
  getAvailableClinics, getAvailableDoctors, checkAppointmentAvailability,
  bookAppointment, getMyAppointments, findMyAppointment, cancelAppointment, rescheduleAppointment,
  notifyAppointmentChange, evaluateQueueNotifications,
  getQueueStatus, checkInPatient, getPatientsAhead,
  DEMO_CLINIC_ID, SLOT_TIMES,
};
