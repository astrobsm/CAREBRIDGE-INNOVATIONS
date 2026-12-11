import { describe, it, expect } from 'vitest';
import {
  orderFactsProblems,
  recordedBloodGroup,
  screeningLabel,
  splitBloodGroup,
  unreportedScreening,
  wardBedFromAdmission,
} from '../transfusionOrderFacts';

describe('transfusion order facts are recorded, never assumed', () => {
  it('an unrecorded blood group stays unknown instead of becoming O+', () => {
    expect(recordedBloodGroup(undefined)).toBe('');
    expect(recordedBloodGroup('')).toBe('');
    expect(recordedBloodGroup('unknown')).toBe('');
    expect(recordedBloodGroup('B+')).toBe('B+');
    expect(recordedBloodGroup(' ab- ')).toBe('AB-');
  });

  it('screening starts as not done, not negative', () => {
    const s = unreportedScreening();
    expect(Object.values(s)).toEqual(['not_done', 'not_done', 'not_done', 'not_done', 'not_done']);
    expect(Object.values(s)).not.toContain('negative');
  });

  it('ward and bed come from the admission, or stay empty', () => {
    expect(wardBedFromAdmission(undefined)).toBe('');
    expect(wardBedFromAdmission({ wardName: '  ', bedNumber: '3' })).toBe('');
    expect(wardBedFromAdmission({ wardName: 'Female surgical', bedNumber: '7' })).toBe('Female surgical, Bed 7');
    expect(wardBedFromAdmission({ wardName: 'Private room' })).toBe('Private room');
  });

  it('cannot create an order without a blood group and a ward', () => {
    const base = { bloodGroup: '' as const, screening: unreportedScreening(), wardBed: '', consentObtained: false };
    expect(orderFactsProblems(base)).toEqual(["Select the patient's blood group.", 'Enter the ward and bed.']);
    expect(orderFactsProblems({ ...base, bloodGroup: 'A-', wardBed: 'Ward 2, Bed 1' })).toEqual([]);
  });

  it('consent is not required to draft the order, and is not assumed either', () => {
    const d = { bloodGroup: 'O-' as const, screening: unreportedScreening(), wardBed: 'Ward 1', consentObtained: false };
    expect(orderFactsProblems(d)).toEqual([]);
    expect(d.consentObtained).toBe(false);
  });

  it('splits the group and Rh factor', () => {
    expect(splitBloodGroup('AB+')).toEqual({ group: 'AB', rh: 'positive' });
    expect(splitBloodGroup('O-')).toEqual({ group: 'O', rh: 'negative' });
  });

  it('prints screening results plainly', () => {
    expect(screeningLabel('not_done')).toBe('NOT DONE');
    expect(screeningLabel('negative')).toBe('NEGATIVE');
    expect(screeningLabel(undefined)).toBe('NOT DONE');
  });
});
