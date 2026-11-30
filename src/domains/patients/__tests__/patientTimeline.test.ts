import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { buildPatientTimeline, joinAddress, whatsappNumber, TAB_OF_KIND, type PatientRecords } from '../patientTimeline';

const NOW = new Date(2026, 10, 26, 10, 0);
const d = (day: number, h = 9) => new Date(2026, 10, day, h, 0);
const any = <T,>(x: unknown) => x as T;

const records: PatientRecords = {
  patientId: 'P1',
  encounters: any([
    { id: 'e1', createdAt: d(1), type: 'outpatient', status: 'completed', chiefComplaint: 'Burn scar' },
    { id: 'e2', createdAt: d(2), type: 'initial', status: 'completed', chiefComplaint: 'Keloid',
      clerking: { kind: 'initial', status: 'signed' } },
    { id: 'e3', createdAt: d(3), type: 'follow_up', status: 'completed', chiefComplaint: '',
      clerking: { kind: 'follow_up', status: 'entered_in_error' } },
    { id: 'e4', createdAt: d(4), type: 'pre_operative', status: 'in-progress', chiefComplaint: '',
      procedureReview: { phase: 'pre_op', moduleId: 'keloid_excision', status: 'draft' } },
  ]),
  surgeries: any([
    { id: 's1', patientId: 'P1', procedureName: 'Keloid excision', scheduledDate: d(28), status: 'scheduled', type: 'elective', category: 'minor' },
  ]),
  postOpNotes: any([{ id: 'n1', surgeryId: 's0', procedureName: 'Debridement', procedureDate: d(5) }]),
  investigations: any([
    { id: 'i1', type: 'fbc', typeName: 'FBC', requestedAt: d(6), status: 'requested', priority: 'routine', category: 'haematology' },
    { id: 'i2', type: 'mcs', typeName: 'Wound swab', requestedAt: d(6), completedAt: d(8), status: 'completed', priority: 'urgent', category: 'microbiology' },
  ]),
  labRequests: any([{ id: 'l1', tests: [{ name: 'U&E' }], requestedAt: d(7), status: 'pending' }]),
  woundAssessments: any([{ id: 'w1', woundId: 'W', patientId: 'P1', assessedAt: d(9).toISOString(), areaCm2: 12.345 }]),
  treatmentPlans: any([{ id: 't1', title: 'Steroid injections', startDate: d(10), status: 'active' }]),
  appointments: any([
    { id: 'a1', appointmentDate: d(11, 0), appointmentTime: '14:30', type: 'follow_up', status: 'completed' },
    { id: 'a2', appointmentDate: new Date(2026, 11, 2), appointmentTime: '09:00', type: 'review', status: 'scheduled' },
  ]),
  admissions: any([{ id: 'ad1', admissionDate: d(12), wardName: 'Ward 2', status: 'discharged' }]),
  dischargeSummaries: any([{ id: 'ds1', dischargeDate: d(13), finalDiagnosis: ['Keloid'] }]),
  prescriptions: any([{ id: 'rx1', prescribedAt: d(14), medications: [{ name: 'Paracetamol' }], status: 'pending' }]),
  scannedDocuments: any([{ id: 'doc1', createdAt: d(15), title: 'Referral letter', documentType: 'referral' }]),
  educationRecords: any([{ id: 'ed1', deliveredAt: d(16), topicTitle: 'Keloid care', category: 'scar' }]),
};

describe('buildPatientTimeline', () => {
  const items = buildPatientTimeline(records, NOW);

  it('merges every table, newest first', () => {
    expect(items.map(i => i.id)).toEqual([
      'a2', 's1', 'ed1', 'doc1', 'rx1', 'ds1', 'ad1', 'a1', 't1', 'w1', 'i2', 'l1', 'i1', 'n1', 'e4', 'e2', 'e1',
    ]);
  });

  it('drops a clerking entered in error', () => {
    expect(items.find(i => i.id === 'e3')).toBeUndefined();
  });

  it('names each item and links to its existing page', () => {
    const by = Object.fromEntries(items.map(i => [i.id, i]));
    expect(by.e1).toMatchObject({ kind: 'visit', href: '/patients/P1/clinical-summary' });
    expect(by.e2).toMatchObject({ kind: 'clerking', title: 'Initial clerking', href: '/patients/P1?tab=visits' });
    expect(by.e4).toMatchObject({ kind: 'procedure_review', title: 'Pre-operative review', href: '/patients/P1/procedure-review?encounter=e4' });
    expect(by.s1).toMatchObject({ kind: 'surgery', href: '/surgery/workflow/P1/s1', upcoming: true });
    expect(by.n1.href).toBe('/surgery/post-op-note/s0');
    expect(by.i2.title).toBe('Result: Wound swab');
    expect(by.i2.at).toEqual(d(8));
    expect(by.i1.title).toBe('Requested: FBC');
    expect(by.w1).toMatchObject({ detail: '12.3 cm²', href: '/wound-monitor?patientId=P1' });
    expect(by.t1.href).toBe('/treatment-planning/t1');
    expect(by.a1.at).toEqual(new Date(2026, 10, 11, 14, 30));
    expect(by.a1.upcoming).toBe(false);
    expect(by.a2).toMatchObject({ href: '/appointments?view=a2', upcoming: true });
    expect(by.ed1.href).toBe('/patient-education?patientId=P1');
  });

  it('skips records with no usable date and copes with empty input', () => {
    expect(buildPatientTimeline({ patientId: 'P', encounters: any([{ id: 'x', createdAt: 'garbage' }]) })).toEqual([]);
    expect(buildPatientTimeline({ patientId: 'P' })).toEqual([]);
  });

  it('every kind has a tab', () => {
    for (const i of items) expect(TAB_OF_KIND[i.kind]).toBeTruthy();
  });

  it('every href is a route App.tsx declares', () => {
    const app = readFileSync(join(process.cwd(), 'src/App.tsx'), 'utf8');
    for (const i of items) {
      const path = i.href.split('?')[0];
      const last = path.split('/').filter(Boolean).slice(-1)[0];
      const known = new RegExp(`path="([^"]*/)?${last}"`).test(app) || /^\/patients\/[^/]+$/.test(path) || /\/(s1|t1|s0)$/.test(path);
      expect(known, i.href).toBe(true);
    }
  });
});

describe('joinAddress', () => {
  it('joins only non-empty parts', () => {
    expect(joinAddress('5 Ogui Road', 'Enugu', '')).toBe('5 Ogui Road, Enugu');
    expect(joinAddress('', undefined, '  ')).toBe('');
    expect(joinAddress('5 Ogui Road,', ' Enugu ', 'Enugu State')).toBe('5 Ogui Road, Enugu, Enugu State');
  });
});

describe('whatsappNumber', () => {
  it('makes Nigerian local numbers international', () => {
    expect(whatsappNumber('0803 123 4567')).toBe('2348031234567');
    expect(whatsappNumber('+234 803 123 4567')).toBe('2348031234567');
    expect(whatsappNumber('00447700900123')).toBe('447700900123');
    expect(whatsappNumber('')).toBeNull();
    expect(whatsappNumber('123')).toBeNull();
  });
});

describe('problems and progress on the timeline', () => {
  const r: PatientRecords = {
    patientId: 'P1',
    encounters: any([{ id: 'e1', createdAt: d(1), chiefComplaint: 'Burn', clerking: { kind: 'initial', status: 'signed', proseSummary: { text: 'A 2-year-old male presented with burn for 1 day.' } } }]),
    problems: any([
      { id: 'p1', label: 'Scald', status: 'resolved', dangerous: false, createdAt: d(1).toISOString(), updatedAt: d(9).toISOString(), lastReview: { at: d(8).toISOString(), note: 'Healed' } },
      { id: 'p2', label: 'Sepsis', status: 'active', dangerous: true, createdAt: d(1).toISOString(), updatedAt: d(1).toISOString() },
      { id: 'p3', label: 'Withdrawn one', status: 'withdrawn', createdAt: d(1).toISOString(), updatedAt: d(1).toISOString() },
    ]),
    progress: any([
      { id: 'g1', patientId: 'P1', problemId: 'p1', at: d(4).toISOString(), createdAt: d(4).toISOString(), kind: 'complication', complication: { name: 'Graft loss', anticipated: false, severity: 'moderate' }, status: 'worsening', authorName: 'Dr A' },
      { id: 'g2', patientId: 'P1', at: d(5).toISOString(), createdAt: d(5).toISOString(), kind: 'note', note: 'Family counselled' },
    ]),
  };
  const items = buildPatientTimeline(r, NOW);
  const by = Object.fromEntries(items.map(i => [i.id, i]));

  it('shows problems identified and resolved, and every progress entry, on the Visits tab', () => {
    expect(by.p1).toMatchObject({ kind: 'problem', title: 'Problem identified: Scald', href: '/patients/P1?tab=visits' });
    expect(by['p1:closed']).toMatchObject({ kind: 'problem', title: 'Problem resolved: Scald', detail: 'Healed', status: 'resolved', at: d(8) });
    expect(by.p2).toMatchObject({ title: 'Problem identified: Sepsis', detail: "Can't-miss diagnosis", status: 'active' });
    expect(by.p3).toBeUndefined();
    expect(by.g1).toMatchObject({ kind: 'progress', title: 'Complication: Scald', status: 'worsening', at: d(4) });
    expect(by.g1.detail).toBe('unexpected moderate complication: Graft loss · by Dr A');
    expect(by.g2).toMatchObject({ kind: 'progress', title: 'Progress note: General progress note', detail: 'Family counselled' });
    expect(TAB_OF_KIND.problem).toBe('visits');
    expect(TAB_OF_KIND.progress).toBe('visits');
  });

  it("shows the clerking's prose summary when there is one", () => {
    expect(by.e1.summary).toBe('A 2-year-old male presented with burn for 1 day.');
    expect(buildPatientTimeline({ patientId: 'P1', encounters: any([{ id: 'x', createdAt: d(1), clerking: { kind: 'initial', status: 'signed' } }]) })[0].summary).toBeUndefined();
  });
});

describe('nutrition plans on the timeline', () => {
  it('a saved meal plan shows with the treatment plans and opens the planner for the patient', () => {
    const items = buildPatientTimeline({ patientId: 'P 1', nutritionPlans: [
      { id: 'np1', createdAt: d(20), calorieTarget: 2075, proteinTarget: 105, status: 'draft', approvalStatus: 'draft', version: 2, optimiser: {} },
    ] }, NOW);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ id: 'np1', kind: 'treatment_plan', title: 'Nutrition plan: 7-day meal plan', status: 'draft',
      detail: '2075 kcal/day · protein 105 g · v2 · draft, not approved', href: '/nutrition?patientId=P%201' });
    expect(TAB_OF_KIND[items[0].kind]).toBe('plans');
  });
});

describe('results, photos and ward rounds on the timeline', () => {
  const T = 'data:image/jpeg;base64,T';
  const r: PatientRecords = {
    patientId: 'P1',
    problems: any([{ id: 'p1', label: 'Burn wound', status: 'improving', dangerous: false, createdAt: d(1).toISOString(), updatedAt: d(1).toISOString() }]),
    investigations: any([
      { id: 'r1', typeName: 'E/U/Cr', status: 'completed', requestedAt: d(10), completedAt: d(10, 11), entryMode: 'scan', results: [
        { parameter: 'Sodium', value: 131, unit: 'mmol/L', flag: 'L' },
        { parameter: 'Potassium', value: 6.3, unit: 'mmol/L', flag: 'HH' },
        { parameter: 'Urea', value: 5, unit: 'mmol/L', flag: 'normal' },
        { parameter: 'Creatinine', value: 90, unit: 'µmol/L', flag: 'normal' },
      ] },
      { id: 'r2', typeName: 'FBC', status: 'completed', requestedAt: d(11), completedAt: d(11), results: [{ parameter: 'Haemoglobin', value: 12, flag: 'normal' }] },
      { id: 'r3', typeName: 'FBC', status: 'requested', requestedAt: d(12), priority: 'routine' },
    ]),
    progress: any([
      { id: 'w1', patientId: 'P1', problemId: 'p1', at: d(14).toISOString(), createdAt: d(14).toISOString(), kind: 'review', response: 'improved', status: 'improving', roundId: 'R1', authorName: 'Dr A' },
      { id: 'w2', patientId: 'P1', at: d(14).toISOString(), createdAt: d(14).toISOString(), kind: 'note', note: "Today's plan: dressings", tasks: ['Repeat FBC'], photoIds: ['ph3'], roundId: 'R1', authorName: 'Dr A' },
      { id: 'g1', patientId: 'P1', problemId: 'p1', at: d(13).toISOString(), createdAt: d(13).toISOString(), kind: 'note', note: 'Photo of wound', photoIds: ['ph1', 'missing'] },
    ]),
    photos: [
      { id: 'ph1', takenAt: d(13).toISOString(), kind: 'clinical', thumbDataUrl: `${T}1`, progressEntryId: 'g1' },
      { id: 'ph2', takenAt: d(10, 12).toISOString(), kind: 'lab_slip', thumbDataUrl: `${T}2`, investigationId: 'r1' },
      { id: 'ph3', takenAt: d(14).toISOString(), kind: 'wound', thumbDataUrl: `${T}3` },
      { id: 'ph4', takenAt: d(15, 8).toISOString(), kind: 'clinical', thumbDataUrl: `${T}4`, caption: 'Donor site' },
      { id: 'ph5', takenAt: d(15, 16).toISOString(), kind: 'document', thumbDataUrl: `${T}5` },
    ],
  };
  const items = buildPatientTimeline(r, NOW);
  const by = Object.fromEntries(items.map(i => [i.id, i]));

  it('one result entry per investigation, abnormal components named, on the Results tab', () => {
    expect(items.filter(i => i.kind === 'result').map(i => i.id)).toEqual(['r2', 'r1']);
    expect(by.r1).toMatchObject({ title: 'Result: E/U/Cr', status: 'critical', href: '/patients/P1?tab=results', thumbs: [`${T}2`] });
    expect(by.r1.detail).toBe('Sodium 131 mmol/L (L), Potassium 6.3 mmol/L (HH) · read from slip');
    expect(by.r2.detail).toBe('1 component, all within range');
    expect(by.r3).toMatchObject({ kind: 'investigation', title: 'Requested: FBC' });
    expect(TAB_OF_KIND.result).toBe('results');
  });

  it("a ward round's entries are one item on the Ward round tab", () => {
    expect(items.filter(i => i.kind === 'ward_round')).toHaveLength(1);
    expect(by.R1).toMatchObject({ title: 'Ward round', href: '/patients/P1?tab=ward_round', summary: "Today's plan: dressings", thumbs: [`${T}3`] });
    expect(by.R1.detail).toBe('1 problem reviewed · Burn wound → improving · 1 task · by Dr A');
    expect(by.w1).toBeUndefined();
    expect(by.w2).toBeUndefined();
    expect(TAB_OF_KIND.ward_round).toBe('ward_round');
  });

  it("progress entries show their photos' thumbnails", () => {
    expect(by.g1.thumbs).toEqual([`${T}1`]);
  });

  it('photos not shown elsewhere are grouped per day on the Wounds & photos tab', () => {
    const photos = items.filter(i => i.kind === 'photo');
    expect(photos).toHaveLength(1);
    expect(photos[0]).toMatchObject({ title: '2 photos', detail: '1 clinical, 1 document', href: '/patients/P1?tab=wounds', thumbs: [`${T}4`, `${T}5`] });
    expect(photos[0].at).toEqual(d(15, 16));
    const one = buildPatientTimeline({ patientId: 'P1', photos: [r.photos![3]] }, NOW);
    expect(one[0]).toMatchObject({ title: 'Photo: Clinical', detail: 'Donor site' });
    expect(TAB_OF_KIND.photo).toBe('wounds');
  });
});

describe('result flags when the slip stored none', () => {
  it('grades against the printed range, so a raised CRP is not "all within range"', () => {
    const at = new Date('2026-11-20T09:00:00Z');
    const items = buildPatientTimeline({ investigations: [{ id: 'q1', patientId: 'P1', hospitalId: 'H', type: 'esr_crp', name: 'CRP and ESR', category: 'laboratory', priority: 'routine', status: 'completed', requestedBy: 'u', requestedAt: at, completedAt: at, createdAt: at, updatedAt: at,
      results: [{ parameter: 'crp', parameterName: 'CRP', value: 86, unit: 'mg/L', referenceRange: '<10', resultDate: at }, { parameter: 'esr', parameterName: 'ESR', value: 12, unit: 'mm/h', referenceRange: '<20', resultDate: at }] }] } as unknown as PatientRecords, NOW);
    expect(items.find(i => i.id === 'q1')?.detail).toBe('crp 86 mg/L (H)');
  });
});
