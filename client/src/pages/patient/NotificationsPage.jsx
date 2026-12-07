import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import {
  collection, query, where, onSnapshot, updateDoc, doc, serverTimestamp,
} from 'firebase/firestore';

const ICONS = {
  appointment_booked_by_family: '👨‍👩‍👧',
  appointment_rescheduled_by_family: '👨‍👩‍👧',
  appointment_cancelled_by_family: '👨‍👩‍👧',
  family_link_approved: '👨‍👩‍👧',
  family_link_revoked: '🚫',
  queue_update: '🔢',
  appointment_booked: '📅',
  appointment_rescheduled: '🔄',
  appointment_cancelled: '❌',
  queue_approaching: '🔔',
  queue_called: '📣',
  queue_missed: '⏰',
  permission_request: '🔑',
  permission_granted: '✅',
  permission_declined: '🚫',
  assistance_request: '🙋',
  assistance_update: '📋',
  family_message: '💬',
  clinic_chat_message: '💬',
  clinic_request_status: '🏥',
  callback_update: '📲',
  change_language: '🌐',
};

// Notifications navigate to the feature that produced them.
const LINKS = {
  appointment_booked_by_family: '/app/appointments',
  appointment_rescheduled_by_family: '/app/appointments',
  appointment_cancelled_by_family: '/app/appointments',
  appointment_booked: '/app/appointments',
  appointment_rescheduled: '/app/appointments',
  appointment_cancelled: '/app/appointments',
  queue_approaching: '/app/queue',
  queue_called: '/app/queue',
  queue_missed: '/app/queue',
  permission_request: '/app/family',
  permission_granted: '/app/family',
  permission_declined: '/app/family',
  assistance_request: '/app/family',
  assistance_update: '/app/family',
  family_message: '/app/family',
  clinic_chat_message: '/app/help',
  clinic_request_status: '/app/help',
  callback_update: '/app/help',
};

function timeAgo(ts) {
  if (!ts?.seconds) return '';
  const s = Math.floor(Date.now() / 1000 - ts.seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function NotificationsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!firebaseReady || !user?.uid) { setLoading(false); return; }
    // orderBy('createdAt') is omitted: documents with a server-timestamp field can be
    // invisible to indexed ordered queries until the timestamp resolves; recipientUid
    // is equality-filtered (no composite index needed) and sorted client-side below.
    const q = query(
      collection(db, 'notifications'),
      where('recipientUid', '==', user.uid)
    );
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      rows.sort((a, b) => (b.createdAt?.seconds || 0) - (a.createdAt?.seconds || 0));
      setItems(rows);
      setLoading(false);
    }, (e) => { console.error('[CareLingo] notifications listener:', e.message); setLoading(false); });
    return unsub;
  }, [user?.uid]);

  const markAll = async () => {
    for (const n of items.filter((n) => !n.read)) {
      try { await updateDoc(doc(db, 'notifications', n.id), { read: true, updatedAt: serverTimestamp() }); } catch { /* skip */ }
    }
  };

  const unread = items.filter((n) => !n.read).length;

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title">
        <span style={{ fontSize: '1.8rem' }}>🔔</span><h1>Notifications</h1>
        <button className="btn btn-ghost" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={markAll} disabled={!unread}>
          Mark all read
        </button>
      </div>

      {loading && <div className="card empty-state">⏳ Loading…</div>}
      {!loading && items.length === 0 && (
        <div className="card empty-state"><div className="big">🔕</div><p>No notifications yet.</p></div>
      )}
      <div className="grid" style={{ gap: '0.8rem' }}>
        {items.map((n) => {
          const to = LINKS[n.type];
          return (
            <div className="list-item" key={n.id} style={{ borderLeft: !n.read ? '4px solid var(--blue-500)' : '4px solid transparent', cursor: to ? 'pointer' : 'default' }}
              onClick={() => { if (to) window.location.hash = to.slice(1); }}>
              <span className="icon">{ICONS[n.type] || '🔔'}</span>
              <div className="body">
                <div className="title">{n.title} {!n.read && <span className="badge badge-ok">new</span>}</div>
                <div className="sub">{n.body}</div>
              </div>
              <span style={{ color: 'var(--muted)', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{timeAgo(n.createdAt)}</span>
            </div>
          );
        })}
      </div>

      <DemoBanner>
        Live notifications — family activity, queue updates and reminders appear here.
      </DemoBanner>
    </div>
  );
}
