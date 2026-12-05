/**
 * Standalone start-up for the two OPEN home-care forms, loaded by
 * src/main.tsx instead of the EMR (src/bootEmr.tsx):
 *   /home-care-apply  -> ApplyApp (apply for home care)
 *   /home-care-join   -> JoinApp  (join the home-care team)
 *
 * None of the EMR's start-up: no AuthProvider, no supabase-js, no device
 * database, no cloud sync. It talks to the server only through
 * ./intakeApi.ts (three RPCs with plain fetch and the anon key).
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import { homeCareIntakeKind } from '../route';
import ApplyApp, { APPLY_TITLE } from './ApplyApp';
import JoinApp, { JOIN_TITLE } from './JoinApp';
import '../../../index.css';

export function applyIntakeHead(title: string, doc: Document = document) {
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

class IntakeErrorBoundary extends React.Component<{ title: string; children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Home care form] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{this.props.title}</h1>
        <p style={{ margin: '12px 0' }}>Something went wrong. Reload the page — your answers are kept in this tab.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#115e59', color: '#fff', fontWeight: 600 }}>
          Reload
        </button>
      </div>
    );
  }
}

const kind = homeCareIntakeKind(window.location.pathname) ?? 'apply';
const title = kind === 'join' ? JOIN_TITLE : APPLY_TITLE;
applyIntakeHead(title);

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <IntakeErrorBoundary title={title}>
      {kind === 'join' ? <JoinApp /> : <ApplyApp />}
    </IntakeErrorBoundary>
  </React.StrictMode>,
);
