/**
 * Owner sign-off of the five condition reviews (26–27 Dec 2026): the
 * clinical content and the follow-up rules are confirmed; the patient
 * handout wording is not. Confirmation never skips the consultant's
 * approval of each plan.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { CONDITION_REVIEWS } from '../condition/catalog';
import { FOLLOW_UP_OWNER_CONFIRMED } from '../condition/followUp';
import { CONDITION_HANDOUT_WORDING_CONFIRMED } from '../condition/handoutText';

describe('condition review owner sign-off', () => {
  it('the first five condition reviews are owner-confirmed on 27 Dec 2026', () => {
    const first = ['diabetic_foot_ulcer_review', 'pressure_sore_review', 'tendon_injury_upper_limb_review', 'tendon_injury_lower_limb_review', 'hand_infection_review'];
    for (const id of first) expect(CONDITION_REVIEWS.find(c => c.moduleId === id)?.ownerConfirmed, id).toBe('2026-12-27');
  });

  it('the stage 4 and 5 reviews (venous leg ulcer, cellulitis / abscess, burns, keloid / scar) are still DRAFT', () => {
    for (const id of ['venous_leg_ulcer_review', 'cellulitis_abscess_review', 'burns_review', 'keloid_scar_review']) expect(CONDITION_REVIEWS.find(c => c.moduleId === id)?.ownerConfirmed, id).toBeNull();
    expect(CONDITION_REVIEWS.length).toBe(9);
  });

  it('the follow-up rules are confirmed', () => {
    expect(FOLLOW_UP_OWNER_CONFIRMED).toBe(true);
  });

  it('the patient handout wording is still draft in every condition', () => {
    expect(Object.values(CONDITION_HANDOUT_WORDING_CONFIRMED).every(v => v === false)).toBe(true);
  });

  it('no on-screen DRAFT tag is left in the confirmed rule files', () => {
    const files = [
      '../condition/followUp.ts', '../condition/vte.ts', '../condition/shared.ts', '../condition/hydration.ts',
      '../condition/nutrition.ts', '../condition/analgesia.ts',
      '../procedures/limb_hand_burns/handInfectionReview.ts', '../procedures/limb_hand_burns/handInfectionAntibiotics.ts',
      '../procedures/limb_hand_burns/tendonInjuryUpperLimbReview.ts', '../procedures/limb_hand_burns/tendonInjuryLowerLimbReview.ts',
      '../procedures/limb_hand_burns/tendonAntibiotics.ts', '../procedures/limb_hand_burns/dfuAntibiotics.ts',
      '../procedures/reconstruction/pressureSoreReview.ts',
    ];
    for (const f of files) {
      const src = readFileSync(resolve(__dirname, f), 'utf8');
      expect(src, f).not.toMatch(/['`][^'`\n]*DRAFT[^'`\n]*['`]/);
    }
  });
});
