/**
 * The selectable-units table: exact factors, round trips, the remembered
 * choice, and the parsed-report rules reading the same factors.
 */
import { describe, expect, it } from 'vitest';
import {
  ANALYTE_UNITS, convertText, convertUnit, differsInUnit, formatIn, fromCanonical, preferredUnit, readUnitPrefs,
  setPreferredUnit, toCanonical, unitDef, unitsOf, type AnalyteId,
} from '../units';
import { UNIT_RULES, toCanonical as ruleToCanonical } from '../../domains/clinician-assistant/services/engine/units';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('factors', () => {
  const cases: Array<[AnalyteId, number, string, number]> = [
    ['urea', 5, 'BUN mg/dL', 14.007],
    ['urea', 5, 'mg/dL', 30.03],
    ['creatinine', 88.4, 'mg/dL', 1],
    ['glucose', 5, 'mg/dL', 90.08],
    ['hb', 12.5, 'g/L', 125],
    ['albumin', 40, 'g/dL', 4],
    ['totalProtein', 70, 'g/dL', 7],
    ['bilirubin', 17.1, 'mg/dL', 1],
    ['calcium', 2.5, 'mg/dL', 10.02],
    ['calcium', 2.5, 'mEq/L', 5],
    ['magnesium', 1, 'mg/dL', 2.431],
    ['phosphate', 1, 'mg/dL', 3.097],
    ['uricAcid', 59.48, 'mg/dL', 1],
    ['cholesterol', 5, 'mg/dL', 193.35],
    ['triglyceride', 1, 'mg/dL', 88.57],
    ['lactate', 2, 'mg/dL', 18.016],
    ['weight', 0.45359237, 'lb', 1],
    ['height', 2.54, 'in', 1],
    ['temperature', 37, '°F', 98.6],
    ['temperature', 100, '°F', 212],
  ];
  it.each(cases)('%s %s canonical = %s %s', (a, canonical, unit, expected) => {
    expect(fromCanonical(a, canonical, unit)).toBeCloseTo(expected, 6);
    expect(toCanonical(a, expected, unit)).toBeCloseTo(canonical, 6);
  });

  it('BUN and urea mg/dL are different numbers for the same blood (ratio 2.14)', () => {
    expect(convertUnit('urea', 30.03, 'mg/dL', 'BUN mg/dL')).toBeCloseTo(14.007, 3);
  });

  it('every unit round-trips through the canonical unit', () => {
    for (const a of Object.keys(ANALYTE_UNITS) as AnalyteId[]) {
      for (const u of unitsOf(a)) {
        for (const v of [0.37, 1, 7.25, 123.4]) {
          expect(fromCanonical(a, toCanonical(a, v, u), u)).toBeCloseTo(v, 9);
          for (const w of unitsOf(a)) expect(convertUnit(a, convertUnit(a, v, u, w), w, u)).toBeCloseTo(v, 9);
        }
      }
    }
  });

  it('the canonical unit is the first unit and converts as the identity', () => {
    for (const a of Object.keys(ANALYTE_UNITS) as AnalyteId[]) {
      expect(unitsOf(a)[0]).toBe(ANALYTE_UNITS[a].canonical);
      expect(convertUnit(a, 3.14159, ANALYTE_UNITS[a].canonical, ANALYTE_UNITS[a].canonical)).toBe(3.14159);
    }
  });

  it('matches units leniently and rejects units of other analytes', () => {
    expect(unitDef('creatinine', 'umol/l')?.id).toBe('µmol/L');
    expect(unitDef('creatinine', 'μmol/L')?.id).toBe('µmol/L'); // Greek mu
    expect(unitDef('urea', 'bun mg/dl')?.id).toBe('BUN mg/dL');
    expect(unitDef('creatinine', 'g/L')).toBeUndefined();
    expect(() => toCanonical('creatinine', 1, 'g/L')).toThrow();
  });
});

describe('text helpers', () => {
  it('convertText moves a typed number to the new unit at its decimals, leaving other text alone', () => {
    expect(convertText('creatinine', '1.2', 'mg/dL', 'µmol/L')).toBe('106');
    expect(convertText('creatinine', '106', 'µmol/L', 'mg/dL')).toBe('1.2');
    expect(convertText('urea', '5', 'mmol/L', 'BUN mg/dL')).toBe('14');
    expect(convertText('creatinine', '<20', 'µmol/L', 'mg/dL')).toBe('<20');
    expect(convertText('creatinine', '', 'µmol/L', 'mg/dL')).toBe('');
  });

  it('formatIn shows a canonical value in a unit', () => {
    expect(formatIn('hb', 11.23, 'g/dL')).toBe('11.2');
    expect(formatIn('hb', 11.23, 'g/L')).toBe('112');
    expect(formatIn('urea', 5, 'BUN mg/dL')).toBe('14');
  });

  it('differsInUnit: different only beyond the unit\'s rounding', () => {
    expect(differsInUnit('urea', toCanonical('urea', 14, 'BUN mg/dL'), 5, 'BUN mg/dL')).toBe(false);
    expect(differsInUnit('urea', toCanonical('urea', 20, 'BUN mg/dL'), 5, 'BUN mg/dL')).toBe(true);
    expect(differsInUnit('hb', 11.24, 11.2, 'g/dL')).toBe(false);
    expect(differsInUnit('hb', 11.3, 11.2, 'g/dL')).toBe(true);
  });
});

describe('remembered unit per analyte', () => {
  it('defaults to the SI (canonical) unit and remembers a choice', () => {
    const s = new MemoryStorage();
    expect(preferredUnit('creatinine', s)).toBe('µmol/L');
    expect(preferredUnit('urea', s)).toBe('mmol/L');
    expect(preferredUnit('glucose', s)).toBe('mmol/L');
    setPreferredUnit('creatinine', 'mg/dL', s);
    expect(preferredUnit('creatinine', s)).toBe('mg/dL');
    expect(preferredUnit('urea', s)).toBe('mmol/L');
    expect(readUnitPrefs(s)).toEqual({ creatinine: 'mg/dL' });
  });

  it('ignores a remembered unit that is not offered, and a broken store', () => {
    const s = new MemoryStorage();
    s.setItem('carebridge.unitPrefs.v1', JSON.stringify({ creatinine: 'furlongs' }));
    expect(preferredUnit('creatinine', s)).toBe('µmol/L');
    s.setItem('carebridge.unitPrefs.v1', '{not json');
    expect(preferredUnit('creatinine', s)).toBe('µmol/L');
    setPreferredUnit('creatinine', 'furlongs', s);
    expect(preferredUnit('creatinine', s)).toBe('µmol/L');
  });
});

describe('parsed reports use the same factors (engine UNIT_RULES)', () => {
  it('urea, BUN and creatinine', () => {
    expect(ruleToCanonical('urea', 14.007, 'BUN mg/dL').value).toBeCloseTo(5, 3);
    expect(ruleToCanonical('urea', 30.03, 'mg/dL').value).toBeCloseTo(5, 3);
    expect(ruleToCanonical('bun', 14.007, 'mg/dL').value).toBeCloseTo(5, 3);
    expect(ruleToCanonical('creatinine', 1, 'mg/dL').value).toBe(88.4);
  });
  it('uric acid has its own factor (not creatinine\'s)', () => {
    expect(ruleToCanonical('uricAcid', 6, 'mg/dL').value).toBeCloseTo(356.88, 2);
  });
  it('the shared factors and the rule table agree', () => {
    const pairs: Array<[string, AnalyteId]> = [['glucose', 'glucose'], ['calcium', 'calcium'], ['magnesium', 'magnesium'], ['phosphate', 'phosphate'], ['lactate', 'lactate'], ['cholesterol', 'cholesterol'], ['triglyceride', 'triglyceride']];
    for (const [rule, a] of pairs) expect(UNIT_RULES[rule].convert['mg/dl']).toBeCloseTo(toCanonical(a, 1, 'mg/dL'), 12);
    expect(UNIT_RULES.bilirubinTotal.convert['mg/dl']).toBe(toCanonical('bilirubin', 1, 'mg/dL'));
  });
});
