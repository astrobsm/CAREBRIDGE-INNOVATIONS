/**
 * The document scanner on the offline-first scan queue (target 'document'):
 * where a scan comes back to, the round's context it carries, and laying what
 * Claude read onto the pages. Pure.
 *
 * A document scan is reviewed on the patient's Scanned documents section
 * (/patients/:id?tab=documents&scanJob=), wherever it was taken (ward round,
 * scribe). The round's context (admission, encounter, ward round) travels in
 * that return path, so the saved document keeps it without a new column.
 */
import type { ScannedDocument, ScannedDocumentPage } from '../../../types';
import type { DocumentFields } from '../../scan-queue/readers';
import type { ScanJob } from '../../scan-queue/records';

export interface DocumentScanContext { admissionId?: string; encounterId?: string; wardRoundId?: string }

/** Where a document scan comes back to (the patient's Scanned documents, with the round's context). */
export function documentScanReturnPath(ctx: DocumentScanContext & { patientId?: string }, here = '/'): string {
  if (!ctx.patientId) return `${here.split(/[?#]/)[0] || '/'}?scanJob=:jobId`;
  const q = new URLSearchParams({ tab: 'documents' });
  if (ctx.admissionId) q.set('admissionId', ctx.admissionId);
  if (ctx.encounterId) q.set('encounterId', ctx.encounterId);
  if (ctx.wardRoundId) q.set('wardRoundId', ctx.wardRoundId);
  return `/patients/${encodeURIComponent(ctx.patientId)}?${q.toString()}&scanJob=:jobId`;
}

/** The round's context back from a stored return path (a scan reviewed later, from the patient's page). */
export function documentScanContext(returnPath: string | null | undefined): DocumentScanContext {
  const q = new URLSearchParams(String(returnPath ?? '').split('?')[1]?.split('#')[0] ?? '');
  const pick = (k: string) => q.get(k) || undefined;
  return { admissionId: pick('admissionId'), encounterId: pick('encounterId'), wardRoundId: pick('wardRoundId') };
}

/**
 * The scans to list in the merged Scanned documents section beside the saved
 * documents: a document scan that was applied is the saved document (same
 * page ids) and is not listed twice; discarded scans only when asked for.
 */
export function scanJobsForSection<J extends Pick<ScanJob, 'status' | 'target' | 'pageRefs'>>(
  jobs: J[], docs: Array<Pick<ScannedDocument, 'pages'>>, showDiscarded: boolean,
): { list: J[]; hiddenDiscarded: number } {
  const savedPages = new Set(docs.flatMap(d => (d.pages ?? []).map(p => p.id)));
  const notDuplicated = jobs.filter(j => !(j.target === 'document' && j.status === 'applied' && (j.pageRefs ?? []).some(r => savedPages.has(r.id))));
  const list = showDiscarded ? notDuplicated : notDuplicated.filter(j => j.status !== 'discarded');
  return { list, hiddenDiscarded: notDuplicated.length - list.length };
}

/** What Claude read, laid onto the pages on screen (matched by page id; the screen's order is kept). */
export function pagesWithRead(pages: ScannedDocumentPage[], read: Pick<DocumentFields, 'pages'> | null | undefined): ScannedDocumentPage[] {
  if (!read?.pages?.length) return pages;
  const byId = new Map(read.pages.map(p => [p.id, p]));
  return pages.map(p => {
    const r = byId.get(p.id);
    return r ? { ...p, ocrText: r.text || '' } : p;
  });
}

/** The key of the document scanner's unsent pages on the device (one per patient, else per page). */
export const documentDraftKey = (patientId: string | undefined, path: string) => `document:${patientId || path.split(/[?#]/)[0]}`;
