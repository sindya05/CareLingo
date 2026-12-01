import { Link } from 'react-router-dom';
import Logo from '../components/Logo';

export default function Splash() {
  return (
    <div className="splash">
      <div className="splash-ring">
        <Logo size={64} light />
      </div>
      <div>
        <h1>CareLingo</h1>
        <p className="tagline">Healthcare begins with your voice.</p>
      </div>
      <Link to="/language" className="btn btn-lg" style={{ background: '#fff', color: '#0f766e' }}>
        Get Started →
      </Link>
      <p style={{ fontSize: '0.9rem', opacity: 0.85 }}>
        A demo build for the ILMUcode Jom Bina Hackathon 2026
      </p>
    </div>
  );
}
