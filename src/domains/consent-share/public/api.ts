/**
 * The public consent-link page's only server calls: three Postgres functions
 * through PostgREST with plain fetch and the public anon key — no
 * supabase-js, no session, no cookies. The anon role reaches nothing else
 * (supabase/migrations/20261212100000_consent_shares.sql).
 */
import type { ConsentLinkPayload, ConsentShareSnapshot } from '../types';

export interface ConsentShareMeta {
  shared_by: string | null;
  created_at: string;
  expires_at: string;
  snapshot_at: string | null;
  /** The link has taken a signed submission (any, even a rejected one). */
  submitted: boolean;
  submitted_at: string | null;
  /**
   * The latest signed submission and the surgeon's decision; null when never
   * signed. Absent (undefined) from a server without
   * 20261214100000_consent_link_reject_resign.sql.
   */
  decision?: ConsentDecision | null;
  /** The link takes a signature now (never signed, or rejected and under the cap). */
  can_sign?: boolean;
}

/** Only these fields: the reason when rejected, the surgeon's name when countersigned. */
export interface ConsentDecision {
  status: 'pending' | 'accepted' | 'rejected';
  submitted_at?: string | null;
  decided_at?: string | null;
  decision_note?: string | null;
  decided_by_name?: string | null;
}

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string };

export type OpenResult = { ok: true; share: ConsentShareMeta; snapshot: ConsentShareSnapshot } | Refusal;
export type SubmitResult =
  | { ok: true; submission_id: string; submitted_at: string }
  | Refusal
  | { ok: false; error: 'bad_payload'; detail?: string }
  | { ok: false; error: 'already_signed'; submitted_at?: string; decision?: ConsentDecision }
  | { ok: false; error: 'too_many_submissions'; decision?: ConsentDecision };
export type StatusResult = { needs_pin: boolean; expired_or_invalid: boolean };

export class ConsentApiError extends Error {
  constructor(message: string, readonly offline: boolean) { super(message); this.name = 'ConsentApiError'; }
}

export const RPC = { status: 'app_consent_share_status', open: 'app_consent_share_open', submit: 'app_consent_share_submit' } as const;

export function envConfig() {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createConsentApi(cfg: { url: string; anonKey: string; fetchImpl?: typeof fetch }) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new ConsentApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new ConsentApiError('No connection. Your answers are kept on this page — check the connection and try again.', true);
    }
    if (!res.ok) throw new ConsentApiError(`The server could not answer (${res.status}). Your answers are kept — try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<StatusResult>(RPC.status, { p_token: token }),
    open: (token: string, pin: string) => rpc<OpenResult>(RPC.open, { p_token: token, p_pin: pin }),
    submit: (token: string, pin: string, payload: ConsentLinkPayload) => rpc<SubmitResult>(RPC.submit, { p_token: token, p_pin: pin, p_payload: payload }),
  };
}
export type ConsentApi = ReturnType<typeof createConsentApi>;
