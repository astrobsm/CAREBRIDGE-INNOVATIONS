/**
 * The open home-care forms' only server calls: three Postgres functions
 * through PostgREST, with plain fetch and the public anon key. No
 * supabase-js, no session, no cookies.
 *
 * The anon role has no access to any table; these SECURITY DEFINER functions
 * are all it can reach (supabase/migrations/20261206100000_home_care_applications.sql).
 */

import type { ApplicationPayload, TeamProfilePayload } from '../intake';
import type { ProofListItem, ProofPayload } from '../paymentProof';
import type { FeeReceiptAnswer } from '../receiptCore';

export interface PublicInfo {
  practice_name: string | null;
  practice_phone: string | null;
  practice_whatsapp: string | null;
  practice_email: string | null;
  practice_address: string | null;
  applications_open: boolean;
  team_signup_open: boolean;
}

/** The assessment fee and the account to pay into (blank account fields: the built-in account). */
export interface FeeInfo {
  assessment_fee: number;
  bank_name: string | null;
  account_name: string | null;
  account_number: string | null;
}

export type IntakeSubmitResult =
  /** fee_token and fee: from 20261221100000_home_care_assessment_fee.sql on (applications only). */
  | { ok: true; reference: string; submitted_at: string; fee_token?: string; fee?: FeeInfo }
  | { ok: false; error: 'rate_limited' | 'closed' | 'busy' }
  | { ok: false; error: 'bad_payload'; detail?: string };

export interface IntakeApiConfig {
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

/** The application's fee page (app_home_care_apply_fee). */
export type FeePageResult =
  | {
    ok: true; reference: string; patient_name: string; submitted_at: string;
    status: 'pending' | 'accepted' | 'declined'; fee_status: 'awaiting' | 'confirmed' | 'not_required';
    assessment_fee: number | null; fee: FeeInfo; proofs: ProofListItem[];
    /** Once the fee is confirmed: what the receipt says (20261222100000_home_care_family_receipts.sql; absent before). */
    receipt?: FeeReceiptAnswer | null;
  }
  | { ok: false; error: 'invalid' | 'rate_limited' | 'closed' | 'already_confirmed' | 'too_many'; max?: number }
  | { ok: false; error: 'bad_payload'; detail?: string };

export class IntakeApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'IntakeApiError';
  }
}

export const RPC_PUBLIC_INFO = 'app_home_care_public_info';
export const RPC_APPLY_SUBMIT = 'app_home_care_apply_submit';
export const RPC_JOIN_SUBMIT = 'app_home_care_join_submit';
export const RPC_APPLY_FEE = 'app_home_care_apply_fee';

export function intakeEnvConfig(): IntakeApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export function createIntakeApi(cfg: IntakeApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function rpc<T>(fn: typeof RPC_PUBLIC_INFO | typeof RPC_APPLY_SUBMIT | typeof RPC_JOIN_SUBMIT | typeof RPC_APPLY_FEE, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new IntakeApiError('This page is not connected to the server.', false);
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
      throw new IntakeApiError('No connection. Your answers are kept on this page — check the connection and try again.', true);
    }
    if (!res.ok) throw new IntakeApiError(`The server could not answer (${res.status}). Your answers are kept — try again in a moment.`, false);
    return (await res.json()) as T;
  }

  return {
    info: () => rpc<PublicInfo>(RPC_PUBLIC_INFO, {}),
    apply: (payload: ApplicationPayload) => rpc<IntakeSubmitResult>(RPC_APPLY_SUBMIT, { p_payload: payload }),
    join: (payload: TeamProfilePayload) => rpc<IntakeSubmitResult>(RPC_JOIN_SUBMIT, { p_payload: payload }),
    /** The application's fee page; with a proof, send the receipt. */
    fee: (reference: string, token: string, proof?: ProofPayload) =>
      rpc<FeePageResult>(RPC_APPLY_FEE, { p_reference: reference, p_token: token, p_proof: proof ?? null }),
  };
}

export type IntakeApi = ReturnType<typeof createIntakeApi>;
