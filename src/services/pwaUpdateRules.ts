/**
 * When may a new app version take over this page?
 *
 * Only when the user taps "Reload now" (or closes and reopens the app). A new
 * version never applies itself: a reload loses anything typed or captured but
 * not yet saved.
 *
 * Until 16 Dec 2026 a waiting version applied itself in the first 10 s after
 * opening, with a forced reload if the hand-over had not finished within 4 s.
 * On a slow network the old version cannot hand over while requests are in
 * flight, so the page reloaded, found the version still waiting, and reloaded
 * again: the app refreshed constantly. Never bring that back.
 */

/** sessionStorage key: when this tab last reloaded for an update. */
export const UPDATE_RELOAD_KEY = 'astrohealth.updateReloadAt';
/** A second update reload this soon after the last one is refused (a loop breaker). */
export const UPDATE_RELOAD_COOLDOWN_MS = 2 * 60_000;

/** May this tab reload for an update now? Never twice within the cooldown. */
export function mayReloadForUpdate(opts: { lastReloadAt: number | null; now: number }): boolean {
  if (opts.lastReloadAt == null || !Number.isFinite(opts.lastReloadAt)) return true;
  const since = opts.now - opts.lastReloadAt;
  return since < 0 || since >= UPDATE_RELOAD_COOLDOWN_MS;
}

/** A controller change reloads the page only when this page asked for the update. */
export function reloadOnControllerChange(opts: { reloadRequested: boolean; alreadyReloading: boolean }): boolean {
  return opts.reloadRequested && !opts.alreadyReloading;
}

/** Check for a new version on return to the app, at most this often. */
export const UPDATE_CHECK_EVERY_MS = 30 * 60_000;
