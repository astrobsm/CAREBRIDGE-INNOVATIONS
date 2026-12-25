/**
 * Editing a recorded wound assessment, and keeping its photograph.
 *
 * Pure helpers, with no database, sync or browser dependency, so they can be
 * unit-tested directly:
 *   - the revision diff (which fields an edit changed, before and after)
 *   - the parent wound's status after an edit (auto-heal and un-heal)
 *   - whether a tracing still on screen must be applied before it is lost
 *   - building the stored photo from a tracing
 *   - choosing the photo shown for an assessment
 */

import type { Point, TissueRemainder, Trace } from '../../../services/planimetry';
import type {
  AssessmentFieldChange,
  WoundAssessment,
  WoundAssessmentPhoto,
  WoundMonitorStatus,
} from '../monitorTypes';

// ── Revision diff ───────────────────────────────────────────────────────────

/** The fields an edit may change. Identity, authorship and timestamps are fixed. */
export const EDITABLE_ASSESSMENT_FIELDS = [
  'assessedAt',
  'lengthCm', 'widthCm', 'depthCm', 'areaCm2', 'perimeterCm',
  'granulationPct', 'sloughPct', 'necroticPct', 'epithelialPct',
  'escharPct', 'exposedBonePct', 'exposedTendonPct', 'exposedHardwarePct',
  'foreignBody', 'foreignBodyNote',
  'healingStage', 'clinicalDescription', 'aiConfidence',
  'calibrationType', 'scaleReliable', 'contourCm', 'imageUrl',
  'tissueTypes', 'exudateAmount', 'exudateType', 'odor', 'painLevel',
  'periWoundCondition', 'infectionSigns', 'dressingType', 'dressingFrequency',
  'photos',
] as const satisfies ReadonlyArray<keyof WoundAssessment>;

export type EditableAssessmentField = typeof EDITABLE_ASSESSMENT_FIELDS[number];
export type AssessmentPatch = Partial<Pick<WoundAssessment, EditableAssessmentField>>;

export const ASSESSMENT_FIELD_LABELS: Record<EditableAssessmentField, string> = {
  assessedAt: 'Date and time of assessment',
  lengthCm: 'Length (cm)',
  widthCm: 'Width (cm)',
  depthCm: 'Depth (cm)',
  areaCm2: 'Area (cm²)',
  perimeterCm: 'Perimeter (cm)',
  granulationPct: 'Granulation %',
  sloughPct: 'Slough %',
  necroticPct: 'Necrotic %',
  epithelialPct: 'Epithelial %',
  escharPct: 'Eschar %',
  exposedBonePct: 'Exposed bone %',
  exposedTendonPct: 'Exposed tendon %',
  exposedHardwarePct: 'Exposed hardware %',
  foreignBody: 'Foreign body',
  foreignBodyNote: 'Foreign body note',
  healingStage: 'Healing stage',
  clinicalDescription: 'Clinical description',
  aiConfidence: 'Automatic reading confidence',
  calibrationType: 'Calibration',
  scaleReliable: 'Scale reliable',
  contourCm: 'Traced outline',
  imageUrl: 'Image link',
  tissueTypes: 'Tissue types present',
  exudateAmount: 'Exudate amount',
  exudateType: 'Exudate type',
  odor: 'Malodour',
  painLevel: 'Pain score',
  periWoundCondition: 'Peri-wound skin',
  infectionSigns: 'Signs of infection',
  dressingType: 'Dressing in use',
  dressingFrequency: 'Change frequency',
  photos: 'Photograph',
};

/** Empty in every form it is stored: undefined, null, '' and []. */
function isEmpty(v: unknown): boolean {
  return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
}

/** A short, storable stand-in for a photo list: the history must not copy megabytes of image. */
export function summarisePhotos(photos?: WoundAssessmentPhoto[] | null): string | null {
  if (!photos?.length) return null;
  const refs = photos.map(p => {
    const bits = [p.id.slice(0, 8)];
    if (p.traces?.some(t => t.role === 'total')) bits.push('traced');
    return bits.join(' ');
  });
  return `${photos.length} photo${photos.length === 1 ? '' : 's'} (${refs.join('; ')})`;
}

/** The value as it is compared and recorded in a revision. */
function revisionValue(field: EditableAssessmentField, v: unknown): unknown {
  if (isEmpty(v)) return null;
  if (field === 'photos') return summarisePhotos(v as WoundAssessmentPhoto[]);
  if (field === 'contourCm') return `${(v as unknown[]).length}-point outline`;
  return v;
}

function sameValue(field: EditableAssessmentField, a: unknown, b: unknown): boolean {
  if (isEmpty(a) && isEmpty(b)) return true;
  if (isEmpty(a) !== isEmpty(b)) return false;
  if (field === 'assessedAt') {
    const ta = new Date(String(a)).getTime();
    const tb = new Date(String(b)).getTime();
    if (Number.isFinite(ta) && Number.isFinite(tb)) return ta === tb;
  }
  // NUMERIC columns can come back from the cloud as strings.
  if ((typeof a === 'number' || typeof b === 'number') && a !== true && b !== true && a !== false && b !== false) {
    const na = Number(a), nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na === nb;
  }
  if (field === 'tissueTypes' || field === 'infectionSigns') {
    const sa = [...(a as string[])].sort(), sb = [...(b as string[])].sort();
    return JSON.stringify(sa) === JSON.stringify(sb);
  }
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * The fields an edit changed, each with its value before and after. Fields the
 * patch leaves out are unchanged; empty forms (undefined, null, '', []) count
 * as the same.
 */
export function diffAssessment(before: Partial<WoundAssessment>, patch: AssessmentPatch): AssessmentFieldChange[] {
  const changes: AssessmentFieldChange[] = [];
  for (const field of EDITABLE_ASSESSMENT_FIELDS) {
    if (!(field in patch)) continue;
    const from = before[field];
    const to = patch[field];
    if (sameValue(field, from, to)) continue;
    changes.push({ field, from: revisionValue(field, from), to: revisionValue(field, to) });
  }
  return changes;
}

/** A recorded change as text for the history list. */
export function describeChange(change: AssessmentFieldChange): { label: string; from: string; to: string } {
  const field = change.field as EditableAssessmentField;
  const label = ASSESSMENT_FIELD_LABELS[field] ?? change.field;
  const fmt = (v: unknown): string => {
    if (isEmpty(v)) return '—';
    if (field === 'assessedAt') {
      const d = new Date(String(v));
      return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
    }
    if (field === 'painLevel') return `${v}/10`;
    if (typeof v === 'boolean') return v ? 'Yes' : 'No';
    if (Array.isArray(v)) return v.join(', ');
    return String(v);
  };
  return { label, from: fmt(change.from), to: fmt(change.to) };
}

// ── Parent wound status after an edit ───────────────────────────────────────

/**
 * The wound's lifecycle status after one of its assessments was edited, or
 * null for no change.
 *
 * Mirrors addAssessment's auto-heal: the latest assessment recording an area
 * of 0 marks the wound healed. And the reverse: a healed wound whose latest
 * assessment (the one that healed it) is corrected to an open area goes back
 * to active. An edit to an older visit never changes today's status, and an
 * archived wound stays archived.
 */
export function woundStatusAfterEdit(input: {
  woundStatus?: WoundMonitorStatus;
  beforeArea: unknown;
  afterArea: unknown;
  /** The edited assessment is the most recent on the timeline (after the edit). */
  isLatest: boolean;
}): WoundMonitorStatus | null {
  const { woundStatus, isLatest } = input;
  if (woundStatus === 'archived' || !isLatest) return null;
  const area = (v: unknown) => (isEmpty(v) || !Number.isFinite(Number(v)) ? null : Number(v));
  const before = area(input.beforeArea);
  const after = area(input.afterArea);
  if (after === 0 && woundStatus !== 'healed') return 'healed';
  if (woundStatus === 'healed' && before === 0 && after != null && after > 0) return 'active';
  return null;
}

// ── Keeping the traced photograph ───────────────────────────────────────────

/** The tracing as last reported by the tracer, with the scale it was measured at. */
export interface LiveTracing {
  traces: Trace[];
  remainder?: TissueRemainder;
  pxPerCm: number | null;
}

/** Identity of a tracing: the same key means the stored photo already shows it. */
export function tracingKey(t: LiveTracing): string {
  return JSON.stringify([t.traces, t.remainder ?? 'unassigned', t.pxPerCm ?? null]);
}

export type TracePhotoDecision =
  /** Apply the tracing: fields and a photo carrying the outline (or the raw frame, if no snapshot). */
  | 'apply-trace'
  /** Nothing traced to keep, but a frame was captured and no photo is set: keep the frame. */
  | 'raw-frame'
  /** The photo already stands for what is on screen. */
  | 'keep';

/**
 * Leaving "Trace the margin" (another tab, or Save) unmounts the tracer, and
 * with it the only copy of the outline drawn on the photo. Decide what must be
 * kept first.
 *
 * A tracing with a wound outline that differs from the one last applied (by
 * Done, or by an earlier switch) is applied now, exactly as Done would. With
 * no outline, a captured frame is still kept rather than nothing, provided no
 * photo has been set some other way.
 */
export function decideTracePhoto(input: {
  live: LiveTracing | null;
  appliedKey: string | null;
  hasFrame: boolean;
  hasPhoto: boolean;
}): TracePhotoDecision {
  const { live, appliedKey, hasFrame, hasPhoto } = input;
  if (live && live.traces.some(t => t.role === 'total') && tracingKey(live) !== appliedKey) {
    return 'apply-trace';
  }
  if (hasFrame && !hasPhoto) return 'raw-frame';
  return 'keep';
}

/**
 * The stored photo for a tracing. `annotatedDataUrl` is the frame with the
 * outline and patches drawn on; when the tracer could not provide one, the
 * plain frame is stored instead and flagged as carrying no outline (the traces
 * are kept either way, so it can be re-traced).
 */
export function buildTracedPhoto(input: {
  id: string;
  takenAt: string;
  traces: Trace[];
  remainder?: TissueRemainder;
  annotatedDataUrl: string | null;
  sourceImageData: string;
  widthPx: number;
  heightPx: number;
  pixelsPerCm: number | null;
  calibrationMethod: string;
  scaleReliable: boolean;
  scaleLine?: { a: Point; b: Point; cm: number } | null;
}): WoundAssessmentPhoto {
  const total = input.traces.find(t => t.role === 'total');
  return {
    id: input.id,
    imageData: input.annotatedDataUrl ?? input.sourceImageData,
    takenAt: input.takenAt,
    widthPx: input.widthPx,
    heightPx: input.heightPx,
    pixelsPerCm: input.pixelsPerCm,
    calibrationMethod: input.calibrationMethod,
    scaleReliable: input.scaleReliable,
    hasContourOverlay: Boolean(input.annotatedDataUrl && total),
    contourPointCount: total?.points.length ?? 0,
    traces: input.traces,
    ...(input.remainder ? { tissueRemainder: input.remainder } : {}),
    sourceImageData: input.sourceImageData,
    ...(input.scaleLine ? { scaleLine: input.scaleLine } : {}),
  };
}

/** A captured frame kept with nothing traced on it. */
export function buildRawFramePhoto(input: {
  id: string;
  takenAt: string;
  sourceImageData: string;
  widthPx: number;
  heightPx: number;
  pixelsPerCm: number | null;
  calibrationMethod: string;
  scaleReliable: boolean;
}): WoundAssessmentPhoto {
  return {
    id: input.id,
    imageData: input.sourceImageData,
    takenAt: input.takenAt,
    widthPx: input.widthPx,
    heightPx: input.heightPx,
    pixelsPerCm: input.pixelsPerCm,
    calibrationMethod: input.calibrationMethod,
    scaleReliable: input.scaleReliable,
    hasContourOverlay: false,
    contourPointCount: 0,
    sourceImageData: input.sourceImageData,
  };
}

/** Whether a stored photo can be reopened for tracing, and why not when it cannot. */
export function canRetrace(photo?: WoundAssessmentPhoto | null): boolean {
  return Boolean(photo?.sourceImageData);
}

// ── Choosing the photo shown ────────────────────────────────────────────────

/** True when the photo has something a browser could show. */
export function hasImage(photo?: WoundAssessmentPhoto | null): photo is WoundAssessmentPhoto {
  return Boolean(photo && (photo.imageData || photo.url));
}

/** The photo shown for an assessment: its first with an image, or null. */
export function primaryPhoto(a?: Pick<WoundAssessment, 'photos'> | null): WoundAssessmentPhoto | null {
  return a?.photos?.find(hasImage) ?? null;
}

/** The assessment the "latest" panel shows: the newest dated one (the list is newest first). */
export function latestAssessment<T extends Pick<WoundAssessment, 'assessedAt'>>(newestFirst: T[]): T | undefined {
  return newestFirst.find(a => a.assessedAt) || newestFirst[0];
}

/** Where a given assessment's photo sits in the gallery, for opening the viewer on it. */
export function photoRecordIndex(
  records: Array<{ photo: { id: string }; assessment: { id: string } }>,
  assessmentId: string,
  photoId: string,
): number {
  return records.findIndex(r => r.assessment.id === assessmentId && r.photo.id === photoId);
}

/** The most recent revision, for "Edited … by …". */
export function lastRevision(a: Pick<WoundAssessment, 'revisions'>) {
  const list = a.revisions;
  return list?.length ? list[list.length - 1] : null;
}
