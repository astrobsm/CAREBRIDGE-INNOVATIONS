/**
 * A page read as plain text through the scan queue, for one text field (or a
 * form's "scan a document" button that fills several fields from the text).
 *
 *   scanTextNow   saves the page and a job on the device first, then reads it
 *                 straight away when it can. Read now: the text comes back and
 *                 the caller adds it to its field (the clinician's edit before
 *                 saving the form is the confirmation) and the job is marked
 *                 applied. Not read now: the job waits; it is offered back to
 *                 the field ("read and ready", Review) only when it has the
 *                 field's own target AND a patient. Without a patient it is
 *                 still kept and read, and waits in the header tray.
 *   applyTextJob  a waiting job, once read: its text to the caller, then applied.
 */
import { db } from '../../database';
import type { Patient, User } from '../../types';
import type { CapturedPhoto } from '../photos/photoService';
import { discardScanJob, enqueueScan, markScanJobApplied, runScanJob, watchScanJob, type EnqueueInput } from './queue';
import { captureDataUrl } from './capture';
import { textOfJob, type ScanJob, type ScanTarget } from './records';

export type ScanPatient = NonNullable<EnqueueInput['patient']>;
/** A host form's patient: the record, its id, or none (null). */
export type ScanPatientInput = ScanPatient | Pick<Patient, 'id'> | string | null | undefined;

export const patientIdOf = (p: ScanPatientInput): string | null =>
  p == null ? null : typeof p === 'string' ? (p || null) : (p.id || null);

/** The patient record to save the scan under (a bare id is looked up on the device). */
export async function resolveScanPatient(p: ScanPatientInput): Promise<ScanPatient | null> {
  const id = patientIdOf(p);
  if (!id) return null;
  if (typeof p === 'object' && p && 'firstName' in p && 'lastName' in p) return p as ScanPatient;
  const row = await db.patients.get(id);
  return (row as ScanPatient | undefined) ?? null;
}

export interface TextScanOutcome {
  job: ScanJob;
  /** The text, when it was read now ('' when Claude found none); null when it waits. */
  text: string | null;
  /** Why it waits (the read was deferred, or failed for good). */
  deferred: { reason: string | null; failed: boolean } | null;
  /** Will a deferred read be offered back in the field? (own target and a patient) */
  offeredBack: boolean;
}

export interface TextScanInput {
  target: ScanTarget;
  patient: ScanPatient | null;
  user: User;
  page: CapturedPhoto;
  /** Where the form is ('?scanJob=:jobId' may be added by the caller). */
  returnPath: string;
  label?: string;
}

/** Save the page and its job on the device, then try to read it now. */
export async function scanTextNow(input: TextScanInput): Promise<TextScanOutcome> {
  const job = await enqueueScan({
    target: input.target, label: input.label || 'Scanned text', documentType: 'document',
    patient: input.patient, returnPath: input.returnPath, pages: [input.page], user: input.user,
    photoKind: 'document', caption: `${input.label || 'Scanned text'}, scanned for reading`,
  });
  const offeredBack = !!input.patient && /^text:/.test(input.target);
  const unwatch = watchScanJob(job.id); // the form is open and waiting: no toast
  let after: ScanJob | undefined;
  try {
    after = await runScanJob(job.id);
  } finally {
    unwatch();
  }
  const cur = after ?? job;
  if (cur.status === 'ready') return { job: cur, text: textOfJob(cur), deferred: null, offeredBack };
  return { job: cur, text: null, deferred: { reason: cur.lastError ?? null, failed: cur.status === 'failed' }, offeredBack };
}

/**
 * The text of a job read now has been added to the field: mark it applied.
 * A page with no text on it is discarded instead (nothing was added).
 */
export async function settleReadNow(outcome: TextScanOutcome, user: Pick<User, 'id' | 'firstName' | 'lastName'>): Promise<void> {
  if (outcome.text === null) return;
  if (outcome.text) await markScanJobApplied(outcome.job.id, user);
  else await discardScanJob(outcome.job.id);
}

/** A waiting job that has been read: hand its text over, then mark it applied. */
export async function applyTextJob(job: ScanJob, user: Pick<User, 'id' | 'firstName' | 'lastName'>, apply: (text: string) => void): Promise<boolean> {
  const fresh = await db.scanJobs.get(job.id);
  if (!fresh || fresh.status !== 'ready') return false; // used meanwhile (another tab, another device)
  const text = textOfJob(fresh);
  apply(text);
  await markScanJobApplied(job.id, user);
  return true;
}

/** Shown when a deferred scan will not come back to the field. */
export function notOfferedBackText(hasPatient: boolean): string {
  return `${hasPatient ? 'This field is not linked to a form' : 'No patient is selected on this form'}, so when it is read it will not come back to this field. It is kept on this device and read when the network allows: find it under the scan icon in the header, where View shows the text to copy.`;
}

/** An image file as a data URL (a PDF is refused: these scanners read photographs). */
export function imageFileToDataUrl(file: Blob): Promise<string> {
  if (file.type && !file.type.startsWith('image/')) return Promise.reject(new Error('Choose a photograph of the page (an image), not a PDF.'));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not open this file'));
    reader.readAsDataURL(file);
  });
}

/**
 * A page reader's "scan a document" button (a photo or file, read as text,
 * then parsed by the page): the page saved first, then read now when it can.
 */
export async function scanImageAsText(input: Omit<TextScanInput, 'page' | 'patient'> & { image: File | Blob | string; patient: ScanPatientInput }): Promise<TextScanOutcome> {
  const src = typeof input.image === 'string' ? input.image : await imageFileToDataUrl(input.image);
  const page = await captureDataUrl(src);
  const patient = await resolveScanPatient(input.patient);
  const { image: _image, patient: _patient, ...rest } = input;
  return scanTextNow({ ...rest, patient, page });
}

/** What the clinician is told when a page reader's scan waits. */
export function savedForLaterText(outcome: Pick<TextScanOutcome, 'offeredBack' | 'deferred'>): string {
  if (outcome.deferred?.failed) {
    return `Saved on this device, but Claude could not read it${outcome.deferred.reason ? ` (${outcome.deferred.reason})` : ''}. Retry it ${outcome.offeredBack ? 'below' : 'from the scan icon in the header'}.`;
  }
  return outcome.offeredBack
    ? 'Saved on this device. It is read when the network allows and offered back here: press Review to use it.'
    : `Saved on this device. ${notOfferedBackText(false)}`;
}
