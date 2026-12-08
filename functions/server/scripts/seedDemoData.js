/**
 * Seeds clearly-labelled FICTIONAL demonstration data:
 *   clinics/doctors/appointmentSlots/hospitalMaps/navigationLocations (+ demo queue)
 *
 * Usage: node server/scripts/seedDemoData.js
 * Safe to re-run (fixed document IDs, merge:true).
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
if (!process.env.FIREBASE_SERVICE_ACCOUNT_PATH) {
  process.env.FIREBASE_SERVICE_ACCOUNT_PATH = path.join(__dirname, '..', '..', 'serviceAccountKey.json');
}

const { initAdmin, getFirestore } = require('../firebaseAdmin');
const { FieldValue } = require('firebase-admin/firestore');

const DEMO_FLAG = { isDemoData: true, note: 'Fictional demonstration data — not a real clinic' };

async function main() {
  if (!initAdmin()) {
    console.error('Set FIREBASE_SERVICE_ACCOUNT_PATH in .env first.');
    process.exit(1);
  }
  const db = getFirestore();
  const ts = FieldValue.serverTimestamp();

  const clinicId = 'demo-clinic-kl';
  await db.doc(`clinics/${clinicId}`).set({
    name: 'CareLingo Demo Clinic (KL)',
    address: '123 Jalan Sejahtera, Kuala Lumpur',
    phone: '03-555 0100',
    ...DEMO_FLAG,
    createdAt: ts,
  }, { merge: true });

  const doctors = {
    'demo-dr-aisyah': { name: 'Dr. Aisyah Tan', dept: 'General Practice', days: ['mon', 'tue', 'wed', 'thu', 'fri'], hours: '09:00-17:00' },
    'demo-dr-rajan': { name: 'Dr. Rajan Kumar', dept: 'Cardiology', days: ['tue', 'thu'], hours: '09:00-13:00' },
    'demo-dr-lim': { name: 'Dr. Lim Wei Ming', dept: 'General Practice', days: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat'], hours: '08:30-16:30' },
    'demo-dr-priya': { name: 'Dr. Priya Nair', dept: 'Orthopaedics', days: ['wed', 'fri'], hours: '10:00-18:00' },
  };
  for (const [id, d] of Object.entries(doctors)) {
    await db.doc(`doctors/${id}`).set({
      clinicId, name: d.name, department: d.dept,
      workingDays: d.days, workingHours: d.hours, active: true, ...DEMO_FLAG, createdAt: ts,
    }, { merge: true });

    await db.doc(`appointmentSlots/${id}`).set({
      doctorId: id, clinicId,
      slotTimes: ['09:00', '09:30', '10:00', '11:00', '14:00', '15:30'],
      capacityPerSlot: 1, ...DEMO_FLAG, createdAt: ts,
    }, { merge: true });
  }

  // Hospital map + navigation locations (single demo floor)
  const mapId = 'demo-hospital-l1';
  await db.doc(`hospitalMaps/${mapId}`).set({
    name: 'CareLingo Demo Hospital — Level 1', ...DEMO_FLAG, createdAt: ts,
  }, { merge: true });

  const locations = {
    entrance: { name: 'Main Entrance', x: 30, y: 150, w: 90, h: 60 },
    counter: { name: 'Registration Counter', x: 150, y: 40, w: 120, h: 55 },
    consultA: { name: 'Consultation Room A', x: 300, y: 30, w: 130, h: 60 },
    consultB: { name: 'Consultation Room B', x: 300, y: 110, w: 130, h: 60 },
    pharmacy: { name: 'Pharmacy', x: 460, y: 40, w: 110, h: 60 },
    waiting: { name: 'Waiting Area', x: 150, y: 150, w: 120, h: 60 },
    toilets: { name: 'Toilets', x: 150, y: 250, w: 120, h: 55 },
    lifts: { name: 'Lifts', x: 460, y: 250, w: 110, h: 55 },
  };
  const connections = {
    entrance: ['waiting'], waiting: ['entrance', 'counter', 'toilets', 'consultB'],
    counter: ['waiting', 'consultA'], consultA: ['counter', 'consultB', 'pharmacy'],
    consultB: ['waiting', 'consultA', 'pharmacy', 'lifts'], pharmacy: ['consultA', 'consultB', 'lifts'],
    toilets: ['waiting', 'lifts'], lifts: ['consultB', 'pharmacy', 'toilets'],
  };
  for (const [id, l] of Object.entries(locations)) {
    await db.doc(`navigationLocations/${mapId}_${id}`).set({
      mapId, locationId: id, name: l.name,
      position: { x: l.x, y: l.y, w: l.w, h: l.h },
      connections: connections[id], ...DEMO_FLAG, createdAt: ts,
    }, { merge: true });
  }

  // Demo queue for today
  await db.doc(`queues/${clinicId}_today`).set({
    clinicId, date: new Date().toISOString().slice(0, 10),
    currentServing: 8, lastNumber: 12, entries: [], ...DEMO_FLAG, createdAt: ts,
  }, { merge: true });

  console.log('Demo data seeded to Firestore project carelingo-e0bd3');
  console.log('Collections: clinics, doctors, appointmentSlots, hospitalMaps, navigationLocations, queues');
  process.exit(0);
}

main().catch((e) => { console.error('Seed failed:', e.message); process.exit(1); });
