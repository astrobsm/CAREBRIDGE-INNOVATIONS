/**
 * The public surgery-link page's only server calls: three Postgres functions
 * through PostgREST with plain fetch and the public anon key — no
 * supabase-js, no session, no cookies. The anon role reaches nothing else
 * (supabase/migrations/20261211100000_surgery_shares.sql).
 */
import type { SurgeryLinkPayload, SurgeryShareKind, SurgeryShareSnapshot } from '../types';

export interface SurgeryShareMeta {
  kind: SurgeryShareKind;
  patient_name: string | null;
  procedure_name: string | null;
  shared_by: string | null;
  invitee_name: string | null;
  created_at: string;
  expires_at: string;
  snapshot_at: string | null;
  submission_count: number;
  last_submitted_at: string | null;
  submissions_left: number;
}

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' | 'limit' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string };

export type OpenResult = { ok: true; share: SurgeryShareMeta; snapshot: SurgeryShareSnapshot } | Refusal;
export type SubmitResult = { ok: true; submission_id: string; submitted_at: string } | Refusal | { ok: false; error: 'bad_payload'; detail?: string };
export type StatusResult = { needs_pin: boolean; expired_or_invalid: boolean; kind?: SurgeryShareKind };

export class SurgeryApiError extends Error {
  constructor(message: string, readonly offline: boolean) { super(message); this.name = 'SurgeryApiError'; }
}

export const RPC = { status: 'app_surgery_share_status', open: 'app_surgery_share_open', submit: 'app_surgery_share_submit' } as const;

export function envConfig() {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createSurgeryApi(cfg: { url: string; anonKey: string; fetchImpl?: typeof fetch }) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new SurgeryApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new SurgeryApiError('No connection. Your entries are kept on this page — check the connection and try again.', true);
    }
    if (!res.ok) throw new SurgeryApiError(`The server could not answer (${res.status}). Your entries are kept — try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<StatusResult>(RPC.status, { p_token: token }),
    open: (token: string, pin: string) => rpc<OpenResult>(RPC.open, { p_token: token, p_pin: pin }),
    submit: (token: string, pin: string, payload: SurgeryLinkPayload) => rpc<SubmitResult>(RPC.submit, { p_token: token, p_pin: pin, p_payload: payload }),
  };
}
export type SurgeryApi = ReturnType<typeof createSurgeryApi>;
