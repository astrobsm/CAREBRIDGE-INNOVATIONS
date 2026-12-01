/**
 * The live copy of the owner's submitted prices and fees, for the billing and
 * estimate pages: watches Dexie ownerSignoffAnswers (filled on this device and
 * by sync from the owner's), so a price submitted in Settings is on the next
 * bill without a reload.
 */
import { liveQuery, type Subscription } from 'dexie';
import { useSyncExternalStore } from 'react';
import { db } from '../../database/db';
import { buildOverrides, EMPTY_OVERRIDES, type SignoffOverrides } from './overrides';

let current: SignoffOverrides = EMPTY_OVERRIDES;
const listeners = new Set<() => void>();
let sub: Subscription | null = null;

function start() {
  if (sub) return;
  sub = liveQuery(() => db.ownerSignoffAnswers.toArray()).subscribe({
    next: rows => { current = buildOverrides(rows); listeners.forEach(l => l()); },
    error: err => console.warn('[OwnerSignoff] could not read the confirmed prices:', err),
  });
}

function subscribe(l: () => void) {
  listeners.add(l);
  start();
  return () => { listeners.delete(l); };
}

/** The confirmed prices and fees now (empty until first read). */
export const getSignoffOverrides = (): SignoffOverrides => current;

/** The confirmed prices and fees, re-rendering when the owner submits one. */
export function useSignoffOverrides(): SignoffOverrides {
  return useSyncExternalStore(subscribe, getSignoffOverrides, getSignoffOverrides);
}
