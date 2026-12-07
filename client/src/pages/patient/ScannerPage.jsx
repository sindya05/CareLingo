import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import DemoBanner from '../../components/DemoBanner';
import { tFor } from '../../i18n/strings';
import { useApp, LANGUAGES } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { useCareLingoTts } from '../../hooks/useCareLingoVoice';
import { prepareImage, extractCard, saveScannedAppointment } from '../../services/scannerClient';

const FIELD_LABELS = {
  hospitalName: 'Hospital / Clinic',
  patientName: 'Patient name',
  date: 'Appointment date',
  time: 'Appointment time',
  department: 'Department',
  doctorName: 'Doctor',
  reference: 'Reference number',
  room: 'Room / Counter',
  address: 'Hospital address',
  instructions: 'Instructions',
  handwritten: 'Handwritten notes',
};

const EMPTY_FIELDS = Object.fromEntries(Object.keys(FIELD_LABELS).map((k) => [k, '']));

/** Heuristic ISO date extraction for confirmedDateIso (patient-confirmed only). */
function guessIso(text) {
  if (!text) return null;
  const m = String(text).match(/(\d{4})-(\d{2})-(\d{2})/);
  if (m) return m[0];
  const m2 = String(text).match(/(\d{1,2})\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(\d{4})?/i);
  if (m2) {
    const months = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
    const month = months[m2[2].slice(0, 3).toLowerCase()];
    const day = parseInt(m2[1], 10);
    let year = m2[3] ? parseInt(m2[3], 10) : new Date().getFullYear();
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }
  return null;
}

let lastSummaryRef = { current: '' };

export default function ScannerPage() {
  const { language } = useApp();
  const t = tFor(language);
  const { user } = useAuth();
  const tts = useCareLingoTts({ language, slow: false });
  const cameraInputRef = useRef(null);
  const uploadInputRef = useRef(null);
  const [imageBlob, setImageBlob] = useState(null);
  const [imageUrl, setImageUrl] = useState(null);
  const [phase, setPhase] = useState('capture'); // capture|processing|review
  const [fields, setFields] = useState(EMPTY_FIELDS);
  const [quality, setQuality] = useState(null);
  const [extractError, setExtractError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState(null);
  const [reminder, setReminder] = useState('none');
  const [consentGiven, setConsentGiven] = useState(() => sessionStorage.getItem('cl_scan_consent') === 'yes');
  const fileInputRef = useRef(null);
  const [pendingFile, setPendingFile] = useState(null);

  const handleFile = async (file) => {
    setExtractError('');
    if (!file) return;
    if (!file.type.startsWith('image/')) { setExtractError('Please choose an image file (JPG, PNG or WebP).'); return; }
    if (file.size > 12 * 1024 * 1024) { setExtractError('Image too large. Please retake or choose a smaller photo (max 12 MB).'); return; }
    try {
      const blob = await prepareImage(file);
      setImageBlob(blob);
      setImageUrl(URL.createObjectURL(blob));
      setPhase('processing');
      await runExtraction(blob);
    } catch (err) {
      setPhase('capture');
      setExtractError('Could not read that image. Please try a different photo.');
    }
  };

  const runExtraction = async (blob) => {
    setExtractError('');
    setPhase('processing');
    try {
      const result = await extractCard(blob, language || 'en');
      if (!result.foundText) {
        setPhase('capture');
        setExtractError('No readable text found. The photo may be blurry, dark or cropped — please retake the card in good light with all edges visible.');
        return;
      }
      setFields({ ...EMPTY_FIELDS, ...Object.fromEntries(Object.entries(result.fields).filter(([, v]) => v)) });
      setQuality(result);
      setPhase('review');
      // Automatic spoken summary in the patient's language — elderly patients shouldn't
      // need to press Listen per field. Fires once extraction succeeds.
      if (result.spokenSummary) {
        setTimeout(() => { tts.stop(); tts.speak(result.spokenSummary); }, 600);
      }
    } catch (err) {
      setPhase('capture');
      const msgs = {
        image_too_large: 'Image too large. Please retake with a smaller size.',
        unsupported_type: 'Unsupported image type.',
        vision_busy: 'The reading service is busy — please try again.',
        speech_out_of_credits: 'Card reading is temporarily unavailable (out of credits).',
        ai_timeout: 'Reading took too long. Please try again.',
      };
      setExtractError(err.code === 'ai_not_configured' ? 'Scanner service is not configured.' : (msgs[err.code] || err.message || 'Extraction failed. Please try again.'));
      if (err.code !== 'vision_busy') setPhase('capture');
    }
  };

  const onCameraCapture = (e) => {
    const file = e.target.files?.[0];
    if (file) handleFile(file);
    e.target.value = '';
  };

  const retake = () => {
    setImageBlob(null);
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setImageUrl(null);
    setFields(EMPTY_FIELDS);
    setQuality(null);
    setSavedId(null);
    setPhase('capture');
    fileInputRef.current?.click();
  };

  const speakField = (label, value) => {
    if (!value) return;
    tts.stop();
    tts.speak(`${label}: ${value}`);
  };

  const speakSummary = () => {
    tts.stop();
    const parts = [];
    if (fields.hospitalName) parts.push(`Your appointment is at ${fields.hospitalName}`);
    if (fields.date) parts.push(`on ${fields.date}`);
    if (fields.time) parts.push(`at ${fields.time}`);
    if (fields.department) parts.push(`in the ${fields.department} department`);
    if (fields.doctorName) parts.push(`with ${fields.doctorName}`);
    const sentence = parts.join(', ') + '.';
    lastSummaryRef.current = sentence;
    tts.speak(sentence);
  };

  const confirmSave = async () => {
    setSaving(true);
    try {
      const iso = guessIso(fields.date);
      const res = await saveScannedAppointment({
        fields,
        languages: quality?.languages || [],
        reminder,
        confirmedDateIso: iso,
        source: 'camera_or_upload',
      });
      if (res.ok) { setSavedId(res.id); setFields(EMPTY_FIELDS); setPhase('capture'); setImageUrl(null); }
      else setExtractError(res.error || 'Could not save.');
    } catch (err) {
      setExtractError(err.message || 'Could not save.');
    } finally {
      setSaving(false);
    }
  };

  const uncertain = (f) => quality?.confidence?.[f] === 'low' || quality?.confidence?.[f] === 'medium';

  return (
    <div className="page" style={{ maxWidth: 680 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🎫</span><h1>{t('scan.title')}</h1></div>

      {/* Consent before sending card images to the vision service */}
      {!consentGiven && (
        <div className="card" style={{ marginBottom: '1.2rem' }}>
          <h3>📷 {t('scan.explain')}</h3>
          <p style={{ color: 'var(--muted)', fontSize: '0.98rem' }}>
            A photo of your appointment card is sent securely to our AI vision service (ILMU) to read
            the text. The photo is <strong>never stored</strong> by CareLingo and only the extracted
            details you confirm are saved to your account.
          </p>
          <button className="btn btn-primary" onClick={() => { sessionStorage.setItem('cl_scan_consent', 'yes'); setConsentGiven(true); }}>
            ✅ Allow card scanning
          </button>
        </div>
      )}

      {consentGiven && phase === 'capture' && (
        <>
          <div className="notice" style={{ marginBottom: '1.2rem' }}>
            📸 Take a photo of your appointment card in good light with all edges visible.
          </div>
          <div className="grid grid-2" style={{ marginBottom: '1.2rem' }}>
            <button className="btn btn-primary btn-lg" onClick={() => cameraInputRef.current?.click()} disabled={!imageBlob && false}>
              📷 Take photo
            </button>
            <button className="btn btn-secondary btn-lg" onClick={() => uploadInputRef.current?.click()}>
              🖼️ Upload from gallery
            </button>
          </div>
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={onCameraCapture} />
          <input ref={uploadInputRef} type="file" accept="image/*" style={{ display: 'none' }} onChange={onCameraCapture} />
        </>
      )}

      {phase === 'processing' && (
        <div className="card empty-state">
          <div className="big">🔍</div>
          <p><strong>{t('scan.reading')}</strong></p>
          <p style={{ color: 'var(--muted)' }}>This usually takes a few seconds.</p>
          {imageUrl && <img src={imageUrl} alt="Your appointment card" style={{ maxWidth: '100%', borderRadius: 12, marginTop: 12 }} />}
          <button className="btn btn-ghost" style={{ marginTop: 12 }} onClick={() => { setPhase('capture'); setImageUrl(null); }}>
            ✖ Cancel scanning
          </button>
        </div>
      )}

      {extractError && (
        <div className="notice" style={{ marginBottom: '1rem', borderColor: '#fecaca', background: '#fef2f2', color: '#b91c1c' }}>
          ⚠️ {extractError}
        </div>
      )}

      {phase === 'review' && (
        <>
          {imageUrl && (
            <div style={{ marginBottom: '1rem' }}>
              <img src={imageUrl} alt="Original appointment card" style={{ maxWidth: '100%', borderRadius: 12, border: '1px solid var(--line)' }} />
              <div style={{ display: 'flex', gap: '0.7rem', marginTop: '0.6rem' }}>
                <button className="btn btn-ghost" onClick={retake}>🔄 Retake / replace image</button>
              </div>
            </div>
          )}

          {quality?.quality && quality.quality !== 'good' && (
            <div className="notice" style={{ marginBottom: '1rem', borderColor: '#fcd34d', background: '#fffbeb', color: '#92400e' }}>
              📸 Image quality: <strong>{quality.quality}</strong>. {quality.qualityNote} Please double-check the extracted fields below.
            </div>
          )}

          <div className="card" style={{ marginBottom: '1.2rem' }}>
            <h3>✅ {t('scan.review')}</h3>
            <p style={{ color: 'var(--muted)', fontSize: '0.92rem', marginBottom: '1rem' }}>
              ⚠ marks fields the AI was unsure about — please correct them before saving.
              Nothing is saved until you press Confirm.
            </p>
            {SCAN_ORDER.map((f) => {
              const val = fields[f] || '';
              const flag = uncertain(f) ? ' ⚠' : (!val ? ' ⚠ missing' : '');
              return (
                <div className="field" key={f}>
                  <label htmlFor={`fld-${f}`}>
                    {FIELD_LABELS[f]}
                    {(uncertain(f) || !val) && (
                      <span style={{ fontWeight: 700, color: '#b45309' }}>{flag}</span>
                    )}
                  </label>
                  <input
                    id={`fld-${f}`}
                    className="input"
                    value={val}
                    onChange={(e) => setFields({ ...fields, [f]: e.target.value })}
                  />
                  <button className="btn btn-ghost" style={{ marginTop: 4, padding: '0.3rem 0.9rem', minHeight: 38 }} onClick={() => speakField(FIELD_LABELS[f], val)} disabled={!val}>
                    🔊 Listen
                  </button>
                </div>
              );
            })}
            <div style={{ display: 'flex', gap: '0.8rem', flexWrap: 'wrap', marginTop: '0.6rem' }}>
              <button className="btn btn-secondary" onClick={speakSummary}>🔊 Read all details aloud</button>
              <button className="btn btn-ghost" onClick={() => tts.stop()}>⏹ Stop</button>
              <button className="btn btn-ghost" onClick={() => { tts.stop(); tts.speak(lastSummaryRef.current || 'Details.'); }}>🐢 Repeat slowly</button>
            </div>
          </div>

          <div className="card" style={{ marginBottom: '1.2rem' }}>
            <div className="field">
              <label htmlFor="reminder">Reminder preference</label>
              <select id="reminder" className="select" value={reminder} onChange={(e) => setReminder(e.target.value)}>
                <option value="none">No reminder</option>
                <option value="week_before">One week before</option>
                <option value="day_before">One day before</option>
                <option value="hours_2_before">Two hours before</option>
                <option value="custom">Custom (set later)</option>
              </select>
              <p style={{ color: 'var(--muted)', fontSize: '0.88rem', margin: '0.3rem 0 0' }}>
                Your preference is saved with the appointment. Reminder notifications will be delivered in a later phase.
              </p>
            </div>
            <button className="btn btn-primary btn-lg" style={{ width: '100%' }} onClick={confirmSave} disabled={saving}>
              {saving ? 'Saving…' : '✅ Confirm & save appointment'}
            </button>
          </div>
        </>
      )}

      {savedId && (
        <div className="notice" style={{ marginBottom: '1rem', borderColor: '#a7f3d0', background: '#ecfdf5', color: '#047857' }}>
          ✅ Saved! <Link to="/app/scan/history">View your scanned appointments</Link>
        </div>
      )}

      <Link to="/app" className="btn btn-ghost">← Back to home</Link>
    </div>
  );
}

const SCAN_ORDER = ['hospitalName', 'patientName', 'date', 'time', 'department', 'doctorName', 'reference', 'room', 'address', 'instructions', 'handwritten'];
