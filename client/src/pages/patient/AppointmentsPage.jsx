import { useEffect, useState } from 'react';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import { collection, query, where, orderBy, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { tFor } from '../../i18n/strings';

const fmt = (a) => `${a.date} · ${a.time}`;

export default function AppointmentsPage() {
  const { user } = useAuth();
  const { language } = useApp();
  const t = tFor(language);
  const [upcoming, setUpcoming] = useState([]);
  const [past, setPast] = useState([]);
  const [loading, setLoading] = useState(firebaseReady);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!firebaseReady || !user?.uid) { setLoading(false); return; }
    const q = query(
      collection(db, 'appointments'),
      where('patientUid', '==', user.uid)
    );
    const unsub = onSnapshot(q, (snap) => {
      const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const today = new Date().toISOString().slice(0, 10);
      setUpcoming(rows.filter((a) => a.status === 'confirmed' && a.date >= today)
        .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)));
      setPast(rows.filter((a) => a.status !== 'confirmed' || a.date < today)
        .sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)));
      setLoading(false);
    }, (e) => { setError(e.message); setLoading(false); });
    return unsub;
  }, [user?.uid]);

  return (
    <div className="page" style={{ maxWidth: 640 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>📅</span><h1>{t('bookings.title')}</h1></div>
      {firebaseReady ? (
        <div className="notice" style={{ marginBottom: '1.2rem' }}>🗄️ Live from your CareLingo account (fictional demo clinic).</div>
      ) : (
        <DemoBanner>Firebase not configured — live appointment data needs sign-in.</DemoBanner>
      )}
      {error && <div className="notice" style={{ borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>⚠️ {error}</div>}
      {loading && <div className="card empty-state">⏳ {t('common.loading')}</div>}

      {!loading && (
        <>
          <h2 style={{ fontSize: '1.2rem' }}>{t('nav.bookings')}</h2>
          {upcoming.length === 0 ? (
            <div className="card empty-state">
              <div className="big">📅</div>
              <p>{t('bookings.none')}</p>
            </div>
          ) : (
            <div className="grid" style={{ gap: '0.8rem', marginBottom: '1.6rem' }}>
              {upcoming.map((a) => (
                <div className="list-item" key={a.id}>
                  <span className="icon">🩺</span>
                  <div className="body">
                    <div className="title">{a.doctorName || 'Doctor'} — {a.department || 'General'}</div>
                    <div className="sub">{fmt(a)}</div>
                    <div className="sub">🔖 {t('bookings.reference')}: {a.reference}</div>
                  </div>
                  <span className="badge badge-ok">{a.status}</span>
                </div>
              ))}
            </div>
          )}

          <h2 style={{ fontSize: '1.2rem' }}>{t('help.history')}</h2>
          {past.length === 0 ? (
            <div className="card empty-state"><div className="big">🗂️</div><p>{t('notif.none')}</p></div>
          ) : (
            <div className="grid" style={{ gap: '0.8rem' }}>
              {past.map((a) => (
                <div className="list-item" key={a.id}>
                  <span className="icon">🗂️</span>
                  <div className="body">
                    <div className="title">{a.doctorName || 'Doctor'} — {a.department || 'General'}</div>
                    <div className="sub">{fmt(a)}</div>
                    <div className="sub">🔖 {t('bookings.reference')}: {a.reference}</div>
                  </div>
                  <span className={`badge ${a.status === 'cancelled' ? 'badge-warn' : ''}`}>{a.status}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
