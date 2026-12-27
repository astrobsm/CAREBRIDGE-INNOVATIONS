import { describe, expect, it } from 'vitest';
import { buildBriefing, drugFacts, ageText, PER_SLIDE, type BriefingData } from '../buildBriefing';
import type { Admission, Patient, Prescription, Surgery, TreatmentPlan, VitalSigns } from '../../../types';
import type { HomeCareEnrolment } from '../../home-care/types';
import type { ClinicalProblem } from '../../clinical/clerking/records';
import type { NutritionPlan } from '../../nutrition/types';
import { MEDICINE_STEPS } from '../../home-care/careTaskProtocol';
import { feedingSections } from '../../nutrition/planner/feeding';
import type { Slide } from '../types';

// Fictional people and records only.
const NOW = new Date('2026-12-20T10:00:00Z');
const patient = {
  id: 'p1', hospitalNumber: 'TEST-0001', firstName: 'Ada', lastName: 'Testcase', dateOfBirth: new Date('1960-03-01'),
  gender: 'female', allergies: ['Penicillin'], chronicConditions: ['Type 2 diabetes'], genotype: 'AA', bloodGroup: 'O+',
  nextOfKin: { name: 'Bayo Testcase', relationship: 'Son', phone: '08000000000', address: '' },
} as unknown as Patient;

const admission = {
  id: 'a1', patientId: 'p1', hospitalId: 'h1', status: 'active', admissionDate: new Date('2026-12-17T09:00:00Z'),
  wardName: 'Ward 2', bedNumber: '4', admissionDiagnosis: 'Diabetic foot ulcer, right', chiefComplaint: 'Foot wound for 3 weeks',
  severity: 'moderate', primaryManagingConsultantName: 'Dr Fictional',
} as unknown as Admission;

const rx = (meds: Partial<Prescription['medications'][number]>[], at = '2026-12-18T08:00:00Z'): Prescription => ({
  id: `rx-${at}`, patientId: 'p1', hospitalId: 'h1', status: 'pending', prescribedBy: 'u1', prescribedAt: new Date(at),
  medications: meds.map((m, i) => ({ id: `m${i}`, isDispensed: false, quantity: 1, duration: '7 days', route: 'oral', ...m })) as Prescription['medications'],
});

const problems = [
  { id: 'pr1', patientId: 'p1', encounterId: 'e1', suggestionId: 's1', label: 'Infected foot ulcer', reasons: [], dangerous: true, status: 'active', createdAt: '2026-12-17', updatedAt: '2026-12-17' },
  { id: 'pr2', patientId: 'p1', encounterId: 'e1', suggestionId: 's2', label: 'Ruled-out thing', reasons: [], dangerous: false, status: 'ruled_out', createdAt: '2026-12-17', updatedAt: '2026-12-17' },
] as ClinicalProblem[];

const treatmentPlan = {
  id: 't1', patientId: 'p1', title: 'Plan', status: 'active', frequency: 'daily', startDate: new Date('2026-12-17'), createdBy: 'u1',
  createdAt: new Date('2026-12-17'), updatedAt: new Date('2026-12-18'), orders: [],
  clinicalGoals: [{ id: 'g1', description: 'Clean granulating wound', status: 'in_progress' }],
  carePlan: {
    version: 1, diagnoses: [{ id: 'd1', code: 'E11.621', title: 'Type 2 diabetes with foot ulcer', kind: 'primary' }],
    investigations: [{ id: 'i1', key: 'fbc', label: 'Full blood count', every: 'weekly' }], nursing: [], risks: [],
    monitoring: [{ id: 'mo1', key: 'glucose', label: 'Blood glucose', every: 'qds' }],
    nutrition: { monitoring: [], energyKcal: 1800, proteinG: 80 }, medicines: [],
    wounds: [{ id: 'w1', site: 'heel', side: 'Right', primary: ['Alginate'], secondary: ['Gauze'], every: 'daily', debridement: [], whoDresses: 'Nurse' }],
    physio: [], procedures: [{ id: 'pp1', procedureId: 'x', name: 'Wound debridement', timing: 'This week' }], done: [],
  },
} as unknown as TreatmentPlan;

const vitals = [
  { id: 'v1', patientId: 'p1', temperature: 37.9, pulse: 96, respiratoryRate: 18, bloodPressureSystolic: 130, bloodPressureDiastolic: 80, oxygenSaturation: 97, recordedBy: 'u1', recordedAt: new Date('2026-12-20T06:00:00Z') },
  { id: 'v0', patientId: 'p1', temperature: 36.5, pulse: 80, respiratoryRate: 16, bloodPressureSystolic: 120, bloodPressureDiastolic: 70, oxygenSaturation: 99, recordedBy: 'u1', recordedAt: new Date('2026-12-19T06:00:00Z') },
] as VitalSigns[];

const surgery = { id: 's1', patientId: 'p1', procedureName: 'Split skin graft', status: 'scheduled', scheduledDate: new Date('2026-12-23') } as unknown as Surgery;

const ward = (over: Partial<BriefingData> = {}): BriefingData => ({
  setting: 'ward', patient, admission, problems, treatmentPlans: [treatmentPlan],
  prescriptions: [rx([{ name: 'Ciprofloxacin', dosage: '500mg', frequency: 'BD' }, { name: 'Paracetamol', dosage: '1g', frequency: 'QDS' }])],
  vitals, labRequests: [], surgeries: [surgery], wounds: [], nutritionPlans: [], hospitalName: 'Test Clinic', ...over,
});

const ids = (s: Slide[]) => s.map(x => x.id);
const text = (s: Slide) => JSON.stringify(s.blocks);

describe('buildBriefing: ward patient', () => {
  const b = buildBriefing(ward(), NOW);

  it('names the patient and where they are', () => {
    expect(b.patientName).toBe('Ada Testcase');
    expect(b.where).toBe('Ward 2, bed 4');
    expect(b.slides[0].id).toBe('title');
    expect(b.slides[b.slides.length - 1].id).toBe('summary');
  });

  it('puts the allergies first among the safety alerts and lists dangerous problems', () => {
    const s = b.slides.find(x => x.id === 'safety')!;
    expect(s.blocks[0]).toEqual({ kind: 'callout', tone: 'danger', text: 'Allergies: Penicillin' });
    expect(text(s)).toContain('Infected foot ulcer');
  });

  it('says allergies are not recorded rather than none', () => {
    const s = buildBriefing(ward({ patient: { ...patient, allergies: [] } }), NOW).slides.find(x => x.id === 'safety')!;
    expect(s.blocks[0]).toMatchObject({ tone: 'warn' });
    expect(text(s)).toContain('No allergies are recorded');
  });

  it('leaves ruled-out problems off', () => {
    const s = b.slides.find(x => x.id === 'problems')!;
    expect(text(s)).toContain('Infected foot ulcer (Active): dangerous');
    expect(text(s)).not.toContain('Ruled-out thing');
  });

  it('shows the diagnoses with codes, the aims and the care plan wound', () => {
    expect(text(b.slides.find(x => x.id === 'diagnosis')!)).toContain('Type 2 diabetes with foot ulcer (E11.621)');
    expect(text(b.slides.find(x => x.id === 'aims')!)).toContain('Clean granulating wound');
    const w = b.slides.find(x => x.id === 'wound-w1')!;
    expect(w.title).toBe('Wound care: Right heel');
    expect(text(w)).toContain('Alginate');
  });

  it('tabulates the active medicines and adds basic drug information from the formulary', () => {
    const m = b.slides.find(x => x.id === 'medicines')!;
    expect(m.blocks[0]).toMatchObject({ kind: 'table', head: ['Medicine', 'Dose', 'Route', 'How often', 'Course'] });
    expect(text(m)).toContain('Ciprofloxacin');
    expect(b.slides.some(x => x.section === 'drug_info')).toBe(true);
  });

  it('uses the newest vital signs', () => {
    expect(text(b.slides.find(x => x.id === 'monitoring')!)).toContain('37.9 °C');
  });

  it('lists the planned procedures', () => {
    const p = text(b.slides.find(x => x.id === 'procedures')!);
    expect(p).toContain('Split skin graft');
    expect(p).toContain('Wound debridement');
  });

  it('has no home care slides on the ward', () => {
    expect(ids(b.slides)).not.toContain('medicine-steps');
    expect(ids(b.slides)).not.toContain('escalation');
  });

  it('gives every slide a unique id', () => {
    expect(new Set(ids(b.slides)).size).toBe(b.slides.length);
  });

  it('splits long lists over continuation slides', () => {
    const many = Array.from({ length: PER_SLIDE + 3 }, (_, i) => ({ ...problems[0], id: `x${i}`, label: `Problem ${i}`, dangerous: false }));
    const s = buildBriefing(ward({ problems: many as ClinicalProblem[] }), NOW).slides.filter(x => x.section === 'problems');
    expect(s.map(x => x.title)).toEqual(['Problems (1 of 2)', 'Problems (2 of 2)']);
    expect(s.map(x => x.id)).toEqual(['problems', 'problems-2']);
  });
});

describe('buildBriefing: home care', () => {
  const enrolment = {
    id: 'hc1', patientId: 'p1', status: 'active', coordinatorName: 'Nurse Coordinator', coordinatorPhone: '08011111111',
    team: [{ id: 'n1', role: 'nurse', source: 'app', name: 'Nurse One', visitsPerWeek: 3, duties: 'Dressings' }],
    address: {}, schedule: { reviewDate: '2027-01-05' }, diet: {}, fees: {}, payments: [], history: [], createdBy: 'u1', createdAt: '', updatedAt: '',
    plan: {
      goals: ['Wound closed in 6 weeks'],
      escalation: [{ sign: 'Fever above 38', action: 'Call the coordinator', urgency: 'call_coordinator' }],
      emergencyContacts: [{ name: 'Bayo Testcase', relationship: 'Son', phone: '08000000000' }],
      careTasks: [{ id: 'ct1', kind: 'reposition', doneBy: 'family', frequency: 'every_2h' }],
    },
  } as unknown as HomeCareEnrolment;
  const nutrition = {
    id: 'np1', patientId: 'p1', status: 'active', createdAt: new Date('2026-12-18'), calorieTarget: 1700, proteinTarget: 70, fluidTarget: 1500,
    optimiser: { plan: { restrictions: { feeding: { route: 'ng', ngBore: 'wide', tubeFeed: 'blended' } } } },
  } as unknown as NutritionPlan;
  const b = buildBriefing({ setting: 'home_care', patient, enrolment, prescriptions: [], nutritionPlans: [nutrition], treatmentPlans: [] }, NOW);

  it('is set at home with the team, the escalation table and the contacts', () => {
    expect(b.where).toBe('Home care');
    expect(text(b.slides.find(x => x.id === 'team')!)).toContain('Nurse One');
    expect(text(b.slides.find(x => x.id === 'escalation')!)).toContain('Fever above 38');
    expect(text(b.slides.find(x => x.id === 'contacts')!)).toContain('Nurse Coordinator');
  });

  it('teaches the medicine steps word for word from the owner-approved protocol', () => {
    const s = b.slides.find(x => x.id === 'medicine-steps')!;
    expect(s.blocks[0]).toEqual({ kind: 'steps', items: [...MEDICINE_STEPS] });
  });

  it('carries the feeding instructions from the feeding text, with its draft flag', () => {
    const sections = feedingSections({ route: 'ng', ngBore: 'wide', tubeFeed: 'blended' });
    expect(sections.length).toBeGreaterThan(0);
    const feedSlides = b.slides.filter(x => x.id.startsWith('feeding-'));
    for (const s of sections) {
      const mine = feedSlides.filter(x => x.title.startsWith(s.heading));
      expect(mine.flatMap(x => x.blocks.flatMap(bl => (bl.kind === 'steps' ? bl.items : [])))).toEqual(s.lines);
      expect(mine.every(x => !!x.draft === !!s.draft)).toBe(true);
    }
    expect(text(b.slides.find(x => x.id === 'nutrition')!)).toContain('1700 kcal a day');
  });

  it('gives a how-to slide for each care task', () => {
    expect(b.slides.some(x => x.id === 'task-ct1')).toBe(true);
  });
});

describe('helpers', () => {
  it('ageText', () => {
    expect(ageText(new Date('1960-03-01'), NOW)).toBe('66 years');
    expect(ageText(new Date('2026-06-20'), NOW)).toBe('6 months');
    expect(ageText(undefined, NOW)).toBe('');
  });

  it('drugFacts uses the dosing records and returns nothing for an unknown drug', () => {
    expect(drugFacts('Paracetamol').length).toBeGreaterThan(0);
    expect(drugFacts('Notarealdrugzzz')).toEqual([]);
  });
});

describe('buildBriefing: clinic patient (not admitted, owner 22 Dec 2026)', () => {
  const enc = (id: string, at: string) => ({ id, patientId: 'p1', status: 'completed', type: 'follow_up', chiefComplaint: 'Review', diagnosis: [], startedAt: at, createdAt: at });
  const b = buildBriefing(ward({ admission: null, encounters: [enc('e1', '2026-12-01T09:00:00Z'), enc('e2', '2026-12-15T09:00:00Z')] as never }), NOW);

  it('is a clinic briefing, with the last visit instead of the admission', () => {
    expect(b.outpatient).toBe(true);
    expect(b.where).toBe('Clinic');
    const t = text(b.slides[0]);
    expect(t).toContain('Outpatient (not admitted)');
    expect(t).toContain('Last seen 15 Dec 2026');
    expect(t).not.toContain('Admitted');
    expect(text(b.slides.find(x => x.id === 'glance')!)).not.toContain('Days in hospital');
  });

  it('still carries the medicines and problems', () => {
    expect(ids(b.slides)).toEqual(expect.arrayContaining(['title', 'glance', 'summary']));
    expect(JSON.stringify(b.slides)).toContain('Ciprofloxacin');
  });

  it('an admitted patient is not marked outpatient', () => {
    expect(buildBriefing(ward(), NOW).outpatient).toBeUndefined();
  });
});

describe('buildBriefing: vital signs marked not available', () => {
  it('shows "Not available" for a marked reading and leaves an untaken one out', () => {
    const v = { ...vitals[0], pulse: undefined, oxygenSaturation: undefined, fieldStatus: { pulse: 'not_available' } } as unknown as VitalSigns;
    const kv = buildBriefing(ward({ vitals: [v] }), NOW).slides.find(x => x.id === 'monitoring')!.blocks
      .find(b => b.kind === 'kv') as { rows: [string, string][] };
    expect(kv.rows).toContainEqual(['Pulse', 'Not available']);
    expect(kv.rows.some(r => r[0] === 'Oxygen saturation')).toBe(false);
  });
});
