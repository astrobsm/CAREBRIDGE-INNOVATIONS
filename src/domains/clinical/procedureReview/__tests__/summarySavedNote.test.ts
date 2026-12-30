/**
 * The care plan summary as the saved note (owner 27 Dec): once a review is
 * signed, the encounter's note fields carry the short structured summary;
 * the full review stays in procedureReview and the Full record export.
 * Also the supplement advice beside the diabetic wound support set.
 * Fictional patients only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const store = vi.hoisted(() => ({ encounters: new Map<string, any>(), patients: new Map<string, any>() }));

vi.mock('../../../../database', () => {
  const table = (m: Map<string, any>) => ({
    get: vi.fn(async (id: string) => m.get(id)),
    put: vi.fn(async (row: any) => { m.set(row.id, JSON.parse(JSON.stringify(row))); }),
    where: (field: string) => ({ equals: (v: unknown) => ({ toArray: async () => [...m.values()].filter(r => r[field] === v) }) }),
  });
  return { db: { clinicalEncounters: table(store.encounters), patients: table(store.patients), woundAssessments: table(new Map()) } };
});
vi.mock('../../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async () => undefined) }));
vi.mock('../../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock('../../../riskScores/service', () => ({ putRiskRows: vi.fn(async () => undefined) }));
vi.mock('../linkedRecords', () => ({ saveLinkedRecords: vi.fn(async () => undefined) }));

import type { User } from '../../../../types';
import type { EncounterAnswers } from '../../data/encounterModel';
import { saveReview, setDressingProtocol, submitReview } from '../procedureReviewService';
import { MEAL_PLAN_POINTER, SUMMARY_NOTE_LEAD, noteFromSummary, sectionAsText } from '../summaryNote';
import { DIABETIC_SUPPLEMENT_ADVICE } from '../coreRules';
import { emptyCounselling } from '../consent';
import { approveRecord, draftRecord } from '../dressingProtocol';
import { DFU_MODULE_ID } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { getModule } from '../registry';
import { planFor, adult, contextFor } from './fixtures';
import { composeTemplate } from '../engine';
import { signingGate, withGapDecline, withSkip } from '../governance';
import type { ReviewDocument } from '../pdf';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;

/** A fictional 55-year-old woman with an infected diabetic forefoot ulcer and iron deficiency. */
const base: EncounterAnswers = {
  'core.wound_chronicity': 'chronic', 'core.wound_aetiology': 'diabetic', 'core.wound_site': 'Left big toe', 'core.wound.duration': '2_6w',
  'core.wound_tissue': ['slough'], 'core.wound_exudate': 'light',
  'core.weight_kg': 55, 'core.height_cm': 175, 'core.renal': 'normal', 'core.anticoagulant': ['none'],
  'core.intake': 'reduced', 'core.glucose': 12.5, 'core.diabetes': 'oral', 'core.pregnancy': 'not_applicable',
  'core.micronutrients': ['iron'],
  [D('care_setting')]: 'admitted', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 70, [D('diabetes_type')]: 'type_2', [D('side')]: 'left', [D('region')]: 'forefoot',
  [D('ulcer_depth')]: 'fat', [D('infection_grade')]: '3', [D('monofilament')]: 'lost', [D('offloading')]: 'none',
};

/** The review governance (stage 4) blocks signing until each item is settled: mark the rest "not available" for the test. */
const settled = (a: EncounterAnswers): EncounterAnswers => {
  const m = getModule(DFU_MODULE_ID)!;
  let out = a;
  for (let i = 0; i < 3; i++) {
    const open = signingGate({ module: m, phase: 'wound_review', answers: contextFor(m, 'wound_review', out, adult()).answers, plan: planFor(m, 'wound_review', out, adult()).plan, sections: composeTemplate(m, 'wound_review').sections });
    for (const o of open) out = o.kind === 'must_review' ? withSkip(out, o.id, { kind: 'not_available', reason: 'test' }) : withGapDecline(out, o.id, 'test');
  }
  return out;
};
const answers: EncounterAnswers = settled(base);

const consultant = { id: 'u-cons', role: 'consultant', firstName: 'Ada', lastName: 'Test', hospitalId: 'h1' } as unknown as User;
const officer = { id: 'u-ho', role: 'house_officer', firstName: 'Ben', lastName: 'Test', hospitalId: 'h1' } as unknown as User;

const input = () => ({
  patientId: 'p-test', hospitalId: 'h1', moduleId: DFU_MODULE_ID, phase: 'wound_review' as const, answers,
  counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
});

beforeEach(() => {
  store.encounters.clear();
  store.patients.clear();
  store.patients.set('p-test', { id: 'p-test', firstName: 'Test', lastName: 'Patient', gender: 'female', dateOfBirth: '1971-03-02' });
});

describe('the signed review keeps the care plan summary as its note', () => {
  it('rewrites the note fields from the summary at signing; the full review stays', async () => {
    const draft = await saveReview(input(), consultant);
    const longPlan = draft.treatmentPlan ?? '';
    expect(longPlan).not.toMatch(/^Diagnosis:/); // the draft keeps the long plan text

    const signed = await submitReview(draft.id, draft.procedureReview.version, consultant, true);
    expect(signed.procedureReview.status).toBe('signed');
    // The note is the summary: its sections, no references, the signature.
    expect(signed.notes).toContain(SUMMARY_NOTE_LEAD);
    expect(signed.notes).toMatch(/Reviewed and signed by Ada Test on \d{4}-\d{2}-\d{2}\./);
    expect(signed.treatmentPlan).toMatch(/^Diagnosis:/);
    for (const title of ['Investigations:', 'Medicines:', 'Nutrition:', 'DVT prophylaxis:', 'Pressure injury care:', 'Dressing protocol:']) {
      expect(signed.treatmentPlan, title).toContain(title);
    }
    expect(signed.treatmentPlan).toContain('Astyfer');
    // The targets and the full 7-day table are in the note (owner 30 Dec: signing approves the plan).
    expect(signed.treatmentPlan).toMatch(/Targets: \d+-\d+ kcal and \d+-\d+ g protein a day/);
    expect(signed.treatmentPlan).toContain('7-day meal plan (about');
    expect(signed.treatmentPlan).not.toContain(MEAL_PLAN_POINTER);
    expect(signed.treatmentPlan).not.toMatch(/\((?:IWGDF|IDSA|NICE|EPUAP|BNF)[^)]*\)/);
    expect(signed.historyOfPresentIllness).toMatch(/Left big toe/);
    expect(signed.physicalExamination?.additionalFindings).toBeTruthy();
    expect(signed.chiefComplaint).toBe(draft.chiefComplaint);
    // Nothing is lost: the stored review keeps every answer, the full plan and the long narrative.
    expect(signed.procedureReview.narrative).toBe(draft.procedureReview.narrative);
    expect(signed.procedureReview.plan).toEqual(draft.procedureReview.plan);
    expect(signed.procedureReview.answers).toEqual(answers);
  });

  it('a review only submitted for review (not signed) keeps the long note', async () => {
    const draft = await saveReview(input(), officer);
    const sent = await submitReview(draft.id, draft.procedureReview.version, officer, false);
    expect(sent.procedureReview.status).toBe('pending_review');
    expect(sent.treatmentPlan).toBe(draft.treatmentPlan);
    expect(sent.notes ?? '').not.toContain(SUMMARY_NOTE_LEAD);
  });

  it('a dressing protocol approved after signing joins the note', async () => {
    const draft = await saveReview(input(), consultant);
    const signed = await submitReview(draft.id, draft.procedureReview.version, consultant, true);
    expect(signed.treatmentPlan).toContain('Dressing protocol not yet approved');
    const record = approveRecord(draftRecord('extension', 7), { name: 'Ada Test' }, '2026-12-27T15:00:00.000Z');
    const after = await setDressingProtocol(signed.id, record, consultant);
    expect(after.treatmentPlan).toContain('Dressing materials to provide (7 days');
    expect(after.treatmentPlan).not.toContain('Dressing protocol not yet approved');
  });
});

describe('summary sections as note text', () => {
  const doc = {
    sections: [
      { kind: 'summary', title: 'Presenting complaint', body: 'Diabetic foot ulcer. Left big toe.' },
      { kind: 'assessment', title: 'Summary of clinical findings', bullets: ['Wound: slough.'] },
      { kind: 'plan', title: 'Investigations', table: { headers: ['Test', 'Priority', 'Status'], rows: [['HbA1c', 'Routine', 'To do'], ['Blood culture', 'URGENT', 'To do']] } },
      { kind: 'plan', title: 'Medicines', table: { headers: ['Priority', 'Medicine', 'Route', 'Dose', 'Frequency', 'Duration', 'Note'], rows: [['', 'Vitamin C', 'oral', '500 mg', 'od', '3 weeks', '-']] } },
      { kind: 'declaration', title: 'Approval', body: 'Draft until approved by a consultant.', signatures: ['Approving clinician'] },
    ],
  } as unknown as ReviewDocument;

  it('puts each part where a reader of the record expects it', () => {
    const n = noteFromSummary(doc);
    expect(n.historyOfPresentIllness).toBe('Diabetic foot ulcer. Left big toe.');
    expect(n.findings).toBe('Summary of clinical findings:\n• Wound: slough.');
    expect(n.treatmentPlan).toContain('Investigations:\n• HbA1c; Status: To do\n• URGENT: Blood culture; Status: To do');
    expect(n.treatmentPlan).toContain('Medicines:\n• Vitamin C; Route: oral; Dose: 500 mg; Frequency: od; Duration: 3 weeks');
    expect(n.notes).toBe(`${SUMMARY_NOTE_LEAD}\nDraft until approved by a consultant.`);
  });

  it('an empty section says nothing', () => {
    expect(sectionAsText({ kind: 'plan', title: 'Hydration', bullets: [] } as never)).toBe('');
  });
});

describe('supplement advice beside the diabetic wound support set', () => {
  const nutritionLines = (moduleId: string, a: EncounterAnswers, patient = adult()) =>
    planFor(getModule(moduleId)!, 'wound_review', a, patient).plan.general
      .filter(g => g.heading === 'Nutrition').flatMap(g => g.items.map(l => l.text));

  it('points to the set when it applies (adult with diabetes, wound review)', () => {
    const lines = nutritionLines(DFU_MODULE_ID, answers, adult({ ageYears: 55, sex: 'female' }));
    expect(lines).toContain(`Replace the documented deficiencies. ${DIABETIC_SUPPLEMENT_ADVICE}`);
    expect(lines.join(' ')).not.toContain('routine vitamin and zinc supplements are not recommended');
    expect(DIABETIC_SUPPLEMENT_ADVICE).toBe('Vitamins and iron are given as the diabetic wound support set above; no other supplements unless a deficiency is found.');
  });

  it('is unchanged without diabetes', () => {
    const a: EncounterAnswers = { 'core.weight_kg': 60, 'core.height_cm': 170, 'core.diabetes': 'no', 'core.micronutrients': ['zinc'], 'core.intake': 'reduced' };
    const lines = nutritionLines('wound_care_review', a, adult({ ageYears: 40 }));
    expect(lines).toContain('Replace the documented deficiencies; routine vitamin and zinc supplements are not recommended without deficiency');
  });
});
