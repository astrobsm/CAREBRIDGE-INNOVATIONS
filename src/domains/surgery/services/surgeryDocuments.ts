// ---------------------------------------------------------------------------
// Investigation results and clinical photographs for a surgery (Surgical
// Workflow, step 6 "Uploads").
//
// These uploads used to live in React state only: gone on reload, never on
// another device. Now:
//
//   new investigation result  -> db.scannedDocuments (cloud scanned_documents),
//                                encounterId = the surgery, documentType
//                                'lab_result'. An image is compressed (<= ~600
//                                KB) and wrapped in a one-page PDF, because the
//                                cloud row keeps pdf_data_url but NOT the page
//                                images (`pages` is excluded from sync).
//   new clinical photograph   -> db.patientPhotos (cloud patient_photos, whose
//                                data_url and thumb_data_url both sync), kind
//                                'clinical', compressed like every patient photo,
//                                and attached to the surgery (below).
//   an existing document      -> not copied: its reference is added to
//   or photo (the picker)        surgery.preopPackage.attachedDocuments, which
//                                syncs inside surgeries.preop_package (JSONB).
//
// Nothing is deleted: detaching only removes the reference.
// ---------------------------------------------------------------------------
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import type { ScannedDocument, Surgery, User } from '../../../types';
import type { AttachedDocumentRef, PatientDocument } from '../../patient-record/documents';
import { capturePhoto, photoRows, savePhotos } from '../../photos/photoService';
import type { PatientPhoto } from '../../photos/records';
import { fitToCap } from '../../photos/gallery';
import { compressOnCanvas } from '../../review-share/photoCompress';
import { buildPreopPackage } from '../preop/preopPackageService';
import { updateSurgery, actorName } from '../journey/surgeryWrite';
import { buildSurgeryAttachment, imageToPdfDataUrl, isImageDataUrl, isPdfDataUrl, withdrawnAttachment, type UploadedFile } from './surgeryAttachments';

/** A PDF larger than this is refused (it is stored as text in the row and synced). */
export const MAX_UPLOAD_PDF_BYTES = 5 * 1024 * 1024;

export type AttachRole = AttachedDocumentRef['role'];

/** Bytes in a data URL's base64 payload. */
export const dataUrlPayloadBytes = (dataUrl: string) => {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
};

/**
 * The surgery's attached list after picking documents. Pure. A document
 * already stored under the surgery, or already attached, is not added again.
 */
export function mergeAttachedRefs(
  existing: AttachedDocumentRef[] | undefined,
  picked: Array<Pick<PatientDocument, 'ref' | 'linkVia'>>,
  role: AttachRole,
  actor: { id?: string; name?: string },
  at: string,
): { list: AttachedDocumentRef[]; added: AttachedDocumentRef[] } {
  const list = [...(existing ?? [])];
  const have = new Set(list.map(r => r.ref));
  const added: AttachedDocumentRef[] = [];
  for (const p of picked) {
    if (p.linkVia === 'stored' || have.has(p.ref)) continue;
    have.add(p.ref);
    const r: AttachedDocumentRef = { ref: p.ref, role, at, ...(actor.id ? { by: actor.id } : {}), ...(actor.name ? { byName: actor.name } : {}) };
    list.push(r);
    added.push(r);
  }
  return { list, added };
}

/** The surgery, with its pre-op package built if it has none yet (the attached list lives on the package). */
async function surgeryWithPackage(surgeryId: string, user: User): Promise<Surgery> {
  let s = await db.surgeries.get(surgeryId);
  if (!s) throw new Error('Surgery not found: save the planning step first');
  if (!s.preopPackage) {
    s = (await buildPreopPackage(surgeryId, { user })).surgery;
  }
  if (!s.preopPackage) throw new Error('The pre-op package could not be built');
  return s;
}

/** Attach documents already on the patient's record to the surgery. Returns how many were newly attached. */
export async function attachDocumentsToSurgery(surgeryId: string, picked: PatientDocument[], role: AttachRole, user: User): Promise<number> {
  if (!picked.length) return 0;
  const s = await surgeryWithPackage(surgeryId, user);
  const foreign = picked.find(p => p.patientId && p.patientId !== s.patientId);
  if (foreign) throw new Error('That document belongs to another patient');
  const { list, added } = mergeAttachedRefs(s.preopPackage!.attachedDocuments, picked, role, { id: user.id, name: actorName(user) }, new Date().toISOString());
  if (added.length) await updateSurgery(s.id, { preopPackage: { ...s.preopPackage!, attachedDocuments: list } });
  return added.length;
}

/** Remove a reference (the document itself stays on the patient's record). */
export async function detachDocumentFromSurgery(surgeryId: string, ref: string): Promise<void> {
  const s = await db.surgeries.get(surgeryId);
  const list = s?.preopPackage?.attachedDocuments;
  if (!s?.preopPackage || !list?.some(r => r.ref === ref)) return;
  await updateSurgery(s.id, { preopPackage: { ...s.preopPackage, attachedDocuments: list.filter(r => r.ref !== ref) } });
}

export interface InvestigationUploadArgs {
  surgery: Pick<Surgery, 'id' | 'patientId' | 'hospitalId' | 'procedureName'>;
  patientName?: string;
  file: UploadedFile;
  user: User;
  /** Injected in tests (canvas and jsPDF need a browser). */
  compress?: (dataUrl: string) => Promise<string>;
  toPdf?: (imageDataUrl: string, title: string) => Promise<string>;
}

/** Store an uploaded investigation result (image or PDF) on the patient's record, under the surgery. */
export async function storeInvestigationUpload(a: InvestigationUploadArgs): Promise<ScannedDocument> {
  const { file } = a;
  if (!isPdfDataUrl(file.data) && !isImageDataUrl(file.data)) throw new Error('Only images and PDF files can be attached');
  if (isPdfDataUrl(file.data) && dataUrlPayloadBytes(file.data) > MAX_UPLOAD_PDF_BYTES) {
    throw new Error(`That PDF is larger than ${MAX_UPLOAD_PDF_BYTES / 1024 / 1024} MB: scan it at a lower resolution, or photograph the pages`);
  }
  const compress = a.compress ?? (async (src: string) => (await fitToCap(src, compressOnCanvas)).dataUrl);
  const toPdf = a.toPdf ?? imageToPdfDataUrl;
  const data = isImageDataUrl(file.data) ? await compress(file.data) : file.data;
  const imagePdfDataUrl = isImageDataUrl(data) ? await toPdf(data, `Investigation result - ${a.surgery.procedureName}`) : undefined;
  const doc = buildSurgeryAttachment({
    id: uuidv4(), pageId: uuidv4(), kind: 'investigation',
    file: { name: file.name, data }, imagePdfDataUrl,
    surgery: { id: a.surgery.id, procedureName: a.surgery.procedureName },
    patient: { id: a.surgery.patientId, name: a.patientName, hospitalId: a.surgery.hospitalId || a.user.hospitalId },
    user: { id: a.user.id, name: actorName(a.user) },
    now: new Date(),
  });
  await db.scannedDocuments.add(doc);
  void syncRecord('scannedDocuments', doc as unknown as Record<string, unknown>);
  return doc;
}

/** Store a clinical photograph taken for the operation, and attach it to the surgery. */
export async function storeClinicalPhotoUpload(a: {
  surgery: Pick<Surgery, 'id' | 'patientId' | 'hospitalId' | 'procedureName'>;
  file: File;
  consentForPhotography: boolean;
  user: User;
}): Promise<PatientPhoto> {
  if (!a.consentForPhotography) throw new Error('Record the patient\'s consent for clinical photography first');
  const captured = await capturePhoto(a.file);
  const [row] = photoRows([captured], {
    patientId: a.surgery.patientId, hospitalId: a.surgery.hospitalId || a.user.hospitalId || undefined, kind: 'clinical',
    takenAt: new Date().toISOString(), consentForPhotography: true,
    caption: `Pre-op photo · ${a.surgery.procedureName}`,
  }, a.user);
  await savePhotos([row], a.user);
  await attachDocumentsToSurgery(a.surgery.id, [{ ref: `photo:${row.id}`, patientId: row.patientId } as PatientDocument], 'clinical_photo', a.user);
  return row;
}

/** A wrong result uploaded here: kept on the record, re-labelled withdrawn, no longer with the operation. */
export async function withdrawInvestigationUpload(documentId: string): Promise<void> {
  const d = await db.scannedDocuments.get(documentId);
  if (!d) return;
  const u = withdrawnAttachment(d, new Date());
  await db.scannedDocuments.put(u);
  void syncRecord('scannedDocuments', u as unknown as Record<string, unknown>);
}
