import DemoBanner from '../../components/DemoBanner';

const DEMO_NOTIFICATIONS = [
  { id: 1, icon: '🔢', title: 'Queue nearly called', body: 'Aunty Mei Ling is #12; serving #8 at Demo Clinic KL. (demo)', time: '15 min ago', unread: true },
  { id: 2, icon: '✅', title: 'Appointment completed', body: 'Uncle Rama\'s visit on 3 Nov is marked completed. (demo)', time: '3 days ago', unread: false },
  { id: 3, icon: '🙋', title: 'Assistance request', body: 'Aunty Mei Ling requested human assistance. (demo)', time: 'Yesterday', unread: true },
];

export default function FamilyNotifications() {
  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🔔</span><h1>Notifications</h1></div>
      <DemoBanner>Demonstration notifications. Live updates arrive in Phase 9.</DemoBanner>
      <div className="grid" style={{ gap: '0.8rem' }}>
        {DEMO_NOTIFICATIONS.map((n) => (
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
    </div>
  );
}
