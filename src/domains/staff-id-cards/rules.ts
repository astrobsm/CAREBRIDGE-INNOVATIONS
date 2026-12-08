/**
 * Staff ID cards: the pure rules (no DOM, no storage, no server), shared by
 * the screens, the PDF and the tests.
 *
 *   Staff IDs   AHS-HC-0001 ... for the home-care team, AHS-ST-0001 ... for
 *               app staff; handed out by the server the first time a card is
 *               issued, and kept for ever (supabase/migrations/20261216100000_staff_id_cards.sql).
 *   Status      valid, or NOT VALID because revoked / replaced / expired.
 *   People      an approved team profile, or an active app user, with a
 *               headshot. No headshot: "Ask for their photo first".
 *   Text fit    a long name shrinks, then wraps to two lines, then (only
 *               if it still cannot fit) is shortened with an ellipsis.
 */

import { TEAM_ROLE_LABEL, type TeamRole } from '../home-care/types';

export type StaffCardKind = 'team' | 'staff';
export type StaffCardBand = 'HOME CARE' | 'STAFF';
export type CardStatus = 'valid' | 'expired' | 'revoked' | 'replaced';

/** A card as the server keeps it (staff_id_cards, without the token hash). */
export interface StaffCardRow {
  id: string;
  staff_id: string;
  kind: StaffCardKind;
  subject_id: string;
  hospital_id: string | null;
  name: string;
  role_label: string;
  band: StaffCardBand;
  contact_phone: string | null;
  photo_mime: string;
  photo_data: string;
  replaces_card_id: string | null;
  issued_at: string;
  issued_by: string | null;
  issued_by_name: string | null;
  expires_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  revoked_by_name: string | null;
  revoked_reason: string | null;
}

export const STAFF_ID_PREFIX: Record<StaffCardKind, string> = { team: 'AHS-HC', staff: 'AHS-ST' };
export const BAND_OF: Record<StaffCardKind, StaffCardBand> = { team: 'HOME CARE', staff: 'STAFF' };
export const KIND_LABEL: Record<StaffCardKind, string> = { team: 'Home-care team', staff: 'App staff' };

/** The n-th Staff ID of a kind: at least four digits (AHS-HC-0012, AHS-ST-10000). Mirrors the server. */
export function formatStaffId(kind: StaffCardKind, n: number): string {
  if (!Number.isInteger(n) || n < 1 || n > 99999) throw new RangeError('Staff ID number out of range');
  return `${STAFF_ID_PREFIX[kind]}-${String(n).padStart(4, '0')}`;
}

export const isStaffId = (s: string | null | undefined): boolean => /^AHS-(HC|ST)-\d{4,5}$/.test(s ?? '');

const time = (iso: string | null | undefined) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t : NaN; };

/** Valid, or why not. A revoked card stays revoked even after its date passes. */
export function cardStatus(c: Pick<StaffCardRow, 'revoked_at' | 'revoked_reason' | 'expires_at'>, now: Date = new Date()): CardStatus {
  if (c.revoked_at) return c.revoked_reason === 'replaced' ? 'replaced' : 'revoked';
  const exp = time(c.expires_at);
  return Number.isFinite(exp) && exp > now.getTime() ? 'valid' : 'expired';
}

export const STATUS_TEXT: Record<CardStatus, string> = {
  valid: 'Valid',
  expired: 'Expired',
  revoked: 'Revoked',
  replaced: 'Replaced by a newer card',
};

/** The card to show for a person: their current one, else the newest. */
export function currentCard<T extends Pick<StaffCardRow, 'revoked_at' | 'issued_at'>>(cards: T[]): T | null {
  const sorted = [...cards].sort((a, b) => (time(b.issued_at) || 0) - (time(a.issued_at) || 0));
  return sorted.find(c => !c.revoked_at) ?? sorted[0] ?? null;
}

/** "senior_registrar" -> "Senior Registrar". */
const ROLE_WORDS: Record<string, string> = { lab_scientist: 'Laboratory Scientist', super_admin: 'Administrator', hospital_admin: 'Hospital Administrator', home_care_giver: 'Home Care Giver' };
export function prettifyRole(role: string | null | undefined): string {
  const r = String(role ?? '').trim();
  if (!r) return 'Staff';
  if (ROLE_WORDS[r]) return ROLE_WORDS[r];
  return r.split(/[_\s]+/).filter(Boolean).map(w => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(' ');
}

/** Who a card is for, as the screens know them. */
export interface CardSubject {
  kind: StaffCardKind;
  subjectId: string;
  name: string;
  roleLabel: string;
  phone: string | null;
  band: StaffCardBand;
  hospitalId: string | null;
  /** May hold a card now (an approved profile; an active user). */
  eligible: boolean;
  /** Why not, in words, when not eligible. */
  ineligibleReason?: string;
}

const clean = (s: string | null | undefined) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** A home-care team profile (from the team directory). */
export function subjectFromProfile(p: { id: string; name: string; role: string; phone?: string | null; status: string; hospital_id?: string | null; payload?: { roleDetail?: string } | null }): CardSubject {
  const detail = clean(p.payload?.roleDetail);
  return {
    kind: 'team',
    subjectId: p.id,
    name: clean(p.name),
    roleLabel: detail || TEAM_ROLE_LABEL[p.role as TeamRole] || prettifyRole(p.role),
    phone: clean(p.phone) || null,
    band: 'HOME CARE',
    hospitalId: p.hospital_id ?? null,
    eligible: p.status === 'approved',
    ineligibleReason: p.status === 'approved' ? undefined : 'Only people in the team directory (approved profiles) can have a card.',
  };
}

/** An app user (staff who sign in). */
export function subjectFromUser(u: { id: string; firstName?: string; lastName?: string; role: string; phone?: string | null; isActive?: boolean; hospitalId?: string | null }): CardSubject {
  const active = u.isActive !== false;
  return {
    kind: 'staff',
    subjectId: u.id,
    name: clean(`${u.firstName ?? ''} ${u.lastName ?? ''}`),
    roleLabel: prettifyRole(u.role),
    phone: clean(u.phone) || null,
    band: 'STAFF',
    hospitalId: u.hospitalId ?? null,
    eligible: active,
    ineligibleReason: active ? undefined : 'This account is deactivated.',
  };
}

export const NO_PHOTO_TEXT = 'Ask for their photo first';

/** Why a card cannot be issued now, in words, or null. */
export function issueProblem(s: CardSubject, photo: string | null | undefined, online: boolean): string | null {
  if (!s.eligible) return s.ineligibleReason ?? 'This person cannot have a card.';
  if (!s.name) return 'Their name is missing.';
  if (!photo) return `${NO_PHOTO_TEXT}: a card needs a clear headshot.`;
  if (!online) return 'Issuing a card needs the internet (the Staff ID is handed out by the server). Connect and try again.';
  return null;
}

/** A refusal from the server in words. */
export function cardErrorText(code: string | null | undefined, detail?: string | null): string {
  switch (code) {
    case 'forbidden': return 'You may not issue or change ID cards. Ask a coordinator or an administrator.';
    case 'not_found': return 'That person or card was not found.';
    case 'not_eligible': return 'This person cannot have a card now (not in the team directory, or the account is deactivated).';
    case 'no_photo': return `${NO_PHOTO_TEXT}: a card needs a clear headshot.`;
    case 'bad_photo': return 'Their photo could not be used for the card. Ask them for a new one.';
    case 'has_card': return 'They already have a current card. Print it again, or re-issue it.';
    case 'already_revoked': return 'That card was already revoked.';
    case 'bad_input': return detail === 'reason' ? 'Give a reason.' : detail === 'role' ? 'The role is missing or too long.' : detail === 'valid_months' ? 'A card is valid for 1 to 60 months.' : 'Something in the request was not right.';
    default: return 'The server could not do that. Try again.';
  }
}

/** "8 Dec 2027" (UTC date, so every device prints the same). */
export function cardDate(iso: string | null | undefined): string {
  const t = time(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t);
  const m = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][d.getUTCMonth()];
  return `${d.getUTCDate()} ${m} ${d.getUTCFullYear()}`;
}

/** The PDF's file name. */
export function cardFileName(c: Pick<StaffCardRow, 'staff_id' | 'name'>, layout: 'card' | 'a4'): string {
  const who = c.name.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'staff';
  return `ID-card-${c.staff_id}-${who}${layout === 'a4' ? '-A4-sheet' : ''}.pdf`;
}

/**
 * Text the PDF's built-in Helvetica can draw: accents outside Latin-1 are
 * dropped (Ọ -> O, ụ -> u), typographic quotes and dashes kept simple.
 */
export function pdfSafe(s: string): string {
  return Array.from(String(s ?? '')).map(ch => {
    const code = ch.codePointAt(0) ?? 0;
    if (code <= 0xff) return ch;
    if (ch === '‘' || ch === '’') return "'";
    if (ch === '“' || ch === '”') return '"';
    if (ch === '–' || ch === '—') return '-';
    if (ch === '…') return '...';
    const base = ch.normalize('NFKD').replace(/[̀-ͯ]/g, '');
    return Array.from(base).every(c => (c.codePointAt(0) ?? 0) <= 0xff) ? base : '';
  }).join('');
}

// ── Text fit ─────────────────────────────────────────────────────────────────

/** Width of `text` at `size` (points), in the same unit as maxWidth. */
export type Measure = (text: string, size: number) => number;

export interface FitOptions {
  maxWidth: number;
  maxSize: number;
  minSize: number;
  /** 1 or 2. */
  maxLines?: number;
  /** Size step when shrinking (points). */
  step?: number;
}

export interface Fitted { lines: string[]; size: number; truncated: boolean }

/** Cut `text` with an ellipsis until it fits. */
function ellipsize(text: string, size: number, maxWidth: number, measure: Measure): string {
  if (measure(text, size) <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && measure(`${t.trimEnd()}...`, size) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}...`;
}

/** The best two-line split (the longer line as short as possible), or null with one word. */
function splitTwo(words: string[], size: number, measure: Measure): [string, string] | null {
  if (words.length < 2) return null;
  let best: [string, string] | null = null;
  let bestW = Infinity;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' ');
    const b = words.slice(i).join(' ');
    const w = Math.max(measure(a, size), measure(b, size));
    if (w < bestW) { bestW = w; best = [a, b]; }
  }
  return best;
}

/**
 * Fit text in a box: the largest size (from maxSize down to minSize) at which
 * it fits on one line; else, if two lines are allowed, the largest size at
 * which a two-line split fits; else minSize with the line(s) shortened.
 */
export function fitText(text: string, o: FitOptions, measure: Measure): Fitted {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  const step = o.step ?? 0.25;
  const maxLines = Math.max(1, Math.min(2, o.maxLines ?? 1));
  if (!t) return { lines: [''], size: o.maxSize, truncated: false };
  for (let s = o.maxSize; s >= o.minSize - 1e-9; s -= step) {
    if (measure(t, s) <= o.maxWidth) return { lines: [t], size: round(s), truncated: false };
  }
  const words = t.split(' ');
  if (maxLines === 2 && words.length > 1) {
    for (let s = o.maxSize; s >= o.minSize - 1e-9; s -= step) {
      const two = splitTwo(words, s, measure);
      if (two && Math.max(measure(two[0], s), measure(two[1], s)) <= o.maxWidth) return { lines: two, size: round(s), truncated: false };
    }
    const two = splitTwo(words, o.minSize, measure)!;
    return { lines: [ellipsize(two[0], o.minSize, o.maxWidth, measure), ellipsize(two[1], o.minSize, o.maxWidth, measure)], size: o.minSize, truncated: true };
  }
  return { lines: [ellipsize(t, o.minSize, o.maxWidth, measure)], size: o.minSize, truncated: true };
}

/** Wrap text into at most `maxLines` lines at one size (greedy, words kept whole when possible). */
export function wrapText(text: string, size: number, maxWidth: number, measure: Measure): string[] {
  const words = String(text ?? '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (!cur || measure(next, size) <= maxWidth) cur = next;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

/** The largest size from maxSize down at which the text wraps into maxLines (else the last lines are cut). */
export function fitParagraph(text: string, o: { maxWidth: number; maxSize: number; minSize: number; maxLines: number; step?: number }, measure: Measure): Fitted {
  const step = o.step ?? 0.25;
  for (let s = o.maxSize; s >= o.minSize - 1e-9; s -= step) {
    const lines = wrapText(text, s, o.maxWidth, measure);
    if (lines.length <= o.maxLines && lines.every(l => measure(l, s) <= o.maxWidth)) return { lines, size: round(s), truncated: false };
  }
  const lines = wrapText(text, o.minSize, o.maxWidth, measure);
  const kept = lines.slice(0, o.maxLines).map(l => ellipsize(l, o.minSize, o.maxWidth, measure));
  if (lines.length > o.maxLines) kept[kept.length - 1] = ellipsize(`${kept[kept.length - 1].replace(/\.\.\.$/, '')}...`, o.minSize, o.maxWidth, measure);
  return { lines: kept, size: o.minSize, truncated: true };
}

const round = (n: number) => Math.round(n * 100) / 100;
