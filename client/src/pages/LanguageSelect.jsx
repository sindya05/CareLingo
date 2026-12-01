import { useNavigate } from 'react-router-dom';
import { LANGUAGES, useApp } from '../context/AppContext';

export default function LanguageSelect() {
  const { setLanguage } = useApp();
  const navigate = useNavigate();

  const choose = (code) => {
    setLanguage(code);
    navigate('/login');
  };

  return (
    <div className="page" style={{ maxWidth: 720 }}>
      <div style={{ textAlign: 'center', marginBottom: '1.8rem' }}>
        <h1>Choose your language</h1>
        <p style={{ color: 'var(--muted)', fontSize: '1.1rem' }}>
          You can change this anytime in Settings.
        </p>
      </div>
      <div className="lang-grid">
        {LANGUAGES.map((l) => (
          <button key={l.code} className="lang-card" onClick={() => choose(l.code)}>
            <div className="native">{l.native}</div>
            <div className="en-name">{l.enName}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
