/**
 * The public ward-round page's only server calls: three Postgres functions
 * through PostgREST, with plain fetch and the public anon key. No
 * supabase-js, no session, no cookies.
 *
 * The anon role has no access to any table; these SECURITY DEFINER functions
 * are all it can reach (supabase/migrations/20261130130000_ward_round_shares.sql).
 */

import type { WardReviewPayload, WardShareSnapshot } from '../types';

export interface WardShareMeta {
  patient_name: string | null;
  shared_by: string | null;
  invitee_name: string | null;
  created_at: string;
  expires_at: string;
  snapshot_at: string | null;
}

export type WardStatusResult = { needs_pin: boolean; expired_or_invalid: boolean };

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string }
  | { ok: false; error: 'submitted'; submitted_at?: string };

export type WardOpenResult = { ok: true; share: WardShareMeta; snapshot: WardShareSnapshot } | Refusal;
export type WardSubmitResult = { ok: true; submission_id: string; submitted_at: string } | Refusal | { ok: false; error: 'bad_payload'; detail?: string };

export interface WardApiConfig {
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

export class WardApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'WardApiError';
  }
}

export const RPC_STATUS = 'app_ward_share_status';
export const RPC_OPEN = 'app_ward_share_open';
export const RPC_SUBMIT = 'app_ward_share_submit';

export function envConfig(): WardApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export function createWardApi(cfg: WardApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function rpc<T>(fn: typeof RPC_STATUS | typeof RPC_OPEN | typeof RPC_SUBMIT, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new WardApiError('This page is not connected to the AstroHEALTH server.', false);
    let res: Response;
    try {
      res = await doFetch(`${base}/rest/v1/rpc/${fn}`, {
        method: 'POST',
        headers: {
          apikey: cfg.anonKey,
          Authorization: `Bearer ${cfg.anonKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      throw new WardApiError('No connection. Your entries are kept on this page — check the connection and try again.', true);
    }
    if (!res.ok) throw new WardApiError(`The server could not answer (${res.status}). Your entries are kept — try again in a moment.`, false);
    return (await res.json()) as T;
  }

  return {
    status: (token: string) => rpc<WardStatusResult>(RPC_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<WardOpenResult>(RPC_OPEN, { p_token: token, p_pin: pin }),
    submit: (token: string, pin: string, payload: WardReviewPayload) => rpc<WardSubmitResult>(RPC_SUBMIT, { p_token: token, p_pin: pin, p_payload: payload }),
  };
}

export type WardApi = ReturnType<typeof createWardApi>;

const SAFE_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Only raster images become <img> sources. */
export function photoSrc(p: { mime: string; data: string }): string | null {
  if (!SAFE_MIME.has(p.mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(p.data || '')) return null;
  return `data:${p.mime};base64,${p.data}`;
}
