import { Navigate, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

/**
 * Route guard: requires login and (optionally) a specific role.
 * Frontend guard only — real enforcement is Firestore rules + backend token checks.
 */
export default function ProtectedRoute({ role, children }) {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span className="badge">Loading…</span>
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;
  if (role && user.role !== role) {
    const isPatient = user.role === 'patient';
    const correctPath = isPatient ? '/app' : '/family';
    return (
      <div className="page" style={{ maxWidth: 520 }}>
        <div className="card" style={{ textAlign: 'center' }}>
          <div style={{ fontSize: '3rem' }}>🚫</div>
          <h1>Access restricted</h1>
          <p style={{ color: 'var(--muted)' }}>
            This portal requires the <strong>{role}</strong> role. You are signed in as{' '}
            <strong>{user.role}</strong>{user.name ? ` (${user.name})` : ''}.
          </p>
          <p style={{ color: 'var(--muted)', fontSize: '0.92rem' }}>
            This usually happens when two portals are opened in the same browser —
            both tabs share one sign-in. Use two different browsers (or one normal +
            one private window) to stay signed in as both patient and family member.
          </p>
          <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'center', flexWrap: 'wrap', marginTop: '0.8rem' }}>
            <button
              className="btn btn-secondary"
              style={{ minHeight: 48 }}
              onClick={async () => {
                await logout();
                navigate('/login', { replace: true });
              }}
            >
              🔄 Log out &amp; switch account
            </button>
            <button
              className="btn btn-primary"
              style={{ minHeight: 48 }}
              onClick={() => navigate(correctPath, { replace: true })}
            >
              {isPatient ? '🏠 Go to My Patient Portal' : '👨‍👩‍👧 Go to My Family Portal'}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return children;
}
