import { useState } from 'react';
import DemoBanner from '../../components/DemoBanner';

const FIELDS = [
  { key: 'hospital', label: 'Hospital / Clinic' },
  { key: 'date', label: 'Appointment date' },
  { key: 'time', label: 'Appointment time' },
  { key: 'department', label: 'Department' },
  { key: 'doctor', label: 'Doctor (if shown)' },
];

export default function ScannerPage() {
  const [scanning, setScanning] = useState(false);
  const [extracted, setExtracted] = useState(null);
  const [edited, setEdited] = useState(null);
  const [history, setHistory] = useState([]);
  const [confirmedNote, setConfirmedNote] = useState('');

  // Simulated OCR result — real camera + OCR engine arrives in Phase 6
  const runScan = (source) => {
    setScanning(true);
    setTimeout(() => {
      const demo = {
        hospital: 'Hospital Sejahtera',
        date: '2026-12-10',
        time: '10:30',
        department: 'Cardiology',
        doctor: 'Dr. Rajan Kumar',
      };
      setExtracted(demo);
      setEdited({ ...demo });
      setScanning(false);
      setConfirmedNote('');
    }, 1800);
    setSource(source);
  };

  const [source, setSource] = useState('');

  const save = () => {
    const record = { ...edited, id: Date.now(), source };
    setHistory([record, ...history]);
    setExtracted(null);
    setEdited(null);
    setConfirmedNote('Saved to your scanned card history (demo). It is marked as an externally issued appointment, not a CareLingo booking.');
  };

  const remove = (id) => setHistory(history.filter((h) => h.id !== id));

  return (
    <div className="page" style={{ maxWidth: 680 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🎫</span><h1>Scan Appointment Card</h1></div>
      <DemoBanner>
        OCR is <strong>simulated</strong> in this build — a fixed example card is "extracted" so you can
        preview the flow. Camera capture and a real OCR engine are planned for Phase 6.
      </DemoBanner>

      <div className="camera-frame">
        <div className="scan-frame" />
        {scanning && <div className="scan-line" />}
        <div className="camera-empty">
          {scanning ? '📷 Scanning card…' : '📷 Camera preview will appear here (Phase 6)'}
        </div>
      </div>

      {!extracted && (
        <div style={{ display: 'flex', gap: '0.9rem', margin: '1.2rem 0' }}>
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => runScan('camera')} disabled={scanning}>
            📸 Capture
          </button>
          <button className="btn btn-secondary" style={{ flex: 1 }} onClick={() => runScan('upload')} disabled={scanning}>
            🖼️ Upload from gallery
          </button>
        </div>
      )}

      {extracted && edited && (
        <div className="card" style={{ marginTop: '1.2rem' }}>
          <h3>Extracted information — please check ✋</h3>
          {FIELDS.map((f) => {
            const uncertain = f.key === 'doctor' && !edited[f.key];
            return (
              <div className="field" key={f.key}>
                <label htmlFor={f.key}>
                  {f.label} {uncertain && <span className="badge badge-warn">not found — please fill</span>}
                </label>
                <input
                  id={f.key}
                  className="input"
                  value={edited[f.key] || ''}
                  onChange={(e) => setEdited({ ...edited, [f.key]: e.target.value })}
                />
              </div>
            );
          })}
          <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={save}>✅ Confirm & save</button>
            <button className="btn btn-ghost" onClick={() => alert('Demo: details will be read aloud in your language once text-to-speech is integrated (Phase 4).')}>🔊 Read aloud</button>
            <button className="btn btn-ghost" onClick={() => alert('Demo: translation controls arrive with the language engine (Phase 4).')}>🌐 Translate</button>
            <button className="btn btn-danger" onClick={() => { setExtracted(null); setEdited(null); }}>Discard</button>
          </div>
        </div>
      )}

      {confirmedNote && <div className="notice" style={{ marginTop: '1rem' }}>{confirmedNote}</div>}

      <h2 style={{ fontSize: '1.25rem', margin: '1.8rem 0 0.8rem' }}>Scanned card history</h2>
      {history.length === 0 ? (
        <div className="card empty-state">
          <div className="big">🗂️</div>
          <p>No scanned cards yet. Capture your physical appointment card above.</p>
        </div>
      ) : (
        <div className="grid" style={{ gap: '0.8rem' }}>
          {history.map((h) => (
            <div className="list-item" key={h.id}>
              <span className="icon">🎫</span>
              <div className="body">
                <div className="title">{h.hospital} — {h.department}</div>
                <div className="sub">{h.date} at {h.time} · {h.doctor || 'Doctor unspecified'} · via {h.source === 'camera' ? 'camera' : 'upload'}</div>
              </div>
              <button className="btn btn-danger" style={{ padding: '0.4rem 1rem', minHeight: 40 }} onClick={() => remove(h.id)}>Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
