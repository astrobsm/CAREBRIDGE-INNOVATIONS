/**
 * The public home-care link page's only server calls: four Postgres
 * functions through PostgREST, with plain fetch and the public anon key. No
 * supabase-js, no session, no cookies.
 *
 * The anon role has no access to any table; these SECURITY DEFINER functions
 * are all it can reach (supabase/migrations/20261205120000_home_care.sql; the
 * weekly updates in 20261208100000_home_care_settings_photos_reports.sql).
 */

import type { HeadshotPayload } from '../../headshots/headshotRules';
import type { HeadshotLinkResult } from '../../headshots/LinkHeadshotPrompt';
import type { LinkKind, LinkSnapshot, MemberSubmissionPayload, PatientSubmissionPayload } from '../types';
import type { ProofListItem, ProofPayload } from '../paymentProof';
import type { AckPayment } from '../receiptCore';

/** A weekly update as the patient's link shows it (never the clinician's notes). */
export type LinkReport =
  | { id: string; private: true; sent_at: string | null }
  | {
    id: string; private: false; sent_at: string | null; period_start: string; period_end: string;
    title?: string | null; greeting?: string | null; closing?: string | null; progress?: string | null;
    sections?: { id?: string; title?: string; lines?: unknown }[] | null; photo_count: number;
  };

export interface LinkReportPhoto { id: string; kind: string; caption: string | null; mime: string; data: string; taken_at: string | null }

type ReportRefusal = { ok: false; error: 'invalid' | 'pin_required' | 'not_available' | 'not_found' | 'wrong_pin' | 'locked'; attempts_left?: number; locked_until?: string };
export type ReportsResult = { ok: true; reports: LinkReport[] } | ReportRefusal;
export type ReportPhotosResult = { ok: true; report_id: string; photos: LinkReportPhoto[] } | ReportRefusal;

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
  /** From 20261209100000_home_care_agreement_v3.sql on, for the signing certificate: what the server recorded. */
  id?: string;
  share_id?: string;
  ip?: string | null;
  user_agent?: string | null;
}

/** The plan link's payment receipts (20261221100000_home_care_assessment_fee.sql). */
export type PaymentsResult =
  /** payments: the recorded payments (20261222100000_home_care_family_receipts.sql; absent before). */
  | { ok: true; proofs: ProofListItem[]; payments?: AckPayment[] }
  | { ok: false; error: 'invalid' | 'pin_required' | 'wrong_pin' | 'locked' | 'not_available' | 'too_many' | 'bad_payload'; detail?: string; max?: number; attempts_left?: number; locked_until?: string };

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
export const RPC_REPORTS = 'app_home_care_link_reports';
/** A team member's headshot (supabase/migrations/20261215100000_staff_headshots.sql). */
export const RPC_MEMBER_PHOTO = 'app_home_care_member_photo';
/** The patient link's payment receipts. */
export const RPC_PAYMENT = 'app_home_care_link_payment';

export function envConfig(): ApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export function createLinkApi(cfg: ApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function rpc<T>(fn: typeof RPC_STATUS | typeof RPC_OPEN | typeof RPC_SUBMIT | typeof RPC_REPORTS | typeof RPC_MEMBER_PHOTO | typeof RPC_PAYMENT, body: Record<string, unknown>): Promise<T> {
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
    /** The patient link's sent weekly updates (a team member's link is refused). */
    reports: (token: string, pin: string) => rpc<ReportsResult>(RPC_REPORTS, { p_token: token, p_pin: pin }),
    /** The photos the clinician included in one update. */
    reportPhotos: (token: string, pin: string, reportId: string) =>
      rpc<ReportPhotosResult>(RPC_REPORTS, { p_token: token, p_pin: pin, p_report_id: reportId }),
    /** The plan fees' receipts sent on this patient link; with a proof, send a new one. */
    payments: (token: string, pin: string, proof?: ProofPayload) =>
      rpc<PaymentsResult>(RPC_PAYMENT, { p_token: token, p_pin: pin, p_proof: proof ?? null }),
    /** Is the team member's headshot on file? (Member invitations only.) */
    headshotStatus: (token: string, pin: string) => rpc<HeadshotLinkResult>(RPC_MEMBER_PHOTO, { p_token: token, p_pin: pin, p_kind: 'invite' }),
    /** Save the team member's headshot. */
    addHeadshot: (token: string, pin: string, photo: HeadshotPayload) =>
      rpc<HeadshotLinkResult>(RPC_MEMBER_PHOTO, { p_token: token, p_pin: pin, p_kind: 'invite', p_photo: photo }),
  };
}

export type LinkApi = ReturnType<typeof createLinkApi>;

/** Only a PNG signature from the payload becomes an <img> source. */
export function signatureSrc(data: string | undefined): string | null {
  if (!data || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
  return `data:image/png;base64,${data}`;
}
