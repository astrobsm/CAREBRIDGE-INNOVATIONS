/**
 * The team links' read-only briefing: one Postgres function per link type,
 * called with plain fetch and the public anon key, the same way the links'
 * own calls are made (supabase/migrations/20270101100000_patient_briefings.sql).
 */
import { fromStored } from '../stored';
import type { Briefing } from '../types';

export type LinkKind = 'ward_nurse' | 'home_visit' | 'family';

export const LINK_BRIEFING_RPC: Record<LinkKind, string> = {
  ward_nurse: 'app_ward_nurse_briefing',
  home_visit: 'app_home_care_visit_briefing',
  family: 'app_home_care_family_briefing',
};

export type LinkBriefingResult =
  | { ok: true; briefing: Briefing | null; publishedAt: string | null }
  | { ok: false; error: string; message: string };

const MESSAGE: Record<string, string> = {
  invalid: 'This link has expired or been replaced. Ask the coordinator for a new one.',
  locked: 'Too many wrong PINs. Wait 15 minutes, then try again.',
  wrong_pin: 'The PIN is not right. Open the link again and re-enter it.',
  pin_required: 'Enter your PIN first.',
  not_assigned: 'This patient is no longer on your list.',
  not_active: 'Home care for this patient is not active.',
  offline: 'No connection. Try again when you have signal.',
  server: 'The server could not answer. Try again in a moment.',
};

export interface LinkApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export function linkEnvConfig(): LinkApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export async function fetchLinkBriefing(kind: LinkKind, token: string, pin: string, patientId?: string, cfg: LinkApiConfig = linkEnvConfig()): Promise<LinkBriefingResult> {
  const base = cfg.url.replace(/\/+$/, '');
  if (!base || !cfg.anonKey) return { ok: false, error: 'server', message: 'This page is not connected to the AstroHEALTH server.' };
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const body: Record<string, unknown> = { p_token: token, p_pin: pin };
  if (kind === 'ward_nurse') body.p_patient_id = patientId ?? '';
  let res: Response;
  try {
    res = await doFetch(`${base}/rest/v1/rpc/${LINK_BRIEFING_RPC[kind]}`, {
      method: 'POST',
      headers: { apikey: cfg.anonKey, Authorization: `Bearer ${cfg.anonKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body), cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
    });
  } catch {
    return { ok: false, error: 'offline', message: MESSAGE.offline };
  }
  if (!res.ok) return { ok: false, error: 'server', message: MESSAGE.server };
  const r = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; briefing?: unknown; published_at?: string | null } | null;
  if (!r || r.ok !== true) {
    const error = r?.error ?? 'server';
    return { ok: false, error, message: MESSAGE[error] ?? MESSAGE.server };
  }
  return { ok: true, briefing: r.briefing ? fromStored(r.briefing) : null, publishedAt: r.published_at ?? null };
}
