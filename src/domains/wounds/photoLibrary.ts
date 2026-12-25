/**
 * Every photograph the app already holds for a patient, so a wound assessment
 * can use one instead of taking a new one (owner request, 23 Dec 2026):
 * clinical, wound, document and other photos (patientPhotos), photos saved with
 * earlier wound assessments, photos attached to consultations, and photos from
 * home visits. Read from this device only; newest first; one entry per image.
 * No database import here: the public wound tool shares these components and
 * must never reach the EMR; the EMR page passes in loadPatientPhotoLibrary
 * (photoLibraryLoad.ts).
 */

/** Loads a patient's photos (the EMR passes loadPatientPhotoLibrary). */
export type LoadPatientPhotos = (patientId: string) => Promise<LibraryPhoto[]>;
export type LibrarySource = 'clinical' | 'wound' | 'assessment' | 'consultation' | 'home_visit' | 'document' | 'other';

export const LIBRARY_SOURCE_LABEL: Record<LibrarySource, string> = {
  clinical: 'Clinical photo', wound: 'Wound photo', assessment: 'Earlier wound assessment', consultation: 'Consultation photo',
  home_visit: 'Home visit photo', document: 'Document', other: 'Other photo',
};

export interface LibraryPhoto {
  /** Unique across sources ("patientPhotos:abc"). */
  key: string;
  /** A data URL, or an uploaded copy's URL. */
  src: string;
  source: LibrarySource;
  caption: string;
  /** Epoch ms; 0 when unknown. */
  at: number;
  /** A Photo series photo still on the patient's To analyse list. */
  toAnalyse?: boolean;
}

type Row = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const ms = (v: unknown) => { const d = v instanceof Date ? v : typeof v === 'string' || typeof v === 'number' ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d.getTime() : 0; };
const usable = (src: string) => src.startsWith('data:image/') || /^https?:\/\//.test(src) || src.startsWith('blob:');
const asDataUrl = (data: string, mime: string) => (data.startsWith('data:') || /^https?:\/\//.test(data) ? data : `data:${mime || 'image/jpeg'};base64,${data}`);

/** The photos as a pure list (rows in, photos out), so it can be tested without a database. */
export function libraryFrom(rows: { photos?: Row[]; assessments?: Row[]; encounters?: Row[]; visitPhotos?: Row[] }): LibraryPhoto[] {
  const out: LibraryPhoto[] = [];
  const seen = new Set<string>();
  const add = (p: LibraryPhoto) => {
    if (!usable(p.src)) return;
    // The same image saved twice (for example a wound photo also kept as a clinical photo) is listed once.
    const sig = p.src.length > 200 ? `${p.src.length}:${p.src.slice(-120)}` : p.src;
    if (seen.has(sig)) return;
    seen.add(sig);
    out.push(p);
  };
  for (const p of rows.photos ?? []) {
    const kind = str(p.kind);
    const source: LibrarySource = kind === 'clinical' || kind === 'wound' || kind === 'document' ? kind : 'other';
    add({ key: `patientPhotos:${str(p.id)}`, src: str(p.dataUrl) || str(p.thumbDataUrl), source,
      caption: [str(p.bodySite), str(p.view), str(p.caption)].filter(Boolean).join(', '), at: ms(p.takenAt || p.createdAt),
      ...(p.analysisStatus === 'to_analyse' ? { toAnalyse: true } : {}) });
  }
  for (const a of rows.assessments ?? []) {
    const photos = Array.isArray(a.photos) ? (a.photos as Row[]) : [];
    photos.forEach((ph, i) => add({ key: `woundAssessments:${str(a.id)}:${str(ph.id) || i}`, src: str(ph.imageData) || str(ph.url), source: 'assessment',
      caption: str(ph.caption), at: ms(ph.takenAt || a.assessedAt) }));
  }
  for (const e of rows.encounters ?? []) {
    const photos = Array.isArray(e.clinicalPhotos) ? (e.clinicalPhotos as Row[]) : [];
    photos.forEach((ph, i) => add({ key: `clinicalEncounters:${str(e.id)}:${str(ph.id) || i}`, src: str(ph.imageData), source: 'consultation',
      caption: [str(ph.bodyLocation), str(ph.description)].filter(Boolean).join(', '), at: ms(ph.capturedAt || e.startedAt || e.createdAt) }));
  }
  for (const v of rows.visitPhotos ?? []) {
    const data = str(v.data);
    if (!data) continue;
    add({ key: `homeCareVisitPhotos:${str(v.id)}`, src: asDataUrl(data, str(v.mime)), source: 'home_visit',
      caption: [str(v.caption), str(v.memberName)].filter(Boolean).join(', '), at: ms(v.takenAt || v.createdAt) });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** A chosen photo as a File, so it goes through the same steps as one taken or uploaded. */
export async function libraryPhotoFile(p: LibraryPhoto): Promise<File> {
  const res = await fetch(p.src);
  if (!res.ok) throw new Error('The photo could not be opened.');
  const blob = await res.blob();
  const type = blob.type || 'image/jpeg';
  return new File([blob], `patient-photo-${p.key.replace(/[^a-z0-9]+/gi, '-')}.${type.split('/')[1] || 'jpg'}`, { type });
}
