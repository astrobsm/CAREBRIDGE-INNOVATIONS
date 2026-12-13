/**
 * When may a new app version take over this page?
 *
 * A new version reloads the page, and a reload loses anything typed or
 * captured but not yet saved (a half-scanned result, an open clerking). So a
 * waiting version is applied by itself only in the first seconds after the
 * app opens, before the user has touched anything. Otherwise the app shows
 * the "Update ready" bar and waits for a tap; closing and reopening the app
 * also installs it.
 */
export const BOOT_WINDOW_MS = 10_000;

export function applyWaitingVersionNow(opts: { msSinceLoad: number; userInteracted: boolean }): boolean {
  return !opts.userInteracted && opts.msSinceLoad >= 0 && opts.msSinceLoad < BOOT_WINDOW_MS;
}

/** A controller change reloads the page only when this page asked for the update. */
export function reloadOnControllerChange(opts: { reloadRequested: boolean; alreadyReloading: boolean }): boolean {
  return opts.reloadRequested && !opts.alreadyReloading;
}

/** Check for a new version on return to the app, at most this often. */
export const UPDATE_CHECK_EVERY_MS = 30 * 60_000;
