import { describe, it, expect } from 'vitest';
import {
  activeAdmissionsByPatient,
  countPatientGroups,
  filterByGroup,
  compareBySurname,
  groupInpatientsByWard,
  parsePatientGroup,
  WARD_NOT_RECORDED,
} from '../patientGroups';

// Fictional patients only.
const ada = { id: 'p1', hospitalNumber: 'CB-0001', firstName: 'Ada', lastName: 'Okonkwo' };
const bayo = { id: 'p2', hospitalNumber: 'CB-0002', firstName: 'Bayo', lastName: 'Adeyemi' };
const chi = { id: 'p3', hospitalNumber: 'CB-0003', firstName: 'Chinwe', lastName: 'adeyemi' };
const dan = { id: 'p4', hospitalNumber: 'CB-0004', firstName: 'Dan', lastName: 'Bello' };
const efe = { id: 'p5', hospitalNumber: 'CB-0005', firstName: 'Efe', lastName: 'Zubairu' };
const patients = [ada, bayo, chi, dan, efe];

const adm = (patientId: string, wardName: string | undefined, extra: Record<string, unknown> = {}) => ({
  id: `a-${patientId}-${wardName ?? 'none'}`,
  patientId,
  status: 'active',
  wardName,
  bedNumber: '',
  admissionDate: new Date('2026-12-01'),
  ...extra,
});

describe('activeAdmissionsByPatient', () => {
  it('keeps only active admissions, matched by patientId', () => {
    const m = activeAdmissionsByPatient(patients, [
      adm('p1', 'Male Surgical'),
      adm('p2', 'Private', { status: 'discharged' }),
      adm('ghost', 'Private'),
    ]);
    expect([...m.keys()]).toEqual(['p1']);
  });

  it('falls back to the hospital number when patientId matches no patient', () => {
    const m = activeAdmissionsByPatient(patients, [adm('cb-0004', 'Private'), adm(' CB-0005 ', 'Private')]);
    expect([...m.keys()].sort()).toEqual(['p4', 'p5']);
  });

  it('prefers the most recent of two active admissions', () => {
    const m = activeAdmissionsByPatient(patients, [
      adm('p1', 'Old Ward', { admissionDate: new Date('2026-01-01') }),
      adm('p1', 'New Ward', { admissionDate: '2026-12-05' }),
      adm('p1', 'Undated', { admissionDate: undefined }),
    ]);
    expect(m.get('p1')?.wardName).toBe('New Ward');
  });

  it('copes with no admissions', () => {
    expect(activeAdmissionsByPatient(patients, undefined).size).toBe(0);
    expect(activeAdmissionsByPatient(patients, []).size).toBe(0);
  });
});

describe('countPatientGroups and filterByGroup', () => {
  const m = activeAdmissionsByPatient(patients, [adm('p1', 'A'), adm('p3', 'B')]);

  it('counts in-patients and out-patients', () => {
    expect(countPatientGroups(patients, m)).toEqual({ inpatients: 2, outpatients: 3 });
    expect(countPatientGroups([], m)).toEqual({ inpatients: 0, outpatients: 0 });
  });

  it('filters to a group, or keeps everyone with no group', () => {
    expect(filterByGroup(patients, m, 'inpatients').map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(filterByGroup(patients, m, 'outpatients').map((p) => p.id)).toEqual(['p2', 'p4', 'p5']);
    expect(filterByGroup(patients, m, null).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5']);
  });
});

describe('compareBySurname', () => {
  it('sorts by surname, then first name, ignoring case', () => {
    const sorted = [ada, efe, chi, dan, bayo].sort(compareBySurname).map((p) => p.firstName);
    expect(sorted).toEqual(['Bayo', 'Chinwe', 'Dan', 'Ada', 'Efe']);
  });

  it('puts a missing surname last', () => {
    const noSurname = { id: 'x', firstName: 'Aaron', lastName: '' };
    expect([noSurname, efe].sort(compareBySurname).map((p) => p.firstName)).toEqual(['Efe', 'Aaron']);
  });
});

describe('groupInpatientsByWard', () => {
  it('groups by ward A to Z, "Ward not recorded" last, names A to Z within a ward', () => {
    const m = activeAdmissionsByPatient(patients, [
      adm('p1', 'private ward', { bedNumber: ' 4 ' }),
      adm('p2', 'Female Surgical'),
      adm('p3', 'Private  Ward', { bedNumber: '2' }),
      adm('p4', '   '),
      adm('p5', 'Children'),
    ]);
    const groups = groupInpatientsByWard(patients, m);
    // One ward despite the different spelling; the capitalised spelling heads it.
    expect(groups.map((g) => g.ward)).toEqual(['Children', 'Female Surgical', 'Private Ward', WARD_NOT_RECORDED]);
    const priv = groups[2];
    expect(priv.patients.map((r) => r.patient.firstName)).toEqual(['Chinwe', 'Ada']);
    expect(priv.patients.map((r) => r.bed)).toEqual(['2', '4']);
    expect(groups[3].recorded).toBe(false);
    expect(groups[3].patients.map((r) => r.patient.id)).toEqual(['p4']);
  });

  it('keeps the first spelling when it already has capitals', () => {
    const m = activeAdmissionsByPatient(patients, [adm('p1', 'Ward A'), adm('p2', 'WARD a')]);
    expect(groupInpatientsByWard(patients, m).map((g) => g.ward)).toEqual(['Ward A']);
  });

  it('leaves out patients with no active admission', () => {
    const m = activeAdmissionsByPatient(patients, [adm('p2', 'Ward 1')]);
    expect(groupInpatientsByWard(patients, m).flatMap((g) => g.patients.map((r) => r.patient.id))).toEqual(['p2']);
    expect(groupInpatientsByWard(patients, new Map())).toEqual([]);
  });

  it('sorts ward numbers naturally', () => {
    const m = activeAdmissionsByPatient(patients, [adm('p1', 'Ward 10'), adm('p2', 'Ward 2')]);
    expect(groupInpatientsByWard(patients, m).map((g) => g.ward)).toEqual(['Ward 2', 'Ward 10']);
  });
});

describe('parsePatientGroup', () => {
  it('accepts only the two groups', () => {
    expect(parsePatientGroup('inpatients')).toBe('inpatients');
    expect(parsePatientGroup('outpatients')).toBe('outpatients');
    expect(parsePatientGroup('all')).toBeNull();
    expect(parsePatientGroup(null)).toBeNull();
  });
});
