/**
 * Photos taken on the visit page wait on the phone until the server has
 * them: kept in IndexedDB (photoStore.ts; localStorage is too small for
 * photos) under the link, so a reload, a dead battery or no signal loses
 * nothing. A photo belongs to one visit (clientVisitId); it is sent after the
 * visit itself reaches the server, then removed from the phone.
 *
 * Pure: the store is passed in (an in-memory one here for tests and for
 * phones without IndexedDB).
 */

import type { PhotoKind, VisitPhotoPayload } from '../photoRules';

export interface PendingPhoto {
  /** scope + ':' + clientPhotoId */
  key: string;
  /** The link this photo was taken on (photoScope). */
  scope: string;
  clientVisitId: string;
  clientPhotoId: string;
  kind: PhotoKind;
  caption: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  data: string;
  width?: number;
  height?: number;
  takenAt: string;
  /** Set when the server refused it for good (shown; the member removes it). */
  error?: string;
}

export interface PhotoStore {
  list(scope: string): Promise<PendingPhoto[]>;
  put(p: PendingPhoto): Promise<void>;
  remove(key: string): Promise<void>;
}

export const photoScope = (token: string) => `hcv-photos:${token.slice(0, 16)}`;
export const photoKey = (scope: string, clientPhotoId: string) => `${scope}:${clientPhotoId}`;

export const newClientPhotoId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);

export function createMemoryPhotoStore(): PhotoStore {
  const m = new Map<string, PendingPhoto>();
  return {
    list: async scope => [...m.values()].filter(p => p.scope === scope).sort((a, b) => (a.takenAt < b.takenAt ? -1 : 1)),
    put: async p => { m.set(p.key, { ...p }); },
    remove: async key => { m.delete(key); },
  };
}

/** What the page sends for a waiting photo. */
export function photoPayloadOf(p: PendingPhoto): VisitPhotoPayload {
  const caption = p.caption.trim();
  return {
    v: 1, clientVisitId: p.clientVisitId, clientPhotoId: p.clientPhotoId, kind: p.kind,
    ...(caption ? { caption: caption.slice(0, 140) } : {}),
    mime: p.mime, data: p.data,
    ...(p.width ? { width: p.width } : {}), ...(p.height ? { height: p.height } : {}),
    takenAt: p.takenAt,
  };
}

export type PhotoAddResult =
  | { ok: true; photo_id: string; already?: boolean; count?: number }
  | { ok: false; error: string; detail?: string; attempts_left?: number; locked_until?: string; max?: number };

/**
 * What to do with a waiting photo after the server answered:
 *   sent    remove it from the phone
 *   retry   keep it (the visit has not reached the server yet; try later)
 *   stop    keep it and stop sending (the link or the PIN was refused)
 *   failed  refused for good (shown with the reason; the member removes it)
 */
export function photoOutcome(r: PhotoAddResult): 'sent' | 'retry' | 'stop' | 'failed' {
  if (r.ok) return 'sent';
  if (r.error === 'no_visit' || r.error === 'limit') return 'retry';
  if (['invalid', 'pin_required', 'wrong_pin', 'locked'].includes(r.error)) return 'stop';
  return 'failed';
}

/** The photos to send now: of visits already sent (not the one being recorded), not refused for good. */
export const photosToSend = (all: PendingPhoto[], currentVisitId?: string | null) =>
  all.filter(p => !p.error && p.clientVisitId !== currentVisitId);
