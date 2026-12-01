import { Link, NavLink } from 'react-router-dom';
import Logo from './Logo';

function NavItem({ to, icon, label }) {
  return (
    <NavLink to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
      <span className="nav-icon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </NavLink>
  );
}

/** Sticky top bar + fixed bottom navigation shared by patient and family portals. */
export default function AppShell({ children, portal }) {
  const links =
    portal === 'family'
      ? [
          { to: '/family', icon: '🏠', label: 'Home' },
          { to: '/family/patients', icon: '👴', label: 'Patients' },
          { to: '/family/appointments', icon: '📅', label: 'Bookings' },
          { to: '/family/notifications', icon: '🔔', label: 'Alerts' },
          { to: '/family/permissions', icon: '🔐', label: 'Access' },
        ]
      : [
          { to: '/app', icon: '🏠', label: 'Home' },
          { to: '/app/receptionist', icon: '🎙️', label: 'Talk' },
          { to: '/app/queue', icon: '🔢', label: 'Queue' },
          { to: '/app/appointments', icon: '📅', label: 'Bookings' },
          { to: '/app/profile', icon: '👤', label: 'Profile' },
        ];

  return (
    <div>
      <header className="topbar">
        <Link className="logo" to={portal === 'family' ? '/family' : '/app'}>
          <Logo size={30} />
          <span>
            Care<span className="accent">Lingo</span>
          </span>
        </Link>
        <span className="badge">{portal === 'family' ? 'Family Portal' : 'Patient Portal'}</span>
      </header>
      {children}
      <nav className="bottom-nav" aria-label="Main navigation">
        {links.map((l) => (
          <NavItem key={l.to} {...l} />
        ))}
      </nav>
    </div>
  );
}
