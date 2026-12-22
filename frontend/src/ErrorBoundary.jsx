import React from 'react';
import { UI } from './i18n/dictionaries.js';
import { LANG_STORAGE_KEY } from './context/LanguageContext.jsx';

function detectErrorLang() {
  if (typeof document !== 'undefined' && document.documentElement?.lang === 'ne') {
    return 'ne';
  }
  try {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    if (hash.startsWith('#/editor') || hash.startsWith('#/sources')) return 'en';
    const saved = localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === 'ne') return 'ne';
  } catch {
    // ignore storage errors
  }
  return 'en';
}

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
      const lang = detectErrorLang();
      const strings = UI[lang] || UI.en;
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
          <h2 style={{ color: '#ef4444', marginBottom: '0.5rem' }}>{strings.errorTitle}</h2>
          <p style={{ color: 'var(--text-2)', marginBottom: '1rem' }}>
            {strings.errorBody}
          </p>
          {lang !== 'ne' && (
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
          )}
          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-primary" onClick={this.resetError}>
              {strings.tryAgain}
            </button>
            <button type="button" className="btn" onClick={() => window.location.reload()}>
              {strings.reloadApp}
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
