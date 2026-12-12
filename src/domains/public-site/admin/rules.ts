/**
 * The website editor's rules (pure): who may edit, what an upload may be,
 * and the checks on sections and events before they are saved.
 *
 * Who may edit = the members who may manage home care (the same people who
 * manage staff ID cards): super_admin, hospital_admin, the doctors and the
 * nurses (src/domains/home-care/permissions.ts). The server checks the same
 * through app_site_can_edit() (supabase/migrations/20261220100000_public_site.sql).
 */

import { canHomeCare, homeCareRoles } from '../../home-care/permissions';
import { isPhone, EMAIL_RE } from '../content/contact';
import { isValidDate, SLUG_MAX, SLUG_RE, TIME_RE } from '../content/events';
import type { Field, MediaRef, SectionDef } from '../content/schema';

export const canEditWebsite = (role: string | null | undefined) => canHomeCare(role, 'manage');
export const WEBSITE_EDITOR_ROLES = homeCareRoles('manage');

// ── Uploads ──────────────────────────────────────────────────────────────────

/** Supabase's per-file cap (the site-media bucket is set to it). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
/** Pictures are shrunk on the device to at most this many pixels on the longest side. */
export const IMAGE_MAX_SIDE = 1920;
/** The small copy for phones. */
export const IMAGE_SMALL_SIDE = 640;
export const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const VIDEO_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'] as const;

export const mb = (bytes: number) => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

/** Why a file cannot be uploaded, or null when it can. */
export function uploadProblem(file: { type: string; size: number; name?: string }, kind: 'image' | 'video'): string | null {
  if (kind === 'image') {
    if (!(IMAGE_TYPES as readonly string[]).includes(file.type)) return 'Choose a JPEG, PNG or WebP picture.';
    // Pictures are shrunk before upload; this only stops files the phone may not manage to open.
    if (file.size > MAX_UPLOAD_BYTES) return `This picture is ${mb(file.size)}. Choose one under ${mb(MAX_UPLOAD_BYTES)}.`;
    return null;
  }
  if (!(VIDEO_TYPES as readonly string[]).includes(file.type)) return 'Choose an MP4, WebM or MOV video.';
  if (file.size > MAX_UPLOAD_BYTES) {
    return `This video is ${mb(file.size)}. The limit is 50 MB a file. Trim it, or export it at a lower quality (720p is plenty for a phone), then try again.`;
  }
  if (file.size === 0) return 'This video file is empty.';
  return null;
}

// ── Sections ─────────────────────────────────────────────────────────────────

const urlOk = (s: string) => /^https?:\/\/[^\s<>"']+$/i.test(s);

function fieldProblems(f: Field, v: unknown, where: string, out: string[]) {
  const name = where ? `${where} — ${f.label}` : f.label;
  switch (f.type) {
    case 'text': case 'textarea': {
      const s = typeof v === 'string' ? v : '';
      if (s.length > f.max) out.push(`${name}: at most ${f.max} characters (now ${s.length}).`);
      if (f.type === 'text' && s.trim()) {
        if (f.format === 'phone' && !isPhone(s)) out.push(`${name}: not a phone number (e.g. 0803 123 4567 or +234 803 123 4567).`);
        if (f.format === 'email' && !EMAIL_RE.test(s.trim())) out.push(`${name}: not an email address.`);
        if (f.format === 'url' && !urlOk(s.trim())) out.push(`${name}: must start with https://`);
      }
      return;
    }
    case 'strings': {
      const a = Array.isArray(v) ? v : [];
      if (a.length > f.maxItems) out.push(`${name}: at most ${f.maxItems}.`);
      a.forEach((s, i) => { if (typeof s === 'string' && s.length > f.itemMax) out.push(`${name} ${i + 1}: at most ${f.itemMax} characters.`); });
      return;
    }
    case 'list': {
      const a = Array.isArray(v) ? v : [];
      if (a.length > f.maxItems) out.push(`${name}: at most ${f.maxItems}.`);
      a.forEach((item, i) => {
        for (const sub of f.fields) fieldProblems(sub, (item as Record<string, unknown>)?.[sub.key], `${f.itemLabel} ${i + 1}`, out);
      });
      return;
    }
    default:
      return;
  }
}

/** What must be fixed in a section before it is saved (empty = fine). */
export function sectionProblems(def: SectionDef, value: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const f of def.fields) fieldProblems(f, value[f.key], '', out);
  return out;
}

// ── Events ───────────────────────────────────────────────────────────────────

export interface EventDraft {
  id?: string;
  slug: string;
  kind: 'event' | 'programme';
  title: string;
  startDate: string;
  startTime: string;
  endDate: string;
  endTime: string;
  location: string;
  summary: string;
  description: string;
  cover: MediaRef | null;
  video: MediaRef | null;
  registrationUrl: string;
  registrationLabel: string;
  published: boolean;
}

export type EventErrors = Partial<Record<keyof EventDraft, string>>;

export function validateEventDraft(e: EventDraft, takenSlugs: Iterable<string> = []): EventErrors {
  const err: EventErrors = {};
  const title = e.title.trim();
  if (!title) err.title = 'Give the event a title.';
  else if (title.length > 160) err.title = 'At most 160 characters.';
  if (!SLUG_RE.test(e.slug) || e.slug.length > SLUG_MAX) err.slug = 'Lower-case letters, numbers and single hyphens only (e.g. free-bp-check-2027).';
  else if ([...takenSlugs].includes(e.slug)) err.slug = 'Another event already uses this web address.';
  if (!isValidDate(e.startDate)) err.startDate = 'Choose the date.';
  if (e.startTime && !TIME_RE.test(e.startTime)) err.startTime = 'Use the 24-hour time, e.g. 09:30.';
  if (e.endTime && !TIME_RE.test(e.endTime)) err.endTime = 'Use the 24-hour time, e.g. 13:00.';
  if (e.endDate) {
    if (!isValidDate(e.endDate)) err.endDate = 'Not a date.';
    else if (isValidDate(e.startDate) && e.endDate < e.startDate) err.endDate = 'The end date is before the start date.';
  }
  if (!err.endTime && !err.startTime && e.startTime && e.endTime && (!e.endDate || e.endDate === e.startDate) && e.endTime <= e.startTime) {
    err.endTime = 'The end time is not after the start time.';
  }
  if (e.location.length > 200) err.location = 'At most 200 characters.';
  if (e.summary.length > 400) err.summary = 'At most 400 characters.';
  if (e.description.length > 10000) err.description = 'At most 10,000 characters.';
  const url = e.registrationUrl.trim();
  if (url && (!/^(https?:\/\/|mailto:|tel:)/i.test(url) || url.length > 500 || /\s/.test(url))) err.registrationUrl = 'Start with https://, mailto: or tel:';
  if (e.registrationLabel.length > 60) err.registrationLabel = 'At most 60 characters.';
  return err;
}

/** The row sent to site_events (snake_case). */
export function eventRow(e: EventDraft, actor: { id?: string | null; name?: string | null }) {
  return {
    slug: e.slug,
    kind: e.kind,
    title: e.title.trim(),
    start_date: e.startDate,
    start_time: e.startTime || null,
    end_date: e.endDate || null,
    end_time: e.endTime || null,
    location: e.location.trim() || null,
    summary: e.summary.trim() || null,
    description: e.description.trim() || null,
    cover: e.cover,
    video: e.video,
    registration_url: e.registrationUrl.trim() || null,
    registration_label: e.registrationLabel.trim() || null,
    published: e.published,
    updated_by: actor.id ?? null,
    updated_by_name: actor.name ? actor.name.slice(0, 120) : null,
  };
}

export const EMPTY_EVENT: EventDraft = {
  slug: '', kind: 'event', title: '', startDate: '', startTime: '', endDate: '', endTime: '', location: '', summary: '',
  description: '', cover: null, video: null, registrationUrl: '', registrationLabel: '', published: false,
};
