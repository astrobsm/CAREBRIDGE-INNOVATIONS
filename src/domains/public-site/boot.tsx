/**
 * Standalone start-up for the public website (/astrohealth and below),
 * loaded by src/main.tsx (or directly by astrohealth.html) instead of the
 * EMR: no AuthProvider, no supabase-js, no device database, no cloud sync,
 * no demo data. It talks to the server only through ./api.ts.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import SiteApp from './site/SiteApp';
import '../../index.css';
import './site/site.css';

export const SITE_TITLE = 'AstroHealth Services — Home Care';

export function applySiteHead(doc: Document = document) {
  // The EMR's install prompt and app manifest are not for the public site.
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  const theme = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (theme) theme.content = '#02040c';
  if (!doc.title || /AstroHEALTH - Innovations/i.test(doc.title)) doc.title = SITE_TITLE;
}

class SiteErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Website] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{SITE_TITLE}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong showing this page. Please reload.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#1d4ed8', color: '#fff', fontWeight: 600 }}>Reload</button>
      </div>
    );
  }
}

applySiteHead();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <SiteErrorBoundary>
      <SiteApp />
    </SiteErrorBoundary>
  </React.StrictMode>,
);
