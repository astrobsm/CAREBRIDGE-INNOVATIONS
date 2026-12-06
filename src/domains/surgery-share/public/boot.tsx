/**
 * Standalone start-up for /surgery-link/<token>, loaded by src/main.tsx
 * instead of the EMR: no AuthProvider, no supabase-js, no device database,
 * no cloud sync. It talks to the server only through ./api.ts.
 */
import React from 'react';
import ReactDOM from 'react-dom/client';
import SurgeryLinkApp, { SURGERY_PAGE_TITLE } from './SurgeryLinkApp';
import '../../../index.css';

export function applySurgeryLinkHead(doc: Document = document) {
  const meta = (name: string, content: string) => {
    let m = doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) { m = doc.createElement('meta'); m.name = name; doc.head.appendChild(m); }
    m.content = content;
  };
  meta('robots', 'noindex, nofollow, noarchive');
  meta('referrer', 'no-referrer');
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  doc.title = SURGERY_PAGE_TITLE;
}

class LinkErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Surgery link] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{SURGERY_PAGE_TITLE}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong. Your entries are kept in this tab — reload to continue.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#1d4ed8', color: '#fff', fontWeight: 600 }}>Reload</button>
      </div>
    );
  }
}

applySurgeryLinkHead();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LinkErrorBoundary>
      <SurgeryLinkApp />
    </LinkErrorBoundary>
  </React.StrictMode>,
);
