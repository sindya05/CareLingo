import DemoBanner from '../../components/DemoBanner';

export default function HelpPage() {
  return (
    <div className="page" style={{ maxWidth: 560 }}>
      <div className="page-title"><span style={{ fontSize: '1.8rem' }}>🙋</span><h1>Help & Support</h1></div>
      <DemoBanner>Demonstration contact flow. Real staff messaging arrives in a later phase.</DemoBanner>

      <div className="card" style={{ marginBottom: '1.2rem' }}>
        <h3>Talk to a real person</h3>
        <p style={{ color: 'var(--muted)' }}>
          If the AI receptionist cannot help you, request a human assistant. Clinic staff will be notified.
        </p>
        <button
          className="btn btn-primary btn-lg"
          style={{ width: '100%' }}
          onClick={() => alert('Demo: in the full build this sends an assistance request to clinic staff (Phase 5+).')}
        >
          🙋 Request human assistance
        </button>
      </div>

      <div className="card">
        <h3>Frequently asked</h3>
        <p><strong>Can I speak any language?</strong><br />Yes — English, Bahasa Melayu, Tamil and Mandarin. Mixed sentences are fine too.</p>
        <p><strong>Do I need to type?</strong><br />No. Everything can be done by voice once speech services are integrated (Phase 4).</p>
        <p><strong>Is my family able to see everything?</strong><br />No. Only what you permit, and you can revoke access anytime.</p>
      </div>
    </div>
  );
}
