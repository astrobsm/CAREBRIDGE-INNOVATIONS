/**
 * The nurse link's only server calls: four Postgres functions through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, no cookies (supabase/migrations/20261231120000_ward_nurse_links.sql).
 */

import type { NurseEntryPayload, NurseLinkMeta, NursePatient, NursePhotoPayload } from '../wardNurseTypes';

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' | 'limit' | 'not_assigned' | 'no_chart' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string }
  | { ok: false; error: 'too_many'; max?: number }
  | { ok: false; error: 'bad_payload'; detail?: string };

export type NurseOpenResult = { ok: true; link: NurseLinkMeta; patients: NursePatient[] } | Refusal;
export type NurseEntryResult = { ok: true; entry_id: string; done_at: string; target_id: string; flags: string[]; already?: boolean } | Refusal;
export type NursePhotoResult = { ok: true; photo_id: string; already?: boolean } | Refusal;

export interface NurseApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export class NurseApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'NurseApiError';
  }
}

export const RPC_NURSE_STATUS = 'app_ward_nurse_link_status';
export const RPC_NURSE_OPEN = 'app_ward_nurse_open';
export const RPC_NURSE_ENTRY = 'app_ward_nurse_entry';
export const RPC_NURSE_PHOTO = 'app_ward_nurse_photo';
type Rpc = typeof RPC_NURSE_STATUS | typeof RPC_NURSE_OPEN | typeof RPC_NURSE_ENTRY | typeof RPC_NURSE_PHOTO;

export function nurseEnvConfig(): NurseApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createNurseApi(cfg: NurseApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: Rpc, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new NurseApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new NurseApiError('No connection. Your entries are kept on this phone and sent when you have signal.', true);
    }
    if (!res.ok) throw new NurseApiError(`The server could not answer (${res.status}). Your entries are kept on this phone; try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<{ needs_pin: boolean; expired_or_invalid: boolean }>(RPC_NURSE_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<NurseOpenResult>(RPC_NURSE_OPEN, { p_token: token, p_pin: pin }),
    entry: (token: string, pin: string, payload: NurseEntryPayload) => rpc<NurseEntryResult>(RPC_NURSE_ENTRY, { p_token: token, p_pin: pin, p_payload: payload }),
    photo: (token: string, pin: string, photo: NursePhotoPayload) => rpc<NursePhotoResult>(RPC_NURSE_PHOTO, { p_token: token, p_pin: pin, p_photo: photo }),
  };
}

export type NurseApi = ReturnType<typeof createNurseApi>;

// ── Entries kept on the phone until sent (never the PIN, never photos) ──────

export type QueueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const queueKey = (token: string) => `wnl-queue:${token.slice(0, 16)}`;

export function loadQueue(store: QueueStore | null, token: string): NurseEntryPayload[] {
  if (!store) return [];
  try {
    const x = JSON.parse(store.getItem(queueKey(token)) || '[]');
    return Array.isArray(x) ? x.filter(p => p && p.v === 1 && typeof p.clientEntryId === 'string') : [];
  } catch { return []; }
}

export function saveQueue(store: QueueStore | null, token: string, q: NurseEntryPayload[]) {
  if (!store) return;
  try { if (q.length) store.setItem(queueKey(token), JSON.stringify(q)); else store.removeItem(queueKey(token)); } catch { /* storage full or blocked */ }
}
