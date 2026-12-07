/**
 * Investigations on the discharge summary. Pure.
 *
 *   admissionInvestigations  the results taken during this admission (admission
 *                            date → discharge / now), from the Results tab AND
 *                            the Laboratory page (patient-record mergedInvestigations),
 *                            each result flagged where the record's own
 *                            interpretation marks it (the lab's flag, the
 *                            "abnormal" tick, else the analyte dictionary's range)
 *   investigationsBlock      the lines the clinician picked, plus free text
 *   withInvestigations       the hospital course with that block appended
 *   splitHospitalCourse      the two read back apart (view, PDF, print)
 *
 * Storage: the cloud `discharge_summaries` table has no investigations
 * column, and the sync sends each field to its own column, so the block is
 * kept INSIDE hospital_course under a fixed heading. Every reader of the
 * hospital course (review share, day-case views) therefore shows it too.
 */
import { format } from 'date-fns';
import type { Investigation, InvestigationResult, LabRequest } from '../../../types';
import { mergedInvestigations, sourceOfInvestigationId } from '../../patient-record/labs';
import type { LabSource } from '../../patient-record';
import { resultTime, withResults } from '../../results/series';
import { flagOfResult, gradeValue, parseLabValue, resolveAnalyte, unitFactor, type Flag, type Sex } from '../../results/labPanels';
import { ANALYTE_BY_KEY } from '../../clinician-assistant/services/engine/referenceRanges';

export type ResultFlag = Flag | 'abnormal';

export interface DischargeResultLine {
  name: string;
  value: string;
  unit?: string;
  flag?: ResultFlag;
}

export interface DischargeInvestigation {
  id: string;
  name: string;
  /** ISO: when the results were taken. */
  at: string;
  source: LabSource;
  results: DischargeResultLine[];
  /** Results flagged outside the normal range. */
  abnormal: number;
}

export const INVESTIGATIONS_HEADING = 'Investigations during this admission:';

const FLAG_TEXT: Record<ResultFlag, string> = { low: 'L', high: 'H', critical_low: 'LL', critical_high: 'HH', abnormal: 'abnormal', normal: '' };
export const isAbnormalFlag = (f?: ResultFlag) => !!f && f !== 'normal';

const toSex = (s?: string | null): Sex => (s === 'male' || s === 'female' ? s : 'unspecified');

/** The flag the record gives a result: the lab's own, the "abnormal" tick, else the dictionary range. */
export function flagForResult(r: InvestigationResult, sex?: string | null): ResultFlag | undefined {
  const own = flagOfResult(r);
  if (own) return own;
  if (r.isAbnormal || r.flag === 'A' || r.flag === 'critical' || r.status === 'abnormal' || r.status === 'critical') return 'abnormal';
  if (r.status === 'low') return 'low';
  if (r.status === 'high') return 'high';
  if (r.status === 'normal') return 'normal';
  const name = r.parameter || r.parameterName || '';
  const parsed = parseLabValue(r.value);
  if (parsed.printedFlag) return ({ H: 'high', L: 'low', HH: 'critical_high', LL: 'critical_low' } as const)[parsed.printedFlag];
  if (parsed.value == null) return undefined;
  const def = (r.parameterId && ANALYTE_BY_KEY[r.parameterId]) || resolveAnalyte(name);
  if (!def) return undefined;
  const factor = unitFactor(def, r.unit || parsed.unit, name);
  if (factor == null) return undefined;
  return gradeValue(def, parsed.value * factor, { sex: toSex(sex), comparator: parsed.comparator }).flag;
}

const timeOf = (v: unknown) => { const t = new Date(v as string).getTime(); return Number.isFinite(t) ? t : NaN; };

function nameOf(inv: Investigation): string {
  const n = (inv.typeName || inv.name || '').trim();
  if (n) return n;
  if (sourceOfInvestigationId(inv.id) === 'laboratory') return 'Laboratory results';
  const t = String(inv.type || '').replace(/_/g, ' ').trim();
  return t ? t[0].toUpperCase() + t.slice(1) : 'Investigation';
}

/**
 * The investigations with results taken from the admission to the discharge
 * (or now), newest first, one entry per investigation.
 */
export function admissionInvestigations(
  investigations: Investigation[] = [],
  labRequests: LabRequest[] = [],
  opts: { from: Date | string; to?: Date | string; sex?: string | null },
): DischargeInvestigation[] {
  const from = timeOf(opts.from);
  const to = opts.to != null ? timeOf(opts.to) : Date.now();
  if (!Number.isFinite(from)) return [];
  const out: DischargeInvestigation[] = [];
  for (const inv of withResults(mergedInvestigations(investigations, labRequests))) {
    const times = (inv.results ?? []).map(r => resultTime(r, inv)).filter((t): t is number => t != null);
    if (!times.length) continue;
    const at = Math.max(...times);
    if (at < from || at > to) continue;
    const results: DischargeResultLine[] = (inv.results ?? [])
      .filter(r => r.value != null && String(r.value).trim() !== '')
      .map(r => {
        const flag = flagForResult(r, opts.sex);
        return { name: (r.parameterName || r.parameter || 'Result').trim(), value: String(r.value).trim(), ...(r.unit ? { unit: r.unit } : {}), ...(flag ? { flag } : {}) };
      });
    if (!results.length) continue;
    out.push({ id: inv.id, name: nameOf(inv), at: new Date(at).toISOString(), source: sourceOfInvestigationId(inv.id), results, abnormal: results.filter(r => isAbnormalFlag(r.flag)).length });
  }
  return out.sort((a, b) => timeOf(b.at) - timeOf(a.at));
}

const resultText = (r: DischargeResultLine) => {
  const unit = r.unit && !r.value.toLowerCase().endsWith(r.unit.toLowerCase()) ? ` ${r.unit}` : '';
  const flag = isAbnormalFlag(r.flag) ? ` (${FLAG_TEXT[r.flag!]})` : '';
  return `${r.name} ${r.value}${unit}${flag}`;
};

/** "3 Dec 2026 – Full blood count: Hb 9.8 g/dL (L), WBC 6.1". */
export const investigationLine = (i: DischargeInvestigation) =>
  `${format(new Date(i.at), 'd MMM yyyy')} – ${i.name}: ${i.results.map(resultText).join(', ')}`;

/** The block for the summary: the picked investigations (oldest first) and the free text. '' when there is nothing. */
export function investigationsBlock(picked: DischargeInvestigation[], note?: string): string {
  const lines = [...picked].sort((a, b) => timeOf(a.at) - timeOf(b.at)).map(i => `- ${investigationLine(i)}`);
  const free = (note || '').trim();
  if (free) lines.push(...free.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => (l.startsWith('- ') ? l : `- ${l}`)));
  return lines.length ? `${INVESTIGATIONS_HEADING}\n${lines.join('\n')}` : '';
}

/** The hospital course with the investigations appended (replacing any earlier block). */
export function withInvestigations(course: string, block: string): string {
  const own = splitHospitalCourse(course).course;
  return block ? `${own}${own ? '\n\n' : ''}${block}` : own;
}

/** The hospital course and the investigations block read apart; `lines` without the "- " bullets. */
export function splitHospitalCourse(text: string | undefined | null): { course: string; investigations: string[] } {
  const t = text || '';
  const i = t.lastIndexOf(INVESTIGATIONS_HEADING);
  if (i < 0) return { course: t, investigations: [] };
  const lines = t.slice(i + INVESTIGATIONS_HEADING.length).split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => l.replace(/^- /, ''));
  return { course: t.slice(0, i).trimEnd(), investigations: lines };
}
