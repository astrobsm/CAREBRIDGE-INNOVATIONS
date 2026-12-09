/**
 * The verify page's only server call: one Postgres function through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, no cookies. The anon role has no access to any table
 * (supabase/migrations/20261216100000_staff_id_cards.sql).
 */

export type VerifyStatus = 'valid' | 'expired' | 'revoked' | 'replaced';

export type VerifyResult =
  | {
      ok: true;
      status: VerifyStatus;
      valid: boolean;
      name: string;
      role_label: string;
      staff_id: string;
      band: string;
      photo_mime: string;
      photo_data: string;
      issued_at: string;
      expires_at: string;
      checked_at: string;
    }
  | { ok: false; error: 'not_found' | 'invalid' | 'rate_limited' };

export interface VerifyApiConfig {
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

export class VerifyApiError extends Error {
  constructor(message: string, readonly offline: boolean) {
    super(message);
    this.name = 'VerifyApiError';
  }
}

export const RPC_VERIFY = 'app_staff_card_verify';

export function verifyEnvConfig(): VerifyApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export function createVerifyApi(cfg: VerifyApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return {
    async verify(token: string): Promise<VerifyResult> {
      if (!base || !cfg.anonKey) throw new VerifyApiError('This page is not connected to the server.', false);
      let res: Response;
      try {
        res = await doFetch(`${base}/rest/v1/rpc/${RPC_VERIFY}`, {
          method: 'POST',
          headers: {
            apikey: cfg.anonKey,
            Authorization: `Bearer ${cfg.anonKey}`,
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ p_token: token }),
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy: 'no-referrer',
        });
      } catch {
        throw new VerifyApiError('No connection. Check the internet connection and try again.', true);
      }
      if (!res.ok) throw new VerifyApiError(`The server could not answer (${res.status}). Try again in a moment.`, false);
      return (await res.json()) as VerifyResult;
    },
  };
}
