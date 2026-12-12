/**
 * Events and programmes: their web addresses (slugs), whether one is
 * upcoming, on now or past, and how its date reads.
 *
 * Dates are calendar dates in Nigeria (West Africa Time, UTC+1 all year, no
 * daylight saving). "Today" is today in Lagos whatever the device's own time
 * zone, so a visitor abroad sees the same lists. Times are "HH:MM" in WAT.
 *
 * Pure; shared by the public site and the editor.
 */

import { normaliseMedia } from './merge';
import type { MediaRef } from './schema';

export type EventKind = 'event' | 'programme';

export interface SiteEvent {
  slug: string;
  kind: EventKind;
  title: string;
  startDate: string;       // YYYY-MM-DD
  startTime: string | null; // HH:MM
  endDate: string | null;
  endTime: string | null;
  location: string;
  summary: string;
  description: string;
  cover: MediaRef | null;
  video: MediaRef | null;
  registrationUrl: string | null;
  registrationLabel: string;
  updatedAt: string | null;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const SLUG_MAX = 80;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const WAT_OFFSET_MS = 60 * 60 * 1000;

/** A safe web address from a title: "Free BP check — Enugu!" -> "free-bp-check-enugu". */
export function slugify(title: string): string {
  const base = (title || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!base) return 'event';
  if (base.length <= SLUG_MAX) return base;
  const short = base.slice(0, SLUG_MAX);
  const at = short.lastIndexOf('-');
  return (at > 20 ? short.slice(0, at) : short).replace(/-+$/g, '');
}

/** `base`, or base-2, base-3 ... the first one not in `taken`. */
export function uniqueSlug(base: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  const b = SLUG_RE.test(base) ? base : slugify(base);
  if (!used.has(b)) return b;
  for (let n = 2; n < 1000; n++) {
    const suffix = `-${n}`;
    const s = `${b.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, '')}${suffix}`;
    if (!used.has(s)) return s;
  }
  return `${b.slice(0, 60)}-${Date.now().toString(36)}`;
}

export function isValidDate(s: unknown): s is string {
  if (typeof s !== 'string') return false;
  const m = DATE_RE.exec(s);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

/** Today's date in Lagos (WAT), YYYY-MM-DD. */
export function lagosToday(now: Date = new Date()): string {
  return new Date(now.getTime() + WAT_OFFSET_MS).toISOString().slice(0, 10);
}

export type EventPhase = 'upcoming' | 'today' | 'ongoing' | 'past';

/**
 * Upcoming: starts after today. Today: a one-day event on today. Ongoing:
 * started and not yet ended (a programme with no end date stays ongoing).
 * Past: its last day (or its only day) is before today.
 */
export function eventPhase(e: Pick<SiteEvent, 'kind' | 'startDate' | 'endDate'>, today: string): EventPhase {
  if (e.startDate > today) return 'upcoming';
  const end = e.endDate ?? (e.kind === 'programme' ? null : e.startDate);
  if (end === null) return 'ongoing';
  if (end < today) return 'past';
  return e.startDate === today && end === today ? 'today' : 'ongoing';
}

/** Upcoming (on now first, then soonest) and past (most recent first). */
export function splitEvents(events: SiteEvent[], today: string): { upcoming: SiteEvent[]; past: SiteEvent[] } {
  const upcoming: SiteEvent[] = [];
  const past: SiteEvent[] = [];
  for (const e of events) (eventPhase(e, today) === 'past' ? past : upcoming).push(e);
  const rank = (e: SiteEvent) => (eventPhase(e, today) === 'upcoming' ? 1 : 0);
  upcoming.sort((a, b) => rank(a) - rank(b) || a.startDate.localeCompare(b.startDate) || (a.startTime ?? '').localeCompare(b.startTime ?? '') || a.slug.localeCompare(b.slug));
  past.sort((a, b) => (b.endDate ?? b.startDate).localeCompare(a.endDate ?? a.startDate) || b.startDate.localeCompare(a.startDate) || a.slug.localeCompare(b.slug));
  return { upcoming, past };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parts(s: string) {
  const [y, m, d] = s.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { y, m, d, dow };
}

/** "9:30am" from "09:30"; "12pm" from "12:00". */
export function formatTime(t: string | null | undefined): string {
  if (!t || !TIME_RE.test(t)) return '';
  const [h, min] = t.split(':').map(Number);
  const ap = h < 12 ? 'am' : 'pm';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}${min ? `:${String(min).padStart(2, '0')}` : ''}${ap}`;
}

/**
 * How an event's date reads:
 *   "Sat 20 Jan 2027, 10am"
 *   "Sat 20 Jan 2027, 10am – 1pm"
 *   "20 – 22 Jan 2027"   "30 Jan – 2 Feb 2027"   "30 Dec 2026 – 2 Jan 2027"
 *   "From 5 Jan 2027" (a programme with no end date)
 */
export function formatEventDate(e: Pick<SiteEvent, 'kind' | 'startDate' | 'startTime' | 'endDate' | 'endTime'>): string {
  if (!isValidDate(e.startDate)) return '';
  const a = parts(e.startDate);
  const st = formatTime(e.startTime);
  const et = formatTime(e.endTime);
  const oneDay = !e.endDate || e.endDate === e.startDate;
  if (oneDay && !(e.kind === 'programme' && !e.endDate)) {
    const day = `${DAYS[a.dow]} ${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
    if (st && et) return `${day}, ${st} – ${et}`;
    return st ? `${day}, ${st}` : day;
  }
  if (!e.endDate) return `From ${a.d} ${MONTHS[a.m - 1]} ${a.y}`;
  const b = parts(e.endDate);
  if (a.y !== b.y) return `${a.d} ${MONTHS[a.m - 1]} ${a.y} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  if (a.m !== b.m) return `${a.d} ${MONTHS[a.m - 1]} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
  return `${a.d} – ${b.d} ${MONTHS[b.m - 1]} ${b.y}`;
}

/** The short date badge on an event card: { day: '20', month: 'JAN' }. */
export function dateBadge(startDate: string): { day: string; month: string; year: string } {
  if (!isValidDate(startDate)) return { day: '', month: '', year: '' };
  const a = parts(startDate);
  return { day: String(a.d), month: MONTHS[a.m - 1].toUpperCase(), year: String(a.y) };
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '');

/** A row from app_site_public() (snake_case) as a SiteEvent, or null when it is unusable. */
export function eventFromRow(r: unknown): SiteEvent | null {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  const slug = typeof o.slug === 'string' ? o.slug : '';
  if (!SLUG_RE.test(slug) || slug.length > SLUG_MAX || !isValidDate(o.start_date)) return null;
  const title = str(o.title, 160).trim();
  if (!title) return null;
  const endDate = isValidDate(o.end_date) && o.end_date >= (o.start_date as string) ? o.end_date : null;
  const url = typeof o.registration_url === 'string' && /^(https?:\/\/|mailto:|tel:)/i.test(o.registration_url) ? o.registration_url.slice(0, 500) : null;
  return {
    slug,
    kind: o.kind === 'programme' ? 'programme' : 'event',
    title,
    startDate: o.start_date as string,
    startTime: typeof o.start_time === 'string' && TIME_RE.test(o.start_time) ? o.start_time : null,
    endDate,
    endTime: typeof o.end_time === 'string' && TIME_RE.test(o.end_time) ? o.end_time : null,
    location: str(o.location, 200),
    summary: str(o.summary, 400),
    description: str(o.description, 10000),
    cover: normaliseMedia(o.cover, 'image'),
    video: normaliseMedia(o.video, 'video'),
    registrationUrl: url,
    registrationLabel: str(o.registration_label, 60),
    updatedAt: typeof o.updated_at === 'string' ? o.updated_at : null,
  };
}
