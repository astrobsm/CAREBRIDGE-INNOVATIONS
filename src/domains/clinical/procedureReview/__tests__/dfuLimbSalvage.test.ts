/**
 * The Limb Salvage decision pathway in the diabetic foot ulcer review (owner
 * request 27 Dec 2026). Fictional patients only.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// In-memory stand-ins for the two tables the linked record touches.
const tables = vi.hoisted(() => ({ limb: new Map<string, unknown>(), patients: new Map<string, unknown>() }));
vi.mock('../../../../database', () => ({
  db: {
    limbSalvageAssessments: {
      put: async (r: { id: string }) => { tables.limb.set(r.id, structuredClone(r)); return r.id; },
      get: async (id: string) => tables.limb.get(id),
    },
    patients: { get: async (id: string) => tables.patients.get(id) },
  },
}));
vi.mock('../../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async () => undefined) }));

import type { EncounterAnswers } from '../../data/encounterModel';
import type { ClinicalEncounter, LimbSalvageAssessment } from '../../../../types';
import type { StoredProcedureReview } from '../types';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import {
  CARE_OPTION_LABEL, HOLD_TEXT, LIMB_SALVAGE_SCORE_ID, LIMB_SALVAGE_SECTION, dfuLimbSalvageDecision, dfuLimbSalvageInput,
} from '../procedures/limb_hand_burns/dfuLimbSalvage';
import { dfuLimbSalvageRecordId } from '../procedures/limb_hand_burns/dfuLimbSalvageRecord';
import { saveLinkedLimbSalvage } from '../linkedRecords';
import { determineManagement, recommendAmputationLevel, calculateLimbSalvageScore } from '../../../../services/limbSalvageService';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;

/** A fictional left forefoot ulcer with toe gangrene and a moderate infection. */
const base: EncounterAnswers = {
  [D('side')]: 'left', [D('region')]: 'forefoot', [D('wagner')]: '4', [D('gangrene')]: 'dry_toe',
  [D('infection_grade')]: '3', [D('monofilament')]: 'lost', [D('presentation')]: 'over_4w',
  [D('diabetes_type')]: 'type_2', 'core.hba1c': 9.4, 'core.albumin': 28, 'core.renal': 'ckd_3',
};
/** Ankle 55 mmHg, brachial 140 / 130 mmHg: ABI 0.39. */
const measured: EncounterAnswers = { ...base, [D('ankle_pressure')]: 55, [D('brachial_r')]: 140, [D('brachial_l')]: 130 };

const lines = (a: EncounterAnswers) => planLines(planFor(dfu, 'wound_review', a).plan).map(l => l.line.text);

describe('reading the review into the Limb Salvage assessment', () => {
  it('maps the answers it knows and leaves the rest undefined', () => {
    const i = dfuLimbSalvageInput(base, adult({ ageYears: 63, sex: null }));
    const a = i.assessment;
    expect(a.patientAge).toBe(63);
    expect(a.patientGender).toBeUndefined();
    expect(a.affectedSide).toBe('left');
    expect(a.wagnerGrade).toBe(4);
    expect(a.woundLocation).toBe('left toe(s)');
    expect(a.woundDuration).toBe(29);
    expect(a.monofilamentTest).toBe(true);
    expect(a.renalStatus).toEqual({ onDialysis: false, ckdStage: 3 });
    expect(a.comorbidities?.hba1c).toBe(9.4);
    expect(a.albumin).toBe(28);
    expect(a.sepsis?.sepsisSeverity).toBe('none');
    // Never measured, never assumed.
    expect(a.dopplerFindings?.arterial.abi).toBeUndefined();
    expect(a.dopplerFindings?.arterial.waveform).toBeUndefined();
    expect(a.vibrationSense).toBeUndefined();
    expect(i.abi).toBeNull();
    expect(i.notRecorded).toEqual(expect.arrayContaining(['ABI (ankle and both brachial pressures) or toe pressure', 'Pedal Doppler waveform', 'Heart disease', 'Smoking']));
  });

  it('leaves blank answers blank: no kidney, albumin or infection answer means none in the assessment', () => {
    const i = dfuLimbSalvageInput({ [D('wagner')]: '2' }, adult({ ageYears: null }));
    expect(i.assessment.renalStatus).toBeUndefined();
    expect(i.assessment.albumin).toBeUndefined();
    expect(i.assessment.sepsis).toBeUndefined();
    expect(i.assessment.patientAge).toBeUndefined();
    expect(i.notRecorded).toEqual(expect.arrayContaining(['Kidney function', 'Serum albumin', 'Infection grade', 'Age (date of birth)']));
  });

  it('scores with the Limb Salvage engine itself, not a copy', () => {
    const d = dfuLimbSalvageDecision(measured, adult())!;
    expect(d.score).toEqual(calculateLimbSalvageScore(d.input.assessment));
  });

  it('does nothing before the ulcer is classified', () => {
    expect(dfuLimbSalvageDecision({ 'core.albumin': 30 }, adult())).toBeNull();
    expect(contextFor(dfu, 'wound_review', { 'core.albumin': 30 }).scores[LIMB_SALVAGE_SCORE_ID]).toBeUndefined();
  });
});

describe('the decision waits for measured blood flow', () => {
  it('holds the management and amputation level with no ABI or toe pressure', () => {
    const d = dfuLimbSalvageDecision(base, adult())!;
    expect(d.held).toBe(true);
    expect(d.management).toBeNull();
    expect(d.level).toBeNull();
    expect(d.options.some(o => o.recommended)).toBe(false);
    expect(d.options.map(o => o.id)).toEqual(expect.arrayContaining(['revascularization', 'minor_amputation', 'major_amputation', 'decline_all']));
    expect(d.input.holdReason).toBe(HOLD_TEXT);
  });

  it('shows the hold on the card and in the plan', () => {
    const card = contextFor(dfu, 'wound_review', base).scores[LIMB_SALVAGE_SCORE_ID];
    expect(card.total).toBe(dfuLimbSalvageDecision(base, adult())!.score.totalScore);
    expect(card.band?.label).toMatch(/measure abi or toe pressure first/);
    expect(card.flag).toBeUndefined();
    expect(lines(base).some(t => t.startsWith(`${HOLD_TEXT}:`))).toBe(true);
    expect(lines(base).some(t => t.startsWith('Limb salvage or amputation:'))).toBe(false);
  });

  it('decides from a toe pressure when there is no usable ABI (owner 27 Dec)', () => {
    const toe = dfuLimbSalvageDecision({ ...base, [D('toe_pressure')]: 25 }, adult())!;
    expect(toe.held).toBe(false);
    expect(toe.input.holdReason).toBeNull();
    expect(toe.input.toePressure).toBe(25);
    expect(toe.input.assessment.dopplerFindings?.arterial.toePressure).toBe(25);
    expect(toe.management).not.toBeNull();
    // A non-compressible ankle with a toe pressure: decided from the toe.
    const calcToe = dfuLimbSalvageDecision({ ...base, [D('ankle_pressure')]: 220, [D('brachial_r')]: 140, [D('toe_pressure')]: 70 }, adult())!;
    expect(calcToe.held).toBe(false);
    expect(calcToe.input.assessment.dopplerFindings?.arterial.abi).toBeUndefined();
  });

  it('still holds with a non-compressible ankle and no toe pressure, and says why', () => {
    const calcified = dfuLimbSalvageDecision({ ...base, [D('ankle_pressure')]: 220, [D('brachial_r')]: 140 }, adult())!;
    expect(calcified.held).toBe(true);
    expect(calcified.input.holdReason).toMatch(/non-compressible.*measure a toe pressure/);
    expect(calcified.input.assessment.dopplerFindings?.arterial.abi).toBeUndefined();
  });

  it('gives the Limb Salvage page’s own recommendation once the ABI is measured', () => {
    const d = dfuLimbSalvageDecision(measured, adult())!;
    expect(d.held).toBe(false);
    expect(d.input.abi).toBe(0.39);
    const scored = { ...d.input.assessment, limbSalvageScore: d.score };
    const level = recommendAmputationLevel(scored);
    expect(d.level).toBe(level);
    expect(d.management).toBe(determineManagement({ ...scored, recommendedAmputationLevel: level }));
    expect(d.options.some(o => o.recommended)).toBe(true);
    expect(lines(measured).some(t => t.startsWith('Limb salvage or amputation:'))).toBe(true);
    expect(lines(measured).some(t => t.startsWith(HOLD_TEXT))).toBe(false);
  });
});

describe('the care options', () => {
  it('reuses the existing amputation-discussion question in the limb salvage section', () => {
    expect(LIMB_SALVAGE_SECTION.fields.map(f => f.id)).toEqual([D('amputation_discussion'), D('care_option')]);
    expect(dfu.sections.wound_review).toContain(LIMB_SALVAGE_SECTION);
    expect(dfu.sections.follow_up).toContain(LIMB_SALVAGE_SECTION);
  });

  it('puts the chosen option in the plan', () => {
    const t = lines({ ...measured, [D('care_option')]: 'mdt_review' });
    expect(t).toContain(`Care option chosen by the patient and family: ${CARE_OPTION_LABEL.mdt_review}`);
  });

  it('asks for the choice while none is recorded', () => {
    expect(lines(base).some(t => t.startsWith('Discuss the limb salvage care options'))).toBe(true);
  });
});

describe('the linked Limb Salvage assessment', () => {
  beforeEach(() => { tables.limb.clear(); tables.patients.clear(); });

  const review = (answers: EncounterAnswers, status: StoredProcedureReview['status'] = 'draft') => ({
    id: 'enc-fictional-1', patientId: 'pt-fictional-1', hospitalId: 'hospital-1',
    procedureReview: { moduleId: DFU_MODULE_ID, phase: 'wound_review', answers, status } as StoredProcedureReview,
  }) as ClinicalEncounter & { procedureReview: StoredProcedureReview };

  it('saves one record per review, then updates it, and records the care option', async () => {
    tables.patients.set('pt-fictional-1', { dateOfBirth: '1962-03-01', gender: 'female' });
    const id = await saveLinkedLimbSalvage(review(base), { id: 'user-1', name: 'Dr Test' });
    expect(id).toBe(dfuLimbSalvageRecordId('enc-fictional-1'));
    const first = tables.limb.get(id!) as LimbSalvageAssessment;
    expect(first.encounterId).toBe('enc-fictional-1');
    expect(first.status).toBe('draft');
    expect(first.notes).toMatch(/Created from the diabetic foot ulcer review/);
    expect(first.recommendedManagement).toBeUndefined();
    expect(first.recommendedAmputationLevel).toBeUndefined();

    await saveLinkedLimbSalvage(review({ ...measured, [D('care_option')]: 'minor_amputation' }, 'signed'), { id: 'user-1' });
    expect(tables.limb.size).toBe(1);
    const second = tables.limb.get(id!) as LimbSalvageAssessment;
    expect(second.status).toBe('completed');
    expect(second.recommendedManagement).toBeDefined();
    expect(second.treatmentConsent?.selectedOption).toBe('minor_amputation');
    expect(second.treatmentConsent?.patientUnderstands).toBe(false);
    expect(new Date(second.createdAt).getTime()).toBe(new Date(first.createdAt).getTime());
  });

  it('writes nothing for other reviews or a review marked in error', async () => {
    const other = { ...review(base), procedureReview: { ...review(base).procedureReview, moduleId: 'pressure_sore_review' } };
    expect(await saveLinkedLimbSalvage(other, { id: 'u' })).toBeNull();
    expect(await saveLinkedLimbSalvage(review(base, 'entered_in_error'), { id: 'u' })).toBeNull();
    expect(tables.limb.size).toBe(0);
  });
});
