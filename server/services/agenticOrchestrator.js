/**
 * Agentic orchestrator — bounded multi-step tool execution for one user turn.
 *
 * The original dispatcher executed exactly ONE tool per user message. When a task
 * needed several reads (find appointment → check availability) the model ended its
 * reply with "let me check…" and nothing executed until the patient spoke again.
 *
 * This orchestrator chains a bounded sequence of steps within a single request:
 *   resolve task → retrieve records (read tools) → evaluate → propose / clarify /
 *   execute-on-confirm → verify → respond.
 *
 * SECURITY: identical to the single-step dispatcher — every step calls the same
 * allowlisted, ownership-checked tools with the authenticated uid. The loop is
 * bounded (maxSteps) and cannot perform any write without an explicit patient
 * confirmation consumed through the nonce-protected pending-store.
 */
const tools = require('./appointmentTools');
const fb = require('./familyBridgeTools');
const pendingStore = require('./pendingActions');
const { DEMO_CLINIC_NAME } = require('./actionDispatcher');

const MAX_STEPS = 6;

class StepTrace {
  constructor() { this.steps = []; }
  add(tool, detail) { this.steps.push({ tool, detail }); if (this.steps.length >= MAX_STEPS + 1) throw new Error('step_limit'); }
  get count() { return this.steps.length; }
}

/**
 * Build the first reply for a reschedule when the patient stated the EXISTING
 * appointment's date ("reschedule my appointment on dec 16 at 10am") — the date
 * identifies the appointment, not the replacement. We retrieve the real record
 * and ask for the new date/time instead of treating it as the replacement.
 */
function rescheduleExistingFound(trace, appt) {
  trace.add('find_my_appointment', { reference: appt.reference, date: appt.date, time: appt.time });
  return {
    action: 'my_appointments',
    upcoming: [appt],
    rescheduleAsk: true,
    reply: null, // caller builds the deterministic question
    needsClarification: true,
    missing: ['new_date', 'new_time'],
    foundAppointment: appt,
  };
}

/** Which day is "friday"? Resolve weekday words against the CURRENT Malaysian date. */
function resolveWeekday(word) {
  const days = { sunday: 0, sun: 0, monday: 1, mon: 1, tuesday: 2, tue: 2, wednesday: 3, wed: 3, thursday: 4, thu: 4, friday: 5, fri: 5, saturday: 6, sat: 6 };
  const target = days[String(word || '').toLowerCase()];
  if (target === undefined) return null;
  const d = new Date();
  const delta = (target - d.getDay() + 7) % 7 || 7; // next occurrence, never today
  d.setDate(d.getDate() + delta);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Multi-step execution for a reschedule request.
 * Steps: (1) find the target appointment — by id, by stated date, or the only one;
 * (2) resolve the replacement date (weekday words included) and time;
 * (3) check availability of the replacement slot;
 * (4) propose (pending nonce) or ask for what is missing — never a dead-end.
 */
async function runReschedule({ uid, entities, confirm, trace }) {
  // STEP 1 — find the appointment to move
  let target = null;
  if (entities?.appointmentId) {
    target = await tools.getAppointmentById(uid, entities.appointmentId);
    if (target) trace.add('get_appointment', { reference: target.reference });
  }
  if (!target) {
    const t = await tools.findMyAppointment({ uid, date: entities?.date || null });
    if (t.found) {
      target = t.appointment;
      trace.add('find_my_appointment', { matchedBy: t.matchedBy, reference: target.reference });
    }
  }
  if (!target) {
    const mine = await tools.getMyAppointments({ uid });
    trace.add('list_appointments', { upcoming: mine.upcoming.length });
    if (mine.upcoming.length === 1) target = mine.upcoming[0];
    else if (mine.upcoming.length > 1) {
      return {
        action: 'my_appointments',
        upcoming: mine.upcoming.slice(0, 4),
        rescheduleAsk: true,
        needsClarification: true,
        missing: ['which_appointment'],
      };
    }
  }
  if (!target) {
    return { action: 'error', code: 'no_appointment' };
  }

  // STEP 2 — resolve the REPLACEMENT date/time.
  // If the patient stated the appointment's own date/time and nothing else, treat the
  // stated date as the IDENTIFIER (ask for the replacement) — never silently reuse it.
  const statedIso = entities?.date ? tools.parseDateToISO(entities.date)?.iso : null;
  const statedTime = entities?.time ? tools.parseTimeToHHmm(entities.time) : null;
  const weekdayIso = entities?.weekday ? resolveWeekday(entities.weekday) : null;
  // The replacement date may arrive with an LLM-invented past year (e.g. "December 24"
  // → 2024-12-24). When the appointment is already bound by id (task context), re-interpret
  // the stated month/day into the current or next valid year instead of treating it as an
  // identifier — the target is unambiguous, so nothing is silently substituted.
  let statedFixed = statedIso;
  if (statedIso && statedIso < new Date().toISOString().slice(0, 10) && entities?.appointmentId) {
    const md = statedIso.slice(5); // MM-DD
    let year = new Date().getFullYear();
    let candidate = `${year}-${md}`;
    if (candidate < todayIso()) candidate = `${year + 1}-${md}`;
    statedFixed = candidate;
  }
  const todayIso = () => new Date().toISOString().slice(0, 10);
  // A stated date marks a replacement ONLY when it differs from the current one AND is a
  // future date — a past stated date (or the current date itself) IDENTIFIES the
  // appointment, never silently becomes the replacement.
  const replacementStated = weekdayIso || (statedFixed && statedFixed !== target.date && statedFixed >= todayIso());
  const newDate = weekdayIso || (replacementStated ? statedFixed : null);
  // Explicit stated time wins. A time PREFERENCE (morning/afternoon) never silently picks
  // a slot — the caller presents the real available options instead.
  const newTime = replacementStated
    ? (statedTime || null)
    : (statedTime && statedTime !== target.time ? statedTime : null);
  const timePreference = entities?.timePreference || null;

  if (!newDate || !newTime) {
    // The stated date matched the existing appointment → it identified it, not replaced it.
    // OR: a date+preference was given but no exact time — check what's actually free in
    // that period and PRESENT the options instead of choosing one silently.
    trace.add('evaluate', { askedFor: 'replacement_slot' });
    let periodOptions = null;
    if (newDate && timePreference) {
      // Query with a representative time inside the period so the availability tool
      // returns alternatives FROM that period onwards, then keep only the period's slots.
      const probe = timePreference === 'morning' ? '09:00' : '12:00';
      const av = await tools.checkAppointmentAvailability({ date: newDate, time: probe, doctorId: target.doctorId });
      trace.add('check_availability', { date: av.date, requestedTime: av.requestedTime, reason: av.reason });
      const inPeriod = (t) => timePreference === 'morning' ? t < '12:00' : t >= '12:00';
      periodOptions = (av.slotTimes || []).filter(inPeriod);
      if (av.reason === 'clinic_closed') periodOptions = [];
    }
    return {
      action: 'my_appointments',
      upcoming: [target],
      rescheduleAsk: true,
      foundAppointment: target,
      slotOptions: periodOptions, // real available times in the requested period
      slotDate: newDate,
      slotPeriod: timePreference,
      needsClarification: true,
      missing: [!newDate ? 'new_date' : 'new_time'],
    };
  }

  // STEP 3 — check the replacement slot's availability (automatic read tool)
  const availability = await tools.checkAppointmentAvailability({ date: newDate, time: newTime, doctorId: target.doctorId });
  trace.add('check_availability', { date: availability.date, requestedTime: availability.requestedTime, available: availability.available, reason: availability.reason });

  // Clinic closed → next open days (already returned in alternatives)
  if (availability.reason === 'clinic_closed') {
    return {
      action: 'confirm_reschedule',
      appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time },
      newDate: newDate, newTime,
      closed: true,
      alternatives: availability.alternatives || [],
      available: false,
    };
  }
  if (availability.available) {
    return {
      action: 'confirm_reschedule',
      appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time },
      newDate: availability.date, newTime,
      available: true,
    };
  }
  // Slot taken → propose with real alternatives so the patient can pick one
  return {
    action: 'confirm_reschedule',
    appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time },
    newDate: newDate, newTime,
    available: false,
    alternatives: availability.slotTimes || [],
    timeNotOffered: Boolean(availability.timeNotOffered),
  };
}

/**
 * Multi-step booking: availability check already happens in dispatch; this wrapper
 * adds the alternatives/closed-day enrichment (same as reschedule) so the reply never
 * dead-ends with just "unavailable".
 */
async function runBooking({ uid, entities, confirm, trace }) {
  const date = entities?.timePreference === 'morning' ? '10:00' : entities?.timePreference === 'afternoon' ? '14:00' : entities?.time;
  const availability = await tools.checkAppointmentAvailability({ date: entities?.date, time: date });
  trace.add('check_availability', { date: availability.date, available: availability.available, reason: availability.reason });
  if (availability.error === 'invalid_date') return { action: 'error', code: 'invalid_date' };
  if (availability.error === 'past_date') return { action: 'error', code: 'past_date' };
  return {
    action: 'confirm_booking',
    booking: {
      clinic: DEMO_CLINIC_NAME,
      date: availability.date,
      time: availability.requestedTime || null,
      available: availability.available === true,
      alternatives: availability.slotTimes || [],
      doctors: availability.doctors || [],
      timeNotOffered: Boolean(availability.timeNotOffered),
      closed: availability.reason === 'clinic_closed',
      closedAlternatives: availability.reason === 'clinic_closed' ? (availability.alternatives || []) : [],
    },
  };
}

module.exports = { runReschedule, runBooking, runRescheduleById, rescheduleExistingFound, resolveWeekday, StepTrace, MAX_STEPS };

/**
 * Execute-on-confirm path: the appointment is already bound by id (entities.appointmentId
 * set at proposal time). Availability is checked BEFORE staging; the actual transaction
 * runs only when confirm=true with a valid nonce.
 */
async function runRescheduleById({ uid, target, entities, confirm, tools, time }) {
  const parsed = tools.parseDateToISO(entities?.date);
  let isoDate = parsed?.iso || null;
  // Re-interpret an LLM-invented past year into the current/next year — the target
  // appointment is already bound by id, so nothing is silently substituted.
  const todayStr = new Date().toISOString().slice(0, 10);
  if (isoDate && isoDate < todayStr) {
    const md = isoDate.slice(5);
    let year = new Date().getFullYear();
    let candidate = `${year}-${md}`;
    if (candidate < todayStr) candidate = `${year + 1}-${md}`;
    isoDate = candidate;
  }
  const newTime = tools.parseTimeToHHmm(entities?.time || '') || null;
  if (!isoDate) {
    return { action: 'confirm_reschedule_pending', appointment: { reference: target.reference, date: target.date, time: target.time }, missing: ['date'] };
  }
  if (!newTime) {
    // Preference-only (morning/afternoon) with no exact time: present the real free
    // options in that period instead of silently picking 10:00/14:00.
    if (entities?.timePreference) {
      const probe = entities.timePreference === 'morning' ? '09:00' : '12:00';
      const av = await tools.checkAppointmentAvailability({ date: isoDate, time: probe, doctorId: target.doctorId });
      const inPeriod = (t) => entities.timePreference === 'morning' ? t < '12:00' : t >= '12:00';
      const options = (av.slotTimes || []).filter(inPeriod);
      return {
        action: 'my_appointments',
        upcoming: [target],
        rescheduleAsk: true,
        foundAppointment: target,
        slotOptions: av.reason === 'clinic_closed' ? [] : options,
        slotDate: isoDate,
        slotPeriod: entities.timePreference,
        needsClarification: true,
        missing: ['new_time'],
      };
    }
    return { action: 'confirm_reschedule_pending', appointment: { reference: target.reference, date: target.date, time: target.time }, missing: ['time'] };
  }
  if (!confirm) {
    const availability = await tools.checkAppointmentAvailability({ date: isoDate, time: newTime, doctorId: target.doctorId });
    if (availability.reason === 'clinic_closed') {
      return { action: 'confirm_reschedule', appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time }, newDate: isoDate, newTime, closed: true, alternatives: availability.alternatives || [], available: false };
    }
    if (!availability.available) {
      return { action: 'confirm_reschedule', appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time }, newDate: isoDate, newTime, available: false, alternatives: availability.slotTimes || [], timeNotOffered: Boolean(availability.timeNotOffered) };
    }
    return { action: 'confirm_reschedule', appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time }, newDate: isoDate, newTime, available: true };
  }
  const result = await tools.rescheduleAppointment({ uid, appointmentId: target.id, date: isoDate, time: newTime });
  if (!result.ok) {
    if (result.error === 'slot_taken') return { action: 'error', code: 'slot_taken', alternatives: result.alternatives || [] };
    return { action: 'error', code: result.error };
  }
  return {
    action: 'reschedule_done',
    appointment: {
      reference: result.appointment.reference,
      date: result.appointment.date,
      time: result.appointment.time,
      doctor: result.appointment.doctorName,
      previousDate: result.appointment.previousDate,
      originalDate: result.appointment.originalDate,
    },
  };
}
