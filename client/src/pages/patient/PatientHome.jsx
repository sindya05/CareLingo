import { Link } from 'react-router-dom';
import Receptionist from '../../components/Receptionist';
import Icon from '../../components/Icon';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { tFor } from '../../i18n/strings';

export default function PatientHome() {
  const { userName, conversation, language } = useApp();
  const { user } = useAuth();
  const displayName = user?.name || userName;
  const t = tFor(language);

  const shortcuts = [
    { to: '/app/receptionist', icon: 'mic', label: t('qa.talkToAI') },
    { to: '/app/book', icon: 'calendar', label: t('qa.bookAppointment') },
    { to: '/app/queue', icon: 'queue', label: t('qa.myQueue') },
    { to: '/app/scan', icon: 'scan', label: t('qa.scanCard') },
    { to: '/app/navigator', icon: 'compass', label: t('qa.navigation') },
    { to: '/app/family', icon: 'family', label: t('qa.familyBridge') },
    { to: '/app/help', icon: 'help', label: t('qa.humanAssistance') },
  ];

  return (
    <div className="page">
      <section className="card" style={{ marginBottom: '1.4rem' }}>
        <Receptionist state="idle" size={130} />
        <div style={{ textAlign: 'center' }}>
          <h2 style={{ marginBottom: 4 }}>{t('home.hello')}, {displayName}! 👋</h2>
          <p style={{ color: 'var(--muted)', fontSize: '1.1rem' }}>
            {t('home.tapMicrophone')}
          </p>
          <Link to="/app/receptionist" className="btn btn-primary btn-lg" style={{ marginTop: '0.6rem' }}>
            🎙️ {t('home.talkToAI')}
          </Link>
        </div>
      </section>

      {conversation.length > 0 && (
        <div className="notice" style={{ marginBottom: '1.2rem' }}>
          💬 You have an unfinished conversation with the receptionist —{' '}
          <Link to="/app/receptionist">resume it</Link>.
        </div>
      )}

      <h2 style={{ fontSize: '1.25rem' }}>{t('home.whatToDo')}</h2>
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
