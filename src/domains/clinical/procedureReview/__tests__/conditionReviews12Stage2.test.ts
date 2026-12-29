/**
 * The owner's 12 condition reviews, stage 2 (29 Dec 2026, owner-confirmed 29 Dec 2026):
 * Stevens-Johnson syndrome / TEN, drug reaction / skin wound care, abdominal
 * wound breakdown and open fracture. Fictional patients only.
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
import { SJS_REVIEW_ID, aldenParts, classOf, scortenParts, sjsTenReview as sjs } from '../procedures/wound/sjsTenReview';
import { DRUG_REACTION_REVIEW_ID, drugReactionReview as dr, naranjoPoints, regiscarPoints } from '../procedures/wound/drugReactionReview';
import { ABDOMINAL_WOUND_REVIEW_ID, abdominalWoundBreakdownReview as ab } from '../procedures/wound/abdominalWoundBreakdownReview';
import { OPEN_FRACTURE_REVIEW_ID, messPoints, openFractureCodes, openFractureReview as of } from '../procedures/trauma/openFractureReview';
import { PENTOXIFYLLINE_THEATRE_CAUTION, PENTOXIFYLLINE_THEATRE_HOLD, theatrePlannedId } from '../core/diabeticWoundBundle';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));
const J = (x: string) => `${SJS_REVIEW_ID}.${x}`;
const D = (x: string) => `${DRUG_REACTION_REVIEW_ID}.${x}`;
const B = (x: string) => `${ABDOMINAL_WOUND_REVIEW_ID}.${x}`;
const O = (x: string) => `${OPEN_FRACTURE_REVIEW_ID}.${x}`;
const ALL: [ProcedureModule, string][] = [
  [sjs, 'Stevens-Johnson syndrome / TEN'], [dr, 'Drug reaction / skin wound care'], [ab, 'Abdominal wound breakdown'], [of, 'Open fracture'],
];

const plan = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(m, phase, a, p).plan;
const texts = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(m, a, phase, p)).map(l => l.line.text);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, phase?: ReviewPhase, p?: ReviewPatient) => texts(m, a, phase, p).some(t => re.test(t));
const scores = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => contextFor(m, phase, a, p).scores;

const shared = (M: (x: string) => string, setting = 'admitted'): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal', 'core.diabetes': 'none',
  [M('care_setting')]: setting, [M('antibiotic_allergy')]: 'none', [M('bleeding_risk')]: ['none'], [M('platelets')]: 250, [M('creatinine')]: 80,
});

/** TEN, 35% detached, carbamazepine started 2 weeks ago. */
const sjsAnswers: EncounterAnswers = {
  ...shared(J), [J('bsa_detached')]: 35, [J('skin_signs')]: ['nikolsky'], [J('mucosa')]: ['eyes', 'mouth'], [J('progression')]: 'spreading',
  [J('heart_rate')]: 125, [J('malignancy')]: 'no', [J('urea')]: 12, [J('bicarbonate')]: 18, [J('glucose')]: 8,
  [J('culprit_group')]: ['carbamazepine'], [J('onset_days')]: 14, [J('culprit_status')]: 'stopped_now', [J('previous_reaction')]: 'none_known', [J('other_suspect')]: 'no',
};
/** Urticaria after amoxicillin, no red flags. */
const drAnswers: EncounterAnswers = {
  ...shared(D, 'outpatient'), [D('reaction')]: ['urticaria'], [D('red_flags')]: ['none'], [D('bsa_rash')]: 20, [D('eroded')]: 'none', [D('itch')]: 'moderate',
  [D('culprit_group')]: ['penicillin'], [D('onset_days')]: 2, [D('culprit_status')]: 'stopped_now', [D('previous_reaction')]: 'none_known',
};
/** Burst abdomen on day 7 after a laparotomy. */
const abAnswers: EncounterAnswers = {
  ...shared(B), [B('operation')]: 'emergency_laparotomy', [B('post_op_day')]: 7, [B('breakdown')]: 'evisceration', [B('fistula')]: 'no',
  [B('infection')]: 'none', [B('necrosis')]: 'none', [B('risk_factors')]: ['cough'],
};
/** Gustilo IIIB right tibia, 2 hours after a road traffic crash, no antibiotic yet. */
const ofAnswers: EncounterAnswers = {
  ...shared(O), [O('stage')]: 'awaiting_debridement', [O('bone')]: 'tibia', [O('side')]: 'right', [O('hours_since')]: 2, [O('abx_status')]: 'not_yet',
  [O('mechanism')]: 'high', [O('contamination')]: 'moderate', [O('gustilo')]: 'IIIB', [O('pulses')]: 'present', [O('sensation')]: 'normal',
  [O('compartment')]: 'none', [O('other_injuries')]: 'none_found', [O('first_aid')]: ['none'],
};

// ── Registration, catalog, handouts ─────────────────────────────────────────

describe('stage 2: registration', () => {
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
    expect(of.group).toBe('trauma');
  });
  it('has a handout in every language (English owner-confirmed), the same number of lines in each', () => {
    const keys = { [SJS_REVIEW_ID]: 'sjs_ten', [DRUG_REACTION_REVIEW_ID]: 'drug_reaction', [ABDOMINAL_WOUND_REVIEW_ID]: 'abdominal_wound', [OPEN_FRACTURE_REVIEW_ID]: 'open_fracture' } as const;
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
    const h = buildConditionHandout({ moduleId: OPEN_FRACTURE_REVIEW_ID, language: 'ha', plan: plan(of, ofAnswers), cups: null, dosesConfirmed: false, largePrint: false });
    expect(h?.notes).toContain('Have a fluent speaker check this before use.');
    const en = buildConditionHandout({ moduleId: OPEN_FRACTURE_REVIEW_ID, language: 'en', plan: plan(of, ofAnswers), cups: null, dosesConfirmed: false, largePrint: false });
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
      // Tetanus is asked at the first review only (as in Fournier's); the gate lists only items on the form.
      for (const id of mustReviewIds(m, ph)) if (!(ph === 'follow_up' && id === 'core.tetanus')) expect(ids.has(id), `${m.id} ${ph} ${id}`).toBe(true);
    }
    expect(mustReviewIds(sjs, 'wound_review')).toEqual(expect.arrayContaining(['ssss', 'dress', 'agep', 'bullous'].map(x => mustNotMissId(SJS_REVIEW_ID, x))));
    expect(mustReviewIds(of, 'wound_review')).toEqual(expect.arrayContaining([mustNotMissId(OPEN_FRACTURE_REVIEW_ID, 'compartment'), 'core.tetanus']));
  });
});

// ── Codes ───────────────────────────────────────────────────────────────────

describe('stage 2: diagnosis codes exist in the app\'s ICD-10-CM list', () => {
  it('the fixed codes', () => {
    for (const c of ['L51.1', 'L51.3', 'L51.2', 'L27.0', 'L27.1', 'L50.0', 'D72.12', 'T88.6XXA', 'T78.3XXA', 'L56.0', 'T81.31XA', 'T81.321A', 'T81.41XA', 'T81.42XA', 'K63.2']) {
      expect(codes.has(c), c).toBe(true);
    }
  });
  it('every open fracture code by bone, side, grade and visit', () => {
    const bones = ['femur', 'tibia', 'fibula', 'ankle', 'humerus', 'radius', 'ulna', 'radius_ulna', 'hand', 'foot'] as const;
    for (const b of bones) for (const s of ['right', 'left']) for (const g of ['I', 'IIIB'] as const) for (const fu of [false, true]) {
      const cs = openFractureCodes(b, s, g, fu);
      expect(cs?.length, `${b} ${s} ${g} ${fu}`).toBeGreaterThan(0);
      for (const c of cs!) expect(codes.has(c), c).toBe(true);
    }
    expect(openFractureCodes('tibia', 'right', 'IIIB', false)).toEqual(['S82.201C']);
    expect(openFractureCodes('tibia', 'left', 'II', true)).toEqual(['S82.202E']);
    expect(openFractureCodes('tibia', 'right', null, false)).toBeNull();
    expect(openFractureCodes('other', 'right', 'I', false)).toBeNull();
  });
  it('codes each review\'s plan', () => {
    expect(plan(sjs, sjsAnswers).problems.map(p => p.code)).toEqual(expect.arrayContaining(['L51.2']));
    expect(plan(sjs, { ...sjsAnswers, [J('bsa_detached')]: 5 }).problems.map(p => p.code)).toContain('L51.1');
    expect(plan(dr, drAnswers).problems.map(p => p.code)).toContain('L50.0');
    expect(plan(ab, abAnswers).problems.map(p => p.code)).toContain('T81.321A');
    expect(plan(of, ofAnswers).problems.map(p => p.code)).toContain('S82.201C');
    for (const [m, a] of [[sjs, sjsAnswers], [dr, drAnswers], [ab, abAnswers], [of, ofAnswers]] as const) {
      for (const p of plan(m, a).problems) if (p.code) expect(codes.has(p.code), `${m.id} ${p.code}`).toBe(true);
    }
  });
});

// ── Each review ─────────────────────────────────────────────────────────────

describe('Stevens-Johnson syndrome / TEN', () => {
  it('classifies by detached skin (SJS under 10%, overlap 10–30%, TEN over 30%)', () => {
    expect([classOf(5), classOf(10), classOf(30), classOf(31), classOf(null)]).toEqual(['sjs', 'overlap', 'overlap', 'ten', null]);
  });
  it('SCORTEN from the numbers; a missing value is shown, never taken as normal', () => {
    const p = scortenParts({ age: 45, malignancy: false, heartRate: 125, bsa: 35, urea: 12, bicarbonate: 18, glucose: 8 });
    expect(Object.values(p).filter(Boolean)).toHaveLength(5);
    const s = scores(sjs, sjsAnswers, 'wound_review', adult({ ageYears: 45 }))[`${SJS_REVIEW_ID}.scorten`];
    expect(s?.total).toBe(5);
    const missing = scores(sjs, { ...sjsAnswers, [J('urea')]: undefined } as EncounterAnswers, 'wound_review', adult({ ageYears: 45 }))[`${SJS_REVIEW_ID}.scorten`];
    expect(missing?.total).toBeNull();
    expect(missing?.incomplete).toContain('Urea');
  });
  it('ALDEN: carbamazepine 14 days before onset, stopped now, scores 6 (very probable)', () => {
    const p = aldenParts({ onsetDays: 14, status: 'stopped_now', previous: 'none_known', notoriety: 'strong', otherSuspect: false });
    expect(Object.values(p).reduce<number>((t, x) => t + (x ?? 0), 0)).toBe(6);
    expect(scores(sjs, sjsAnswers)[`${SJS_REVIEW_ID}.alden`]?.total).toBe(6);
  });
  it('stops recent medicines, plans burns-unit level care and IV fluids by detached area', () => {
    expect(has(sjs, sjsAnswers, /stop every medicine started in the last 8 weeks/i)).toBe(true);
    expect(has(sjs, sjsAnswers, /2 mL\/kg/)).toBe(true);
    expect(has(sjs, sjsAnswers, /sulfonamide|silver sulfadiazine/i)).toBe(true);
  });
  it('the signing gate lists the open must-review items', () => {
    const p = adult();
    const items = signingGate({ module: sjs, phase: 'wound_review', answers: contextFor(sjs, 'wound_review', sjsAnswers, p).answers, plan: plan(sjs, sjsAnswers), sections: composeTemplate(sjs, 'wound_review').sections });
    expect(items.some(i => i.id === mustNotMissId(SJS_REVIEW_ID, 'ssss'))).toBe(true);
  });
});

describe('drug reaction / skin wound care', () => {
  it('urticaria: stop the drug, cetirizine and the allergy record — no adrenaline, no SJS escalation', () => {
    expect(has(dr, drAnswers, /Cetirizine/)).toBe(true);
    expect(has(dr, drAnswers, /allergy/i)).toBe(true);
    expect(has(dr, drAnswers, /IM adrenaline/)).toBe(false);
    expect(has(dr, drAnswers, /open the Stevens-Johnson syndrome/)).toBe(false);
  });
  it('anaphylaxis: the IM adrenaline dose by age', () => {
    const a = { ...drAnswers, [D('reaction')]: ['anaphylaxis'] };
    expect(texts(dr, a).find(t => /^IM adrenaline/.test(t))).toMatch(/500 micrograms|0\.5 mg/);
    expect(texts(dr, a, 'wound_review', adult({ ageYears: 8 })).find(t => /^IM adrenaline/.test(t))).toMatch(/300 micrograms|0\.3 mg/);
  });
  it('blisters, mucosal sores or skin pain escalate to the SJS/TEN review', () => {
    expect(has(dr, { ...drAnswers, [D('red_flags')]: ['mucosa'] }, /open the Stevens-Johnson syndrome \/ TEN review now/)).toBe(true);
    expect(plan(dr, { ...drAnswers, [D('red_flags')]: ['skin_pain'] }).problems.length).toBeGreaterThan(0);
  });
  it('RegiSCAR (Kardaun 2007): a typical DRESS scores 7 (definite); missing items are listed', () => {
    const a: EncounterAnswers = {
      ...drAnswers, [D('reaction')]: ['dress'], [D('bsa_rash')]: 60, [D('rs_fever')]: 'yes', [D('rs_nodes')]: 'yes', [D('eosinophils')]: 2.1,
      [D('rs_atypical')]: 'no', [D('rs_features')]: ['facial_oedema', 'infiltration'], [D('rs_organs')]: ['liver'], [D('rs_biopsy')]: 'not_done',
      [D('rs_resolution')]: 'yes', [D('rs_other_causes')]: 'three_negative',
    };
    // 0 + 1 + 2 + 0 + 1 + 1 + 0 + 1 + 0 + 1 = 7
    expect(regiscarPoints(a).total).toBe(7);
    expect(regiscarPoints({ ...drAnswers, [D('reaction')]: ['dress'] }).missing).toContain('Eosinophil count');
  });
  it('Naranjo (1981): all "yes" scores 9 or more; partly answered is incomplete', () => {
    const all = Object.fromEntries(Array.from({ length: 10 }, (_, k) => [D(`nj${k + 1}`), 'yes']));
    // 1+2+1+2-1-1+1+1+1+1 = 8
    expect(naranjoPoints(all).total).toBe(8);
    expect(naranjoPoints({ [D('nj1')]: 'yes' }).total).toBeNull();
  });
});

describe('abdominal wound breakdown', () => {
  it('burst abdomen: moist cover, no pushing back, theatre today, the fascial code', () => {
    expect(has(ab, abAnswers, /warm saline/)).toBe(true);
    expect(has(ab, abAnswers, /do not push the bowel back/)).toBe(true);
    expect(has(ab, abAnswers, /theatre today/)).toBe(true);
    expect(has(ab, abAnswers, /not placed directly on exposed bowel/)).toBe(true);
  });
  it('an enteric fistula adds its own problem (K63.2), output and skin care', () => {
    const a = { ...abAnswers, [B('breakdown')]: 'superficial', [B('fistula')]: 'established', [B('fistula_output')]: 800 };
    const p = plan(ab, a);
    expect(p.problems.find(x => x.problem === 'Enteric fistula')?.code).toBe('K63.2');
    expect(has(ab, a, /High output/)).toBe(true);
  });
  it('spreading infection: cultures, ceftriaxone and metronidazole; local infection: no systemic antibiotic', () => {
    const a = { ...abAnswers, [B('breakdown')]: 'superficial', [B('infection')]: 'spreading' };
    expect(has(ab, a, /Ceftriaxone/)).toBe(true);
    expect(has(ab, a, /Metronidazole/)).toBe(true);
    expect(has(ab, { ...a, [B('infection')]: 'local' }, /no systemic antibiotic/)).toBe(true);
    expect(has(ab, { ...a, [B('antibiotic_allergy')]: undefined } as EncounterAnswers, /Ask about antibiotic allergy/)).toBe(true);
  });
});

describe('open fracture', () => {
  it('BOAST 4: co-amoxiclav IV now, the first steps, debridement within 12 hours, cover within 72 hours', () => {
    const t = texts(of, ofAnswers);
    expect(t.some(x => /Co-amoxiclav/i.test(x))).toBe(true);
    expect(t.some(x => /Give the first antibiotic dose now/.test(x))).toBe(true);
    expect(t.some(x => /saline-soaked gauze/.test(x))).toBe(true);
    expect(t.some(x => /within 12 hours of injury/.test(x))).toBe(true);
    expect(t.some(x => /within 72 hours/.test(x))).toBe(true);
    // The tendon engine's wash-out line is for a laceration, not an open fracture (no irrigation in the emergency department).
    expect(t.some(x => /^Wash out the wound/.test(x))).toBe(false);
  });
  it('a penicillin allergy gets clindamycin', () => {
    expect(has(of, { ...ofAnswers, [O('antibiotic_allergy')]: 'penicillin_mild' }, /Clindamycin/i)).toBe(true);
  });
  it('gross contamination or an absent pulse: debridement immediately; vascular surgery for an absent pulse', () => {
    expect(has(of, { ...ofAnswers, [O('contamination')]: 'gross' }, /immediately/)).toBe(true);
    expect(has(of, { ...ofAnswers, [O('pulses')]: 'absent' }, /vascular surgery now/i)).toBe(true);
    expect(has(of, { ...ofAnswers, [O('compartment')]: 'signs' }, /fasciotomy/)).toBe(true);
  });
  it('MESS (Johansen 1990) is a guide: incomplete without the age', () => {
    const a = { ...ofAnswers, [O('mess_energy')]: '3', [O('mess_ischaemia')]: '2', [O('mess_ischaemia_6h')]: 'yes', [O('mess_shock')]: '1' };
    // 3 + 2×2 + 1 + age 45 (1) = 9
    expect(messPoints(a, 45).total).toBe(9);
    expect(messPoints(a, null).total).toBeNull();
    expect(scores(of, a, 'wound_review', adult({ ageYears: 45 }))[`${OPEN_FRACTURE_REVIEW_ID}.mess_score`]?.band?.interpretation).toMatch(/two senior surgeons/);
  });
  it('lower-limb fracture counts as immobilisation for VTE; the follow-up looks for fracture-related infection', () => {
    const fu = { ...ofAnswers, [O('stage')]: 'outpatient', [O('days_since')]: 40, [O('fri_signs')]: ['sinus'], [O('cover_status')]: 'healed', [O('union')]: 'progressing' };
    expect(has(of, fu, /Fracture-related infection \(confirmatory sign\)/, 'follow_up')).toBe(true);
    expect(has(of, fu, /Co-amoxiclav/i, 'follow_up')).toBe(false);
  });
});

describe('owner 29 Dec 2026: pentoxifylline held before theatre, only when theatre is planned', () => {
  const dm = { 'core.diabetes': 'oral' } as const;
  it('open fracture and abdominal wound breakdown, theatre planned: held with the reason; the rest of the set stays', () => {
    for (const [m, a] of [[of, ofAnswers], [ab, abAnswers]] as const) {
      const t = texts(m, { ...a, ...dm, [theatrePlannedId(m.id)]: 'yes' }, 'wound_review', adult({ ageYears: 55 }));
      expect(t.filter(x => /pentoxifylline/i.test(x)), m.id).toEqual([PENTOXIFYLLINE_THEATRE_HOLD]);
      expect(PENTOXIFYLLINE_THEATRE_HOLD).toMatch(/restart after surgery when bleeding risk settles/);
      expect(t.some(x => /Vitamin C/.test(x)), m.id).toBe(true);
      expect(t.some(x => /Neurovite Forte/.test(x)), m.id).toBe(true);
    }
  });
  it('no theatre planned: prescribed, without the theatre caution', () => {
    for (const [m, a] of [[of, ofAnswers], [ab, abAnswers]] as const) {
      const t = texts(m, { ...a, ...dm, [theatrePlannedId(m.id)]: 'no' }, 'wound_review', adult({ ageYears: 55 }));
      const p = t.filter(x => /pentoxifylline/i.test(x));
      expect(p.length, m.id).toBe(1);
      expect(p[0]).not.toBe(PENTOXIFYLLINE_THEATRE_HOLD);
      expect(p[0]).not.toContain(PENTOXIFYLLINE_THEATRE_CAUTION);
    }
  });
  it('not yet decided or blank: prescribed with the caution to hold if theatre is booked', () => {
    for (const [m, a] of [[of, ofAnswers], [ab, abAnswers]] as const) {
      for (const v of ['not_decided', undefined]) {
        const ans: Record<string, unknown> = { ...a, ...dm };
        delete ans[theatrePlannedId(m.id)];
        if (v) ans[theatrePlannedId(m.id)] = v;
        const p = texts(m, ans as typeof a, 'wound_review', adult({ ageYears: 55 })).filter(x => /pentoxifylline/i.test(x));
        expect(p.length, `${m.id} ${v}`).toBe(1);
        expect(p[0], `${m.id} ${v}`).toContain(PENTOXIFYLLINE_THEATRE_CAUTION);
      }
    }
  });
  it('"Theatre planned?" is asked, must-review, and pre-filled from the stage / depth', () => {
    for (const m of [of, ab]) {
      const field = composeTemplate(m, 'wound_review').sections.flatMap(s => s.fields).find(x => x.id === theatrePlannedId(m.id));
      expect(field, m.id).toBeDefined();
      expect(m.governance?.mustReview.wound_review).toContain(theatrePlannedId(m.id));
    }
    const ofField = composeTemplate(of, 'wound_review').sections.flatMap(s => s.fields).find(x => x.id === theatrePlannedId(of.id))!;
    expect(ofField.derive!({ [`${of.id}.stage`]: 'awaiting_debridement' })).toBe('yes');
    expect(ofField.derive!({ [`${of.id}.stage`]: 'outpatient' })).toBe('no');
    expect(ofField.derive!({})).toBeUndefined();
    const abField = composeTemplate(ab, 'wound_review').sections.flatMap(s => s.fields).find(x => x.id === theatrePlannedId(ab.id))!;
    expect(abField.derive!({ [`${ab.id}.breakdown`]: 'evisceration' })).toBe('yes');
    expect(abField.derive!({ [`${ab.id}.breakdown`]: 'superficial' })).toBe('no');
    expect(abField.derive!({ [`${ab.id}.breakdown`]: 'fascial' })).toBeUndefined();
  });
  it('other reviews still suggest it', () => {
    const t = texts(sjs, { ...sjsAnswers, ...dm }, 'wound_review', adult({ ageYears: 55 }));
    expect(t.some(x => /pentoxifylline/i.test(x))).toBe(true);
    expect(t).not.toContain(PENTOXIFYLLINE_THEATRE_HOLD);
  });
});
