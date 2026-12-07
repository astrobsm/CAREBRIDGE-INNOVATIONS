/**
 * LRINEC calculator (Wong 2004): the six results are typed as numbers, each
 * in the unit the laboratory reported (unit pickers shared with every other
 * calculator, SI by default), and scored by scoringService.calculateLRINEC in
 * that unit. It replaced range buttons labelled in mg/dL only, which a
 * clinician holding an SI slip (creatinine 110 µmol/L, glucose 12 mmol/L)
 * could only answer by converting in their head.
 */
import { useState, type ReactNode } from 'react';
import UnitSelect, { useAnalyteUnit } from '../../../components/common/UnitSelect';
import { convertText, type AnalyteId } from '../../../utils/units/analytes';
import { calculateLRINEC, lrinecPoints, lrinecCriteria, type LRINECUnits } from '../services/scoringService';
import { LRINEC_SCORE_PARAMS } from '../data/stiProtocolData';
import type { LRINECScore } from '../types';

export type LRINECItem = 'crp' | 'wbc' | 'hemoglobin' | 'sodium' | 'creatinine' | 'glucose';
const ITEMS: LRINECItem[] = ['crp', 'wbc', 'hemoglobin', 'sodium', 'creatinine', 'glucose'];

const LABEL: Record<LRINECItem, string> = {
  crp: 'C-reactive protein', wbc: 'White cell count', hemoglobin: 'Haemoglobin',
  sodium: 'Sodium', creatinine: 'Creatinine', glucose: 'Glucose',
};
/** Results whose number is the same whatever the unit is called. */
const FIXED_UNIT: Partial<Record<LRINECItem, string>> = { wbc: '×10⁹/L (= ×10³/µL)', sodium: 'mmol/L (= mEq/L)' };

const num = (t: string): number | null => {
  const s = t.trim();
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? parseFloat(s) : null;
};

/**
 * The score from typed text and units: null until all six are numbers.
 * Pure, for tests: the default units give exactly calculateLRINEC(values).
 */
export function lrinecFromText(text: Record<LRINECItem, string>, units: LRINECUnits): LRINECScore | null {
  const v = Object.fromEntries(ITEMS.map(k => [k, num(text[k] ?? '')])) as Record<LRINECItem, number | null>;
  if (ITEMS.some(k => v[k] == null)) return null;
  return calculateLRINEC(v as Record<LRINECItem, number>, units);
}

export default function LRINECCalculator() {
  const [text, setText] = useState<Record<LRINECItem, string>>({ crp: '', wbc: '', hemoglobin: '', sodium: '', creatinine: '', glucose: '' });
  const [crpUnit, setCrpUnit] = useAnalyteUnit('crp');
  const [hbUnit, setHbUnit] = useAnalyteUnit('hb');
  const [crUnit, setCrUnit] = useAnalyteUnit('creatinine');
  const [gluUnit, setGluUnit] = useAnalyteUnit('glucose');
  const units: LRINECUnits = { crp: crpUnit, hemoglobin: hbUnit, creatinine: crUnit, glucose: gluUnit };
  // Switching a unit moves the number already typed, so it keeps its meaning (as every unit box does).
  const pick = (k: LRINECItem, analyte: AnalyteId, unit: string, set: (u: string) => void) => (
    <UnitSelect analyte={analyte} value={unit} data-testid={`lrinec-unit-${k}`}
      onChange={u => { setText(t => ({ ...t, [k]: convertText(analyte, t[k], unit, u) })); set(u); }} />
  );
  const picker: Partial<Record<LRINECItem, ReactNode>> = {
    crp: pick('crp', 'crp', crpUnit, setCrpUnit),
    hemoglobin: pick('hemoglobin', 'hb', hbUnit, setHbUnit),
    creatinine: pick('creatinine', 'creatinine', crUnit, setCrUnit),
    glucose: pick('glucose', 'glucose', gluUnit, setGluUnit),
  };

  const result = lrinecFromText(text, units);
  const entered = ITEMS.filter(k => num(text[k]) != null);
  const partial = entered.reduce((s, k) => s + lrinecPoints(k, num(text[k])!, units[k as keyof LRINECUnits]), 0);

  const risk = result?.riskCategory === 'high'
    ? { level: 'High', color: 'text-red-600 bg-red-50 border-red-200', desc: '> 75% probability of NSTI — EMERGENT SURGICAL EXPLORATION' }
    : result?.riskCategory === 'moderate'
      ? { level: 'Moderate', color: 'text-yellow-600 bg-yellow-50 border-yellow-200', desc: '50-75% probability — Surgical consultation, consider imaging' }
      : result
        ? { level: 'Low', color: 'text-green-600 bg-green-50 border-green-200', desc: '< 50% probability — but a low score does NOT exclude NSTI; hard signs decide' }
        : null;

  return (
    <div className="space-y-3">
      {ITEMS.map((k, i) => {
        const v = num(text[k]);
        const pts = v == null ? null : lrinecPoints(k, v, units[k as keyof LRINECUnits]);
        return (
          <div key={k} className="border border-gray-200 rounded-lg p-3">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={`lrinec-${k}`} className="font-medium text-sm min-w-[9rem]">{LABEL[k]}</label>
              <input
                id={`lrinec-${k}`} data-testid={`lrinec-${k}`} type="number" inputMode="decimal" step="any"
                value={text[k]} onChange={e => setText(t => ({ ...t, [k]: e.target.value }))}
                className="w-28 border border-gray-300 rounded-md px-2 py-1 text-sm"
              />
              {picker[k] ?? <span className="text-xs text-gray-500">{FIXED_UNIT[k]}</span>}
              {pts != null && (
                <span className={`ml-auto px-2 py-0.5 rounded text-xs font-semibold ${pts ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>
                  {pts} pts
                </span>
              )}
            </div>
            <p className="text-xs text-gray-500 mt-1">{lrinecCriteria(k, units[k as keyof LRINECUnits])}</p>
            {LRINEC_SCORE_PARAMS[i]?.rationale && <p className="text-xs text-gray-400 mt-0.5">{LRINEC_SCORE_PARAMS[i].rationale}</p>}
          </div>
        );
      })}

      {result && risk ? (
        <div className={`border-2 rounded-lg p-4 ${risk.color}`} data-testid="lrinec-total">
          <div className="flex items-center justify-between mb-2">
            <span className="text-2xl font-bold">LRINEC Score: {result.totalScore}/13</span>
            <span className="text-lg font-semibold">{risk.level} Risk</span>
          </div>
          <p className="text-sm">{risk.desc}</p>
        </div>
      ) : (
        <div className="border-2 border-gray-200 rounded-lg p-4 text-sm text-gray-600" data-testid="lrinec-total">
          {entered.length ? `${partial} points from ${entered.length} of 6 results — enter all six for the score.` : 'Enter the six results to calculate the score.'}
        </div>
      )}
    </div>
  );
}
