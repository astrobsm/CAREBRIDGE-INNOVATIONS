/**
 * Every calculator given a unit selector: in its own (old) unit it gives
 * exactly the result it gave before (the input reaches the formula unchanged);
 * in another unit, the same patient gives the same answer. Fictional data.
 */
import { describe, expect, it } from 'vitest';
import { convertUnit, textInUnit, toCanonical, ANALYTE_UNITS } from '../units';
import { computeGfr } from '../../domains/calculators/engine/hub/gfr';
import { computeBurns, EMPTY_BODY_PARTS, type BurnsInput } from '../../domains/calculators/engine/hub/burns';
import { parseBnfInputs } from '../../domains/calculators/engine/hub/bnf';
import { acidBase, egfrCkdEpi, woundHealingMealPlan } from '../../domains/clinician-assistant/services/clinicalCalculators';
import { sickleCrisisPlan } from '../../domains/clinician-assistant/services/calculators';
import { calculateEGFR } from '../../services/investigationRequestService';
import { LAB_ANALYTE, LAB_META } from '../../domains/surgery/fitness/context';

const num = (s: string) => (s.trim() === '' ? null : Number(s));

describe('textInUnit: the same text in the same unit', () => {
  it('returns the typed text untouched, so the old input reaches the formula', () => {
    for (const t of ['70', '70.0', '1.20', '', ' 5 ', 'abc', '-3']) {
      expect(textInUnit('weight', t, 'kg', 'kg')).toBe(t);
      expect(textInUnit('creatinine', t, 'mg/dL', 'mg/dL')).toBe(t);
    }
  });
});

describe('Hub GFR (creatinine µmol/L | mg/dL; weight kg | lb)', () => {
  const input = { creatinine: '1.2', creatinineUnit: 'mg/dL' as const, age: '54', gender: 'female' as const, weight: '68' };
  it('kg: identical to before', () => {
    expect(computeGfr({ ...input, weight: textInUnit('weight', '68', 'kg', 'kg') })).toEqual(computeGfr(input));
  });
  it('lb: the same patient, the same eGFR and Cockcroft-Gault', () => {
    const lb = String(convertUnit('weight', 68, 'kg', 'lb'));
    const a = computeGfr(input).result!;
    const b = computeGfr({ ...input, weight: textInUnit('weight', lb, 'lb', 'kg') }).result!;
    expect(b.gfrCKDEPI).toBe(a.gfrCKDEPI);
    expect(b.gfrCockcroftGault).toBeCloseTo(a.gfrCockcroftGault!, 6);
  });
  it('creatinine in µmol/L gives the eGFR of the same value in mg/dL', () => {
    const umol = computeGfr({ ...input, creatinine: String(1.2 * 88.4), creatinineUnit: 'umol/L' }).result!;
    expect(umol.gfrCKDEPI).toBe(computeGfr(input).result!.gfrCKDEPI);
  });
});

describe('Bedside eGFR panel', () => {
  it('µmol/L: the typed value as is; mg/dL: × 88.4 as before', () => {
    const base = { ageYears: 61, sex: 'male' as const };
    expect(egfrCkdEpi({ ...base, creatinineUmolL: convertUnit('creatinine', 112, 'µmol/L', 'µmol/L') })).toEqual(egfrCkdEpi({ ...base, creatinineUmolL: 112 }));
    expect(egfrCkdEpi({ ...base, creatinineUmolL: convertUnit('creatinine', 1.3, 'mg/dL', 'µmol/L') })).toEqual(egfrCkdEpi({ ...base, creatinineUmolL: 1.3 * 88.4 }));
  });
});

describe('Burns fluids (hub; weight kg | lb)', () => {
  const base: BurnsInput = {
    weight: '70', age: '35', isChild: false, timeSinceBurn: '2', burnDepth: 'partial', inhalationInjury: false, gender: 'male',
    bodyParts: { ...EMPTY_BODY_PARTS, chestAbdomen: 18, rightArm: 9 },
  };
  it('kg: identical to before', () => {
    expect(computeBurns({ ...base, weight: textInUnit('weight', '70', 'kg', 'kg') })).toEqual(computeBurns(base));
  });
  it('lb: the same fluids for the same patient', () => {
    const r = computeBurns({ ...base, weight: textInUnit('weight', String(70 / 0.45359237), 'lb', 'kg') });
    const k = computeBurns(base);
    if ('errors' in r || 'errors' in k) throw new Error('unexpected errors');
    expect(r.result.parklandTotal).toBeCloseTo(k.result.parklandTotal, 6);
    expect(r.result.hourlyRateFirst8).toBeCloseTo(k.result.hourlyRateFirst8, 6);
  });
});

describe('BNF dosing (hub; weight kg | lb)', () => {
  it('kg: identical; lb: the same kg', () => {
    expect(parseBnfInputs({ gfr: '45', weight: textInUnit('weight', '62.5', 'kg', 'kg') })).toEqual(parseBnfInputs({ gfr: '45', weight: '62.5' }));
    expect(parseBnfInputs({ gfr: '45', weight: textInUnit('weight', '110', 'lb', 'kg') }).weightKg).toBeCloseTo(49.895, 3);
  });
});

describe('Acid-base and wound meal plan (albumin g/L | g/dL)', () => {
  const ab = (albumin: string) => acidBase({ ph: 7.28, paco2: 4.1, paco2Unit: 'kPa', hco3: 14, sodium: 138, chloride: 104, albumin: num(albumin) });
  it('g/dL: identical to before; g/L: the same corrected gap', () => {
    expect(ab(textInUnit('albumin', '2.5', 'g/dL', 'g/dL'))).toEqual(ab('2.5'));
    expect(ab(textInUnit('albumin', '25', 'g/L', 'g/dL')).correctedAnionGap).toBeCloseTo(ab('2.5').correctedAnionGap!, 9);
  });
  it('wound meal plan', () => {
    const plan = (albumin: string) => woundHealingMealPlan({ weightKg: 60, severity: 'moderate', albuminGdL: num(albumin) });
    expect(plan(textInUnit('albumin', '2.8', 'g/dL', 'g/dL'))).toEqual(plan('2.8'));
    expect(plan(textInUnit('albumin', '28', 'g/L', 'g/dL'))).toEqual(plan('2.8'));
  });
});

describe('Sickle cell crisis (Hb g/dL | g/L)', () => {
  const plan = (hb: string, baseline: string) => sickleCrisisPlan({ weightKg: 50, painScore: 8, haemoglobinGdL: num(hb), baselineHbGdL: num(baseline), spo2: 93, temperatureC: 38.4 });
  it('g/dL: identical; g/L: the same plan', () => {
    expect(plan(textInUnit('hb', '6.1', 'g/dL', 'g/dL'), textInUnit('hb', '8.2', 'g/dL', 'g/dL'))).toEqual(plan('6.1', '8.2'));
    expect(plan(textInUnit('hb', '61', 'g/L', 'g/dL'), textInUnit('hb', '82', 'g/L', 'g/dL'))).toEqual(plan('6.1', '8.2'));
  });
});

describe('Limb salvage renal (stored in mg/dL / BUN mg/dL, as before)', () => {
  it('a creatinine typed in µmol/L is stored and used as the same mg/dL', () => {
    const stored = convertUnit('creatinine', 106.08, 'µmol/L', 'mg/dL');
    expect(stored).toBeCloseTo(1.2, 9);
    expect(calculateEGFR(stored, 58, 'male')).toBe(calculateEGFR(1.2, 58, 'male'));
    expect(convertUnit('urea', 5, 'mmol/L', 'BUN mg/dL')).toBeCloseTo(14.007, 3);
  });
});

describe('Pre-op fitness sheet results', () => {
  it('every result with a selector is stored in its sheet unit, which is the analyte\'s canonical unit', () => {
    for (const [k, a] of Object.entries(LAB_ANALYTE)) {
      expect(ANALYTE_UNITS[a!].canonical, k).toBe(LAB_META[k as keyof typeof LAB_META].unit);
    }
    expect(toCanonical('cholesterol', 193.35, 'mg/dL')).toBeCloseTo(5, 6);
  });
});
