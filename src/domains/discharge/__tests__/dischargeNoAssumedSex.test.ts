/**
 * Discharge investigations never read a blank sex as male (owner, 30 Dec 2026):
 * a sex-specific range is graded against the range covering both sexes, and the
 * picker names the results that need the sex. Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation } from '../../../types';
import { admissionInvestigations, flagForResult, namesNeedingSex, resultNeedsSex } from '../utils/dischargeInvestigations';

const at = '2026-12-02T09:00:00Z';
const fbc = (results: Investigation['results']): Investigation => ({
  id: 'fbc-x', patientId: 'p-test', hospitalId: 'h1', type: 'full_blood_count', category: 'haematology', name: 'Full blood count',
  priority: 'routine', status: 'completed', requestedBy: 'u1', requestedAt: new Date(at), completedAt: new Date(at), results,
  createdAt: new Date(at), updatedAt: new Date(at),
} as Investigation);
const win = { from: '2026-12-01T08:00:00Z', to: '2026-12-06T18:00:00Z' };

describe('discharge investigations with no recorded sex', () => {
  it('an Hb of 12.5 is low for a man but not flagged when the sex is blank (never the male range)', () => {
    const r = { parameterName: 'Haemoglobin', value: '12.5', unit: 'g/dL' };
    expect(flagForResult(r, 'male')).toBe('low');
    expect(flagForResult(r, '')).toBe('normal');
    expect(flagForResult(r, undefined)).toBe('normal');
    expect(flagForResult(r, 'other')).toBe('normal');
  });

  it('a value abnormal for both sexes is still flagged', () => {
    expect(flagForResult({ parameterName: 'Haemoglobin', value: '9.0', unit: 'g/dL' }, null)).toBe('low');
  });

  it('marks the sex-dependent results and lists their names for the note', () => {
    const list = admissionInvestigations([fbc([
      { parameterName: 'Haemoglobin', value: '12.5', unit: 'g/dL' },
      { parameterName: 'Potassium', value: '4.1', unit: 'mmol/L' },
    ])], [], { ...win, sex: null });
    const hb = list[0].results.find(r => r.name === 'Haemoglobin')!;
    const k = list[0].results.find(r => r.name === 'Potassium')!;
    expect(hb.needsSex).toBe(true);
    expect(k.needsSex).toBeUndefined();
    expect(namesNeedingSex(list)).toEqual(['Haemoglobin']);
  });

  it('nothing needs the sex once it is recorded, or when the record gives its own flag', () => {
    expect(resultNeedsSex({ parameterName: 'Haemoglobin', value: '12.5', unit: 'g/dL' }, 'female')).toBe(false);
    expect(resultNeedsSex({ parameterName: 'Haemoglobin', value: '12.5', unit: 'g/dL', flag: 'L' }, '')).toBe(false);
    const list = admissionInvestigations([fbc([{ parameterName: 'Haemoglobin', value: '12.5', unit: 'g/dL' }])], [], { ...win, sex: 'male' });
    expect(namesNeedingSex(list)).toEqual([]);
  });
});
