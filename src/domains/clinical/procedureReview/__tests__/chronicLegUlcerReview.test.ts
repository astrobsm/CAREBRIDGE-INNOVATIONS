/**
 * Chronic leg ulcer review (owner request 30 Dec 2026): one short review for
 * any chronic leg ulcer that ranks every cause, hands over to the cause's own
 * review with the answers carried, and plans biopsy, vascular referral and
 * compression safely. DRAFT rules awaiting owner sign-off. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { PriorReview, ReviewPatient, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { composeTemplate } from '../engine';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_REVIEWS, conditionReviewLinks } from '../condition/catalog';
import { FU_MODULES, HEALING_TARGET } from '../condition/followUp';
import { CONDITION_HANDOUT_MODULES, CONDITION_HANDOUT_WORDING_CONFIRMED, CONDITION_TEXT } from '../condition/handoutText';
import { buildConditionHandout } from '../condition/handout';
import { mustNotMissId, mustReviewIds, treatmentGaps } from '../governance';
import { HANDOFF_CARRY, handoffCarried } from '../condition/handoffCarry';
import { carriedForward } from '../records';
import {
  CLU_CONFIRMED_CODES, CLU_RULES_CONFIRMED, CLU_REVIEW_ID, biopsyTriggers, chronicLegUlcerReview as clu, cluFacts, rankCauses, urgentVascular,
} from '../procedures/wound/chronicLegUlcerReview';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const C = (x: string) => `${CLU_REVIEW_ID}.${x}`;
const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));

const plan = (a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(clu, phase, a, p).plan;
const texts = (a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(a, phase, p)).map(l => l.line.text);
const has = (a: EncounterAnswers, re: RegExp, phase?: ReviewPhase, p?: ReviewPatient) => texts(a, phase, p).some(t => re.test(t));
const facts = (a: EncounterAnswers, p: ReviewPatient = adult()) => cluFacts({ answers: a, patient: p });
const top = (a: EncounterAnswers, p?: ReviewPatient) => rankCauses(facts(a, p))[0];

const shared: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal', 'core.diabetes': 'none',
  'core.haemoglobinopathy': 'aa',
  [C('care_setting')]: 'outpatient', [C('antibiotic_allergy')]: 'none', [C('bleeding_risk')]: ['none'], [C('platelets')]: 250, [C('creatinine')]: 80,
  [C('side')]: 'right', [C('site')]: 'ankle', [C('weeks')]: 10, [C('ulcer_depth')]: 'fat', [C('count')]: 'one',
  [C('base')]: ['granulation'], [C('surround')]: ['none'], [C('pain')]: ['aching_eased_raising'], [C('onset')]: 'spontaneous',
  [C('history')]: ['none'], [C('drugs')]: ['none'], [C('good_care_12w')]: 'no', [C('pulses')]: 'present', [C('neuropathy')]: 'normal',
  [C('swelling')]: 'none', [C('red_flags')]: ['none'], [C('hiv')]: 'negative',
};

/** A 58-year-old with a gaiter ulcer, brown staining, varicose veins and a normal ABPI. */
const venous: EncounterAnswers = {
  ...shared, [C('edge')]: 'sloping', [C('surround')]: ['haemosiderin', 'lipodermatosclerosis'], [C('history')]: ['varicose'],
  [C('swelling')]: 'pitting', [C('abpi')]: 1.0,
};
/** A smoker with a punched-out foot ulcer, absent pulses, rest pain, ABPI 0.4. */
const arterial: EncounterAnswers = {
  ...shared, 'core.smoking': 'current', [C('site')]: 'foot_other', [C('edge')]: 'punched_out', [C('base')]: ['pale_dry'], [C('surround')]: ['shiny_hairless'],
  [C('pain')]: ['rest_night'], [C('pulses')]: 'absent', [C('abpi')]: 0.4,
};
/** A 14-year-old from a riverside farming community: a painless lump that broke down, widely undermined. */
const buruli: EncounterAnswers = {
  ...shared, [C('onset')]: 'nodule', [C('edge')]: 'undermined_wide', [C('pain')]: ['painless'], [C('exposure')]: ['buruli_area'], [C('abpi')]: 1.1,
};
/** An ulcer in an old burn scar for two years, rolled edge, bleeding. */
const marjolin: EncounterAnswers = {
  ...shared, [C('weeks')]: 104, [C('onset')]: 'scar', [C('edge')]: 'rolled_everted', [C('base')]: ['overgranulation'], [C('history')]: ['old_burn'],
  [C('red_flags')]: ['rapid_growth'], [C('abpi')]: 1.0,
};
/** A woman with ulcerative colitis: a painful pustule that broke down fast, violet undermined edge. */
const pyoderma: EncounterAnswers = {
  ...shared, [C('onset')]: 'pustule', [C('edge')]: 'undermined_violaceous', [C('history')]: ['ibd'], [C('pain')]: ['severe'], [C('abpi')]: 1.05,
};
const teen = adult({ ageYears: 14, sex: 'male' });
const woman = adult({ ageYears: 35, sex: 'female' });

describe('chronic leg ulcer review: registration', () => {
  it('is a governed condition module with a chip, awaiting owner sign-off', () => {
    expect(getModule(CLU_REVIEW_ID)?.condition?.chipLabel).toBe('Chronic leg ulcer');
    expect(getModule(CLU_REVIEW_ID)?.governance).toBeTruthy();
    expect(CONDITION_REVIEWS.find(c => c.moduleId === CLU_REVIEW_ID)).toEqual({ moduleId: CLU_REVIEW_ID, label: 'Chronic leg ulcer', built: true, ownerConfirmed: null });
    expect(conditionReviewLinks('p1').some(l => l.id === `condition:${CLU_REVIEW_ID}`)).toBe(true);
    expect(CLU_RULES_CONFIRMED).toBe(false);
    expect(plan(venous).cautions.some(c => /draft rules from guidelines/i.test(c))).toBe(true);
  });

  it('keeps the ABPI, red flags and the history as must-review, with the five must-not-miss diagnoses', () => {
    const ids = mustReviewIds(clu, 'wound_review');
    for (const x of ['abpi', 'edge', 'history', 'red_flags', 'pulses', 'swelling']) expect(ids).toContain(C(x));
    for (const x of ['malignancy', 'arterial', 'osteomyelitis', 'nsti', 'buruli']) expect(ids).toContain(mustNotMissId(CLU_REVIEW_ID, x));
    const fields = new Set(composeTemplate(clu, 'wound_review').sections.flatMap(s => s.fields.map(f => f.id)));
    for (const id of mustReviewIds(clu, 'wound_review')) expect(fields.has(id), id).toBe(true);
  });

  it('keeps the rarer causes in a "More detail" section', () => {
    const s = composeTemplate(clu, 'wound_review').sections.find(x => x.id === C('workup'));
    expect(s?.detail).toBe(true);
  });

  it('has a handout in every language, English wording not yet confirmed', () => {
    expect(CONDITION_HANDOUT_MODULES[CLU_REVIEW_ID]).toBe('chronic_leg_ulcer');
    expect(CONDITION_HANDOUT_WORDING_CONFIRMED.chronic_leg_ulcer).toBe(false);
    for (const l of ['en', 'pcm', 'ig', 'yo', 'ha'] as const) {
      const t = CONDITION_TEXT.chronic_leg_ulcer[l];
      expect(t.title && t.what, l).toBeTruthy();
      expect(t.care, l).toHaveLength(5);
      expect(t.danger, l).toHaveLength(5);
    }
    const h = buildConditionHandout({ moduleId: CLU_REVIEW_ID, language: 'ha', plan: plan(venous), cups: null, dosesConfirmed: false });
    expect(h?.notes).toContain('Have a fluent speaker check this before use.');
  });

  it('never names Claude or AI on screen', () => {
    for (const ph of clu.phases) {
      const text = JSON.stringify(composeTemplate(clu, ph).sections.map(s => [s.title, s.intent, s.fields.map(f => [f.label, f.help, f.options])]));
      expect(text).not.toMatch(/\bClaude\b|\bAI\b|artificial intelligence/);
    }
  });

  it('follows up every 2 weeks and checks the healing rate (40% by 4 weeks)', () => {
    expect(FU_MODULES.clu).toBe(CLU_REVIEW_ID);
    expect(HEALING_TARGET[CLU_REVIEW_ID]).toMatchObject({ pct: 40, weeks: 4 });
    expect(clu.followUp?.follow_up?.[0].schedule).toEqual({ kind: 'next', startDay: 14, everyDays: 14, from: 'operation' });
  });
});

describe('chronic leg ulcer review: the cause screen', () => {
  it('ranks a venous ulcer first and hands over to the venous leg ulcer review', () => {
    expect(top(venous)).toMatchObject({ cause: 'venous', level: 'likely' });
    expect(has(venous, /Continue in the Venous leg ulcer review/)).toBe(true);
  });
  it('ranks an arterial ulcer, sends to the vascular surgeon today and blocks compression', () => {
    expect(top(arterial)?.cause).toBe('arterial');
    expect(urgentVascular(facts(arterial))).toEqual(expect.arrayContaining(['rest pain']));
    expect(has(arterial, /Vascular surgeon urgently/)).toBe(true);
    expect(has(arterial, /No compression: critical arterial disease/)).toBe(true);
  });
  it('suspects Buruli ulcer from the story, and confirms it from the PCR', () => {
    expect(rankCauses(facts(buruli, teen)).find(r => r.cause === 'buruli')?.level).toBe('likely');
    expect(rankCauses(facts({ ...buruli, [C('buruli_pcr')]: 'positive' }, teen))[0]).toMatchObject({ cause: 'buruli', level: 'confirmed' });
  });
  it('puts Marjolin ulcer first in an old burn scar and asks for a biopsy within 2 weeks', () => {
    expect(top(marjolin)?.cause).toBe('marjolin');
    expect(biopsyTriggers(facts(marjolin), 'wound_review', null).length).toBeGreaterThan(2);
    expect(has(marjolin, /^Biopsy within 2 weeks/)).toBe(true);
  });
  it('suspects pyoderma gangrenosum and forbids sharp debridement', () => {
    expect(top(pyoderma, woman)?.cause).toBe('pyoderma');
    expect(has(pyoderma, /No sharp debridement/, 'wound_review', woman)).toBe(true);
  });
  it('codes only a confirmed cause, never a suspected one', () => {
    const d = contextFor(clu, 'wound_review', marjolin);
    expect(JSON.stringify(d)).not.toContain('C44.722');
    const confirmed = { ...marjolin, [C('biopsy')]: 'scc' };
    expect(planLines(plan(confirmed)).length).toBeGreaterThan(0);
    expect(rankCauses(facts(confirmed))[0]).toMatchObject({ cause: 'marjolin', level: 'confirmed' });
  });
  it('every code it can produce is in the app\'s ICD-10-CM list', () => {
    const all = [
      ...Object.values(CLU_CONFIRMED_CODES), 'C44.722', 'C44.729', 'C44.721', 'C44.712', 'C44.719', 'C44.711', 'C43.71', 'C43.72', 'C43.70',
      ...['1', '2'].flatMap(side => ['1', '2', '3', '4', '5', '6', '9'].flatMap(depth => ['1', '2', '3', '4', '8', '9'].map(site => `L97.${site}${side}${depth}`))),
    ];
    for (const c of all) expect(codes.has(c as string), c).toBe(true);
  });
});

describe('chronic leg ulcer review: compression is always decided', () => {
  it('no compression until the ABPI is measured (a blank ABPI is never normal)', () => {
    const { [C('abpi')]: _drop, ...noAbpi } = venous;
    expect(has(noAbpi, /No compression until the ABPI is measured/)).toBe(true);
  });
  it('full compression for a venous ulcer with ABPI 0.8–1.3', () => {
    expect(has(venous, /Full compression can be used/)).toBe(true);
  });
  it('reduced compression only for ABPI 0.5–0.79, and a vascular referral', () => {
    const a = { ...venous, [C('abpi')]: 0.65 };
    expect(has(a, /Reduced compression only/)).toBe(true);
    expect(has(a, /^Vascular surgeon$/)).toBe(true);
    expect(rankCauses(facts(a)).some(r => r.cause === 'mixed')).toBe(true);
  });
  it('no compression above 1.3 (calcified) or with a new painful swollen leg', () => {
    expect(has({ ...venous, [C('abpi')]: 1.5 }, /calcified arteries give a falsely high ABPI/)).toBe(true);
    expect(has({ ...venous, [C('swelling')]: 'new_one_leg' }, /No compression until a DVT is excluded/)).toBe(true);
  });
  it('flags a missed compression, biopsy or vascular decision', () => {
    const empty = { problems: [], comorbidities: [], general: [], carriedOver: [], dischargeCriteria: [], followUp: [], cautions: [], basis: [] };
    const ids = treatmentGaps(clu, 'wound_review', contextFor(clu, 'wound_review', { ...marjolin, ...arterial, [C('onset')]: 'scar' }).answers, empty).map(g => g.id);
    expect(ids).toEqual(expect.arrayContaining(['clu_compression', 'clu_biopsy', 'clu_vascular']));
    const full = plan(venous);
    expect(treatmentGaps(clu, 'wound_review', contextFor(clu, 'wound_review', venous).answers, full).map(g => g.id)).not.toContain('clu_compression');
  });
});

describe('chronic leg ulcer review: answers carried into the next review', () => {
  const now = new Date('2026-12-30T12:00:00Z');
  const prior = (moduleId: string, at: string, answers: EncounterAnswers): PriorReview =>
    ({ encounterId: `e-${moduleId}-${at}`, at, moduleId, phase: 'wound_review', answers, scores: {} }) as PriorReview;
  const cluAnswers = { ...venous, 'core.wound_area': 12, [C('pain')]: ['rest_night'], [C('duplex')]: 'superficial', '__governance': 'x' };

  it('maps only fields that exist on the target review', () => {
    for (const [target, routes] of Object.entries(HANDOFF_CARRY)) {
      const fields = new Set(clu.phases.length ? getModule(target)!.phases.flatMap(ph => composeTemplate(getModule(target)!, ph).sections.flatMap(s => s.fields.map(f => f.id))) : []);
      for (const r of routes) for (const [, to] of r.fields) expect(fields.has(to), `${target} ${to}`).toBe(true);
    }
  });

  it('fills the venous leg ulcer review from a chronic leg ulcer review of the last 14 days', () => {
    const vlu = getModule('venous_leg_ulcer_review')!;
    const got = carriedForward(vlu, [prior(CLU_REVIEW_ID, '2026-12-29T10:00:00.000Z', cluAnswers)], now);
    expect(got).toMatchObject({
      'venous_leg_ulcer_review.side': 'right', 'venous_leg_ulcer_review.site': 'ankle', 'venous_leg_ulcer_review.abpi': 1.0,
      'venous_leg_ulcer_review.duplex': 'superficial', 'venous_leg_ulcer_review.rest_pain': 'yes', 'core.wound_area': 12,
    });
    expect(Object.keys(got).some(k => k.startsWith('__') || k.startsWith(`${CLU_REVIEW_ID}.`))).toBe(false);
  });

  it('does not carry from an old review, and the newer review wins', () => {
    const vlu = getModule('venous_leg_ulcer_review')!;
    expect(handoffCarried('venous_leg_ulcer_review', [prior(CLU_REVIEW_ID, '2026-12-01T10:00:00.000Z', cluAnswers)], now)).toBeNull();
    const ownOld = prior('venous_leg_ulcer_review', '2026-12-20T10:00:00.000Z', { 'venous_leg_ulcer_review.abpi': 0.9 });
    const cluNew = prior(CLU_REVIEW_ID, '2026-12-29T10:00:00.000Z', cluAnswers);
    const ownNew = prior('venous_leg_ulcer_review', '2026-12-30T09:00:00.000Z', { 'venous_leg_ulcer_review.abpi': 0.95 });
    const carried = (list: PriorReview[]) => carriedForward(vlu, list.sort((a, b) => b.at.localeCompare(a.at)), now)['venous_leg_ulcer_review.abpi'];
    if (vlu.carryForward?.includes('venous_leg_ulcer_review.abpi')) {
      expect(carried([ownOld, cluNew])).toBe(1.0);
      expect(carried([ownNew, cluNew])).toBe(0.95);
    } else {
      expect(carried([ownOld, cluNew])).toBe(1.0);
    }
  });

  it('carries a single leg only into the sickle cell ulcer review', () => {
    const both = handoffCarried('sickle_cell_ulcer_review', [prior(CLU_REVIEW_ID, '2026-12-29T10:00:00.000Z', { ...cluAnswers, [C('side')]: 'both' })], now);
    expect(both?.answers['sickle_cell_ulcer_review.side']).toBeUndefined();
    const left = handoffCarried('sickle_cell_ulcer_review', [prior(CLU_REVIEW_ID, '2026-12-29T10:00:00.000Z', { ...cluAnswers, [C('side')]: 'left' })], now);
    expect(left?.answers['sickle_cell_ulcer_review.side']).toBe('left');
  });

  it('leaves reviews without a hand-off route alone', () => {
    expect(handoffCarried('burns_review', [prior(CLU_REVIEW_ID, '2026-12-29T10:00:00.000Z', cluAnswers)], now)).toBeNull();
  });
});
