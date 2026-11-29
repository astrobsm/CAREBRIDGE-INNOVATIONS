/**
 * MDT entries: the current-medicine sources and the facts (currentMeds.ts),
 * the scan normalisation (scan.ts) and the entry form (entry.ts).
 */
import { describe, it, expect } from 'vitest';
import { allergiesOf, ckdEpi2021, gatherCurrentMedications, harmonisationBasis, prescriptionIsCurrent, remainingCourse } from '../currentMeds';
import { normaliseMdtScan, parseNoteDate, MDT_SCAN_SYSTEM_PROMPT } from '../scan';
import { buildEntry, emptyForm, formProblems } from '../entry';
import type { ClinicalEncounter, Prescription } from '../../../types';
import type { DailyMedicationChart } from '../../medication-chart/types';
import type { ClerkingPlanRecord } from '../../clinical/clerkingPlan/records';

const NOW = new Date(2026, 10, 30, 10, 0); // 30 Nov 2026 10:00
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const rxRow = (id: string, at: Date, meds: Array<Partial<Prescription['medications'][number]>>, extra: Partial<Prescription> = {}): Prescription => ({
  id, patientId: 'p1', hospitalId: 'h1', status: 'dispensed', prescribedBy: 'u1', prescribedAt: at,
  medications: meds.map((m, i) => ({ id: `${id}-${i}`, name: '', dosage: '', frequency: '', route: 'oral', duration: '', quantity: 0, isDispensed: true, ...m })),
  ...extra,
});

describe('current medicines from every source', () => {
  const prescriptions = [
    rxRow('rx-now', daysAgo(2), [{ name: 'Augmentin', dosage: '625mg', frequency: 'bd', duration: '7 days' }, { name: 'Paracetamol', dosage: '1g', frequency: 'tds' }]),
    rxRow('rx-old', daysAgo(60), [{ name: 'Ibuprofen', dosage: '400mg', frequency: 'tds' }]),
    rxRow('rx-done', daysAgo(10), [{ name: 'Metronidazole', dosage: '400mg', frequency: 'tds', duration: '5 days' }]),
    rxRow('rx-cancel', daysAgo(1), [{ name: 'Tramadol', dosage: '50mg', frequency: 'tds' }], { status: 'cancelled' }),
    rxRow('rx-super', daysAgo(1), [{ name: 'Diclofenac', dosage: '50mg', frequency: 'bd' }], { supersededAt: daysAgo(0.5).toISOString(), supersededBy: 'rx-new' }),
  ];
  const charts: DailyMedicationChart[] = [{
    id: 'c1', patientId: 'p1', hospitalId: 'h1', admissionId: 'a1', chartDate: daysAgo(0), shiftType: 'morning', assignedNurseId: 'n1', assignedNurseName: 'Nurse',
    scheduledMedications: [
      { id: 's1', prescriptionId: 'rx-now', medicationName: 'Paracetamol', dosage: '500mg', route: 'oral', frequency: 'thrice_daily', scheduledTimes: [], startDate: daysAgo(2), prescribedBy: 'u1', prescribedByName: '' },
      { id: 's2', prescriptionId: 'x', medicationName: 'Enoxaparin', dosage: '40mg', route: 'sc', frequency: 'once_daily', scheduledTimes: [], startDate: daysAgo(2), prescribedBy: 'u1', prescribedByName: '' },
    ],
    administrations: [], totalScheduled: 0, totalAdministered: 0, complianceRate: 0, isCompleted: false, createdAt: NOW, updatedAt: NOW,
  } as unknown as DailyMedicationChart];
  const plan = {
    id: 'plan1', approvals: [{ version: 1, at: daysAgo(3).toISOString(), lines: [
      { id: 'm1', section: 'medications', text: 'Zinc', source: { kind: 'protocol', label: '' }, medication: { drug: 'Zinc sulphate', dose: '20 mg', route: 'oral', frequency: 'once daily', duration: '4 weeks', cautions: [] } },
      { id: 'i1', section: 'investigations', text: 'FBC', source: { kind: 'protocol', label: '' } },
    ] }],
  } as unknown as ClerkingPlanRecord;
  const encounters = [{
    id: 'e1', patientId: 'p1', createdAt: daysAgo(5),
    clerking: { status: 'signed', kind: 'initial', data: { medications: [{ name: 'Amlodipine', dose: '10mg', frequency: 'od' }], allergies: [{ substance: 'Penicillin' }] } },
  }] as unknown as ClinicalEncounter[];
  const patient = { comorbidities: [{ condition: 'Diabetes', currentlyManaged: true, medications: ['Metformin'] }, { condition: 'Old asthma', currentlyManaged: false, medications: ['Salbutamol'] }] };

  const meds = gatherCurrentMedications({ prescriptions, charts, clerkingPlans: [plan], encounters, patient, now: NOW });
  const by = Object.fromEntries(meds.map(m => [m.key, m]));

  it('reads prescriptions, the chart, the approved plan, the drug history and comorbidity medicines', () => {
    expect(Object.keys(by).sort()).toEqual(['amlodipine', 'amoxicillin_clavulanate', 'enoxaparin', 'metformin', 'paracetamol', 'zinc_sulfate']);
    expect(by.enoxaparin.sources[0].kind).toBe('chart');
    expect(by.zinc_sulfate.sources[0].kind).toBe('clerking_plan');
    expect(by.amlodipine.sources[0].kind).toBe('drug_history');
    expect(by.metformin).toMatchObject({ indication: 'Diabetes', sources: [{ kind: 'comorbidity' }] });
  });

  it('leaves out cancelled, superseded, finished and stale prescriptions', () => {
    for (const k of ['tramadol', 'diclofenac', 'metronidazole', 'ibuprofen']) expect(by[k]).toBeUndefined();
  });

  it('merges one medicine found in two places, keeping the difference', () => {
    expect(by.paracetamol.sources.map(s => s.kind)).toEqual(['prescription', 'chart']);
    expect(by.paracetamol.dose).toBe('1g');
    expect(by.paracetamol.conflicts[0]).toMatchObject({ dose: '500mg' });
  });

  it('a running course carries its remaining days, not a restart', () => {
    expect(by.amoxicillin_clavulanate.duration).toMatch(/^5 days \(to complete a 7-day course started/);
    expect(remainingCourse('5 days', NOW, NOW)).toBe('5 days');
    expect(prescriptionIsCurrent(prescriptions[0], NOW)).toBe(true);
  });
});

describe('facts for the checks', () => {
  it('allergies from every place, without "NKDA"', () => {
    expect(allergiesOf({ patient: { allergies: ['Penicillin', 'NKDA'] }, admissions: [{ allergies: ['penicillin', 'Sulfa'] }] })).toEqual(['Penicillin', 'Sulfa']);
  });

  it('eGFR reported, or CKD-EPI 2021 from creatinine in µmol/L for adults', () => {
    expect(ckdEpi2021(1.0, 50, 'male')).toBe(92);
    const inv = (name: string, value: number, unit?: string) => ({ id: name, name, results: [{ parameter: name, value, unit }], completedAt: daysAgo(1) });
    const b = harmonisationBasis({
      patient: { dateOfBirth: new Date(1976, 0, 1), gender: 'male', allergies: [] },
      vitals: [{ weight: 82, recordedAt: daysAgo(3) }, { weight: 80, recordedAt: daysAgo(1) }],
      investigations: [inv('Creatinine', 265, 'µmol/L'), inv('ALT', 150)] as never,
      now: NOW,
    });
    expect(b.weightKg).toBe(80);
    expect(b.ageYears).toBe(50);
    expect(b.egfr).toBeGreaterThan(20);
    expect(b.egfr).toBeLessThan(30);
    expect(b.hepaticConcern).toBe('ALT 150');
  });
});

describe('scan normalisation', () => {
  it('the prompt forbids invention and patient identifiers', () => {
    expect(MDT_SCAN_SYSTEM_PROMPT).toMatch(/NEVER invent/);
    expect(MDT_SCAN_SYSTEM_PROMPT).toMatch(/Do NOT transcribe patient identifiers/);
  });

  it('reads fenced JSON, maps actions, keeps unreadable marks, drops identifier sentences', () => {
    const reply = '```json\n' + JSON.stringify({
      specialty: 'Cardiology', doctor_name: 'Dr A. Okafor', doctor_designation: 'Senior Registrar', review_date: '28/11/2026', review_time: '14:30',
      setting: 'ward', reason: 'Pre-op cardiac risk', findings: 'Patient name: John Doe. BP 160/100, no murmurs.', impression: 'Uncontrolled hypertension',
      diagnoses: ['Hypertension', null], recommendations: [{ text: 'Echo before surgery', readable: true }, 'Daily BP chart'],
      investigations: [{ text: 'ECG', readable: true }],
      prescriptions: [
        { action: 'start', drug: 'Amlodipine', dose: '10mg', route: 'PO', frequency: 'od', readable: true },
        { action: 'discontinue', drug: 'Diclofenac', readable: true },
        { action: 'increase', drug: 'Lisin??', dose: '20mg', frequency: 'od', readable: false },
        { action: 'start', drug: null },
      ],
      follow_up: 'Review in 1 week', unreadable: ['last line smudged'],
    }) + '\n```';
    const s = normaliseMdtScan(reply, NOW);
    expect(s).toMatchObject({ specialty: 'Cardiology', mdtDoctorName: 'Dr A. Okafor', setting: 'ward', followUp: 'Review in 1 week', diagnoses: ['Hypertension'], unreadable: ['last line smudged'] });
    expect(s.findings).toBe('BP 160/100, no murmurs.');
    expect(new Date(s.reviewedAt!).getDate()).toBe(28);
    expect(new Date(s.reviewedAt!).getHours()).toBe(14);
    expect(s.recommendations.map(r => r.text)).toEqual(['Echo before surgery', 'Daily BP chart']);
    expect(s.prescriptions.map(p => [p.action, p.drug, !!p.unreadable])).toEqual([['start', 'Amlodipine', false], ['stop', 'Diclofenac', false], ['change', 'Lisin??', true]]);
  });

  it('a malformed or empty reply is a note, never an exception', () => {
    expect(normaliseMdtScan('not json').unreadable).toEqual(['Claude did not return a readable answer']);
    expect(normaliseMdtScan(null).prescriptions).toEqual([]);
    expect(normaliseMdtScan({ setting: 'ballroom' }).setting).toBeUndefined();
  });

  it('dates: day-first, impossible and future dates refused', () => {
    expect(parseNoteDate('31/02/2026', null, NOW)).toBeUndefined();
    expect(parseNoteDate('05/12/2026', null, NOW)).toBeUndefined();
    expect(new Date(parseNoteDate('2026-11-29', '09:15', NOW)!).getHours()).toBe(9);
  });
});

describe('the entry form', () => {
  it('names what is missing', () => {
    expect(formProblems(emptyForm(NOW), NOW)).toEqual([
      'Give the MDT doctor’s specialty', 'Give the MDT doctor’s name', 'Record what the MDT doctor found or advised',
    ]);
    const future = { ...emptyForm(NOW), specialty: 'Cardiology', mdtDoctorName: 'Dr Eze', impression: 'x', reviewedAt: new Date(NOW.getTime() + 3600_000).toISOString() };
    expect(formProblems(future, NOW)).toEqual(['The review date is in the future']);
  });

  it('an entry with no MDT prescription needs no harmonisation; one with a prescription awaits approval', () => {
    const base = { ...emptyForm(NOW), specialty: 'Cardiology', mdtDoctorName: 'Dr Eze', impression: 'Fit for surgery', recommendations: [{ id: 'r1', text: '  Continue BP chart ' }, { id: 'r2', text: ' ' }] };
    const ctx = { id: 'e1', patientId: 'p1', current: [], basis: { allergies: [] }, author: { id: 'u1', name: 'Nurse Ada', role: 'nurse' }, now: NOW };
    const e = buildEntry(base, ctx);
    expect(e).toMatchObject({ harmonisationStatus: 'not_needed', recommendations: [{ id: 'r1', text: 'Continue BP chart' }], authorRole: 'nurse' });
    const withRx = buildEntry({ ...base, prescriptions: [{ id: 'x', action: 'start', drug: 'Amlodipine', dose: '5mg', route: 'oral', frequency: 'od' }] }, ctx);
    expect(withRx.harmonisationStatus).toBe('pending');
    expect(withRx.harmonisation.lines[0]).toMatchObject({ action: 'start', drug: 'Amlodipine' });
  });
});
