/**
 * The family page's only server calls: three Postgres functions through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, no cookies (supabase/migrations/20261229100000_home_care_family_link.sql).
 */

import type { FamilyLinkSnapshot, FamilyTick, FamilyTickPayload } from '../familyTypes';

export interface FamilyLinkMeta {
  family_name: string | null;
  shared_by: string | null;
  created_at: string;
  expires_at: string;
  content_hash: string;
  server_now: string;
  daily_limit: number;
}

type Refusal =
  | { ok: false; error: 'invalid' | 'pin_required' | 'limit' }
  | { ok: false; error: 'wrong_pin'; attempts_left?: number }
  | { ok: false; error: 'locked'; locked_until?: string };

export type FamilyOpenResult = { ok: true; link: FamilyLinkMeta; snapshot: FamilyLinkSnapshot; ticks: FamilyTick[] } | Refusal;
export type FamilyTickResult =
  | { ok: true; tick_id: string; done_at: string; flags: string[]; already?: boolean }
  | Refusal
  | { ok: false; error: 'bad_payload'; detail?: string };

export interface FamilyApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export class FamilyApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'FamilyApiError';
  }
}

export const RPC_FAMILY_STATUS = 'app_home_care_family_link_status';
export const RPC_FAMILY_OPEN = 'app_home_care_family_open';
export const RPC_FAMILY_TICK = 'app_home_care_family_tick';

export function familyEnvConfig(): FamilyApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createFamilyApi(cfg: FamilyApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: typeof RPC_FAMILY_STATUS | typeof RPC_FAMILY_OPEN | typeof RPC_FAMILY_TICK, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new FamilyApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new FamilyApiError('No connection. Your entries are kept on this phone — they are sent when you have signal.', true);
    }
    if (!res.ok) throw new FamilyApiError(`The server could not answer (${res.status}). Your entries are kept on this phone — try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<{ needs_pin: boolean; expired_or_invalid: boolean }>(RPC_FAMILY_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<FamilyOpenResult>(RPC_FAMILY_OPEN, { p_token: token, p_pin: pin }),
    tick: (token: string, pin: string, payload: FamilyTickPayload) => rpc<FamilyTickResult>(RPC_FAMILY_TICK, { p_token: token, p_pin: pin, p_payload: payload }),
  };
}

export type FamilyApi = ReturnType<typeof createFamilyApi>;

// ── Entries kept on the phone until sent (never the PIN) ────────────────────

export type QueueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const queueKey = (token: string) => `hcf-queue:${token.slice(0, 16)}`;
export const NAME_KEY = 'hcf-name';

/** The name of whoever ticks on this phone, remembered for next time. */
export function loadName(store: QueueStore | null): string {
  try { return store?.getItem(NAME_KEY) ?? ''; } catch { return ''; }
}
export function saveName(store: QueueStore | null, name: string) {
  try { store?.setItem(NAME_KEY, name); } catch { /* storage blocked */ }
}

export function loadQueue(store: QueueStore | null, token: string): FamilyTickPayload[] {
  if (!store) return [];
  try {
    const x = JSON.parse(store.getItem(queueKey(token)) || '[]');
    return Array.isArray(x) ? x.filter(p => p && p.kind === 'family_tick') : [];
  } catch { return []; }
}

export function saveQueue(store: QueueStore | null, token: string, q: FamilyTickPayload[]) {
  if (!store) return;
  try { if (q.length) store.setItem(queueKey(token), JSON.stringify(q)); else store.removeItem(queueKey(token)); } catch { /* storage full or blocked */ }
}
