/**
 * Back / Forward in the app header, on every page inside the main layout.
 *
 * Forward is greyed out when there is nothing ahead. Browsers do not expose
 * that, so the tab's place in its history is tracked in sessionStorage (see
 * navHistory.ts). The index comes from react-router's history.state.idx, the
 * same number usePageTransition uses to pick its animation direction, so the
 * page animations are unchanged: Back still plays the "back" settle.
 *
 * On a page opened directly (a shared link, a bookmark) there is nothing in
 * the app behind it, so Back goes to the dashboard instead of leaving the app.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import { historyIndex } from '../motion/usePageTransition';
import {
  NAV_RECORD_KEY,
  backAction,
  canGoForward,
  parseNavRecord,
  recordNavigation,
  startNavRecord,
  type NavRecord,
} from './navHistory';

export const DASHBOARD_PATH = '/';

function currentIndex(): number | null {
  return typeof window === 'undefined' ? null : historyIndex(window.history.state);
}

/** Identifies this page load, so a record written by an earlier load is recognised. */
function documentId(): string {
  try {
    return String(performance.timeOrigin);
  } catch {
    return '';
  }
}

/** How this page was loaded: 'navigate', 'reload' or 'back_forward'. */
function documentLoadType(): string | null {
  try {
    const entry = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return entry?.type ?? null;
  } catch {
    return null;
  }
}

/** The record as the layout first shows: the stored one, unless a fresh page load made it stale. */
function initialRecord(): NavRecord {
  let stored: NavRecord | null = null;
  let sameDocument = false;
  try {
    const raw = window.sessionStorage.getItem(NAV_RECORD_KEY);
    stored = parseNavRecord(raw);
    sameDocument = Boolean(raw) && (JSON.parse(raw as string) as { doc?: string }).doc === documentId();
  } catch {
    stored = null;
  }
  // Signing out and in again, in the same page load, keeps the record (it was
  // cleared at sign-out); only a new page load is checked for how it began.
  return startNavRecord(stored, currentIndex(), sameDocument ? null : documentLoadType());
}

function writeRecord(rec: NavRecord): void {
  try {
    window.sessionStorage.setItem(NAV_RECORD_KEY, JSON.stringify({ ...rec, doc: documentId() }));
  } catch {
    // Private mode or storage full: the buttons still work for this page view.
  }
}

/** Forget this tab's record (on sign-out), so the next sign-in starts afresh. */
export function clearNavRecord(): void {
  try {
    window.sessionStorage.removeItem(NAV_RECORD_KEY);
  } catch {
    // Nothing to clear.
  }
}

/** The tab's history record, kept in step with every navigation. */
export function useNavHistory(): NavRecord {
  const location = useLocation();
  const navType = useNavigationType();
  const recRef = useRef<NavRecord | null>(null);
  if (recRef.current === null) recRef.current = initialRecord();
  const [rec, setRec] = useState<NavRecord>(recRef.current);
  const mounted = useRef(false);

  useLayoutEffect(() => {
    const prev = recRef.current as NavRecord;
    const next = mounted.current ? recordNavigation(prev, navType, currentIndex()) : prev;
    mounted.current = true;
    recRef.current = next;
    writeRecord(next);
    setRec(next);
  }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps

  return rec;
}

const buttonClass =
  'inline-flex items-center justify-center gap-1.5 min-w-[44px] min-h-[44px] px-2 sm:px-3 rounded-lg ' +
  'text-sm font-medium text-indigo-700 hover:bg-indigo-50 transition-colors ' +
  'focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ' +
  'disabled:text-gray-300 disabled:hover:bg-transparent disabled:cursor-not-allowed';

export default function BackForwardButtons() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const rec = useNavHistory();
  const back = backAction(rec, pathname === DASHBOARD_PATH);
  const forward = canGoForward(rec);

  const goBack = () => {
    if (back.type === 'history') navigate(-1);
    else if (back.type === 'home') navigate(DASHBOARD_PATH, { replace: true });
  };

  return (
    <nav className="flex items-center flex-shrink-0" aria-label="Page history">
      <button
        type="button"
        onClick={goBack}
        disabled={back.type === 'none'}
        className={buttonClass}
        aria-label={back.type === 'home' ? 'Back to dashboard' : 'Back'}
        title={back.type === 'home' ? 'Back to dashboard' : 'Back'}
        data-testid="nav-back"
        data-back-action={back.type}
      >
        <ArrowLeft size={20} aria-hidden="true" />
        <span className="hidden sm:inline">Back</span>
      </button>
      <button
        type="button"
        onClick={() => navigate(1)}
        disabled={!forward}
        className={buttonClass}
        aria-label="Forward"
        title={forward ? 'Forward' : 'Nothing to go forward to'}
        data-testid="nav-forward"
      >
        <span className="hidden sm:inline">Forward</span>
        <ArrowRight size={20} aria-hidden="true" />
      </button>
    </nav>
  );
}
