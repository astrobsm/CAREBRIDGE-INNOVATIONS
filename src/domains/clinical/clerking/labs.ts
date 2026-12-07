/**
 * Entered results for the differential rules: the `lab.<analyteKey>` key scope.
 *
 * The rules read clerking answers, vitals-derived flags (`d.*`) and history;
 * this adds the patient's ENTERED RESULTS (db.investigations, the Results
 * tab). Each analyte is resolved and converted to its canonical unit by the
 * Results tab's own series logic (results/series.ts buildSeries, the analyte
 * dictionary in clinician-assistant referenceRanges) — no second unit
 * converter — and the latest value inside the analyte's recency window
 * (LAB_WINDOWS, relative to the clerking time) is the one the rules see.
 *
 * Pure: the clerking forms load the investigations and pass the result in
 * through PatientContext.labs; the engine never touches the database.
 */
import { allSeries, buildSeries, resultTime, withResults, type Series } from '../../results/series';
import type { Flag, Sex } from '../../results/labPanels';
import type { Investigation } from '../../../types';
import type { DifferentialRule } from './types';
import { isMicromolUnit } from '../../../utils/units/analytes';

export interface LabValue {
  /** In the analyte's canonical unit. */
  value: number;
  /** ISO time the sample / result was taken. */
  at: string;
  flag?: Flag;
  unit?: string;
  /** Short display name (CRP, K, Hb…). */
  label?: string;
  /** "<" / ">" when the lab reported a bound. */
  comparator?: string;
  /** Derived (calculated osmolality, corrected calcium, creatinine ratio), not measured. */
  calculated?: boolean;
  /** The investigation the value was read from (measured values only), so a reader can say where it came from. */
  investigationId?: string;
}

/** Latest in-window value per analyte key. Text results (malaria) carry value 1 = positive, 0 = negative. */
export type PatientLabs = Record<string, LabValue>;

const HOUR = 3600_000;
const DAY = 24 * HOUR;

/**
 * How old a result may be and still describe the patient now, by analyte.
 * Anything not listed: 72 hours. One table, so the windows are easy to audit.
 */
export const LAB_WINDOWS: Record<string, { hours: number; why: string }> = {
  // Acute markers — change within hours to days.
  k: { hours: 72, why: 'Acute marker' },
  na: { hours: 72, why: 'Acute marker' },
  glucose: { hours: 72, why: 'Acute marker' },
  lactate: { hours: 72, why: 'Acute marker' },
  crp: { hours: 72, why: 'Acute marker' },
  wbc: { hours: 72, why: 'Acute marker' },
  neut: { hours: 72, why: 'Acute marker' },
  creatinine: { hours: 72, why: 'Acute marker' },
  urea: { hours: 72, why: 'Acute marker' },
  troponin: { hours: 72, why: 'Acute marker' },
  hco3: { hours: 72, why: 'Acute marker' },
  ph: { hours: 72, why: 'Acute marker' },
  ketones: { hours: 72, why: 'Acute marker' },
  osmolality: { hours: 72, why: 'Acute marker' },
  calcium: { hours: 72, why: 'Acute marker' },
  inr: { hours: 72, why: 'Acute marker' },
  ddimer: { hours: 72, why: 'Acute marker' },
  bilirubin: { hours: 72, why: 'Acute marker (neonatal bilirubin rises by the hour)' },
  malaria: { hours: 72, why: 'Current episode' },
  // Slower markers.
  esr: { hours: 7 * 24, why: 'ESR falls slowly over days' },
  alt: { hours: 7 * 24, why: 'Liver enzymes settle over days' },
  ast: { hours: 7 * 24, why: 'Liver enzymes settle over days' },
  hb: { hours: 30 * 24, why: 'Red cells: weeks' },
  plt: { hours: 30 * 24, why: 'Weeks' },
  albumin: { hours: 30 * 24, why: 'Half-life about 3 weeks' },
  mcv: { hours: 30 * 24, why: 'Red cells: weeks' },
  ferritin: { hours: 30 * 24, why: 'Weeks' },
  hba1c: { hours: 90 * 24, why: 'Reflects the last 3 months' },
};
export const DEFAULT_LAB_WINDOW_HOURS = 72;
export const labWindowHours = (key: string) => LAB_WINDOWS[key]?.hours ?? DEFAULT_LAB_WINDOW_HOURS;

/** Short names for reasons ("CRP 86 mg/L (24 Nov)"). */
const SHORT: Record<string, string> = {
  hb: 'Hb', wbc: 'WBC', neut: 'Neutrophils', plt: 'Platelets', inr: 'INR', ddimer: 'D-dimer', creatinine: 'Creatinine', urea: 'Urea',
  na: 'Na', k: 'K', hco3: 'Bicarbonate', calcium: 'Calcium', osmolality: 'Osmolality', glucose: 'Glucose', hba1c: 'HbA1c', alt: 'ALT',
  albumin: 'Albumin', ph: 'pH', lactate: 'Lactate', crp: 'CRP', esr: 'ESR', troponin: 'Troponin', ketones: 'Ketones', bilirubin: 'Bilirubin',
  calcium_adj: 'Corrected calcium', creatinine_ratio: 'Creatinine / baseline', malaria: 'Malaria test',
};

/**
 * Tests outside the analyte dictionary that the rules still need, read from
 * the series buildSeries keeps under "x:<name>". Bilirubin only in µmol/L
 * (a value in mg/dL is not converted here — it is left out).
 */
const EXTRA: Array<{ key: string; name: RegExp; unit?: RegExp; label: string; unitLabel: string }> = [
  { key: 'ketones', name: /ketone|hydroxybut|\bbhb\b/, unit: /^$|mmol/i, label: 'Ketones', unitLabel: 'mmol/L' },
  { key: 'bilirubin', name: /^x:(total |serum |t\.? ?)?bilirubin( \(total\)| total)?$|^x:tsb$|^x:sbr$/, unit: /^(µ|μ|u)mol\/l$/i, label: 'Bilirubin', unitLabel: 'µmol/L' },
];

const MALARIA_NAME = /malaria|plasmodium|\bmps?\b|\brdt\b|blood film for/i;
const NEGATIVE = /\b(neg|negative|not seen|not detected|no (malaria|parasites?|mp)|nil|absent)\b/i;
const POSITIVE = /\b(pos|positive|seen|detected|present|falciparum|vivax|ovale|malariae)\b|\+/i;

/** Malaria RDT / film stored as a text result: 1 positive, 0 negative. */
function malariaResults(investigations: Investigation[]): Array<{ t: number; value: number }> {
  const out: Array<{ t: number; value: number }> = [];
  for (const inv of withResults(investigations)) {
    for (const r of inv.results ?? []) {
      const name = String(r.parameter || r.parameterName || r.parameterId || '');
      // The parameter's own name, or the investigation's when the parameter is blank / generic ("Result").
      const generic = !name.trim() || /^(result|finding|outcome|value)s?$/i.test(name.trim());
      if (!MALARIA_NAME.test(name) && !(generic && MALARIA_NAME.test(String(inv.name || inv.typeName || '')))) continue;
      const text = String(r.value ?? '').trim();
      const t = resultTime(r, inv);
      if (t == null || !text) continue;
      if (NEGATIVE.test(text)) out.push({ t, value: 0 });
      else if (POSITIVE.test(text)) out.push({ t, value: 1 });
    }
  }
  return out;
}

const toMs = (v: Date | string | number | undefined | null): number => {
  const t = v == null ? NaN : new Date(v).getTime();
  return Number.isFinite(t) ? t : Date.now();
};

/** The latest point no later than `at` and no older than the window (any age when `anyAge`). */
function latestIn(s: Series, key: string, at: number, anyAge = false) {
  const from = anyAge ? -Infinity : at - labWindowHours(key) * HOUR;
  // A small allowance for a result timed a few minutes after the clerking started.
  const to = at + HOUR;
  let best: Series['points'][number] | undefined;
  for (const p of s.points) if (p.t >= from && p.t <= to && (!best || p.t >= best.t)) best = p;
  return best;
}

/**
 * The patient's recent results as the rules read them, at the clerking time.
 * Also derives: calculated osmolality (2 Na + glucose + urea) when none was
 * measured, calcium corrected for albumin (`calcium_adj`; total calcium when
 * no albumin), and the creatinine ratio to the lowest value in the 90 days
 * before (`creatinine_ratio`, KDIGO) when there is an earlier value.
 */
export function labsFromInvestigations(investigations: Investigation[], opts: { at?: Date | string | number; sex?: string | null; anyAge?: boolean } = {}): PatientLabs {
  const at = toMs(opts.at);
  const anyAge = !!opts.anyAge;
  const s = (opts.sex || '').toLowerCase();
  const sex: Sex = s.startsWith('m') ? 'male' : s.startsWith('f') ? 'female' : 'unspecified';
  const out: PatientLabs = {};
  const series = allSeries(buildSeries(investigations || [], { sex }));
  const put = (key: string, ser: Series, label?: string, unit?: string) => {
    const p = latestIn(ser, key, at, anyAge);
    if (!p) return;
    const prev = out[key];
    if (prev && new Date(prev.at).getTime() > p.t) return;
    out[key] = {
      value: p.value, at: p.at, flag: p.flag, unit: unit ?? ser.unit, label: label ?? SHORT[key] ?? ser.label,
      ...(p.comparator ? { comparator: p.comparator } : {}), ...(p.investigationId ? { investigationId: p.investigationId } : {}),
    };
  };
  for (const ser of series) {
    if (!ser.key.startsWith('x:')) { put(ser.key, ser); continue; }
    for (const e of EXTRA) {
      if (!e.name.test(ser.key)) continue;
      if (e.unit && !e.unit.test(ser.unit || '')) continue;
      put(e.key, ser, e.label, e.unitLabel);
    }
  }

  // Creatinine against the lowest value in the 90 days before the latest one (KDIGO 2012).
  const cr = out.creatinine;
  const crSeries = series.find(x => x.key === 'creatinine');
  if (cr && crSeries) {
    const t = new Date(cr.at).getTime();
    const earlier = crSeries.points.filter(p => p.t < t - HOUR && p.t >= t - 90 * DAY).map(p => p.value);
    if (earlier.length) {
      const base = Math.min(...earlier);
      if (base > 0) out.creatinine_ratio = { value: Math.round((cr.value / base) * 100) / 100, at: cr.at, unit: '×', label: `Creatinine ${fmt(cr.value)} µmol/L vs baseline ${fmt(base)}`, calculated: true };
    }
  }
  // Calculated osmolality when none was measured.
  if (!out.osmolality && out.na && out.glucose && out.urea) {
    const latest = [out.na, out.glucose, out.urea].map(v => v.at).sort().pop()!;
    out.osmolality = { value: Math.round(2 * out.na.value + out.glucose.value + out.urea.value), at: latest, unit: 'mOsm/kg', label: 'Calculated osmolality', calculated: true };
  }
  // Calcium corrected for albumin (+0.02 mmol/L per g/L below 40).
  if (out.calcium) {
    const alb = out.albumin;
    out.calcium_adj = alb
      ? { value: Math.round((out.calcium.value + 0.02 * (40 - alb.value)) * 100) / 100, at: out.calcium.at, unit: 'mmol/L', label: 'Corrected calcium', calculated: true }
      : { ...out.calcium, label: 'Calcium (total; no albumin)' };
  }
  // Malaria RDT / film (text).
  const mal = malariaResults(investigations || []).filter(p => (anyAge || p.t >= at - labWindowHours('malaria') * HOUR) && p.t <= at + HOUR).sort((a, b) => a.t - b.t).pop();
  if (mal) out.malaria = { value: mal.value, at: new Date(mal.t).toISOString(), label: 'Malaria test', flag: mal.value ? 'high' : 'normal' };
  return out;
}

const fmt = (n: number) => (Math.abs(n) >= 100 ? String(Math.round(n)) : String(Math.round(n * 100) / 100));

/** What a rule key reads from a lab value: the number, its flag, and "high"/"low" for a critical flag; malaria as positive / negative. */
export function labValues(key: string, v?: LabValue): string[] {
  if (!v) return [];
  if (key === 'malaria') return [v.value ? 'positive' : 'negative'];
  const out = [String(v.value)];
  if (v.flag) out.push(v.flag);
  if (v.flag === 'critical_high') out.push('high');
  if (v.flag === 'critical_low') out.push('low');
  return out;
}

/** "CRP 86 mg/L (24 Nov)". */
export function labText(key: string, v?: LabValue): string {
  if (!v) return '';
  const date = new Date(v.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  if (key === 'malaria') return `${v.label || 'Malaria test'} ${v.value ? 'positive' : 'negative'} (${date})`;
  if (key === 'creatinine_ratio') return `${v.label} (${fmt(v.value)}×, ${date})`;
  const unit = isMicromolUnit(v.unit) ? 'µmol/L' : v.unit;
  return `${v.label || key} ${v.comparator || ''}${fmt(v.value)}${unit ? ` ${unit}` : ''} (${date})`;
}

/** Lower bound of a recorded steady-state Hb band ("6–8 g/dL" → 6); null when unknown or open below. */
export function steadyHbLower(band: unknown): number | null {
  const m = /^(\d+(?:\.\d+)?)\s*[–-]|^Over (\d+(?:\.\d+)?)/.exec(String(band || ''));
  return m ? parseFloat(m[1] ?? m[2]) : null;
}

/** WHO haemoglobin threshold for anaemia (g/dL) by age and sex; null under 6 months. */
export function whoAnaemiaHb(ageYears?: number | null, ageMonths?: number | null, sex?: string | null): number | null {
  const months = ageMonths ?? (ageYears != null ? ageYears * 12 : null);
  if (months != null && months < 6) return null;
  const y = ageYears ?? (months != null ? months / 12 : null);
  if (y != null && y < 5) return 11;
  if (y != null && y < 12) return 11.5;
  if (y != null && y < 15) return 12;
  const s = (sex || '').toLowerCase();
  return s.startsWith('m') ? 13 : 12;
}

type Sup = DifferentialRule['supports'][number];
/** A support read from an entered result. Same weight as the answer it mirrors; `group` makes the two count once. */
export const lab = (analyte: string, any: string | string[], weight: number, reason: string, group?: string): Sup =>
  ({ key: `lab.${analyte}`, any: Array.isArray(any) ? any : [any], weight, reason, ...(group ? { group } : {}) });
/** Put an existing answer-based support in a de-duplication group with its lab twin. */
export const grp = (sup: Sup, group: string): Sup => ({ ...sup, group });
