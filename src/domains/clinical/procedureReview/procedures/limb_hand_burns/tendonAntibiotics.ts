/**
 * Antibiotics for tendon injuries (upper and lower limb), as prescription
 * lines (DRAFT until the owner confirms). Adults only; drugs from the
 * practice formulary; kidney adjustments from the shared drug builders.
 *
 * A clean cut (knife, glass, clean blade) washed out promptly gets NO
 * antibiotic: there is no evidence that prophylaxis prevents infection after
 * a clean hand or limb laceration (Cochrane, Zehtabchi 2012 / Saltzman).
 * Antibiotics only for:
 *   - an open fracture (BOAST 4, BOA/BAPRAS 2017): co-amoxiclav 1.2 g IV
 *     every 8 hours within 1 hour of injury, until debridement and soft-tissue
 *     cover, no longer than 72 hours; any penicillin allergy: clindamycin
 *     600 mg IV every 8 hours;
 *   - a bite (human or animal; NICE NG184): co-amoxiclav for 3 days
 *     (625 mg by mouth three times a day; 1.2 g IV every 8 hours when
 *     admitted); penicillin allergy: doxycycline 100 mg twice a day +
 *     metronidazole 400 mg three times a day; pregnant with a penicillin
 *     allergy: microbiology advice;
 *   - a contaminated wound (soil, farm, sewage, a crush or machine injury):
 *     co-amoxiclav for 3 days as above; penicillin allergy: clindamycin
 *     300 mg by mouth four times a day (600 mg IV every 8 hours admitted).
 * Allergy not asked: no antibiotic until it has been asked.
 */
import type { PlanContribution, RuleLine } from '../../types';
import { G, L } from '../../ruleKit';
import { effectiveAllergy, type ConditionInputs } from '../../condition/inputs';
import { RX, type RxSpec } from '../../condition/rx';
import { clindamycin, coAmoxiclav, doxycycline } from './dfuAntibiotics';

const HEADING = 'Antibiotic prophylaxis and infection' as const;
export const TENDON_ABX_BASIS = 'BOAST 4 open fractures (BOA/BAPRAS 2017); NICE NG184 human and animal bites (2020); Cochrane review of antibiotic prophylaxis for hand lacerations';

export type TendonWoundKind = 'clean' | 'bite' | 'contaminated' | 'none';

export interface TendonAbxInput {
  /** Open injury: how the wound was made. 'none' = closed injury. Null = not recorded. */
  wound: TendonWoundKind | null;
  /** An open fracture under the wound (X-ray). */
  openFracture: boolean;
}

/** Why antibiotics are given (for therapeuticAntibiotics), or null. */
export function tendonAbxReason(x: TendonAbxInput): string | null {
  if (x.openFracture) return 'Open fracture: antibiotics until debridement and cover';
  if (x.wound === 'bite') return 'Bite wound: antibiotic course';
  if (x.wound === 'contaminated') return 'Contaminated wound: antibiotic course';
  return null;
}

export function tendonAntibiotics(i: ConditionInputs, x: TendonAbxInput): PlanContribution | null {
  const out = (...items: RuleLine[]): PlanContribution => ({ general: [G(HEADING, ...items)] });
  if (x.wound == null && !x.openFracture) return out(L('Record whether the injury is open, and how the wound was made, to decide on antibiotics', 'Wound type not recorded'));
  if (x.wound === 'none' && !x.openFracture) return null;
  if (x.wound === 'clean' && !x.openFracture) {
    return out(L('No antibiotic: a clean cut, washed out promptly, does not need one', `Clean laceration (${TENDON_ABX_BASIS})`));
  }
  const why = (t: string) => `${t} (${TENDON_ABX_BASIS})`;
  if (i.ageYears == null || i.ageYears < 16) {
    return out(L('Child or age not recorded: antibiotic and dose by weight from the BNF for Children, with the paediatric team', why(i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`), 'urgent'));
  }
  const allergy = effectiveAllergy(i);
  if (allergy == null) return out(L('Ask about antibiotic allergy (and what happened) before an antibiotic is chosen', why('antibiotic needed; allergy not asked'), 'urgent'));
  const anyPen = allergy === 'penicillin_mild' || allergy === 'betalactam_severe';
  const crcl = i.crcl;
  const regimen: RxSpec[] = [];
  const notes: RuleLine[] = [];
  let reason: string;

  if (x.openFracture) {
    const dur = 'until debridement and soft-tissue cover (no longer than 72 hours)';
    reason = why('Open fracture: first dose within 1 hour of injury');
    regimen.push(anyPen ? clindamycin('IV', dur) : coAmoxiclav('IV', crcl, dur));
  } else {
    const iv = i.setting === 'admitted';
    const dur = '3 days';
    const bite = x.wound === 'bite';
    reason = why(`${bite ? 'Bite' : 'Contaminated wound'}: prophylaxis${iv ? ', IV while admitted' : ', by mouth'}`);
    if (!anyPen) regimen.push(coAmoxiclav(iv ? 'IV' : 'oral', crcl, dur));
    else if (bite) {
      if (i.pregnant) notes.push(L('Bite with a penicillin allergy in pregnancy: choose with microbiology (no doxycycline in pregnancy)', reason, 'urgent'));
      else regimen.push(doxycycline(dur), { name: 'Metronidazole', drugId: 'metronidazole', dose: '400 mg', frequency: 'tds', route: 'oral', duration: dur, instructions: 'No alcohol during the course and for 48 hours after' });
    } else regimen.push(clindamycin(iv ? 'IV' : 'oral', dur));
  }
  const lines: RuleLine[] = regimen.map(r => RX(r, reason, x.openFracture ? 'urgent' : 'routine'));
  lines.push(...notes);
  lines.push(L('Wash out the wound thoroughly and debride dead tissue: this matters more than the antibiotic', reason));
  if (allergy === 'other') lines.push(L('Another antibiotic allergy is recorded: check each antibiotic above against the allergy list', 'Antibiotic allergy (other)', 'urgent'));
  return out(...lines);
}
