/**
 * Bookkeeping for the header's Back / Forward buttons.
 *
 * Browsers do not say whether there is anything ahead to go Forward to, so the
 * app keeps its own record, per tab, in sessionStorage:
 *
 *   idx    where this tab is now in its history (react-router's BrowserRouter
 *          keeps this in window.history.state.idx; usePageTransition reads the
 *          same number to choose its animation direction);
 *   max    the furthest index reached; Forward is possible while idx < max;
 *   floor  the first index of this signed-in visit. Back below it would leave
 *          the app (or return to the sign-in page), so at the floor the Back
 *          button goes to the dashboard instead.
 *
 * A new navigation (PUSH) cuts off whatever was ahead: max = idx. A redirect
 * (REPLACE) keeps what was ahead. The browser's own Back / Forward (POP) moves
 * idx and keeps the record in step.
 *
 * Pure: no window, no React, so it is unit-tested.
 */

export type NavKind = 'PUSH' | 'REPLACE' | 'POP';

export interface NavRecord {
  idx: number;
  max: number;
  floor: number;
}

export const NAV_RECORD_KEY = 'astrohealth.navHistory';

const isIndex = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

/** A stored record, or null when it is missing or not one of ours. */
export function parseNavRecord(raw: string | null | undefined): NavRecord | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<NavRecord> | null;
    if (!r || !isIndex(r.idx) || !isIndex(r.max) || !isIndex(r.floor)) return null;
    if (r.floor > r.idx || r.idx > r.max) return null;
    return { idx: r.idx, max: r.max, floor: r.floor };
  } catch {
    return null;
  }
}

/**
 * The record when the app's layout first shows in a tab, or again after a
 * reload. `idx` is the history index now (null when unknown). `documentLoad`
 * is how the page itself was loaded (PerformanceNavigationTiming.type) when
 * this is the first record of the document: a 'navigate' load (a link opened,
 * an address typed) starts a new document whose forward history the browser
 * has dropped, so the stored record no longer applies. A 'reload' or
 * 'back_forward' load keeps it.
 */
export function startNavRecord(stored: NavRecord | null, idx: number | null, documentLoad?: string | null): NavRecord {
  if (!stored || documentLoad === 'navigate') {
    const i = idx ?? 0;
    return { idx: i, max: i, floor: i };
  }
  // A reload: the browser kept the history and history.state, so keep the record.
  const i = idx ?? stored.idx;
  return { idx: i, max: Math.max(stored.max, i), floor: Math.min(stored.floor, i) };
}

/**
 * The record after a navigation of `kind` to history index `idx`. When the
 * index is unknown it is counted here instead: a push is one ahead, a replace
 * stays put, a pop is taken as one step back.
 */
export function recordNavigation(rec: NavRecord, kind: NavKind, idx: number | null): NavRecord {
  if (kind === 'PUSH') {
    const i = idx ?? rec.idx + 1;
    return { idx: i, max: i, floor: Math.min(rec.floor, i) };
  }
  if (kind === 'REPLACE') {
    const i = idx ?? rec.idx;
    return { idx: i, max: Math.max(rec.max, i), floor: Math.min(rec.floor, i) };
  }
  const i = idx ?? Math.max(0, rec.idx - 1);
  return { idx: i, max: Math.max(rec.max, i), floor: Math.min(rec.floor, i) };
}

/** Whether there is an in-app page behind this one. */
export function canGoBack(rec: NavRecord): boolean {
  return rec.idx > rec.floor;
}

/** Whether there is a page ahead (the user came back from it). */
export function canGoForward(rec: NavRecord): boolean {
  return rec.idx < rec.max;
}

export type BackAction = { type: 'history' } | { type: 'home' } | { type: 'none' };

/**
 * What the Back button does: step back through the app's history, or, on a
 * page opened directly (a shared link, a bookmark), go to the dashboard rather
 * than leave the app. Nothing when already on the dashboard with nothing behind.
 */
export function backAction(rec: NavRecord, onDashboard: boolean): BackAction {
  if (canGoBack(rec)) return { type: 'history' };
  return onDashboard ? { type: 'none' } : { type: 'home' };
}
