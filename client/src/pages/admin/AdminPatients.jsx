import { apiUrl } from '../../utils/apiBase';
import { useEffect, useState } from 'react';

async function adminFetch(path) {
  const { auth } = await import('../../firebase/config');
  if (!auth?.currentUser) throw new Error('Not signed in.');
  const token = await auth.currentUser.getIdToken();
  const res = await fetch(apiUrl(path), { headers: { Authorization: 'Bearer ' + token } });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Request failed (' + res.status + ')');
  }
  return res.json();
}

export default function AdminPatients() {
  const [search, setSearch] = useState('');
  const [results, setResults] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const id = setTimeout(async () => {
      if (!search.trim()) { setResults(null); return; }
      setLoading(true); setError('');
      try {
        const d = await adminFetch('/api/admin/patients?search=' + encodeURIComponent(search));
        setResults(d.patients || []);
      } catch (e) { setError(e.message); }
      setLoading(false);
    }, 450);
    return () => clearTimeout(id);
  }, [search]);

  return (
    <div>
      <div className="admin-header">
        <h1 style={{ margin: 0 }}>Patient Management</h1>
        <span className="badge">live data · minimum-necessary fields</span>
      </div>
      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <div className="field">
          <label htmlFor="psearch">Search by name or email</label>
          <input id="psearch" className="input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="e.g. Mei or @example.com" />
        </div>
        <p style={{ color: 'var(--muted)', fontSize: '0.88rem' }}>
          Only name, email and registration date are shown — never medical or contact data.
        </p>
      </div>
      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {loading && <div className="card empty-state">⏳ Searching…</div>}
      {!loading && results && results.length === 0 && <div className="card empty-state">No patients match "{search}".</div>}
      {!loading && results && results.length > 0 && (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>Name</th><th>Email</th><th>UID</th></tr></thead>
            <tbody>
              {results.map((p) => (
                <tr key={p.uid}><td><strong>{p.name || '—'}</strong></td><td>{p.email || '—'}</td><td style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{p.uid}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {!loading && !results && !search && <div className="card empty-state">Type at least a few characters to search registered patients.</div>}
    </div>
  );
}
