/**
 * The patient's photo gallery and the photo size rules. Pure.
 *
 *   buildGallery     patient photos + the wound-monitor and skin-graft photos
 *                    (read-only, never copied) as one list, newest first
 *   filterGallery    by problem and by kind
 *   groupByDay       date-grouped for the grid; the days for "compare"
 *   fitToCap         the compression ladder that keeps a photo ≤ ~600 KB
 */
import type { WoundAssessment, MonitoredWound } from '../wounds/monitorTypes';
import type { GraftPhotoAssessment } from '../skin-graft/types';
import type { PatientPhoto, PhotoKind } from './records';

export interface GalleryItem {
  id: string;
  source: 'patient' | 'wound_monitor' | 'skin_graft';
  takenAt: string;
  kind: PhotoKind;
  /** Full image. */
  src: string;
  /** Small image for the grid (falls back to the full one). */
  thumb: string;
  caption?: string;
  label?: string;
  problemId?: string;
  investigationId?: string;
  progressEntryId?: string;
  /** Photos from other modules are shown, not edited, here. */
  readOnly: boolean;
  /** A Skin Graft Monitor photo: the graft (recipient) or the donor site. */
  graftSite?: 'recipient' | 'donor';
}

export interface GallerySources {
  photos?: PatientPhoto[];
  woundAssessments?: WoundAssessment[];
  monitoredWounds?: Pick<MonitoredWound, 'id' | 'label' | 'anatomicalLocation' | 'woundType'>[];
  graftAssessments?: GraftPhotoAssessment[];
}

const iso = (...v: Array<string | Date | undefined | null>): string | null => {
  for (const x of v) {
    if (!x) continue;
    const t = new Date(x).getTime();
    if (Number.isFinite(t)) return new Date(t).toISOString();
  }
  return null;
};

export function buildGallery(s: GallerySources): GalleryItem[] {
  const out: GalleryItem[] = [];
  for (const p of s.photos ?? []) {
    const at = iso(p.takenAt, p.createdAt);
    if (!at || !p.dataUrl) continue;
    out.push({
      id: p.id, source: 'patient', takenAt: at, kind: p.kind, src: p.dataUrl, thumb: p.thumbDataUrl || p.dataUrl,
      caption: p.caption, label: [p.bodySite, p.view].filter(Boolean).join(' · ') || undefined,
      problemId: p.problemId, investigationId: p.investigationId, progressEntryId: p.progressEntryId, readOnly: false,
    });
  }
  const woundName = new Map((s.monitoredWounds ?? []).map(w => [w.id, w.label || w.anatomicalLocation || w.woundType || 'Wound']));
  for (const a of s.woundAssessments ?? []) {
    (a.photos ?? []).forEach((ph, i) => {
      const src = ph.imageData || ph.url;
      const at = iso(ph.takenAt, a.assessedAt, a.createdAt);
      if (!src || !at) return;
      out.push({
        id: `wa:${a.id}:${ph.id || i}`, source: 'wound_monitor', takenAt: at, kind: 'wound', src, thumb: src,
        caption: ph.caption, label: `Wound monitor · ${woundName.get(a.woundId) || 'wound'}`, readOnly: true,
      });
    });
  }
  for (const g of s.graftAssessments ?? []) {
    const src = g.photo?.imageData || g.photo?.url;
    const at = iso(g.capturedAt, g.createdAt);
    if (!src || !at) continue;
    out.push({
      id: `gr:${g.id}`, source: 'skin_graft', takenAt: at, kind: 'wound', src, thumb: src,
      label: `Skin graft · ${g.kind === 'donor' ? 'donor site' : 'graft'}${g.postOpDay != null ? ` · POD ${g.postOpDay}` : ''}`, readOnly: true,
      graftSite: g.kind,
    });
  }
  return out.sort((a, b) => b.takenAt.localeCompare(a.takenAt) || a.id.localeCompare(b.id));
}

export interface GalleryFilter { problemId?: string; kind?: PhotoKind | '' }

export function filterGallery(items: GalleryItem[], f: GalleryFilter): GalleryItem[] {
  return items.filter(i => (!f.problemId || i.problemId === f.problemId) && (!f.kind || i.kind === f.kind));
}

/** Local calendar day "YYYY-MM-DD". */
export const dayKey = (isoDate: string) => {
  const d = new Date(isoDate);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Newest day first; within a day, newest first (the order buildGallery gives). */
export function groupByDay(items: GalleryItem[]): Array<{ day: string; items: GalleryItem[] }> {
  const m = new Map<string, GalleryItem[]>();
  for (const i of items) {
    const k = dayKey(i.takenAt);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(i);
  }
  return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0])).map(([day, list]) => ({ day, items: list }));
}

// ── Size rules ─────────────────────────────────────────────────────────────

export const PHOTO_MAX_EDGE = 1600;
export const PHOTO_QUALITY = 0.8;
export const PHOTO_MAX_BYTES = 600 * 1024;
export const THUMB_EDGE = 320;
export const THUMB_QUALITY = 0.7;

/** Encoded size of a base64 data URL's payload. */
export const dataUrlBytes = (dataUrl: string) => {
  const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  return Math.floor((b64.length * 3) / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
};

/** Tried in order until one fits the cap. */
export const COMPRESSION_LADDER: Array<{ edge: number; quality: number }> = [
  { edge: PHOTO_MAX_EDGE, quality: PHOTO_QUALITY },
  { edge: PHOTO_MAX_EDGE, quality: 0.7 },
  { edge: 1280, quality: 0.7 },
  { edge: 1024, quality: 0.65 },
  { edge: 800, quality: 0.6 },
];

/**
 * The "Photo series" camera (owner, 25 Dec 2026): the smallest useful size,
 * 1280 px on the long edge and about 200 KB, so wound edges and ruler marks
 * stay readable. Smaller edges only if a photo will not fit at 1280.
 */
export const SERIES_MAX_EDGE = 1280;
export const SERIES_MAX_BYTES = 200 * 1024;
export const SERIES_LADDER: Array<{ edge: number; quality: number }> = [
  { edge: SERIES_MAX_EDGE, quality: 0.72 },
  { edge: SERIES_MAX_EDGE, quality: 0.62 },
  { edge: SERIES_MAX_EDGE, quality: 0.52 },
  { edge: 1024, quality: 0.6 },
  { edge: 1024, quality: 0.5 },
];
/** Most photos one series may hold (each ~200 KB, kept in memory until saved). */
export const SERIES_MAX_PHOTOS = 30;

export type EdgeCompressor = (dataUrl: string, edge: number, quality: number) => Promise<{ dataUrl: string; width: number; height: number }>;

/** Compress down the ladder until the photo is within the cap (the last step is kept regardless). */
export async function fitToCap(src: string, compress: EdgeCompressor, cap = PHOTO_MAX_BYTES, ladder = COMPRESSION_LADDER): Promise<{ dataUrl: string; width: number; height: number; bytes: number }> {
  let last: { dataUrl: string; width: number; height: number; bytes: number } | null = null;
  for (const step of ladder) {
    const out = await compress(src, step.edge, step.quality);
    last = { ...out, bytes: dataUrlBytes(out.dataUrl) };
    if (last.bytes <= cap) return last;
  }
  return last!;
}

/** What must be true before a photo is saved, or null. */
export function photoProblem(p: Partial<PatientPhoto>, consentKinds: readonly PhotoKind[]): string | null {
  if (!p.patientId) return 'No patient';
  if (!p.dataUrl || !/^data:image\//.test(p.dataUrl)) return 'No image';
  if (!p.takenAt || Number.isNaN(new Date(p.takenAt).getTime())) return 'Give the date the photo was taken';
  if (p.kind && consentKinds.includes(p.kind) && !p.consentForPhotography) return 'Record the patient\'s consent for clinical photography first';
  return null;
}
