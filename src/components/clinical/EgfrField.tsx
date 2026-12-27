/**
 * Creatinine + eGFR, calculated as the clinician types (owner decision 26 Dec 2026).
 *
 * One box for creatinine (mg/dL or µmol/L) and one for eGFR. The eGFR fills in
 * from creatinine, age, sex (and height under 18) and is labelled "calculated";
 * typing the lab's own eGFR wins and is labelled "from lab", with a button back
 * to the calculated value. Age, sex and height come from the patient record
 * (props); when one is missing a small box asks for it here. A missing input
 * gives no figure: nothing is assumed.
 *
 * The maths is domains/renal/egfr.ts, the app's one implementation.
 * Creatinine clearance (Cockcroft-Gault) for drug dosing is not this figure.
 */
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { UnitValueInput } from '../common/UnitSelect';
import {
  egfrMissingText, egfrSex, resolveEgfr, type EgfrMethod, type EgfrSource,
} from '../../domains/renal/egfr';

export interface EgfrFieldValue {
  /** Creatinine in `creatinineStoredUnit`. */
  creatinine?: number;
  /** The lab-reported eGFR the clinician typed (wins over the calculated one). */
  labEgfr?: number;
  /** The eGFR to use: the lab value, else the calculated one, else undefined. */
  egfr?: number;
  egfrSource?: EgfrSource;
  method?: EgfrMethod;
}

interface Props {
  creatinine: number | null | undefined;
  /** The unit the caller stores creatinine in (default mg/dL). Never reinterpreted. */
  creatinineStoredUnit?: 'mg/dL' | 'µmol/L';
  labEgfr: number | null | undefined;
  /** From the patient record; a missing one is asked for here. */
  ageYears?: number | null;
  sex?: unknown;
  heightCm?: number | null;
  onChange: (next: EgfrFieldValue) => void;
  /** Request / Not available chips under each box (stage 1-3 machinery), if the screen has them. */
  creatinineChips?: ReactNode;
  egfrChips?: ReactNode;
  /** Two columns on wide screens (default) or stacked. */
  layout?: 'grid' | 'stack';
  inputClassName?: string;
  disabled?: boolean;
}

const BOX = 'w-full min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm';

export default function EgfrField({
  creatinine, creatinineStoredUnit = 'mg/dL', labEgfr, ageYears, sex, heightCm, onChange,
  creatinineChips, egfrChips, layout = 'grid', inputClassName, disabled,
}: Props) {
  // Asked here only when the record has none.
  const [ageHere, setAgeHere] = useState('');
  const [sexHere, setSexHere] = useState('');
  const [heightHere, setHeightHere] = useState('');
  const recAge = typeof ageYears === 'number' && Number.isFinite(ageYears) ? ageYears : null;
  const recSex = egfrSex(sex);
  const recHeight = typeof heightCm === 'number' && heightCm > 0 ? heightCm : null;
  const age = recAge ?? (ageHere.trim() === '' ? null : Number(ageHere));
  const sx = recSex ?? (sexHere || null);
  const height = recHeight ?? (heightHere.trim() === '' ? null : Number(heightHere));

  const inputs = useMemo(() => ({
    creatinine: creatinine ?? null, creatinineUnit: creatinineStoredUnit === 'µmol/L' ? 'umol/L' : 'mg/dL',
    ageYears: age, sex: sx, heightCm: height,
  }), [creatinine, creatinineStoredUnit, age, sx, height]);
  const resolved = useMemo(() => resolveEgfr(labEgfr ?? null, inputs), [labEgfr, inputs]);
  const calcOnly = useMemo(() => resolveEgfr(null, inputs).value, [inputs]);

  // Tell the caller when the calculated figure changes because age / sex /
  // height typed here changed (creatinine and lab changes report themselves).
  const emit = (next: { creatinine?: number | null; labEgfr?: number | null }) => {
    const cr = 'creatinine' in next ? next.creatinine : creatinine;
    const lab = 'labEgfr' in next ? next.labEgfr : labEgfr;
    const r = resolveEgfr(lab ?? null, { ...inputs, creatinine: cr ?? null });
    onChange({
      creatinine: cr ?? undefined, labEgfr: lab ?? undefined,
      egfr: r.value ?? undefined, egfrSource: r.source ?? undefined, method: r.method ?? undefined,
    });
  };
  const lastCalc = useRef(resolved.value);
  useEffect(() => {
    if (resolved.source === 'lab' || lastCalc.current === resolved.value) return;
    lastCalc.current = resolved.value;
    emit({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resolved.value, resolved.source]);

  const missing = resolved.source === 'lab' ? [] : resolved.missing;
  const needAge = recAge == null;
  const needSex = recSex == null && (age == null || age >= 18);
  const needHeight = recHeight == null && age != null && age < 18;
  const box = inputClassName ?? BOX;

  return (
    <div className={layout === 'grid' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : 'space-y-3'} data-testid="egfr-field">
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Creatinine</label>
        <div className="flex gap-1">
          <UnitValueInput
            analyte="creatinine" storedUnit={creatinineStoredUnit} value={creatinine ?? null}
            onChange={v => emit({ creatinine: v })}
            className={box} selectClassName="px-1 py-2 border border-gray-300 rounded-lg text-xs bg-white"
          />
        </div>
        {creatinineChips}
      </div>
      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">
          eGFR <span className="font-normal text-gray-500">(mL/min/1.73m²)</span>
        </label>
        <input
          type="number" inputMode="decimal" step="any" disabled={disabled} className={box}
          aria-label="eGFR" data-testid="egfr-value"
          value={resolved.value ?? ''}
          placeholder={missing.length ? egfrMissingText(missing) : ''}
          onChange={e => {
            const t = e.target.value;
            emit({ labEgfr: t === '' ? null : Number(t) });
          }}
        />
        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs" data-testid="egfr-source">
          {resolved.source === 'lab' && (
            <>
              <span className="rounded-full bg-blue-50 text-blue-700 px-2 py-0.5">From lab</span>
              {calcOnly != null && (
                <button type="button" className="text-blue-600 underline" onClick={() => emit({ labEgfr: null })}>
                  Use calculated ({calcOnly})
                </button>
              )}
            </>
          )}
          {resolved.source === 'calculated' && (
            <span className="rounded-full bg-gray-100 text-gray-700 px-2 py-0.5">
              Calculated ({resolved.method})
            </span>
          )}
          {resolved.source == null && missing.length > 0 && (
            <span className="text-gray-500">{egfrMissingText(missing)} to calculate, or type the lab's eGFR.</span>
          )}
        </div>
        {egfrChips}
      </div>
      {(needAge || needSex || needHeight) && resolved.source !== 'lab' && (
        <div className="sm:col-span-2 flex flex-wrap gap-2 items-end text-xs" data-testid="egfr-params">
          {needAge && (
            <label className="flex flex-col">
              <span className="text-gray-600">Age (years)</span>
              <input type="number" min={0} className="w-24 px-2 py-1 border border-gray-300 rounded" value={ageHere}
                onChange={e => setAgeHere(e.target.value)} aria-label="Age for eGFR" />
            </label>
          )}
          {needSex && (
            <label className="flex flex-col">
              <span className="text-gray-600">Sex</span>
              <select className="px-2 py-1 border border-gray-300 rounded bg-white" value={sexHere}
                onChange={e => setSexHere(e.target.value)} aria-label="Sex for eGFR">
                <option value="">Not recorded</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
              </select>
            </label>
          )}
          {needHeight && (
            <label className="flex flex-col">
              <span className="text-gray-600">Height (cm), needed under 18</span>
              <input type="number" min={0} className="w-24 px-2 py-1 border border-gray-300 rounded" value={heightHere}
                onChange={e => setHeightHere(e.target.value)} aria-label="Height for eGFR" />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
