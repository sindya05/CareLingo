import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import Logo from '../../components/Logo';
import PasswordInput from '../../components/PasswordInput';
import DecorativeBackground from '../../components/DecorativeBackground';

/** Separate secure login for clinic administrators. Accounts are provisioned
    server-side only (server/scripts/createAdmin.js) — never self-registered. */
export default function AdminLogin() {
  const navigate = useNavigate();
  const { adminLogin, demoMode } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      await adminLogin({ email: email.trim(), password });
      navigate('/admin');
    } catch (err) {
      setError(err.message || 'Login failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 440 }}>
      <DecorativeBackground />
      <div style={{ textAlign: 'center', marginBottom: '1.4rem' }}>
        <Logo size={56} />
        <h1 style={{ marginTop: '0.8rem' }}>Administrator Login</h1>
        <p style={{ color: 'var(--muted)' }}>Restricted to authorised clinic staff.</p>
      </div>

      <form className="card" onSubmit={submit}>
        <div className="field">
          <label htmlFor="aemail">Admin email</label>
          <input id="aemail" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </div>
        <div className="field">
          <label htmlFor="apass">Password</label>
          <PasswordInput
            id="apass"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
          />
        </div>
        {error && <p style={{ color: 'var(--danger)', fontWeight: 600 }} role="alert">{error}</p>}
        <button className="btn btn-primary btn-lg" style={{ width: '100%' }} disabled={busy}>
          {busy ? 'Verifying…' : '🔐 Secure sign in'}
        </button>
      </form>

      <div className="notice" style={{ marginTop: '1.2rem' }}>
        Admin accounts are provisioned securely by the backend — there is no self-registration.
        {demoMode && ' (Demo mode: any details will sign you in as a demo administrator.)'}
      </div>
      <p style={{ textAlign: 'center', marginTop: '1rem' }}>
        <Link to="/login">← Back to patient / family login</Link>
      </p>
    </div>
  );
}
