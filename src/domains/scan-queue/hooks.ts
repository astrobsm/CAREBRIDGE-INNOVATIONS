/**
 * Live lists of scan jobs for the tray, a scanner, a form section and the
 * patient's record (Dexie, so they update as jobs are read).
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import { thisDeviceId } from './queue';
import { fieldJobs, isOpen, normaliseJob, sortNewestFirst, type ScanJob, type ScanTarget } from './records';

/**
 * Open scans of one text field (its own target) for one patient. With no
 * target or no patient, nothing: a scan without a patient is never offered
 * back to a field (it waits in the header tray instead).
 */
export function useFieldScanJobs(target: string | null | undefined, patientId: string | null | undefined): ScanJob[] | undefined {
  return useLiveQuery(async () => {
    if (!target || !patientId) return [];
    const rows = await db.scanJobs.where('patientId').equals(patientId).toArray();
    return sortNewestFirst(fieldJobs(rows.map(normaliseJob), target, patientId));
  }, [target, patientId]);
}

/** Open jobs (waiting, ready, failed) saved on this device or by this user. */
export function useTrayJobs(userId?: string): ScanJob[] | undefined {
  return useLiveQuery(async () => {
    const mine = thisDeviceId();
    const all = await db.scanJobs.toArray();
    return sortNewestFirst(all.map(normaliseJob).filter(j => isOpen(j) && (j.deviceId === mine || (!!userId && j.createdBy === userId))));
  }, [userId]);
}

/**
 * Open jobs of one scanner for one patient, and/or scanned on one page path.
 * With neither, nothing (a closed scanner asks for nothing).
 */
export function useFormScanJobs(target: ScanTarget, opts: { patientId?: string | null; path?: string }): ScanJob[] | undefined {
  const { patientId, path } = opts;
  return useLiveQuery(async () => {
    if (!patientId && !path) return [];
    const rows = patientId
      ? await db.scanJobs.where('patientId').equals(patientId).toArray()
      : await db.scanJobs.where('target').equals(target).toArray();
    return sortNewestFirst(rows.map(normaliseJob).filter(j => j.target === target && isOpen(j)
      && (!path || pathOf(j.returnPath) === path)));
  }, [target, patientId, path]);
}

/** The patient a page belongs to, from its route (/patients/:id/...). */
export function patientIdFromPath(pathname: string): string | null {
  const m = pathname.match(/^\/patients\/([^/?#]+)/);
  if (!m) return null;
  const id = decodeURIComponent(m[1]);
  return id === 'new' ? null : id;
}

/** Every job for a patient, newest first (the Scanned documents section). */
export function usePatientScanJobs(patientId?: string): ScanJob[] | undefined {
  return useLiveQuery(async () => {
    if (!patientId) return [];
    return sortNewestFirst((await db.scanJobs.where('patientId').equals(patientId).toArray()).map(normaliseJob));
  }, [patientId]);
}

/** The path part of a stored return path ("/patients/x?tab=results" -> "/patients/x"). */
export function pathOf(returnPath: string | null | undefined): string {
  return String(returnPath ?? '').split(/[?#]/)[0];
}
