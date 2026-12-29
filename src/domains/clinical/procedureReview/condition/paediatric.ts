/**
 * Shared lines for the children's condition reviews (cleft, congenital hand,
 * open spina bifida; stage 3 of the owner's 12; owner-confirmed 29 Dec 2026).
 *
 * The shared analgesia line (condition/analgesia.ts) doses paracetamol at
 * 15 mg/kg by weight. Newborns and young infants need lower doses and longer
 * intervals (BNF for Children), so under 3 months, or when the age is not
 * recorded, the plan says so before any dose is given. No dose is invented
 * here.
 */
import type { PlanRule } from '../types';
import { ageInMonths } from '../core/age';

export const infantDoseCaution: PlanRule = ctx => {
  const m = ageInMonths(ctx.patient);
  if (m != null && m >= 3) return null;
  return {
    cautions: [m == null
      ? 'Age not recorded: record the date of birth; check every medicine dose (including paracetamol) against the BNF for Children before it is given.'
      : 'Under 3 months: check every medicine dose (including paracetamol) against the BNF for Children — newborns need lower doses and longer intervals (corrected age if premature).'],
  };
};
