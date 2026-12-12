/**
 * The public website's only server calls: two Postgres functions through
 * PostgREST, with plain fetch and the public anon key. No supabase-js, no
 * session, no cookies. The anon role has no access to any table
 * (supabase/migrations/20261220100000_public_site.sql); pictures and videos
 * come from the public site-media bucket by plain URL.
 */

import { eventFromRow, type SiteEvent } from './content/events';
import type { EnquiryResult } from './content/enquiry';

export interface SiteApiConfig {
  url: string;
  anonKey: string;
  fetchImpl?: typeof fetch;
}

export class SiteApiError extends Error {
  constructor(message: string, readonly offline: boolean, readonly notInstalled = false) {
    super(message);
    this.name = 'SiteApiError';
  }
}

export const RPC_SITE_PUBLIC = 'app_site_public';
export const RPC_SITE_ENQUIRY = 'app_site_enquiry_submit';

export function siteEnvConfig(): SiteApiConfig {
  return {
    url: String(import.meta.env.VITE_SUPABASE_URL || ''),
    anonKey: String(import.meta.env.VITE_SUPABASE_ANON_KEY || ''),
  };
}

export interface PublicSiteData {
  /** Published parts by key (raw; merge them over the starter text). */
  content: Record<string, unknown>;
  events: SiteEvent[];
  publishedAt: string | null;
}

/** app_site_public()'s answer, checked: unusable events are dropped. */
export function parsePublicSite(raw: unknown): PublicSiteData {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { content?: unknown; events?: unknown; published_at?: unknown };
  const content = r.content && typeof r.content === 'object' && !Array.isArray(r.content) ? (r.content as Record<string, unknown>) : {};
  const events = Array.isArray(r.events) ? r.events.map(eventFromRow).filter((e): e is SiteEvent => !!e) : [];
  return { content, events, publishedAt: typeof r.published_at === 'string' ? r.published_at : null };
}

export function createSiteApi(cfg: SiteApiConfig) {
  const base = cfg.url.replace(/\/+$/, '');
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function rpc<T>(fn: typeof RPC_SITE_PUBLIC | typeof RPC_SITE_ENQUIRY, body: Record<string, unknown>, timeoutMs: number): Promise<T> {
    if (!base || !cfg.anonKey) throw new SiteApiError('This page is not connected to the server.', false);
    const ctl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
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
        signal: ctl?.signal,
      });
    } catch {
      throw new SiteApiError('No connection. Check the internet connection and try again.', true);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (res.status === 404) throw new SiteApiError('The website is not set up on the server yet.', false, true);
    if (!res.ok) throw new SiteApiError(`The server could not answer (${res.status}). Try again in a moment.`, false);
    return (await res.json()) as T;
  }

  return {
    /** The raw answer of app_site_public() (kept on the device as is; read it with parsePublicSite). */
    loadRaw(): Promise<unknown> {
      return rpc<unknown>(RPC_SITE_PUBLIC, {}, 15000);
    },
    submitEnquiry(payload: Record<string, unknown>): Promise<EnquiryResult> {
      return rpc<EnquiryResult>(RPC_SITE_ENQUIRY, { p_payload: payload }, 30000);
    },
  };
}

export type SiteApi = ReturnType<typeof createSiteApi>;
