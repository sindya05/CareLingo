import { Link } from 'react-router-dom';
import Receptionist from '../../components/Receptionist';
import Icon from '../../components/Icon';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { tFor } from '../../i18n/strings';
import usePatientContext from '../../hooks/usePatientContext';

/** Context-aware recommendation computed from REAL data only. */
function recommendations(ctx, t) {
  const recs = [];
  if (ctx.queue) {
    recs.push({ to: '/app/queue', icon: 'queue', key: 'rec.queueStatus', ctxKey: null, tone: 'teal' });
  } else if (ctx.appointment) {
    recs.push({ to: '/app/queue', icon: 'queue', key: 'rec.joinQueue', ctxKey: null, tone: 'blue' });
  }
  if (ctx.pendingPermissions.length > 0) {
    recs.push({ to: '/app/family', icon: 'family', key: 'rec.reviewPermission', ctxKey: null, tone: 'amber' });
  }
  if (ctx.unreadFamilyReplies > 0) {
    recs.push({ to: '/app/family', icon: 'family', key: 'rec.familyReply', ctxKey: null, tone: 'blue' });
  }
  if (ctx.openHumanAssistance > 0) {
    recs.push({ to: '/app/help', icon: 'help', key: 'rec.continueStaff', ctxKey: null, tone: 'teal' });
  }
  if (ctx.appointment) {
    recs.push({ to: '/app/navigator', icon: 'compass', key: 'rec.findRoom', ctxKey: null, tone: 'purple' });
  }
  if (recs.length === 0 && ctx.scannedCards > 0) {
    recs.push({ to: '/app/scan/history', icon: 'scan', key: 'rec.reviewCard', ctxKey: null, tone: 'amber' });
  }
  return recs.slice(0, 3);
}

export default function PatientHome() {
  const { userName, conversation, language } = useApp();
  const { user } = useAuth();
  const displayName = user?.name || userName;
  const t = tFor(language);
  const ctx = usePatientContext();

  const shortcuts = [
    { to: '/app/receptionist', icon: 'mic', label: t('qa.talkToAI') },
    { to: '/app/book', icon: 'calendar', label: t('qa.bookAppointment') },
    { to: '/app/queue', icon: 'queue', label: t('qa.myQueue') },
    { to: '/app/scan', icon: 'scan', label: t('qa.scanCard') },
    { to: '/app/navigator', icon: 'compass', label: t('qa.navigation') },
    { to: '/app/family', icon: 'family', label: t('qa.familyBridge') },
    { to: '/app/help', icon: 'help', label: t('qa.humanAssistance') },
  ];

  const recs = recommendations(ctx, t);
  const appt = ctx.appointment;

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

      {/* Context-aware cards — only REAL data, never invented */}
      {ctx.appointment && (
        <Link to="/app/appointments" className="card card-hover" style={{ display: 'block', textDecoration: 'none', marginBottom: '1rem', borderLeft: '5px solid var(--teal-500)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <div style={{ fontWeight: 700 }}>📅 {t('dash.nextAppointment')}</div>
              <div style={{ color: 'var(--muted)', marginTop: 4 }}>
                {appt.date} · {appt.time} — {appt.doctorName || ''}{appt.reference ? ` (${t('bookings.reference')} ${appt.reference})` : ''}
              </div>
            </div>
            <span className="badge badge-ok">{t('nav.bookings')} →</span>
          </div>
        </Link>
      )}

      {ctx.queue && (
        <Link to="/app/queue" className="card card-hover" style={{ display: 'block', textDecoration: 'none', marginBottom: '1rem', borderLeft: '5px solid var(--blue-500)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
            <div>
              <div style={{ fontWeight: 700 }}>🔢 {t('dash.yourQueue')}</div>
              <div style={{ color: 'var(--muted)', marginTop: 4 }}>
                {t('dash.queueNow', { n: ctx.queue.currentServing })} · {ctx.queue.ahead} {t('queue.ahead')}
              </div>
            </div>
            <span className="badge">{t('nav.queue')} →</span>
          </div>
        </Link>
      )}

      {recs.length > 0 && (
        <div style={{ marginBottom: '1.2rem' }}>
          <h3 style={{ fontSize: '1.05rem', marginBottom: '0.6rem' }}>✨ {t('dash.suggested')}</h3>
          <div className="grid grid-3">
            {recs.map((r, i) => (
              <Link key={i} to={r.to} className={`shortcut accent-${r.tone}`} style={{ minHeight: 92 }}>
                <span className="sc-icon" aria-hidden="true"><Icon name={r.icon} size={26} /></span>
                <span style={{ fontSize: '0.95rem' }}>{t(r.key)}</span>
              </Link>
            ))}
          </div>
        </div>
      )}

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
