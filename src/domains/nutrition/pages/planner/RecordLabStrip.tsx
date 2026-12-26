/**
 * "From the record": the latest results a nutrition plan depends on, each
 * with its date and source, and the renal / diabetic options they point to as
 * suggestions. A suggestion changes nothing until the clinician taps Apply;
 * the option's tick box on the Assessment tab stays editable.
 *
 * A result the plan depends on that is not on the record, or is older than
 * its usual window, offers "Request" (owner, 25 Dec 2026: Request beside
 * value fields; real requests made in the "Tests requested" panel below the
 * strip). There is no value box here, so no "Not available".
 */
import { useMemo } from 'react';
import type { RecordLabs } from '../../../patient-record/labs';
import { shortDay } from '../../../patient-record/summary';
import type { ClinicalContext, NutritionPatient } from '../../engine/types';
import { NUTRITION_LAB_KEYS, nutritionLabRows, recordSuggestions, type RecordSuggestion } from '../../mealPlan/recordLabs';
import { MapFieldChips, type StatusMap } from '../../../investigations/components/MapFieldChips';

/** Plain test names for the request mapping (investigations/fieldRequests.ts RULES). */
export const NUTRITION_LAB_LABEL: Record<string, string> = {
  albumin: 'Albumin', glucose: 'Glucose', hba1c: 'HbA1c', creatinine: 'Creatinine', egfr: 'eGFR', urea: 'Urea',
  k: 'Potassium', na: 'Sodium', phosphate: 'Phosphate', magnesium: 'Magnesium', hb: 'Haemoglobin',
};

/** The nutrition results to offer for request: missing from the record, or older than their window. */
export function requestableNutritionLabs(rows: Array<{ key: string; stale?: boolean }>): Array<{ key: string; stale: boolean }> {
  return NUTRITION_LAB_KEYS.flatMap((key): Array<{ key: string; stale: boolean }> => {
    const row = rows.find(r => r.key === key);
    return !row ? [{ key, stale: false }] : row.stale ? [{ key, stale: true }] : [];
  });
}

interface Props {
  labs: RecordLabs | undefined;
  patient: NutritionPatient;
  context: ClinicalContext;
  onApply: (option: RecordSuggestion['option']) => void;
  /** The "Request" marks (kept by the page); no Request buttons when absent. */
  requests?: { map: StatusMap; setMap: (next: StatusMap) => void };
}

const FLAG_CLASS: Record<string, string> = {
  low: 'text-amber-700', high: 'text-amber-700', critical_low: 'text-red-700 font-semibold', critical_high: 'text-red-700 font-semibold',
};

export default function RecordLabStrip({ labs, patient, context, onApply, requests }: Props) {
  const rows = useMemo(() => nutritionLabRows(labs, { ageYears: patient.ageYears ?? null, sex: patient.sex ?? null }), [labs, patient.ageYears, patient.sex]);
  const suggestions = useMemo(() => recordSuggestions(rows, patient, context), [rows, patient, context]);
  const toRequest = useMemo(() => requestableNutritionLabs(rows), [rows]);

  return (
    <div className="bg-white rounded-xl border p-3 text-sm space-y-2">
      <p className="font-medium text-gray-900">From the record <span className="font-normal text-gray-500">(latest results; grey = older than the test&apos;s usual window)</span></p>
      {rows.length === 0 ? (
        <p className="text-gray-500">No albumin, glucose, HbA1c, kidney, electrolyte or Hb results on the record.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {rows.map(r => (
            <span key={r.key} title={`${r.source}${r.stale ? ' · older than its usual window' : ''}`}
              className={`rounded-full border px-2 py-0.5 ${r.stale ? 'bg-gray-50 text-gray-400' : 'bg-emerald-50 border-emerald-100'}`}>
              {r.label} <b className={r.stale ? '' : FLAG_CLASS[r.flag ?? ''] ?? ''}>{r.text}</b> · {shortDay(r.at)}
            </span>
          ))}
        </div>
      )}
      {requests && toRequest.length > 0 && (
        <div className="border-t pt-2" data-testid="nutrition-lab-requests">
          <p className="text-gray-600 mb-1">Not on the record, or out of date: request what the plan needs.</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            {toRequest.map(t => (
              <div key={t.key} className="flex items-center gap-1.5">
                <span className={t.stale ? 'text-gray-500' : 'text-gray-800'}>{NUTRITION_LAB_LABEL[t.key]}{t.stale ? ' (old)' : ''}</span>
                <MapFieldChips map={requests.map} onMap={requests.setMap} offerNotAvailable={false}
                  field={{ id: `nutrition.${t.key}`, label: NUTRITION_LAB_LABEL[t.key], kind: 'number' }} hasValue={t.stale} />
              </div>
            ))}
          </div>
        </div>
      )}
      {suggestions.map(s => (
        <div key={s.option} className="bg-amber-50 border border-amber-200 rounded-lg p-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-amber-900">
            <b>Suggested from the record:</b> {s.label}. {s.evidence}. <span className="text-amber-800">{s.caution}</span>
          </p>
          <button type="button" className="btn btn-secondary text-xs" onClick={() => onApply(s.option)}>Apply</button>
        </div>
      ))}
    </div>
  );
}
