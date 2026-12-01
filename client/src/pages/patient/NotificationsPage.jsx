import { useState } from 'react';
import DemoBanner from '../../components/DemoBanner';

const DEMO_NOTIFICATIONS = [
  { id: 1, icon: '📅', title: 'Appointment confirmed', body: 'Dr. Aisyah Tan — Wed, 10 Dec at 09:30 (demo)', time: '2 min ago', unread: true },
  { id: 2, icon: '🔢', title: 'Queue update', body: 'Now serving number 8. You are number 12. (demo)', time: '18 min ago', unread: true },
  { id: 3, icon: '👨‍👩‍👧', title: 'Family member connected', body: 'Sarah (daughter) can now view your appointments. (demo)', time: '1 hour ago', unread: false },
];

export default function NotificationsPage() {
  const [items, setItems] = useState(DEMO_NOTIFICATIONS);
  const unread = items.filter((n) => n.unread).length;

  const markAll = () => setItems(items.map((n) => ({ ...n, unread: false })));

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title">
        <span style={{ fontSize: '1.8rem' }}>🔔</span><h1>Notifications</h1>
        <button className="btn btn-ghost" style={{ marginLeft: 'auto', minHeight: 44 }} onClick={markAll} disabled={!unread}>
          Mark all read
        </button>
      </div>
      <DemoBanner>Demonstration notifications. Real-time ones from Firestore arrive in Phase 9.</DemoBanner>

      {items.length === 0 ? (
        <div className="card empty-state"><div className="big">🔕</div><p>No notifications.</p></div>
      ) : (
        <div className="grid" style={{ gap: '0.8rem' }}>
          {items.map((n) => (
            <div className="list-item" key={n.id} style={{ borderLeft: n.unread ? '4px solid var(--blue-500)' : '4px solid transparent' }}>
              <span className="icon">{n.icon}</span>
              <div className="body">
                <div className="title">{n.title} {n.unread && <span className="badge badge-ok">new</span>}</div>
                <div className="sub">{n.body}</div>
              </div>
              <span style={{ color: 'var(--muted)', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>{n.time}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
