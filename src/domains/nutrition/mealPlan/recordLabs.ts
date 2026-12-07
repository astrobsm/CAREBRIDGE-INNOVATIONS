/**
 * The results a nutrition plan depends on, from the patient's record (the one
 * lab resolver, patient-record/labs.ts: Results tab AND Laboratory page), and
 * the renal / diabetic options they point to.
 *
 * What this does NOT do: it sets no dietary limit from a result. The planner
 * has no rule turning a potassium or phosphate value into a mg/day limit (its
 * CKD defaults say "set it from the patient's potassium"), so the values are
 * shown beside the options for the clinician to set them; nothing is invented.
 *
 * Suggestions use only what already exists: the lab's own flag (the app's
 * reference ranges) for HbA1c, and the eGFR boundary the record panel already
 * flags (summary.ts EGFR_LOW), each only from a value inside its recency
 * window. A suggestion is never applied by itself: the clinician taps Apply,
 * and the tick box stays editable.
 *
 * Pure.
 */
import { EGFR_LOW, labRows, type LabRow } from '../../patient-record/summary';
import type { RecordLabs } from '../../patient-record/labs';
import type { ClinicalContext, NutritionPatient } from '../engine/types';

/** Renal and diabetic diets: protein status, glycaemia, kidney function, electrolytes, Hb. */
export const NUTRITION_LAB_KEYS = ['albumin', 'glucose', 'hba1c', 'creatinine', 'egfr', 'urea', 'k', 'na', 'phosphate', 'magnesium', 'hb'];

export interface RecordSuggestion {
  /** The option it would switch on. */
  option: 'diabetes' | 'ckdNonDialysis';
  label: string;
  /** The result behind it, with its date. */
  evidence: string;
  caution: string;
}

const HIGH = new Set(['high', 'critical_high']);
const day = (iso: string) => {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
};

/** The strip: the latest value of each nutrition result, however old (old ones marked stale). */
export function nutritionLabRows(labs: RecordLabs | undefined, opts: { now?: Date; ageYears?: number | null; sex?: string | null } = {}): LabRow[] {
  return labRows(labs, NUTRITION_LAB_KEYS, opts);
}

/**
 * Options the record points to that are not yet set. Only from in-window
 * values; nothing for an option already ticked (or for CKD when on dialysis).
 */
export function recordSuggestions(rows: LabRow[], patient: Pick<NutritionPatient, 'dialysis'>, context: Pick<ClinicalContext, 'diabetes' | 'ckdNonDialysis'>): RecordSuggestion[] {
  const out: RecordSuggestion[] = [];
  const fresh = (key: string) => rows.find(r => r.key === key && !r.stale);

  const a1c = fresh('hba1c');
  if (!context.diabetes && a1c && a1c.flag && HIGH.has(a1c.flag)) {
    out.push({
      option: 'diabetes', label: 'Diabetes (diabetic carbohydrate control)',
      evidence: `HbA1c ${a1c.text}, above the lab range (${day(a1c.at)}, ${a1c.source})`,
      caution: 'Confirm the diagnosis before applying.',
    });
  }

  const egfr = fresh('egfr');
  const egfrValue = egfr ? parseFloat(egfr.text) : NaN;
  if (!context.ckdNonDialysis && !patient.dialysis && egfr && Number.isFinite(egfrValue) && egfrValue < EGFR_LOW) {
    out.push({
      option: 'ckdNonDialysis', label: 'CKD (not on dialysis)',
      evidence: `${egfr.label} ${egfr.text}, below ${EGFR_LOW} (${day(egfr.at)}, ${egfr.source})`,
      caution: 'One low eGFR can be acute kidney injury: confirm it is chronic before applying. The plan then uses the planner default potassium and phosphate limits: check them against the results shown.',
    });
  }
  return out;
}
