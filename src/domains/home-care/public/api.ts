/**
 * The public home-care link page's only server calls: three Postgres
 * functions through PostgREST, with plain fetch and the public anon key. No
 * supabase-js, no session, no cookies.
 *
 * The anon role has no access to any table; these SECURITY DEFINER functions
 * are all it can reach (supabase/migrations/20261205120000_home_care.sql).
 */

import type { LinkKind, LinkSnapshot, MemberSubmissionPayload, PatientSubmissionPayload } from '../types';

export interface LinkMeta {
  kind: LinkKind;
  recipient_name: string | null;
  shared_by: string | null;
  created_at: string;
  expires_at: string;
  snapshot_at: string | null;
  content_hash: string;
}

export interface SentSubmission {
  submitted_at: string;
  status: 'pending' | 'accepted' | 'rejected';
  payload: MemberSubmissionPayload | PatientSubmissionPayload;
}

export type StatusResult = { needs_pin: boolean; expired_or_invalid: boolean };

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string }
  | { ok: false; error: 'submitted'; submitted_at?: string };

export type OpenResult = { ok: true; share: LinkMeta; snapshot: LinkSnapshot; submission: SentSubmission | null } | Refusal;
export type SubmitResult = { ok: true; submission_id: string; submitted_at: string } | Refusal | { ok: false; error: 'bad_payload'; detail?: string };

export interface ApiConfig {
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

export class LinkApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'LinkApiError';
  }
}

export const RPC_STATUS = 'app_home_care_link_status';
export const RPC_OPEN = 'app_home_care_link_open';
export const RPC_SUBMIT = 'app_home_care_link_submit';

export function envConfig(): ApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export function createLinkApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function rpc<T>(fn: typeof RPC_STATUS | typeof RPC_OPEN | typeof RPC_SUBMIT, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new LinkApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new LinkApiError('No connection. Your entries are kept on this page — check the connection and try again.', true);
    }
    if (!res.ok) throw new LinkApiError(`The server could not answer (${res.status}). Your entries are kept — try again in a moment.`, false);
    return (await res.json()) as T;
  }

  return {
    status: (token: string) => rpc<StatusResult>(RPC_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<OpenResult>(RPC_OPEN, { p_token: token, p_pin: pin }),
    submit: (token: string, pin: string, payload: MemberSubmissionPayload | PatientSubmissionPayload) =>
      rpc<SubmitResult>(RPC_SUBMIT, { p_token: token, p_pin: pin, p_payload: payload }),
  };
}

export type LinkApi = ReturnType<typeof createLinkApi>;

/** Only a PNG signature from the payload becomes an <img> source. */
export function signatureSrc(data: string | undefined): string | null {
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  return `data:image/png;base64,${data}`;
}
