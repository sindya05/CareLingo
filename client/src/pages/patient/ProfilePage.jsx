import { useState } from 'react';
import { LANGUAGES, useApp } from '../../context/AppContext';

export default function ProfilePage() {
  const { userName, setUserName, language, setLanguage } = useApp();
  const [name, setName] = useState(userName);
  const [saved, setSaved] = useState(false);

  const save = (e) => {
    e.preventDefault();
    setUserName(name.trim() || userName);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>👤</span><h1>Profile & Settings</h1></div>

      <form className="card" onSubmit={save} style={{ marginBottom: '1.2rem' }}>
        <div className="field">
          <label htmlFor="pname">Display name</label>
          <input id="pname" className="input" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="plang">Preferred language</label>
          <select id="plang" className="select" value={language || 'en'} onChange={(e) => setLanguage(e.target.value)}>
            {LANGUAGES.map((l) => (
              <option key={l.code} value={l.code}>{l.native} ({l.enName})</option>
            ))}
          </select>
        </div>
        <button className="btn btn-primary" type="submit">💾 Save changes</button>
        {saved && <span className="badge badge-ok" style={{ marginLeft: 12 }}>Saved (demo — not persisted)</span>}
      </form>

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <h3>Account</h3>
        <div className="list-item" style={{ boxShadow: 'none', padding: '0.6rem 0' }}>
          <div className="body"><div className="title">Log out</div><div className="sub">Sign out of CareLingo on this device.</div></div>
          <button className="btn btn-secondary" onClick={() => alert('Demo: real authentication with Firebase arrives in Phase 3.')}>Log out</button>
        </div>
        <div className="list-item" style={{ boxShadow: 'none', padding: '0.6rem 0' }}>
          <div className="body"><div className="title">Delete my data</div><div className="sub">Remove all personal data (Phase 9 security feature).</div></div>
          <button className="btn btn-danger" onClick={() => alert('Demo: data deletion will be implemented with the database (Phase 9).')}>Delete</button>
        </div>
      </div>

      <div className="notice">
        ℹ️ Profile, login and data are demo-only in this build. Firebase Authentication and Firestore
        persist everything from Phase 3 onwards.
      </div>
    </div>
  );
}
