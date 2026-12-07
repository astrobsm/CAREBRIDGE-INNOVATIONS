/**
 * The visit page's only server calls: four Postgres functions through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, no cookies (supabase/migrations/20261206140000_home_care_visits.sql;
 * the photo function in 20261208100000_home_care_settings_photos_reports.sql).
 */

import type { HeadshotPayload } from '../../../headshots/headshotRules';
import type { HeadshotLinkResult } from '../../../headshots/LinkHeadshotPrompt';
import type { VisitPhotoPayload } from '../photoRules';
import type { OwnVisitSummary, VisitFlag, VisitLinkSnapshot, VisitPayload } from '../visitTypes';
import type { PhotoAddResult } from './photoQueue';

export interface VisitLinkMeta {
  member_name: string | null;
  shared_by: string | null;
  created_at: string;
  expires_at: string;
  content_hash: string;
  server_now: string;
  today_count: number;
  daily_limit: number;
}

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' | 'limit' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string };

export type VisitOpenResult = { ok: true; link: VisitLinkMeta; snapshot: VisitLinkSnapshot; visits: OwnVisitSummary[] } | Refusal;
export type VisitSubmitResult =
  | { ok: true; visit_id: string; phase: 'arrive' | 'complete'; server_at: string; flags: VisitFlag[]; urgent?: boolean; already?: boolean; duration_minutes?: number; distance_m?: number; arrive_distance_m?: number; leave_distance_m?: number }
  | Refusal
  | { ok: false; error: 'bad_payload'; detail?: string };

export interface VisitApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export class VisitApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'VisitApiError';
  }
}

export const RPC_VISIT_STATUS = 'app_home_care_visit_link_status';
export const RPC_VISIT_OPEN = 'app_home_care_visit_open';
export const RPC_VISIT_SUBMIT = 'app_home_care_visit_submit';
export const RPC_VISIT_PHOTO = 'app_home_care_visit_photo_add';
/** The team member's headshot (supabase/migrations/20261215100000_staff_headshots.sql). */
export const RPC_MEMBER_PHOTO = 'app_home_care_member_photo';

export function visitEnvConfig(): VisitApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createVisitApi(cfg: VisitApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: typeof RPC_VISIT_STATUS | typeof RPC_VISIT_OPEN | typeof RPC_VISIT_SUBMIT | typeof RPC_VISIT_PHOTO | typeof RPC_MEMBER_PHOTO, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new VisitApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new VisitApiError('No connection. The visit is kept on this phone — send it when you have signal.', true);
    }
    if (!res.ok) throw new VisitApiError(`The server could not answer (${res.status}). The visit is kept on this phone — try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<{ needs_pin: boolean; expired_or_invalid: boolean }>(RPC_VISIT_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<VisitOpenResult>(RPC_VISIT_OPEN, { p_token: token, p_pin: pin }),
    submit: (token: string, pin: string, payload: VisitPayload) => rpc<VisitSubmitResult>(RPC_VISIT_SUBMIT, { p_token: token, p_pin: pin, p_payload: payload }),
    addPhoto: (token: string, pin: string, photo: VisitPhotoPayload) => rpc<PhotoAddResult>(RPC_VISIT_PHOTO, { p_token: token, p_pin: pin, p_photo: photo }),
    /** Is the team member's headshot on file? */
    headshotStatus: (token: string, pin: string) => rpc<HeadshotLinkResult>(RPC_MEMBER_PHOTO, { p_token: token, p_pin: pin, p_kind: 'visit' }),
    /** Save the team member's headshot. */
    addHeadshot: (token: string, pin: string, photo: HeadshotPayload) =>
      rpc<HeadshotLinkResult>(RPC_MEMBER_PHOTO, { p_token: token, p_pin: pin, p_kind: 'visit', p_photo: photo }),
  };
}

export type VisitApi = ReturnType<typeof createVisitApi>;
