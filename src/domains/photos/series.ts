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
import { CONSENT_KINDS, SERIES_KINDS, type AnalysisLogEntry, type PatientPhoto, type PhotoKind } from './records';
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

type AnalysisChange = Pick<PatientPhoto, 'analysisStatus' | 'analysedAt' | 'analysedById' | 'analysedByName' | 'analysisLog' | 'updatedAt'>;

/**
 * The photo's history, oldest first. A photo ticked off before the history
 * was kept (25 Dec 2026) has only analysed_at/by: that becomes its first step.
 */
export function analysisHistory(photo?: Pick<PatientPhoto, 'analysisLog' | 'analysedAt' | 'analysedById' | 'analysedByName'>): AnalysisLogEntry[] {
  const log = Array.isArray(photo?.analysisLog) ? photo!.analysisLog!.filter(e => e && (e.action === 'analysed' || e.action === 'put_back') && e.at) : [];
  if (log.length || !photo?.analysedAt) return [...log];
  return [{ action: 'analysed', at: photo.analysedAt, byId: photo.analysedById || '', ...(photo.analysedByName ? { byName: photo.analysedByName } : {}) }];
}

const entryOf = (action: AnalysisLogEntry['action'], user: User, at: string): AnalysisLogEntry => {
  const actor = actorOf(user);
  return { action, at, byId: actor.id, ...(actor.name ? { byName: actor.name } : {}) };
};

/** The change that marks a photo analysed: who and when, added to its history. */
export function analysedChange(user: User, now = new Date().toISOString(), photo?: Pick<PatientPhoto, 'analysisLog' | 'analysedAt' | 'analysedById' | 'analysedByName'>): AnalysisChange {
  const actor = actorOf(user);
  return { analysisStatus: 'analysed', analysedAt: now, analysedById: actor.id, analysedByName: actor.name ?? null,
    analysisLog: [...analysisHistory(photo), entryOf('analysed', user, now)], updatedAt: now };
}

/**
 * "Put back on list": the photo waits to be analysed again. The last tick-off
 * is cleared (null, so the cloud copy is cleared too) but stays in the history.
 */
export function putBackChange(photo: Pick<PatientPhoto, 'analysisStatus' | 'analysisLog' | 'analysedAt' | 'analysedById' | 'analysedByName'>, user: User, now = new Date().toISOString()): AnalysisChange {
  if (photo.analysisStatus !== 'analysed') throw new Error('Only an analysed photo can be put back on the list');
  return { analysisStatus: 'to_analyse', analysedAt: null, analysedById: null, analysedByName: null,
    analysisLog: [...analysisHistory(photo), entryOf('put_back', user, now)], updatedAt: now };
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** "Marked analysed by Ada Obi, 24 Dec · put back by Chi Eze, 25 Dec" (empty when there is no history). */
export function analysisHistoryLine(photo: Pick<PatientPhoto, 'analysisLog' | 'analysedAt' | 'analysedById' | 'analysedByName'>): string {
  return analysisHistory(photo).map((e, i) => {
    const verb = e.action === 'analysed' ? 'marked analysed' : 'put back';
    const text = `${verb}${e.byName ? ` by ${e.byName}` : ''}, ${shortDay(e.at)}`;
    return i === 0 ? text.charAt(0).toUpperCase() + text.slice(1) : text;
  }).join(' · ');
}

/** The patient's photos already analysed, most recently ticked off first. */
export function analysedPhotos<T extends Pick<PatientPhoto, 'analysisStatus' | 'analysedAt' | 'takenAt'>>(photos: T[]): T[] {
  return photos.filter(p => p.analysisStatus === 'analysed')
    .sort((a, b) => new Date(b.analysedAt || b.takenAt).getTime() - new Date(a.analysedAt || a.takenAt).getTime());
}

/** One saved Photo series: its photos in the order taken. */
export interface PhotoSeriesGroup<T> {
  seriesId: string;
  /** When the first photo was taken. */
  startedAt: string;
  kind?: PatientPhoto['kind'];
  bodySite?: string;
  photos: T[];
}

/** The patient's photo series, oldest first (left to right when compared); photos in each in the order taken. */
export function seriesGroups<T extends Pick<PatientPhoto, 'seriesId' | 'takenAt' | 'kind' | 'bodySite'>>(photos: T[]): PhotoSeriesGroup<T>[] {
  const by = new Map<string, T[]>();
  for (const p of photos) {
    if (!p.seriesId) continue;
    const list = by.get(p.seriesId) ?? [];
    list.push(p);
    by.set(p.seriesId, list);
  }
  const t = (iso: string) => new Date(iso).getTime() || 0;
  return [...by.entries()].map(([seriesId, list]) => {
    const sorted = [...list].sort((a, b) => t(a.takenAt) - t(b.takenAt));
    return { seriesId, startedAt: sorted[0].takenAt, kind: sorted[0].kind, bodySite: sorted.find(p => p.bodySite)?.bodySite, photos: sorted };
  }).sort((a, b) => t(a.startedAt) - t(b.startedAt));
}

/** Most series shown side by side (and printed on one page). */
export const SERIES_COMPARE_MAX = 4;
/** Photos per series on the one-page print. */
export const SERIES_PRINT_ROWS = 3;

/** What stops a comparison, or null: at least two series, at most SERIES_COMPARE_MAX. */
export function seriesCompareProblem(chosen: number): string | null {
  if (chosen < 2) return 'Choose at least two series to compare';
  if (chosen > SERIES_COMPARE_MAX) return `Compare at most ${SERIES_COMPARE_MAX} series at a time`;
  return null;
}

/** The chosen series in date order, oldest first, whatever order they were ticked in. */
export function orderChosen<T>(groups: PhotoSeriesGroup<T>[], chosenIds: string[]): PhotoSeriesGroup<T>[] {
  const want = new Set(chosenIds);
  return groups.filter(g => want.has(g.seriesId));
}

/** "25 Dec 2026, 14:02" — the label under each photo, with its place ("2 of 5"). */
export function seriesPhotoLabel(takenAt: string, index: number, of: number): string {
  return `${stamp(takenAt)} · ${index} of ${of}`;
}

/** The heading of one series column: "Series 2 · 24 Dec 2026 · left heel · 5 photos". */
export function seriesHeading<T>(g: PhotoSeriesGroup<T>, position: number): string {
  const day = new Date(g.startedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return [`Series ${position}`, day, g.bodySite, `${g.photos.length} photo${g.photos.length === 1 ? '' : 's'}`].filter(Boolean).join(' · ');
}

/** Where a to-analyse photo can be analysed: modules that open with this patient chosen (their photo pickers list it). */
export const ANALYSIS_MODULES = ['wound-monitor', 'scar', 'skin-graft', 'burns'] as const;
export function analysisLinks(patientId: string): { id: string; label: string; href: string }[] {
  const all = patientModuleLinks(patientId);
  return ANALYSIS_MODULES.map(id => all.find(m => m.id === id)).filter((m): m is { id: string; label: string; href: string } => !!m);
}
