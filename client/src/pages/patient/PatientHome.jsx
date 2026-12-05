import { Link } from 'react-router-dom';
import Receptionist from '../../components/Receptionist';
import Icon from '../../components/Icon';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';

const shortcuts = [
  { to: '/app/receptionist', icon: 'mic', label: 'Talk to AI' },
  { to: '/app/book', icon: 'calendar', label: 'Book Appointment' },
  { to: '/app/queue', icon: 'queue', label: 'My Queue' },
  { to: '/app/scan', icon: 'scan', label: 'Scan Card' },
  { to: '/app/navigator', icon: 'compass', label: 'Hospital Navigation' },
  { to: '/app/family', icon: 'family', label: 'Family Bridge' },
  { to: '/app/help', icon: 'help', label: 'Human Assistance' },
];

export default function PatientHome() {
  const { userName, conversation } = useApp();
  const { user } = useAuth();
  const displayName = user?.name || userName;

  return (
    <div className="page">
      <section className="card" style={{ marginBottom: '1.4rem' }}>
        <Receptionist state="idle" size={130} />
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ marginBottom: 4 }}>Hello, {displayName}! 👋</h2>
          <p style={{ color: 'var(--muted)', fontSize: '1.1rem' }}>
            Tap the microphone below and just speak — no perfect sentences needed.
          </p>
          <Link to="/app/receptionist" className="btn btn-primary btn-lg" style={{ marginTop: '0.6rem' }}>
            🎙️ Talk to AI Receptionist
          </Link>
        </div>
      </section>

      {conversation.length > 0 && (
        <div className="notice" style={{ marginBottom: '1.2rem' }}>
          💬 You have an unfinished conversation with the receptionist —{' '}
          <Link to="/app/receptionist">resume it</Link>.
        </div>
      )}

      <h2 style={{ fontSize: '1.25rem' }}>What would you like to do?</h2>
      <div className="grid grid-features" style={{ marginBottom: '2rem' }}>
        {shortcuts.map((s) => (
          <Link key={s.to} to={s.to} className="shortcut">
            <span className="sc-icon" aria-hidden="true"><Icon name={s.icon} size={32} /></span>
            {s.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
