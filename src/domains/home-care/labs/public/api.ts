/**
 * The lab page's only server calls: three Postgres functions through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, no cookies (supabase/migrations/20261230100000_home_care_role_links.sql).
 */

import type { LabEntry, LabEntryPayload, LabLinkRequest, LabLinkSnapshot } from '../labLinkTypes';

export interface LabLinkMeta {
  lab_name: string;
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

export type LabOpenResult = { ok: true; link: LabLinkMeta; snapshot: LabLinkSnapshot; requests: LabLinkRequest[]; entries: LabEntry[] } | Refusal;
export type LabEntryResult =
  | { ok: true; entry_id: string; done_at: string; flags: string[]; status?: string; already?: boolean }
  | Refusal
  | { ok: false; error: 'bad_payload'; detail?: string };

export interface LabApiConfig { url: string; anonKey: string; fetchImpl?: typeof fetch }

export class LabApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'LabApiError';
  }
}

export const RPC_LAB_STATUS = 'app_home_care_lab_link_status';
export const RPC_LAB_OPEN = 'app_home_care_lab_open';
export const RPC_LAB_ENTRY = 'app_home_care_lab_entry';

export function labEnvConfig(): LabApiConfig {
  return { url: String(import.meta.env.VITE_SUPABASE_URL || ''), anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || '') };
}

export function createLabApi(cfg: LabApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  async function rpc<T>(fn: typeof RPC_LAB_STATUS | typeof RPC_LAB_OPEN | typeof RPC_LAB_ENTRY, body: Record<string, unknown>): Promise<T> {
    if (!base || !cfg.anonKey) throw new LabApiError('This page is not connected to the AstroHEALTH server.', false);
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
      throw new LabApiError('No connection. Your entries are kept on this phone — they are sent when you have signal.', true);
    }
    if (!res.ok) throw new LabApiError(`The server could not answer (${res.status}). Your entries are kept on this phone — try again in a moment.`, false);
    return (await res.json()) as T;
  }
  return {
    status: (token: string) => rpc<{ needs_pin: boolean; expired_or_invalid: boolean }>(RPC_LAB_STATUS, { p_token: token }),
    open: (token: string, pin: string) => rpc<LabOpenResult>(RPC_LAB_OPEN, { p_token: token, p_pin: pin }),
    entry: (token: string, pin: string, payload: LabEntryPayload) => rpc<LabEntryResult>(RPC_LAB_ENTRY, { p_token: token, p_pin: pin, p_payload: payload }),
  };
}

export type LabApi = ReturnType<typeof createLabApi>;

// ── Entries kept on the phone until sent (never the PIN) ────────────────────

export type QueueStore = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const queueKey = (token: string) => `hcl-queue:${token.slice(0, 16)}`;
export const LAB_NAME_KEY = 'hcl-name';

/** The name of whoever enters on this phone, remembered for next time. */
export function loadLabName(store: QueueStore | null): string {
  try { return store?.getItem(LAB_NAME_KEY) ?? ''; } catch { return ''; }
}
export function saveLabName(store: QueueStore | null, name: string) {
  try { store?.setItem(LAB_NAME_KEY, name); } catch { /* storage blocked */ }
}

export function loadLabQueue(store: QueueStore | null, token: string): LabEntryPayload[] {
  if (!store) return [];
  try {
    const x = JSON.parse(store.getItem(queueKey(token)) || '[]');
    return Array.isArray(x) ? x.filter(p => p && p.kind === 'lab_entry') : [];
  } catch { return []; }
}

export function saveLabQueue(store: QueueStore | null, token: string, q: LabEntryPayload[]) {
  if (!store) return;
  try { if (q.length) store.setItem(queueKey(token), JSON.stringify(q)); else store.removeItem(queueKey(token)); } catch { /* storage full or blocked */ }
}
