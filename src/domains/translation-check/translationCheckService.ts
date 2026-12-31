/**
 * The practice's side of the translation check links (owner, 30 Dec 2026):
 * make or renew the link for one handout language (token and PIN made with
 * Web Crypto, only hashes leave the device; the link and PIN are returned
 * once), list and withdraw links, read the ticks and corrections, approve or
 * reject a correction, and fetch the checks that change the handouts.
 * Cloud-only and online-only (supabase/migrations/20270131100000_translation_check_links.sql).
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import { logAuditEvent } from '../../services/auditService';
import { generatePin, generateSalt, generateToken, hashPin, sha256Hex } from '../review-share/shareCrypto';
import { translationCheckUrl } from './route';
import { isCheckLanguage, samePlaceholders, setTranslationChecks, type ApprovedCorrection, type CheckLanguage, type CheckSnapshot, type CheckTick } from './checks';
import { catalogLines, LANGUAGE_LABEL } from './catalog';

export const TRANSLATION_CHECK_MIGRATION = 'supabase/migrations/20270131100000_translation_check_links.sql';
export const TRANSLATION_LINKS_TABLE = 'translation_check_links';
export const TRANSLATION_REVIEWS_TABLE = 'translation_check_reviews';
export const TRANSLATION_LINK_DAYS = 7;
const PAGE = 1000;

export class TranslationCheckError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_installed' | 'not_signed_in' | 'server') {
    super(message);
    this.name = 'TranslationCheckError';
  }
}

export const TRANSLATION_OFFLINE_MESSAGE = 'Translation checks need an internet connection. Connect and try again; nothing was sent.';

const LINK_COLUMNS = 'id, hospital_id, language, checker_label, created_by_name, created_at, expires_at, revoked_at, revoked_reason, access_count, last_accessed_at, locked_until, review_count, last_review_at';
const REVIEW_COLUMNS = 'id, link_id, language, string_key, english_text, shown_text, verdict, correction_text, checker_name, created_at, decision, approved_text, decided_by_name, decided_at';

export interface TranslationLinkRow {
  id: string; hospital_id: string | null; language: CheckLanguage; checker_label: string | null; created_by_name: string | null;
  created_at: string; expires_at: string; revoked_at: string | null; revoked_reason: string | null; access_count: number;
  last_accessed_at: string | null; locked_until: string | null; review_count: number; last_review_at: string | null;
}
export interface TranslationReviewRow {
  id: string; link_id: string; language: CheckLanguage; string_key: string; english_text: string; shown_text: string;
  verdict: 'correct' | 'correction'; correction_text: string | null; checker_name: string; created_at: string;
  decision: 'approved' | 'rejected' | null; approved_text: string | null; decided_by_name: string | null; decided_at: string | null;
}

type Sb = Pick<SupabaseClient, 'from'>;
export interface TranslationDeps { supabase: Sb | null; online: () => boolean; origin: string; now: () => Date }
const defaults = (): TranslationDeps => ({
  supabase: defaultSupabase,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  origin: typeof window !== 'undefined' ? window.location.origin : '',
  now: () => new Date(),
});

function ready(d: TranslationDeps): Sb {
  if (!d.online()) throw new TranslationCheckError(TRANSLATION_OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new TranslationCheckError('Translation checks need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

export function explainTranslationError(e: unknown): TranslationCheckError {
  if (e instanceof TranslationCheckError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === 'PGRST205' || err.code === '42P01' || /does not exist|schema cache/i.test(msg)) {
    return new TranslationCheckError(`Translation checks are not set up on the server yet. An administrator must run ${TRANSLATION_CHECK_MIGRATION} in Supabase.`, 'not_installed');
  }
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new TranslationCheckError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new TranslationCheckError(TRANSLATION_OFFLINE_MESSAGE, 'offline');
  return new TranslationCheckError(`The server refused: ${msg || 'unknown error'}`, 'server');
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainTranslationError(e); }
  if (res.error) throw explainTranslationError(res.error);
  return res.data;
}

export interface CreatedTranslationLink { linkId: string; link: string; pin: string; expiresAt: Date; language: CheckLanguage }

/** The link for one language, open 7 days. A new link for the same language replaces the old one (renewal). */
export async function createTranslationCheckLink(i: {
  language: CheckLanguage; checkerLabel?: string | null; hospitalId?: string | null; sharedBy: { id: string; name: string };
}, deps: Partial<TranslationDeps> = {}): Promise<CreatedTranslationLink> {
  const d = { ...defaults(), ...deps };
  const sb = ready(d);
  if (!isCheckLanguage(i.language)) throw new TranslationCheckError('Choose Nigerian Pidgin, Igbo, Yoruba or Hausa.', 'server');
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const id = globalThis.crypto.randomUUID();
  const now = d.now();
  const row = (await check(sb.from(TRANSLATION_LINKS_TABLE).insert({
    id,
    token_hash: await sha256Hex(token),
    pin_hash: await hashPin(salt, pin),
    pin_salt: salt,
    hospital_id: i.hospitalId ?? null,
    language: i.language,
    checker_label: i.checkerLabel?.trim() || null,
    created_by: i.sharedBy.id,
    created_by_name: i.sharedBy.name,
    expires_at: new Date(now.getTime() + TRANSLATION_LINK_DAYS * 86_400_000).toISOString(),
  }).select('id, expires_at').single())) as unknown as { id: string; expires_at: string } | null;
  void logAuditEvent(i.sharedBy.id, 'create', TRANSLATION_LINKS_TABLE, id, { newValue: { language: i.language } });
  return {
    linkId: id, language: i.language, link: translationCheckUrl(d.origin, token), pin,
    expiresAt: new Date(row?.expires_at ?? now.getTime() + TRANSLATION_LINK_DAYS * 86_400_000),
  };
}

export async function listTranslationLinks(deps: Partial<TranslationDeps> = {}): Promise<TranslationLinkRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  return (await check(sb.from(TRANSLATION_LINKS_TABLE).select(LINK_COLUMNS).order('created_at', { ascending: false }).limit(60))) as unknown as TranslationLinkRow[];
}

export async function revokeTranslationLink(id: string, by: { id: string }, deps: Partial<TranslationDeps> = {}): Promise<void> {
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(TRANSLATION_LINKS_TABLE).update({ revoked_at: new Date().toISOString(), revoked_by: by.id, revoked_reason: 'revoked' }).eq('id', id));
}

/** Every tick and correction sent, oldest first (paged past the server's 1,000-row limit). */
export async function listTranslationReviews(deps: Partial<TranslationDeps> = {}): Promise<TranslationReviewRow[]> {
  const sb = ready({ ...defaults(), ...deps });
  const out: TranslationReviewRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = (await check(sb.from(TRANSLATION_REVIEWS_TABLE).select(REVIEW_COLUMNS)
      .order('created_at', { ascending: true }).order('id', { ascending: true }).range(from, from + PAGE - 1))) as unknown as TranslationReviewRow[] | null;
    out.push(...(rows ?? []));
    if (!rows || rows.length < PAGE) return out;
  }
}

/** Why an approval cannot go through (null: it can). */
export function approvalProblem(r: Pick<TranslationReviewRow, 'language' | 'string_key' | 'english_text' | 'verdict'>, text: string): string | null {
  if (r.verdict !== 'correction') return 'Only a correction can be approved.';
  if (!isCheckLanguage(r.language)) return 'Unknown language.';
  const line = catalogLines(r.language).get(r.string_key);
  if (!line) return 'This line is no longer in the handouts.';
  if (line.english !== r.english_text) return 'The English of this line has changed since it was checked. Ask for it to be checked again.';
  const t = text.trim();
  if (!t) return 'Write the text to approve.';
  if (t.length > 2000) return 'The text is too long (2,000 characters at most).';
  if (!samePlaceholders(line.english, t)) {
    return 'The approved text must keep the same {placeholders} as the English (for example {cups} or {n}).';
  }
  return null;
}

export async function decideCorrection(r: TranslationReviewRow, decision: 'approved' | 'rejected', approvedText: string, by: { id: string; name: string },
  deps: Partial<TranslationDeps> = {}): Promise<void> {
  if (decision === 'approved') {
    const problem = approvalProblem(r, approvedText);
    if (problem) throw new TranslationCheckError(problem, 'server');
  }
  const sb = ready({ ...defaults(), ...deps });
  await check(sb.from(TRANSLATION_REVIEWS_TABLE).update({
    decision, approved_text: decision === 'approved' ? approvedText.trim() : null, decided_by: by.id, decided_by_name: by.name,
  }).eq('id', r.id));
  void logAuditEvent(by.id, 'update', TRANSLATION_REVIEWS_TABLE, r.id, { newValue: { decision, key: r.string_key, language: r.language } });
  if (decision === 'approved') void refreshTranslationChecks(deps).catch(() => undefined);
}

/**
 * What changes the handouts, from the stored reviews: per language and line,
 * the newest review counts as a tick only when it is a tick (a newer
 * correction waiting reopens the line); the newest approved correction
 * replaces the line's text.
 */
export function snapshotFromReviews(rows: TranslationReviewRow[], fetchedAt: string | null): CheckSnapshot {
  const latest = new Map<string, TranslationReviewRow>();
  const approved = new Map<string, TranslationReviewRow>();
  for (const r of rows) {
    const k = `${r.language}\u0000${r.string_key}`;
    const l = latest.get(k);
    if (!l || r.created_at >= l.created_at) latest.set(k, r);
    if (r.decision === 'approved' && r.approved_text) {
      const a = approved.get(k);
      if (!a || (r.decided_at ?? '') >= (a.decided_at ?? '')) approved.set(k, r);
    }
  }
  const ticks: CheckTick[] = [...latest.values()].filter(r => r.verdict === 'correct')
    .map(r => ({ key: r.string_key, language: r.language, english: r.english_text, shown: r.shown_text }));
  const corr: ApprovedCorrection[] = [...approved.values()]
    .map(r => ({ key: r.string_key, language: r.language, english: r.english_text, text: r.approved_text as string, at: r.decided_at ?? r.created_at }));
  return { ticks, approved: corr, fetchedAt };
}

/** Fetch the checks and put them in force on this device (kept for offline use). */
export async function refreshTranslationChecks(deps: Partial<TranslationDeps> = {}): Promise<CheckSnapshot> {
  const d = { ...defaults(), ...deps };
  const rows = await listTranslationReviews(deps);
  const s = snapshotFromReviews(rows, d.now().toISOString());
  setTranslationChecks(s);
  return s;
}

export const translationLinkState = (l: Pick<TranslationLinkRow, 'revoked_at' | 'revoked_reason' | 'expires_at' | 'locked_until'>, now = new Date()) =>
  l.revoked_at ? (l.revoked_reason === 'replaced' ? 'replaced' : l.revoked_reason === 'pin_failures' ? 'blocked' : 'revoked')
    : Date.parse(l.expires_at) <= now.getTime() ? 'expired'
    : l.locked_until && Date.parse(l.locked_until) > now.getTime() ? 'locked' : 'active';

/** The message to send the checker with the link (the PIN goes separately). */
export function translationLinkMessage(i: { language: CheckLanguage; link: string; expiresAt: Date; practice?: string }): string {
  const until = i.expiresAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
  return [
    `Hello, thank you for helping${i.practice ? ` ${i.practice}` : ''} check our patient handouts in ${LANGUAGE_LABEL[i.language]}:`,
    i.link,
    `Open it and enter the PIN you were given. You will see the English beside the ${LANGUAGE_LABEL[i.language]}, line by line: tick each line that is correct, or type how it should read. The link is open until ${until}. Do not share it.`,
  ].join('\n');
}
