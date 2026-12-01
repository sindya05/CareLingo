import { NavLink, Outlet, Link } from 'react-router-dom';
import Logo from '../../components/Logo';
import DemoBanner from '../../components/DemoBanner';

const NAV = [
  { to: '/admin', icon: '📊', label: 'Dashboard', end: true },
  { to: '/admin/patients', icon: '🧑‍🤝‍🧑', label: 'Patients' },
  { to: '/admin/doctors', icon: '👩‍⚕️', label: 'Doctors' },
  { to: '/admin/appointments', icon: '📅', label: 'Appointments' },
  { to: '/admin/queue', icon: '🔢', label: 'Queue' },
  { to: '/admin/schedules', icon: '🗓️', label: 'Schedules' },
  { to: '/admin/maps', icon: '🗺️', label: 'Hospital Map' },
  { to: '/admin/reports', icon: '📈', label: 'Reports' },
  { to: '/admin/settings', icon: '⚙️', label: 'Settings' },
];

export default function AdminLayout() {
  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="logo" to="/admin">
          <Logo size={30} light />
          <span className="logo-text">Care<span className="accent">Lingo</span></span>
        </Link>
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => (isActive ? 'active' : '')}>
            <span aria-hidden="true">{n.icon}</span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </aside>
      <main className="admin-main">
        <DemoBanner>
          Clinic Administration Portal — all statistics, patients, doctors, queues and schedules are
          <strong> clearly labelled demonstration data</strong>. Database integration begins in Phase 3–5.
        </DemoBanner>
        <Outlet />
      </main>
    </div>
  );
}
