/**
 * Saving patient photographs (Dexie `patientPhotos`, Supabase
 * `patient_photos`). Offline-first: written to Dexie, then mirrored on the
 * existing sync path. Photos are never deleted from the client.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import { logAuditEvent } from '../../services/auditService';
import { actorOf } from '../clinical/services/clerkingService';
import { compressOnCanvas } from '../review-share/photoCompress';
import type { User } from '../../types';
import { CONSENT_KINDS, type PatientPhoto } from './records';
import { THUMB_EDGE, THUMB_QUALITY, fitToCap, photoProblem } from './gallery';

/** A photo captured on the device, compressed and ready to save. */
export interface CapturedPhoto {
  /** Assigned at capture, so a progress entry can list it before it is saved. */
  id: string;
  dataUrl: string;
  thumbDataUrl: string;
  width: number;
  height: number;
  bytes: number;
}

export const readFileAsDataUrl = (file: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result || ''));
  r.onerror = () => reject(new Error('The photo could not be read'));
  r.readAsDataURL(file);
});

/** A chosen or camera file → a compressed photo (≤ 1600 px, ≤ ~600 KB) and its thumbnail. */
export async function capturePhoto(file: File): Promise<CapturedPhoto> {
  if (!/^image\//.test(file.type || 'image/')) throw new Error('That file is not an image');
  const src = await readFileAsDataUrl(file);
  const full = await fitToCap(src, compressOnCanvas);
  const thumb = await compressOnCanvas(full.dataUrl, THUMB_EDGE, THUMB_QUALITY);
  return { id: uuidv4(), dataUrl: full.dataUrl, thumbDataUrl: thumb.dataUrl, width: full.width, height: full.height, bytes: full.bytes };
}

export type PhotoDetails = Pick<PatientPhoto, 'patientId' | 'kind' | 'takenAt' | 'consentForPhotography'>
  & Partial<Pick<PatientPhoto, 'hospitalId' | 'bodySite' | 'view' | 'problemId' | 'progressEntryId' | 'investigationId' | 'caption'>>;

/** The rows to save, checked; throws with the first problem. */
export function photoRows(captured: CapturedPhoto[], details: PhotoDetails, user: User): PatientPhoto[] {
  const actor = actorOf(user);
  const ts = new Date().toISOString();
  return captured.map(c => {
    const row: PatientPhoto = {
      ...details,
      id: c.id,
      takenAt: new Date(details.takenAt).toISOString(),
      caption: details.caption?.trim() || undefined,
      bodySite: details.bodySite?.trim() || undefined,
      view: details.view?.trim() || undefined,
      dataUrl: c.dataUrl, thumbDataUrl: c.thumbDataUrl, width: c.width, height: c.height, bytes: c.bytes,
      authorId: actor.id, authorName: actor.name, authorRole: actor.role ? String(actor.role) : undefined,
      createdAt: ts, updatedAt: ts,
    };
    const problem = photoProblem(row, CONSENT_KINDS);
    if (problem) throw new Error(problem);
    return row;
  });
}

/** Save photos (one transaction), then mirror them to the cloud. */
export async function savePhotos(rows: PatientPhoto[], user: User): Promise<PatientPhoto[]> {
  if (!rows.length) return rows;
  await db.transaction('rw', db.patientPhotos, async () => { await db.patientPhotos.bulkPut(rows); });
  await syncPhotos(rows, user);
  return rows;
}

/** Mirror already-written rows (e.g. inside a larger transaction) and audit them. */
export async function syncPhotos(rows: PatientPhoto[], user: User) {
  for (const r of rows) {
    await syncRecord('patientPhotos', r as unknown as Record<string, unknown>);
    void logAuditEvent(user.id, 'create', 'patient_photos', r.id, { newValue: { kind: r.kind, problemId: r.problemId, investigationId: r.investigationId } });
  }
}

/**
 * Mark a photo analysed, or put it back on the "To analyse" list: saved here
 * first, then mirrored (the history travels on the row, analysis_log).
 */
export async function markPhotoAnalysed(photo: PatientPhoto, change: Partial<PatientPhoto>, user: User): Promise<PatientPhoto> {
  const next = { ...photo, ...change } as PatientPhoto;
  await db.patientPhotos.put(next);
  await syncRecord('patientPhotos', next as unknown as Record<string, unknown>);
  void logAuditEvent(user.id, 'update', 'patient_photos', photo.id, { oldValue: { analysisStatus: photo.analysisStatus }, newValue: { analysisStatus: next.analysisStatus } });
  return next;
}
