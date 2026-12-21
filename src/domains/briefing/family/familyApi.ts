/**
 * The family page's only server calls: two Postgres functions through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, nothing stored on the device
 * (supabase/migrations/20270102100000_briefing_family_shares.sql).
 */
import { fromStored } from '../stored';
import type { Briefing } from '../types';

export const RPC_STATUS = 'app_family_briefing_status';
export const RPC_OPEN = 'app_open_family_briefing';

export interface FamilyShareMeta {
  patientName: string | null;
  familyName: string | null;
  sharedBy: string | null;
  deckAt: string | null;
  expiresAt: string | null;
  viewNumber: number;
  maxViews: number;
}

export type FamilyError = 'invalid' | 'used_up' | 'locked' | 'wrong_pin' | 'pin_required' | 'offline' | 'server';

export type StatusResult = { ok: true; viewsLeft: number; lockedUntil: string | null } | { ok: false; error: FamilyError; message: string };
export type OpenResult =
  | { ok: true; briefing: Briefing; share: FamilyShareMeta }
  | { ok: false; error: FamilyError; message: string; attemptsLeft?: number };

export const FAMILY_MESSAGE: Record<FamilyError, string> = {
  invalid: 'This link has expired or was cancelled. Ask the clinic for a new link.',
  used_up: 'This link has already been opened twice. Ask the clinic for a new link if you need to see the briefing again.',
  locked: 'Too many wrong PINs. Wait 15 minutes, then try again.',
  wrong_pin: 'That PIN is not right. Check it and try again.',
  pin_required: 'Enter the 4-digit PIN the clinic gave you.',
  offline: 'No connection. Try again when you have signal.',
  server: 'The server could not answer. Try again in a moment.',
};

export interface FamilyApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export function familyEnvConfig(): FamilyApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

const errorOf = (e: unknown): FamilyError => (typeof e === 'string' && e in FAMILY_MESSAGE ? e as FamilyError : 'server');

async function call(fn: string, body: Record<string, unknown>, cfg: FamilyApiConfig): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: FamilyError }> {
  const base = cfg.url.replace(/\/+$/, '');
  if (!base || !cfg.anonKey) return { ok: false, error: 'server' };
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  let res: Response;
  try {
    res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    });
  } catch {
    return { ok: false, error: 'offline' };
  }
  if (!res.ok) return { ok: false, error: 'server' };
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!data || typeof data !== 'object') return { ok: false, error: 'server' };
  return { ok: true, data };
}

/** Whether the link can still open, and how many openings are left. Uses none. */
export async function familyStatus(token: string, cfg: FamilyApiConfig = familyEnvConfig()): Promise<StatusResult> {
  const r = await call(RPC_STATUS, { p_token: token }, cfg);
  if (!r.ok) return { ok: false, error: r.error, message: FAMILY_MESSAGE[r.error] };
  if (r.data.ok !== true) { const error = errorOf(r.data.error); return { ok: false, error, message: FAMILY_MESSAGE[error] }; }
  return { ok: true, viewsLeft: Number(r.data.views_left) || 0, lockedUntil: typeof r.data.locked_until === 'string' ? r.data.locked_until : null };
}

/** Opens the link with the PIN: uses one of its openings when the PIN is right. */
export async function openFamilyBriefing(token: string, pin: string, cfg: FamilyApiConfig = familyEnvConfig()): Promise<OpenResult> {
  const r = await call(RPC_OPEN, { p_token: token, p_pin: pin }, cfg);
  if (!r.ok) return { ok: false, error: r.error, message: FAMILY_MESSAGE[r.error] };
  if (r.data.ok !== true) {
    const error = errorOf(r.data.error);
    const left = Number(r.data.attempts_left);
    return { ok: false, error, message: error === 'wrong_pin' && left > 0 ? `${FAMILY_MESSAGE.wrong_pin} ${left} ${left === 1 ? 'try' : 'tries'} left before it locks.` : FAMILY_MESSAGE[error], attemptsLeft: Number.isFinite(left) ? left : undefined };
  }
  const briefing = fromStored(r.data.deck);
  if (!briefing) return { ok: false, error: 'server', message: FAMILY_MESSAGE.server };
  const s = (r.data.share ?? {}) as Record<string, unknown>;
  const str = (x: unknown) => (typeof x === 'string' && x.trim() ? x : null);
  return {
    ok: true,
    // The family never sees the presenter's prompts.
    briefing: { ...briefing, slides: briefing.slides.map(x => ({ ...x, notes: [] })) },
    share: {
      patientName: str(s.patient_name), familyName: str(s.family_name), sharedBy: str(s.shared_by),
      deckAt: str(s.deck_at), expiresAt: str(s.expires_at),
      viewNumber: Number(s.view_number) || 1, maxViews: Number(s.max_views) || 2,
    },
  };
}
