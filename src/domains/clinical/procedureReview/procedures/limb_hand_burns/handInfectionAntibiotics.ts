/**
 * Empirical antibiotics for hand infections, as prescription lines (DRAFT
 * until the owner confirms). Adults only; drugs from the practice formulary.
 *
 *   No systemic antibiotic: chronic paronychia (topical treatment, avoid wet
 *   work); herpetic whitlow (aciclovir, never incise); an acute paronychia
 *   or felon that has been drained with no cellulitis around it.
 *   Mild (by mouth, 5–7 days): S. aureus and streptococci — cloxacillin
 *   500 mg four times a day; penicillin allergy: clindamycin 300 mg four
 *   times a day; MRSA risk: add doxycycline 100 mg twice a day.
 *   Bite (human or animal), by mouth: co-amoxiclav 625 mg three times a day,
 *   3 days as prophylaxis for an uninfected hand bite, 5–7 days when
 *   infected; penicillin allergy: doxycycline 100 mg twice a day +
 *   metronidazole 400 mg three times a day (NICE NG184); pregnant with a
 *   penicillin allergy: microbiology advice.
 *   Deep or severe (IV, admitted: flexor tenosynovitis, deep space abscess,
 *   septic arthritis, osteomyelitis, systemic infection, cellulitis needing
 *   admission): cloxacillin 2 g IV every 6 hours; bite, diabetes,
 *   immunosuppression or injecting drug use: co-amoxiclav 1.2 g IV every 8
 *   hours; mild penicillin allergy: ceftriaxone 2 g IV daily (+ metronidazole
 *   500 mg IV every 8 hours for a bite); severe beta-lactam allergy:
 *   clindamycin 600 mg IV every 8 hours (+ ciprofloxacin 400 mg IV every 12
 *   hours for a bite or diabetes; microbiology advice in pregnancy); MRSA
 *   risk: add vancomycin 15 mg/kg IV every 12 hours, by levels.
 *   Duration: cellulitis, paronychia, felon 5–7 days; tenosynovitis and deep
 *   space 10–14 days (IV until improving, then by mouth); septic arthritis
 *   3–4 weeks; osteomyelitis 6 weeks.
 *
 * Kidney adjustments come from the shared drug builders (dfuAntibiotics.ts).
 * Allergy not asked: no antibiotic is suggested until it has been asked.
 * Necrotising infection: no regimen here — the necrotising soft-tissue
 * infection review and emergency surgery.
 */
import type { PlanContribution, RuleLine } from '../../types';
import { G, L } from '../../ruleKit';
import { effectiveAllergy, type ConditionInputs } from '../../condition/inputs';
import { RX, type RxSpec } from '../../condition/rx';
import {
  ceftriaxone, ciprofloxacin, clindamycin, cloxacillin, coAmoxiclav, doxycycline, metronidazole, vancomycin,
} from './dfuAntibiotics';

const HEADING = 'Antibiotic prophylaxis and infection' as const;
export const HAND_BASIS = 'Hand infection: BSSH / Green\'s Operative Hand Surgery (8th ed.); NICE NG184 human and animal bites (2020); IDSA skin and soft-tissue infections (2014)';

export type HandInfectionType =
  | 'paronychia_acute' | 'paronychia_chronic' | 'felon' | 'herpetic_whitlow' | 'cellulitis' | 'abscess'
  | 'flexor_tenosynovitis' | 'deep_space' | 'septic_arthritis' | 'osteomyelitis' | 'bite' | 'necrotising';

export interface HandAbxInput {
  type: HandInfectionType | null;
  /** The infection came from a bite (human or animal), whatever its type now. */
  bite: boolean;
  /** Pus drained already, or drainage planned today. */
  drained: boolean;
  /** Cellulitis spreading beyond the nail fold / pulp. */
  cellulitis: boolean;
  systemic: boolean;
  /** Diabetes, immunosuppression or injecting drug use: broader cover. */
  highRiskHost: boolean;
  mrsaRisk: boolean;
  /** Risk questions left blank. */
  unanswered: string[];
}

const DEEP: HandInfectionType[] = ['flexor_tenosynovitis', 'deep_space', 'septic_arthritis', 'osteomyelitis'];

export const isDeep = (x: HandAbxInput) => !!x.type && DEEP.includes(x.type);

function duration(x: HandAbxInput, bite: boolean): string {
  if (x.type === 'osteomyelitis') return '6 weeks';
  if (x.type === 'septic_arthritis') return '3–4 weeks in all, IV until improving';
  if (x.type === 'flexor_tenosynovitis' || x.type === 'deep_space') return '10–14 days, IV until improving then by mouth';
  if (bite && !x.cellulitis && x.type === 'bite') return '3 days (prophylaxis)';
  return '5–7 days, then review';
}

export function handAntibiotics(i: ConditionInputs, x: HandAbxInput): PlanContribution | null {
  const out = (...items: RuleLine[]): PlanContribution => ({ general: [G(HEADING, ...items)] });
  if (x.type == null) return out(L('Record the type of hand infection to choose the treatment', 'Infection type not recorded', 'urgent'));
  if (x.type === 'necrotising') {
    return out(L('Necrotising infection: emergency surgery today; antibiotics as in the necrotising soft-tissue infection review', 'Necrotising features (surgical emergency)', 'urgent'));
  }
  if (x.type === 'paronychia_chronic') {
    return out(L('No antibiotic by mouth: keep the hand dry (gloves for wet work), a topical steroid and antifungal to the nail fold for several weeks', `Chronic paronychia (${HAND_BASIS})`));
  }
  const why = (t: string) => `${t} (${HAND_BASIS})`;
  if (i.ageYears == null || i.ageYears < 16) {
    return out(L('Child or age not recorded: antibiotic and dose by weight from the BNF for Children, with the paediatric team', why(i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`), 'urgent'));
  }
  if (x.type === 'herpetic_whitlow') {
    const low = i.crcl != null && i.crcl < 10;
    const rx: RxSpec = { name: 'Aciclovir', drugId: 'aciclovir', dose: '400 mg', frequency: low ? 'bd' : 'tds', route: 'oral', duration: '5 days',
      note: low ? `creatinine clearance ${i.crcl} mL/min: twice daily` : 'best within 48 hours of the first blisters' };
    return out(
      L('Herpetic whitlow: do not incise (it spreads the virus); cover it and keep it clean', why('Herpetic whitlow'), 'urgent'),
      RX(rx, why('Herpetic whitlow')),
    );
  }
  const drainedOnly = (x.type === 'paronychia_acute' || x.type === 'felon' || x.type === 'abscess') && x.drained && !x.cellulitis && !x.systemic && !x.bite;
  if (drainedOnly) return out(L('Drained, with no cellulitis around it: no antibiotic needed; review in 2 days', why('Drained local infection')));

  const allergy = effectiveAllergy(i);
  if (allergy == null) return out(L('Ask about antibiotic allergy (and what happened) before an antibiotic is chosen', why('antibiotic needed; allergy not asked'), 'urgent'));

  const iv = isDeep(x) || x.systemic || i.setting === 'admitted';
  const bite = x.bite || x.type === 'bite';
  const dur = duration(x, bite);
  const label = x.type.replace(/_/g, ' ');
  const reason = why(`${label}${bite && x.type !== 'bite' ? ' after a bite' : ''}${iv ? ', IV' : ', by mouth'}`);
  const severe = allergy === 'betalactam_severe';
  const anyPen = severe || allergy === 'penicillin_mild';
  const crcl = i.crcl;
  const regimen: RxSpec[] = [];
  const notes: RuleLine[] = [];
  const micro = (what: string) => notes.push(L(`${what}: choose with microbiology (no doxycycline or ciprofloxacin in pregnancy)`, `${reason}; pregnant or possibly pregnant`, 'urgent'));

  if (!iv) {
    if (bite) {
      if (!anyPen) regimen.push(coAmoxiclav('oral', crcl, dur));
      else if (i.pregnant) micro('Bite with a penicillin allergy');
      else regimen.push(doxycycline(dur), { name: 'Metronidazole', drugId: 'metronidazole', dose: '400 mg', frequency: 'tds', route: 'oral', duration: dur, instructions: 'No alcohol during the course and for 48 hours after' });
    } else if (anyPen) {
      regimen.push(clindamycin('oral', dur));
    } else {
      regimen.push(cloxacillin(dur));
    }
    if (x.mrsaRisk && !regimen.some(r => r.drugId === 'doxycycline')) {
      if (i.pregnant) micro('MRSA cover');
      else regimen.push(doxycycline(dur));
    }
  } else {
    const broad = bite || x.highRiskHost;
    if (severe) {
      regimen.push(clindamycin('IV', dur));
      if (broad) {
        if (i.pregnant) micro('Gram-negative cover with a severe beta-lactam allergy');
        else regimen.push(ciprofloxacin('IV', crcl, dur));
      }
    } else if (allergy === 'penicillin_mild') {
      regimen.push(ceftriaxone(dur));
      if (bite) regimen.push(metronidazole(dur));
    } else if (broad) {
      regimen.push(coAmoxiclav('IV', crcl, dur));
    } else {
      regimen.push({ name: 'Cloxacillin', drugId: 'cloxacillin', dose: '2 g', frequency: 'q6h', route: 'IV', duration: dur,
        note: crcl != null && crcl < 10 ? `creatinine clearance ${crcl} mL/min: check the dose with the pharmacist` : undefined });
    }
    if (x.mrsaRisk) {
      const v = vancomycin(i.weightKg, crcl, dur);
      if (v) regimen.push(v);
      else notes.push(L('Weigh the patient to dose vancomycin (MRSA cover)', `${reason}; MRSA risk`, 'urgent'));
    }
  }

  const priority = iv ? 'urgent' : 'routine';
  const lines: RuleLine[] = regimen.map(r => RX(r, reason, priority));
  lines.push(...notes);
  lines.push(L(iv ? 'Narrow to the pus or tissue culture at 48–72 hours; switch to tablets when the swelling and fever settle' : 'Review in 48 hours: drain any pus that has formed; stop or narrow by culture', reason));
  if (x.unanswered.length) lines.push(L(`Answer ${x.unanswered.join(', ')}: the suggestion above does not cover them yet`, 'Risk questions blank', 'urgent'));
  if (allergy === 'other') lines.push(L('Another antibiotic allergy is recorded: check each antibiotic above against the allergy list', 'Antibiotic allergy (other)', 'urgent'));
  return out(...lines);
}
