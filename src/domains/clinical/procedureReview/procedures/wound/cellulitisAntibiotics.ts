/**
 * Empirical antibiotics for cellulitis and skin abscess, as prescription
 * lines (owner-confirmed 27 Dec 2026). Adults only; drugs from the
 * practice formulary, kept consistent with the owner-confirmed hand
 * infection table (cloxacillin first line).
 *
 *   No antibiotic: an abscess that has been drained, with no cellulitis
 *   around it, no systemic signs, Eron class I and no immunosuppression
 *   (IDSA 2014: incision and drainage is the treatment).
 *   Necrotising features (owner 27 Dec 2026): emergency surgery today and
 *   the necrotising soft-tissue infection review, AND empirical IV
 *   antibiotics started at once while surgery is arranged (IDSA 2014; WSES
 *   2018: broad Gram-positive, Gram-negative and anaerobic cover plus
 *   clindamycin against toxin): ceftriaxone 2 g daily + metronidazole 500 mg
 *   every 8 hours + clindamycin 600 mg every 8 hours. Severe beta-lactam
 *   allergy: ciprofloxacin 400 mg every 12 hours replaces ceftriaxone
 *   (microbiology in pregnancy). MRSA risk: add vancomycin. Child, age not
 *   recorded or allergy not asked: no regimen, as elsewhere.
 *   Eron I–II, by mouth, 5–7 days then review (NICE NG141):
 *     cloxacillin 500 mg four times a day; penicillin allergy: clindamycin
 *     300 mg four times a day; near the eyes or nose, or a bite: co-amoxiclav
 *     625 mg three times a day (penicillin allergy: clindamycin; a bite with
 *     a penicillin allergy: doxycycline + metronidazole 400 mg three times a
 *     day, NICE NG184); MRSA risk: add doxycycline 100 mg twice a day.
 *     Pregnant with a penicillin allergy needing doxycycline: microbiology.
 *   Eron III–IV, systemic infection or admitted (IV):
 *     cloxacillin 2 g every 6 hours; face, bite, diabetes or
 *     immunosuppression: co-amoxiclav 1.2 g every 8 hours; mild penicillin
 *     allergy: ceftriaxone 2 g daily (+ metronidazole for a bite); severe
 *     beta-lactam allergy: clindamycin 600 mg every 8 hours (+ ciprofloxacin
 *     for a bite or diabetes; microbiology in pregnancy); MRSA risk: add
 *     vancomycin 15 mg/kg every 12 hours, by levels.
 *   Orbital signs: no regimen here — same-day ophthalmology / ENT and a CT
 *   of the orbits if available.
 *
 * Kidney adjustments come from the shared drug builders (dfuAntibiotics.ts).
 * Allergy not asked: no antibiotic is suggested until it has been asked.
 */
import type { PlanContribution, RuleLine } from '../../types';
import { G, L } from '../../ruleKit';
import { effectiveAllergy, type ConditionInputs } from '../../condition/inputs';
import { RX, type RxSpec } from '../../condition/rx';
import {
  ceftriaxone, ciprofloxacin, clindamycin, cloxacillin, coAmoxiclav, doxycycline, metronidazole, vancomycin,
} from '../limb_hand_burns/dfuAntibiotics';

const HEADING = 'Antibiotic prophylaxis and infection' as const;
export const CELLULITIS_BASIS = 'Cellulitis and skin abscess: NICE NG141 (2019); IDSA skin and soft-tissue infections (2014); CREST / Eron classification (2005); NICE NG184 bites (2020)';

export type CellulitisType = 'cellulitis' | 'abscess' | 'abscess_cellulitis';
export type EronClass = 'I' | 'II' | 'III' | 'IV';

export interface CellulitisAbxInput {
  type: CellulitisType | null;
  eron: EronClass | null;
  /** Pus drained already, or drainage done today. */
  drained: boolean;
  /** Face, near the eyes or nose: co-amoxiclav cover. */
  facial: boolean;
  /** Orbital signs (proptosis, painful eye movement, reduced vision): no regimen here. */
  orbital: boolean;
  bite: boolean;
  /** Necrotising features: no regimen here. */
  necrotising: boolean;
  systemic: boolean;
  /** Diabetes or immunosuppression: broader IV cover. */
  highRiskHost: boolean;
  immunosuppressed: boolean;
  mrsaRisk: boolean;
  /** Risk questions left blank. */
  unanswered: string[];
}

export function cellulitisAntibiotics(i: ConditionInputs, x: CellulitisAbxInput, context = 'Cellulitis or skin abscess'): PlanContribution | null {
  const out = (...items: RuleLine[]): PlanContribution => ({ general: [G(HEADING, ...items)] });
  const why = (t: string) => `${t} (${CELLULITIS_BASIS})`;
  if (x.necrotising) return out(...necrotisingEmpirical(i, x, why));
  if (x.orbital) {
    return out(L('Orbital signs: IV antibiotics as agreed with ophthalmology and ENT today (CT of the orbits if available)', why('Possible orbital cellulitis'), 'urgent'));
  }
  if (x.type == null) return out(L('Record whether it is cellulitis, an abscess, or both, to choose the treatment', 'Type not recorded', 'urgent'));
  const drainedOnly = x.type === 'abscess' && x.drained && !x.systemic && !x.bite && !x.immunosuppressed && (x.eron == null || x.eron === 'I');
  if (drainedOnly) return out(L('Abscess drained, with no cellulitis around it: no antibiotic needed; review in 2 days', why('Drained abscess')));
  if (x.type === 'abscess' && !x.drained) {
    // The antibiotic decision follows drainage; say so, then fall through only when systemic.
    if (!x.systemic && (x.eron == null || x.eron === 'I') && !x.bite && !x.immunosuppressed) {
      return out(L('Drain the abscess first; no antibiotic is needed after drainage unless cellulitis, systemic signs or immunosuppression are present', why('Undrained abscess')));
    }
  }
  if (i.ageYears == null || i.ageYears < 16) {
    return out(L('Child or age not recorded: antibiotic and dose by weight from the BNF for Children, with the paediatric team', why(i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`), 'urgent'));
  }
  const allergy = effectiveAllergy(i);
  if (allergy == null) return out(L('Ask about antibiotic allergy (and what happened) before an antibiotic is chosen', why('antibiotic needed; allergy not asked'), 'urgent'));
  if (x.eron == null && !x.systemic) {
    return out(L('Record the Eron class (how unwell the patient is) to choose oral or IV treatment', why('Eron class not recorded'), 'urgent'));
  }

  const iv = x.systemic || x.eron === 'III' || x.eron === 'IV' || i.setting === 'admitted';
  const dur = '5–7 days, then review';
  const reason = why(`${context}${x.eron ? `, Eron ${x.eron}` : ''}${x.bite ? ', after a bite' : ''}${iv ? ', IV' : ', by mouth'}`);
  const severe = allergy === 'betalactam_severe';
  const anyPen = severe || allergy === 'penicillin_mild';
  const crcl = i.crcl;
  const regimen: RxSpec[] = [];
  const notes: RuleLine[] = [];
  const micro = (what: string) => notes.push(L(`${what}: choose with microbiology (no doxycycline or ciprofloxacin in pregnancy)`, `${reason}; pregnant or possibly pregnant`, 'urgent'));

  if (!iv) {
    if (x.bite) {
      if (!anyPen) regimen.push(coAmoxiclav('oral', crcl, dur));
      else if (i.pregnant) micro('Bite with a penicillin allergy');
      else regimen.push(doxycycline(dur), { name: 'Metronidazole', drugId: 'metronidazole', dose: '400 mg', frequency: 'tds', route: 'oral', duration: dur, instructions: 'No alcohol during the course and for 48 hours after' });
    } else if (anyPen) {
      regimen.push(clindamycin('oral', dur));
    } else if (x.facial) {
      regimen.push(coAmoxiclav('oral', crcl, dur));
    } else {
      regimen.push(cloxacillin(dur));
    }
    if (x.mrsaRisk && !regimen.some(r => r.drugId === 'doxycycline')) {
      if (i.pregnant) micro('MRSA cover');
      else regimen.push(doxycycline(dur));
    }
  } else {
    const broad = x.bite || x.facial || x.highRiskHost;
    if (severe) {
      regimen.push(clindamycin('IV', dur));
      if (x.bite || x.highRiskHost) {
        if (i.pregnant) micro('Gram-negative cover with a severe beta-lactam allergy');
        else regimen.push(ciprofloxacin('IV', crcl, dur));
      }
    } else if (allergy === 'penicillin_mild') {
      regimen.push(ceftriaxone(dur));
      if (x.bite) regimen.push(metronidazole(dur));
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
  lines.push(L(iv
    ? 'Switch to tablets when the redness stops spreading and the fever settles (usually 48–72 hours); narrow to the culture'
    : 'Review in 48 hours: the marked edge should have stopped spreading; drain any pus that has formed', reason));
  if (x.unanswered.length) lines.push(L(`Answer ${x.unanswered.join(', ')}: the suggestion above does not cover them yet`, 'Risk questions blank', 'urgent'));
  if (allergy === 'other') lines.push(L('Another antibiotic allergy is recorded: check each antibiotic above against the allergy list', 'Antibiotic allergy (other)', 'urgent'));
  return out(...lines);
}

/** Empirical IV antibiotics for suspected necrotising infection, started while surgery is arranged (owner 27 Dec 2026). */
function necrotisingEmpirical(i: ConditionInputs, x: CellulitisAbxInput, why: (t: string) => string): RuleLine[] {
  const reason = why('Necrotising features: empirical IV cover until debridement and cultures (IDSA 2014; WSES 2018)');
  const lines: RuleLine[] = [
    L('Necrotising features: emergency surgery today; start the IV antibiotics below at once, without waiting for theatre (blood cultures first if that causes no delay); the surgical team adjusts them after debridement and cultures', why('Necrotising features (surgical emergency)'), 'urgent'),
  ];
  if (i.ageYears == null || i.ageYears < 16) {
    lines.push(L('Child or age not recorded: empirical IV antibiotics by weight from the BNF for Children, with the paediatric and surgical teams', why(i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`), 'urgent'));
    return lines;
  }
  const allergy = effectiveAllergy(i);
  if (allergy == null) {
    lines.push(L('Ask about antibiotic allergy (and what happened) now: the empirical IV antibiotics are chosen from it', why('antibiotic needed; allergy not asked'), 'urgent'));
    return lines;
  }
  const dur = 'Until the surgical review; then by the operative findings and cultures';
  const crcl = i.crcl;
  const regimen: RxSpec[] = [];
  if (allergy === 'betalactam_severe') {
    if (i.pregnant) lines.push(L('Gram-negative cover with a severe beta-lactam allergy in pregnancy: choose with microbiology now (no ciprofloxacin in pregnancy)', `${reason}; pregnant or possibly pregnant`, 'urgent'));
    else regimen.push(ciprofloxacin('IV', crcl, dur));
  } else {
    regimen.push(ceftriaxone(dur));
  }
  regimen.push(metronidazole(dur), clindamycin('IV', dur));
  if (x.mrsaRisk) {
    const v = vancomycin(i.weightKg, crcl, dur);
    if (v) regimen.push(v);
    else lines.push(L('Weigh the patient to dose vancomycin (MRSA cover)', `${reason}; MRSA risk`, 'urgent'));
  }
  lines.push(...regimen.map(r => RX(r, reason, 'urgent')));
  if (allergy === 'other') lines.push(L('Another antibiotic allergy is recorded: check each antibiotic above against the allergy list', 'Antibiotic allergy (other)', 'urgent'));
  return lines;
}
