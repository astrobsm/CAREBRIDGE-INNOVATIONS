/**
 * Treatment Reminder Service ("Radio Announcements")
 * ───────────────────────────────────────────────────
 * Background scanner that walks the local treatmentSessions table every 30s
 * and fires in-app announcements (toast + chime) as treatment events
 * approach, become due, and tip into overdue. The rules live in
 * treatmentReminderRules.ts:
 *
 *   - upcoming    : once per lead time in session.reminderMinutesBefore
 *                   (24 h, 1 h, 15 min...), showing the real time left
 *   - due         : at the scheduled time
 *   - overdue     : 5 min after, while still 'scheduled', for up to 12 h
 *   - notRecorded : after that, one quiet note (no chime) for sessions
 *                   nobody marked done
 *
 * What this device has announced is kept in localStorage, so reopening or
 * refreshing the app never replays an alarm. The session row itself is not
 * touched: sessions sync between devices, and bumping updatedAt here could
 * overwrite a "completed" status saved on another device.
 */
import toast from 'react-hot-toast';
import { db } from '../database';
import type { TreatmentSession } from '../types';
import { playChime } from '../utils/audioChime';
import {
  type Announcement,
  DUE_WINDOW_MIN,
  formatTimeLeft,
  planAnnouncements,
  readAnnounced,
  sameLocalDay,
  writeAnnounced,
} from './treatmentReminderRules';

const SCAN_INTERVAL_MS = 30_000;

let timer: ReturnType<typeof setInterval> | null = null;
let scanning = false;

function store(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function timeOf(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function whenOf(at: number, now: number): string {
  if (sameLocalDay(at, now)) return `at ${timeOf(at)}`;
  const day = new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
  return `on ${day} at ${timeOf(at)}`;
}

function titleOf(session: TreatmentSession): string {
  return session.title || session.category || 'Treatment session';
}

function announce(a: Announcement<TreatmentSession>, patientName: string, now: number): void {
  const session = a.session;
  const at = new Date(session.scheduledAt).getTime();
  const title = titleOf(session);

  if (a.kind === 'upcoming') {
    toast(`Upcoming in ${formatTimeLeft(at - now)} — ${patientName}: ${title} at ${timeOf(at)}`, {
      icon: '⏰',
      duration: 8000,
    });
    playChime('upcoming');
  } else if (a.kind === 'due') {
    toast.success(`Due now — ${patientName}: ${title} (${timeOf(at)})`, { duration: 12000 });
    playChime('due');
  } else {
    // Red, because it is urgent, but with a bell rather than the error cross:
    // this is a reminder, not a fault in the app.
    toast.error(`Overdue — ${patientName}: ${title} was due ${whenOf(at, now)}.`, {
      icon: '🔔',
      duration: 15000,
    });
    playChime('overdue');
  }

  // Audit row (a new row each time; never edits the session).
  void db.treatmentReminders.add({
    id: `${session.id}-${a.kind}${a.leadMin ? `-${a.leadMin}` : ''}-${now}`,
    treatmentSessionId: session.id,
    treatmentPlanId: session.treatmentPlanId,
    patientId: session.patientId,
    scheduledFor: new Date(session.scheduledAt),
    minutesBefore: a.kind === 'upcoming' ? (a.leadMin ?? 0) : a.kind === 'due' ? 0 : -DUE_WINDOW_MIN,
    kind: a.kind === 'overdue' ? 'overdue' : 'upcoming', // type allows 'upcoming'|'overdue'|'missed'
    channel: 'in_app',
    status: 'sent',
    sentAt: new Date(now),
    createdAt: new Date(now),
    updatedAt: new Date(now),
  }).catch(() => { /* ignore — non-critical */ });
}

function announceNotRecorded(list: Announcement<TreatmentSession>[], names: Map<string, string>, now: number): void {
  if (list.length === 0) return;
  const first = list[0].session;
  const text = list.length === 1
    ? `Not recorded — ${names.get(first.patientId) ?? 'Patient'}: ${titleOf(first)} ${whenOf(new Date(first.scheduledAt).getTime(), now)} was never marked done. Record it in Patient flow or the treatment plan.`
    : `${list.length} treatment sessions were never marked done. Record them in Patient flow or the treatment plans.`;
  toast(text, { icon: '📝', duration: 10000 });
}

async function scan(): Promise<void> {
  if (scanning) return;
  scanning = true;
  try {
    const now = Date.now();
    const sessions = await db.treatmentSessions
      .where('status').anyOf(['scheduled', 'in_progress'])
      .toArray();
    if (sessions.length === 0) return;

    const announced = readAnnounced(store());
    const owed = planAnnouncements(sessions, now, (k) => announced.has(k));
    if (owed.length === 0) return;

    // Record first, so a second tab or a quick reload cannot repeat them.
    for (const a of owed) for (const k of a.keys) announced.set(k, now);
    writeAnnounced(store(), announced, now);

    const patientIds = Array.from(new Set(owed.map((a) => a.session.patientId)));
    const patients = await db.patients.bulkGet(patientIds);
    const names = new Map<string, string>();
    patients.forEach((p) => {
      if (p) names.set(p.id!, `${p.firstName ?? ''} ${p.lastName ?? ''}`.trim() || p.hospitalNumber || 'Patient');
    });

    const notRecorded: Announcement<TreatmentSession>[] = [];
    for (const a of owed) {
      if (a.kind === 'notRecorded') notRecorded.push(a);
      else announce(a, names.get(a.session.patientId) ?? 'Patient', now);
    }
    announceNotRecorded(notRecorded, names, now);
  } catch (err) {
    console.warn('[treatmentReminderService] scan failed:', err);
  } finally {
    scanning = false;
  }
}

export function startTreatmentReminderService(): void {
  if (timer) return;
  // Initial scan after 5s (let app finish boot)
  setTimeout(() => { void scan(); }, 5_000);
  timer = setInterval(() => { void scan(); }, SCAN_INTERVAL_MS);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') void scan();
    });
  }
}

export function stopTreatmentReminderService(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Forget what this device has announced (tests or a manual rescan). */
export function resetFiredCache(): void {
  writeAnnounced(store(), new Map(), Date.now());
}
