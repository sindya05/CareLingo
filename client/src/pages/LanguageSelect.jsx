import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { LANGUAGES, useApp } from '../context/AppContext';
import Icon from '../components/Icon';
import DecorativeBackground from '../components/DecorativeBackground';
import { tFor } from '../i18n/strings';

// Presentation-only visuals per language: icon + soft accent colour.
const LANGUAGES_UI = {
  en: { native: 'English', enName: 'English', icon: 'globe', color: 'blue' },
  ms: { native: 'Bahasa Melayu', enName: 'Malay', icon: 'globe', color: 'teal' },
  ta: { native: 'தமிழ்', enName: 'Tamil', icon: 'globe', color: 'purple' },
  zh: { native: '中文', enName: 'Mandarin', icon: 'globe', color: 'amber' },
};

export default function LanguageSelect() {
  const { language, setLanguage } = useApp();
  const navigate = useNavigate();
  const [pending, setPending] = useState(null);
  const t = tFor(pending || language);

  const choose = (code) => {
    setPending(code);
    setLanguage(code);
  };

  const ordered = ['en', 'ms', 'ta', 'zh']
    .map((code) => LANGUAGES.find((l) => l.code === code))
    .filter(Boolean);

  return (
    <div className="page lang-page" style={{ maxWidth: 640 }}>
      <DecorativeBackground />
      <div style={{ textAlign: 'center', marginBottom: '1.8rem' }}>
        <h1>{t('lang.choose')}</h1>
        <p style={{ color: 'var(--muted)', fontSize: '1.1rem' }}>
          {t('lang.canChangeLater')}
        </p>
      </div>
      <div className="lang-grid lang-grid-2x2">
        {ordered.map((l) => {
          const ui = LANGUAGES_UI[l.code] || {};
          const selected = pending === l.code || (pending == null && language === l.code);
          return (
            <button
              key={l.code}
              className={`lang-card accent-${ui.color || 'teal'} ${selected ? 'selected' : ''}`}
              onClick={() => choose(l.code)}
              aria-pressed={selected}
            >
              <span className="lang-icon" aria-hidden="true"><Icon name={ui.icon || 'globe'} size={30} /></span>
              <span className="native">{ui.native || l.native}</span>
              <span className="en-name">{ui.enName || l.enName}</span>
              <span className="lang-check" aria-hidden="true"><Icon name="check" size={18} /></span>
            </button>
          );
        })}
      </div>
      <div style={{ display: 'flex', justifyContent: 'center', marginTop: '1.8rem' }}>
        <button
          className="btn btn-primary btn-lg lang-continue"
          style={{ minWidth: 240 }}
          onClick={() => navigate('/login')}
          disabled={!pending && !language}
        >
          {t('lang.continue')} <Icon name="arrowRight" size={20} />
        </button>
      </div>
    </div>
  );
}
