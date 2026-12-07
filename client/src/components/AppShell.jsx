import { Link, NavLink, useNavigate } from 'react-router-dom';
import Logo from './Logo';
import Icon from './Icon';
import { useAuth } from '../context/AuthContext';

function NavItem({ to, icon, label }) {
  return (
    <NavLink to={to} className={({ isActive }) => (isActive ? 'active' : '')}>
      <span className="nav-icon" aria-hidden="true"><Icon name={icon} /></span>
      <span>{label}</span>
    </NavLink>
  );
}

/** Sticky top bar + fixed bottom navigation shared by patient and family portals. */
export default function AppShell({ children, portal }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const links =
    portal === 'family'
      ? [
          { to: '/family', icon: 'home', label: 'Home' },
          { to: '/family/patients', icon: 'person', label: 'Patients' },
          { to: '/family/appointments', icon: 'calendar', label: 'Bookings' },
          { to: '/family/notifications', icon: 'bell', label: 'Alerts' },
          { to: '/family/permissions', icon: 'lock', label: 'Access' },
        ]
      : [
          { to: '/app', icon: 'home', label: 'Home' },
          { to: '/app/receptionist', icon: 'mic', label: 'Talk' },
          { to: '/app/queue', icon: 'queue', label: 'Queue' },
          { to: '/app/appointments', icon: 'calendar', label: 'Bookings' },
          { to: '/app/profile', icon: 'person', label: 'Profile' },
        ];

  const home = portal === 'family' ? '/family' : '/app';

  return (
    <div>
      <header className="topbar">
        <Link className="logo" to={home}>
          <Logo size={30} />
          <span>
            Care<span className="accent">Lingo</span>
          </span>
        </Link>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.7rem' }}>
          <span className="badge">{portal === 'family' ? 'Family Portal' : 'Patient Portal'}</span>
          <button
            className="btn btn-ghost"
            style={{ padding: '0.35rem 0.9rem', minHeight: 40, fontSize: '0.9rem' }}
            onClick={async () => { await logout(); navigate('/login'); }}
          >
            Log out
          </button>
        </div>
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
