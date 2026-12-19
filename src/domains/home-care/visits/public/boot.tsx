/**
 * Standalone start-up for /home-care-visit/<token>, loaded by src/main.tsx
 * instead of the EMR. No AuthProvider, no supabase-js, no device database,
 * no cloud sync: three anonymous RPCs through ./api.ts.
 */

import React from 'react';
import ReactDOM from 'react-dom/client';
import VisitLogApp, { VISIT_PAGE_TITLE } from './VisitLogApp';
import FamilyApp, { FAMILY_PAGE_TITLE } from '../../family/public/FamilyApp';
import LabLinkApp, { LAB_PAGE_TITLE } from '../../labs/public/LabLinkApp';
import { isHomeCareFamilyPath, isHomeCareLabPath } from '../route';
import '../../../../index.css';

function applyHead(doc: Document = document) {
  const meta = (name: string, content: string) => {
    let m = doc.querySelector<HTMLMetaElement>(`meta[name="${name}"]`);
    if (!m) { m = doc.createElement('meta'); m.name = name; doc.head.appendChild(m); }
    m.content = content;
  };
  meta('robots', 'noindex, nofollow, noarchive');
  meta('referrer', 'no-referrer');
  doc.querySelectorAll('link[rel="manifest"]').forEach(l => l.remove());
  doc.title = FAMILY ? FAMILY_PAGE_TITLE : LAB ? LAB_PAGE_TITLE : VISIT_PAGE_TITLE;
}

/** /home-care-visit/family/<token>: the family's task page instead of the visit log. */
const FAMILY = isHomeCareFamilyPath(window.location.pathname);
/** /home-care-visit/lab/<token>: a lab person's samples and results. */
const LAB = !FAMILY && isHomeCareLabPath(window.location.pathname);

class VisitErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error) { console.error('[Home care visit] Crashed:', error.message); }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 24, fontFamily: 'sans-serif', maxWidth: 480, margin: '0 auto' }}>
        <h1 style={{ fontSize: 20, fontWeight: 700 }}>{FAMILY ? FAMILY_PAGE_TITLE : LAB ? LAB_PAGE_TITLE : VISIT_PAGE_TITLE}</h1>
        <p style={{ margin: '12px 0' }}>{FAMILY || LAB ? 'Something went wrong. Entries not yet sent are kept on this phone — reload the page to continue.' : 'Something went wrong. Your visit in progress is kept on this phone — reload the page to continue.'}</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 48, padding: '0 16px', borderRadius: 12, background: '#115e59', color: '#fff', fontWeight: 600 }}>Reload</button>
      </div>
    );
  }
}

applyHead();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <VisitErrorBoundary>
      {FAMILY ? <FamilyApp /> : LAB ? <LabLinkApp /> : <VisitLogApp />}
    </VisitErrorBoundary>
  </React.StrictMode>,
);
