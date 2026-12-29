/**
 * Prescription lines for condition reviews: a plan line that carries the
 * formulary drug and the suggested dose (PlanRx). On the approved plan,
 * "Prescribe" opens with them filled in (ImplementationDialog); the
 * prescriber can change every part, and the prescribing safety check
 * (allergies, G6PD, kidneys, pregnancy) still runs. No second prescribing
 * system: the prescription is made by scribe/implementationService.
 *
 * Drug ids are ids in data/bnfDrugDatabase (a test checks each one).
 */
import type { PlanRx } from '../../scribe/scribePlan';
import type { RuleLine } from '../types';

export const FREQUENCY_WORDS: Record<string, string> = {
  stat: 'once now', od: 'once daily', bd: 'twice daily', tds: 'three times daily', qds: 'four times daily',
  q6h: 'every 6 hours', q8h: 'every 8 hours', q12h: 'every 12 hours', prn: 'when needed', nocte: 'at night', weekly: 'weekly',
};

export const ROUTE_WORDS: Record<string, string> = { oral: 'by mouth', IV: 'IV', SC: 'by subcutaneous injection', IM: 'IM', topical: 'to the skin', rectal: 'rectally', intralesional: 'into the scar (intralesional)' };

export interface RxSpec {
  /** The name shown in the plan, e.g. "Co-amoxiclav (amoxicillin–clavulanate)". */
  name: string;
  drugId: string;
  dose: string;
  frequency: keyof typeof FREQUENCY_WORDS;
  /** 'intralesional' has no formulary formulation route of its own: "Prescribe" falls back to the drug's first formulation. */
  route: 'oral' | 'IV' | 'SC' | 'IM' | 'topical' | 'rectal' | 'intralesional';
  duration?: string;
  instructions?: string;
  /** A note after the dose (kidney adjustment, maximum, monitoring). */
  note?: string;
}

/** The plan text for a prescription: "Cloxacillin 500 mg by mouth four times daily for 7 days". */
export function rxText(s: RxSpec): string {
  return `${s.name} ${s.dose} ${ROUTE_WORDS[s.route] ?? s.route} ${FREQUENCY_WORDS[s.frequency] ?? s.frequency}${s.duration ? ` for ${s.duration}` : ''}${s.note ? ` (${s.note})` : ''}`;
}

export function toPlanRx(s: RxSpec): PlanRx {
  return {
    drugId: s.drugId, dose: s.dose, frequency: s.frequency, route: s.route,
    ...(s.duration ? { duration: s.duration } : {}),
    ...(s.instructions ? { instructions: s.instructions } : {}),
  };
}

/** A plan line that is a suggested prescription. */
export const RX = (s: RxSpec, why: string, priority?: 'urgent' | 'routine'): RuleLine => ({
  text: rxText(s), why, priority, rx: toPlanRx(s),
});

/** Every drug id a condition review may suggest, for the formulary test. */
export const CONDITION_DRUG_IDS = [
  'paracetamol', 'enoxaparin', 'cloxacillin', 'amoxicillin_clavulanate', 'clindamycin', 'doxycycline', 'cotrimoxazole',
  'ciprofloxacin', 'ceftriaxone', 'metronidazole', 'meropenem', 'vancomycin', 'aciclovir',
  'silver_sulfadiazine',
  // Owner 27 Dec 2026: real prescriptions in the venous leg ulcer and keloid / scar reviews.
  'pentoxifylline', 'triamcinolone_acetonide',
  // Stage 2 of the owner's 12 reviews (drug reaction review; owner-confirmed 29 Dec 2026).
  'cetirizine', 'betamethasone_cream', 'prednisolone',
] as const;
