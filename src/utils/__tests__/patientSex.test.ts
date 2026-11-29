import { describe, it, expect } from 'vitest';
import { sexFromRecord } from '../patientSex';

describe('sexFromRecord: every spelling on a record is read', () => {
  it('reads the registration values and older spellings', () => {
    for (const v of ['female', 'Female', 'FEMALE', 'F', 'f', ' female ']) expect(sexFromRecord({ gender: v })).toBe('Female');
    for (const v of ['male', 'Male', 'MALE', 'M', 'm']) expect(sexFromRecord({ gender: v })).toBe('Male');
  });
  it('falls back to a sex field, and says nothing when nothing is recorded', () => {
    expect(sexFromRecord({ sex: 'F' })).toBe('Female');
    expect(sexFromRecord({ gender: '' })).toBeNull();
    expect(sexFromRecord({ gender: 'unknown' })).toBeNull();
    expect(sexFromRecord(null)).toBeNull();
  });
});
