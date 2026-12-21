/**
 * Standalone start-up for /family-briefing/<token>, loaded by src/main.tsx
 * instead of the EMR. No AuthProvider, no supabase-js, no device database,
 * no cloud sync: two anonymous RPCs through ./familyApi.ts.
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import FamilyBriefingApp, { FAMILY_PAGE_TITLE } from './FamilyBriefingApp';
import '../../../index.css';

function applyHead(doc: Document = document) {
  const meta = (name: string, content: string) => {
    let m = doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) { m = doc.createElement('meta'); m.name = name; doc.head.appendChild(m); }
    m.content = content;
  };
  meta('robots', 'noindex, nofollow, noarchive');
  meta('referrer', 'no-referrer');
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  doc.title = FAMILY_PAGE_TITLE;
}

class FamilyErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Family briefing] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{FAMILY_PAGE_TITLE}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong on this page. Please contact the clinic.</p>
      </div>
    );
  }
}

applyHead();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <FamilyErrorBoundary>
      <FamilyBriefingApp />
    </FamilyErrorBoundary>
  </React.StrictMode>,
);
