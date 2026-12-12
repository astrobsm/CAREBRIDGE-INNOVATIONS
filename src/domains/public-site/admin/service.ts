/**
 * The website editor's server calls (cloud only, online only; nothing is kept
 * in the device database): the content drafts, Publish, events, uploads to
 * the site-media bucket and the enquiries. supabase/migrations/20261220100000_public_site.sql.
 * Never sends a message to anyone.
 */

import { supabase } from '../../../services/supabaseClient';
import { MEDIA_BUCKET } from '../content/media';
import type { MediaRef } from '../content/schema';
import { extensionFor, prepareImage, videoPoster } from './imageResize';
import { uploadProblem } from './rules';

export const SITE_MIGRATION_FILE = 'supabase/migrations/20261220100000_public_site.sql';
export const OFFLINE_TEXT = 'The website editor needs the internet: it saves straight to the cloud. Connect and try again.';

export class SiteEditError extends Error {
  constructor(message: string, readonly code: string) { super(message); this.name = 'SiteEditError'; }
}

function explain(e: unknown): SiteEditError {
  if (e instanceof SiteEditError) return e;
  const err = (e ?? {}) as { code?: string; message?: string; statusCode?: string | number; error?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === 'PGRST205' || err.code === 'PGRST202' || err.code === '42P01' || err.code === '42883' || /does not exist|schema cache|Could not find the function|Bucket not found/i.test(msg)) {
    return new SiteEditError(`The website is not set up on the server yet. An administrator must run ${SITE_MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (/exceeded the maximum allowed size|Payload too large|413/i.test(msg) || String(err.statusCode) === '413') {
    return new SiteEditError('The file is larger than the server accepts (50 MB a file).', 'too_large');
  }
  if (err.code === '42501' || /permission denied|row-level security|violates row-level|JWT|not authorized|Unauthorized/i.test(msg)) {
    return new SiteEditError('The server refused: only coordinators and administrators may edit the website. If you are one, sign out and sign in again while online.', 'forbidden');
  }
  if (err.code === '23505') return new SiteEditError('Another event already uses this web address. Change it and save again.', 'duplicate');
  if (/Failed to fetch|NetworkError|network|timeout|ECONN|Load failed/i.test(msg)) return new SiteEditError(OFFLINE_TEXT, 'offline');
  return new SiteEditError(msg || 'The server could not do that. Try again.', 'server');
}

export const siteErrorMessage = (e: unknown) => explain(e).message;

function sb() {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new SiteEditError(OFFLINE_TEXT, 'offline');
  if (!supabase) throw new SiteEditError('The cloud connection is not configured on this installation.', 'not_configured');
  return supabase;
}

async function call<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explain(e); }
  if (res.error) throw explain(res.error);
  return res.data;
}

export interface Actor { id?: string | null; name?: string | null }

// ── Content ─────────────────────────────────────────────────────────────────

export interface ContentRow {
  key: string;
  draft: Record<string, unknown>;
  published: Record<string, unknown> | null;
  draft_updated_at: string | null;
  draft_updated_by_name: string | null;
  published_at: string | null;
  published_by_name: string | null;
}

export async function loadContentRows(): Promise<ContentRow[]> {
  return (await call(sb().from('site_content').select('key, draft, published, draft_updated_at, draft_updated_by_name, published_at, published_by_name'))) as unknown as ContentRow[];
}

/** Saves these parts' drafts (the public site does not change until Publish). */
export async function saveDrafts(drafts: { key: string; draft: Record<string, unknown> }[], actor: Actor): Promise<void> {
  if (drafts.length === 0) return;
  const rows = drafts.map(d => ({ key: d.key, draft: d.draft, draft_updated_by: actor.id ?? null, draft_updated_by_name: actor.name ? actor.name.slice(0, 120) : null }));
  await call(sb().from('site_content').upsert(rows, { onConflict: 'key' }) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

/** Every draft becomes the public copy, at once. */
export async function publishSite(actorName: string | null): Promise<{ published: number; published_at: string }> {
  const r = (await call(sb().rpc('app_site_publish', { p_actor_name: actorName }) as unknown as PromiseLike<{ data: { ok: boolean; error?: string; published?: number; published_at?: string }; error: unknown }>)) ?? { ok: false };
  if (!r.ok) throw new SiteEditError(r.error === 'forbidden' ? 'Only coordinators and administrators may publish the website.' : 'The website could not be published.', r.error ?? 'server');
  return { published: r.published ?? 0, published_at: r.published_at ?? new Date().toISOString() };
}

// ── Events ──────────────────────────────────────────────────────────────────

export interface EventRow {
  id: string; slug: string; kind: 'event' | 'programme'; title: string;
  start_date: string; start_time: string | null; end_date: string | null; end_time: string | null;
  location: string | null; summary: string | null; description: string | null;
  cover: MediaRef | null; video: MediaRef | null;
  registration_url: string | null; registration_label: string | null;
  published: boolean; updated_at: string; updated_by_name: string | null;
}

const EVENT_COLUMNS = 'id, slug, kind, title, start_date, start_time, end_date, end_time, location, summary, description, cover, video, registration_url, registration_label, published, updated_at, updated_by_name';

export async function listEvents(): Promise<EventRow[]> {
  return (await call(sb().from('site_events').select(EVENT_COLUMNS).order('start_date', { ascending: false }).limit(500))) as unknown as EventRow[];
}

export async function saveEvent(row: Record<string, unknown>, id: string | undefined, actor: Actor): Promise<void> {
  if (id) {
    await call(sb().from('site_events').update(row).eq('id', id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
  } else {
    await call(sb().from('site_events').insert({ ...row, created_by: actor.id ?? null, created_by_name: actor.name ? actor.name.slice(0, 120) : null }) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
  }
}

export async function deleteEvent(id: string): Promise<void> {
  await call(sb().from('site_events').delete().eq('id', id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

// ── Uploads ─────────────────────────────────────────────────────────────────

export interface MediaRow {
  id: string; kind: 'image' | 'video'; path: string; small_path: string | null; poster_path: string | null;
  mime: string; bytes: number; width: number | null; height: number | null; alt: string | null; created_at: string; created_by_name: string | null;
}

export async function listMedia(): Promise<MediaRow[]> {
  return (await call(sb().from('site_media').select('id, kind, path, small_path, poster_path, mime, bytes, width, height, alt, created_at, created_by_name').order('created_at', { ascending: false }).limit(500))) as unknown as MediaRow[];
}

const uuid = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
function folder(kind: 'images' | 'videos', now = new Date()) {
  return `${kind}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

async function put(path: string, blob: Blob, contentType: string) {
  await call(sb().storage.from(MEDIA_BUCKET).upload(path, blob, { contentType, cacheControl: '31536000', upsert: false }) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

export function mediaRefOf(row: MediaRow): MediaRef {
  const ref: MediaRef = { kind: row.kind, path: row.path };
  if (row.small_path) ref.small = row.small_path;
  if (row.poster_path) ref.poster = row.poster_path;
  if (row.width) ref.w = row.width;
  if (row.height) ref.h = row.height;
  if (row.alt) ref.alt = row.alt;
  return ref;
}

/**
 * Uploads a picture (shrunk on the device first) or a video (as it is, at most
 * 50 MB, with a still picture taken from it when the browser can), records it
 * in site_media and returns it.
 */
export async function uploadMedia(file: File, kind: 'image' | 'video', actor: Actor, alt = ''): Promise<MediaRow> {
  const problem = uploadProblem(file, kind);
  if (problem) throw new SiteEditError(problem, 'bad_file');
  sb();
  const id = uuid();
  const uploaded: string[] = [];
  try {
    let row: Omit<MediaRow, 'created_at'>;
    if (kind === 'image') {
      const { full, small } = await prepareImage(file);
      const base = `${folder('images')}/${id}`;
      const path = `${base}.${extensionFor(full.type)}`;
      await put(path, full.blob, full.type); uploaded.push(path);
      let smallPath: string | null = null;
      if (small) { smallPath = `${base}-640.${extensionFor(small.type)}`; await put(smallPath, small.blob, small.type); uploaded.push(smallPath); }
      row = { id, kind, path, small_path: smallPath, poster_path: null, mime: full.type, bytes: full.blob.size, width: full.width, height: full.height, alt: alt.trim().slice(0, 300) || null, created_by_name: actor.name ?? null };
    } else {
      const ext = file.type === 'video/webm' ? 'webm' : file.type === 'video/quicktime' ? 'mov' : 'mp4';
      const base = `${folder('videos')}/${id}`;
      const path = `${base}.${ext}`;
      const poster = await videoPoster(file).catch(() => null);
      await put(path, file, file.type); uploaded.push(path);
      let posterPath: string | null = null;
      if (poster) { posterPath = `${base}-poster.jpg`; await put(posterPath, poster.blob, poster.type); uploaded.push(posterPath); }
      row = { id, kind, path, small_path: null, poster_path: posterPath, mime: file.type, bytes: file.size, width: poster?.width ?? null, height: poster?.height ?? null, alt: alt.trim().slice(0, 300) || null, created_by_name: actor.name ?? null };
    }
    await call(sb().from('site_media').insert({ ...row, created_by: actor.id ?? null }) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
    return { ...row, created_at: new Date().toISOString() };
  } catch (e) {
    // Don't leave orphan files behind.
    if (uploaded.length && supabase) await supabase.storage.from(MEDIA_BUCKET).remove(uploaded).catch(() => undefined);
    throw explain(e);
  }
}

/** Removes a file (and its copies) from storage and from the list. Pages still using it show nothing in its place. */
export async function deleteMedia(row: MediaRow): Promise<void> {
  const paths = [row.path, row.small_path, row.poster_path].filter((p): p is string => !!p);
  await call(sb().storage.from(MEDIA_BUCKET).remove(paths) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
  await call(sb().from('site_media').delete().eq('id', row.id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

export async function updateMediaAlt(id: string, alt: string): Promise<void> {
  await call(sb().from('site_media').update({ alt: alt.trim().slice(0, 300) || null }).eq('id', id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

// ── Enquiries ───────────────────────────────────────────────────────────────

export type EnquiryStatus = 'new' | 'contacted' | 'closed';
export interface EnquiryRow {
  id: string; reference: string; name: string; phone: string; email: string | null; topic: string | null; area: string | null;
  message: string; status: EnquiryStatus; notes: string | null; handled_by_name: string | null; created_at: string; updated_at: string;
}

export async function listEnquiries(): Promise<EnquiryRow[]> {
  return (await call(sb().from('site_enquiries').select('id, reference, name, phone, email, topic, area, message, status, notes, handled_by_name, created_at, updated_at').order('created_at', { ascending: false }).limit(500))) as unknown as EnquiryRow[];
}

export async function updateEnquiry(id: string, patch: { status?: EnquiryStatus; notes?: string | null }, actor: Actor): Promise<void> {
  await call(sb().from('site_enquiries').update({ ...patch, handled_by: actor.id ?? null, handled_by_name: actor.name ? actor.name.slice(0, 120) : null }).eq('id', id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

export async function deleteEnquiry(id: string): Promise<void> {
  await call(sb().from('site_enquiries').delete().eq('id', id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}
