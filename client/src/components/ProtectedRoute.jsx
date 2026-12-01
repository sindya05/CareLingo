import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Route guard: requires login and (optionally) a specific role.
 * Frontend guard only — real enforcement is Firestore rules + backend token checks.
 */
export default function ProtectedRoute({ role, children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span className="badge">Loading…</span>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) {
    return (
      <div className="page" style={{ maxWidth: 520 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '3rem' }}>🚫</div>
          <h1>Access restricted</h1>
          <p style={{ color: 'var(--muted)' }}>
            This portal requires the <strong>{role}</strong> role. You are signed in as{' '}
            <strong>{user.role}</strong>.
          </p>
        </div>
      </div>
    );
  }
  return children;
}
