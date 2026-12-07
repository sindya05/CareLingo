import { useEffect, useState } from 'react';
import DemoBanner from '../../components/DemoBanner';
import { db, firebaseReady } from '../../firebase/config';
import { doc, onSnapshot } from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { useApp } from '../../context/AppContext';
import { tFor } from '../../i18n/strings';

export default function QueuePage() {
  const { user } = useAuth();
  const { language } = useApp();
  const t = tFor(language);
  const [queue, setQueue] = useState(null);
  const [loading, setLoading] = useState(firebaseReady);

  useEffect(() => {
    if (!firebaseReady || !user?.uid) { setLoading(false); return; }
    const today = new Date().toISOString().slice(0, 10);
    const qRef = doc(db, 'queues', `demo-clinic-kl_${today}`);
    const unsub = onSnapshot(qRef, (snap) => {
      setQueue(snap.exists() ? snap.data() : null);
      setLoading(false);
    }, () => setLoading(false));
    return unsub;
  }, [user?.uid]);

  const myEntry = queue?.entries?.find((e) => e.patientUid === user?.uid && !e.served && !e.cancelled);
  const ahead = myEntry ? Math.max(0, myEntry.number - (queue.currentServing || 0)) : null;

  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🔢</span><h1>{t('queue.title')}</h1></div>
      {firebaseReady ? (
        <div className="notice" style={{ marginBottom: '1.2rem' }}>
          🗄️ Live queue for CareLingo Demo Clinic (fictional). Check in by asking the AI receptionist — "check me in".
        </div>
      ) : (
        <DemoBanner>Firebase not configured — live queue needs sign-in. Static demo data shown below.</DemoBanner>
      )}

      {loading && <div className="card empty-state">⏳ {t('common.loading')}</div>}

      {!loading && !firebaseReady && (
        <>
          <div className="queue-hero">
            <div style={{ fontSize: '1.05rem', opacity: 0.9 }}>Your number at CareLingo Demo Clinic (KL)</div>
            <div className="q-num">12</div>
            <div className="q-sub">{t('queue.nowServing')}: <strong>8</strong></div>
          </div>
          <div className="grid grid-3" style={{ margin: '1.3rem 0' }}>
            <div className="stat"><div className="num">3</div><div className="label">{t('queue.ahead')}</div></div>
            <div className="stat blue"><div className="num">~21m</div><div className="label">Estimated wait</div></div>
            <div className="stat"><div className="num">#12</div><div className="label">Consultation Room B</div></div>
          </div>
        </>
      )}

      {!loading && firebaseReady && (!queue || !queue.entries?.length) && (
        <div className="card empty-state">
          <div className="big">🔢</div>
          <p>The queue hasn't opened yet today, or you haven't checked in. Ask the AI receptionist: "Check me in for my appointment".</p>
        </div>
      )}

      {!loading && firebaseReady && queue && (
        <div className="queue-hero">
          <div style={{ fontSize: '1.05rem', opacity: 0.9 }}>CareLingo Demo Clinic (KL) — today</div>
          {myEntry ? (
            <>
              <div className="q-num">#{myEntry.number}</div>
              <div className="q-sub">{t('queue.nowServing')}: <strong>#{queue.currentServing}</strong></div>
              <div className="q-sub">{ahead > 0 ? `${ahead} ${t('queue.ahead')}` : "It's your turn — please proceed!"}</div>
            </>
          ) : (
            <div className="q-sub">{t('queue.notInQueue')}</div>
          )}
        </div>
      )}
    </div>
  );
}
