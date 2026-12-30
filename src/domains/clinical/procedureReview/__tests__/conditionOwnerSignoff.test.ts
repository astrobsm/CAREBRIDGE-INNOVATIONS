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

  it('the stage 4 and 5 reviews (venous leg ulcer, cellulitis / abscess, burns, keloid / scar) are owner-confirmed on 27 Dec 2026', () => {
    for (const id of ['venous_leg_ulcer_review', 'cellulitis_abscess_review', 'burns_review', 'keloid_scar_review']) expect(CONDITION_REVIEWS.find(c => c.moduleId === id)?.ownerConfirmed, id).toBe('2026-12-27');
    // The nine reviews of 26–27 Dec and stages 1–3 of the owner's 12 (29 Dec): all 21 are confirmed.
    // The chronic leg ulcer review is owner-confirmed on 30 Dec 2026.
    expect(CONDITION_REVIEWS.length).toBe(22);
    expect(CONDITION_REVIEWS.filter(c => c.ownerConfirmed === '2026-12-27')).toHaveLength(9);
    expect(CONDITION_REVIEWS.filter(c => c.ownerConfirmed === '2026-12-29')).toHaveLength(12);
    expect(CONDITION_REVIEWS.filter(c => c.ownerConfirmed === '2026-12-30').map(c => c.moduleId)).toEqual(['chronic_leg_ulcer_review']);
    expect(CONDITION_REVIEWS.filter(c => c.ownerConfirmed === null)).toHaveLength(0);
  });

  it('stages 1, 2 and 3 of the owner\'s 12 reviews are owner-confirmed on 29 Dec 2026', () => {
    for (const id of ['hidradenitis_review', 'fournier_gangrene_review', 'scalp_tumour_review', 'albinism_skin_review',
      'sjs_ten_review', 'drug_reaction_review', 'abdominal_wound_review', 'open_fracture_review',
      'cleft_lip_palate_review', 'congenital_hand_review', 'spina_bifida_review', 'vaginal_atresia_review']) expect(CONDITION_REVIEWS.find(c => c.moduleId === id)?.ownerConfirmed, id).toBe('2026-12-29');
  });

  it('the follow-up rules are confirmed', () => {
    expect(FOLLOW_UP_OWNER_CONFIRMED).toBe(true);
  });

  it('English handout wording: confirmed for the stage 4 and 5 conditions and stage 1 of the 12', () => {
    expect(CONDITION_HANDOUT_WORDING_CONFIRMED).toEqual({
      dfu: false, pressure_sore: false, hand_infection: false, tendon_upper: false, tendon_lower: false,
      venous_ulcer: true, cellulitis: true, burns: true, keloid: true,
      hs: true, fournier: true, scalp_tumour: true, albinism_skin: true,
      sjs_ten: true, drug_reaction: true, abdominal_wound: true, open_fracture: true,
      cleft: true, congenital_hand: true, spina_bifida: true, vaginal_atresia: true,
      chronic_leg_ulcer: true,
    });
  });

  it('no on-screen DRAFT tag is left in the confirmed rule files', () => {
    const files = [
      '../condition/followUp.ts', '../condition/vte.ts', '../condition/shared.ts', '../condition/hydration.ts',
      '../condition/nutrition.ts', '../condition/analgesia.ts',
      '../procedures/limb_hand_burns/handInfectionReview.ts', '../procedures/limb_hand_burns/handInfectionAntibiotics.ts',
      '../procedures/limb_hand_burns/tendonInjuryUpperLimbReview.ts', '../procedures/limb_hand_burns/tendonInjuryLowerLimbReview.ts',
      '../procedures/limb_hand_burns/tendonAntibiotics.ts', '../procedures/limb_hand_burns/dfuAntibiotics.ts',
      '../procedures/reconstruction/pressureSoreReview.ts',
      '../procedures/wound/venousLegUlcerReview.ts', '../procedures/wound/cellulitisAbscessReview.ts',
      '../procedures/wound/cellulitisAntibiotics.ts', '../procedures/limb_hand_burns/burnsReview.ts',
      '../procedures/oncology/keloidScarReview.ts',
      // Stage 1 of the owner's 12 reviews and the review governance (29 Dec 2026).
      '../governance.ts', '../procedures/wound/hidradenitisReview.ts', '../procedures/wound/fournierGangreneReview.ts',
      '../procedures/oncology/scalpTumourReview.ts', '../procedures/oncology/albinismSkinCancerReview.ts',
      '../../components/procedureReview/SigningGatePanel.tsx',
      // Stage 2 of the owner's 12 reviews (29 Dec 2026).
      '../procedures/wound/sjsTenReview.ts', '../procedures/wound/drugReactionReview.ts', '../procedures/wound/drugReactionShared.ts',
      '../procedures/wound/abdominalWoundBreakdownReview.ts', '../procedures/trauma/openFractureReview.ts',
      // Stage 3 of the owner's 12 reviews, and the stage 4 governance of the nine (29 Dec 2026).
      '../procedures/aesthetic_other/cleftLipPalateReview.ts', '../procedures/limb_hand_burns/congenitalHandReview.ts',
      '../procedures/reconstruction/spinaBifidaReview.ts', '../procedures/reconstruction/vaginalAtresiaReview.ts',
      '../condition/paediatric.ts', '../condition/governanceNine.ts',
      // #266 Limb Salvage card, owner-confirmed 30 Dec 2026
      '../procedures/limb_hand_burns/dfuLimbSalvage.ts', '../procedures/limb_hand_burns/dfuLimbSalvageRecord.ts',
      // Chronic leg ulcer review, owner-confirmed 30 Dec 2026
      '../procedures/wound/chronicLegUlcerReview.ts',
    ];
    for (const f of files) {
      const src = readFileSync(resolve(__dirname, f), 'utf8');
      expect(src, f).not.toMatch(/['`][^'`\n]*DRAFT[^'`\n]*['`]/);
      expect(src, f).not.toMatch(/DRAFT: not yet/);
    }
  });
});
