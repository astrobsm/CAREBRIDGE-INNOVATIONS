/**
 * The translation check link's only server calls: three Postgres functions
 * through PostgREST, with plain fetch and the public anon key. No
 * supabase-js, no session, no cookies
 * (supabase/migrations/20270131100000_translation_check_links.sql).
 */

import type { CheckLanguage } from '../checks';

export interface StateLatest {
  key: string; english: string; shown: string; verdict: 'correct' | 'correction'; correction: string | null;
  decision: 'approved' | 'rejected' | null; checker: string; at: string;
}
export interface StateApproved { key: string; english: string; text: string; at: string }
export interface CheckState { latest: StateLatest[]; approved: StateApproved[] }
export interface CheckLinkMeta { language: CheckLanguage; expires_at: string; checker_label: string | null }

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string }
  | { ok: false; error: 'too_many'; max?: number }
  | { ok: false; error: 'bad_payload'; detail?: string };

export type CheckOpenResult = { ok: true; link: CheckLinkMeta; state: CheckState } | Refusal;
export type CheckSubmitResult = { ok: true; review_id: string; already?: boolean } | Refusal;

export interface CheckReviewPayload {
  clientReviewId: string; key: string; english: string; shown: string;
  verdict: 'correct' | 'correction'; correction?: string; checkerName: string;
}

export interface CheckApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export class CheckApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'CheckApiError';
  }
}

export const RPC_CHECK_STATUS = 'app_translation_check_status';
export const RPC_CHECK_OPEN = 'app_translation_check_open';
export const RPC_CHECK_SUBMIT = 'app_translation_check_submit';
type Rpc = typeof RPC_CHECK_STATUS | typeof RPC_CHECK_OPEN | typeof RPC_CHECK_SUBMIT;

export function checkEnvConfig(): CheckApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createCheckApi(cfg: CheckApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: Rpc, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new CheckApiError('This page is not connected to the AstroHEALTH server.', false);
    let res: Response;
    try {
      res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new CheckApiError('No connection. Nothing was sent; try again when you have signal.', true);
    }
    if (!res.ok) throw new CheckApiError(`The server could not answer (${res.status}). Try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<{ needs_pin: boolean; expired_or_invalid: boolean; language?: CheckLanguage }>(RPC_CHECK_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<CheckOpenResult>(RPC_CHECK_OPEN, { p_token: token, p_pin: pin }),
    submit: (token: string, pin: string, review: CheckReviewPayload) => rpc<CheckSubmitResult>(RPC_CHECK_SUBMIT, { p_token: token, p_pin: pin, p_review: review }),
  };
}

export type CheckApi = ReturnType<typeof createCheckApi>;

export function refusalText(r: Refusal): string {
  switch (r.error) {
    case 'wrong_pin': return `Wrong PIN.${r.attempts_left != null ? ` ${r.attempts_left} tries left.` : ''}`;
    case 'locked': return 'Too many wrong PINs. Wait 15 minutes and try again.';
    case 'too_many': return 'Too many lines sent today. Continue tomorrow.';
    case 'bad_payload': return 'That line could not be saved. Check what you typed and try again.';
    default: return 'This link has expired or was withdrawn. Ask the clinic for a new one.';
  }
}

export function newClientReviewId(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, '');
}
