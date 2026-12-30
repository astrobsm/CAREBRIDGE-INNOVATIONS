/**
 * Condition reviews, stage 3: tendon injury of the upper and lower limb, and
 * the shared VTE rule for lower-limb immobilisation (NICE NG89 1.12).
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPatient, ReviewPhase } from '../types';
import { getModule } from '../registry';
import { planLines } from '../planBuilder';
import { adult, planFor } from './fixtures';
import { conditionReviewLinks, CONDITION_REVIEWS } from '../condition/catalog';
import { NSAID_BLOCK_TEXT } from '../condition/shared';
import {
  EXTENSOR_ZONES, FLEXOR_ZONES, TENDON_UL_MODULE_ID, repairTimingLine, splintLine, tendonInjuryUpperLimbReview as ul, ulTendonCodes,
} from '../procedures/limb_hand_burns/tendonInjuryUpperLimbReview';
import {
  LOWER_TENDONS, TENDON_LL_MODULE_ID, lowerTendonCode, tendonInjuryLowerLimbReview as ll, type LowerTendon,
} from '../procedures/limb_hand_burns/tendonInjuryLowerLimbReview';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';
import { decodeIcd } from '../../../../data/icd10cm/icd10cm';
import { ICD10CM_PACKED } from '../../../../data/icd10cm/icd10cm.data';

const U = (x: string) => `${TENDON_UL_MODULE_ID}.${x}`;
const LL = (x: string) => `${TENDON_LL_MODULE_ID}.${x}`;
const codes = new Set(decodeIcd(ICD10CM_PACKED).map(e => e.code));

const plan = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p: ReviewPatient = adult()) => planFor(m, phase, a, p).plan;
const lines = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review', p?: ReviewPatient) => planLines(plan(m, a, phase, p)).map(l => l.line);
const has = (m: ProcedureModule, a: EncounterAnswers, re: RegExp, phase?: ReviewPhase) => lines(m, a, phase).some(l => re.test(l.text));
const abx = (m: ProcedureModule, a: EncounterAnswers) => plan(m, a).general
  .filter(g => g.heading === 'Antibiotic prophylaxis and infection').flatMap(g => g.items);
const vte = (m: ProcedureModule, a: EncounterAnswers, phase: ReviewPhase = 'wound_review') => plan(m, a, phase).general.filter(g => g.heading === 'VTE prophylaxis').flatMap(g => g.items);

/** A complete adult (58, male, 70 kg, creatinine 80 µmol/L), the shared inputs filled in. */
const shared = (F: (x: string) => string, setting = 'outpatient'): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': 'none',
  [F('care_setting')]: setting, [F('antibiotic_allergy')]: 'none', [F('bleeding_risk')]: ['none'], [F('platelets')]: 250, [F('creatinine')]: 80,
});

/** A clean knife cut of the right index flexor in zone II, 6 hours old. */
const ulFull: EncounterAnswers = {
  ...shared(U), [U('side')]: 'right', [U('tendon')]: 'flexor', [U('digits')]: ['index'], [U('flexor_zone')]: 'II',
  [U('injury_type')]: 'open', [U('mechanism')]: 'clean', [U('hours')]: 6, [U('extent')]: 'complete',
  [U('sensation')]: 'normal', [U('perfusion')]: 'normal', [U('xray')]: 'normal',
};
/** A closed right Achilles rupture 2 days old, outpatient in a boot. */
const llFull: EncounterAnswers = {
  ...shared(LL), [LL('side')]: 'right', [LL('tendon')]: 'achilles', [LL('injury_type')]: 'closed', [LL('closed_cause')]: 'sport',
  [LL('days')]: 2, [LL('extent')]: 'complete', [LL('achilles_tests')]: ['simmonds', 'gap'], [LL('gap_mm')]: 6,
  [LL('risk_factors')]: ['none'], [LL('activity')]: 'moderate', [LL('achilles_choice')]: 'functional', 'core.caprini': ['immobilizing_cast'],
};

describe('registration', () => {
  it('registers both tendon reviews and shows all five condition chips', () => {
    expect(getModule(TENDON_UL_MODULE_ID)?.condition?.chipLabel).toBe('Tendon injury – upper limb');
    expect(getModule(TENDON_LL_MODULE_ID)?.condition?.chipLabel).toBe('Tendon injury – lower limb');
    expect(CONDITION_REVIEWS.every(c => c.built)).toBe(true);
    expect(conditionReviewLinks('P').map(l => l.label)).toEqual([
      'Diabetic foot ulcer', 'Pressure sore', 'Tendon injury – upper limb', 'Tendon injury – lower limb', 'Hand infection',
      'Venous leg ulcer', 'Cellulitis / abscess', 'Burns', 'Keloid / hypertrophic scar',
      'Hidradenitis suppurativa', 'Fournier\'s gangrene', 'Scalp tumour', 'Skin cancer in albinism',
      'Stevens-Johnson syndrome / TEN', 'Drug reaction / skin wound care', 'Abdominal wound breakdown', 'Open fracture',
      'Cleft lip / palate', 'Congenital hand difference', 'Open spina bifida', 'Vaginal atresia',
      'Chronic leg ulcer',
    ]);
  });
  it('asks the core tetanus question and builds the shared plan', () => {
    expect(ul.includeCore?.wound_review).toContain('tetanus');
    expect(ll.includeCore?.wound_review).toContain('tetanus');
    for (const [m, a] of [[ul, ulFull], [ll, llFull]] as const) {
      const headings = plan(m, a).general.map(g => g.heading);
      for (const h of ['VTE prophylaxis', 'Hydration', 'Nutrition', 'Rehabilitation (physiotherapy / OT)']) expect(headings, `${m.id} ${h}`).toContain(h);
    }
  });
});

describe('upper limb: ICD-10-CM codes', () => {
  it('codes by tendon, zone, side, digit and open or closed', () => {
    expect(ulTendonCodes('flexor', 'II', 'right', 'open', ['index']).codes).toEqual(['S66.120A']);
    expect(ulTendonCodes('extensor', 'VI', 'left', 'closed', ['little']).codes).toEqual(['S66.317A']);
    expect(ulTendonCodes('flexor', 'T1', 'right', 'open', ['thumb']).codes).toEqual(['S66.021A']);
    expect(ulTendonCodes('flexor', 'V', 'left', 'open', ['middle']).codes).toEqual(['S56.124A']);
    expect(ulTendonCodes('extensor', 'VIII', 'left', 'open', ['thumb']).codes).toEqual(['S56.322A']);
    expect(ulTendonCodes('flexor', 'V', 'right', 'open', ['wrist']).codes).toEqual(['S56.221A']);
    expect(ulTendonCodes('flexor', 'IV', 'right', 'open', ['wrist']).codes).toEqual(['S66.821A']);
    expect(ulTendonCodes('flexor', 'II', 'right', 'open', ['index', 'middle']).codes).toEqual(['S66.120A', 'S66.122A']);
  });
  it('every code it can produce exists in ICD-10-CM', () => {
    const made = new Set<string>();
    for (const t of ['flexor', 'extensor'] as const) for (const z of (t === 'flexor' ? FLEXOR_ZONES : EXTENSOR_ZONES)) {
      for (const side of ['right', 'left'] as const) for (const kind of ['open', 'closed'] as const) {
        for (const c of ulTendonCodes(t, z.value, side, kind, ['thumb', 'index', 'middle', 'ring', 'little', 'wrist']).codes) made.add(c);
      }
    }
    expect(made.size).toBeGreaterThan(40);
    for (const c of made) expect(codes.has(c), c).toBe(true);
  });
  it('asks instead of guessing', () => {
    expect(ulTendonCodes('flexor', 'II', null, 'open', ['index']).missing).toMatch(/arm/);
    expect(ulTendonCodes('flexor', null, 'right', 'open', ['index']).missing).toMatch(/zone/);
    expect(ulTendonCodes('flexor', 'II', 'right', null, ['index']).missing).toMatch(/open or closed/);
    expect(plan(ul, { ...ulFull, [U('side')]: undefined as never }).problems.some(p => p.code)).toBe(false);
  });
});

describe('upper limb: timing, splint and closed injuries', () => {
  it('plans repair timing by hours since injury', () => {
    expect(repairTimingLine(6, 'Flexor tendon repair')).toMatchObject({ text: expect.stringMatching(/primary repair .* within 24 hours/), priority: 'urgent' });
    expect(repairTimingLine(100, 'Flexor tendon repair').text).toMatch(/delayed primary repair/);
    expect(repairTimingLine(500, 'Flexor tendon repair')).toMatchObject({ text: expect.stringMatching(/reconstruction/) });
    expect(repairTimingLine(500, 'x').priority).toBeUndefined();
    expect(repairTimingLine(null, 'x').text).toMatch(/Record the hours/);
    expect(has(ul, { ...ulFull, [U('hours')]: 500 }, /reconstruction \(tendon graft/)).toBe(true);
  });
  it('chooses the splint by tendon and zone', () => {
    expect(splintLine('flexor', 'II')!.text).toMatch(/Dorsal blocking splint/);
    expect(splintLine('extensor', 'I')!.text).toMatch(/DIP\) extension splint/);
    expect(splintLine('extensor', 'III')!.text).toMatch(/PIP\) extension splint/);
    expect(splintLine('extensor', 'VI')!.text).toMatch(/wrist about 30° extended/);
    expect(splintLine('flexor', null)).toBeNull();
  });
  it('treats a closed mallet with a 6-week splint and a jersey finger urgently', () => {
    const mallet = { ...ulFull, [U('tendon')]: 'extensor', [U('extensor_zone')]: 'I', [U('injury_type')]: 'closed', [U('mechanism')]: undefined as never };
    expect(has(ul, mallet, /Mallet finger: splint the fingertip straight .* 6 weeks/)).toBe(true);
    expect(has(ul, mallet, /hand theatre/)).toBe(false);
    const jersey = { ...ulFull, [U('flexor_zone')]: 'I', [U('injury_type')]: 'closed', [U('mechanism')]: undefined as never };
    expect(lines(ul, jersey).some(l => /jersey finger/.test(l.text) && l.priority === 'urgent')).toBe(true);
  });
  it('makes a poorly perfused finger a same-day emergency', () => {
    expect(lines(ul, { ...ulFull, [U('perfusion')]: 'poor' }).some(l => /restore the circulation/.test(l.text) && l.priority === 'urgent')).toBe(true);
  });
  it('does no core repair for a partial division under half the width', () => {
    expect(has(ul, { ...ulFull, [U('extent')]: 'partial_under' }, /no core repair/)).toBe(true);
    expect(has(ul, { ...ulFull, [U('extent')]: 'partial_under' }, /primary repair in hand theatre/)).toBe(false);
  });
});

describe('antibiotics: only for a bite, contamination or an open fracture', () => {
  it('gives none for a clean cut', () => {
    const a = abx(ul, ulFull);
    expect(a.some(l => l.rx)).toBe(false);
    expect(a.some(l => /No antibiotic: a clean cut/.test(l.text))).toBe(true);
  });
  it('gives co-amoxiclav for 3 days by mouth for a bite, doxycycline + metronidazole with a penicillin allergy', () => {
    const bite = { ...ulFull, [U('mechanism')]: 'bite' };
    expect(abx(ul, bite).filter(l => l.rx).map(l => [l.rx!.drugId, l.rx!.route, l.rx!.dose, l.rx!.duration])).toEqual([['amoxicillin_clavulanate', 'oral', '625 mg', '3 days']]);
    expect(abx(ul, { ...bite, [U('antibiotic_allergy')]: 'penicillin_mild' }).filter(l => l.rx).map(l => l.rx!.drugId)).toEqual(['doxycycline', 'metronidazole']);
  });
  it('gives IV co-amoxiclav for an open fracture, clindamycin with a penicillin allergy', () => {
    const fx = { ...ulFull, [U('xray')]: 'fracture' };
    const r = abx(ul, fx).filter(l => l.rx);
    expect(r.map(l => [l.rx!.drugId, l.rx!.route, l.priority])).toEqual([['amoxicillin_clavulanate', 'IV', 'urgent']]);
    expect(abx(ul, { ...fx, [U('antibiotic_allergy')]: 'betalactam_severe' }).filter(l => l.rx).map(l => l.rx!.drugId)).toEqual(['clindamycin']);
  });
  it('gives IV while admitted for a contaminated wound, and nothing until allergy is asked', () => {
    const dirty = { ...llFull, [LL('injury_type')]: 'open', [LL('mechanism')]: 'contaminated', [LL('care_setting')]: 'admitted' };
    expect(abx(ll, dirty).filter(l => l.rx).map(l => l.rx!.route)).toEqual(['IV']);
    const unasked = abx(ll, { ...dirty, [LL('antibiotic_allergy')]: undefined as never });
    expect(unasked.some(l => l.rx)).toBe(false);
    expect(unasked.some(l => /Ask about antibiotic allergy/.test(l.text))).toBe(true);
  });
  it('suggests only formulary drugs by a route the formulary has', () => {
    const scenarios: [ProcedureModule, EncounterAnswers][] = [
      [ul, { ...ulFull, [U('mechanism')]: 'bite' }], [ul, { ...ulFull, [U('mechanism')]: 'bite', [U('antibiotic_allergy')]: 'penicillin_mild' }],
      [ul, { ...ulFull, [U('xray')]: 'fracture' }], [ul, { ...ulFull, [U('xray')]: 'fracture', [U('antibiotic_allergy')]: 'betalactam_severe' }],
      [ll, { ...llFull, [LL('injury_type')]: 'open', [LL('mechanism')]: 'contaminated' }],
      [ll, { ...llFull, [LL('injury_type')]: 'open', [LL('mechanism')]: 'contaminated', [LL('antibiotic_allergy')]: 'penicillin_mild' }],
      [ll, { ...llFull, [LL('injury_type')]: 'open', [LL('mechanism')]: 'contaminated', [LL('care_setting')]: 'admitted', [LL('antibiotic_allergy')]: 'penicillin_mild' }],
      [ll, llFull],
    ];
    let n = 0;
    for (const [m, a] of scenarios) for (const l of planLines(plan(m, a)).map(x => x.line).filter(x => x.rx)) {
      const drug = BNF_DRUG_DATABASE.find(d => d.id === l.rx!.drugId);
      expect(drug, l.rx!.drugId).toBeTruthy();
      expect(drug!.formulations.some(fm => fm.route === l.rx!.route), `${l.rx!.drugId} ${l.rx!.route}`).toBe(true);
      n++;
    }
    expect(n).toBeGreaterThan(10);
  });
});

describe('lower limb: codes', () => {
  it('codes by tendon, side, level and open or closed', () => {
    expect(lowerTendonCode('achilles', 'right', 'closed', null, false).code).toBe('S86.011A');
    expect(lowerTendonCode('patellar', 'left', 'open', null, false).code).toBe('S76.122A');
    expect(lowerTendonCode('tibialis_anterior', 'right', 'closed', 'lower_leg', false).code).toBe('S86.211A');
    expect(lowerTendonCode('toe_extensor', 'left', 'open', 'ankle_foot', false).code).toBe('S96.122A');
    expect(lowerTendonCode('peroneal', 'right', 'closed', 'ankle_foot', false).code).toBe('S96.811A');
    expect(lowerTendonCode('achilles', 'right', 'closed', null, true).code).toBe('M66.361');
    expect(lowerTendonCode('peroneal', 'right', 'closed', 'lower_leg', false).missing).toBeUndefined();
    expect(lowerTendonCode('peroneal', 'right', 'closed', null, false).missing).toMatch(/level/);
  });
  it('every code it can produce exists in ICD-10-CM', () => {
    const made = new Set<string>();
    for (const t of LOWER_TENDONS.map(x => x.value) as LowerTendon[]) for (const side of ['right', 'left'] as const) {
      for (const kind of ['open', 'closed'] as const) for (const level of ['lower_leg', 'ankle_foot'] as const) for (const sp of [false, true]) {
        const c = lowerTendonCode(t, side, kind, level, sp).code;
        if (c) made.add(c);
      }
    }
    expect(made.size).toBeGreaterThan(30);
    for (const c of made) expect(codes.has(c), c).toBe(true);
  });
});

describe('lower limb: management', () => {
  it('Achilles: equinus cast today (boot the alternative), the shared decision, and the functional protocol when chosen', () => {
    // Owner 27 Dec 2026: the default is a below-knee equinus cast; the boot is named after it.
    const today = lines(ll, llFull).find(l => /equinus cast today/.test(l.text))?.text ?? '';
    expect(today).toMatch(/^Below-knee equinus cast today/);
    expect(today.indexOf('cast')).toBeLessThan(today.indexOf('boot'));
    expect(today).toMatch(/functional boot with heel wedges is the alternative when available/);
    expect(has(ll, llFull, /Discuss operative repair and functional rehabilitation/)).toBe(true);
    expect(has(ll, llFull, /^Functional rehabilitation: equinus cast, or a functional boot/)).toBe(true);
    expect(has(ll, llFull, /ankle brought to neutral step by step over weeks 4–8/)).toBe(true);
    expect(has(ll, { ...llFull, [LL('gap_mm')]: 15 }, /Favours surgery: a 15 mm gap/)).toBe(true);
    expect(has(ll, { ...llFull, 'core.diabetes': 'oral' }, /Favours functional treatment: higher wound risk with diabetes/)).toBe(true);
    expect(has(ll, { ...llFull, [LL('days')]: 40 }, /over 4 weeks old: foot and ankle surgeon/)).toBe(true);
    expect(has(ll, { ...llFull, [LL('days')]: 40 }, /equinus cast today/)).toBe(false);
  });
  it('extensor mechanism: no straight-leg raise means surgery this week', () => {
    const knee = { ...llFull, [LL('tendon')]: 'quadriceps', [LL('slr')]: 'no', 'core.caprini': ['immobilizing_cast'] };
    expect(lines(ll, knee).some(l => /Complete quadriceps tendon rupture: orthopaedic surgeon this week/.test(l.text) && l.priority === 'urgent')).toBe(true);
    expect(has(ll, { ...knee, [LL('slr')]: 'yes', [LL('extent')]: 'partial' }, /brace locked straight for 4–6 weeks/)).toBe(true);
    expect(has(ll, { ...knee, [LL('slr')]: undefined as never }, /Test the straight-leg raise/)).toBe(true);
  });
  it('fluoroquinolone: a caution to stop and avoid them', () => {
    expect(plan(ll, { ...llFull, [LL('risk_factors')]: ['fluoroquinolone'] }).cautions.some(c => /avoid fluoroquinolones/.test(c))).toBe(true);
  });
});

describe('VTE during lower-limb immobilisation (NICE NG89 1.12)', () => {
  it('runs Caprini for an outpatient in a boot: enoxaparin while immobilised, no mechanical line', () => {
    // 58 years (1) + immobilising cast (2) = Caprini 3.
    const items = vte(ll, llFull);
    const enox = items.find(l => l.rx?.drugId === 'enoxaparin');
    expect(enox?.rx).toMatchObject({ dose: '40 mg', frequency: 'od', route: 'SC', duration: 'the time in the cast or boot' });
    expect(enox?.why).toMatch(/NICE NG89 1\.12/);
    expect(items.some(l => /stockings|pneumatic/.test(l.text))).toBe(false);
  });
  it('no pharmacological prophylaxis at low risk, and a reminder to tick the cast factor', () => {
    const items = vte(ll, { ...llFull, 'core.caprini': ['none'] });
    expect(items.some(l => /Tick 'Immobilising plaster cast'/.test(l.text))).toBe(true);
    expect(items.some(l => /No pharmacological VTE prophylaxis at this risk/.test(l.text))).toBe(true);
    expect(items.some(l => l.rx)).toBe(false);
  });
  it('blocks enoxaparin for bleeding risk and leaves the upper limb outpatient rule unchanged', () => {
    const bleed = vte(ll, { ...llFull, [LL('bleeding_risk')]: ['active_bleeding'] });
    expect(bleed.some(l => l.rx)).toBe(false);
    expect(bleed.some(l => /No pharmacological prophylaxis until the bleeding risk has been reviewed/.test(l.text))).toBe(true);
    expect(vte(ul, ulFull).some(l => /No pharmacological VTE prophylaxis as an outpatient/.test(l.text))).toBe(true);
  });
  it('admitted with the leg immobilised: no stockings on the injured leg', () => {
    const items = vte(ll, { ...llFull, [LL('care_setting')]: 'admitted' });
    expect(items.some(l => /no anti-embolism stockings \(the injured leg is in a boot, cast or brace\)/.test(l.text))).toBe(true);
  });
  it('follow-up: stops once the boot is off', () => {
    const base = { ...llFull, [LL('weeks')]: 10, [LL('problems')]: ['none'] };
    expect(vte(ll, { ...base, [LL('immobilised')]: 'no' }, 'follow_up').some(l => /No pharmacological VTE prophylaxis as an outpatient/.test(l.text))).toBe(true);
    expect(vte(ll, { ...base, [LL('immobilised')]: 'yes' }, 'follow_up').some(l => l.rx?.drugId === 'enoxaparin')).toBe(true);
  });
});

describe('NSAIDs: blocked when diabetes is recorded (owner decision 26 Dec, extended)', () => {
  const blocked = (m: ProcedureModule, a: EncounterAnswers) => {
    const p = plan(m, a);
    const t = planLines(p).map(l => l.line);
    return { caution: p.cautions.includes(NSAID_BLOCK_TEXT), offered: t.some(l => /Add a regular NSAID/.test(l.text)) };
  };
  it('both reviews', () => {
    expect(blocked(ul, { ...ulFull, 'core.diabetes': 'oral' })).toEqual({ caution: true, offered: false });
    expect(blocked(ll, { ...llFull, 'core.diabetes': 'insulin' })).toEqual({ caution: true, offered: false });
    expect(blocked(ul, ulFull)).toEqual({ caution: false, offered: true });
  });
});
