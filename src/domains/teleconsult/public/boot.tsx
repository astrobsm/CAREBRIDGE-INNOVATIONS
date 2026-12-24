/**
 * Standalone start-up for the patient's teleconsultation pages, loaded by
 * src/main.tsx instead of the EMR:
 *   /teleconsult/book            BookApp
 *   /teleconsult/visit/<token>   VisitApp
 *   /teleconsult/help            HelpApp
 * No AuthProvider, no supabase-js, no device database, no sync: the pages
 * talk to the server only through ./api.ts (anonymous RPCs, plain fetch).
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { isTeleconsultHelpPath, teleconsultTokenFromPath } from '../route';
import BookApp, { BOOK_TITLE } from './BookApp';
import HelpApp, { HELP_PAGE_TITLE } from './HelpApp';
import VisitApp, { VISIT_TITLE } from './VisitApp';
import '../../../index.css';

/** Not indexed, no referrer, no install prompt (the EMR's manifest). */
export function applyTeleconsultHead(title: string, doc: Document = document) {
  const meta = (name: string, content: string) => {
    let m = doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) { m = doc.createElement('meta'); m.name = name; doc.head.appendChild(m); }
    m.content = content;
  };
  meta('robots', 'noindex, nofollow, noarchive');
  meta('referrer', 'no-referrer');
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  doc.title = title;
}

class TeleconsultErrorBoundary extends React.Component<{ title: string; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Teleconsultation page] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{this.props.title}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong. Reload the page. What you typed is kept in this tab.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#0f766e', color: '#fff', fontWeight: 600 }}>
          Reload
        </button>
      </div>
    );
  }
}

const isHelp = isTeleconsultHelpPath(window.location.pathname);
const isVisit = !isHelp && (teleconsultTokenFromPath(window.location.pathname) !== null || window.location.pathname.toLowerCase().startsWith('/teleconsult/visit'));
const title = isHelp ? HELP_PAGE_TITLE : isVisit ? VISIT_TITLE : BOOK_TITLE;
applyTeleconsultHead(title);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <TeleconsultErrorBoundary title={title}>
      {isHelp ? <HelpApp /> : isVisit ? <VisitApp /> : <BookApp />}
    </TeleconsultErrorBoundary>
  </React.StrictMode>,
);
