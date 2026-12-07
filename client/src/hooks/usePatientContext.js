/**
 * usePatientContext — live Firebase context for the intelligent dashboard.
 * Returns only REAL data (never invented): next confirmed appointment, active queue
 * entry, unread family replies, pending permission requests, open Human Assistance
 * conversation, unread notifications count.
 */
import { useEffect, useState } from 'react';
import { db, firebaseReady } from '../firebase/config';
import { collection, doc, onSnapshot, query, where } from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';

export default function usePatientContext() {
  const { user } = useAuth();
  const [ctx, setCtx] = useState({
    loading: Boolean(firebaseReady),
    appointment: null,        // next confirmed upcoming appointment
    queue: null,              // { number, currentServing, ahead }
    unreadFamilyReplies: 0,   // unread family messages
    pendingPermissions: [],   // permission requests awaiting my answer
    openHumanAssistance: 0,   // open clinic conversations
    unreadNotifications: 0,
    scannedCards: 0,
  });

  useEffect(() => {
    if (!firebaseReady || !user?.uid) {
      setCtx((c) => ({ ...c, loading: false }));
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    const unsubs = [];
    const patch = (fn) => setCtx((c) => { const n = fn(c); return n; });

    // Upcoming appointments
    try {
      const u1 = onSnapshot(query(collection(db, 'appointments'), where('patientUid', '==', user.uid)), (s) => {
        const rows = s.docs.map((d) => ({ id: d.id, ...d.data() }));
        const next = rows
          .filter((a) => a.status === 'confirmed' && a.date >= today)
          .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time))[0] || null;
        patch((c) => ({ ...c, appointment: next }));
      }, () => {});
      unsubs.push(u1);
    } catch { /* skip */ }

    // Today's queue
    try {
      const u2 = onSnapshot(doc(db, 'queues', `demo-clinic-kl_${today}`), (s) => {
        const q = s.exists() ? s.data() : null;
        const mine = q?.entries?.find((e) => e.patientUid === user.uid && !e.served && !e.cancelled);
        patch((c) => ({
          ...c,
          queue: mine ? { number: mine.number, currentServing: q.currentServing || 0, ahead: Math.max(0, mine.number - (q.currentServing || 0)) } : null,
        }));
      }, () => {});
      unsubs.push(u2);
    } catch { /* skip */ }

    // Family messages (unread replies to my assistance requests)
    try {
      const u3 = onSnapshot(query(collection(db, 'assistanceRequests'), where('patientUid', '==', user.uid)), (s) => {
        const reqIds = s.docs.map((d) => d.id);
        patch((c) => ({ ...c, _reqIds: reqIds, pendingPermissions: c.pendingPermissions.filter((p) => reqIds.includes(p.requestId)) }));
        // listen to messages per request for unread count
        reqIds.slice(0, 10).forEach((rid) => {
          try {
            const u = onSnapshot(collection(db, 'assistanceRequests', rid, 'messages'), (ms) => {
              let unread = 0;
              ms.docs.forEach((d) => { const m = d.data(); if (m.senderRole !== 'patient' && !(m.readBy || []).includes(user.uid)) unread++; });
              patch((c) => ({ ...c, unreadFamilyReplies: Math.max(0, (c._unreadByReq?.[rid] !== undefined ? c.unreadFamilyReplies - c._unreadByReq[rid] : c.unreadFamilyReplies) + unread), _unreadByReq: { ...(c._unreadByReq || {}), [rid]: unread } }));
            }, () => {});
            unsubs.push(u);
          } catch { /* skip */ }
        });
      }, () => {});
      unsubs.push(u3);
    } catch { /* skip */ }

    // Pending permission requests
    try {
      const u4 = onSnapshot(query(collection(db, 'assistanceRequests'), where('patientUid', '==', user.uid)), (s) => {
        const ids = s.docs.map((d) => d.id);
        let pending = [];
        let done = 0;
        ids.slice(0, 10).forEach((rid) => {
          try {
            const u = onSnapshot(query(collection(db, 'assistanceRequests', rid, 'permissionRequests'), where('status', '==', 'pending')), (ps) => {
              pending = pending.filter((p) => p.requestId !== rid);
              ps.docs.forEach((d) => pending.push({ id: d.id, requestId: rid, ...d.data() }));
              done++;
              if (done >= Math.min(ids.length, 10)) patch((c) => ({ ...c, pendingPermissions: pending }));
            }, () => { done++; });
            unsubs.push(u);
          } catch { done++; }
        });
      }, () => {});
      unsubs.push(u4);
    } catch { /* skip */ }

    // Open Human Assistance conversations
    try {
      const u5 = onSnapshot(query(collection(db, 'clinicAssistanceRequests'), where('patientUid', '==', user.uid)), (s) => {
        const open = s.docs.filter((d) => ['pending', 'acknowledged', 'in_progress', 'waiting_for_patient'].includes(d.data().status)).length;
        patch((c) => ({ ...c, openHumanAssistance: open }));
      }, () => {});
      unsubs.push(u5);
    } catch { /* skip */ }

    // Unread notifications
    try {
      const u6 = onSnapshot(query(collection(db, 'notifications'), where('recipientUid', '==', user.uid)), (s) => {
        patch((c) => ({ ...c, unreadNotifications: s.docs.filter((d) => !d.data().read).length }));
      }, () => {});
      unsubs.push(u6);
    } catch { /* skip */ }

    // Scanned cards
    try {
      const u7 = onSnapshot(query(collection(db, 'scannedAppointments'), where('patientUid', '==', user.uid)), (s) => {
        patch((c) => ({ ...c, scannedCards: s.size }));
      }, () => {});
      unsubs.push(u7);
    } catch { /* skip */ }

    setCtx((c) => ({ ...c, loading: false }));
    return () => unsubs.forEach((u) => { try { u(); } catch { /* skip */ } });
  }, [user?.uid]);

  return ctx;
}
