/**
 * Follow-up visits for the condition reviews: carrying the last plan
 * forward, the wound trend, antibiotic step-down, stopping enoxaparin, the
 * tendon therapy stage, and the per-condition outpatient DVT wording.
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { PriorReview, ProcedureModule, ReviewPhase, WoundSeriesPoint } from '../types';
import { buildReviewPlan, planLines } from '../planBuilder';
import { adult, contextFor } from './fixtures';
import { composeTemplate } from '../engine';
import {
  FU_MODULES, HEALING_TARGET, courseDays, followUpFieldIds, followUpOf, tendonTherapyLine, woundTrend,
} from '../condition/followUp';
import { outpatientMovement } from '../condition/vte';
import { conditionReviewLinks, reviewedConditions } from '../condition/catalog';
import { DFU_MODULE_ID, diabeticFootUlcerReview as dfu } from '../procedures/limb_hand_burns/diabeticFootUlcerReview';
import { PRESSURE_SORE_MODULE_ID, pressureSoreReview as ps } from '../procedures/reconstruction/pressureSoreReview';
import { HAND_INFECTION_MODULE_ID } from '../procedures/limb_hand_burns/handInfectionReview';
import { TENDON_UL_MODULE_ID, tendonInjuryUpperLimbReview as ul } from '../procedures/limb_hand_burns/tendonInjuryUpperLimbReview';
import { TENDON_LL_MODULE_ID, tendonInjuryLowerLimbReview as ll } from '../procedures/limb_hand_burns/tendonInjuryLowerLimbReview';

const D = (x: string) => `${DFU_MODULE_ID}.${x}`;
const PS = (x: string) => `${PRESSURE_SORE_MODULE_ID}.${x}`;
const U = (x: string) => `${TENDON_UL_MODULE_ID}.${x}`;
const LL = (x: string) => `${TENDON_LL_MODULE_ID}.${x}`;

/** An admitted adult with a moderate (grade 3) infected forefoot ulcer: 70 kg, creatinine 80. */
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

/** The first review, built and stored as the follow-up will find it. */
function priorOf(m: ProcedureModule, answers: EncounterAnswers, at = FIRST_AT, phase: ReviewPhase = 'wound_review'): PriorReview {
  const plan = buildReviewPlan(contextFor(m, phase, answers)).plan;
  return { encounterId: `enc-${m.id}`, at, moduleId: m.id, phase, answers, scores: [], plan, linkedWoundId: 'w-1' };
}

function followUp(m: ProcedureModule, answers: EncounterAnswers, prior: PriorReview[], series?: WoundSeriesPoint[]) {
  const ctx = contextFor(m, 'follow_up', answers, adult(), prior);
  return buildReviewPlan(series ? { ...ctx, protocolExtra: { linkedWoundId: 'w-1', woundSeries: series } } : ctx).plan;
}
const linesOf = (p: ReturnType<typeof followUp>) => planLines(p).map(l => l.line);
const texts = (p: ReturnType<typeof followUp>) => linesOf(p).map(l => l.text);
const rxIds = (p: ReturnType<typeof followUp>) => linesOf(p).filter(l => l.rx).map(l => l.rx!.drugId);

const pt = (at: string, areaCm2: number | null, lengthCm: number | null = null, widthCm: number | null = null): WoundSeriesPoint =>
  ({ at, areaCm2, lengthCm, widthCm, traced: areaCm2 != null, source: 'wound_assessment' });

describe('the follow-up questions', () => {
  it('adds "Since the last review" to the follow-up phase of all five reviews, not to the first review', () => {
    for (const id of Object.values(FU_MODULES)) {
      const m = [dfu, ps, ul, ll].find(x => x.id === id);
      if (!m) continue;
      const fu = composeTemplate(m, 'follow_up').sections.map(s => s.title);
      const first = composeTemplate(m, 'wound_review').sections.map(s => s.title);
      expect(fu, id).toContain('Since the last review');
      expect(first, id).not.toContain('Since the last review');
    }
    expect(followUpFieldIds(HAND_INFECTION_MODULE_ID)).toContain(`${HAND_INFECTION_MODULE_ID}.fu_antibiotic`);
  });
});

describe('carrying the last plan forward', () => {
  const prior = [priorOf(dfu, dfuFirst)];
  it('the first review prescribes enoxaparin and IV co-amoxiclav', () => {
    expect(rxIds(prior[0].plan!)).toEqual(expect.arrayContaining(['enoxaparin', 'amoxicillin_clavulanate']));
  });

  it('names the review it follows', () => {
    const ctx = contextFor(dfu, 'follow_up', dfuFirst, adult(), prior);
    expect(followUpOf(ctx)).toBe('Follow-up of the review on 2027-01-04');
    expect(followUpOf({ ...ctx, phase: 'wound_review' })).toBeNull();
  });

  it('turns a repeated prescription into a "Continue" line with no prescription (no second enoxaparin)', () => {
    const p = followUp(dfu, { ...dfuFirst, [D('fu_mobility')]: 'bed', [D('fu_antibiotic')]: 'iv', [D('fu_infection')]: 'same', [D('fu_antibiotic_days')]: 3 }, prior);
    expect(rxIds(p)).not.toContain('enoxaparin');
    expect(texts(p).some(t => /^Continue \(prescribed 2027-01-04\): .*[Ee]noxaparin/.test(t))).toBe(true);
  });

  it('a second follow-up still sees the medicines carried by the first (no re-prescribing)', () => {
    const fu1Answers = { ...dfuFirst, [D('fu_mobility')]: 'bed' };
    const fu1Plan = followUp(dfu, fu1Answers, prior);
    expect(rxIds(fu1Plan)).toEqual([]);
    const fu1: PriorReview = { encounterId: 'enc-fu1', at: '2027-01-18T09:00:00Z', moduleId: dfu.id, phase: 'follow_up', answers: fu1Answers, scores: [], plan: fu1Plan };
    // Still in bed: enoxaparin and paracetamol continue, dated from the first review.
    const still = followUp(dfu, fu1Answers, [fu1, ...prior]);
    expect(rxIds(still)).toEqual([]);
    expect(texts(still).some(t => /^Continue \(prescribed 2027-01-04\): .*[Ee]noxaparin/.test(t))).toBe(true);
    expect(texts(still).some(t => /^Continue \(prescribed 2027-01-04\): .*[Pp]aracetamol/.test(t))).toBe(true);
    // Walking: enoxaparin stops.
    const walking = followUp(dfu, { ...dfuFirst, [D('fu_mobility')]: 'full' }, [fu1, ...prior]);
    expect(texts(walking)).toContain('Stop enoxaparin: walking about normally');
    expect(rxIds(walking)).not.toContain('enoxaparin');
  });

  it('says when there is no earlier review to follow', () => {
    const p = followUp(dfu, dfuFirst, []);
    expect(texts(p).some(t => /No earlier review of this condition was found/.test(t))).toBe(true);
  });

  it('rebuilds the meal plan for today\'s weight and asks for a dietitian after 5% loss', () => {
    const p = followUp(dfu, { ...dfuFirst, 'core.weight_kg': 66 }, prior);
    const l = linesOf(p).find(x => /Meal plan rebuilt for today's weight 66 kg/.test(x.text));
    expect(l?.text).toMatch(/70 kg on 2027-01-04; -5\.7%\): weight loss of 5% or more — dietitian review/);
    expect(l?.priority).toBe('urgent');
    const small = followUp(dfu, { ...dfuFirst, 'core.weight_kg': 69 }, prior);
    expect(texts(small).find(t => /Meal plan rebuilt/.test(t))).not.toMatch(/dietitian/);
  });
});

describe('antibiotics at follow-up', () => {
  const prior = [priorOf(dfu, dfuFirst)];
  const fu = (a: EncounterAnswers) => followUp(dfu, { ...dfuFirst, [D('fu_mobility')]: 'bed', ...a }, prior);

  it('steps IV co-amoxiclav down to oral when better, afebrile and taking tablets', () => {
    const p = fu({ [D('fu_infection')]: 'better', [D('fu_antibiotic')]: 'iv', [D('fu_oral_ok')]: 'yes', [D('fu_afebrile')]: 'yes', [D('fu_antibiotic_days')]: 5 });
    const rx = linesOf(p).filter(l => l.rx?.drugId === 'amoxicillin_clavulanate').map(l => l.rx!);
    expect(rx).toHaveLength(1);
    expect(rx[0]).toMatchObject({ dose: '625 mg', frequency: 'tds', route: 'oral', duration: 'the rest of the course' });
    expect(texts(p).some(t => /^Continue .*[Cc]o-amoxiclav.*IV/i.test(t))).toBe(false);
  });

  it('asks rather than assumes when the step-down questions are unanswered', () => {
    const p = fu({ [D('fu_infection')]: 'better', [D('fu_antibiotic')]: 'iv', [D('fu_antibiotic_days')]: 5 });
    expect(texts(p).some(t => /Record whether the patient can take tablets and has been afebrile/.test(t))).toBe(true);
    expect(linesOf(p).some(l => l.rx?.route === 'oral' && l.rx.drugId === 'amoxicillin_clavulanate')).toBe(false);
  });

  it('stops the antibiotic when the soft-tissue infection has resolved', () => {
    const p = fu({ [D('fu_infection')]: 'resolved', [D('fu_antibiotic')]: 'oral', [D('fu_antibiotic_days')]: 10 });
    expect(texts(p).some(t => /^Stop the antibiotic: the soft-tissue infection has resolved/.test(t))).toBe(true);
    expect(texts(p).some(t => /^Continue .*amoxicillin/i.test(t))).toBe(false);
  });

  it('escalates when worse, with same-day surgical review and a deep culture', () => {
    const p = fu({ [D('fu_infection')]: 'worse', [D('fu_antibiotic')]: 'iv', [D('fu_culture')]: 'not_sent' });
    const t = linesOf(p);
    expect(t.find(l => /^Escalate: infection worse on treatment/.test(l.text))?.priority).toBe('urgent');
    expect(t.some(l => /Same-day surgical review/.test(l.text))).toBe(true);
    expect(t.some(l => /Send a deep tissue or pus culture/.test(l.text))).toBe(true);
  });

  it('changes the antibiotic for a resistant organism', () => {
    const p = fu({ [D('fu_infection')]: 'same', [D('fu_antibiotic')]: 'iv', [D('fu_culture')]: 'resistant', [D('fu_organism')]: 'Pseudomonas (fictional)' });
    expect(texts(p).some(t => /Change the antibiotic to one the organism is sensitive to \(Pseudomonas \(fictional\)\)/.test(t))).toBe(true);
  });

  it('stops for an allergic reaction', () => {
    const p = fu({ [D('fu_infection')]: 'better', [D('fu_antibiotic')]: 'iv', [D('fu_adverse')]: ['allergic'], [D('fu_antibiotic_days')]: 2 });
    expect(texts(p).some(t => /^Stop the antibiotic now: allergic reaction/.test(t))).toBe(true);
  });

  it('asks for the antibiotic route when it is not recorded', () => {
    const p = fu({});
    expect(texts(p).some(t => /Record whether the patient is still on the antibiotic/.test(t))).toBe(true);
  });

  it('reads the planned course length', () => {
    expect(courseDays('14 days')).toBe(14);
    expect(courseDays('6 weeks')).toBe(42);
    expect(courseDays('to complete the course')).toBeNull();
    expect(courseDays(undefined)).toBeNull();
  });
});

describe('DVT prophylaxis at follow-up', () => {
  const prior = [priorOf(dfu, dfuFirst)];
  it('stops enoxaparin once walking about normally, with no new prescription', () => {
    const p = followUp(dfu, { ...dfuFirst, [D('fu_mobility')]: 'full' }, prior);
    expect(texts(p)).toContain('Stop enoxaparin: walking about normally');
    expect(rxIds(p)).not.toContain('enoxaparin');
    expect(texts(p).some(t => /^Continue .*[Ee]noxaparin/.test(t))).toBe(false);
  });
  it('stops enoxaparin for an outpatient with no leg immobilisation', () => {
    const p = followUp(dfu, { ...dfuFirst, [D('care_setting')]: 'outpatient', [D('fu_mobility')]: 'partly' }, prior);
    expect(texts(p)).toContain('Stop enoxaparin: an outpatient with no leg immobilisation');
  });
  it('keeps it while still in bed', () => {
    const p = followUp(dfu, { ...dfuFirst, [D('fu_mobility')]: 'bed' }, prior);
    expect(texts(p).some(t => /^Stop enoxaparin/.test(t))).toBe(false);
  });
});

describe('wound trend from the Wound Progress Monitor', () => {
  it('computes % smaller since the baseline, and the last review also against the baseline', () => {
    const t = woundTrend([pt('2027-01-01', 10), pt('2027-01-04', 8), pt('2027-01-29', 6)], FIRST_AT)!;
    expect(t.baseline.area).toBe(10);
    expect(t.lastVisit?.area).toBe(8);
    expect(t.sinceBaselinePct).toBe(40);
    expect(t.lastVisitPct).toBe(20); // 8 cm2 against the first 10 cm2, never 8 to 6 (25%)
    expect(t.weeks).toBeCloseTo(4, 0);
  });
  it('uses length × width × 0.785 when there is no tracing, and needs two points', () => {
    const t = woundTrend([pt('2027-01-01', null, 4, 2.5), pt('2027-01-15', null, 2, 2.5)])!;
    expect(t.baseline.area).toBe(7.9);
    expect(t.now.area).toBe(3.9);
    expect(woundTrend([pt('2027-01-01', 5)])).toBeNull();
    expect(woundTrend(undefined)).toBeNull();
  });

  it('flags a diabetic foot ulcer under 50% smaller after 4 weeks', () => {
    expect(HEALING_TARGET[DFU_MODULE_ID].pct).toBe(50);
    const prior = [priorOf(dfu, dfuFirst)];
    const slow = followUp(dfu, dfuFirst, prior, [pt('2027-01-01', 10), pt('2027-01-04', 9), pt('2027-02-01', 6)]);
    const l = linesOf(slow).find(x => /^Healing slower than expected/.test(x.text));
    expect(l?.priority).toBe('urgent');
    expect(l?.text).toMatch(/target 50% by 4 weeks/);
    expect(texts(slow).some(t => /Wound area 10 cm2 on 2027-01-01 → 6 cm2 on 2027-02-01: 40% smaller/.test(t))).toBe(true);
    const good = followUp(dfu, dfuFirst, prior, [pt('2027-01-01', 10), pt('2027-02-01', 4)]);
    expect(texts(good).some(t => /^Healing slower/.test(t))).toBe(false);
  });

  it('uses 40% for a pressure sore, and flags a wound larger than at the last review', () => {
    expect(HEALING_TARGET[PRESSURE_SORE_MODULE_ID].pct).toBe(40);
    const a: EncounterAnswers = {
      'core.weight_kg': 60, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.intake': 'normal', 'core.diabetes': 'none',
      [PS('care_setting')]: 'admitted', [PS('antibiotic_allergy')]: 'none', [PS('bleeding_risk')]: ['none'], [PS('platelets')]: 250, [PS('creatinine')]: 70,
      [PS('site')]: 'sacral', [PS('side')]: 'midline', [PS('stage')]: 'stage_3',
    };
    const prior = [priorOf(ps, a)];
    const p = followUp(ps, a, prior, [pt('2027-01-01', 10), pt('2027-01-04', 6.5), pt('2027-02-01', 7)]);
    expect(linesOf(p).find(x => /^Healing slower/.test(x.text))?.text).toMatch(/30% smaller after 4\.4 weeks; target 40% by 4 weeks/);
    expect(linesOf(p).find(x => /^The wound is larger than at the last review/.test(x.text))?.priority).toBe('urgent');
  });

  it('asks for a measurement when the monitor has fewer than two', () => {
    const p = followUp(dfu, dfuFirst, [priorOf(dfu, dfuFirst)]);
    expect(texts(p).some(t => /Measure the wound on the Wound Progress Monitor today/.test(t))).toBe(true);
  });
});

describe('tests requested at the last review', () => {
  it('shows a result that came back, and one still awaited', () => {
    const first = { ...dfuFirst, [`__fs:${D('platelets')}`]: 'req:fbc', [`__fs:${D('creatinine')}`]: 'req:u_e' };
    delete (first as Record<string, unknown>)[D('platelets')];
    delete (first as Record<string, unknown>)[D('creatinine')];
    const prior = [priorOf(dfu, first)];
    const now = { ...dfuFirst };
    delete (now as Record<string, unknown>)[D('creatinine')];
    const t = texts(followUp(dfu, now, prior));
    expect(t.some(x => /^Result back since the last review: .* — 250$/.test(x))).toBe(true);
    expect(t.some(x => /^Still awaited: .*\(requested on 2027-01-04\)/.test(x))).toBe(true);
  });
});

describe('tendon therapy stage by weeks since the repair', () => {
  const stage = (m: ProcedureModule, a: EncounterAnswers) => tendonTherapyLine(contextFor(m, 'follow_up', a))?.text ?? '';
  it('flexor repair stages', () => {
    const a = (w: number) => ({ [U('tendon')]: 'flexor', [U('weeks')]: w });
    expect(stage(ul, a(1))).toMatch(/^Flexor repair weeks 0–3/);
    expect(stage(ul, a(4))).toMatch(/^Flexor repair weeks 3–6/);
    expect(stage(ul, a(7))).toMatch(/^Flexor repair weeks 6–8/);
    expect(stage(ul, a(10))).toMatch(/^Flexor repair weeks 8–12/);
    expect(stage(ul, a(13))).toMatch(/^Flexor repair from 12 weeks/);
  });
  it('closed mallet and extensor repair stages', () => {
    const mallet = (w: number) => ({ [U('tendon')]: 'extensor', [U('injury_type')]: 'closed', [U('extensor_zone')]: 'I', [U('weeks')]: w });
    expect(stage(ul, mallet(3))).toMatch(/day and night/);
    expect(stage(ul, mallet(7))).toMatch(/night only/);
    expect(stage(ul, mallet(9))).toMatch(/splint finished/);
    expect(stage(ul, { [U('tendon')]: 'extensor', [U('injury_type')]: 'open', [U('weeks')]: 5 })).toMatch(/^Extensor repair weeks 4–6/);
  });
  it('Achilles and knee extensor stages', () => {
    const ach = (w: number) => ({ [LL('tendon')]: 'achilles', [LL('weeks')]: w });
    expect(stage(ll, ach(1))).toMatch(/^Achilles weeks 0–2: below-knee equinus cast, or a boot/);
    expect(stage(ll, ach(1))).not.toMatch(/DRAFT/);
    expect(stage(ll, ach(5))).toMatch(/^Achilles weeks 4–8/);
    expect(stage(ll, ach(9))).toMatch(/^Achilles weeks 8–10/);
    expect(stage(ll, ach(12))).toMatch(/^Achilles from 10 weeks/);
    expect(stage(ll, { [LL('tendon')]: 'patellar', [LL('weeks')]: 8 })).toMatch(/^Knee extensor repair weeks 6–12/);
  });
  it('asks for the weeks rather than guessing', () => {
    expect(stage(ul, { [U('tendon')]: 'flexor' })).toMatch(/^Record the weeks since the repair/);
    expect(tendonTherapyLine(contextFor(dfu, 'follow_up', {}))).toBeNull();
  });
});

describe('patient page chips', () => {
  it('offers follow-up and new episode once a review of that condition exists', () => {
    const reviewed = reviewedConditions([
      { procedureReview: { moduleId: DFU_MODULE_ID, status: 'submitted' } },
      { procedureReview: { moduleId: PRESSURE_SORE_MODULE_ID, status: 'entered_in_error' } },
      { procedureReview: { moduleId: 'not_a_condition', status: 'submitted' } },
      {},
    ]);
    expect([...reviewed]).toEqual([DFU_MODULE_ID]);
    const links = conditionReviewLinks('P1', reviewed);
    const dfuLinks = links.filter(l => l.id.startsWith(`condition:${DFU_MODULE_ID}`));
    expect(dfuLinks.map(l => l.label)).toEqual(['Diabetic foot ulcer: follow-up', 'Diabetic foot ulcer: new episode']);
    expect(dfuLinks[0].href).toMatch(/follow_up/);
    expect(dfuLinks[1].href).toMatch(/wound_review/);
    expect(links.find(l => l.id === `condition:${PRESSURE_SORE_MODULE_ID}`)?.label).toBe('Pressure sore');
  });
});

describe('outpatient DVT wording per condition', () => {
  it('mentions offloading only for the diabetic foot ulcer and the pressure sore', () => {
    expect(outpatientMovement(DFU_MODULE_ID)).toMatch(/offloading/);
    expect(outpatientMovement(PRESSURE_SORE_MODULE_ID)).toMatch(/keeping weight off the sore/);
    for (const id of [TENDON_UL_MODULE_ID, TENDON_LL_MODULE_ID, HAND_INFECTION_MODULE_ID]) expect(outpatientMovement(id)).not.toMatch(/offloading/);
    expect(outpatientMovement(TENDON_UL_MODULE_ID)).toMatch(/joints you are allowed to move, as the splint allows/);
    expect(outpatientMovement(TENDON_LL_MODULE_ID)).toMatch(/cast, boot or brace allows/);
  });
  it('the tendon plan uses the tendon wording', () => {
    const a: EncounterAnswers = {
      'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.intake': 'normal', 'core.diabetes': 'none',
      [U('care_setting')]: 'outpatient', [U('antibiotic_allergy')]: 'none', [U('bleeding_risk')]: ['none'], [U('platelets')]: 250, [U('creatinine')]: 80,
      [U('side')]: 'right', [U('tendon')]: 'flexor', [U('digits')]: ['index'], [U('flexor_zone')]: 'II', [U('injury_type')]: 'open',
    };
    const t = planLines(buildReviewPlan(contextFor(ul, 'wound_review', a)).plan).map(l => l.line.text);
    const vte = t.find(x => /^No pharmacological VTE prophylaxis as an outpatient/.test(x));
    expect(vte).toMatch(/as the splint allows, and drink to the fluid target/);
    expect(vte).not.toMatch(/offloading/);
  });
});
