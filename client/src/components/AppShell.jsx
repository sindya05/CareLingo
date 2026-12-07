import { Link, NavLink, useNavigate } from 'react-router-dom';
import Logo from './Logo';
import Icon from './Icon';
import { useAuth } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import { tFor } from '../i18n/strings';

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
  const { language } = useApp();
  const t = tFor(language);
  const navigate = useNavigate();

  const links =
    portal === 'family'
      ? [
          { to: '/family', icon: 'home', label: t('nav.home') },
          { to: '/family/patients', icon: 'person', label: t('login.familyMember') === '家庭成员' ? '家人' : 'Patients' },
          { to: '/family/appointments', icon: 'calendar', label: t('nav.bookings') },
          { to: '/family/notifications', icon: 'bell', label: t('notif.title') },
          { to: '/family/permissions', icon: 'lock', label: t('login.password') === '密码' ? '权限' : 'Access' },
        ]
      : [
          { to: '/app', icon: 'home', label: t('nav.home') },
          { to: '/app/receptionist', icon: 'mic', label: t('nav.talk') },
          { to: '/app/queue', icon: 'queue', label: t('nav.queue') },
          { to: '/app/appointments', icon: 'calendar', label: t('nav.bookings') },
          { to: '/app/profile', icon: 'person', label: t('nav.profile') },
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
          <span className="badge">{portal === 'family' ? t('common.familyPortal') : t('common.patientPortal')}</span>
          <button
            className="btn btn-ghost"
            style={{ padding: '0.35rem 0.9rem', minHeight: 40, fontSize: '0.9rem' }}
            onClick={async () => { await logout(); navigate('/login'); }}
          >
            {t('common.logOut')}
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
