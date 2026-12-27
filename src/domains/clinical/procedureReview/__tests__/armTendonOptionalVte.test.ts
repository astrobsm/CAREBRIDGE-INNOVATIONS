/**
 * Upper-limb tendon outpatients: no VTE prophylaxis by default (owner 27 Dec
 * 2026), but the surgeon may add enoxaparin through an optional field. The
 * usual checks still apply. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { ReviewPhase } from '../types';
import { planFor, adult } from './fixtures';
import { TENDON_UL_MODULE_ID, tendonInjuryUpperLimbReview as ul } from '../procedures/limb_hand_burns/tendonInjuryUpperLimbReview';

const U = (x: string) => `${TENDON_UL_MODULE_ID}.${x}`;

/** A clean knife cut of the right index flexor in zone II; 58, 70 kg, creatinine 80 µmol/L. */
const base: EncounterAnswers = {
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': 'none',
  [U('care_setting')]: 'outpatient', [U('antibiotic_allergy')]: 'none', [U('bleeding_risk')]: ['none'], [U('platelets')]: 250, [U('creatinine')]: 80,
  [U('side')]: 'right', [U('tendon')]: 'flexor', [U('digits')]: ['index'], [U('flexor_zone')]: 'II',
  [U('injury_type')]: 'open', [U('mechanism')]: 'clean', [U('hours')]: 6, [U('extent')]: 'complete',
  [U('sensation')]: 'normal', [U('perfusion')]: 'normal', [U('xray')]: 'normal',
};
const vte = (a: EncounterAnswers, phase: ReviewPhase = 'wound_review') =>
  planFor(ul, phase, a, adult()).plan.general.filter(g => g.heading === 'VTE prophylaxis').flatMap(g => g.items);
const chose = (extra: EncounterAnswers = {}) => ({ ...base, [U('vte_surgeon')]: 'enoxaparin', ...extra });

describe('arm tendon outpatient: optional surgeon VTE prescription', () => {
  it('offers the field only for outpatients, in both phases', () => {
    for (const phase of ['wound_review', 'follow_up'] as const) {
      const field = ul.sections[phase]?.flatMap(s => s.fields).find(x => x.id === U('vte_surgeon'));
      expect(field?.showWhen).toEqual({ field: U('care_setting'), equals: ['outpatient'] });
    }
  });

  it('keeps the default: no prophylaxis when not chosen or chosen "No"', () => {
    for (const a of [base, { ...base, [U('vte_surgeon')]: 'no' }]) {
      const items = vte(a);
      expect(items.some(l => l.rx)).toBe(false);
      expect(items.some(l => /No pharmacological VTE prophylaxis as an outpatient/.test(l.text))).toBe(true);
    }
  });

  it('prescribes enoxaparin by weight and kidney function, with the surgeon\'s duration and reason', () => {
    const items = vte(chose({ [U('vte_duration')]: '7 days', [U('vte_reason')]: 'previous DVT' }));
    const enox = items.find(l => l.rx?.drugId === 'enoxaparin');
    expect(enox?.rx).toMatchObject({ dose: '40 mg', frequency: 'od', route: 'SC', duration: '7 days' });
    expect(enox?.why).toMatch(/Surgeon's choice for an outpatient.*previous DVT/);
    expect(items.some(l => /stockings|pneumatic/.test(l.text))).toBe(false);
  });

  it('with no duration given, the surgeon decides', () => {
    expect(vte(chose()).find(l => l.rx)?.rx?.duration).toBe('as the surgeon decides');
  });

  it('still applies the safety checks', () => {
    expect(vte(chose({ [U('bleeding_risk')]: ['active_bleeding'] })).some(l => l.rx)).toBe(false);
    expect(vte(chose({ [U('bleeding_risk')]: ['heparin_allergy'] })).some(l => l.rx)).toBe(false);
    expect(vte(chose({ 'core.anticoagulant': ['apixaban'] })).some(l => l.rx)).toBe(false);
    expect(vte(chose({ [U('platelets')]: undefined as never })).some(l => /Platelet count before the first enoxaparin dose/.test(l.text))).toBe(true);
    expect(vte(chose({ 'core.weight_kg': undefined as never })).some(l => /Record the weight/.test(l.text))).toBe(true);
  });

  it('ignores the choice when admitted (the full Caprini path runs instead)', () => {
    const items = vte(chose({ [U('care_setting')]: 'admitted' }));
    expect(items.some(l => /Surgeon's choice/.test(l.why ?? ''))).toBe(false);
  });
});
