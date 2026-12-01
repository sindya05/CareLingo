import { useState } from 'react';
import DemoBanner from '../../components/DemoBanner';

export default function QueuePage() {
  const [checkedIn, setCheckedIn] = useState(false);

  // Demo queue state — real-time Firestore sync arrives in Phase 5
  const myNumber = 12;
  const serving = checkedIn ? 9 : 8;
  const ahead = myNumber - serving - 1;
  const totalAheadAtCheckIn = 3;
  const estWait = ahead * 7;

  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🔢</span><h1>Digital Queue</h1></div>
      <DemoBanner>
        Static demonstration queue — real-time updates sync with the clinic portal in Phase 5.
      </DemoBanner>

      <div className="queue-hero">
        <div style={{ fontSize: '1.05rem', opacity: 0.9 }}>Your number at CareLingo Demo Clinic (KL)</div>
        <div className="q-num">{myNumber}</div>
        <div className="q-sub">Now serving: <strong>{serving}</strong></div>
      </div>

      <div className="grid grid-3" style={{ margin: '1.3rem 0' }}>
        <div className="stat"><div className="num">{Math.max(ahead, 0)}</div><div className="label">Patients ahead</div></div>
        <div className="stat blue"><div className="num">{ahead > 0 ? `~${estWait}m` : 'Now'}</div><div className="label">Estimated wait</div></div>
        <div className="stat"><div className="num">#12</div><div className="label">Consultation Room B</div></div>
      </div>

      <div className="card" style={{ marginBottom: '1.3rem' }}>
        <p style={{ fontWeight: 700 }}>Queue progress</p>
        <div className="progress-track" aria-label="Queue progress">
          <div
            className="progress-fill"
            style={{ width: `${Math.min(100, Math.round(((totalAheadAtCheckIn - Math.max(ahead, 0)) / totalAheadAtCheckIn) * 100))}%` }}
          />
        </div>
        <p style={{ color: 'var(--muted)', fontSize: '0.95rem', marginTop: 8 }}>
          {ahead > 0 ? `${ahead} patient${ahead > 1 ? 's' : ''} before your turn` : "It's almost your turn — please head to Room B!"}
        </p>
      </div>

      {!checkedIn ? (
        <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={() => setCheckedIn(true)}>
          ✅ Check in for my appointment
        </button>
      ) : (
        <div style={{ display: 'grid', gap: '0.8rem' }}>
          <div className="notice">🔔 Voice announcements will call your number when it is near (Phase 5).</div>
          <div style={{ display: 'flex', gap: '0.8rem' }}>
            <button className="btn btn-secondary" onClick={() => alert('Demo: the receptionist will repeat the queue status aloud in the full build.')}>🔊 Announce queue</button>
            <button className="btn btn-danger" onClick={() => setCheckedIn(false)}>Cancel check-in</button>
          </div>
        </div>
      )}
    </div>
  );
}
