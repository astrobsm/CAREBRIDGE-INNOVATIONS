/**
 * The patient's documents and pictures for every module: one list over
 *
 *   scannedDocuments          scanned or uploaded reports, consents, letters
 *                             (found by PATIENT, not only by the encounter or
 *                             surgery they were scanned under)
 *   patientPhotos             clinical / wound photographs, photographed lab
 *                             slips and documents
 *   encounter.clinicalPhotos  photos taken inside a clinical encounter
 *
 * Each item says what it is, when, which module it came from, how to preview
 * it on ANY device, and whether it is linked to a given surgery.
 *
 * Preview on any device: a scanned document's page images (`pages`) are NOT
 * synced to the cloud (cloudSyncService excludes them; they stay on the device
 * that scanned them). Only the PDF (`pdfDataUrl`), OCR text and fields sync, so
 * when the pages are absent the preview falls back to the PDF.
 *
 * Pure: the service (documentsService.ts) reads the tables.
 */
import type { ClinicalEncounter, ScannedDocument, ScannedDocumentType } from '../../types';
import type { PatientPhoto, PhotoKind } from '../photos/records';

export type PatientDocumentSource = 'scanned' | 'photo' | 'encounter_photo';

/** ScannedDocumentType for scanned documents; the photo kind for photographs. */
export type PatientDocumentKind = ScannedDocumentType | Exclude<PhotoKind, 'other'> | 'photo_other';

export type DocumentGroup = 'investigations' | 'photos' | 'documents';

export const DOCUMENT_KIND_LABEL: Record<PatientDocumentKind, string> = {
  lab_result: 'Lab report', radiology_report: 'Radiology report', operative_note: 'Operative note', nursing_note: 'Nursing note',
  consent_form: 'Consent form', referral_letter: 'Referral letter', discharge_summary: 'Discharge summary', ecg: 'ECG',
  observation_chart: 'Observation chart', prescription: 'Prescription', other: 'Other document',
  clinical: 'Clinical photo', wound: 'Wound photo', lab_slip: 'Lab slip (photo)', document: 'Document (photo)', photo_other: 'Other photo',
};

export const DOCUMENT_GROUP_OF: Record<PatientDocumentKind, DocumentGroup> = {
  lab_result: 'investigations', radiology_report: 'investigations', ecg: 'investigations', lab_slip: 'investigations',
  clinical: 'photos', wound: 'photos', photo_other: 'photos',
  operative_note: 'documents', nursing_note: 'documents', consent_form: 'documents', referral_letter: 'documents',
  discharge_summary: 'documents', observation_chart: 'documents', prescription: 'documents', other: 'documents', document: 'documents',
};

export const DOCUMENT_GROUP_LABEL: Record<DocumentGroup, string> = {
  investigations: 'Investigations', photos: 'Photographs', documents: 'Other documents',
};

/** Kinds that are investigation reports (results on paper or in a picture). */
export const INVESTIGATION_KINDS: PatientDocumentKind[] = ['lab_result', 'radiology_report', 'ecg', 'lab_slip'];
/** Kinds that are photographs of the patient. */
export const PHOTO_DOCUMENT_KINDS: PatientDocumentKind[] = ['clinical', 'wound', 'photo_other'];

export type DocumentPreview =
  | { type: 'image'; src: string; thumb: string }
  | { type: 'pdf'; src: string }
  | { type: 'none' };

/**
 * A document or picture already on the patient's record, attached to a
 * surgery without copying it (stored in surgery.preopPackage.attachedDocuments,
 * which syncs inside the surgeries.preop_package JSONB column).
 */
export interface AttachedDocumentRef {
  /** PatientDocument.ref: `${source}:${id}`. */
  ref: string;
  /** What it was attached as in the surgical workflow. */
  role: 'investigation' | 'clinical_photo';
  at: string;
  by?: string;
  byName?: string;
}

export interface PatientDocument {
  /** Unique across sources: `${source}:${id}` (an encounter photo: `encounter_photo:${encounterId}:${photoId}`). */
  ref: string;
  id: string;
  source: PatientDocumentSource;
  kind: PatientDocumentKind;
  group: DocumentGroup;
  title: string;
  /** ISO: when it was taken / scanned. */
  at: string;
  /** The module it came from ("Ward round", "Surgery", "Photos" …). */
  module: string;
  preview: DocumentPreview;
  /** OCR text and extracted field values, for search and for matching a report to a request. */
  text: string;
  patientId?: string;
  encounterId?: string;
  wardRoundId?: string;
  investigationId?: string;
  /** Linked to the surgery asked about (stored under it, or attached to it). */
  linkedToSurgery: boolean;
  /** How it is linked: stored under the surgery, or an existing record attached to it. */
  linkVia?: 'stored' | 'attached';
}

export interface DocumentSources {
  scanned?: ScannedDocument[];
  photos?: PatientPhoto[];
  encounters?: Array<Pick<ClinicalEncounter, 'id' | 'createdAt' | 'clinicalPhotos'> & { type?: string }>;
  /** Ids of the patient's surgeries, so a document scanned under one reads "Surgery". */
  surgeryIds?: string[];
  /** Documents attached to the surgery asked about (surgery.preopPackage.attachedDocuments). */
  attached?: AttachedDocumentRef[];
}

export interface DocumentQuery {
  kinds?: PatientDocumentKind[];
  /** Only items on or after this time. */
  since?: Date | string;
  /** Mark (and sort first) the items linked to this surgery. */
  surgeryId?: string | null;
  /** Withdrawn / superseded surgery attachments are left out unless asked for. */
  includeWithdrawn?: boolean;
}

const iso = (...v: Array<unknown>): string | null => {
  for (const x of v) {
    if (x == null || x === '') continue;
    const t = new Date(x as string).getTime();
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  return null;
};

const fieldOf = (d: Pick<ScannedDocument, 'extractedFields'>, key: string) => (d.extractedFields ?? []).find(f => f.key === key)?.value;

/** A surgery attachment that was withdrawn or replaced by a newer version. */
export const isWithdrawnDocument = (d: Pick<ScannedDocument, 'extractedFields' | 'title'>) => {
  const v = fieldOf(d, 'surgeryAttachment');
  return !!v && /_(withdrawn|superseded)$/.test(v);
};

/** A scanned document's preview: its first page image on the device that scanned it, else the synced PDF. */
export function scannedPreview(d: Pick<ScannedDocument, 'pages' | 'pdfDataUrl'>): DocumentPreview {
  const page = (d.pages ?? []).find(p => p?.imageDataUrl);
  if (page) return { type: 'image', src: page.imageDataUrl, thumb: page.imageDataUrl };
  if (d.pdfDataUrl) return { type: 'pdf', src: d.pdfDataUrl };
  return { type: 'none' };
}

const ATTACHMENT_MODULE: Record<string, string> = {
  consent: 'Surgery · consent', payment: 'Surgery · payment', investigation: 'Surgery · uploads',
};

function scannedModule(d: ScannedDocument, surgeryIds: Set<string>): string {
  const att = fieldOf(d, 'surgeryAttachment');
  if (att) return ATTACHMENT_MODULE[att.replace(/_(withdrawn|superseded)$/, '')] ?? 'Surgery';
  if (d.encounterId && surgeryIds.has(d.encounterId)) return 'Surgery';
  if (d.wardRoundId) return 'Ward round';
  if (d.admissionId) return 'Admission';
  if (d.encounterId) return 'Clinical encounter';
  return 'Document scanner';
}

function photoModule(p: PatientPhoto): string {
  if (p.investigationId) return 'Results (lab slip)';
  if (p.progressEntryId) return 'Ward round';
  if (p.problemId) return 'Problem list';
  return 'Photos';
}

const photoKind = (k: PhotoKind): PatientDocumentKind => (k === 'other' ? 'photo_other' : k);

/** All of the patient's documents and pictures as one list: linked to the surgery first, then newest first. */
export function buildPatientDocuments(src: DocumentSources, q: DocumentQuery = {}): PatientDocument[] {
  const surgeryIds = new Set(src.surgeryIds ?? []);
  if (q.surgeryId) surgeryIds.add(q.surgeryId);
  const attached = new Set((src.attached ?? []).map(a => a.ref));
  const out: PatientDocument[] = [];
  const seen = new Set<string>();
  const push = (d: Omit<PatientDocument, 'group' | 'linkedToSurgery' | 'linkVia'> & { stored?: boolean }) => {
    if (seen.has(d.ref)) return;
    seen.add(d.ref);
    const { stored, ...rest } = d;
    const linkVia = stored ? 'stored' as const : attached.has(d.ref) ? 'attached' as const : undefined;
    out.push({ ...rest, group: DOCUMENT_GROUP_OF[d.kind], linkedToSurgery: !!linkVia, ...(linkVia ? { linkVia } : {}) });
  };

  for (const d of src.scanned ?? []) {
    if (!q.includeWithdrawn && isWithdrawnDocument(d)) continue;
    const at = iso(d.createdAt, d.updatedAt);
    if (!at) continue;
    push({
      ref: `scanned:${d.id}`, id: d.id, source: 'scanned', kind: d.documentType || 'other',
      title: d.title || DOCUMENT_KIND_LABEL[d.documentType || 'other'], at, module: scannedModule(d, surgeryIds),
      preview: scannedPreview(d),
      text: [d.title, d.fullText, ...(d.extractedFields ?? []).map(f => `${f.label} ${f.value}`)].filter(Boolean).join('\n'),
      patientId: d.patientId, encounterId: d.encounterId, wardRoundId: d.wardRoundId,
      stored: !!q.surgeryId && d.encounterId === q.surgeryId,
    });
  }

  for (const p of src.photos ?? []) {
    const at = iso(p.takenAt, p.createdAt);
    if (!at || !p.dataUrl) continue;
    const kind = photoKind(p.kind);
    push({
      ref: `photo:${p.id}`, id: p.id, source: 'photo', kind,
      title: p.caption || [DOCUMENT_KIND_LABEL[kind], p.bodySite, p.view].filter(Boolean).join(' · '),
      at, module: photoModule(p),
      preview: { type: 'image', src: p.dataUrl, thumb: p.thumbDataUrl || p.dataUrl },
      text: [p.caption, p.bodySite, p.view].filter(Boolean).join(' '),
      patientId: p.patientId, investigationId: p.investigationId,
    });
  }

  for (const e of src.encounters ?? []) {
    for (const ph of e.clinicalPhotos ?? []) {
      const at = iso(ph.capturedAt, e.createdAt);
      if (!at || !ph.imageData) continue;
      push({
        ref: `encounter_photo:${e.id}:${ph.id}`, id: ph.id, source: 'encounter_photo', kind: 'clinical',
        title: ph.description || [DOCUMENT_KIND_LABEL.clinical, ph.bodyLocation].filter(Boolean).join(' · '),
        at, module: 'Clinical encounter',
        preview: { type: 'image', src: ph.imageData, thumb: ph.imageData },
        text: [ph.description, ph.bodyLocation].filter(Boolean).join(' '), encounterId: e.id,
      });
    }
  }

  const since = q.since != null ? new Date(q.since).getTime() : NaN;
  const kinds = q.kinds?.length ? new Set(q.kinds) : null;
  return out
    .filter(d => (!kinds || kinds.has(d.kind)) && (!Number.isFinite(since) || new Date(d.at).getTime() >= since))
    .sort((a, b) => Number(b.linkedToSurgery) - Number(a.linkedToSurgery) || b.at.localeCompare(a.at) || a.ref.localeCompare(b.ref));
}

export interface DocumentFilter { group?: DocumentGroup | ''; text?: string; from?: string; to?: string }

/** The picker's search: by group, free text (title, module, OCR text) and a date range (YYYY-MM-DD, inclusive). */
export function filterPatientDocuments(items: PatientDocument[], f: DocumentFilter): PatientDocument[] {
  const words = (f.text ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  const from = f.from ? new Date(`${f.from}T00:00:00`).getTime() : NaN;
  const to = f.to ? new Date(`${f.to}T23:59:59.999`).getTime() : NaN;
  return items.filter(d => {
    if (f.group && d.group !== f.group) return false;
    const t = new Date(d.at).getTime();
    if (Number.isFinite(from) && t < from) return false;
    if (Number.isFinite(to) && t > to) return false;
    if (!words.length) return true;
    const hay = `${d.title} ${d.module} ${DOCUMENT_KIND_LABEL[d.kind]} ${d.text}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
}

/** The picker's selection after tapping an item: one item when `multiple` is off. Pure. */
export function toggleSelection(selected: string[], ref: string, multiple: boolean): string[] {
  if (selected.includes(ref)) return selected.filter(r => r !== ref);
  return multiple ? [...selected, ref] : [ref];
}

/** The picked documents, in the order they were picked (refs no longer listed are dropped). Pure. */
export function selectedDocuments(items: PatientDocument[], refs: string[]): PatientDocument[] {
  const byRef = new Map(items.map(d => [d.ref, d]));
  return refs.map(r => byRef.get(r)).filter((d): d is PatientDocument => !!d);
}
