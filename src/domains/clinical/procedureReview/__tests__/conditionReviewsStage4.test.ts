/**
 * Condition reviews, stage 4 (owner-confirmed 27 Dec 2026): the venous leg ulcer and
 * the cellulitis / abscess reviews. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPatient, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { planLines } from '../planBuilder';
import { adult, contextFor, planFor } from './fixtures';
import { CONDITION_DRUG_IDS } from '../condition/rx';
import { CONDITION_REVIEWS, conditionReviewLinks } from '../condition/catalog';
import { NSAID_BLOCK_TEXT } from '../condition/shared';
import { HEALING_TARGET } from '../condition/followUp';
import { CONDITION_HANDOUT_MODULES, CONDITION_TEXT } from '../condition/handoutText';
import {
  VLU_MODULE_ID, VLU_SITES, compressionBand, venousLegUlcerReview as vlu, vluDiagnoses,
} from '../procedures/wound/venousLegUlcerReview';
import {
  CELLULITIS_MODULE_ID, CELL_SITES, cellulitisAbscessReview as cell, cellulitisDiagnoses,
} from '../procedures/wound/cellulitisAbscessReview';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const V = (x: string) => `${VLU_MODULE_ID}.${x}`;
const C = (x: string) => `${CELLULITIS_MODULE_ID}.${x}`;
const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));

const plan = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(m, phase, a, p).plan;
const lines = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(m, a, phase, p)).map(l => l.line);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, phase?: ReviewPhase, p?: ReviewPatient) => lines(m, a, phase, p).some(l => re.test(l.text));
const rxs = (m: ProcedureModule, a: EncounterAnswers, p?: ReviewPatient) => plan(m, a, 'wound_review', p).general
  .filter(g => g.heading === 'Antibiotic prophylaxis and infection').flatMap(g => g.items).filter(l => l.rx).map(l => l.rx!);
const ids = (m: ProcedureModule, a: EncounterAnswers, p?: ReviewPatient) => rxs(m, a, p).map(r => r.drugId);
const ctx = (m: ProcedureModule, a: EncounterAnswers) => contextFor(m, 'wound_review', a);

/** A complete adult (58, male, 70 kg, creatinine 80 µmol/L), the shared condition inputs filled in. */
const shared = (F: (x: string) => string, setting = 'outpatient'): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': 'none',
  [F('care_setting')]: setting, [F('antibiotic_allergy')]: 'none', [F('bleeding_risk')]: ['none'], [F('platelets')]: 250, [F('creatinine')]: 80,
});

/** A right calf venous ulcer from varicose veins, fat exposed, 10 weeks, ABPI 1.0. */
const vluFull: EncounterAnswers = {
  ...shared(V), [V('side')]: 'right', [V('site')]: 'calf', [V('ulcer_depth')]: 'fat', [V('weeks')]: 10, [V('episode')]: 'first',
  [V('cause')]: 'varicose', [V('venous_signs')]: ['varicose', 'oedema', 'pigmentation'], [V('atypical')]: ['none'],
  [V('abpi')]: 1.0, [V('pulses')]: 'present', [V('rest_pain')]: 'no', [V('neuropathy')]: 'normal', [V('duplex')]: 'superficial',
};
/** Cellulitis of the left leg, Eron I, no red flags. */
const cellFull: EncounterAnswers = {
  ...shared(C), [C('type')]: 'cellulitis', [C('site')]: 'leg', [C('side')]: 'left', [C('cause')]: 'skin', [C('recurrence_risk')]: ['none'],
  [C('eron')]: 'I', [C('nsti_flags')]: ['none'], [C('mrsa_risk')]: 'no', [C('edge_marked')]: 'yes',
};

describe('registration', () => {
  it('registers both reviews as condition modules with chips, owner-confirmed', () => {
    expect(getModule(VLU_MODULE_ID)?.condition?.chipLabel).toBe('Venous leg ulcer');
    expect(getModule(CELLULITIS_MODULE_ID)?.condition?.chipLabel).toBe('Cellulitis / abscess');
    expect(conditionReviewLinks('P').map(l => l.label)).toEqual(expect.arrayContaining(['Venous leg ulcer', 'Cellulitis / abscess']));
    for (const id of [VLU_MODULE_ID, CELLULITIS_MODULE_ID]) expect(CONDITION_REVIEWS.find(c => c.moduleId === id)?.ownerConfirmed).toBe('2026-12-27');
  });
  it('builds the shared plan sections', () => {
    for (const [m, a] of [[vlu, vluFull], [cell, cellFull]] as const) {
      const headings = plan(m, a).general.map(g => g.heading);
      for (const h of ['VTE prophylaxis', 'Hydration', 'Nutrition']) expect(headings, `${m.id} ${h}`).toContain(h);
    }
  });
  it('has a handout in every language', () => {
    expect(CONDITION_HANDOUT_MODULES[VLU_MODULE_ID]).toBe('venous_ulcer');
    expect(CONDITION_HANDOUT_MODULES[CELLULITIS_MODULE_ID]).toBe('cellulitis');
    for (const key of ['venous_ulcer', 'cellulitis'] as const) {
      for (const l of ['en', 'pcm', 'ig', 'yo', 'ha'] as const) {
        const t = CONDITION_TEXT[key][l];
        expect(t.care.length, `${key} ${l}`).toBe(CONDITION_TEXT[key].en.care.length);
        expect(t.danger.length, `${key} ${l}`).toBe(CONDITION_TEXT[key].en.danger.length);
      }
    }
  });
});

describe('venous leg ulcer: ABPI gate before compression', () => {
  const band = (abpi: number | undefined, extra: EncounterAnswers = {}) => compressionBand(ctx(vlu, { ...vluFull, [V('abpi')]: abpi as never, ...extra }));
  it('decides compression from the ABPI', () => {
    expect(band(undefined)).toBe('unknown');
    expect(band(1.0)).toBe('full');
    expect(band(0.8)).toBe('full');
    expect(band(0.7)).toBe('reduced');
    expect(band(0.4)).toBe('none_low');
    expect(band(1.4)).toBe('none_high');
    expect(band(1.0, { [V('side')]: 'both', [V('abpi_other')]: 0.6 })).toBe('reduced');
  });
  it('no compression and an urgent ABPI when it is blank', () => {
    const a = { ...vluFull, [V('abpi')]: undefined as never };
    expect(has(vlu, a, /No compression until the ABPI is measured/)).toBe(true);
    expect(has(vlu, a, /Full compression/)).toBe(false);
  });
  it('full compression at ABPI 0.8–1.3; vascular referral outside it', () => {
    expect(has(vlu, vluFull, /Full compression, about 40 mmHg/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('abpi')]: 0.6 }, /Reduced compression only/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('abpi')]: 0.4 }, /No compression: critical arterial disease/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('abpi')]: 0.4 }, /Vascular surgeon urgently/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('abpi')]: 1.5 }, /falsely high ABPI/)).toBe(true);
  });
  it('cautions with diabetes, neuropathy, heart failure and arterial signs', () => {
    expect(has(vlu, { ...vluFull, 'core.diabetes': 'oral' }, /Diabetes or neuropathy/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('neuropathy')]: 'lost' }, /Diabetes or neuropathy/)).toBe(true);
    expect(has(vlu, { ...vluFull, 'core.cardiac': ['heart_failure'] }, /Heart failure: compression only/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('pulses')]: 'absent' }, /Arterial signs recorded despite this ABPI/)).toBe(true);
  });
  it('biopsy for an atypical or long-standing ulcer; ablation referral', () => {
    expect(has(vlu, { ...vluFull, [V('atypical')]: ['rolled_edge'] }, /Punch biopsy/)).toBe(true);
    expect(has(vlu, { ...vluFull, [V('weeks')]: 30 }, /Punch biopsy/)).toBe(true);
    expect(has(vlu, vluFull, /Punch biopsy/)).toBe(false);
    expect(has(vlu, vluFull, /endovenous ablation/)).toBe(true);
  });
  it('healed: lifelong hosiery', () => {
    expect(has(vlu, { ...vluFull, [V('status')]: 'healed' }, /compression stockings, class 2–3/, 'follow_up')).toBe(true);
  });
  it('antibiotics only for spreading or systemic infection', () => {
    expect(ids(vlu, vluFull)).toEqual([]);
    expect(has(vlu, { ...vluFull, 'core.iwii_overt': ['pain'] }, /antiseptic dressing/)).toBe(true);
    expect(ids(vlu, { ...vluFull, 'core.iwii_spreading': ['extending_erythema'] })).toEqual(['cloxacillin']);
    expect(ids(vlu, { ...vluFull, 'core.iwii_spreading': ['extending_erythema'], 'core.iwii.systemic': ['fever'] })).toEqual(['cloxacillin']);
    expect(rxs(vlu, { ...vluFull, 'core.iwii_spreading': ['extending_erythema'], 'core.iwii.systemic': ['fever'] })[0].route).toBe('IV');
  });
  it('healing target 40% by 4 weeks in follow-up', () => {
    expect(HEALING_TARGET[VLU_MODULE_ID]).toMatchObject({ pct: 40, weeks: 4 });
  });
  it('no stockings for VTE on an ulcerated leg', () => {
    expect(vlu.condition?.stockingsUnsafe?.(ctx(vlu, vluFull))).toMatch(/leg ulcer/);
  });
});

describe('venous leg ulcer: diagnosis codes (ICD-10-CM)', () => {
  const dx = (extra: EncounterAnswers) => vluDiagnoses(ctx(vlu, { ...vluFull, ...extra })).filter(d => d.primary).map(d => d.code);
  it('codes the vein disease and the ulcer by side, site and depth', () => {
    expect(dx({})).toEqual(['I83.012', 'L97.212']);
    expect(dx({ [V('venous_signs')]: ['eczema'] })).toEqual(['I83.212', 'L97.212']);
    expect(dx({ [V('cause')]: 'post_thrombotic', [V('side')]: 'left' })).toEqual(['I87.012', 'L97.222']);
    expect(dx({ [V('cause')]: 'not_known', [V('ulcer_depth')]: undefined as never })).toEqual(['I87.311', 'L97.219']);
    expect(dx({ [V('side')]: 'both' })).toEqual(['I83.012', 'L97.212', 'I83.022', 'L97.222']);
  });
  it('asks instead of guessing', () => {
    expect(vluDiagnoses(ctx(vlu, { ...vluFull, [V('side')]: undefined as never })).some(d => d.code)).toBe(false);
    expect(vluDiagnoses(ctx(vlu, { ...vluFull, [V('cause')]: undefined as never })).some(d => d.code)).toBe(false);
  });
  it('every code it can produce exists in ICD-10-CM', () => {
    const all = new Set<string>();
    for (const side of ['right', 'left']) for (const s of VLU_SITES) for (const cause of ['varicose', 'post_thrombotic', 'not_known'])
      for (const signs of [['none'], ['eczema']]) for (const depth of ['skin', 'fat', 'muscle', 'muscle_necrosis', 'bone', 'bone_necrosis', undefined]) {
        for (const d of vluDiagnoses(ctx(vlu, { ...vluFull, [V('side')]: side, [V('site')]: s.value, [V('cause')]: cause, [V('venous_signs')]: signs, [V('ulcer_depth')]: depth as never }))) {
          if (d.code) all.add(d.code);
        }
      }
    expect(all.size).toBeGreaterThan(50);
    for (const c of all) expect(codes.has(c), c).toBe(true);
  });
});

describe('cellulitis / abscess: severity, red flags and antibiotics', () => {
  it('Eron I–II by mouth: cloxacillin; penicillin allergy clindamycin; MRSA adds doxycycline', () => {
    expect(ids(cell, cellFull)).toEqual(['cloxacillin']);
    expect(rxs(cell, cellFull)[0].route).toBe('oral');
    expect(ids(cell, { ...cellFull, [C('antibiotic_allergy')]: 'penicillin_mild' })).toEqual(['clindamycin']);
    expect(ids(cell, { ...cellFull, [C('mrsa_risk')]: 'yes' })).toEqual(['cloxacillin', 'doxycycline']);
  });
  it('facial cellulitis or a bite: co-amoxiclav', () => {
    expect(ids(cell, { ...cellFull, [C('site')]: 'face', [C('orbital')]: ['none'] })).toEqual(['amoxicillin_clavulanate']);
    expect(ids(cell, { ...cellFull, [C('cause')]: 'dog' })).toEqual(['amoxicillin_clavulanate']);
    expect(ids(cell, { ...cellFull, [C('cause')]: 'dog', [C('antibiotic_allergy')]: 'penicillin_mild' })).toEqual(['doxycycline', 'metronidazole']);
  });
  it('Eron III–IV: admit, IV; allergy alternatives; MRSA adds vancomycin', () => {
    const e3 = { ...cellFull, [C('eron')]: 'III' };
    expect(ids(cell, e3)).toEqual(['cloxacillin']);
    expect(rxs(cell, e3)[0]).toMatchObject({ route: 'IV', dose: '2 g' });
    expect(has(cell, e3, /Admit for IV antibiotics/)).toBe(true);
    expect(ids(cell, { ...e3, [C('antibiotic_allergy')]: 'penicillin_mild' })).toEqual(['ceftriaxone']);
    expect(ids(cell, { ...e3, [C('antibiotic_allergy')]: 'betalactam_severe' })).toEqual(['clindamycin']);
    expect(ids(cell, { ...e3, 'core.diabetes': 'insulin' })).toEqual(['amoxicillin_clavulanate']);
    expect(ids(cell, { ...e3, [C('mrsa_risk')]: 'yes' })).toEqual(['cloxacillin', 'vancomycin']);
  });
  it('pregnancy, child, kidney and allergy-not-asked checks', () => {
    expect(ids(cell, { ...cellFull, [C('mrsa_risk')]: 'yes', 'core.pregnancy': 'pregnant' })).toEqual(['cloxacillin']);
    expect(has(cell, { ...cellFull, [C('mrsa_risk')]: 'yes', 'core.pregnancy': 'pregnant' }, /choose with microbiology/)).toBe(true);
    expect(ids(cell, cellFull, adult({ ageYears: 12 }))).toEqual([]);
    expect(has(cell, cellFull, /BNF for Children/, 'wound_review', adult({ ageYears: 12 }))).toBe(true);
    expect(ids(cell, { ...cellFull, [C('antibiotic_allergy')]: undefined as never })).toEqual([]);
    expect(has(cell, { ...cellFull, [C('antibiotic_allergy')]: undefined as never }, /Ask about antibiotic allergy/)).toBe(true);
    const lowKidney = rxs(cell, { ...cellFull, [C('eron')]: 'III', [C('creatinine')]: 900 });
    expect(lowKidney[0].drugId).toBe('cloxacillin');
  });
  it('a drained abscess without cellulitis needs no antibiotic', () => {
    const abs = { ...cellFull, [C('type')]: 'abscess', [C('drained')]: 'bedside' };
    expect(ids(cell, abs)).toEqual([]);
    expect(has(cell, abs, /no antibiotic needed/)).toBe(true);
    expect(has(cell, { ...abs, [C('drained')]: 'needed' }, /Incision and drainage of the abscess/)).toBe(true);
    expect(ids(cell, { ...abs, [C('type')]: 'abscess_cellulitis' })).toEqual(['cloxacillin']);
  });
  it('red flags for necrotising infection: surgery today, handoff to the NSTI review, empirical IV antibiotics at once (owner 27 Dec)', () => {
    const nsti = { ...cellFull, [C('nsti_flags')]: ['pain', 'bullae'] };
    expect(has(cell, nsti, /Possible necrotising soft-tissue infection: surgical review now/)).toBe(true);
    expect(has(cell, nsti, /start the IV antibiotics below at once, without waiting for theatre/)).toBe(true);
    expect(ids(cell, nsti)).toEqual(['ceftriaxone', 'metronidazole', 'clindamycin']);
    const regimen = rxs(cell, nsti);
    expect(regimen.every(r => r.route === 'IV')).toBe(true);
    expect(regimen.map(r => `${r.dose} ${r.frequency}`)).toEqual(['2 g od', '500 mg q8h', '600 mg q8h']);
    // Every red flag alone starts the same regimen (all seven kept, owner 27 Dec).
    for (const flag of ['pain', 'rapid', 'bullae', 'necrosis', 'crepitus', 'numb', 'woody']) {
      expect(ids(cell, { ...cellFull, [C('nsti_flags')]: [flag] }), flag).toEqual(['ceftriaxone', 'metronidazole', 'clindamycin']);
    }
    // Mild penicillin allergy: ceftriaxone kept (as in the IV cellulitis table).
    expect(ids(cell, { ...nsti, [C('antibiotic_allergy')]: 'penicillin_mild' })).toEqual(['ceftriaxone', 'metronidazole', 'clindamycin']);
    // Severe beta-lactam allergy: ciprofloxacin replaces ceftriaxone; in pregnancy, microbiology instead.
    expect(ids(cell, { ...nsti, [C('antibiotic_allergy')]: 'betalactam_severe' })).toEqual(['ciprofloxacin', 'metronidazole', 'clindamycin']);
    const pregSevere = { ...nsti, [C('antibiotic_allergy')]: 'betalactam_severe', 'core.pregnancy': 'pregnant' };
    expect(ids(cell, pregSevere)).toEqual(['metronidazole', 'clindamycin']);
    expect(has(cell, pregSevere, /choose with microbiology now/)).toBe(true);
    // MRSA risk adds vancomycin by weight.
    expect(ids(cell, { ...nsti, [C('mrsa_risk')]: 'yes' })).toEqual(['ceftriaxone', 'metronidazole', 'clindamycin', 'vancomycin']);
    // Child or allergy not asked: no regimen.
    expect(ids(cell, nsti, adult({ ageYears: 12 }))).toEqual([]);
    expect(has(cell, nsti, /empirical IV antibiotics by weight from the BNF for Children/, 'wound_review', adult({ ageYears: 12 }))).toBe(true);
    expect(ids(cell, { ...nsti, [C('antibiotic_allergy')]: undefined as never })).toEqual([]);
    expect(has(cell, { ...nsti, [C('antibiotic_allergy')]: undefined as never }, /Ask about antibiotic allergy .* now/)).toBe(true);
    expect(cell.handoffs?.some(h => h.moduleId === 'necrotising_soft_tissue_infection')).toBe(true);
    expect(cell.handoffs?.some(h => h.route === '/sti-protocol')).toBe(true);
    expect(getModule('necrotising_soft_tissue_infection')).toBeDefined();
  });
  it('orbital signs: ophthalmology and ENT today, no regimen here', () => {
    const eye = { ...cellFull, [C('site')]: 'periorbital', [C('orbital')]: ['movement'] };
    expect(has(cell, eye, /Orbital cellulitis suspected/)).toBe(true);
    expect(has(cell, eye, /CT of the orbits and sinuses if available/)).toBe(true);
    expect(has(cell, eye, /CT of the orbits if available/)).toBe(true);
    expect(ids(cell, eye)).toEqual([]);
  });
  it('marks the edge and elevates', () => {
    expect(has(cell, { ...cellFull, [C('edge_marked')]: 'no' }, /Mark the edge of the redness/)).toBe(true);
    expect(has(cell, cellFull, /Raise the leg above the hip/)).toBe(true);
  });
  it('NSAIDs blocked when diabetic; no stockings on an infected leg', () => {
    expect(plan(cell, { ...cellFull, 'core.diabetes': 'oral' }).cautions).toContain(NSAID_BLOCK_TEXT);
    expect(cell.condition?.stockingsUnsafe?.(ctx(cell, cellFull))).toMatch(/leg/);
    expect(cell.condition?.stockingsUnsafe?.(ctx(cell, { ...cellFull, [C('site')]: 'back' }))).toBeNull();
  });
});

describe('cellulitis / abscess: diagnosis codes (ICD-10-CM)', () => {
  it('codes by type, site and side, and asks for a missing side', () => {
    const dx = (extra: EncounterAnswers) => cellulitisDiagnoses(ctx(cell, { ...cellFull, ...extra })).filter(d => d.primary).map(d => d.code);
    expect(dx({})).toEqual(['L03.116']);
    expect(dx({ [C('type')]: 'abscess', [C('side')]: 'right' })).toEqual(['L02.415']);
    expect(dx({ [C('type')]: 'abscess_cellulitis', [C('site')]: 'buttock' })).toEqual(['L03.317', 'L02.31']);
    expect(dx({ [C('side')]: undefined as never })).toEqual([undefined]);
  });
  it('every code it can produce exists in ICD-10-CM', () => {
    const all = new Set<string>();
    for (const s of CELL_SITES) for (const side of ['right', 'left']) for (const t of ['cellulitis', 'abscess', 'abscess_cellulitis'])
      for (const cause of ['none_known', 'dog', 'cat', 'human_bite']) {
        for (const d of cellulitisDiagnoses(ctx(cell, { ...cellFull, [C('site')]: s.value, [C('side')]: side, [C('type')]: t, [C('cause')]: cause }))) {
          if (d.code) all.add(d.code);
        }
      }
    expect(all.size).toBeGreaterThan(30);
    for (const c of all) expect(codes.has(c), c).toBe(true);
  });
  it('every drug id it can suggest is in the formulary', () => {
    for (const id of CONDITION_DRUG_IDS) expect(BNF_DRUG_DATABASE.some(d => d.id === id), id).toBe(true);
  });
});
