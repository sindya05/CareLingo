import { useEffect, useRef, useState } from 'react';
import { LANGUAGES, useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { tFor } from '../../i18n/strings';

const SIZE_LABELS = { normal: 'Normal', large: 'Large', xlarge: 'Extra large' };
const SIZE_LABELS_MS = { normal: 'Normal', large: 'Besar', xlarge: 'Amat besar' };
const SIZE_LABELS_TA = { normal: 'சாதாரண', large: 'பெரியது', xlarge: 'மிகப் பெரியது' };
const SIZE_LABELS_ZH = { normal: '标准', large: '大', xlarge: '特大' };

export default function ProfilePage() {
  const { language, setLanguage, textSize, setTextSize } = useApp();
  const { user, profile, updateMyProfile, logout, demoMode } = useAuth();
  const t = tFor(language);
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const hydrated = useRef(false);

  useEffect(() => {
    if (user) setName(user.name || '');
  }, [user]);

  // Hydrate preferred language from the persisted profile (once per session)
  useEffect(() => {
    if (!hydrated.current && profile?.preferredLanguage) {
      setLanguage(profile.preferredLanguage);
      hydrated.current = true;
    }
  }, [profile, setLanguage]);

  const save = async (e) => {
    e.preventDefault();
    setError(''); setBusy(true);
    try {
      await updateMyProfile({
        name: name.trim(),
        preferredLanguage: language,
        phone: phone || undefined,
      });
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err.message || 'Could not save your profile.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>👤</span><h1>{t('profile.title')}</h1></div>

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <div className="person-card" style={{ boxShadow: 'none', padding: 0, marginBottom: '0.6rem' }}>
          <div className="person-avatar">{(user?.name || 'U').charAt(0)}</div>
          <div>
            <div style={{ fontWeight: 800 }}>{user?.name}</div>
            <div style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>{user?.email}</div>
          </div>
        </div>
        {demoMode && (
          <div className="demo-banner" style={{ marginTop: '0.6rem' }}>
            🧪 Demo session — add Firebase config to client/.env for real accounts.
          </div>
        )}
      </div>

      <form className="card" onSubmit={save} style={{ marginBottom: '1.2rem' }}>
        <div className="field">
          <label htmlFor="pname">{t('profile.name')}</label>
          <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="pphone">{t('login.password') === '密码' ? '电话号码' : 'Phone number'}</label>
          <input id="pphone" className="input" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={user?.email ? '012-345 6789' : ''} />
        </div>
        <div className="field">
          <label htmlFor="plang">{t('profile.language')}</label>
          <select id="plang" className="select" value={language || 'en'} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.native} ({l.enName})</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="psize">{t('profile.textSize')}</label>
          <select id="psize" className="select" value={textSize} onChange={(e) => setTextSize(e.target.value)}>
            {Object.keys(SIZE_LABELS).map((s) => (
              <option key={s} value={s}>
                {(language === 'ms' ? SIZE_LABELS_MS : language === 'ta' ? SIZE_LABELS_TA : language === 'zh' ? SIZE_LABELS_ZH : SIZE_LABELS)[s]}
              </option>
            ))}
          </select>
          <p style={{ color: 'var(--muted)', fontSize: '0.88rem', marginTop: 4 }}>{t('profile.textSizeHint')}</p>
        </div>
        {error && <p style={{ color: 'var(--danger)', fontWeight: 600 }} role="alert">{error}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? t('common.loading') : `💾 ${t('common.confirm')}`}
        </button>
        {saved && <span className="badge badge-ok" style={{ marginLeft: 12 }}>{t('profile.saved')}</span>}
      </form>

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <h3>{t('nav.profile')}</h3>
        <div className="list-item" style={{ boxShadow: 'none', padding: '0.6rem 0' }}>
          <div className="body"><div className="title">{t('common.logOut')}</div><div className="sub">Sign out of CareLingo on this device.</div></div>
          <button className="btn btn-secondary" onClick={logout}>{t('common.logOut')}</button>
        </div>
        <div className="list-item" style={{ boxShadow: 'none', padding: '0.6rem 0' }}>
          <div className="body"><div className="title">Delete my data</div><div className="sub">Not available yet — data deletion arrives with the full security pass (Phase 9). Nothing is deleted by this button.</div></div>
          <button className="btn btn-danger" disabled title="Coming in Phase 9">Delete</button>
        </div>
      </div>

      <div className="notice">
        ℹ️ Your name, language and profile are saved to your account
        {demoMode ? ' locally in demo mode' : ' in Firestore'} and survive a browser refresh.
      </div>
    </div>
  );
}
