import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import Logo from '../components/Logo';

export default function Login() {
  const navigate = useNavigate();
  const { setUserName } = useApp();
  const [mode, setMode] = useState('login');
  const [form, setForm] = useState({ name: '', phone: '', password: '' });
  const [error, setError] = useState('');

  const update = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = (e) => {
    e.preventDefault();
    if (!form.phone.trim()) return setError('Please enter your phone number.');
    if (mode === 'register' && !form.name.trim()) return setError('Please enter your name.');
    if (!form.password || form.password.length < 4) return setError('Password must be at least 4 characters.');
    setError('');
    if (mode === 'register') setUserName(form.name.trim());
    navigate('/app');
  };

  return (
    <div className="page" style={{ maxWidth: 460 }}>
      <div style={{ textAlign: 'center', marginBottom: '1.6rem' }}>
        <Logo size={56} />
        <h1 style={{ marginTop: '0.8rem' }}>{mode === 'login' ? 'Welcome back' : 'Create your account'}</h1>
        <p style={{ color: 'var(--muted)' }}>
          {mode === 'login' ? 'Log in to continue.' : 'Register to start using CareLingo.'}
        </p>
      </div>

      <form className="card" onSubmit={submit}>
        {mode === 'register' && (
          <div className="field">
            <label htmlFor="name">Full name</label>
            <input id="name" className="input" value={form.name} onChange={update('name')} placeholder="e.g. Mei Ling" />
          </div>
        )}
        <div className="field">
          <label htmlFor="phone">Phone number</label>
          <input id="phone" className="input" type="tel" value={form.phone} onChange={update('phone')} placeholder="e.g. 012-345 6789" />
        </div>
        <div className="field">
          <label htmlFor="password">Password</label>
          <input id="password" className="input" type="password" value={form.password} onChange={update('password')} placeholder="••••••" />
        </div>
        {error && <p style={{ color: 'var(--danger)', fontWeight: 600 }}>{error}</p>}
        <button type="submit" className="btn btn-primary btn-lg" style={{ width: '100%' }}>
          {mode === 'login' ? 'Log In' : 'Register'}
        </button>
        <p style={{ textAlign: 'center', marginTop: '1rem' }}>
          {mode === 'login' ? (
            <>New here?{' '}<button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 1rem' }} onClick={() => setMode('register')}>Create an account</button></>
          ) : (
            <>Already registered?{' '}<button type="button" className="btn btn-ghost" style={{ padding: '0.4rem 1rem' }} onClick={() => setMode('login')}>Log in</button></>
          )}
        </p>
      </form>

      <div className="notice" style={{ marginTop: '1.2rem' }}>
        ℹ️ Demo build — accounts are not saved yet. Firebase Authentication arrives in Phase 3.
        Family portal: <Link to="/family">/family</Link> · Clinic portal: <Link to="/admin">/admin</Link>
      </div>
    </div>
  );
}
