import { NavLink, Outlet, Link, useNavigate } from 'react-router-dom';
import Logo from '../../components/Logo';
import Icon from '../../components/Icon';
import DemoBanner from '../../components/DemoBanner';
import { useAuth } from '../../context/AuthContext';

const NAV = [
  { to: '/admin', icon: 'chart', label: 'Dashboard', end: true },
  { to: '/admin/patients', icon: 'users', label: 'Patients' },
  { to: '/admin/doctors', icon: 'stethoscope', label: 'Doctors' },
  { to: '/admin/appointments', icon: 'calendar', label: 'Appointments' },
  { to: '/admin/queue', icon: 'queue', label: 'Queue' },
  { to: '/admin/human-assistance', icon: 'help', label: 'Human Assistance' },
  { to: '/admin/schedules', icon: 'clock', label: 'Schedules' },
  { to: '/admin/maps', icon: 'map', label: 'Hospital Map' },
  { to: '/admin/reports', icon: 'report', label: 'Reports' },
  { to: '/admin/settings', icon: 'settings', label: 'Settings' },
];

export default function AdminLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="logo" to="/admin">
          <Logo size={30} light />
          <span className="logo-text">Care<span className="accent">Lingo</span></span>
        </Link>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span aria-hidden="true"><Icon name={n.icon} /></span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </aside>
      <main className="admin-main">
        <div className="admin-header" style={{ marginBottom: '0.6rem' }}>
          <span className="badge">Signed in: {user?.name || user?.email}</span>
          <button
            className="btn btn-ghost"
            style={{ padding: '0.4rem 1rem', minHeight: 42 }}
            onClick={async () => { await logout(); navigate('/admin/login'); }}
          >
            Log out
          </button>
        </div>
        <DemoBanner>
          Clinic Administration Portal — statistics, patients, doctors, queues and schedules are
          <strong> clearly labelled demonstration data</strong>. Firestore-backed data begins in Phase 5.
        </DemoBanner>
        <Outlet />
      </main>
    </div>
  );
}
