/**
 * UnitNumberField keeps each form's stored unit: typed text in the stored unit
 * reaches the form exactly as typed (so the form stores exactly what it did
 * before), and the other units arrive as the same stored value.
 * Fictional readings only.
 */
import { describe, expect, it } from 'vitest';
import { shownTextOf, storedTextOf } from '../UnitNumberInput';
import { GLUCOSE_MGDL_PER_MMOL, KG_PER_LB } from '../../../utils/units';

describe('typed text → the stored unit', () => {
  it('in the stored unit, the typed text is passed through unchanged (the old behaviour)', () => {
    for (const t of ['36.6', '36.', '', '70.25', '5,5', 'abc']) {
      expect(storedTextOf('temperature', t, '°C', '°C')).toBe(t);
      expect(storedTextOf('weight', t, 'kg', 'kg')).toBe(t);
      expect(storedTextOf('glucose', t, 'mmol/L', 'mmol/L')).toBe(t);
      expect(storedTextOf('glucose', t, 'mg/dL', 'mg/dL')).toBe(t);
    }
  });

  it('vitals / home care / substance use: °F → °C, lb → kg, in → cm', () => {
    expect(Number(storedTextOf('temperature', '98.6', '°F', '°C'))).toBe(37);
    expect(Number(storedTextOf('temperature', '100.4', '°F', '°C'))).toBe(38);
    expect(Number(storedTextOf('weight', '154', 'lb', 'kg'))).toBeCloseTo(154 * KG_PER_LB, 9);
    expect(Number(storedTextOf('height', '70', 'in', 'cm'))).toBe(177.8);
  });

  it('substance use / home care keep glucose in mmol/L: 90 mg/dL is the same as 4.995… mmol/L', () => {
    expect(Number(storedTextOf('glucose', '90', 'mg/dL', 'mmol/L'))).toBeCloseTo(90 / GLUCOSE_MGDL_PER_MMOL, 9);
  });

  it('the family health record keeps glucose in mg/dL: 5 mmol/L is stored as 90.08 mg/dL', () => {
    expect(storedTextOf('glucose', '5', 'mmol/L', 'mg/dL')).toBe('90.08');
    expect(storedTextOf('glucose', '90', 'mg/dL', 'mg/dL')).toBe('90');
  });

  it('either unit gives the same stored value (within float noise)', () => {
    const viaC = Number(storedTextOf('temperature', '38.5', '°C', '°C'));
    const viaF = Number(storedTextOf('temperature', '101.3', '°F', '°C'));
    expect(viaF).toBeCloseTo(viaC, 9);
    const viaKg = Number(storedTextOf('weight', '68.0388555', 'kg', 'kg'));
    const viaLb = Number(storedTextOf('weight', '150', 'lb', 'kg'));
    expect(viaLb).toBeCloseTo(viaKg, 6);
  });

  it('text that is not a plain number is left for the form to reject', () => {
    expect(storedTextOf('temperature', '98,6', '°F', '°C')).toBe('98,6');
  });
});

describe('a stored value shown in the chosen unit', () => {
  it('shows the stored value as it is in the stored unit, and converts for the others', () => {
    expect(shownTextOf('temperature', 37, '°C', '°C')).toBe('37');
    expect(shownTextOf('temperature', 37, '°F', '°C')).toBe('98.6');
    expect(shownTextOf('weight', '70', 'lb', 'kg')).toBe('154.3');
    expect(shownTextOf('glucose', '90', 'mmol/L', 'mg/dL')).toBe('5');
  });
  it('empty, null and NaN show as an empty box', () => {
    expect(shownTextOf('weight', null, 'lb', 'kg')).toBe('');
    expect(shownTextOf('weight', undefined, 'kg', 'kg')).toBe('');
    expect(shownTextOf('temperature', NaN, '°F', '°C')).toBe('');
    expect(shownTextOf('weight', '', 'lb', 'kg')).toBe('');
  });
});
