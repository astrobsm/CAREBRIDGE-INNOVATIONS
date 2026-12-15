/**
 * Assisted review: asking for a draft, saving edits, approving.
 *
 * Saved to Dexie (woundReviews) first, then mirrored on the existing sync
 * path (wound_reviews). Asking for a draft needs the network (the photos go
 * to the server's vision endpoint); saving, editing and approving do not.
 * Signed-in EMR only: the public wound tool never imports this module.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import {
  assistedReviewFailure, buildReviewUserText, draftToText, focusOf, parseReviewReply, reviewSystemPrompt,
  approveReview, discardReview, editReview,
  type Actor, type WoundReview, type WoundReviewPhotoRef, type WoundReviewSource, type WoundReviewText,
} from './core';

/** At most this many photos per review (the vision endpoint's limit). */
export const MAX_REVIEW_PHOTOS = 3;

export interface RequestReviewInput {
  patientId: string;
  hospitalId?: string;
  source: WoundReviewSource;
  sourceId: string;
  woundId?: string;
  bodySite?: string;
  /** Newest first; the first is the photo being reviewed. Image data is sent, never stored here. */
  photos: Array<WoundReviewPhotoRef & { src: string }>;
  context: Record<string, unknown>;
  by: Actor;
}

/** The vision call, replaceable in tests. Returns the raw JSON text. */
export type VisionTransport = (images: string[], system: string, userText: string, signal?: AbortSignal) => Promise<string>;

const defaultTransport: VisionTransport = async (images, system, userText, signal) => {
  const { proxyVisionJsonText } = await import('../../../services/aiProxy');
  return proxyVisionJsonText(images, system, userText, 8000, signal);
};

async function save(r: WoundReview): Promise<WoundReview> {
  await db.woundReviews.put(r);
  try { await syncRecord('woundReviews', r as unknown as Record<string, unknown>); } catch { /* sent with the next sync */ }
  return r;
}

/** Ask for a draft and save it (status 'draft'). Throws a message fit for the screen. */
export async function requestWoundReview(i: RequestReviewInput, opts: { transport?: VisionTransport; signal?: AbortSignal; now?: () => Date } = {}): Promise<WoundReview> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('An assisted review needs an internet connection. The photo is saved; try again when you are online.');
  }
  // Only photos held on this device (data URLs): the server takes image data, not links.
  const photos = i.photos.filter(p => /^data:image\//.test(p.src || '')).slice(0, MAX_REVIEW_PHOTOS);
  if (!photos.length) throw new Error('This photo is not stored on this device, so it cannot be reviewed here.');
  if (!/^data:image\//.test(i.photos[0]?.src || '')) throw new Error('This photo is not stored on this device, so it cannot be reviewed here.');
  const focus = focusOf(i.context);
  let raw = '';
  try {
    raw = await (opts.transport ?? defaultTransport)(photos.map(p => p.src), reviewSystemPrompt(focus), buildReviewUserText(i.context, photos.length), opts.signal);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/not configured|ANTHROPIC_API_KEY/i.test(msg)) throw new Error('Assisted review is not set up on the server yet.');
    throw new Error(`The assisted review could not be completed: ${assistedReviewFailure(msg)}`);
  }
  const parsed = parseReviewReply(raw);
  if (!parsed.ok) throw new Error(`The assisted review came back incomplete (${parsed.error}). Try again.`);
  const now = (opts.now?.() ?? new Date()).toISOString();
  const r: WoundReview = {
    id: uuidv4(),
    patientId: i.patientId,
    hospitalId: i.hospitalId,
    source: i.source,
    sourceId: i.sourceId,
    woundId: i.woundId,
    photoRefs: photos.map(({ id, recordId, takenAt }) => ({ id, recordId, takenAt })),
    bodySite: i.bodySite,
    status: 'draft',
    draft: parsed.value,
    review: draftToText(parsed.value, focus),
    context: i.context,
    requestedBy: i.by.id,
    requestedByName: i.by.name,
    requestedAt: now,
    createdAt: now,
    updatedAt: now,
  };
  return save(r);
}

export async function saveReviewEdits(r: WoundReview, text: WoundReviewText, by: Actor): Promise<WoundReview> {
  const next = editReview(r, text, by, new Date().toISOString());
  return next === r ? r : save(next);
}

export async function approveWoundReview(r: WoundReview, by: Actor): Promise<WoundReview> {
  return save(approveReview(r, by, new Date().toISOString()));
}

export async function discardWoundReview(r: WoundReview, by: Actor): Promise<WoundReview> {
  return save(discardReview(r, by, new Date().toISOString()));
}
