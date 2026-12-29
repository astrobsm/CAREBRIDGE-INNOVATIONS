/**
 * The owner's 12 condition reviews, stage 3 (29 Dec 2026; owner-confirmed 29 Dec 2026):
 * cleft lip / palate, congenital hand difference, open spina bifida and
 * vaginal atresia (congenital and acquired). Mostly children. Fictional
 * patients only.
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
import { CONDITION_HANDOUT_MODULES, CONDITION_HANDOUT_WORDING_CONFIRMED, CONDITION_TEXT } from '../condition/handoutText';
import { buildConditionHandout } from '../condition/handout';
import { mustNotMissId, mustReviewIds, signingGate } from '../governance';
import { CLEFT_REVIEW_CODES, CLEFT_REVIEW_ID, cleftLipPalateReview as cl } from '../procedures/aesthetic_other/cleftLipPalateReview';
import { CONGENITAL_HAND_REVIEW_ID, congenitalHandCodes, congenitalHandReview as ch } from '../procedures/limb_hand_burns/congenitalHandReview';
import { SPINA_BIFIDA_REVIEW_ID, spinaBifidaCode, spinaBifidaReview as sb } from '../procedures/reconstruction/spinaBifidaReview';
import { VAGINAL_ATRESIA_REVIEW_ID, vaginalAtresiaReview as va } from '../procedures/reconstruction/vaginalAtresiaReview';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));
const C = (x: string) => `${CLEFT_REVIEW_ID}.${x}`;
const H = (x: string) => `${CONGENITAL_HAND_REVIEW_ID}.${x}`;
const S = (x: string) => `${SPINA_BIFIDA_REVIEW_ID}.${x}`;
const V = (x: string) => `${VAGINAL_ATRESIA_REVIEW_ID}.${x}`;
const ALL: [ProcedureModule, string][] = [
  [cl, 'Cleft lip / palate'], [ch, 'Congenital hand difference'], [sb, 'Open spina bifida'], [va, 'Vaginal atresia'],
];

const infant = (months = 4) => adult({ ageYears: 0, ageMonths: months, sex: 'male' });
const teen = (over: Partial<ReviewPatient> = {}) => adult({ ageYears: 16, sex: 'female', ...over });
const plan = (m: ProcedureModule, a: EncounterAnswers, p: ReviewPatient, phase: ReviewPhase = 'wound_review') => planFor(m, phase, a, p).plan;
const texts = (m: ProcedureModule, a: EncounterAnswers, p: ReviewPatient, phase: ReviewPhase = 'wound_review') => planLines(plan(m, a, p, phase)).map(l => l.line.text);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, p: ReviewPatient, phase?: ReviewPhase) => texts(m, a, p, phase).some(t => re.test(t));

const shared = (M: (x: string) => string, kg: number, setting = 'outpatient'): EncounterAnswers => ({
  'core.weight_kg': kg, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'none', 'core.intake': 'normal', 'core.diabetes': 'none',
  [M('care_setting')]: setting, [M('antibiotic_allergy')]: 'none', [M('bleeding_risk')]: ['none'], [M('platelets')]: 300, [M('creatinine')]: 30,
});

/** Unilateral cleft lip and palate, 8 weeks old, 4 kg, Hb 9.5, listed for the lip repair. */
const clAnswers: EncounterAnswers = {
  ...shared(C, 4), 'core.hb': 9.5, [C('cleft')]: 'uclp', [C('side')]: 'left', [C('associated')]: ['none'], [C('age_weeks')]: 8,
  [C('weight_trend')]: 'gaining', [C('operation')]: 'lip',
};
/** Left radial deficiency (Bayne II) in a 3-month-old, no screen yet. */
const chAnswers: EncounterAnswers = {
  ...shared(H, 5.5), [H('anomaly')]: 'radial', [H('side')]: 'left', [H('function')]: 'not_assessable', [H('associated')]: ['none'],
  [H('tethering')]: 'na', [H('bayne')]: 'II',
};
/** Newborn, lumbar sac intact, 30 hours old, no hydrocephalus yet. */
const sbAnswers: EncounterAnswers = {
  ...shared(S, 3.2, 'admitted'), [S('stage')]: 'unrepaired', [S('hours_since_birth')]: 30, [S('sac')]: 'intact', [S('level')]: 'lumbar',
  [S('legs')]: 'partial', [S('ofc_cm')]: 35, [S('fontanelle')]: 'soft', [S('shunt')]: 'none_needed', [S('chiari')]: ['none'],
  [S('bladder')]: 'not_assessed', [S('latex')]: 'not_yet',
};
/** MRKH at 16: no periods, uterus absent on ultrasound, not obstructed. */
const vaAnswers: EncounterAnswers = {
  ...shared(V, 52), [V('origin')]: 'congenital', [V('congenital_kind')]: 'mrkh', [V('puberty')]: 'after', [V('symptoms')]: ['amenorrhoea'],
  [V('periods')]: 'never', [V('membrane')]: 'no', [V('imaging')]: 'uterus_absent', [V('safeguarding')]: 'none',
};

// ── Registration, catalog, handouts ─────────────────────────────────────────

describe('stage 3: registration', () => {
  it('registers the four reviews as governed condition modules with chips, owner-confirmed 29 Dec 2026', () => {
    for (const [m, chip] of ALL) {
      expect(getModule(m.id)?.condition?.chipLabel, m.id).toBe(chip);
      expect(getModule(m.id)?.governance?.wholePatient, m.id).toBe(true);
      const entry = CONDITION_REVIEWS.find(c => c.moduleId === m.id);
      expect(entry?.built && entry.ownerConfirmed === '2026-12-29', m.id).toBe(true);
      expect(entry?.label, m.id).toBe(chip);
      expect(Object.values(FU_MODULES), m.id).toContain(m.id);
    }
    expect(conditionReviewLinks('P').map(l => l.label)).toEqual(expect.arrayContaining(ALL.map(([, c]) => c)));
    expect([cl.paediatric, ch.paediatric, sb.paediatric]).toEqual([true, true, true]);
  });
  it('has a handout in every language (English confirmed), the same number of lines in each', () => {
    const keys = { [CLEFT_REVIEW_ID]: 'cleft', [CONGENITAL_HAND_REVIEW_ID]: 'congenital_hand', [SPINA_BIFIDA_REVIEW_ID]: 'spina_bifida', [VAGINAL_ATRESIA_REVIEW_ID]: 'vaginal_atresia' } as const;
    for (const [id, key] of Object.entries(keys)) {
      expect(CONDITION_HANDOUT_MODULES[id]).toBe(key);
      expect(CONDITION_HANDOUT_WORDING_CONFIRMED[key]).toBe(true);
      for (const l of ['en', 'pcm', 'ig', 'yo', 'ha'] as const) {
        const t = CONDITION_TEXT[key][l];
        expect(t.title && t.what, `${key} ${l}`).toBeTruthy();
        expect(t.care.length, `${key} ${l}`).toBe(5);
        expect(t.danger.length, `${key} ${l}`).toBe(5);
      }
    }
    const h = buildConditionHandout({ moduleId: SPINA_BIFIDA_REVIEW_ID, language: 'yo', plan: plan(sb, sbAnswers, infant(0)), cups: null, dosesConfirmed: false, largePrint: true });
    expect(h?.notes).toContain('Have a fluent speaker check this before use.');
    const en = buildConditionHandout({ moduleId: SPINA_BIFIDA_REVIEW_ID, language: 'en', plan: plan(sb, sbAnswers, infant(0)), cups: null, dosesConfirmed: false, largePrint: false });
    expect(en?.notes.join(' ')).not.toMatch(/DRAFT|fluent speaker/i);
  });
  it('never names Claude or AI in the new reviews\' on-screen text', () => {
    for (const [m] of ALL) for (const ph of m.phases) {
      const text = JSON.stringify(composeTemplate(m, ph).sections.map(s => [s.title, s.intent, s.fields.map(f => [f.label, f.help, f.options])]));
      expect(text, m.id).not.toMatch(/\bClaude\b|\bAI\b|artificial intelligence/);
    }
  });
  it('every must-review item is a field on the form, and the must-not-miss items are must-review', () => {
    for (const [m] of ALL) for (const ph of m.phases) {
      const ids = new Set(composeTemplate(m, ph).sections.flatMap(s => s.fields.map(f => f.id)));
      for (const id of mustReviewIds(m, ph)) if (!(ph === 'follow_up' && id === 'core.tetanus')) expect(ids.has(id), `${m.id} ${ph} ${id}`).toBe(true);
    }
    expect(mustReviewIds(cl, 'wound_review')).toEqual(expect.arrayContaining(['airway', 'ftt', 'aspiration', 'cardiac_22q11'].map(x => mustNotMissId(CLEFT_REVIEW_ID, x))));
    expect(mustReviewIds(ch, 'wound_review')).toEqual(expect.arrayContaining(['fanconi', 'band_ischaemia'].map(x => mustNotMissId(CONGENITAL_HAND_REVIEW_ID, x))));
    expect(mustReviewIds(sb, 'wound_review')).toEqual(expect.arrayContaining(['meningitis', 'hydrocephalus', 'chiari', 'tethered', 'renal'].map(x => mustNotMissId(SPINA_BIFIDA_REVIEW_ID, x))));
    expect(mustReviewIds(va, 'wound_review')).toEqual(expect.arrayContaining(['haematocolpos', 'hymen', 'abuse', 'dsd'].map(x => mustNotMissId(VAGINAL_ATRESIA_REVIEW_ID, x))));
  });
  it('the signing gate lists the open must-review items', () => {
    const p = infant(0);
    const items = signingGate({ module: sb, phase: 'wound_review', answers: contextFor(sb, 'wound_review', sbAnswers, p).answers, plan: plan(sb, sbAnswers, p), sections: composeTemplate(sb, 'wound_review').sections });
    expect(items.some(i => i.id === mustNotMissId(SPINA_BIFIDA_REVIEW_ID, 'meningitis'))).toBe(true);
  });
  it('a goal line on the main problem in every phase', () => {
    for (const [m, a, p] of [[cl, clAnswers, infant(2)], [ch, chAnswers, infant(3)], [sb, sbAnswers, infant(0)], [va, vaAnswers, teen()]] as const) {
      for (const ph of m.phases) expect(plan(m, a, p, ph).problems[0]?.goals.length, `${m.id} ${ph}`).toBeGreaterThan(0);
    }
  });
});

// ── Codes ───────────────────────────────────────────────────────────────────

describe('stage 3: diagnosis codes exist in the app\'s ICD-10-CM list', () => {
  it('the fixed codes', () => {
    for (const c of [
      ...Object.values(CLEFT_REVIEW_CODES).map(([code]) => code), 'Q87.0', 'R62.51',
      'Q69.0', 'Q69.1', 'Q79.8', 'Q68.1', 'Q74.0',
      'Q05.0', 'Q05.1', 'Q05.2', 'Q05.3', 'Q05.4', 'Q05.5', 'Q05.6', 'Q05.7', 'Q05.8', 'Q05.9', 'Q07.01', 'Q07.03', 'N31.9', 'K59.2', 'Z91.040',
      'Q52.0', 'Q51.0', 'Q52.11', 'Q52.3', 'Q52.4', 'Q43.7', 'N89.5', 'N89.7', 'N90.810', 'N90.811', 'N90.812', 'N90.813', 'N90.818',
    ]) expect(codes.has(c), c).toBe(true);
  });
  it('every congenital hand code by type and side', () => {
    const types = ['syndactyly', 'poly_post', 'poly_pre', 'radial', 'cleft_hand', 'band', 'transverse', 'symbrachy', 'campto_clino', 'trigger_thumb', 'other'];
    for (const t of types) for (const s of ['right', 'left', 'both']) for (const syn of ['simple', 'complex']) {
      const c = congenitalHandCodes({ [H('anomaly')]: t, [H('side')]: s, [H('syn_type')]: syn });
      expect(c.code, `${t} ${s}`).toBeTruthy();
      expect(codes.has(c.code!), `${t} ${s} ${c.code}`).toBe(true);
    }
    expect(congenitalHandCodes({ [H('anomaly')]: 'radial' }).code).toBeUndefined();
  });
  it('spina bifida: by level, with or without hydrocephalus; unknown level is unspecified', () => {
    expect(spinaBifidaCode(sbAnswers)).toBe('Q05.7');
    expect(spinaBifidaCode({ ...sbAnswers, [S('shunt')]: 'shunt' })).toBe('Q05.2');
    expect(spinaBifidaCode({ ...sbAnswers, [S('level')]: 'unknown' })).toBe('Q05.9');
    expect(spinaBifidaCode({ ...sbAnswers, [S('level')]: 'unknown', [S('fontanelle')]: 'bulging' })).toBe('Q05.4');
  });
  it('codes each review\'s plan, and every code is in the list', () => {
    expect(plan(cl, clAnswers, infant(2)).problems.map(p => p.code)).toContain('Q37.5');
    expect(plan(ch, chAnswers, infant(3)).problems.map(p => p.code)).toContain('Q71.42');
    expect(plan(sb, sbAnswers, infant(0)).problems.map(p => p.code)).toContain('Q05.7');
    expect(plan(va, vaAnswers, teen()).problems.map(p => p.code)).toEqual(expect.arrayContaining(['Q52.0', 'Q51.0']));
    expect(plan(va, { ...vaAnswers, [V('origin')]: 'acquired', [V('acquired_cause')]: 'fgm', [V('fgm_type')]: '3' }, teen()).problems.map(p => p.code)).toEqual(expect.arrayContaining(['N89.5', 'N90.813']));
    for (const [m, a, p] of [[cl, clAnswers, infant(2)], [ch, chAnswers, infant(3)], [sb, sbAnswers, infant(0)], [va, vaAnswers, teen()]] as const) {
      for (const x of plan(m, a, p).problems) if (x.code) expect(codes.has(x.code), `${m.id} ${x.code}`).toBe(true);
    }
  });
});

// ── Each review ─────────────────────────────────────────────────────────────

describe('children: doses are never adult defaults', () => {
  it('under 3 months, or with no age, every dose is checked against the BNF for Children', () => {
    expect(plan(sb, sbAnswers, infant(0)).cautions.some(c => /Under 3 months.*BNF for Children/.test(c))).toBe(true);
    expect(plan(cl, clAnswers, adult({ ageYears: null, sex: 'male' })).cautions.some(c => /Age not recorded.*BNF for Children/.test(c))).toBe(true);
    expect(plan(ch, chAnswers, infant(6)).cautions.some(c => /BNF for Children/.test(c))).toBe(false);
  });
});

describe('cleft lip / palate', () => {
  it('the rule of 10s from the reused cleft operation rules: 8 weeks, 4 kg and Hb 9.5 → defer the lip repair', () => {
    const t = texts(cl, clAnswers, infant(2));
    expect(t.find(x => /^Rule of 10s not met/.test(x))).toMatch(/age 8 weeks.*weight 4 kg.*Hb 9\.5/);
    expect(has(cl, { ...clAnswers, [C('age_weeks')]: 14, 'core.weight_kg': 6, 'core.hb': 11 }, /^Rule of 10s not met/, infant(3))).toBe(false);
  });
  it('growth: weight loss sends the baby to the feeding team today; not weighed → weigh today', () => {
    expect(has(cl, { ...clAnswers, [C('weight_trend')]: 'losing' }, /Weight loss: cleft nurse \/ feeding team and paediatrics today/, infant(2))).toBe(true);
    expect(has(cl, { ...clAnswers, [C('weight_trend')]: 'not_weighed' }, /Weigh today and plot/, infant(2))).toBe(true);
  });
  it('feeding teaching and the cleft-team timing are in the first review', () => {
    expect(has(cl, clAnswers, /squeezable cleft bottle/, infant(2))).toBe(true);
    expect(has(cl, clAnswers, /palate repair by 6–12 months/, infant(2))).toBe(true);
  });
  it('asks no wound questions at the first review', () => {
    const ids = composeTemplate(cl, 'wound_review').sections.map(s => s.id);
    expect(ids.some(i => /wound_assessment|wound_infection|wound_dressing/.test(i))).toBe(false);
  });
});

describe('congenital hand difference', () => {
  it('radial deficiency: Fanconi screen before any surgery, echo and the VACTERL screen', () => {
    const t = texts(ch, chAnswers, infant(3));
    expect(t.some(x => /chromosome breakage test for Fanconi anaemia/.test(x))).toBe(true);
    expect(t.some(x => /^Echocardiogram/.test(x))).toBe(true);
    expect(t.some(x => /Renal ultrasound and spine X-ray/.test(x))).toBe(true);
    expect(t.some(x => /centralisation \/ radialisation/.test(x))).toBe(true);
  });
  it('a constriction ring with distal swelling is released now', () => {
    expect(has(ch, { ...chAnswers, [H('anomaly')]: 'band', [H('band_severity')]: 'swelling' }, /urgent release \(Z-plasty\) now/, infant(3))).toBe(true);
  });
  it('syndactyly: a border web is released earlier than a central web', () => {
    const syn = { ...chAnswers, [H('anomaly')]: 'syndactyly', [H('side')]: 'right', [H('syn_type')]: 'simple' };
    expect(has(ch, { ...syn, [H('syn_webs')]: ['first'] }, /border web.*about 6 months/, infant(3))).toBe(true);
    expect(has(ch, { ...syn, [H('syn_webs')]: ['third'] }, /Central web syndactyly: release at about 12–18 months/, infant(3))).toBe(true);
  });
});

describe('open spina bifida', () => {
  it('unrepaired sac: moist sterile cover, latex-free from birth, closure within 48–72 hours', () => {
    const t = texts(sb, sbAnswers, infant(0));
    expect(t.some(x => /saline-soaked non-adherent dressing/.test(x))).toBe(true);
    expect(t.some(x => /^Latex-free gloves and equipment from birth/.test(x))).toBe(true);
    expect(t.some(x => /closure within 48–72 hours of birth/.test(x))).toBe(true);
  });
  it('a leaking sac: neurosurgery today and antibiotics dosed with the neonatal team (no adult default)', () => {
    const t = texts(sb, { ...sbAnswers, [S('sac')]: 'leaking' }, infant(0));
    expect(t.some(x => /Neurosurgery today: leaking or open sac/.test(x))).toBe(true);
    expect(t.some(x => /neonatal and neurosurgical teams/.test(x))).toBe(true);
  });
  it('bulging fontanelle: neurosurgery now; bladder not assessed: renal and bladder ultrasound', () => {
    expect(has(sb, { ...sbAnswers, [S('fontanelle')]: 'bulging' }, /neurosurgery now; urgent cranial imaging/, infant(0))).toBe(true);
    expect(has(sb, sbAnswers, /Renal and bladder ultrasound/, infant(0))).toBe(true);
  });
  it('follow-up: new weakness looks for a tethered cord', () => {
    const fu = { ...sbAnswers, [S('stage')]: 'long_term', [S('sac')]: 'closed_healing', [S('shunt_symptoms')]: ['none'], [S('tether_signs')]: ['weakness'], [S('skin')]: 'intact', [S('latex')]: 'in_place' };
    expect(has(sb, fu, /Possible tethered cord/, adult({ ageYears: 6, sex: 'female' }), 'follow_up')).toBe(true);
  });
});

describe('vaginal atresia', () => {
  it('MRKH: dilators first, renal ultrasound, karyotype and fertility counselling', () => {
    const t = texts(va, vaAnswers, teen());
    expect(t.some(x => /vaginal dilator therapy is first line/.test(x))).toBe(true);
    expect(t.some(x => /^Renal ultrasound/.test(x))).toBe(true);
    expect(t.some(x => /^Karyotype/.test(x))).toBe(true);
    expect(t.some(x => /Fertility counselling/.test(x))).toBe(true);
  });
  it('obstruction: hymenotomy for an imperforate hymen, catheter for retention, no needle aspiration', () => {
    const a = { ...vaAnswers, [V('congenital_kind')]: 'imperforate_hymen', [V('symptoms')]: ['cyclic_pain', 'retention'], [V('membrane')]: 'yes', [V('imaging')]: 'haematocolpos' };
    const t = texts(va, a, teen({ ageYears: 13 }));
    expect(t.some(x => /^Imperforate hymen: hymenotomy.*no needle aspiration/.test(x))).toBe(true);
    expect(t.some(x => /^Urinary retention: urethral catheter now/.test(x))).toBe(true);
  });
  it('the sex: male on the record → caution; not recorded → record it first', () => {
    expect(plan(va, vaAnswers, teen({ sex: 'male' })).cautions.some(c => /The record says male/.test(c))).toBe(true);
    expect(has(va, vaAnswers, /^Record the sex on the patient record/, teen({ sex: null }))).toBe(true);
    expect(has(va, vaAnswers, /^Record the sex on the patient record/, teen())).toBe(false);
  });
  it('FGM: safeguarding under the VAPP Act 2015', () => {
    expect(has(va, { ...vaAnswers, [V('origin')]: 'acquired', [V('acquired_cause')]: 'fgm' }, /VAPP Act 2015/, teen({ ageYears: 24 }))).toBe(true);
  });
});
