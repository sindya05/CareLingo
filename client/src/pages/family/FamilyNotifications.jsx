import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import {
  collection, query, where, onSnapshot, updateDoc, doc, serverTimestamp,
} from 'firebase/firestore';

const ICONS = {
  appointment_booked_by_family: '📅',
  appointment_rescheduled_by_family: '🔄',
  appointment_cancelled_by_family: '✖',
  assistance_request: '🙋',
  family_link_approved: '👨‍👩‍👧',
  family_link_revoked: '🚫',
  queue_update: '🔢',
};

function timeAgo(ts) {
  if (!ts?.seconds) return '';
  const s = Math.floor(Date.now() / 1000 - ts.seconds);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default function FamilyNotifications() {
  const { user } = useAuth();
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!firebaseReady || !user?.uid) { setLoading(false); return; }
    // No orderBy: server-timestamp docs can be invisible to ordered queries until
    // resolved; sorted client-side instead (see patient NotificationsPage).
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
    const unread = items.filter((n) => !n.read);
    for (const n of unread) {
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
        {items.map((n) => (
          <div className="list-item" key={n.id} style={{ borderLeft: !n.read ? '4px solid var(--blue-500)' : '4px solid transparent' }}>
            <span className="icon">{ICONS[n.type] || '🔔'}</span>
            <div className="body">
              <div className="title">{n.title} {!n.read && <span className="badge badge-ok">new</span>}</div>
              <div className="sub">{n.body}</div>
            </div>
            <span style={{ color: 'var(--muted)', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{timeAgo(n.createdAt)}</span>
          </div>
        ))}
      </div>

      <DemoBanner>
        Live notifications from the patient's care activity — bookings, reschedules, queue alerts and help requests.
      </DemoBanner>
    </div>
  );
}
