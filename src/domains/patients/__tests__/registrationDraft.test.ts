// The one record builder behind every registration form: the New Patient
// page, the patient selector's Quick Add and the wound monitor.
import { describe, it, expect } from 'vitest';
import { buildRegistrationDraft, type RegistrationInput } from '../services/registrationDraft';

const NOW = new Date(2026, 10, 29, 10, 0, 0);
const ctx = { id: 'p-1', now: NOW, hospitalName: 'St Mary' };

function build(input: RegistrationInput, c: Parameters<typeof buildRegistrationDraft>[1] = ctx) {
  const r = buildRegistrationDraft(input, c);
  if (!r.ok) throw new Error(r.error);
  return r.draft;
}

describe('buildRegistrationDraft', () => {
  it('requires the first and last name only', () => {
    expect(buildRegistrationDraft({ firstName: 'Ada', lastName: ' ' }, ctx)).toEqual({ ok: false, error: 'First name and last name are required' });
    expect(build({ firstName: ' Ada ', lastName: ' Obi ' })).toMatchObject({ firstName: 'Ada', lastName: 'Obi' });
  });

  it('never invents a date of birth', () => {
    const d = build({ firstName: 'Ada', lastName: 'Obi' });
    expect(d.dateOfBirth).toBeUndefined();
    expect(d.dobEstimated).toBeUndefined();
  });

  it('keeps an exact date of birth', () => {
    const d = build({ firstName: 'Ada', lastName: 'Obi', dobMode: 'dob', dateOfBirth: '15/03/1980' });
    expect(d.dateOfBirth).toEqual(new Date(Date.UTC(1980, 2, 15)));
    expect(d.dobEstimated).toBe(false);
  });

  it('turns an age into an estimated date of birth (1 July)', () => {
    const d = build({ firstName: 'Ada', lastName: 'Obi', dobMode: 'age', ageYears: '45' });
    expect(d.dateOfBirth).toEqual(new Date(Date.UTC(1981, 6, 1)));
    expect(d.dobEstimated).toBe(true);
  });

  it('refuses an invalid date of birth or age', () => {
    expect(buildRegistrationDraft({ firstName: 'A', lastName: 'B', dateOfBirth: '31/02/1990' }, ctx).ok).toBe(false);
    expect(buildRegistrationDraft({ firstName: 'A', lastName: 'B', dobMode: 'age', ageYears: 'x' }, ctx).ok).toBe(false);
  });

  it('leaves a blank number for the auto-number, keeps a typed one', () => {
    expect(build({ firstName: 'A', lastName: 'B' }).hospitalNumber).toBe('');
    expect(build({ firstName: 'A', lastName: 'B', folderNumber: '  ' }).hospitalNumber).toBe('');
    expect(build({ firstName: 'A', lastName: 'B', folderNumber: ' F/123 ' }).hospitalNumber).toBe('F/123');
  });

  it('guesses no sex, marital status or address; phone optional', () => {
    const d = build({ firstName: 'A', lastName: 'B', gender: '', maritalStatus: '' });
    expect(d.gender).toBeUndefined();
    expect(d.maritalStatus).toBeUndefined();
    expect(d.address).toBe('');
    expect(d.phone).toBe('');
    expect(build({ firstName: 'A', lastName: 'B', gender: 'female', phone: ' 0801 ' })).toMatchObject({ gender: 'female', phone: '0801' });
  });

  it('links the hospital, or stores none (never an empty id)', () => {
    expect(build({ firstName: 'A', lastName: 'B', hospitalId: 'h-1' })).toMatchObject({
      hospitalId: 'h-1', registeredHospitalId: 'h-1', hospitalName: 'St Mary', careType: 'hospital',
    });
    const none = build({ firstName: 'A', lastName: 'B', hospitalId: '' });
    expect(none.hospitalId).toBeUndefined();
    expect(none.registeredHospitalId).toBeUndefined();
    expect(none.hospitalName).toBeUndefined();
  });

  it('the three forms save the same record for the same answers', () => {
    // New Patient page: the whole form (blank optional fields).
    const slim = build({
      firstName: 'Ada', lastName: 'Obi', middleName: '', dobMode: 'age', dateOfBirth: '', ageYears: '45',
      gender: 'female', phone: '', email: '', address: '', folderNumber: '', nextOfKinName: '',
      nextOfKinPhone: '', maritalStatus: '', occupation: '', hospitalId: 'h-1',
    });
    // Patient selector Quick Add.
    const quick = build({
      firstName: 'Ada', lastName: 'Obi', gender: 'female', phone: '', address: '',
      dobMode: 'age', dateOfBirth: '', ageYears: '45', folderNumber: '', hospitalId: 'h-1',
    });
    expect(quick).toEqual(slim);
    // Wound monitor (no date of birth field).
    const wound = build({ firstName: 'Ada', lastName: 'Obi', gender: 'female', folderNumber: '', hospitalId: 'h-1' });
    const slimNoDob = build({
      firstName: 'Ada', lastName: 'Obi', middleName: '', dobMode: 'dob', dateOfBirth: '', ageYears: '',
      gender: 'female', phone: '', email: '', address: '', folderNumber: '', nextOfKinName: '',
      nextOfKinPhone: '', maritalStatus: '', occupation: '', hospitalId: 'h-1',
    });
    expect(wound).toEqual(slimNoDob);
  });
});
