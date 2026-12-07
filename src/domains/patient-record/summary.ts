/**
 * Display rows for the patient's record (PatientRecordPanel and any page that
 * shows "latest Hb 9.8 g/dL · Laboratory · 3 Dec"). Pure.
 */
import { format } from 'date-fns';
import { ckdEpi2021 } from '../mdt/currentMeds';
import { isStale, LAB_SOURCE_LABEL, type RecordLabs } from './labs';

export interface LabRow {
  key: string;
  label: string;
  text: string;
  at: string;
  source: string;
  stale: boolean;
  flag?: string;
}

/** eGFR below this (mL/min/1.73m²) is flagged low: the KDIGO G3a boundary the calculated eGFR already used. */
export const EGFR_LOW = 60;

/** The pre-anaesthetic set: blood count, kidney, potassium, glucose, clotting. */
export const PRE_ANAESTHETIC_LABS = ['hb', 'plt', 'wbc', 'creatinine', 'egfr', 'urea', 'k', 'na', 'glucose', 'hba1c', 'inr'];

const LABEL: Record<string, string> = {
  hb: 'Hb', plt: 'Platelets', wbc: 'WBC', creatinine: 'Creatinine', egfr: 'eGFR', urea: 'Urea', k: 'Potassium', na: 'Sodium',
  glucose: 'Glucose', hba1c: 'HbA1c', inr: 'INR', albumin: 'Albumin', crp: 'CRP', hct: 'PCV',
};

const pretty = (u?: string) => (u || '').replace(/^umol/i, 'µmol').replace(/x10\^9\/L/i, '×10⁹/L');
const fmtNum = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 100) / 100));
export const shortDay = (iso?: string) => (iso && Number.isFinite(new Date(iso).getTime()) ? format(new Date(iso), 'd MMM yyyy') : '');

/**
 * One row per requested analyte that the record has. eGFR: the reported value,
 * else CKD-EPI 2021 from the latest creatinine in adults (marked calculated).
 */
export function labRows(labs: RecordLabs | undefined, keys: string[], opts: { now?: Date; ageYears?: number | null; sex?: string | null } = {}): LabRow[] {
  const now = opts.now ?? new Date();
  const out: LabRow[] = [];
  for (const key of keys) {
    const v = labs?.[key];
    if (v) {
      out.push({
        key, label: LABEL[key] ?? v.label ?? key,
        text: `${v.comparator ?? ''}${fmtNum(v.value)}${v.unit ? ` ${pretty(v.unit)}` : ''}`,
        at: v.at, source: LAB_SOURCE_LABEL[v.source], stale: isStale(key, v, now), ...(v.flag ? { flag: v.flag } : {}),
      });
      continue;
    }
    if (key === 'egfr') {
      const cr = labs?.creatinine;
      const sex = (opts.sex || '').toLowerCase();
      if (cr && !cr.comparator && opts.ageYears != null && opts.ageYears >= 18 && (sex === 'male' || sex === 'female') && cr.value > 0) {
        const egfr = ckdEpi2021(cr.value / 88.4, opts.ageYears, sex);
        out.push({
          key, label: 'eGFR (calculated)', text: `${egfr} mL/min/1.73m²`, at: cr.at, source: `CKD-EPI 2021 from creatinine (${LAB_SOURCE_LABEL[cr.source]})`,
          stale: isStale('creatinine', cr, now), ...(egfr < 30 ? { flag: 'critical_low' } : egfr < EGFR_LOW ? { flag: 'low' } : {}),
        });
      }
    }
  }
  return out;
}

export const BP_TEXT = (s?: number, d?: number) => (s && d ? `${s}/${d}` : s ? `${s}/?` : '');
