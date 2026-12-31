/**
 * Redraw when the translation checks change, and fetch them from the server
 * now and then while online (the copy kept on the device applies offline).
 */
import { useEffect, useSyncExternalStore } from 'react';
import { subscribeTranslationChecks, translationChecksVersion } from './checks';

const REFRESH_EVERY_MS = 10 * 60_000;
let lastRefresh = 0;

export function maybeRefreshTranslationChecks(now = Date.now()): void {
  if (now - lastRefresh < REFRESH_EVERY_MS) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  lastRefresh = now;
  void import('./translationCheckService').then(m => m.refreshTranslationChecks()).catch(() => { /* offline or not set up: keep the device copy */ });
}

export function useTranslationChecks(): number {
  const v = useSyncExternalStore(subscribeTranslationChecks, translationChecksVersion, translationChecksVersion);
  useEffect(() => { maybeRefreshTranslationChecks(); }, []);
  return v;
}
