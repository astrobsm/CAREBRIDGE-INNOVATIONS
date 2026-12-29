/**
 * Review governance (owner 28 Dec 2026, confirmed 29 Dec): the service refuses
 * to sign a governed review while must-review items or treatment gaps are
 * open; a draft still saves, and a junior may submit it for approval with the
 * open list saved on it. Fictional patients only.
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
import { saveReview, submitReview } from '../procedureReviewService';
import { emptyCounselling } from '../consent';
import { composeTemplate } from '../engine';
import { signingGate, withGapDecline, withSkip } from '../governance';
import { SCALP_REVIEW_ID, scalpTumourReview } from '../procedures/oncology/scalpTumourReview';
import { contextFor, planFor, adult } from './fixtures';

const S = (x: string) => `${SCALP_REVIEW_ID}.${x}`;
const consultant = { id: 'u-cons', role: 'consultant', firstName: 'Ada', lastName: 'Test', hospitalId: 'h1' } as unknown as User;
const houseOfficer = { id: 'u-ho', role: 'house_officer', firstName: 'Ben', lastName: 'Test', hospitalId: 'h1' } as unknown as User;
const patient = adult({ ageYears: 62, sex: 'male' });

const answers: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.intake': 'normal', 'core.diabetes': 'none',
  [S('care_setting')]: 'outpatient', [S('antibiotic_allergy')]: 'none', [S('bleeding_risk')]: ['none'], [S('platelets')]: 250, [S('creatinine')]: 80,
  [S('tumour')]: 'bcc', [S('region')]: 'frontal', [S('size_cm')]: 1.5, [S('presentation')]: 'primary', [S('fixation')]: 'mobile', [S('nodes')]: 'normal',
};
const input = (a: EncounterAnswers) => ({
  patientId: 'p-test', hospitalId: 'h1', moduleId: SCALP_REVIEW_ID, phase: 'wound_review' as const, answers: a,
  counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
});

beforeEach(() => {
  store.encounters.clear();
  store.patients.clear();
  store.patients.set('p-test', { id: 'p-test', firstName: 'Test', lastName: 'Patient', gender: 'male', dateOfBirth: '1964-05-01' });
});

describe('the service enforces the signing gate', () => {
  it('saves a draft with open items, but refuses to sign it', async () => {
    const draft = await saveReview(input(answers), consultant);
    expect(draft.procedureReview.status).toBe('draft');
    await expect(submitReview(draft.id, draft.procedureReview.version, consultant, true)).rejects.toThrow(/Before signing, \d+ items? must be reviewed/);
  });

  it('lets a junior submit with items open, saves the open list, and still refuses the consultant\'s signature until they close', async () => {
    const draft = await saveReview(input(answers), houseOfficer);
    const sent = await submitReview(draft.id, draft.procedureReview.version, houseOfficer, false);
    expect(sent.procedureReview.status).toBe('pending_review');
    const open = sent.procedureReview.openAtSubmission ?? [];
    expect(open.length).toBeGreaterThan(0);
    expect(open.every(o => o.label && (o.kind === 'must_review' || o.kind === 'treatment_gap'))).toBe(true);
    await expect(submitReview(sent.id, sent.procedureReview.version, consultant, true)).rejects.toThrow(/Before signing/);
  });

  it('a junior submission with nothing open saves no open list', async () => {
    let a: EncounterAnswers = { ...answers };
    const items = () => signingGate({
      module: scalpTumourReview, phase: 'wound_review', answers: contextFor(scalpTumourReview, 'wound_review', a, patient).answers,
      plan: planFor(scalpTumourReview, 'wound_review', a, patient).plan, sections: composeTemplate(scalpTumourReview, 'wound_review').sections,
    });
    for (const i of items()) a = i.kind === 'must_review' ? withSkip(a, i.id, { kind: 'not_applicable', reason: 'test' }) : withGapDecline(a, i.id, 'test');
    const draft = await saveReview(input(a), houseOfficer);
    const sent = await submitReview(draft.id, draft.procedureReview.version, houseOfficer, false);
    expect(sent.procedureReview.status).toBe('pending_review');
    expect(sent.procedureReview.openAtSubmission).toBeUndefined();
  });

  it('signs once every item is answered, marked or declined', async () => {
    let a: EncounterAnswers = { ...answers };
    const items = () => signingGate({
      module: scalpTumourReview, phase: 'wound_review', answers: contextFor(scalpTumourReview, 'wound_review', a, patient).answers,
      plan: planFor(scalpTumourReview, 'wound_review', a, patient).plan, sections: composeTemplate(scalpTumourReview, 'wound_review').sections,
    });
    for (const i of items()) a = i.kind === 'must_review' ? withSkip(a, i.id, { kind: 'not_applicable', reason: 'test' }) : withGapDecline(a, i.id, 'test');
    const draft = await saveReview(input(a), consultant);
    const signed = await submitReview(draft.id, draft.procedureReview.version, consultant, true);
    expect(signed.procedureReview.status).toBe('signed');
    // The marks and their reasons are kept in the signed note.
    expect(signed.notes).toMatch(/Marked during the review:[\s\S]*not applicable — test/);
  });
});
