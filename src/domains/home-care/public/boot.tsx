/**
 * Standalone start-up for /home-care-link/<token>, loaded by src/main.tsx
 * instead of the EMR (src/bootEmr.tsx).
 *
 * None of the EMR's start-up: no AuthProvider, no supabase-js, no device
 * database, no cloud sync. It talks to the server only through ./api.ts
 * (three RPCs with plain fetch and the anon key).
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import HomeCareLinkApp, { PAGE_TITLE } from './HomeCareLinkApp';
import '../../../index.css';

export function applyLinkHead(doc: Document = document) {
  const meta = (name: string, content: string) => {
    let m = doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) { m = doc.createElement('meta'); m.name = name; doc.head.appendChild(m); }
    m.content = content;
  };
  meta('robots', 'noindex, nofollow, noarchive');
  meta('referrer', 'no-referrer');
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  doc.title = PAGE_TITLE;
}

class LinkErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Home care link] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{PAGE_TITLE}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong. Reload the page to continue.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#115e59', color: '#fff', fontWeight: 600 }}>
          Reload
        </button>
      </div>
    );
  }
}

applyLinkHead();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LinkErrorBoundary>
      <HomeCareLinkApp />
    </LinkErrorBoundary>
  </React.StrictMode>,
);
