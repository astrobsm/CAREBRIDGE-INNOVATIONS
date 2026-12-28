/**
 * Burns review: a major burn in a patient with CKD stage 4–5 not on dialysis
 * gets protein 1.0–1.3 g/kg (owner-confirmed 28 Dec 2026), not the burn range;
 * a large non-burn wound gets the same. Fictional patients.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import { adult, planFor } from './fixtures';
import type { PlanContext } from '../types';
import type { ConditionInputs } from '../condition/inputs';
import type { ConditionSpec } from '../condition/types';
import { conditionNutrition } from '../condition/nutrition';
import { BURNS_REVIEW_MODULE_ID, BURNS_REVIEW_IDS as BI, burnsReview as burns } from '../procedures/limb_hand_burns/burnsReview';

const B = (x: string) => `${BURNS_REVIEW_MODULE_ID}.${x}`;
const majorBurn = (renal: string): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': renal, 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  'core.diabetes': 'none',
  [B('care_setting')]: 'admitted', [B('antibiotic_allergy')]: 'none', [B('bleeding_risk')]: ['none'], [B('platelets')]: 250, [B('creatinine')]: 300,
  [BI.mechanism]: 'flame', [BI.tbsa]: 30, [BI.ft]: 10, [BI.deep]: 5, [BI.hours]: 4, [BI.inhalation]: 'none', [BI.special]: ['none'],
  [B('areas_full')]: ['chest', 'leg_left'], [B('areas_partial')]: ['abdomen', 'arm_right'], [B('wound_infection')]: 'none',
});
const nutrition = (renal: string) => planFor(burns, 'wound_review', majorBurn(renal), adult()).plan
  .general.find(g => g.heading === 'Nutrition')!.items.map(l => `${l.text} ${l.why ?? ''}`).join(' | ');

describe('burns review: protein with kidney disease', () => {
  it('CKD stage 4–5: protein 70–91 g a day (1.0–1.3 g/kg), with the renal-team warning', () => {
    const t = nutrition('ckd_4_5');
    expect(t).toMatch(/protein 70–91 g/);
    expect(t).not.toMatch(/105–140 g/);
    expect(t).toMatch(/Renal team and dietitian to confirm/);
    expect(t).not.toMatch(/DRAFT/);
  });
  it('CKD stage 3 keeps the burn range with a urea watch', () => {
    const t = nutrition('ckd_3');
    expect(t).toMatch(/105–140 g/);
    expect(t).toMatch(/Urea daily/);
  });
  it('a large non-burn wound review with CKD 4–5: protein 70–91 g a day with the renal-team warning', () => {
    const spec = { largeOrDeepWound: () => true } as unknown as ConditionSpec;
    const base = { ageYears: 45, weightKg: 70, intake: 'normal' } as unknown as ConditionInputs;
    const text = (kidney: string) => conditionNutrition({} as PlanContext, { ...base, kidney } as ConditionInputs, spec)
      .general!.flatMap(g => g.items).map(l => `${l.text} ${l.why ?? ''}`).join(' | ');
    expect(text('ckd_4_5')).toMatch(/protein 70–91 g/);
    expect(text('ckd_4_5')).toMatch(/Renal team and dietitian to confirm/);
    expect(text('ckd_3')).toMatch(/protein 88–140 g/);
    expect(text('normal')).toMatch(/protein 88–140 g/);
  });
  it('normal kidneys: unchanged', () => {
    const t = nutrition('normal');
    expect(t).toMatch(/105–140 g/);
    expect(t).not.toMatch(/kidney/i);
  });
});
