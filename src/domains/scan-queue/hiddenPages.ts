/**
 * A discarded scan's page photos are HIDDEN from the patient's photographs
 * (the gallery, date comparison, the conference gallery, the documents list,
 * the ward-share snapshot) but never deleted: photos are never deleted in
 * this app. The page stays in patientPhotos (and patient_photos) and still
 * opens from the scan itself (the Scanned documents section).
 *
 * The rule is read from the scan jobs, not from a flag on the photo, so it
 * needs no new column and holds on every device: the cloud scan_jobs row
 * carries status 'discarded' and page_refs (the photo ids), and the sync pulls
 * it into each device's scanJobs.
 *
 * A page that is also part of a scan that was NOT discarded (the same pages
 * read again, then the first job discarded) stays visible.
 *
 * Wound-monitor photos (Stage C) are hidden once APPLIED as well: the photo is
 * then on the wound assessment, which keeps its own copy of the frame (with
 * the measured outline) and which the gallery already shows, so the scan page
 * would be the same photograph twice. While the reading waits to be confirmed
 * it shows, and it still opens from the scan itself afterwards.
 */
import { db } from '../../database';
import type { ScanJob } from './records';

type JobPages = Pick<ScanJob, 'status' | 'pageRefs'> & Partial<Pick<ScanJob, 'target'>>;

/** Does this job's page leave the patient's photos? */
const hidesPages = (j: JobPages) => j.status === 'discarded' || (j.status === 'applied' && j.target === 'wound_photo');

/** The ids of patient photos that only discarded scans (or applied wound-photo scans) use. Pure. */
export function discardedPageIds(jobs: ReadonlyArray<JobPages | null | undefined>): Set<string> {
  const discarded = new Set<string>();
  const kept = new Set<string>();
  for (const j of jobs) {
    if (!j || !Array.isArray(j.pageRefs)) continue;
    for (const ref of j.pageRefs) {
      if (!ref || ref.store !== 'patientPhotos' || !ref.id) continue;
      (hidesPages(j) ? discarded : kept).add(ref.id);
    }
  }
  for (const id of kept) discarded.delete(id);
  return discarded;
}

/** The photos without the pages of discarded scans. Pure; the order is kept. */
export function withoutDiscardedScanPages<T extends { id: string }>(photos: T[], jobs: ReadonlyArray<JobPages | null | undefined>): T[] {
  const hidden = discardedPageIds(jobs);
  return hidden.size ? photos.filter(p => !hidden.has(p.id)) : photos;
}

/**
 * The hidden page ids for one patient (or several), from this device's scan
 * jobs. Never throws: if the jobs cannot be read, nothing is hidden.
 */
export async function hiddenScanPageIds(patientIds: string | string[]): Promise<Set<string>> {
  const ids = (Array.isArray(patientIds) ? patientIds : [patientIds]).filter(Boolean);
  if (!ids.length) return new Set();
  try {
    const table = (db as unknown as { scanJobs?: typeof db.scanJobs }).scanJobs;
    if (!table) return new Set();
    const jobs = await table.where('patientId').anyOf(ids).toArray();
    return discardedPageIds(jobs);
  } catch {
    return new Set();
  }
}

/** A patient's photos without the pages of discarded scans (inside a live query, both tables are watched). */
export async function filterHiddenScanPages<T extends { id: string; patientId?: string }>(photos: T[], patientIds: string | string[]): Promise<T[]> {
  if (!photos.length) return photos;
  const hidden = await hiddenScanPageIds(patientIds);
  return hidden.size ? photos.filter(p => !hidden.has(p.id)) : photos;
}

/** A patient's photos, as the gallery shows them (pages of discarded scans hidden). */
export async function visiblePatientPhotos(patientId: string) {
  const photos = await db.patientPhotos.where('patientId').equals(patientId).toArray();
  return filterHiddenScanPages(photos, patientId);
}
