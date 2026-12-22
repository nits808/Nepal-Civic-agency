import React from 'react';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('Caught by ErrorBoundary:', error, errorInfo);
  }

  resetError = () => {
    this.setState({ hasError: false, error: null });
    this.props.onReset?.();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          role="alert"
          style={{
            padding: '2rem',
            textAlign: 'center',
            color: 'var(--text-1)',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: '12px',
            margin: '1rem',
          }}
        >
          <h2 style={{ color: '#ef4444', marginBottom: '0.5rem' }}>Oops, something went wrong</h2>
          <p style={{ color: 'var(--text-2)', marginBottom: '1rem' }}>
            We encountered an unexpected error loading this module.
          </p>
          <pre
            style={{
              textAlign: 'left',
              background: 'var(--bg-raised)',
              color: 'var(--text-2)',
              border: '1px solid var(--border)',
              padding: '1rem',
              borderRadius: '8px',
              overflowX: 'auto',
              fontSize: '0.8rem',
              maxWidth: '720px',
              margin: '0 auto 1rem',
            }}
          >
            {this.state.error?.toString()}
          </pre>
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={this.resetError}>
              Try Again
            </button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              Reload App
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
