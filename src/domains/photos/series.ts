/**
 * "Photo series" (owner request, 25 Dec 2026): from a patient's quick
 * actions, take photo after photo with the in-app camera; they are saved to
 * that patient (no name to type) at the smallest useful size and wait in the
 * patient's "To analyse" list.
 *
 * Pure rules only (no database, no canvas), so they can be tested directly.
 * The patient's name is not written into the caption: captions travel with
 * team and review links, and the photo already belongs to the patient, whose
 * name every screen shows from the record.
 */
import { v4 as uuidv4 } from 'uuid';
import type { User } from '../../types';
import { patientModuleLinks } from '../patients/patientModuleLinks';
import { CONSENT_KINDS, SERIES_KINDS, type PatientPhoto, type PhotoKind } from './records';
import { SERIES_LADDER, SERIES_MAX_BYTES, SERIES_MAX_PHOTOS, THUMB_EDGE, THUMB_QUALITY, fitToCap, photoProblem, type EdgeCompressor } from './gallery';
import type { CapturedPhoto } from './photoService';

/** Who did it, as the clinical records name them (same as clerkingService's actorOf, kept here so this file stays free of the database). */
const actorOf = (u: Pick<User, 'id' | 'role' | 'firstName' | 'lastName'>) => ({
  id: u.id, role: u.role, name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined,
});

/** One shot of a series: compressed as soon as it is taken, with its own time. */
export interface SeriesShot extends CapturedPhoto {
  takenAt: string;
}

/** Compress one shot to the series size (≤ ~200 KB, long edge ≤ 1280 px) and make its thumbnail. */
export async function compressSeriesShot(src: string, compress: EdgeCompressor, takenAt = new Date().toISOString()): Promise<SeriesShot> {
  const full = await fitToCap(src, compress, SERIES_MAX_BYTES, SERIES_LADDER);
  const thumb = await compress(full.dataUrl, THUMB_EDGE, THUMB_QUALITY);
  return { id: uuidv4(), dataUrl: full.dataUrl, thumbDataUrl: thumb.dataUrl, width: full.width, height: full.height, bytes: full.bytes, takenAt };
}

/** Room left in a series, and the message when it is full. */
export function seriesRoom(count: number): { left: number; full: string | null } {
  const left = Math.max(0, SERIES_MAX_PHOTOS - count);
  return { left, full: left ? null : `A series holds at most ${SERIES_MAX_PHOTOS} photos. Save these, then start a new series.` };
}

const stamp = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "Leg ulcer, medial · Photo series 3 of 5 · 25 Dec 2026, 14:02". */
export function seriesCaption(at: string, index: number, of: number, caption?: string): string {
  return [caption?.trim(), `Photo series ${index} of ${of}`, stamp(at)].filter(Boolean).join(' · ');
}

export interface SeriesDetails {
  patientId: string;
  hospitalId?: string;
  kind: PhotoKind;
  bodySite?: string;
  caption?: string;
  consentForPhotography: boolean;
}

/** What must be true before a series is saved, or null. */
export function seriesProblem(shots: SeriesShot[], d: SeriesDetails): string | null {
  if (!d.patientId) return 'No patient';
  if (!shots.length) return 'Take at least one photo';
  if (shots.length > SERIES_MAX_PHOTOS) return `A series holds at most ${SERIES_MAX_PHOTOS} photos`;
  if (!SERIES_KINDS.includes(d.kind)) return 'Choose clinical or wound';
  if (!d.consentForPhotography) return 'Record the patient\'s consent for clinical photography first';
  return null;
}

/** The rows to save: one patient photo per shot, all marked "to analyse", in the order taken. */
export function seriesRows(shots: SeriesShot[], d: SeriesDetails, user: User, now = new Date().toISOString()): PatientPhoto[] {
  const problem = seriesProblem(shots, d);
  if (problem) throw new Error(problem);
  const actor = actorOf(user);
  const seriesId = uuidv4();
  return shots.map((s, i) => {
    const row: PatientPhoto = {
      id: s.id,
      patientId: d.patientId,
      ...(d.hospitalId ? { hospitalId: d.hospitalId } : {}),
      takenAt: new Date(s.takenAt).toISOString(),
      kind: d.kind,
      bodySite: d.bodySite?.trim() || undefined,
      caption: seriesCaption(s.takenAt, i + 1, shots.length, d.caption),
      consentForPhotography: d.consentForPhotography,
      dataUrl: s.dataUrl, thumbDataUrl: s.thumbDataUrl, width: s.width, height: s.height, bytes: s.bytes,
      authorId: actor.id, authorName: actor.name, authorRole: actor.role ? String(actor.role) : undefined,
      seriesId,
      analysisStatus: 'to_analyse',
      createdAt: now, updatedAt: now,
    };
    const p = photoProblem(row, CONSENT_KINDS);
    if (p) throw new Error(p);
    return row;
  });
}

/** The patient's photos waiting to be analysed, newest first. */
export function toAnalyse<T extends Pick<PatientPhoto, 'analysisStatus' | 'takenAt'>>(photos: T[]): T[] {
  return photos.filter(p => p.analysisStatus === 'to_analyse')
    .sort((a, b) => new Date(b.takenAt).getTime() - new Date(a.takenAt).getTime());
}

/** The change that marks a photo analysed: who and when. (There is no way back: the list is a to-do, not a status to toggle.) */
export function analysedChange(user: User, now = new Date().toISOString()): Pick<PatientPhoto, 'analysisStatus' | 'analysedAt' | 'analysedById' | 'analysedByName' | 'updatedAt'> {
  const actor = actorOf(user);
  return { analysisStatus: 'analysed', analysedAt: now, analysedById: actor.id, analysedByName: actor.name, updatedAt: now };
}

/** Where a to-analyse photo can be analysed: modules that open with this patient chosen (their photo pickers list it). */
export const ANALYSIS_MODULES = ['wound-monitor', 'scar', 'skin-graft', 'burns'] as const;
export function analysisLinks(patientId: string): { id: string; label: string; href: string }[] {
  const all = patientModuleLinks(patientId);
  return ANALYSIS_MODULES.map(id => all.find(m => m.id === id)).filter((m): m is { id: string; label: string; href: string } => !!m);
}
