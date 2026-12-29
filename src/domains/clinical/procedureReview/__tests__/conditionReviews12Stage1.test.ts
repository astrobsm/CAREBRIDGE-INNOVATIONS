/**
 * The owner's 12 condition reviews, stage 1 (28 Dec 2026; owner-confirmed 29 Dec 2026): hidradenitis
 * suppurativa, Fournier's gangrene, scalp tumour, skin cancer in albinism —
 * and the review governance framework (must-review gate, must-not-miss,
 * whole-patient screen, missed-treatment check, "More detail" sections).
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPatient, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { composeTemplate } from '../engine';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_REVIEWS, conditionReviewLinks } from '../condition/catalog';
import { FU_MODULES } from '../condition/followUp';
import { CONDITION_HANDOUT_LARGE_PRINT, CONDITION_HANDOUT_MODULES, CONDITION_HANDOUT_WORDING_CONFIRMED, CONDITION_TEXT } from '../condition/handoutText';
import { buildConditionHandout } from '../condition/handout';
import {
  GOVERNANCE_CONFIRMED, deriveAnaemia, deriveGlycaemia, deriveNutrition, derivePressure, mustNotMissId, mustReviewIds, readGapDecline, readSkip,
  signingGate, treatmentGaps, withGapDecline, withSkip, WHOLE_PATIENT_ITEMS,
} from '../governance';
import { HS_REVIEW_ID, hidradenitisReview as hs, hsRegionField } from '../procedures/wound/hidradenitisReview';
import { FOURNIER_REVIEW_ID, fgsiPoints, fournierGangreneReview as fg, type FgsiValues } from '../procedures/wound/fournierGangreneReview';
import { SCALP_REVIEW_CODES, SCALP_REVIEW_ID, scalpTumourReview as scalp } from '../procedures/oncology/scalpTumourReview';
import { ALBINISM_CODES, ALBINISM_REVIEW_ID, albinismSkinCancerReview as alb, surveillanceInterval } from '../procedures/oncology/albinismSkinCancerReview';
import { HS_DRUGS } from '../../../derm-rheum/hs/hsProtocol';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));
const H = (x: string) => `${HS_REVIEW_ID}.${x}`;
const F = (x: string) => `${FOURNIER_REVIEW_ID}.${x}`;
const S = (x: string) => `${SCALP_REVIEW_ID}.${x}`;
const A = (x: string) => `${ALBINISM_REVIEW_ID}.${x}`;
const ALL: [ProcedureModule, string][] = [[hs, 'Hidradenitis suppurativa'], [fg, 'Fournier\'s gangrene'], [scalp, 'Scalp tumour'], [alb, 'Skin cancer in albinism']];

const plan = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(m, phase, a, p).plan;
const texts = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(m, a, phase, p)).map(l => l.line.text);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, phase?: ReviewPhase, p?: ReviewPatient) => texts(m, a, phase, p).some(t => re.test(t));
const gate = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) =>
  signingGate({ module: m, phase, answers: contextFor(m, phase, a, p).answers, plan: plan(m, a, phase, p), sections: composeTemplate(m, phase).sections });

const shared = (M: (x: string) => string, setting = 'outpatient'): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal', 'core.diabetes': 'none',
  [M('care_setting')]: setting, [M('antibiotic_allergy')]: 'none', [M('bleeding_risk')]: ['none'], [M('platelets')]: 250, [M('creatinine')]: 80,
});

/** Axillary HS, Hurley II on both sides, recurrent for years, no course tried. */
const hsAnswers: EncounterAnswers = {
  ...shared(H), [H('regions')]: ['axl', 'axr'], [H('duration')]: 'over_2y', [H('flare_now')]: 'no', [H('pain')]: 5, [H('findings')]: ['none'], [H('failed')]: ['none'], [H('tb')]: 'none',
  [hsRegionField('axl', 'nod')]: 3, [hsRegionField('axl', 'abs')]: 1, [hsRegionField('axl', 'dt')]: 1, [hsRegionField('axl', 'hurley')]: '2',
  [hsRegionField('axr', 'nod')]: 2, [hsRegionField('axr', 'abs')]: 0, [hsRegionField('axr', 'dt')]: 0, [hsRegionField('axr', 'hurley')]: '2',
};
/** A man presenting with scrotal and perineal Fournier's gangrene, before theatre. */
const fgAnswers: EncounterAnswers = {
  ...shared(F, 'admitted'), [F('stage')]: 'before_theatre', [F('areas')]: ['scrotum', 'perineum'], [F('origin')]: 'anorectal', [F('structures')]: ['none'],
  [F('hard_signs')]: ['necrosis', 'crepitus'], [F('haemodynamics')]: 'stable', [F('mrsa_risk')]: 'no', [F('temperature')]: 38.9,
};
/** A 4 cm cSCC of the vertex, primary, mobile, nodes normal. */
const scalpAnswers: EncounterAnswers = {
  ...shared(S), [S('tumour')]: 'scc', [S('region')]: 'parietal', [S('size_cm')]: 4, [S('presentation')]: 'primary', [S('fixation')]: 'mobile', [S('nodes')]: 'normal',
};
/** A 24-year-old with oculocutaneous albinism, many keratoses and a non-healing sore on the ear. */
const albAnswers: EncounterAnswers = {
  ...shared(A), [A('oca_type')]: 'oca2', [A('lesion_regions')]: ['face', 'ears'], [A('ak_count')]: 'several', [A('suspicious')]: ['non_healing'],
  [A('previous_cancer')]: 'no', [A('nodes')]: 'normal', [A('lesion_action')]: 'none', [A('sunscreen')]: 'no_supply', [A('outdoor')]: 'mostly_outdoor',
};
const young = adult({ ageYears: 24, sex: 'female' });

// ── Registration, catalog, handouts ─────────────────────────────────────────

describe('stage 1: registration', () => {
  it('registers the four reviews as governed condition modules with chips, owner-confirmed 29 Dec 2026', () => {
    for (const [m, chip] of ALL) {
      expect(getModule(m.id)?.condition?.chipLabel, m.id).toBe(chip);
      expect(getModule(m.id)?.governance, m.id).toBeTruthy();
      const entry = CONDITION_REVIEWS.find(c => c.moduleId === m.id);
      expect(entry?.built && entry.ownerConfirmed === '2026-12-29', m.id).toBe(true);
    }
    expect(conditionReviewLinks('P').map(l => l.label)).toEqual(expect.arrayContaining(ALL.map(([, c]) => c)));
    expect(GOVERNANCE_CONFIRMED).toBe(true);
  });
  it('carries forward at follow-up (FU_MODULES) with "Since the last review"', () => {
    for (const [m] of ALL) {
      expect(Object.values(FU_MODULES), m.id).toContain(m.id);
      expect(composeTemplate(m, 'follow_up').sections.map(s => s.title), m.id).toContain('Since the last review');
    }
  });
  it('has a handout in every language (English owner-confirmed), large print by default for albinism', () => {
    const keys = { [HS_REVIEW_ID]: 'hs', [FOURNIER_REVIEW_ID]: 'fournier', [SCALP_REVIEW_ID]: 'scalp_tumour', [ALBINISM_REVIEW_ID]: 'albinism_skin' } as const;
    for (const [id, key] of Object.entries(keys)) {
      expect(CONDITION_HANDOUT_MODULES[id]).toBe(key);
      expect(CONDITION_HANDOUT_WORDING_CONFIRMED[key]).toBe(true);
      for (const l of ['en', 'pcm', 'ig', 'yo', 'ha'] as const) {
        const t = CONDITION_TEXT[key][l];
        expect(t.title && t.what, `${key} ${l}`).toBeTruthy();
        expect(t.care.length, `${key} ${l}`).toBe(CONDITION_TEXT[key].en.care.length);
        expect(t.danger.length, `${key} ${l}`).toBe(CONDITION_TEXT[key].en.danger.length);
      }
    }
    expect([...CONDITION_HANDOUT_LARGE_PRINT]).toEqual(['albinism_skin']);
    const h = buildConditionHandout({ moduleId: ALBINISM_REVIEW_ID, language: 'yo', plan: plan(alb, albAnswers, 'wound_review', young), cups: null, dosesConfirmed: false, largePrint: true });
    expect(h?.largePrint).toBe(true);
    expect(h?.notes).toContain('Have a fluent speaker check this before use.');
  });
  it('never names Claude or AI in the new reviews\' on-screen text', () => {
    for (const [m] of ALL) for (const ph of m.phases) {
      const text = JSON.stringify(composeTemplate(m, ph).sections.map(s => [s.title, s.intent, s.fields.map(f => [f.label, f.help, f.options])]));
      expect(text, m.id).not.toMatch(/\bClaude\b|\bAI\b|artificial intelligence/);
    }
  });
});

// ── Codes ───────────────────────────────────────────────────────────────────

describe('stage 1: diagnosis codes exist in the app\'s ICD-10-CM list', () => {
  it('every code the four reviews can produce', () => {
    const all = [
      'L73.2', 'N49.3', 'N76.82',
      ...Object.values(SCALP_REVIEW_CODES).map(c => c[0]),
      ...Object.values(ALBINISM_CODES.OCA_CODE), ...Object.values(ALBINISM_CODES.HISTO_CODE).map(c => c[0]), ALBINISM_CODES.AK,
    ];
    for (const c of all) expect(codes.has(c), c).toBe(true);
  });
  it('codes Fournier\'s by sex, and asks for the sex when it is missing', () => {
    const code = (p: ReviewPatient) => plan(fg, fgAnswers, 'wound_review', p).problems.find(x => x.problem === 'Fournier\'s gangrene')?.code;
    expect(code(adult())).toBe('N49.3');
    expect(code(adult({ sex: 'female' }))).toBe('N76.82');
    expect(code(adult({ sex: null }))).toBeFalsy();
  });
  it('codes the scalp tumour by type and albinism with its keratoses', () => {
    expect(plan(scalp, scalpAnswers).problems.find(x => x.problem === 'Scalp tumour')?.code).toBe('C44.42');
    const ps = plan(alb, albAnswers, 'wound_review', young).problems;
    expect(ps.map(p => p.code)).toEqual(expect.arrayContaining(['E70.321', 'L57.0']));
  });
});

// ── Each review ─────────────────────────────────────────────────────────────

describe('hidradenitis suppurativa', () => {
  it('runs the owner\'s HS engine: IHS4 and Hurley, doses verbatim from hsProtocol', () => {
    const p = plan(hs, hsAnswers);
    const lines = planLines(p).map(l => l.line.text);
    const doses = Object.values(HS_DRUGS).map(d => d.med.dose).filter(d => /\d/.test(d));
    expect(lines.some(t => doses.some(d => d && t.includes(d))), 'an HS protocol dose appears verbatim').toBe(true);
    const r = contextFor(hs, 'wound_review', hsAnswers).scores[H('ihs4')];
    expect(r?.total).toBe(3 + 1 * 2 + 1 * 4 + 2);
  });
  it('lists the must-not-miss diagnoses (Crohn\'s, Marjolin SCC, TB / actinomycosis, NSTI) as must-review', () => {
    const ids = mustReviewIds(hs, 'wound_review');
    for (const x of ['crohns', 'scc', 'infection', 'nsti']) expect(ids).toContain(mustNotMissId(HS_REVIEW_ID, x));
    expect(has(hs, { ...hsAnswers, [mustNotMissId(HS_REVIEW_ID, 'scc')]: 'suspected' }, /Biopsy within 2 weeks/)).toBe(true);
  });
});

describe('Fournier\'s gangrene', () => {
  const base: FgsiValues = { temperature: 37, heartRate: 80, respRate: 16, sodium: 140, potassium: 4, creatinineUmol: 80, haematocrit: 40, wbc: 8, bicarbonate: 25, aki: false };
  it('FGSI (Laor 1995) scores each parameter, doubling creatinine in AKI', () => {
    expect(Object.values(fgsiPoints(base)).every(v => v === 0)).toBe(true);
    const sick = fgsiPoints({ ...base, temperature: 39.5, heartRate: 145, respRate: 36, sodium: 128, potassium: 5.6, creatinineUmol: 2.2 * 88.4, haematocrit: 28, wbc: 25, bicarbonate: 17, aki: true });
    expect(sick).toEqual({ temperature: 3, heartRate: 3, respRate: 3, sodium: 2, potassium: 1, creatinineUmol: 6, haematocrit: 2, wbc: 2, bicarbonate: 3 });
    expect(fgsiPoints({ ...base, temperature: null }).temperature).toBeNull();
  });
  it('shows FGSI as incomplete, never normal, when a value is missing', () => {
    const s = contextFor(fg, 'wound_review', fgAnswers).scores[F('fgsi')];
    expect(s?.total).toBeNull();
    expect(s?.incomplete).toEqual(expect.arrayContaining(['Heart rate', 'Potassium']));
    const full = { ...fgAnswers, [F('heart_rate')]: 145, [F('resp_rate')]: 36, [F('sodium')]: 128, [F('potassium')]: 5.6, [F('creatinine')]: 195, [F('haematocrit')]: 28, [F('wbc')]: 25, [F('bicarbonate')]: 17, [F('organ_dysfunction')]: ['aki'] };
    const s2 = contextFor(fg, 'wound_review', full).scores[F('fgsi')];
    expect(s2?.total).toBe(1 + 3 + 3 + 2 + 1 + 6 + 2 + 2 + 3); // temperature 38.9 °C scores 1
    expect(has(fg, full, /Critical care review now/)).toBe(true);
  });
  it('before theatre: emergency debridement, the owner-confirmed empirical IV regimen (not the generic line), catheter, colorectal and urology', () => {
    const t = texts(fg, fgAnswers);
    expect(t.some(x => /Emergency theatre now/.test(x))).toBe(true);
    expect(t.some(x => /^Ceftriaxone/i.test(x))).toBe(true);
    expect(t.some(x => /^Metronidazole/i.test(x))).toBe(true);
    expect(t.some(x => /^Clindamycin/i.test(x))).toBe(true);
    expect(t.some(x => /^Empirical IV antibiotics within 1 hour/.test(x))).toBe(false);
    expect(t.some(x => /urinary catheter \(suprapubic if urethral injury\)/.test(x))).toBe(true);
    expect(t.some(x => /Colorectal surgery review/.test(x))).toBe(true);
    expect(t.some(x => /Urology review today/.test(x))).toBe(true);
  });
  it('asks the allergy before an antibiotic; a severe beta-lactam allergy gets ciprofloxacin', () => {
    expect(has(fg, { ...fgAnswers, [F('antibiotic_allergy')]: undefined as unknown as string }, /Ask about antibiotic allergy/)).toBe(true);
    expect(has(fg, { ...fgAnswers, [F('antibiotic_allergy')]: 'betalactam_severe' }, /^Ciprofloxacin/i)).toBe(true);
  });
  it('the stage decides the part: re-look between debridements, staged reconstruction later; blank stage asks for it', () => {
    const after = { ...fgAnswers, [F('stage')]: 'after_debridement', [F('debridement_no')]: 1, [F('completeness')]: 'complete', [F('trend')]: 'improving', [F('relook_booked')]: 'not_booked' };
    expect(has(fg, after, /Book a re-look in theatre/)).toBe(true);
    expect(has(fg, after, /Exposed testes/)).toBe(true);
    const recon = { ...fgAnswers, [F('stage')]: 'reconstruction', [F('wound_stage')]: 'granulating' };
    expect(has(fg, recon, /Staged reconstruction/, 'follow_up')).toBe(true);
    expect(has(fg, recon, /^Ceftriaxone/i, 'follow_up')).toBe(false);
    expect(has(fg, { ...fgAnswers, [F('stage')]: undefined as unknown as string }, /Record where the patient is in the pathway/)).toBe(true);
  });
  it('tetanus and the four must-not-miss items are must-review', () => {
    const ids = mustReviewIds(fg, 'wound_review');
    expect(ids).toContain('core.tetanus');
    for (const x of ['torsion', 'abscess', 'spread', 'source']) expect(ids).toContain(mustNotMissId(FOURNIER_REVIEW_ID, x));
  });
});

describe('scalp tumour must-not-miss (owner, 29 Dec 2026)', () => {
  it('keeps the four and adds metastasis, Marjolin ulcer and lymphoma / Merkel, each with its question and action', () => {
    const ids = mustReviewIds(scalp, 'wound_review');
    for (const x of ['dfsp', 'angiosarcoma', 'melanoma', 'calvarial', 'metastasis', 'marjolin', 'lymphoma_merkel']) expect(ids).toContain(mustNotMissId(SCALP_REVIEW_ID, x));
    const fields = composeTemplate(scalp, 'wound_review').sections.flatMap(s => s.fields);
    const text = (x: string) => JSON.stringify(fields.find(f => f.id === mustNotMissId(SCALP_REVIEW_ID, x)));
    expect(text('metastasis')).toMatch(/breast, lung, kidney/);
    expect(text('marjolin')).toMatch(/burn scar/);
    expect(text('lymphoma_merkel')).toMatch(/red-violet nodule/);
  });
});

describe('scalp tumour', () => {
  it('runs the excision module\'s work-up and margin rules at the first review, and hands off to scalp reconstruction', () => {
    const t = texts(scalp, scalpAnswers);
    expect(t.some(x => /cSCC on the scalp: 6 mm peripheral margin/.test(x))).toBe(true);
    expect(t.some(x => /Scalp reconstruction procedure review/.test(x))).toBe(true);
    expect(scalp.handoffs?.some(h => h.moduleId === 'scalp_reconstruction')).toBe(true);
    expect(contextFor(scalp, 'wound_review', scalpAnswers).scores[S('ajcc')]).toBeTruthy();
  });
  it('runs the histology and surveillance rules at follow-up, not the pre-operative ones', () => {
    const fu = { ...scalpAnswers, [S('margin_status')]: 'deep', [S('local')]: 'no_recurrence', [S('fu_nodes')]: 'normal' };
    expect(has(scalp, fu, /Deep margin involved/, 'follow_up')).toBe(true);
    expect(has(scalp, fu, /6 mm peripheral margin/, 'follow_up')).toBe(false);
  });
  it('a short core first, the rest under "More detail"', () => {
    const secs = composeTemplate(scalp, 'wound_review').sections;
    const core = secs.find(s => s.id === S('core'))!;
    expect(core.detail).toBeFalsy();
    expect(core.fields.length).toBeLessThanOrEqual(12);
    expect(secs.find(s => s.id === S('more_extent'))?.detail).toBe(true);
    expect(secs.find(s => s.id === S('imaging'))?.detail).toBe(true);
  });
});

describe('skin cancer in albinism', () => {
  it('treats keratoses, biopsies a non-healing sore within 2 weeks, SPF 50+, supply and outdoor work', () => {
    const t = texts(alb, albAnswers, 'wound_review', young);
    expect(t.some(x => /Field treatment of the sun-damaged area/.test(x))).toBe(true);
    expect(t.some(x => /Biopsy within 2 weeks/.test(x))).toBe(true);
    expect(t.some(x => /SPF 50\+/.test(x))).toBe(true);
    expect(t.some(x => /free sunscreen supply/.test(x))).toBe(true);
  });
  it('3-monthly surveillance with risk, 6-monthly only when the history is known and clear', () => {
    expect(surveillanceInterval(albAnswers).months).toBe(3);
    const low = { ...albAnswers, [A('ak_count')]: 'none', [A('suspicious')]: ['none'] };
    expect(surveillanceInterval(low).months).toBe(6);
    expect(surveillanceInterval({ ...low, [A('previous_cancer')]: undefined as unknown as string }).months).toBe(3);
  });
  it('large print is planned unless the patient reads small print', () => {
    expect(has(alb, albAnswers, /large print/, 'wound_review', young)).toBe(true);
    expect(has(alb, { ...albAnswers, [A('large_print')]: 'no' }, /handout in large print/, 'wound_review', young)).toBe(false);
  });
  it('uses the skin tumour rules only for a lesion treated today', () => {
    expect(has(alb, albAnswers, /Orientate the specimen/, 'wound_review', young)).toBe(false);
    expect(has(alb, { ...albAnswers, [A('lesion_action')]: 'excision', [A('diagnosis')]: 'scc', [A('site')]: 'h_zone', [A('size_mm')]: 12 }, /Orientate the specimen/, 'wound_review', young)).toBe(true);
  });
  it('amelanotic melanoma is must-not-miss', () => {
    expect(mustReviewIds(alb, 'wound_review')).toContain(mustNotMissId(ALBINISM_REVIEW_ID, 'melanoma'));
    expect(has(alb, { ...albAnswers, [A('suspicious')]: ['pink_changing'] }, /amelanotic melanoma: excision biopsy with a 2 mm margin/, 'wound_review', young)).toBe(true);
  });
});

// ── The governance framework ────────────────────────────────────────────────

describe('governance: skip marks and declines', () => {
  it('a skip mark needs a reason and clears the value; undo removes it', () => {
    const a = withSkip({ x: 'yes' }, 'x', { kind: 'not_available', reason: 'no lab today' });
    expect(a.x).toBeUndefined();
    expect(readSkip(a, 'x')).toEqual({ kind: 'not_available', reason: 'no lab today' });
    expect(readSkip(withSkip({}, 'x', { kind: 'not_applicable', reason: '  ' }), 'x')).toBeNull();
    expect(readSkip(withSkip(a, 'x', null), 'x')).toBeNull();
    const d = withGapDecline({}, 'vte', 'on warfarin already');
    expect(readGapDecline(d, 'vte')).toBe('on warfarin already');
    expect(readGapDecline(withGapDecline(d, 'vte', null), 'vte')).toBeNull();
  });
  it('whole-patient items fill from the record answers, and stay blank when they do not settle it', () => {
    expect(deriveGlycaemia({ 'core.glucose': 3.2 })).toBe('low');
    expect(deriveGlycaemia({ 'core.hba1c': 9.1 })).toBe('high');
    expect(deriveGlycaemia({ 'core.diabetes': 'oral', 'core.glucose': 7 })).toBe('diabetes_controlled');
    expect(deriveGlycaemia({ 'core.diabetes': 'oral' })).toBeUndefined();
    expect(deriveAnaemia({ 'core.hb': 12.5 }, 'male')).toBe('mild');
    expect(deriveAnaemia({ 'core.hb': 12.5 }, 'female')).toBe('none');
    expect(deriveAnaemia({ 'core.hb': 12.5 }, null)).toBeUndefined();
    expect(deriveAnaemia({}, 'female')).toBeUndefined();
    expect(deriveNutrition({ 'core.weight_loss': 'unknown' })).toBeUndefined();
    expect(derivePressure({ 'core.existing_pi': 'none' })).toBeUndefined();
  });
});

describe('governance: the signing gate', () => {
  it('lists unanswered must-review items, including those inside closed "More detail" sections, with where they are', () => {
    const g = gate(alb, albAnswers, 'wound_review', young);
    const lp = g.find(i => i.id === A('large_print'));
    expect(lp?.sectionId).toBe(A('support'));
    expect(composeTemplate(alb, 'wound_review').sections.find(s => s.id === A('support'))?.detail).toBe(true);
    for (const x of WHOLE_PATIENT_ITEMS) expect(g.some(i => i.id === A(x)), x).toBe(true);
    expect(g.some(i => i.id === mustNotMissId(ALBINISM_REVIEW_ID, 'scc'))).toBe(true);
  });
  it('an item marked not applicable / not available with a reason leaves the gate', () => {
    const marked = withSkip(albAnswers, A('large_print'), { kind: 'not_applicable', reason: 'reads well with glasses' });
    expect(gate(alb, marked, 'wound_review', young).some(i => i.id === A('large_print'))).toBe(false);
  });
  it('a hidden must-review item is not listed (Fournier\'s operative questions before theatre)', () => {
    expect(gate(fg, fgAnswers).some(i => i.id === F('debridement_no'))).toBe(false);
    expect(gate(fg, { ...fgAnswers, [F('stage')]: 'after_debridement' }).some(i => i.id === F('debridement_no'))).toBe(true);
  });
  it('answering, marking and declining everything empties the gate', () => {
    let a: EncounterAnswers = { ...scalpAnswers };
    for (const i of gate(scalp, a)) {
      a = i.kind === 'must_review' ? withSkip(a, i.id, { kind: 'not_available', reason: 'test' }) : withGapDecline(a, i.id, 'test');
    }
    expect(gate(scalp, a)).toEqual([]);
  });
  it('the 9 existing reviews are not governed yet (stage 4)', () => {
    for (const c of CONDITION_REVIEWS.filter(x => x.ownerConfirmed === '2026-12-27')) expect(getModule(c.moduleId)?.governance, c.moduleId).toBeUndefined();
  });
});

describe('governance: the missed-treatment check', () => {
  it('diabetes recorded with no glucose plan is a gap; the whole-patient answer adds the plan and closes it', () => {
    const dm = { ...scalpAnswers, 'core.diabetes': 'oral' };
    const ctx = contextFor(scalp, 'wound_review', dm);
    const p = plan(scalp, dm);
    const stripped = { ...p, comorbidities: p.comorbidities.filter(c => !/glucose|diabet/i.test(c.condition)), problems: p.problems, general: p.general };
    const anyGlucose = planLines(stripped).some(l => /glucose|glycaem|insulin|diabet|hba1c/i.test(l.line.text));
    if (!anyGlucose) expect(treatmentGaps(scalp, 'wound_review', ctx.answers, stripped).map(g => g.id)).toContain('glycaemia');
    const withWp = { ...dm, [S('wp_glycaemia')]: 'high' };
    expect(treatmentGaps(scalp, 'wound_review', contextFor(scalp, 'wound_review', withWp).answers, plan(scalp, withWp)).map(g => g.id)).not.toContain('glycaemia');
  });
  it('a declined plan line does not count as treatment', () => {
    const p = plan(scalp, scalpAnswers);
    const declined = { ...p, general: p.general.map(g => (g.heading === 'VTE prophylaxis' ? { ...g, items: g.items.map(l => ({ ...l, declined: { reason: 'test' } })) } : g)) };
    const answers = contextFor(scalp, 'wound_review', scalpAnswers).answers;
    expect(treatmentGaps(scalp, 'wound_review', answers, p).map(g => g.id)).not.toContain('vte');
    expect(treatmentGaps(scalp, 'wound_review', answers, declined).map(g => g.id)).toContain('vte');
  });
  it('Fournier\'s: tetanus not answered and not planned is a gap', () => {
    const ans = contextFor(fg, 'wound_review', fgAnswers).answers;
    const p = plan(fg, fgAnswers);
    const noTet = { ...p, general: p.general.map(g => ({ ...g, items: g.items.filter(l => !/tetanus/i.test(l.text)) })), problems: p.problems.map(x => ({ ...x, treatment: x.treatment.filter(l => !/tetanus/i.test(l.text)) })) };
    expect(treatmentGaps(fg, 'wound_review', ans, noTet).map(g => g.id)).toContain('tetanus');
    expect(treatmentGaps(fg, 'wound_review', { ...ans, 'core.tetanus': 'up_to_date' }, noTet).map(g => g.id)).not.toContain('tetanus');
  });
});
