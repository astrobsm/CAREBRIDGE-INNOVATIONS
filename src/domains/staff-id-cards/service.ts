/**
 * Staff ID cards on the server (cloud only, online only): the cards, the
 * issue / re-issue / revoke functions, the QR code for a re-print, and the
 * card settings. supabase/migrations/20261216100000_staff_id_cards.sql.
 *
 * Kept on this device (localStorage), so a card already seen can be printed
 * again without the internet: the QR code of each card printed here, and the
 * last card settings read.
 */

import { supabase } from '../../services/supabaseClient';
import { cardErrorText, type StaffCardKind, type StaffCardRow } from './rules';
import { cardSettingsId, normaliseCardSettings, type IdCardSettings } from './settings';

export const CARDS_TABLE = 'staff_id_cards';
export const CARD_SETTINGS_TABLE = 'staff_id_card_settings';
export const CARDS_MIGRATION_FILE = 'supabase/migrations/20261216100000_staff_id_cards.sql';

const TOKENS_KEY = 'astrohealth.staffIdCards.tokens.v1';
const SETTINGS_KEY = 'astrohealth.staffIdCards.settings.v1';

export const CARD_COLUMNS = 'id, staff_id, kind, subject_id, hospital_id, name, role_label, band, contact_phone, photo_mime, photo_data, replaces_card_id, issued_at, issued_by, issued_by_name, expires_at, revoked_at, revoked_by, revoked_by_name, revoked_reason';

export class CardError extends Error {
  constructor(message: string, readonly code: string) { super(message); this.name = 'CardError'; }
}

export const OFFLINE_TEXT = 'ID cards need the internet (the Staff ID and the QR code come from the server). Connect and try again.';

function explain(e: unknown): CardError {
  if (e instanceof CardError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42P01' || err.code === '42883' || /does not exist|schema cache|Could not find the function/i.test(msg)) {
    return new CardError(`ID cards are not set up on the server yet. An administrator must run ${CARDS_MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized/i.test(msg)) {
    return new CardError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new CardError(OFFLINE_TEXT, 'offline');
  return new CardError(msg || 'The server could not do that. Try again.', 'server');
}

export const cardErrorMessage = (e: unknown) => explain(e).message;

function sb() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new CardError(OFFLINE_TEXT, 'offline');
  if (!supabase) throw new CardError('The cloud connection is not configured on this installation.', 'not_configured');
  return supabase;
}

async function call<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explain(e); }
  if (res.error) throw explain(res.error);
  return res.data;
}

type RpcResult = { ok: boolean; error?: string; detail?: string; card?: StaffCardRow; token?: string; card_id?: string; staff_id?: string };

async function rpc(fn: string, args: Record<string, unknown>): Promise<RpcResult> {
  const r = (await call(sb().rpc(fn, args) as unknown as PromiseLike<{ data: RpcResult; error: unknown }>)) ?? { ok: false };
  if (!r.ok) throw new CardError(cardErrorText(r.error, r.detail), r.error ?? 'server');
  return r;
}

// ── Cards ────────────────────────────────────────────────────────────────────

export async function listCards(): Promise<StaffCardRow[]> {
  return (await call(sb().from(CARDS_TABLE).select(CARD_COLUMNS).order('issued_at', { ascending: false }).limit(1000))) as unknown as StaffCardRow[];
}

export async function cardsFor(kind: StaffCardKind, subjectId: string): Promise<StaffCardRow[]> {
  return (await call(sb().from(CARDS_TABLE).select(CARD_COLUMNS).eq('kind', kind).eq('subject_id', subjectId).order('issued_at', { ascending: false }).limit(50))) as unknown as StaffCardRow[];
}

export interface CardPhoto { mime: 'image/jpeg' | 'image/png'; data: string; width?: number; height?: number }

export async function issueCard(o: { kind: StaffCardKind; subjectId: string; roleLabel: string; photo: CardPhoto; validMonths: number }): Promise<{ card: StaffCardRow; token: string }> {
  const r = await rpc('app_staff_card_issue', { p_kind: o.kind, p_subject_id: o.subjectId, p_role_label: o.roleLabel.trim(), p_photo: o.photo, p_valid_months: o.validMonths });
  rememberToken(r.card!.id, r.token!);
  return { card: r.card!, token: r.token! };
}

export async function reissueCard(cardId: string, o: { roleLabel: string; photo: CardPhoto; validMonths: number }): Promise<{ card: StaffCardRow; token: string }> {
  const r = await rpc('app_staff_card_reissue', { p_card_id: cardId, p_role_label: o.roleLabel.trim(), p_photo: o.photo, p_valid_months: o.validMonths });
  rememberToken(r.card!.id, r.token!);
  return { card: r.card!, token: r.token! };
}

export async function revokeCard(cardId: string, reason: string): Promise<StaffCardRow> {
  return (await rpc('app_staff_card_revoke', { p_card_id: cardId, p_reason: reason.trim() })).card!;
}

// ── QR codes kept on this device ─────────────────────────────────────────────

function readTokens(): Record<string, string> {
  try { const o = JSON.parse(localStorage.getItem(TOKENS_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
}

function rememberToken(cardId: string, token: string) {
  try { localStorage.setItem(TOKENS_KEY, JSON.stringify({ ...readTokens(), [cardId]: token })); } catch { /* storage full or blocked */ }
}

/** The QR code of a card: this device's copy, else asked from the server (managers, or the card's own holder). */
export async function cardToken(cardId: string): Promise<string> {
  const known = readTokens()[cardId];
  if (known) return known;
  const r = await rpc('app_staff_card_token', { p_card_id: cardId });
  rememberToken(cardId, r.token!);
  return r.token!;
}

// ── Settings ─────────────────────────────────────────────────────────────────

function cachedSettings(id: string): IdCardSettings | null {
  try { const raw = localStorage.getItem(`${SETTINGS_KEY}:${id}`); return raw ? normaliseCardSettings(JSON.parse(raw)) : null; } catch { return null; }
}

function cacheSettings(id: string, s: IdCardSettings) {
  try { localStorage.setItem(`${SETTINGS_KEY}:${id}`, JSON.stringify(s)); } catch { /* storage full: printing still works online */ }
}

/** The card settings for a hospital: the server's (cached here), else this device's copy, else the defaults. */
export async function loadCardSettings(hospitalId?: string | null): Promise<{ settings: IdCardSettings; fromServer: boolean }> {
  const id = cardSettingsId(hospitalId);
  try {
    const row = (await call(sb().from(CARD_SETTINGS_TABLE).select('settings').eq('id', id).maybeSingle())) as { settings?: unknown } | null;
    const s = normaliseCardSettings(row?.settings);
    cacheSettings(id, s);
    return { settings: s, fromServer: true };
  } catch {
    return { settings: cachedSettings(id) ?? normaliseCardSettings({}), fromServer: false };
  }
}

export async function saveCardSettings(s: IdCardSettings, o: { hospitalId?: string | null; actorName?: string }): Promise<IdCardSettings> {
  const id = cardSettingsId(o.hospitalId);
  const settings = normaliseCardSettings(s);
  await call(sb().from(CARD_SETTINGS_TABLE).upsert({
    id, hospital_id: id === 'practice' ? null : id, settings, updated_by_name: o.actorName ?? null,
  }, { onConflict: 'id' }));
  cacheSettings(id, settings);
  return settings;
}
