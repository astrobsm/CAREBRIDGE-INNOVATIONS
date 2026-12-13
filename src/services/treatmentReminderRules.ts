/**
 * Treatment reminder rules (pure; no Dexie, no toasts).
 *
 * Decides which in-app announcements a treatment session is owed right now,
 * given what this device has already announced. treatmentReminderService.ts
 * runs these rules every 30 s and keeps the "already announced" record in
 * localStorage, so reopening or refreshing the app never repeats an alarm.
 *
 *   upcoming    – once per lead time in reminderMinutesBefore (e.g. 24 h, 1 h,
 *                 15 min). When several have already started (the app was
 *                 closed), only the nearest one plays.
 *   due         – from the scheduled time until 5 minutes after it.
 *   overdue     – from 5 minutes after, while the session is still 'scheduled',
 *                 up to OVERDUE_ALARM_HOURS after the scheduled time.
 *   notRecorded – past that window and still 'scheduled': one quiet note, no
 *                 chime, so somebody records it as done or missed.
 */

export type ReminderKind = 'upcoming' | 'due' | 'overdue' | 'notRecorded';

export interface ReminderSessionLike {
  id: string;
  scheduledAt: Date | string;
  status: string;
  reminderMinutesBefore?: number[];
}

export interface Announcement<S extends ReminderSessionLike = ReminderSessionLike> {
  session: S;
  kind: ReminderKind;
  /** For 'upcoming': the lead time (minutes) whose window this is. */
  leadMin?: number;
  /** Store keys to record as announced (includes leads that were skipped). */
  keys: string[];
}

export const DEFAULT_LEAD_MIN = 15;
export const DUE_WINDOW_MIN = 5;
/** Owner-approved 14 Dec 2026: the overdue alarm stops 12 hours after the scheduled time. */
export const OVERDUE_ALARM_HOURS = 12;

const MIN = 60_000;

export function reminderKey(sessionId: string, kind: ReminderKind, leadMin?: number): string {
  return kind === 'upcoming' ? `${sessionId}:upcoming:${leadMin}` : `${sessionId}:${kind}`;
}

/** Positive, distinct lead times, largest first. Falls back to 15 minutes. */
export function leadTimes(session: ReminderSessionLike): number[] {
  const list = (session.reminderMinutesBefore ?? [])
    .filter((n) => typeof n === 'number' && Number.isFinite(n) && n > 0);
  const unique = Array.from(new Set(list)).sort((a, b) => b - a);
  return unique.length ? unique : [DEFAULT_LEAD_MIN];
}

export function planAnnouncements<S extends ReminderSessionLike>(
  sessions: S[],
  now: number,
  announced: (key: string) => boolean,
): Announcement<S>[] {
  const out: Announcement<S>[] = [];
  for (const s of sessions) {
    if (s.status !== 'scheduled' && s.status !== 'in_progress') continue;
    const at = new Date(s.scheduledAt).getTime();
    if (!Number.isFinite(at)) continue;

    if (now < at) {
      const started = leadTimes(s).filter((l) => now >= at - l * MIN);
      if (started.length === 0) continue;
      const nearest = Math.min(...started);
      const key = reminderKey(s.id, 'upcoming', nearest);
      if (!announced(key)) {
        out.push({
          session: s,
          kind: 'upcoming',
          leadMin: nearest,
          keys: started.map((l) => reminderKey(s.id, 'upcoming', l)),
        });
      }
      continue;
    }

    if (now < at + DUE_WINDOW_MIN * MIN) {
      const key = reminderKey(s.id, 'due');
      if (!announced(key)) out.push({ session: s, kind: 'due', keys: [key] });
      continue;
    }

    if (s.status !== 'scheduled') continue;

    if (now < at + OVERDUE_ALARM_HOURS * 60 * MIN) {
      const key = reminderKey(s.id, 'overdue');
      if (!announced(key)) out.push({ session: s, kind: 'overdue', keys: [key] });
      continue;
    }

    const key = reminderKey(s.id, 'notRecorded');
    if (!announced(key)) {
      out.push({ session: s, kind: 'notRecorded', keys: [key, reminderKey(s.id, 'overdue')] });
    }
  }
  return out;
}

/** "8 h 45 min", "24 h", "15 min", "1 min". Rounds up so it never says 0. */
export function formatTimeLeft(ms: number): string {
  const totalMin = Math.max(1, Math.ceil(ms / MIN));
  if (totalMin < 60) return `${totalMin} min`;
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}

/** True when the two times fall on the same local calendar day. */
export function sameLocalDay(a: number, b: number): boolean {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

// ── "Already announced" store ────────────────────────────────

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const ANNOUNCED_STORE_KEY = 'astrohealth.treatmentReminders.announced.v1';
/** Records older than this are dropped; a session that old can only be 'notRecorded', which is kept separately below. */
const KEEP_MS = 14 * 24 * 60 * MIN;

export function readAnnounced(store: KeyValueStore | null): Map<string, number> {
  if (!store) return new Map();
  try {
    const raw = store.getItem(ANNOUNCED_STORE_KEY);
    if (!raw) return new Map();
    const obj = JSON.parse(raw) as Record<string, unknown>;
    const map = new Map<string, number>();
    for (const [k, v] of Object.entries(obj)) if (typeof v === 'number') map.set(k, v);
    return map;
  } catch {
    return new Map();
  }
}

export function writeAnnounced(store: KeyValueStore | null, map: Map<string, number>, now: number): void {
  if (!store) return;
  const obj: Record<string, number> = {};
  for (const [k, t] of map) {
    // 'notRecorded' is kept for good, or the quiet note would come back after 14 days.
    if (k.endsWith(':notRecorded') || now - t < KEEP_MS) obj[k] = t;
  }
  try {
    store.setItem(ANNOUNCED_STORE_KEY, JSON.stringify(obj));
  } catch {
    /* storage full or blocked: worst case an alarm repeats after a reload */
  }
}
