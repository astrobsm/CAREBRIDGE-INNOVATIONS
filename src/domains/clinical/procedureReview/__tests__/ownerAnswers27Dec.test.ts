/**
 * The owner's answers of 27 Dec 2026 (questions of PRs #273 and #274):
 * the diabetic wound support set confirmed (Neurovite caution added; first
 * wound review only, the course continued at follow-up until its length has
 * passed), pentoxifylline and triamcinolone as real prescriptions in the
 * venous leg ulcer and keloid / scar reviews (one line each), and the
 * dressing protocol's indolent extras and material amounts confirmed.
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { PriorReview, ProcedureModule, ReviewPatient, ReviewPhase } from '../types';
import { buildReviewPlan, planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_DRUG_IDS } from '../condition/rx';
import {
  DIABETIC_WOUND_OWNER_CONFIRMED, NEUROVITE_CAUTION,
} from '../core/diabeticWoundBundle';
import { recordFacts } from '../coreRules';
import { recordFacts as recordFactsCore } from '../core/recordFacts';
import { INDOLENT_EXTRAS_CONFIRMED, MATERIAL_AMOUNTS_CONFIRMED, phaseProtocol } from '../dressingProtocol';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { VLU_MODULE_ID, venousLegUlcerReview as vlu } from '../procedures/wound/venousLegUlcerReview';
import { KELOID_REVIEW_MODULE_ID, keloidScarReview as keloid } from '../procedures/oncology/keloidScarReview';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const V = (x: string) => `${VLU_MODULE_ID}.${x}`;
const K = (x: string) => `${KELOID_REVIEW_MODULE_ID}.${x}`;

const lines = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) =>
  planLines(planFor(m, phase, a, p).plan).map(l => l.line);
const rxOf = (ls: ReturnType<typeof lines>, id: string) => ls.filter(l => l.rx?.drugId === id);

const shared = (F: (x: string) => string, diabetes = 'none'): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': diabetes,
  [F('care_setting')]: 'outpatient', [F('antibiotic_allergy')]: 'none', [F('bleeding_risk')]: ['none'], [F('platelets')]: 250, [F('creatinine')]: 80,
});

/** A right calf venous ulcer, ABPI 1.0 (as in the stage 4 tests). */
const vluFull = (diabetes = 'none'): EncounterAnswers => ({
  ...shared(V, diabetes), [V('side')]: 'right', [V('site')]: 'calf', [V('ulcer_depth')]: 'fat', [V('weeks')]: 10, [V('episode')]: 'first',
  [V('cause')]: 'varicose', [V('venous_signs')]: ['varicose', 'oedema', 'pigmentation'], [V('atypical')]: ['none'],
  [V('abpi')]: 1.0, [V('pulses')]: 'present', [V('rest_pain')]: 'no', [V('neuropathy')]: 'normal', [V('duplex')]: 'superficial',
});

/** An earlobe keloid planned for a steroid series (as in the stage 5 tests). */
const earKeloid: EncounterAnswers = {
  ...shared(K), [K('scar_kind')]: 'keloid', [K('months')]: 18, [K('site')]: 'earlobe', [K('cause')]: 'piercing', [K('size_cm')]: 3,
  [K('number')]: 'single', [K('previous')]: ['none'], [K('plan')]: 'steroid',
};

/** A diabetic forefoot ulcer, moderate infection (as in the follow-up tests). */
const dfuFirst: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate',
  'core.caprini': ['malignancy', 'patient_confined_bed'], 'core.intake': 'normal',
  [D('care_setting')]: 'admitted', [D('antibiotic_allergy')]: 'none', [D('bleeding_risk')]: ['none'],
  [D('platelets')]: 250, [D('creatinine')]: 80,
  [D('recent_antibiotics')]: 'no', [D('mrsa_risk')]: 'no', [D('pseudomonas_risk')]: 'no',
  [D('diabetes_type')]: 'type_2', [D('side')]: 'right', [D('region')]: 'forefoot', [D('ulcer_depth')]: 'fat',
  [D('infection_grade')]: '3',
};
const FIRST_AT = '2027-01-04T09:00:00Z';
const after = (days: number) => new Date(Date.parse('2027-01-04T00:00:00Z') + days * 86_400_000 + 12 * 3_600_000);

function priorOf(m: ProcedureModule, answers: EncounterAnswers, at = FIRST_AT): PriorReview {
  const plan = buildReviewPlan(contextFor(m, 'wound_review', answers)).plan;
  return { encounterId: `enc-${m.id}`, at, moduleId: m.id, phase: 'wound_review', answers, scores: [], plan, linkedWoundId: 'w-1' };
}
function followUpAt(m: ProcedureModule, answers: EncounterAnswers, prior: PriorReview[], now: Date) {
  return buildReviewPlan({ ...contextFor(m, 'follow_up', answers, adult(), prior), now }).plan;
}
const diabetesLines = (p: ReturnType<typeof followUpAt>) => (p.comorbidities.find(c => c.condition === 'Diabetes')?.actions ?? []).map(l => l.text);

describe('the diabetic wound support set (owner-confirmed 27 Dec)', () => {
  it('records the confirmation', () => {
    expect(DIABETIC_WOUND_OWNER_CONFIRMED).toBe('2026-12-27');
  });
  it('keeps Neurovite Forte twice daily for 3 weeks, with the do-not-continue caution', () => {
    const neuro = rxOf(lines(dfu, dfuFirst), 'neurovite_forte');
    expect(neuro).toHaveLength(1);
    expect(neuro[0].rx).toMatchObject({ dose: '1 tablet', frequency: 'bd', duration: '3 weeks' });
    expect(neuro[0].text).toContain(NEUROVITE_CAUTION);
    expect(neuro[0].text).toMatch(/do not continue beyond 3 weeks: Neurovit Forte has 250 mg vitamin B6 per tablet/);
  });
  it('recordFacts moved to core/recordFacts.ts and is still exported by coreRules', () => {
    expect(recordFacts).toBe(recordFactsCore);
  });
});

describe('the set at follow-up: continued to the end of its course, never restarted', () => {
  const prior = [priorOf(dfu, dfuFirst)];
  it('the first review prescribes the set under Diabetes', () => {
    const first = prior[0].plan!.comorbidities.find(c => c.condition === 'Diabetes')!.actions.filter(l => l.rx).map(l => l.rx!.drugId);
    expect(first).toEqual(expect.arrayContaining(['vitamin_a', 'ascorbic_acid', 'astyfer', 'pentoxifylline', 'neurovite_forte']));
  });
  it('day 10: every medicine of the set is a "Continue" line under Diabetes, with no new prescription', () => {
    const p = followUpAt(dfu, dfuFirst, prior, after(10));
    const ids = planLines(p).map(l => l.line).filter(l => l.rx).map(l => l.rx!.drugId);
    for (const id of ['vitamin_a', 'ascorbic_acid', 'astyfer', 'pentoxifylline', 'neurovite_forte']) expect(ids, id).not.toContain(id);
    const dm = diabetesLines(p);
    for (const name of ['Vitamin A', 'Vitamin C', 'Astyfer', 'Pentoxifylline', 'Neurovite Forte']) {
      expect(dm.some(t => t.startsWith('Continue (prescribed 2027-01-04): ' + name)), name).toBe(true);
    }
  });
  it('day 22: the 3-week medicines are finished (not restarted); Astyfer (4 weeks) continues', () => {
    const dm = diabetesLines(followUpAt(dfu, dfuFirst, prior, after(22)));
    for (const name of ['Vitamin A', 'Vitamin C', 'Pentoxifylline', 'Neurovite Forte']) {
      expect(dm.some(t => t.startsWith('Course finished (started 2027-01-04, 3 weeks): ' + name)), name).toBe(true);
      expect(dm.some(t => t.startsWith('Continue (prescribed 2027-01-04): ' + name)), name).toBe(false);
    }
    expect(dm.some(t => t.startsWith('Continue (prescribed 2027-01-04): Astyfer'))).toBe(true);
  });
  it('day 29: Astyfer is finished too', () => {
    const dm = diabetesLines(followUpAt(dfu, dfuFirst, prior, after(29)));
    expect(dm.some(t => t.startsWith('Course finished (started 2027-01-04, 4 weeks): Astyfer'))).toBe(true);
  });
  it('the running enoxaparin is not ended by its "usually at least 7 days" wording', () => {
    const p = followUpAt(dfu, { ...dfuFirst, [D('fu_mobility')]: 'bed' }, prior, after(10));
    expect(planLines(p).some(l => /^Course finished .*[Ee]noxaparin/.test(l.line.text))).toBe(false);
  });
});

describe('venous leg ulcer: pentoxifylline as a real prescription', () => {
  it('in the formulary and the condition drug list', () => {
    expect(CONDITION_DRUG_IDS).toContain('pentoxifylline');
    expect(BNF_DRUG_DATABASE.some(d => d.id === 'pentoxifylline')).toBe(true);
  });
  it('an adult without diabetes: 400 mg three times daily with compression, editable (PlanLine.rx), no "Option:" text', () => {
    const ls = lines(vlu, vluFull());
    const px = rxOf(ls, 'pentoxifylline');
    expect(px).toHaveLength(1);
    expect(px[0].rx).toMatchObject({ dose: '400 mg', frequency: 'tds', route: 'oral' });
    expect(px[0].text).toMatch(/^Pentoxifylline 400 mg by mouth three times daily \(with compression; continue while the ulcer is healing and review at each visit\)/);
    expect(ls.some(l => /^Option: pentoxifylline/.test(l.text))).toBe(false);
  });
  it('an adult with diabetes: one pentoxifylline line only (the set\'s 3-week course)', () => {
    const px = rxOf(lines(vlu, vluFull('oral')), 'pentoxifylline');
    expect(px).toHaveLength(1);
    expect(px[0].rx?.duration).toBe('3 weeks');
  });
  it('withheld with bleeding, the same check as the set', () => {
    const ls = lines(vlu, { ...vluFull(), [V('bleeding_risk')]: ['active_bleeding'] });
    expect(rxOf(ls, 'pentoxifylline')).toEqual([]);
    expect(ls.some(l => /^Pentoxifylline withheld: active bleeding/.test(l.text))).toBe(true);
  });
  it('under 18: not prescribed; age unknown: asks for it', () => {
    expect(rxOf(lines(vlu, vluFull(), 'wound_review', adult({ ageYears: 16 })), 'pentoxifylline')).toEqual([]);
    const unknown = lines(vlu, vluFull(), 'wound_review', adult({ ageYears: null }));
    expect(rxOf(unknown, 'pentoxifylline')).toEqual([]);
    expect(unknown.some(l => /record the age to prescribe it/.test(l.text))).toBe(true);
  });
});

describe('keloid: triamcinolone as a real prescription, one line', () => {
  it('in the formulary and the condition drug list', () => {
    expect(CONDITION_DRUG_IDS).toContain('triamcinolone_acetonide');
    expect(BNF_DRUG_DATABASE.some(d => d.id === 'triamcinolone_acetonide')).toBe(true);
  });
  it('adult: up to 40 mg into the scar, once (this session); the module\'s own text line is gone', () => {
    const ls = lines(keloid, earKeloid);
    const tr = rxOf(ls, 'triamcinolone_acetonide');
    expect(tr).toHaveLength(1);
    expect(tr[0].rx).toMatchObject({ dose: 'up to 40 mg', route: 'intralesional', frequency: 'stat' });
    expect(tr[0].text).toMatch(/^Triamcinolone acetonide up to 40 mg into the scar \(intralesional\) once now/);
    expect(ls.some(l => /^Intralesional triamcinolone 10–40 mg\/mL into the keloid/.test(l.text))).toBe(false);
    expect(ls.filter(l => /triamcinolone/i.test(l.text) && /mg\/mL/.test(l.text) && !/5-fluorouracil/.test(l.text))).toHaveLength(1);
  });
  it('child 25 kg: up to 25 mg', () => {
    const tr = rxOf(lines(keloid, { ...earKeloid, 'core.weight_kg': 25 }, 'wound_review', adult({ ageYears: 8 })), 'triamcinolone_acetonide');
    expect(tr[0].rx?.dose).toBe('up to 25 mg');
  });
  it('a once-only session is not carried to the next visit as "Continue"', () => {
    const prior = [priorOf(keloid, earKeloid)];
    const p = followUpAt(keloid, earKeloid, prior, after(35));
    expect(planLines(p).some(l => /^Continue .*Triamcinolone/i.test(l.line.text))).toBe(false);
  });
});

describe('dressing protocol answers (owner-confirmed 27 Dec)', () => {
  it('indolent extras confirmed, alternate day; material amounts confirmed', () => {
    expect(INDOLENT_EXTRAS_CONFIRMED).toBe(true);
    expect(MATERIAL_AMOUNTS_CONFIRMED).toBe(true);
    const p = phaseProtocol('indolent');
    expect(p.frequency).toBe(phaseProtocol('repair').frequency);
    expect(p.draftSteps).toEqual([]);
    expect(p.steps.join(' ')).not.toContain('DRAFT');
  });
});
