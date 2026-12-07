/**
 * Hub acid-base and hub sickle cell: albumin takes the unit picked beside the
 * box instead of guessing g/L from "a value above 10". Old callers (no unit)
 * keep the guess; in either unit the same patient gives the same result.
 * Bedside sepsis and sickle: temperature and lactate typed in any unit reach
 * the formula in °C and mmol/L. Fictional values.
 */
import { describe, expect, it } from 'vitest';
import { computeAcidBase, type AcidBaseHubInput } from '../../engine/hub/acidBase';
import { computeSickle, type SickleHubInput } from '../../engine/hub/sickleCell';
import { assessSepsis, sickleCrisisPlan } from '../../../clinician-assistant/services/calculators';
import { convertUnit, textInUnit } from '../../../../utils/units/analytes';

const ab: AcidBaseHubInput = { ph: '7.21', pco2: '24', pco2Unit: 'mmHg', hco3: '9', sodium: '138', chloride: '100', albumin: '' };

describe('hub acid-base albumin', () => {
  it('g/L (the default) gives exactly the old result for an SI value', () => {
    const old = computeAcidBase({ ...ab, albumin: '28' });          // old guess: 28 > 10 → g/L
    const now = computeAcidBase({ ...ab, albumin: '28', albuminUnit: 'g/L' });
    expect(now).toEqual(old);
    expect(now.result!.albuminGdL).toBe(2.8);
  });
  it('g/dL gives exactly the old result for a conventional value', () => {
    expect(computeAcidBase({ ...ab, albumin: '2.8', albuminUnit: 'g/dL' })).toEqual(computeAcidBase({ ...ab, albumin: '2.8' }));
  });
  it('the same albumin in either unit gives the same corrected gap', () => {
    const a = computeAcidBase({ ...ab, albumin: '28', albuminUnit: 'g/L' }).result!;
    const b = computeAcidBase({ ...ab, albumin: '2.8', albuminUnit: 'g/dL' }).result!;
    expect(a.correctedAnionGap).toBeCloseTo(b.correctedAnionGap!, 10);
    expect(a.anionGap).toBe(29);
    expect(a.correctedAnionGap).toBeCloseTo(29 + 2.5 * (4 - 2.8), 10);
  });
  it('no more guessing: 8 g/dL is refused (it was silently read as 8 g/dL), 3.5 g/L is refused (unit slip)', () => {
    expect(computeAcidBase({ ...ab, albumin: '8', albuminUnit: 'g/dL' }).errors![0]).toMatch(/0\.5 and 6 g\/dL — check the unit/);
    expect(computeAcidBase({ ...ab, albumin: '3.5', albuminUnit: 'g/L' }).errors![0]).toMatch(/5 and 60 g\/L — check the unit/);
  });
  it('blank albumin is still optional', () => {
    expect(computeAcidBase({ ...ab, albuminUnit: 'g/L' })).toEqual(computeAcidBase(ab));
  });
});

const sc: SickleHubInput = {
  weight: '60', age: '24', hbLevel: '7.5', hbS: '', reticulocyteCount: '', crisisType: 'vaso-occlusive', painScore: 7,
  hasFever: false, hasACS: false, hasStroke: false, hasPriapism: false, hasSplenic: false, hasAplastic: false,
  onHydroxyurea: false, currentHUDose: '', transfusionHistory: 'none',
  wound: { hasWound: true, woundType: 'leg_ulcer', woundLocation: 'medial_malleolus', woundDuration: '16', woundSize: '12', currentTreatment: '', zincLevel: '', albuminLevel: '28', nutritionStatus: 'adequate' },
};

describe('hub sickle cell', () => {
  it('albumin: g/L and g/dL give the old result and each other', () => {
    const old = computeSickle(sc).result!;
    const gL = computeSickle({ ...sc, wound: { ...sc.wound, albuminUnit: 'g/L' } }).result!;
    const gdL = computeSickle({ ...sc, wound: { ...sc.wound, albuminLevel: '2.8', albuminUnit: 'g/dL' } }).result!;
    expect(gL.woundHealingRecommendations!).toEqual(old.woundHealingRecommendations!);
    expect(gdL.woundHealingRecommendations!).toEqual(old.woundHealingRecommendations!);
    expect(old.woundHealingRecommendations!.join('\n')).toMatch(/Serum albumin: 2\.8 g\/dL/);
  });
  it('albumin 8 in g/dL is no longer guessed to be g/L (not low → no hypoalbuminaemia line)', () => {
    const r = computeSickle({ ...sc, wound: { ...sc.wound, albuminLevel: '8', albuminUnit: 'g/dL' } }).result!;
    expect(r.woundHealingRecommendations!.join('\n')).not.toMatch(/Hypoalbuminemia/);
  });
  it('Hb typed in g/L reaches the engine as g/dL (the UI passes textInUnit)', () => {
    expect(textInUnit('hb', '7.5', 'g/dL', 'g/dL')).toBe('7.5'); // old unit: the typed text exactly
    const viaGL = computeSickle({ ...sc, hbLevel: textInUnit('hb', '75', 'g/L', 'g/dL') }).result!;
    const old = computeSickle(sc).result!;
    expect(viaGL.hb).toBe(old.hb);
    expect(viaGL.severity).toBe(old.severity);
  });
});

describe('bedside temperature and lactate', () => {
  const vit = { systolicBP: 85, diastolicBP: 50, heartRate: 120, respiratoryRate: 26, gcs: 14 };
  it('°C and mmol/L pass the typed text unchanged (old result exactly)', () => {
    expect(textInUnit('temperature', '38.6', '°C', '°C')).toBe('38.6');
    expect(textInUnit('lactate', '4.2', 'mmol/L', 'mmol/L')).toBe('4.2');
  });
  it('°F and mg/dL give the same sepsis assessment', () => {
    const si = assessSepsis({ ...vit, temperature: 38.6 }, { wbc: 18, lactate: 4.2 });
    const tF = Number(textInUnit('temperature', String(convertUnit('temperature', 38.6, '°C', '°F')), '°F', '°C'));
    const lMg = Number(textInUnit('lactate', String(convertUnit('lactate', 4.2, 'mmol/L', 'mg/dL')), 'mg/dL', 'mmol/L'));
    expect(tF).toBeCloseTo(38.6, 9);
    expect(lMg).toBeCloseTo(4.2, 9);
    expect(assessSepsis({ ...vit, temperature: tF }, { wbc: 18, lactate: lMg })).toEqual(si);
  });
  it('101.3 °F is 38.5 °C for the sickle plan', () => {
    const c = Number(textInUnit('temperature', '101.3', '°F', '°C'));
    expect(c).toBeCloseTo(38.5, 9);
    const base = { weightKg: 60, painScore: 7, haemoglobinGdL: 8, baselineHbGdL: 8, spo2: 96, chestSymptoms: false, priorStroke: false };
    expect(sickleCrisisPlan({ ...base, temperatureC: c })).toEqual(sickleCrisisPlan({ ...base, temperatureC: 38.5 }));
  });
});
