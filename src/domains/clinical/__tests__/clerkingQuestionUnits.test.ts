import { describe, expect, it } from 'vitest';
import { analyteForQuestion, storedFromTyped, storedShownIn } from '../clerking/questionUnits';
import { VITALS } from '../clerking/examination';
import { FU } from '../clerkingPlan/conditions/kit';

describe('clerking number questions: which get a unit picker', () => {
  it('maps plain analyte labels with one of the analyte units', () => {
    expect(analyteForQuestion('Creatinine', 'µmol/L')).toBe('creatinine');
    expect(analyteForQuestion('Baseline creatinine (last 3 months)', 'µmol/L')).toBe('creatinine');
    expect(analyteForQuestion('Total serum (or transcutaneous) bilirubin', 'µmol/L')).toBe('bilirubin');
    expect(analyteForQuestion('Glucose', 'mmol/L')).toBe('glucose');
    expect(analyteForQuestion('Capillary glucose', 'mmol/L')).toBe('glucose');
    expect(analyteForQuestion('Haemoglobin', 'g/dL')).toBe('hb');
    expect(analyteForQuestion('Haemoglobin (if known)', 'g/dL')).toBe('hb');
    expect(analyteForQuestion('Albumin', 'g/L')).toBe('albumin');
    expect(analyteForQuestion('Blood urea (if known)', 'mmol/L')).toBe('urea');
    expect(analyteForQuestion('Lactate', 'mmol/L')).toBe('lactate');
    expect(analyteForQuestion('Adjusted calcium', 'mmol/L')).toBe('calcium');
    expect(analyteForQuestion('Birth weight', 'kg')).toBe('weight');
    expect(analyteForQuestion('Height / length', 'cm')).toBe('height');
    expect(analyteForQuestion('Temperature', '°C')).toBe('temperature');
  });

  it('leaves everything else on its single unit', () => {
    expect(analyteForQuestion('Synovial white cell count', 'cells/µL')).toBeUndefined();
    expect(analyteForQuestion('Creatinine clearance', 'mL/min')).toBeUndefined();
    expect(analyteForQuestion('Urine protein:creatinine ratio (30 or more significant)', 'mg/mmol')).toBeUndefined();
    expect(analyteForQuestion('HbA1c', 'mmol/mol')).toBeUndefined();
    expect(analyteForQuestion('HbS percentage (if exchange done)', '%')).toBeUndefined();
    expect(analyteForQuestion('Carboxyhaemoglobin (blood gas), if measured', '%')).toBeUndefined();
    expect(analyteForQuestion('Serum osmolality (measured or 2Na + glucose + urea)', 'mOsm/kg')).toBeUndefined();
    expect(analyteForQuestion('Keloid height', 'mm')).toBeUndefined();
    expect(analyteForQuestion('Symphysis–fundal height', 'cm')).toBeUndefined();
    expect(analyteForQuestion('Grip strength', 'kg')).toBeUndefined();
    expect(analyteForQuestion('Sodium', 'mmol/L')).toBeUndefined();
    expect(analyteForQuestion('Creatinine', undefined)).toBeUndefined();
  });

  it('the clerking vitals: temperature, weight, height and the random glucose get one; the rest do not', () => {
    const mapped = VITALS.filter(v => analyteForQuestion(v.label, v.unit)).map(v => v.id);
    expect(mapped).toEqual(['temperature', 'weight', 'height', 'glucose']);
  });

  it('follow-up measures with an analyte unit get one', () => {
    expect(analyteForQuestion(FU.weight.label, FU.weight.unit)).toBe('weight');
    expect(analyteForQuestion(FU.temperature.label, FU.temperature.unit)).toBe('temperature');
  });
});

describe('clerking number questions: what is stored', () => {
  it('typed in the stored unit: exactly Number(text), as the old box stored', () => {
    for (const t of ['112', '0.9', '37.5', '68.25', '5']) {
      expect(storedFromTyped('creatinine', t, 'µmol/L', 'µmol/L')).toBe(Number(t));
      expect(storedFromTyped('temperature', t, '°C', '°C')).toBe(Number(t));
      expect(storedFromTyped('weight', t, 'kg', 'kg')).toBe(Number(t));
      expect(storedFromTyped('glucose', t, 'mmol/L', 'mmol/L')).toBe(Number(t));
    }
    expect(storedFromTyped('creatinine', '', 'µmol/L', 'µmol/L')).toBeUndefined();
    // The fixed label may spell the unit "umol/L": still the stored unit.
    expect(storedFromTyped('creatinine', '112', 'µmol/L', 'umol/L')).toBe(112);
  });

  it('typed in another unit: the same value in the stored unit', () => {
    expect(storedFromTyped('creatinine', '1.6', 'mg/dL', 'µmol/L')).toBe(141.4); // 1.6 × 88.4 = 141.44
    expect(storedFromTyped('glucose', '180', 'mg/dL', 'mmol/L')).toBe(9.99); // 180 / 18.016
    expect(storedFromTyped('glucose', '90', 'mg/dL', 'mmol/L')).toBe(5);
    expect(storedFromTyped('bilirubin', '1.2', 'mg/dL', 'µmol/L')).toBe(20.5); // 20.52
    expect(storedFromTyped('hb', '105', 'g/L', 'g/dL')).toBe(10.5);
    expect(storedFromTyped('albumin', '3.2', 'g/dL', 'g/L')).toBe(32);
    expect(storedFromTyped('urea', '14', 'BUN mg/dL', 'mmol/L')).toBe(5); // 14 / 2.8014 = 4.998
    expect(storedFromTyped('weight', '150', 'lb', 'kg')).toBe(68.04);
    expect(storedFromTyped('height', '65', 'in', 'cm')).toBe(165.1);
    expect(storedFromTyped('temperature', '100.4', '°F', '°C')).toBe(38);
    expect(storedFromTyped('temperature', '98.6', '°F', '°C')).toBe(37);
  });

  it('a stored answer is shown in the chosen unit, and unchanged in its own unit', () => {
    expect(storedShownIn('creatinine', 141, 'µmol/L', 'µmol/L')).toBe('141');
    expect(storedShownIn('creatinine', 141, 'µmol/L', 'mg/dL')).toBe('1.6');
    expect(storedShownIn('temperature', 38, '°C', '°F')).toBe('100.4');
    expect(storedShownIn('weight', undefined, 'kg', 'lb')).toBe('');
    // A stored answer that is not a plain number is never reinterpreted.
    expect(storedShownIn('glucose', 'HI', 'mmol/L', 'mg/dL')).toBe('HI');
  });
});
