/**
 * Filling a new NPWT session from the Wound Progress Monitor (pure, DB-free).
 *
 * The owner asked (15 Dec 2026) for the session form to import the wound's
 * latest monitor record and its latest photo, so the same measurements are
 * not typed twice. Only what the monitor actually recorded is filled; the
 * rest (undermining, tunnelling, wound class) is named so staff fill it in.
 */
import type { MonitoredWound, WoundAssessment, HealingStatus } from '../wounds/monitorTypes';
import { computeHealingAnalytics } from '../wounds/services/woundAnalytics';
import { chronicityOf } from '../../data/woundClassification';

export type NpwtExudateAmount = 'none' | 'scant' | 'moderate' | 'heavy';
export type NpwtExudateType = 'serous' | 'serosanguinous' | 'sanguinous' | 'purulent';
export type NpwtCondition = 'improving' | 'stable' | 'deteriorating';

/** The form fields the import can fill (all optional: only what was recorded). */
export interface NpwtImportFields {
  woundChronicity?: 'acute' | 'chronic';
  woundClassification?: string;
  woundLocation?: string;
  length?: number;
  width?: number;
  depth?: number;
  exudateAmount?: NpwtExudateAmount;
  exudateType?: NpwtExudateType;
  granulationPercent?: number;
  woundCondition?: NpwtCondition;
}

export interface MonitorPhoto { id: string; dataUrl: string; takenAt?: string; assessmentId: string }

/** One monitored wound of the patient, with what the form can take from it. */
export interface MonitorImportOption {
  woundId: string;
  /** e.g. "Left foot ulcer · Left foot". */
  label: string;
  /** The latest assessment (by date) the fields come from; absent when the wound has none. */
  assessmentId?: string;
  assessedAt?: string;
  fields: NpwtImportFields;
  /** The newest photo held on this device (it may be from an earlier assessment than the fields). */
  photo?: MonitorPhoto;
  /** A newer photo exists but only as a link (not on this device), so it cannot be copied. */
  photoOnlyOnline: boolean;
  /** Fields the monitor has no value for, in words. */
  missing: string[];
}

const dateOf = (a: WoundAssessment) => a.assessedAt || a.createdAt || '';
const num = (v: number | null | undefined) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v * 10) / 10 : undefined);

const EXUDATE_AMOUNT: Record<string, NpwtExudateAmount> = { none: 'none', light: 'scant', moderate: 'moderate', heavy: 'heavy' };
const EXUDATE_TYPE: Record<string, NpwtExudateType> = {
  serous: 'serous', serosanguineous: 'serosanguinous', sanguineous: 'sanguinous', purulent: 'purulent',
};
const CONDITION: Partial<Record<HealingStatus, NpwtCondition>> = {
  improving: 'improving', healed: 'improving', stagnant: 'stable', worsening: 'deteriorating',
};

export function woundLocationText(w: Pick<MonitoredWound, 'anatomicalLocation' | 'bodySide'>): string {
  const site = (w.anatomicalLocation ?? '').trim();
  const side = (w.bodySide ?? '').trim();
  if (!site) return side;
  if (!side || site.toLowerCase().includes(side.toLowerCase())) return site;
  return `${side} ${site.charAt(0).toLowerCase()}${site.slice(1)}`.replace(/^./, c => c.toUpperCase());
}

/** The form fields from one wound and its assessments (latest record; trend from all). */
export function fieldsFromMonitor(w: MonitoredWound, assessments: WoundAssessment[]): { fields: NpwtImportFields; latest?: WoundAssessment; missing: string[] } {
  const mine = assessments.filter(a => a.woundId === w.id).sort((x, y) => dateOf(x).localeCompare(dateOf(y)));
  const latest = mine[mine.length - 1];
  const chronicity = w.woundChronicity ?? chronicityOf(w.woundType) ?? undefined;
  const fields: NpwtImportFields = {
    woundChronicity: chronicity,
    woundClassification: w.woundType?.trim() || undefined,
    woundLocation: woundLocationText(w) || undefined,
  };
  if (latest) {
    fields.length = num(latest.lengthCm);
    fields.width = num(latest.widthCm);
    fields.depth = num(latest.depthCm);
    fields.exudateAmount = latest.exudateAmount ? EXUDATE_AMOUNT[latest.exudateAmount] : undefined;
    fields.exudateType = latest.exudateType ? EXUDATE_TYPE[latest.exudateType] : undefined;
    const g = num(latest.granulationPct);
    fields.granulationPercent = g !== undefined && g <= 100 ? Math.round(g) : undefined;
    fields.woundCondition = CONDITION[computeHealingAnalytics(mine).status];
  }
  for (const k of Object.keys(fields) as (keyof NpwtImportFields)[]) if (fields[k] === undefined) delete fields[k];
  // A wound type without its chronicity cannot be shown by the picker: send both or neither.
  if (!fields.woundChronicity || !fields.woundClassification) { delete fields.woundChronicity; delete fields.woundClassification; }
  const missing: string[] = [];
  if (!fields.woundClassification) missing.push('wound type');
  if (!fields.woundLocation) missing.push('location');
  if (fields.length === undefined || fields.width === undefined) missing.push('length and width');
  if (fields.depth === undefined) missing.push('depth');
  missing.push('wound class', 'undermining and tunnelling (the monitor does not record them)');
  return { fields, latest, missing };
}

/** The newest photo of the wound held on this device, and whether a newer one exists only online. */
export function latestMonitorPhoto(w: MonitoredWound, assessments: WoundAssessment[]): { photo?: MonitorPhoto; onlyOnline: boolean } {
  const all = assessments.filter(a => a.woundId === w.id).flatMap(a => (a.photos ?? []).map(p => ({ p, a, at: p.takenAt || dateOf(a) })))
    .sort((x, y) => y.at.localeCompare(x.at));
  const local = all.find(x => /^data:image\//.test(x.p.imageData ?? ''));
  const newestOnline = all.find(x => !/^data:image\//.test(x.p.imageData ?? '') && x.p.url);
  return {
    photo: local ? { id: local.p.id, dataUrl: local.p.imageData!, takenAt: local.at, assessmentId: local.a.id } : undefined,
    onlyOnline: !!newestOnline && (!local || newestOnline.at > local.at),
  };
}

/** Every active monitored wound of the patient, newest record first. */
export function monitorImportOptions(wounds: MonitoredWound[], assessments: WoundAssessment[], patientId: string): MonitorImportOption[] {
  return wounds
    .filter(w => w.patientId === patientId && w.status !== 'healed' && w.status !== 'archived')
    .map(w => {
      const { fields, latest, missing } = fieldsFromMonitor(w, assessments);
      const { photo, onlyOnline } = latestMonitorPhoto(w, assessments);
      const label = [w.label || w.woundType || 'Wound', woundLocationText(w)].filter(Boolean).join(' · ');
      return { woundId: w.id, label, assessmentId: latest?.id, assessedAt: latest ? dateOf(latest) : undefined, fields, photo, photoOnlyOnline: onlyOnline, missing };
    })
    .sort((x, y) => (y.assessedAt ?? '').localeCompare(x.assessedAt ?? ''));
}
