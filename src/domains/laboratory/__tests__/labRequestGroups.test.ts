import { describe, it, expect } from 'vitest';
import type { Investigation, LabRequest } from '../../../types';
import {
  categoryLabel,
  displayHospitalNumber,
  filterItems,
  groupByPatient,
  groupSummary,
  investigationCategory,
  investigationTitle,
  investigationToItem,
  labRequestToItem,
  mergeRequestParts,
} from '../labRequestGroups';

let seq = 0;
function inv(p: Partial<Investigation>): Investigation {
  seq++;
  return {
    id: `inv_${seq}`,
    patientId: 'p1',
    hospitalId: 'h1',
    type: 'fbc',
    typeName: 'Full Blood Count (FBC)',
    category: 'hematology',
    priority: 'routine',
    status: 'requested',
    requestedBy: 'u1',
    requestedAt: new Date('2026-09-11T21:31:00'),
    createdAt: new Date('2026-09-11T21:31:00'),
    updatedAt: new Date('2026-09-11T21:31:00'),
    ...p,
  } as Investigation;
}

const uche = { firstName: 'Uche', lastName: 'Akubuilo', hospitalNumber: '' };
const agbo = { firstName: 'Denis', middleName: 'Chidi', lastName: 'Agbo', hospitalNumber: 'AH-0042' };

describe('labels shown to people', () => {
  it('turns stored type keys into test names', () => {
    expect(investigationTitle({ type: 'full_blood_count', typeName: undefined })).toBe('Full Blood Count (FBC)');
    expect(investigationTitle({ type: 'renal_function', typeName: undefined })).toBe('Renal Function Test (RFT)');
    expect(investigationTitle({ type: 'blood_glucose', typeName: '' })).toBe('Blood Glucose');
    expect(investigationTitle({ type: 'renal_function,electrolytes', typeName: undefined })).toBe('Renal Function Test (RFT), Electrolytes, Urea & Creatinine (E/U/Cr)');
  });

  it('prefers the recorded test name', () => {
    expect(investigationTitle({ type: 'fbc,eucr', typeName: 'Full Blood Count (FBC), E/U/Cr' })).toBe('Full Blood Count (FBC), E/U/Cr');
  });

  it('shows the test name for an "other" request, never the word "other"', () => {
    expect(investigationTitle({ type: 'other', typeName: undefined, clinicalDetails: 'Sickling Test — Sickle-cell status before anaesthesia — Pre-operative workup' })).toBe('Sickling Test');
    expect(investigationTitle({ type: 'other', typeName: undefined, name: 'Pregnancy test' })).toBe('Pregnancy test');
    expect(investigationTitle({ type: 'other', typeName: undefined })).toBe('Other investigation');
  });

  it('humanises a key it does not know', () => {
    expect(investigationTitle({ type: 'serum_ferritin', typeName: undefined })).toBe('Serum ferritin');
  });

  it('category labels: human words, one spelling of haematology', () => {
    expect(categoryLabel('hematology')).toBe('Haematology');
    expect(categoryLabel('haematology')).toBe('Haematology');
    expect(categoryLabel('other')).toBe('Other investigations');
    expect(categoryLabel(undefined)).toBe('Other investigations');
    expect(categoryLabel('blood_bank')).toBe('Blood bank');
  });

  it('files a generic "laboratory" record under its test section', () => {
    expect(investigationCategory({ type: 'full_blood_count', category: 'laboratory' })).toBe('hematology');
    expect(investigationCategory({ type: 'renal_function', category: 'laboratory' })).toBe('biochemistry');
    expect(investigationCategory({ type: 'other', category: 'laboratory' })).toBe('laboratory');
    expect(investigationCategory({ type: 'fbc', category: 'haematology' })).toBe('hematology');
  });
});

describe('hospital number', () => {
  it('is hidden when missing, blank or a placeholder', () => {
    expect(displayHospitalNumber(undefined)).toBeUndefined();
    expect(displayHospitalNumber('', '  ')).toBeUndefined();
    expect(displayHospitalNumber('N/A')).toBeUndefined();
    expect(displayHospitalNumber('undefined')).toBeUndefined();
    expect(displayHospitalNumber('', 'AH-1')).toBe('AH-1');
  });

  it('a card for a patient with no number has none, and takes the patient record\'s when the request lacks it', () => {
    const [u] = groupByPatient([investigationToItem(inv({ patientId: 'u', patientName: 'Uche Akubuilo' }), uche)]);
    expect(u.hospitalNumber).toBeUndefined();
    const [a] = groupByPatient([investigationToItem(inv({ patientId: 'a' }), agbo)]);
    expect(a.hospitalNumber).toBe('AH-0042');
    expect(a.patientName).toBe('Denis Chidi Agbo');
  });
});

describe('grouping and order', () => {
  const t = (h: number) => new Date(2026, 8, 11, h, 0);
  const items = [
    investigationToItem(inv({ id: 'u-fbc', patientId: 'u', type: 'full_blood_count', typeName: undefined, category: 'laboratory', requestedAt: t(9) }), uche),
    investigationToItem(inv({ id: 'u-rft', patientId: 'u', type: 'renal_function', typeName: undefined, category: 'laboratory', requestedAt: t(10) }), uche),
    investigationToItem(inv({ id: 'u-glu', patientId: 'u', type: 'blood_glucose', typeName: undefined, category: 'laboratory', requestedAt: t(11), status: 'completed', completedAt: t(15) }), uche),
    investigationToItem(inv({ id: 'u-scr', patientId: 'u', type: 'other', typeName: undefined, category: 'laboratory', clinicalDetails: 'Sickling Test — why', requestedAt: t(8) }), uche),
    investigationToItem(inv({ id: 'u-fbc2', patientId: 'u', type: 'full_blood_count', typeName: undefined, category: 'laboratory', requestedAt: t(9), status: 'sample_collected' }), uche),
    investigationToItem(inv({ id: 'a-1', patientId: 'a', requestedAt: t(7), priority: 'urgent' }), agbo),
    investigationToItem(inv({ id: 'a-2', patientId: 'a', requestedAt: t(6), status: 'completed' }), agbo),
    investigationToItem(inv({ id: 'c-1', patientId: 'c', patientName: 'Chioma Obi', requestedAt: t(12), status: 'completed', priority: 'stat' }), null),
  ];
  const groups = groupByPatient(items);

  it('one card per patient', () => {
    expect(groups.map(g => g.patientKey).sort()).toEqual(['a', 'c', 'u']);
    expect(groups.find(g => g.patientKey === 'u')!.items).toHaveLength(5);
  });

  it('cards: outstanding urgent first, then latest activity; a resulted STAT does not jump the queue', () => {
    expect(groups.map(g => g.patientKey)).toEqual(['a', 'u', 'c']);
  });

  it('a patient with everything resulted sits below one still waiting, even with newer activity', () => {
    const order = groupByPatient([
      investigationToItem(inv({ id: 'w', patientId: 'w', requestedAt: t(1) }), uche),
      investigationToItem(inv({ id: 'd', patientId: 'd', requestedAt: t(20), status: 'completed', completedAt: t(21) }), agbo),
    ]).map(g => g.patientKey);
    expect(order).toEqual(['w', 'd']);
  });

  it('inside a card: category in clinical order, newest first, then stage', () => {
    const u = groups.find(g => g.patientKey === 'u')!;
    expect(u.sections.map(s => s.categoryLabel)).toEqual(['Haematology', 'Biochemistry', 'Laboratory (general)']);
    expect(u.items.map(i => i.id)).toEqual(['u-fbc', 'u-fbc2', 'u-glu', 'u-rft', 'u-scr']);
    // u-fbc and u-fbc2 share a time: awaiting sample before sample collected.
    expect(u.items[0].stage).toBe('requested');
    expect(u.items[1].stage).toBe('collected');
  });

  it('summary line, top priority, latest request date and outstanding', () => {
    const u = groups.find(g => g.patientKey === 'u')!;
    expect(groupSummary(u)).toBe('5 tests · 3 awaiting sample · 1 sample collected · 1 resulted');
    expect(u.topPriority).toBe('routine');
    expect(u.latestRequestAt.getTime()).toBe(t(11).getTime());
    expect(u.outstanding.map(i => i.id).sort()).toEqual(['u-fbc', 'u-fbc2', 'u-rft', 'u-scr']);
    expect(groups.find(g => g.patientKey === 'a')!.topPriority).toBe('urgent');
    expect(groupSummary({ testCount: 1, stageCounts: { requested: 1 } })).toBe('1 test · 1 awaiting sample');
  });

  it('counts tests, not records, when one request holds several tests', () => {
    const [g] = groupByPatient([investigationToItem(inv({ type: 'fbc,eucr,lft', typeName: 'FBC, E/U/Cr, LFT' }), agbo)]);
    expect(groupSummary(g)).toBe('3 tests · 3 awaiting sample');
  });
});

describe('filters work inside the cards', () => {
  const items = [
    investigationToItem(inv({ id: 'x1', patientId: 'u', type: 'full_blood_count', typeName: undefined, category: 'laboratory' }), uche),
    investigationToItem(inv({ id: 'x2', patientId: 'u', type: 'renal_function', typeName: undefined, category: 'laboratory', priority: 'stat' }), uche),
    investigationToItem(inv({ id: 'x3', patientId: 'a', status: 'completed' }), agbo),
  ];
  const ids = (f: Parameters<typeof filterItems>[1]) => filterItems(items, f).map(i => i.id);

  it('category (by the derived section), priority, stage', () => {
    expect(ids({ category: 'hematology' })).toEqual(['x1', 'x3']);
    expect(ids({ category: 'haematology' })).toEqual(['x1', 'x3']);
    expect(ids({ priority: 'stat' })).toEqual(['x2']);
    expect(ids({ stages: ['requested'] })).toEqual(['x1', 'x2']);
    expect(ids({ stages: [], category: 'all', priority: 'all' })).toEqual(['x1', 'x2', 'x3']);
  });

  it('search: patient name, hospital number, test name and section', () => {
    expect(ids({ search: 'akubuilo' })).toEqual(['x1', 'x2']);
    expect(ids({ search: 'ah-0042' })).toEqual(['x3']);
    expect(ids({ search: 'renal' })).toEqual(['x2']);
    expect(ids({ search: 'haemat' })).toEqual(['x1', 'x3']);
  });

  it('a card keeps only the requests that pass', () => {
    const groups = groupByPatient(filterItems(items, { search: 'renal' }));
    expect(groups).toHaveLength(1);
    expect(groups[0].items.map(i => i.id)).toEqual(['x2']);
  });
});

describe('lab requests (Laboratory page)', () => {
  const req = (p: Partial<LabRequest>): LabRequest => ({
    id: 'r1', patientId: 'a', hospitalId: 'h1', priority: 'routine', status: 'pending', requestedBy: 'u1',
    requestedAt: new Date('2026-09-10T10:00:00'),
    tests: [
      { id: 't1', name: 'Serum Electrolytes', category: 'biochemistry', specimen: 'Serum' },
      { id: 't2', name: 'Urea', category: 'biochemistry', specimen: 'Serum' },
    ],
    ...p,
  });

  it('maps statuses and files under the first test\'s section', () => {
    const i = labRequestToItem(req({ status: 'collected' }), agbo);
    expect(i.stage).toBe('collected');
    expect(i.categoryLabel).toBe('Biochemistry');
    expect(i.title).toBe('Serum Electrolytes, Urea');
    expect(i.testCount).toBe(2);
    expect(labRequestToItem(req({ status: 'pending' }), agbo).stage).toBe('requested');
    expect(labRequestToItem(req({ status: 'completed' }), agbo).stage).toBe('resulted');
  });

  it('hides a missing hospital number', () => {
    expect(labRequestToItem(req({ hospitalNumber: '' }), uche).hospitalNumber).toBeUndefined();
  });
});

describe('one request form for several requests', () => {
  it('every test once, most urgent priority, notes once, fasting if any, newest requester', () => {
    const m = mergeRequestParts([
      { priority: 'routine', tests: [{ name: 'Full Blood Count (FBC)', specimen: 'EDTA Blood' }], clinicalInfo: 'Pre-op', requestedAt: new Date(1), requestedByName: 'Dr A', reference: 'AAA' },
      { priority: 'urgent', tests: [{ name: 'full blood count (fbc)' }, { name: 'E/U/Cr', specimen: 'Serum' }], clinicalInfo: 'pre-op', fasting: true, requestedAt: new Date(3), requestedByName: 'Dr B', reference: 'BBB' },
      { priority: 'routine', tests: [{ name: 'Blood Glucose' }], clinicalInfo: 'Diabetic', requestedAt: new Date(2), reference: 'CCC' },
    ]);
    expect(m.tests.map(t => t.name)).toEqual(['Full Blood Count (FBC)', 'E/U/Cr', 'Blood Glucose']);
    expect(m.priority).toBe('urgent');
    expect(m.clinicalInfo).toBe('Pre-op; Diabetic');
    expect(m.fasting).toBe(true);
    expect(m.requestedByName).toBe('Dr B');
    expect(m.requestedAt?.getTime()).toBe(3);
    expect(m.reference).toBe('AAA, BBB, CCC');
  });

  it('shortens a long reference list', () => {
    const parts = ['A', 'B', 'C', 'D', 'E'].map(r => ({ priority: 'routine' as const, tests: [{ name: r }], reference: r }));
    expect(mergeRequestParts(parts).reference).toBe('A, B, C +2');
  });
});
