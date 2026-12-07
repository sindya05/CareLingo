import { Component } from 'react';

/** Catches runtime errors in child components and shows a friendly recovery screen
 *  instead of a blank page. Elderly-friendly: big buttons, clear language. */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, message: String(error?.message || error), stack: String(error?.stack || '') };
  }

  componentDidCatch(error, info) {
    console.error('[CareLingo] UI error caught by boundary:', error?.message, info?.componentStack || '');
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="page" style={{ maxWidth: 520 }}>
          <div className="card" style={{ textAlign: 'center' }}>
            <div style={{ fontSize: '3rem' }}>😔</div>
            <h1>Something went wrong</h1>
            <p style={{ color: 'var(--muted)' }}>
              This screen had a problem. Your saved information is safe. Please try going back to the home page.
            </p>
            <p style={{ color: 'var(--muted)', fontSize: '0.85rem' }}>{this.state.message.slice(0, 200)}<pre style={{ fontSize: '0.7rem', whiteSpace: 'pre-wrap', textAlign: 'left', color: 'var(--muted)' }}>{this.state.stack?.slice(0, 900)}</pre></p>
            <div style={{ display: 'flex', gap: '0.8rem', justifyContent: 'center', flexWrap: 'wrap', marginTop: '1rem' }}>
              <button
                className="btn btn-primary btn-lg"
                onClick={() => { this.setState({ hasError: false, message: '' }); window.location.hash = '#/app'; }}
              >
                🏠 Go to home page
              </button>
              <button className="btn btn-secondary" onClick={() => window.location.reload()}>
                🔄 Reload the app
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
