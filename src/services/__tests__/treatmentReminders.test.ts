/**
 * Treatment reminders: the real time left, every lead time once, nothing
 * replayed after a reload, and the overdue alarm stops after 12 hours.
 * Also: a new app version never reloads the page by itself once the user
 * is working. Fictional sessions only.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  ANNOUNCED_STORE_KEY,
  formatTimeLeft,
  leadTimes,
  planAnnouncements,
  readAnnounced,
  reminderKey,
  writeAnnounced,
  type KeyValueStore,
  type ReminderSessionLike,
} from '../treatmentReminderRules';
import { mayReloadForUpdate, reloadOnControllerChange, UPDATE_RELOAD_COOLDOWN_MS } from '../pwaUpdateRules';

const MIN = 60_000;
const H = 60 * MIN;
// 14 Dec 2026, 09:00 local.
const nineAm = new Date(2026, 11, 14, 9, 0).getTime();
const session = (over: Partial<ReminderSessionLike> = {}): ReminderSessionLike => ({
  id: 'sess-1',
  scheduledAt: new Date(nineAm),
  status: 'scheduled',
  reminderMinutesBefore: [1440, 60, 15],
  ...over,
});

function memoryStore(): KeyValueStore & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); } };
}

/** Run the rules like the service does: announce, then record the keys. */
function run(sessions: ReminderSessionLike[], now: number, seen: Set<string>) {
  const owed = planAnnouncements(sessions, now, (k) => seen.has(k));
  for (const a of owed) for (const k of a.keys) seen.add(k);
  return owed.map((a) => (a.kind === 'upcoming' ? `upcoming:${a.leadMin}` : a.kind));
}

describe('time left', () => {
  it('shows the real time left, not the lead-time setting', () => {
    // The screenshot case: 00:15 for a 09:00 session said "in 1440 min".
    expect(formatTimeLeft(nineAm - new Date(2026, 11, 14, 0, 15).getTime())).toBe('8 h 45 min');
    expect(formatTimeLeft(24 * H)).toBe('24 h');
    expect(formatTimeLeft(15 * MIN)).toBe('15 min');
    expect(formatTimeLeft(10_000)).toBe('1 min');
  });
});

describe('upcoming warnings', () => {
  it('plays each lead time once: 24 h, then 1 h, then 15 min', () => {
    const seen = new Set<string>();
    const s = [session()];
    expect(run(s, nineAm - 25 * H, seen)).toEqual([]);
    expect(run(s, nineAm - 24 * H, seen)).toEqual(['upcoming:1440']);
    expect(run(s, nineAm - 23 * H, seen)).toEqual([]);
    expect(run(s, nineAm - 60 * MIN, seen)).toEqual(['upcoming:60']);
    expect(run(s, nineAm - 59 * MIN, seen)).toEqual([]);
    expect(run(s, nineAm - 15 * MIN, seen)).toEqual(['upcoming:15']);
    expect(run(s, nineAm - 1 * MIN, seen)).toEqual([]);
  });

  it('after the app was closed, plays only the nearest warning, not all of them', () => {
    const seen = new Set<string>();
    expect(run([session()], nineAm - 10 * MIN, seen)).toEqual(['upcoming:15']);
    expect(seen.has(reminderKey('sess-1', 'upcoming', 1440))).toBe(true);
    expect(seen.has(reminderKey('sess-1', 'upcoming', 60))).toBe(true);
  });

  it('falls back to 15 minutes and ignores bad lead times', () => {
    expect(leadTimes(session({ reminderMinutesBefore: undefined }))).toEqual([15]);
    expect(leadTimes(session({ reminderMinutesBefore: [15, 60, 15, 0, -5] }))).toEqual([60, 15]);
  });
});

describe('due, overdue and not recorded', () => {
  it('due at the time, overdue from 5 minutes after, once each', () => {
    const seen = new Set<string>();
    expect(run([session()], nineAm + 1 * MIN, seen)).toEqual(['due']);
    expect(run([session()], nineAm + 2 * MIN, seen)).toEqual([]);
    expect(run([session()], nineAm + 6 * MIN, seen)).toEqual(['overdue']);
    expect(run([session()], nineAm + 3 * H, seen)).toEqual([]);
  });

  it('the overdue alarm stops 12 hours after; one quiet note instead', () => {
    const seen = new Set<string>();
    // The screenshot case: opened at 00:15 next day, yesterday's 09:00 still 'scheduled'.
    const yesterday = session({ scheduledAt: new Date(nineAm - 24 * H) });
    expect(run([yesterday], new Date(2026, 11, 14, 0, 15).getTime(), seen)).toEqual(['notRecorded']);
    expect(run([yesterday], new Date(2026, 11, 14, 8, 0).getTime(), seen)).toEqual([]);
    // Within 12 hours it is still an overdue alarm.
    expect(run([session()], nineAm + 11 * H, new Set())).toEqual(['overdue']);
    expect(run([session()], nineAm + 12 * H, new Set())).toEqual(['notRecorded']);
  });

  it('never announces a session that is done, missed or cancelled; in-progress is never overdue', () => {
    for (const status of ['completed', 'missed', 'cancelled', 'rescheduled']) {
      expect(run([session({ status })], nineAm + 6 * MIN, new Set())).toEqual([]);
    }
    expect(run([session({ status: 'in_progress' })], nineAm + 6 * MIN, new Set())).toEqual([]);
    expect(run([session({ status: 'in_progress' })], nineAm + 1 * MIN, new Set())).toEqual(['due']);
  });
});

describe('nothing replays after a reload', () => {
  it('what was announced survives in storage', () => {
    const store = memoryStore();
    const now = nineAm + 6 * MIN;
    const first = readAnnounced(store);
    const owed = planAnnouncements([session()], now, (k) => first.has(k));
    expect(owed.map((a) => a.kind)).toEqual(['overdue']);
    for (const a of owed) for (const k of a.keys) first.set(k, now);
    writeAnnounced(store, first, now);

    // "Reload": a fresh read of the same storage.
    const again = readAnnounced(store);
    expect(planAnnouncements([session()], now + 30_000, (k) => again.has(k))).toEqual([]);
  });

  it('drops old records after 14 days but keeps "not recorded" notes', () => {
    const store = memoryStore();
    const now = nineAm;
    const map = new Map<string, number>([
      ['old:overdue', now - 15 * 24 * H],
      ['old:notRecorded', now - 15 * 24 * H],
      ['new:due', now - H],
    ]);
    writeAnnounced(store, map, now);
    expect([...readAnnounced(store).keys()].sort()).toEqual(['new:due', 'old:notRecorded']);
  });

  it('survives broken or missing storage', () => {
    const store = memoryStore();
    store.data.set(ANNOUNCED_STORE_KEY, '{not json');
    expect(readAnnounced(store).size).toBe(0);
    expect(readAnnounced(null).size).toBe(0);
    expect(() => writeAnnounced(null, new Map(), nineAm)).not.toThrow();
  });
});

describe('a new app version never reloads the page by itself', () => {
  it('a waiting version is only offered, never applied at start-up (the 16 Dec reload loop)', () => {
    const src = readFileSync(path.resolve(__dirname, '../pwaService.ts'), 'utf8');
    const body = src.slice(src.indexOf('function onVersionWaiting'), src.indexOf('// Register Service Worker'));
    expect(body).toMatch(/pwa-update-available/);
    expect(body).not.toMatch(/activateWaiting|SKIP_WAITING|reload/);
    expect(src).not.toMatch(/applyWaitingVersionNow|BOOT_WINDOW|userInteracted/);
    // activateWaiting runs only from the tap.
    expect(src.match(/activateWaiting\(/g)?.length).toBe(2); // its definition + forceReloadForUpdate
  });

  it('never two update reloads within the cooldown (loop breaker)', () => {
    const now = 10 * H;
    expect(mayReloadForUpdate({ lastReloadAt: null, now })).toBe(true);
    expect(mayReloadForUpdate({ lastReloadAt: now - 5_000, now })).toBe(false);
    expect(mayReloadForUpdate({ lastReloadAt: now - UPDATE_RELOAD_COOLDOWN_MS, now })).toBe(true);
    expect(mayReloadForUpdate({ lastReloadAt: NaN, now })).toBe(true);
    expect(mayReloadForUpdate({ lastReloadAt: now + 60_000, now })).toBe(true); // clock moved back
  });

  it('a controller change reloads only the page that asked for it', () => {
    expect(reloadOnControllerChange({ reloadRequested: false, alreadyReloading: false })).toBe(false);
    expect(reloadOnControllerChange({ reloadRequested: true, alreadyReloading: false })).toBe(true);
    expect(reloadOnControllerChange({ reloadRequested: true, alreadyReloading: true })).toBe(false);
  });

  it('the service worker waits instead of taking over on install', () => {
    const sw = readFileSync(path.resolve(__dirname, '../../../public/sw.js'), 'utf8');
    const install = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
    expect(install).not.toMatch(/skipWaiting\s*\(/);
    // It still takes over when the page asks.
    expect(sw).toMatch(/case 'SKIP_WAITING':\s*self\.skipWaiting\(\)/);
  });

  it('the page never calls location.reload() outside the tap path', () => {
    const src = readFileSync(path.resolve(__dirname, '../pwaService.ts'), 'utf8');
    expect(src.match(/location\.reload\(\)/g)?.length).toBe(1); // only inside reloadOnce()
    expect(src).not.toMatch(/process\.env\.NODE_ENV === 'production'\)\s*{\s*reloadScheduled/);
  });
});
