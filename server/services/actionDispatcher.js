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
const clinicTools = require('./clinicAssistanceTools');
const { DEMO_CLINIC_ID } = tools;

const DEMO_CLINIC_NAME = 'CareLingo Demo Clinic (KL)';

/**
 * Execute an AI-recognised action.
 * @param {object} p { uid, patientName, intent, entities, confirm, language }
 * @returns {object} { action: tool result } | { action: 'needs_confirmation', booking } | null (no tool for this intent)
 */
async function dispatch({ uid, patientName, intent, entities, confirm }) {
  const date = entities?.date;
  // An exact stated time ALWAYS wins — a period preference only fills in when the
  // patient gave no clock time. Substituting "6 AM" with 10:00 because the model also
  // tagged "morning" silently rewrites the patient's request.
  const statedExact = entities?.time ? tools.parseTimeToHHmm(entities.time) : null;
  const time = statedExact
    || (entities?.timePreference === 'morning' ? null // handled by the preference-only branch below
      : entities?.timePreference === 'afternoon' ? null
        : entities?.time); // raw time string from the model

  switch (intent) {
    case 'get_clinics':
      return { action: 'clinic_list', clinics: await tools.getAvailableClinics() };

    case 'get_doctors':
      return { action: 'doctor_list', doctors: await tools.getAvailableDoctors(DEMO_CLINIC_ID) };

    case 'check_availability':
    case 'book_appointment': {
      // A time PREFERENCE without an exact time ("Friday morning") must not silently
      // pick a slot — present the real available options in that period instead.
      const exactTime = tools.parseTimeToHHmm(time || '');
      if (!exactTime && entities?.timePreference && entities?.date) {
        const av = await tools.checkAppointmentAvailability({ date: entities.date, doctorId: null });
        const inPeriod = (t) => entities.timePreference === 'morning' ? t < '12:00' : t >= '12:00';
        const periodSlots = (av.slotTimes || []).filter(inPeriod);
        if (av.reason !== 'clinic_closed' && periodSlots.length > 0) {
          return {
            action: 'confirm_booking',
            booking: {
              clinic: DEMO_CLINIC_NAME,
              date: av.date,
              time: null, // no exact time yet
              available: null, // null = awaiting the patient's slot choice
              periodOptions: periodSlots,
              period: entities.timePreference,
              alternatives: [],
              doctors: av.doctors || [],
              timeNotOffered: false,
            },
          };
        }
        // Clinic closed or no slots in that period → fall through with the closed info
        if (av.reason === 'clinic_closed') {
          return { action: 'error', code: 'clinic_closed', alternatives: av.alternatives || [] };
        }
      }
      // General availability inquiry without a date ("what day can I meet doctor?"):
      // scan forward and present real available dates instead of an error.
      if (!date) {
        const found = [];
        const todayD = new Date();
        for (let off = 0; off <= 14 && found.length < 3; off++) {
          const d = new Date(todayD); d.setDate(d.getDate() + off);
          const pad = (n) => String(n).padStart(2, '0');
          const iso = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
          const av = await tools.checkAppointmentAvailability({ date: iso }).catch(() => null);
          if (av && av.available && (av.doctors || []).length) {
            found.push({ date: iso, doctor: av.doctors[0].name, times: (av.slotTimes || []).slice(0, 3) });
          }
        }
        if (found.length) {
          return { action: 'availability_dates', dates: found };
        }
        return { action: 'error', code: 'no_availability' };
      }
      const availability = await tools.checkAppointmentAvailability({ date, time });
      if (availability.error === 'invalid_date') {
        return { action: 'error', code: 'invalid_date' };
      }
      if (availability.error === 'past_date') {
        return { action: 'error', code: 'past_date' };
      }
      if (availability.error === 'year_unclear') {
        // Never silently change an explicitly stated past year — surface the clarification.
        // (Falling through here produced a proposal card with an undefined date.)
        return { action: 'error', code: 'year_unclear', statedYear: availability.statedYear };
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
      // Multi-step path: find appointment → resolve replacement slot → check availability.
      // All read steps run automatically in this turn; only the actual write waits for
      // confirmation (nonce-protected).
      const orch = require('./agenticOrchestrator');
      if (entities?.appointmentId) {
        const target = await tools.getAppointmentById(uid, entities.appointmentId);
        // Stale id (appointment deleted/moved on) → fall back to date matching instead
        // of erroring, so a mid-task context change doesn't dead-end the conversation.
        if (target && target.status === 'confirmed') {
          return await orch.runRescheduleById({ uid, target, entities, confirm, tools, time });
        }
      }
      const trace = new orch.StepTrace();
      return await orch.runReschedule({ uid, entities: { ...entities, appointmentId: null }, confirm, trace });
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
    case 'request_human_handover': {
      const clinic = await clinicTools.getClinicContactSettings();
      const avail = await clinicTools.getStaffAvailabilitySummary();
      return { action: 'human_handover', clinicName: clinic.clinicName, phone: clinic.phone, hours: clinic.hours, staffAvailable: avail.available };
    }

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
        requestId: r.id,
        familyCount: names.length,
        familyNames: names.slice(0, 3),
      };
    }

    case 'read_family_replies': {
      // Read the latest caregiver replies across the patient's active requests
      const requests = await fb.getAssistanceRequests({ uid, role: 'patient' });
      const active = requests.filter((r) => !['completed', 'cancelled'].includes(r.status));
      const withReplies = [];
      for (const r of active) {
        const m = await fb.getMessages({ uid, requestId: r.id }).catch(() => null);
        if (m?.ok) {
          const last = [...m.messages].reverse().find((x) => !x.mine);
          if (last) withReplies.push({ requestId: r.id, type: r.type, from: last.senderName || 'Family', text: last.text, unread: m.unread });
        }
      }
      return { action: 'family_replies', replies: withReplies.slice(0, 3) };
    }

    case 'send_family_message': {
      // "Tell my brother that Monday morning is fine" — entities.recipientName + message
      const requests = await fb.getAssistanceRequests({ uid, role: 'patient' });
      const active = requests.filter((r) => !['completed', 'cancelled'].includes(r.status));
      const want = String(entities?.recipientName || '').toLowerCase();
      let target = null;
      for (const r of active) {
        const m = await fb.getMessages({ uid, requestId: r.id }).catch(() => null);
        if (!m?.ok) continue;
        // match by recipient name mentioned in the thread or request
        const names = (m.messages || []).map((x) => (x.senderName || '').toLowerCase());
        const related = want ? (r.patientName || '').toLowerCase().includes(want) || names.some((n) => n.includes(want)) : true;
        if (related) { target = r; break; }
      }
      if (!target) {
        target = active[0] || null;
        if (!target) return { action: 'error', code: 'no_active_request' };
      }
      const text = entities?.messageText ? String(entities.messageText).slice(0, 400) : null;
      if (!text) return { action: 'error', code: 'missing_message' };
      const sent = await fb.sendMessage({ uid, requestId: target.id, text, language: entities?.language || null });
      if (!sent.ok) return { action: 'error', code: sent.error };
      return { action: 'family_message_sent', requestId: target.id, preview: text.slice(0, 80) };
    }

    case 'grant_family_permission': {
      // "Allow my brother to book this appointment for me" — needs explicit confirmation;
      // the dispatcher only executes when confirm=true (nonce flow protects the grant).
      const requests = await fb.getAssistanceRequests({ uid, role: 'patient' });
      const active = requests.filter((r) => !['completed', 'cancelled'].includes(r.status));
      if (active.length === 0) return { action: 'error', code: 'no_active_request' };
      const want = String(entities?.recipientName || '').toLowerCase();
      let target = active[0];
      if (want) {
        for (const r of active) {
          if ((r.patientName || '').toLowerCase().includes(want)) { target = r; break; }
        }
      }
      const operation = ['book_appointment', 'reschedule_appointment', 'cancel_appointment', 'view_appointments', 'view_queue', 'view_scanned_appointments'].includes(entities?.permissionOperation)
        ? entities.permissionOperation : 'book_appointment';
      if (!confirm) {
        return { action: 'confirm_grant_permission', requestId: target.id, operation, recipient: want || target.patientName || 'family member' };
      }
      const g = await fb.grantTemporaryPermission({ uid, requestId: target.id, caregiverUid: target.recipients?.[0], operation });
      if (!g.ok) return { action: 'error', code: g.error };
      return { action: 'family_permission_granted', operation, requestId: target.id };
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
