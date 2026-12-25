/**
 * Patient-level clinical photographs (Dexie `patientPhotos`, Supabase
 * `patient_photos`). One row per photograph: a clinical or wound photo, a
 * photographed lab slip, a document, or anything else worth keeping on the
 * record. A photo may belong to a tracked problem, a progress entry (its
 * photoIds list it) or an investigation (the slip its results were read from).
 *
 * Wound-monitor and skin-graft photos stay where they are (woundAssessments,
 * graftPhotoAssessments): the gallery reads them, it never copies them here.
 */

export const PHOTO_KINDS = ['clinical', 'wound', 'lab_slip', 'document', 'other'] as const;
export type PhotoKind = typeof PHOTO_KINDS[number];

export const PHOTO_KIND_LABEL: Record<PhotoKind, string> = {
  clinical: 'Clinical', wound: 'Wound', lab_slip: 'Lab slip', document: 'Document', other: 'Other',
};

/** Kinds that show the patient, so consent for photography must be recorded. */
export const CONSENT_KINDS: readonly PhotoKind[] = ['clinical', 'wound'];

export const PHOTO_VIEWS = ['anterior', 'posterior', 'left lateral', 'right lateral', 'oblique', 'close-up', 'intra-operative'] as const;

/**
 * When a lesion was photographed (the "Clinical photo" quick action). Kept at
 * the front of the caption ("Ward round: ulcer edge"), so no new column.
 */
export const PHOTO_OCCASIONS = ['Review', 'Ward round', 'Clinic consultation', 'Home visit', 'Theatre', 'Emergency'] as const;

export function captionWithOccasion(occasion: string | undefined, caption: string | undefined): string {
  const o = (occasion || '').trim();
  const c = (caption || '').trim();
  if (!o) return c;
  if (!c) return o;
  return c.toLowerCase().startsWith(o.toLowerCase()) ? c : `${o}: ${c}`;
}

export interface PatientPhoto {
  id: string;
  patientId: string;
  hospitalId?: string;
  /** When the photograph was taken (not when it was saved). */
  takenAt: string;
  kind: PhotoKind;
  bodySite?: string;
  view?: string;
  problemId?: string;
  progressEntryId?: string;
  investigationId?: string;
  caption?: string;
  /** The patient (or guardian) consented to clinical photography. */
  consentForPhotography: boolean;
  /** Compressed JPEG data URL (long edge ≤ 1600 px, ≤ ~600 KB). */
  dataUrl: string;
  /** Thumbnail JPEG data URL (long edge ~320 px). */
  thumbDataUrl: string;
  width?: number;
  height?: number;
  bytes?: number;
  authorId: string;
  authorName?: string;
  authorRole?: string;
  /** The "Photo series" batch this photo was taken in (one id per save). */
  seriesId?: string;
  /** Waiting to be analysed (Photo series photos start as 'to_analyse'). */
  analysisStatus?: PhotoAnalysisStatus;
  /** Who last ticked it off, and when (cleared when it is put back on the list). */
  analysedAt?: string | null;
  analysedById?: string | null;
  analysedByName?: string | null;
  /** Every tick-off and put-back, oldest first; kept on the row so it syncs with it. */
  analysisLog?: AnalysisLogEntry[];
  createdAt: string;
  updatedAt: string;
}

export const PHOTO_ANALYSIS_STATUSES = ['to_analyse', 'analysed'] as const;
export type PhotoAnalysisStatus = typeof PHOTO_ANALYSIS_STATUSES[number];

/** One step in a photo's "To analyse" history: ticked off, or put back on the list. */
export interface AnalysisLogEntry {
  action: 'analysed' | 'put_back';
  at: string;
  byId: string;
  byName?: string;
}

/** Kinds the Photo series camera offers: both show the patient, so both need consent, and every photo reader takes them. */
export const SERIES_KINDS: readonly PhotoKind[] = ['clinical', 'wound'];
