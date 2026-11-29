/**
 * Standalone start-up for /ward-review/<token>, loaded by src/main.tsx
 * instead of the EMR (src/bootEmr.tsx).
 *
 * None of the EMR's start-up: no AuthProvider, no supabase-js, no device
 * database, no cloud sync, no demo data. It talks to the server only through
 * ./api.ts (three RPCs with plain fetch and the anon key).
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import WardReviewApp, { WARD_PAGE_TITLE } from './WardReviewApp';
import '../../../index.css';

/** Keep the page out of search engines and referrers, and off home screens. */
export function applyWardReviewHead(doc: Document = document) {
  const meta = (name: string, content: string) => {
    let m = doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) { m = doc.createElement('meta'); m.name = name; doc.head.appendChild(m); }
    m.content = content;
  };
  meta('robots', 'noindex, nofollow, noarchive');
  meta('referrer', 'no-referrer');
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  doc.title = WARD_PAGE_TITLE;
}

class WardErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Ward review] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{WARD_PAGE_TITLE}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong. Your entries are kept in this tab — reload to continue.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#115e59', color: '#fff', fontWeight: 600 }}>
          Reload
        </button>
      </div>
    );
  }
}

applyWardReviewHead();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WardErrorBoundary>
      <WardReviewApp />
    </WardErrorBoundary>
  </React.StrictMode>,
);
