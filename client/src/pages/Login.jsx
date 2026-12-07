import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth, ROLES } from '../context/AuthContext';
import { useApp } from '../context/AppContext';
import Logo from '../components/Logo';
import DemoBanner from '../components/DemoBanner';
import PasswordInput from '../components/PasswordInput';
import DecorativeBackground from '../components/DecorativeBackground';
import { tFor } from '../i18n/strings';

export default function Login() {
  const navigate = useNavigate();
  const { login, register, resetPassword, demoMode } = useAuth();
  const { language } = useApp();
  const t = tFor(language);
  const [mode, setMode] = useState('login');   // login | register | reset
  const [role, setRole] = useState(ROLES.PATIENT);
  const [form, setForm] = useState({ name: '', email: '', phone: '', password: '' });
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setInfo('');
    if (!form.email.trim()) return setError('Please enter your email.');
    if (mode !== 'reset' && form.password.length < 6)
      return setError('Password must be at least 6 characters.');
    if (mode === 'register' && !form.name.trim()) return setError('Please enter your name.');

    setBusy(true);
    // Safety timeout: never leave the button stuck on "Please wait…"
    const busyTimeout = setTimeout(() => setBusy(false), 20000);
    try {
      if (mode === 'reset') {
        const msg = await resetPassword(form.email.trim());
        setInfo(msg);
      } else if (mode === 'login') {
        await login({ email: form.email.trim(), password: form.password, expectedRole: role });
        navigate(role === ROLES.CAREGIVER ? '/family' : '/app', { replace: true });
      } else {
        await register({ name: form.name.trim(), email: form.email.trim(), password: form.password, role });
        navigate(role === ROLES.CAREGIVER ? '/family' : '/app', { replace: true });
      }
    } catch (err) {
      setError(friendlyError(err));
      // Registration edge case: the Auth account was created but a later step failed
      // (e.g. Firestore profile write denied). Tell the patient clearly what happened.
      if (mode === 'register' && err?.code === 'auth/email-already-in-use') {
        setInfo('If this is your email, try logging in instead — your account may already exist.');
      }
    } finally {
      clearTimeout(busyTimeout);
      setBusy(false);
    }
  };

  const friendlyError = (err) => {
    const code = err?.code || '';
    if (code.includes('email-already-in-use')) return 'That email is already registered. Try logging in.';
    if (code.includes('invalid-email')) return 'That email address does not look valid.';
    if (code.includes('weak-password')) return 'Please choose a stronger password (6+ characters).';
    if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found'))
      return 'Email or password is incorrect.';
    if (code.includes('too-many-requests')) return 'Too many attempts. Please wait a moment and try again.';
    return err.message || 'Something went wrong. Please try again.';
  };

  const title = {
    login: t('login.welcome'),
    register: mode === 'register' ? t('login.createAccount') : t('login.welcome'),
    reset: t('login.forgotPassword'),
  }[mode];

  return (
    <div className="page" style={{ maxWidth: 480 }}>
      <DecorativeBackground />
      <div style={{ textAlign: 'center', marginBottom: '1.4rem' }}>
        <Logo size={56} />
        <h1 style={{ marginTop: '0.8rem' }}>{title}</h1>
        <p style={{ color: 'var(--muted)' }}>
          {mode === 'reset'
            ? t('login.forgotPassword')
            : t('login.subtitle')}
        </p>
      </div>

      {demoMode && (
        <DemoBanner>
          Firebase is not configured yet — you are in <strong>demo mode</strong>. Any details will
          log you in locally without a real account. Add <code>client/.env</code> to enable real
          authentication.
        </DemoBanner>
      )}

      <form className="card" onSubmit={submit}>
        {mode !== 'reset' && (
          <div className="field">
            <label>{t('login.iam')}</label>
            <div style={{ display: 'flex', gap: '0.6rem' }}>
              <button type="button" className={`lang-card ${role === ROLES.PATIENT ? 'selected' : ''}`} style={{ flex: 1, padding: '0.8rem' }} onClick={() => setRole(ROLES.PATIENT)}>
                👴 {t('login.patient')}
              </button>
              <button type="button" className={`lang-card ${role === ROLES.CAREGIVER ? 'selected' : ''}`} style={{ flex: 1, padding: '0.8rem' }} onClick={() => setRole(ROLES.CAREGIVER)}>
                👨‍👩‍👧 {t('login.familyMember')}
              </button>
            </div>
          </div>
        )}

        {mode === 'register' && (
          <div className="field">
            <label htmlFor="name">Full name</label>
            <input id="name" className="input" value={form.name} onChange={update('name')} placeholder="e.g. Mei Ling" />
          </div>
        )}
        <div className="field">
          <label htmlFor="email">{t('login.email')}</label>
          <input id="email" className="input" type="email" value={form.email} onChange={update('email')} placeholder="you@example.com" autoComplete="email" />
        </div>
        {mode === 'register' && (
          <div className="field">
            <label htmlFor="phone">Phone number <span style={{ fontWeight: 400, color: 'var(--muted)' }}>(optional)</span></label>
            <input id="phone" className="input" type="tel" value={form.phone} onChange={update('phone')} placeholder="012-345 6789" />
          </div>
        )}
        {mode !== 'reset' && (
          <div className="field">
            <label htmlFor="password">{t('login.password')}</label>
            <PasswordInput
              id="password"
              value={form.password}
              onChange={update('password')}
              placeholder="••••••"
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            />
          </div>
        )}

        {error && <p style={{ color: 'var(--danger)', fontWeight: 600 }} role="alert">{error}</p>}
        {info && <p style={{ color: 'var(--ok)', fontWeight: 600 }} role="status">{info}</p>}

        <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={busy}>
          {busy ? t('common.loading') : mode === 'login' ? t('login.logIn') : mode === 'register' ? t('login.createAccount') : t('login.forgotPassword')}
        </button>

        <p style={{ textAlign: 'center', marginTop: '1rem', display: 'flex', gap: '0.5rem', justifyContent: 'center', flexWrap: 'wrap' }}>
          {mode !== 'login' && (
            <button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 1rem' }} onClick={() => { setMode('login'); setError(''); setInfo(''); }}>{t('login.logIn')}</button>
          )}
          {mode !== 'register' && (
            <button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 1rem' }} onClick={() => { setMode('register'); setError(''); setInfo(''); }}>{t('login.createAccount')}</button>
          )}
          {mode !== 'reset' && (
            <button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 1rem' }} onClick={() => { setMode('reset'); setError(''); setInfo(''); }}>{t('login.forgotPassword')}</button>
          )}
        </p>
      </form>

      <div className="notice" style={{ marginTop: '1.2rem' }}>
        🔐 {t('login.clinicStaff')} <Link to="/admin/login">{t('login.adminLogin')}</Link>.
      </div>
    </div>
  );
}
