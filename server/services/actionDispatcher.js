/**
 * Action dispatcher — executes AI-recognised actions against appointmentTools.
 * Architecture: ILMU returns a structured intent; this dispatcher validates the
 * arguments and runs the corresponding server-side tool with the authenticated
 * patient's uid. The AI never talks to Firestore directly.
 *
 * The conversational booking loop works in stages:
 *   intent book_appointment with date+time → availability check →
 *   { action: 'confirm_booking', booking } payload → patient says "yes" →
 *   confirm flag detected → bookAppointment executes → real confirmation returned.
 */
const tools = require('./appointmentTools');
const fb = require('./familyBridgeTools');
const { DEMO_CLINIC_ID } = tools;

const DEMO_CLINIC_NAME = 'CareLingo Demo Clinic (KL)';

/**
 * Execute an AI-recognised action.
 * @param {object} p { uid, patientName, intent, entities, confirm, language }
 * @returns {object} { action: tool result } | { action: 'needs_confirmation', booking } | null (no tool for this intent)
 */
async function dispatch({ uid, patientName, intent, entities, confirm }) {
  const date = entities?.date;
  const time = entities?.timePreference === 'morning' ? '10:00'
    : entities?.timePreference === 'afternoon' ? '14:00'
    : entities?.time; // raw time string from the model

  switch (intent) {
    case 'get_clinics':
      return { action: 'clinic_list', clinics: await tools.getAvailableClinics() };

    case 'get_doctors':
      return { action: 'doctor_list', doctors: await tools.getAvailableDoctors(DEMO_CLINIC_ID) };

    case 'check_availability':
    case 'book_appointment': {
      const availability = await tools.checkAppointmentAvailability({ date, time });
      if (availability.error === 'invalid_date') {
        return { action: 'error', code: 'invalid_date' };
      }
      if (availability.error === 'past_date') {
        return { action: 'error', code: 'past_date' };
      }
      // Stage 1: proposal — needs explicit patient confirmation before writing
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
        },
      };
    }

    case 'confirm_booking_execute': {
      // Patient said yes — execute the booking now
      const b = entities?.booking || {};
      const result = await tools.bookAppointment({
        uid, patientName, date: b.date, time: b.time,
        doctorId: b.doctors?.[0]?.id || null,
      });
      if (!result.ok) {
        if (result.error === 'slot_taken') {
          return { action: 'error', code: 'slot_taken', alternatives: result.alternatives || [] };
        }
        return { action: 'error', code: result.error || 'booking_failed' };
      }
      const a = result.appointment;
      return {
        action: 'booking_confirmed',
        appointment: {
          reference: a.reference,
          clinic: DEMO_CLINIC_NAME,
          doctor: a.doctorName,
          department: a.department,
          date: a.date,
          time: a.time,
        },
      };
    }

    case 'get_my_appointments': {
      const mine = await tools.getMyAppointments({ uid });
      return { action: 'my_appointments', ...mine };
    }

    case 'cancel_appointment': {
      const t = await tools.findMyAppointment({ uid, date, time });
      if (!t.found) {
        return {
          action: 'error', code: t.reason === 'ambiguous' ? 'ambiguous_appointment' : 'no_appointment',
          candidates: t.candidates || [], requestedDate: t.requestedDate || null,
        };
      }
      const target = t.appointment;
      if (!confirm) {
        return {
          action: 'confirm_cancel',
          appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time, doctor: target.doctorName },
          matchedBy: t.matchedBy,
        };
      }
      return await executeCancel(uid, target);
    }

    case 'cancel_appointment_confirmed': {
      // Confirmed variant: entities.appointmentId binds the exact doc (set at proposal time)
      if (entities?.appointmentId) {
        const target = await tools.getAppointmentById(uid, entities.appointmentId);
        if (!target || target.status !== 'confirmed') {
          return { action: 'error', code: target ? 'not_confirmable' : 'no_appointment' };
        }
        return await executeCancel(uid, target);
      }
      const t = await tools.findMyAppointment({ uid, date, time });
      if (!t.found) {
        return { action: 'error', code: t.reason === 'ambiguous' ? 'ambiguous_appointment' : 'no_appointment', candidates: t.candidates || [] };
      }
      return await executeCancel(uid, t.appointment);
    }

    case 'reschedule_appointment':
    case 'reschedule_appointment_confirmed': {
      // Confirmed variant: entities.appointmentId binds the exact doc (set at proposal time).
      // Otherwise: the patient's stated date identifies WHICH appointment to change — try
      // current/original/history dates, then fall back to the single upcoming appointment.
      const t = entities?.appointmentId
        ? { found: true, appointment: { ...(await tools.getAppointmentById(uid, entities.appointmentId) || {}), id: entities.appointmentId } }
        : await tools.findMyAppointment({ uid, date: entities?.date || null });
      if (!t.found || !t.appointment || !t.appointment.id) {
        // Ambiguity fallback: exactly one upcoming appointment → use it
        const mine = await tools.getMyAppointments({ uid });
        if (mine.upcoming.length === 1) {
          t.found = true;
          t.appointment = mine.upcoming[0];
          t.matchedBy = 'only_appointment';
        } else {
          return { action: 'error', code: t.reason === 'ambiguous' ? 'ambiguous_appointment' : 'no_appointment', candidates: t.candidates || [] };
        }
      }
      const target = t.appointment;
      const isoDate = tools.parseDateToISO(date)?.iso || null;
      if (!isoDate || !tools.parseTimeToHHmm(time || '')) {
        return { action: 'confirm_reschedule_pending', appointment: { reference: target.reference, date: target.date, time: target.time }, missing: ['date', 'time'] };
      }
      if (!confirm) {
        return { action: 'confirm_reschedule', appointment: { id: target.id, reference: target.reference, date: target.date, time: target.time }, newDate: isoDate, newTime: tools.parseTimeToHHmm(time) };
      }
      const result = await tools.rescheduleAppointment({ uid, appointmentId: target.id, date: isoDate, time });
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

    case 'check_appointments': {
      const mine = await tools.getMyAppointments({ uid });
      return { action: 'my_appointments', ...mine };
    }

    case 'get_scanned_appointments':
      return { action: 'scanned_list', scanned: await tools.getMyScannedAppointments({ uid }) };

    case 'read_scanned_appointment': {
      const t = await tools.findMyScannedAppointment({ uid, date: entities?.date });
      if (!t.found) return { action: 'error', code: t.reason === 'ambiguous' ? 'ambiguous_scanned' : 'no_scanned' };
      return { action: 'scanned_read', scanned: t.appointment, matchedBy: t.matchedBy };
    }

    case 'next_hospital_appointment': {
      const s = await tools.getMyScannedAppointments({ uid });
      const next = s.upcoming[0] || null;
      return { action: 'scanned_read', scanned: next, matchedBy: next ? 'next' : 'none' };
    }

    case 'check_queue':
      return { action: 'queue_status', queue: await tools.getQueueStatus({ uid }) };

    case 'check_in': {
      const q = await tools.getQueueStatus({ uid });
      if (q.myNumber) return { action: 'queue_status', queue: q };
      const result = await tools.checkInPatient({ uid, patientName });
      return { action: 'checked_in', queue: { number: result.number, patientsAhead: result.patientsAhead, alreadyQueued: result.alreadyQueued } };
    }

    case 'patients_ahead':
      return { action: 'queue_status', queue: await tools.getPatientsAhead({ uid }) };

    // ---- Family Bridge (patient voice interface) ----
    case 'get_family_members': {
      const links = await fb.getFamilyLinksForPatient({ uid });
      const active = links.filter((l) => l.status === 'active');
      return { action: 'family_list', family: active.map((l) => ({ name: l.caregiverName, relationship: l.relationship, permissions: Object.keys(l.permissions || {}).filter((k) => l.permissions[k]) })), pendingCount: links.filter((l) => l.status === 'pending').length };
    }

    case 'family_assistance': {
      // Patient asks the AI to send a help request to their family
      const type = ['book_appointment', 'understand_card', 'manage_visit', 'transportation', 'contact_me'].includes(entities?.assistanceType)
        ? entities.assistanceType
        : 'other';
      const r = await fb.createAssistanceRequest({ uid, type, message: null });
      if (!r.ok) return { action: 'error', code: r.error };
      const links = await fb.getFamilyLinksForPatient({ uid });
      const names = links.filter((l) => l.status === 'active').map((l) => l.caregiverName).filter(Boolean);
      return {
        action: 'family_assistance_sent',
        assistanceType: type,
        familyCount: names.length,
        familyNames: names.slice(0, 3),
      };
    }

    default:
      return null; // no tool for this intent
  }
}

async function executeCancel(uid, target) {
  try {
    const result = await tools.cancelAppointment({ uid, appointmentId: target.id });
    return { action: 'cancel_done', appointment: { reference: target.reference, date: target.date, time: target.time } };
  } catch (err) {
    if (err.message === 'forbidden') return { action: 'error', code: 'forbidden' };
    return { action: 'error', code: err.message };
  }
}

module.exports = { dispatch, DEMO_CLINIC_NAME };
