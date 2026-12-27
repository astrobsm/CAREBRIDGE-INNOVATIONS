/**
 * Burns review: a major burn in a patient with CKD stage 4–5 not on dialysis
 * gets protein 1.0–1.3 g/kg (DRAFT), not the burn range. Fictional patient.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import { adult, planFor } from './fixtures';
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
    expect(t).toMatch(/\(DRAFT\)/);
  });
  it('CKD stage 3 keeps the burn range with a urea watch', () => {
    const t = nutrition('ckd_3');
    expect(t).toMatch(/105–140 g/);
    expect(t).toMatch(/Urea daily/);
  });
  it('normal kidneys: unchanged', () => {
    const t = nutrition('normal');
    expect(t).toMatch(/105–140 g/);
    expect(t).not.toMatch(/kidney/i);
  });
});
