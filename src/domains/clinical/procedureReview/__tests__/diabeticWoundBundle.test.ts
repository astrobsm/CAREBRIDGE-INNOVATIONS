/**
 * The practice's diabetic wound support set (owner directive 27 Dec 2026):
 * every wound review of an adult with diabetes suggests vitamin A, vitamin C,
 * Astyfer, pentoxifylline and Neurovite Forte at the owner's doses, with the
 * usual holds. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ProcedureModule, ReviewPatient } from '../types';
import type { PlanLine } from '../../scribe/scribePlan';
import { PROCEDURE_MODULES, getModule } from '../registry';
import { planFor, adult } from './fixtures';
import { getDrugById } from '../../../../data/bnfDrugDatabase';
import { DIABETIC_WOUND_DRUG_IDS, DIABETIC_WOUND_WHY, PENTOXIFYLLINE_HELD_BEFORE_THEATRE_MODULE_IDS, PENTOXIFYLLINE_THEATRE_HOLD } from '../core/diabeticWoundBundle';

const WOUND_MODULES = PROCEDURE_MODULES.filter(m => m.phases.includes('wound_review'));
const dmLines = (m: ProcedureModule, a: EncounterAnswers, p: ReviewPatient = adult()) => {
  const out = planFor(m, 'wound_review', a, p);
  return { lines: out.plan.comorbidities.filter(c => c.condition === 'Diabetes').flatMap(c => c.actions), cautions: out.plan.cautions };
};
const bundle = (lines: PlanLine[]) => lines.filter(l => (l.why ?? '').startsWith(DIABETIC_WOUND_WHY));
const rxOf = (lines: PlanLine[], id: string) => lines.filter(l => l.rx?.drugId === id);
const DM: EncounterAnswers = { 'core.diabetes': 'oral' };
const dfu = getModule('diabetic_foot_ulcer_review')!;
const vlu = getModule('venous_leg_ulcer_review')!;
const wcr = getModule('wound_care_review')!;

describe('diabetic wound support set', () => {
  it('every drug id resolves in the formulary', () => {
    for (const id of DIABETIC_WOUND_DRUG_IDS) expect(getDrugById(id), id).toBeDefined();
  });

  it('is added in every module with a wound review, for an adult with diabetes in the record', () => {
    expect(WOUND_MODULES.length).toBeGreaterThan(10);
    const patient = adult({ comorbidities: ['Type 2 diabetes mellitus'] });
    const missing = WOUND_MODULES.filter(m => {
      const { lines } = dmLines(m, {}, patient);
      // Owner 29 Dec 2026: pentoxifylline is held before theatre in these reviews (a hold line, not a prescription).
      const held = (PENTOXIFYLLINE_HELD_BEFORE_THEATRE_MODULE_IDS as readonly string[]).includes(m.id);
      if (held && !lines.some(l => l.text === PENTOXIFYLLINE_THEATRE_HOLD)) return true;
      return DIABETIC_WOUND_DRUG_IDS.some(id => rxOf(lines, id).length !== (held && id === 'pentoxifylline' ? 0 : 1));
    }).map(m => m.id);
    expect(missing).toEqual([]);
  });

  it('uses the owner\'s doses verbatim', () => {
    const lines = bundle(dmLines(wcr, DM).lines);
    expect(lines.map(l => l.text)).toEqual([
      'Vitamin A 10,000 IU by mouth once daily for 3 weeks',
      'Vitamin C (ascorbic acid) 500 mg by mouth once daily for 3 weeks',
      'Astyfer 1 capsule by mouth once daily for 4 weeks',
      'Pentoxifylline 400 mg by mouth three times daily for 3 weeks',
      // Owner 27 Dec: the dose kept, with the caution not to continue beyond 3 weeks.
      'Neurovite Forte 1 tablet by mouth twice daily for 3 weeks (do not continue beyond 3 weeks: Neurovit Forte has 250 mg vitamin B6 per tablet, 500 mg a day at twice daily; long courses can cause neuropathy)',
    ]);
    expect(lines.find(l => l.rx?.drugId === 'pentoxifylline')?.rx).toMatchObject({ dose: '400 mg', frequency: 'tds', route: 'oral', duration: '3 weeks' });
  });

  it('the diabetic foot reviews add it without a diabetes answer', () => {
    expect(rxOf(dmLines(dfu, {}).lines, 'pentoxifylline')).toHaveLength(1);
  });

  it('nothing for a patient without diabetes, under 18, or outside the wound review', () => {
    expect(bundle(dmLines(wcr, { 'core.diabetes': 'none' }).lines)).toEqual([]);
    expect(bundle(dmLines(vlu, {}).lines)).toEqual([]);
    expect(bundle(dmLines(wcr, DM, adult({ ageYears: 16 })).lines)).toEqual([]);
    const fu = planFor(vlu, 'follow_up', DM).plan.comorbidities.flatMap(c => c.actions);
    expect(bundle(fu)).toEqual([]);
  });

  it('an unknown age adds nothing and says why', () => {
    const { lines, cautions } = dmLines(wcr, DM, adult({ ageYears: null }));
    expect(bundle(lines)).toEqual([]);
    expect(cautions.some(c => /Diabetic wound support set .* not added: the age is not recorded/.test(c))).toBe(true);
  });

  it('withholds pentoxifylline with bleeding', () => {
    const V = (x: string) => `venous_leg_ulcer_review.${x}`;
    for (const a of [{ ...DM, [V('bleeding_risk')]: ['active_bleeding'] }, { ...DM, [V('bleeding_risk')]: ['recent_bleed'] }]) {
      const lines = dmLines(vlu, a).lines;
      expect(rxOf(lines, 'pentoxifylline')).toEqual([]);
      expect(lines.some(l => /^Pentoxifylline withheld: .*bleed/.test(l.text))).toBe(true);
    }
    expect(rxOf(dmLines(wcr, { ...DM, 'core.bleeding_history': true }).lines, 'pentoxifylline')).toEqual([]);
  });

  it('keeps the dose but cautions with an anticoagulant or low kidney function', () => {
    const anti = rxOf(dmLines(wcr, { ...DM, 'core.anticoagulant': ['aspirin'] }).lines, 'pentoxifylline')[0];
    expect(anti.text).toMatch(/400 mg .*three times daily .*anticoagulant or antiplatelet/);
    const ckd = rxOf(dmLines(wcr, { ...DM, 'core.renal': 'ckd_4_5' }).lines, 'pentoxifylline')[0];
    expect(ckd.text).toMatch(/400 mg .*reducing the dose by 30-50%/);
  });

  it('withholds vitamin A in pregnancy and until pregnancy is excluded in a woman of 15-49', () => {
    const woman = adult({ sex: 'female', ageYears: 32 });
    const preg = dmLines(wcr, { ...DM, 'core.pregnancy': 'pregnant' }, woman).lines;
    expect(rxOf(preg, 'vitamin_a')).toEqual([]);
    expect(preg.some(l => /^Vitamin A withheld: pregnant/.test(l.text))).toBe(true);
    const unknown = dmLines(wcr, DM, woman).lines;
    expect(rxOf(unknown, 'vitamin_a')).toEqual([]);
    expect(unknown.some(l => /Vitamin A withheld until pregnancy is excluded/.test(l.text))).toBe(true);
    expect(rxOf(dmLines(wcr, { ...DM, 'core.pregnancy': 'not_pregnant' }, woman).lines, 'vitamin_a')).toHaveLength(1);
    expect(rxOf(dmLines(wcr, DM, adult({ sex: 'female', ageYears: 60 })).lines, 'vitamin_a')).toHaveLength(1);
    // The other four are unaffected.
    expect(rxOf(preg, 'pentoxifylline')).toHaveLength(1);
  });

  it('cautions iron in sickle cell disease', () => {
    const ast = rxOf(dmLines(wcr, { ...DM, 'core.haemoglobinopathy': 'ss_sc' }).lines, 'astyfer')[0];
    expect(ast.text).toMatch(/proven iron deficiency/);
  });

  it('never gives vitamin C twice', () => {
    for (const m of WOUND_MODULES) {
      const all = planFor(m, 'wound_review', DM).plan;
      const lines = [...all.problems.flatMap(p => [...p.treatment, ...p.goals]), ...all.comorbidities.flatMap(c => c.actions), ...all.general.flatMap(g => g.items)];
      expect(lines.filter(l => l.rx?.drugId === 'ascorbic_acid').length, m.id).toBeLessThanOrEqual(1);
    }
  });
});
