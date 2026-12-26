/**
 * Empirical antibiotics for a diabetic foot infection, as prescription lines
 * (antibiotic choices confirmed by the owner 26 Dec: "the antibiotic choices are
 * fine keep them"; the rest of the review wording stays DRAFT under
 * CONDITION_REVIEW_OWNER_CONFIRMED). Choice by the IWGDF/IDSA 2023 grade,
 * from drugs in the practice formulary (data/bnfDrugDatabase), adults only.
 *
 *   Grade 1 (uninfected): none.
 *   Grade 2 (mild), by mouth for 1–2 weeks:
 *     cloxacillin 500 mg four times a day; co-amoxiclav 625 mg three times a
 *     day after recent antibiotics; any penicillin allergy: clindamycin
 *     300 mg four times a day; MRSA risk: add doxycycline 100 mg twice a day.
 *   Grade 3 (moderate):
 *     admitted: co-amoxiclav 1.2 g IV every 8 hours (after recent
 *     antibiotics: ceftriaxone 2 g IV daily + metronidazole 500 mg IV every
 *     8 hours); outpatient: co-amoxiclav 625 mg three times a day by mouth;
 *     mild penicillin allergy, admitted: ceftriaxone + metronidazole;
 *     severe beta-lactam allergy (or mild, outpatient): clindamycin +
 *     ciprofloxacin; Pseudomonas risk: add ciprofloxacin; MRSA risk: add
 *     vancomycin (admitted) or doxycycline (outpatient).
 *   Grade 4 (severe), IV, admitted:
 *     ceftriaxone 2 g daily + metronidazole 500 mg every 8 hours; after
 *     recent antibiotics or with Pseudomonas risk: meropenem 1 g every 8
 *     hours (mild penicillin allergy: ceftriaxone + metronidazole +
 *     ciprofloxacin); severe beta-lactam allergy: ciprofloxacin 400 mg every
 *     12 hours + clindamycin 600 mg every 8 hours; MRSA risk: add vancomycin
 *     15 mg/kg every 12 hours, by levels.
 *   Duration: 1–2 weeks for soft tissue; 6 weeks for osteomyelitis whose
 *   bone is not removed (IWGDF/IDSA 2023).
 *
 * Kidneys (creatinine clearance, Cockcroft–Gault): co-amoxiclav under 30
 * mL/min 625 mg twice a day by mouth or 600 mg IV every 12 hours after a
 * 1.2 g first dose; ciprofloxacin under 30 once a day; meropenem 26–50
 * 1 g every 12 hours, 10–25 500 mg every 12 hours, under 10 500 mg daily;
 * co-trimoxazole is not used; vancomycin by levels. Clearance unknown: the
 * line says so and asks for creatinine before the second dose.
 * Pregnancy: no doxycycline or ciprofloxacin — microbiology advice instead.
 * Under 16: no dose here (BNFc with the paediatric team).
 * Allergy not asked: no antibiotic is suggested until it has been asked.
 */
import type { PlanContext, PlanContribution, RuleLine } from '../../types';
import { G, L } from '../../ruleKit';
import { answered, isYes } from '../../core/answers';
import { effectiveAllergy, type ConditionInputs } from '../../condition/inputs';
import { RX, type RxSpec } from '../../condition/rx';

const HEADING = 'Antibiotic prophylaxis and infection' as const;

export interface DfuAntibioticInput {
  grade: '1' | '2' | '3' | '4' | null;
  recentAntibiotics: boolean;
  mrsaRisk: boolean;
  pseudomonasRisk: boolean;
  /** Osteomyelitis confirmed or likely and the bone is not being removed. */
  osteomyelitis: boolean;
  /** Risk questions left blank (the suggestion cannot use them). */
  unanswered: string[];
  /**
   * For other conditions reusing this engine (pressure injury): what the
   * grade stands for, e.g. "Spreading infection of a pressure injury",
   * and the guideline it rests on. Default: the IWGDF/IDSA grade.
   */
  reason?: string;
  basis?: string;
}

const renalNote = (crcl: number | null) => (crcl == null ? 'kidney function not known: check creatinine before the second dose' : undefined);

/** Each drug, adjusted for the kidneys. */
export function coAmoxiclav(route: 'oral' | 'IV', crcl: number | null, duration: string): RxSpec {
  const low = crcl != null && crcl < 30;
  if (route === 'oral') {
    return { name: 'Co-amoxiclav', drugId: 'amoxicillin_clavulanate', dose: '625 mg', frequency: low ? 'bd' : 'tds', route, duration,
      note: low ? `creatinine clearance ${crcl} mL/min: twice daily` : renalNote(crcl) };
  }
  return low
    ? { name: 'Co-amoxiclav', drugId: 'amoxicillin_clavulanate', dose: '600 mg', frequency: 'q12h', route, duration, note: `creatinine clearance ${crcl} mL/min: after a 1.2 g first dose` }
    : { name: 'Co-amoxiclav', drugId: 'amoxicillin_clavulanate', dose: '1.2 g', frequency: 'q8h', route, duration, note: renalNote(crcl) };
}
export function ciprofloxacin(route: 'oral' | 'IV', crcl: number | null, duration: string): RxSpec {
  const low = crcl != null && crcl < 30;
  return route === 'oral'
    ? { name: 'Ciprofloxacin', drugId: 'ciprofloxacin', dose: '500 mg', frequency: low ? 'od' : 'bd', route, duration,
      note: low ? `creatinine clearance ${crcl} mL/min: once daily` : renalNote(crcl) }
    : { name: 'Ciprofloxacin', drugId: 'ciprofloxacin', dose: '400 mg', frequency: low ? 'od' : 'q12h', route, duration,
      note: low ? `creatinine clearance ${crcl} mL/min: once daily` : renalNote(crcl) };
}
export function meropenem(crcl: number | null, duration: string): RxSpec {
  const base = { name: 'Meropenem', drugId: 'meropenem', route: 'IV' as const, duration };
  if (crcl == null) return { ...base, dose: '1 g', frequency: 'q8h', note: renalNote(crcl) };
  if (crcl < 10) return { ...base, dose: '500 mg', frequency: 'od', note: `creatinine clearance ${crcl} mL/min` };
  if (crcl <= 25) return { ...base, dose: '500 mg', frequency: 'q12h', note: `creatinine clearance ${crcl} mL/min` };
  if (crcl <= 50) return { ...base, dose: '1 g', frequency: 'q12h', note: `creatinine clearance ${crcl} mL/min` };
  return { ...base, dose: '1 g', frequency: 'q8h' };
}
export const ceftriaxone = (duration: string): RxSpec => ({ name: 'Ceftriaxone', drugId: 'ceftriaxone', dose: '2 g', frequency: 'od', route: 'IV', duration });
export const metronidazole = (duration: string): RxSpec => ({ name: 'Metronidazole', drugId: 'metronidazole', dose: '500 mg', frequency: 'q8h', route: 'IV', duration });
export const clindamycin = (route: 'oral' | 'IV', duration: string): RxSpec => route === 'oral'
  ? { name: 'Clindamycin', drugId: 'clindamycin', dose: '300 mg', frequency: 'qds', route, duration, note: 'stop and report diarrhoea' }
  : { name: 'Clindamycin', drugId: 'clindamycin', dose: '600 mg', frequency: 'q8h', route, duration, note: 'stop and report diarrhoea' };
export const cloxacillin = (duration: string): RxSpec => ({ name: 'Cloxacillin', drugId: 'cloxacillin', dose: '500 mg', frequency: 'qds', route: 'oral', duration, instructions: 'An hour before food' });
export const doxycycline = (duration: string): RxSpec => ({ name: 'Doxycycline', drugId: 'doxycycline', dose: '100 mg', frequency: 'bd', route: 'oral', duration, instructions: 'With a full glass of water, sitting up' });
export function vancomycin(weightKg: number | null, crcl: number | null, duration: string): RxSpec | null {
  if (weightKg == null) return null;
  const mg = Math.min(2000, Math.round((15 * weightKg) / 250) * 250);
  return { name: 'Vancomycin', drugId: 'vancomycin', dose: `${mg} mg`, frequency: 'q12h', route: 'IV', duration,
    note: `15 mg/kg for ${weightKg} kg; level before the 4th dose${crcl == null ? '; kidney function not known — check creatinine first' : crcl < 50 ? `; creatinine clearance ${crcl} mL/min — interval by levels with the pharmacist` : ''}` };
}

export function dfuAntibiotics(ctx: PlanContext, i: ConditionInputs, x: DfuAntibioticInput): PlanContribution | null {
  const out = (...items: RuleLine[]): PlanContribution => ({ general: [G(HEADING, ...items)] });
  if (x.grade == null) return out(L('Record the IWGDF/IDSA infection grade to choose the antibiotic', 'Infection grade not recorded', 'urgent'));
  if (x.grade === '1') return null;
  const gradeWhy = x.reason ?? `IWGDF/IDSA grade ${x.grade}`;
  const basis = x.basis ?? 'IWGDF/IDSA 2023';
  if (i.ageYears == null || i.ageYears < 16) {
    return out(L('Child or age not recorded: antibiotic and dose by weight from the BNF for Children, with the paediatric team', `${gradeWhy}; ${i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`}`, 'urgent'));
  }
  const allergy = effectiveAllergy(i);
  if (allergy == null) {
    return out(L('Ask about antibiotic allergy (and what happened) before an antibiotic is chosen', `${gradeWhy}: antibiotic needed; allergy not asked`, 'urgent'));
  }
  if (x.grade === '3' && i.setting == null) {
    return out(L('Record the care setting: a moderate infection is treated IV when admitted, by mouth as an outpatient', `${gradeWhy}; care setting not recorded`, 'urgent'));
  }
  const severeAllergy = allergy === 'betalactam_severe';
  const anyPenicillinAllergy = severeAllergy || allergy === 'penicillin_mild';
  const crcl = i.crcl;
  const soft = x.grade === '2' ? '7 days, then review (up to 14)' : '14 days, then review; IV to oral when improving';
  const duration = x.osteomyelitis ? '6 weeks if the infected bone is not removed' : soft;
  const why = `${gradeWhy}${x.osteomyelitis ? '; osteomyelitis' : ''} (${basis}; empirical until deep-tissue culture)`;
  const regimen: RxSpec[] = [];
  const notes: RuleLine[] = [];
  const noQuinolone = (reason: string) => notes.push(L(`${reason}: Gram-negative cover chosen with microbiology (no ciprofloxacin in pregnancy)`, `${why}; pregnant or possibly pregnant`, 'urgent'));
  const addCipro = (route: 'oral' | 'IV', reason: string) => {
    if (i.pregnant) noQuinolone(reason);
    else regimen.push(ciprofloxacin(route, crcl, duration));
  };
  const addMrsa = (iv: boolean) => {
    if (iv) {
      const v = vancomycin(i.weightKg, crcl, duration);
      if (v) regimen.push(v);
      else notes.push(L('Weigh the patient to dose vancomycin (MRSA cover)', `${why}; MRSA risk`, 'urgent'));
    } else if (i.pregnant) {
      notes.push(L('MRSA cover in pregnancy: choose with microbiology (no doxycycline)', `${why}; MRSA risk; pregnant`, 'urgent'));
    } else regimen.push(doxycycline(duration));
  };

  if (x.grade === '2') {
    if (anyPenicillinAllergy) regimen.push(clindamycin('oral', duration));
    else if (x.recentAntibiotics) regimen.push(coAmoxiclav('oral', crcl, duration));
    else regimen.push(cloxacillin(duration));
    if (x.mrsaRisk) addMrsa(false);
  } else if (x.grade === '3') {
    const iv = i.setting === 'admitted';
    if (severeAllergy || (allergy === 'penicillin_mild' && !iv)) {
      regimen.push(clindamycin(iv ? 'IV' : 'oral', duration));
      addCipro(iv ? 'IV' : 'oral', 'Penicillin allergy');
    } else if (iv && (x.recentAntibiotics || allergy === 'penicillin_mild')) {
      regimen.push(ceftriaxone(duration), metronidazole(duration));
    } else {
      regimen.push(coAmoxiclav(iv ? 'IV' : 'oral', crcl, duration));
    }
    if (x.pseudomonasRisk && !regimen.some(r => r.drugId === 'ciprofloxacin')) addCipro(iv ? 'IV' : 'oral', 'Pseudomonas risk');
    if (x.mrsaRisk) addMrsa(iv);
  } else {
    if (severeAllergy) {
      if (i.pregnant) noQuinolone('Severe beta-lactam allergy');
      else regimen.push(ciprofloxacin('IV', crcl, duration));
      regimen.push(clindamycin('IV', duration));
    } else if (allergy === 'penicillin_mild') {
      regimen.push(ceftriaxone(duration), metronidazole(duration));
      if (x.pseudomonasRisk || x.recentAntibiotics) addCipro('IV', 'Pseudomonas risk or recent antibiotics');
    } else if (x.recentAntibiotics || x.pseudomonasRisk) {
      regimen.push(meropenem(crcl, duration));
    } else {
      regimen.push(ceftriaxone(duration), metronidazole(duration));
    }
    if (x.mrsaRisk) addMrsa(true);
  }

  const lines: RuleLine[] = regimen.map(r => RX(r, why, x.grade === '2' ? 'routine' : 'urgent'));
  lines.push(...notes);
  lines.push(L(x.grade === '2' ? 'Review in 2–3 days: stop or narrow if the infection has settled or the culture allows' : 'Narrow the antibiotics to the deep-tissue or bone culture at 48–72 hours', `${gradeWhy} (${basis})`));
  if (x.unanswered.length) lines.push(L(`Answer ${x.unanswered.join(', ')}: the suggestion above does not cover them yet`, `${gradeWhy}; risk questions blank`, 'urgent'));
  if (allergy === 'other') lines.push(L('Another antibiotic allergy is recorded: check each antibiotic above against the allergy list', 'Antibiotic allergy (other)', 'urgent'));
  return out(...lines);
}

/** The DFU section's own answers for the antibiotic engine. */
export function dfuAntibioticInput(ctx: PlanContext, f: (id: string) => string, osteomyelitis: boolean): DfuAntibioticInput {
  const g = ctx.answers[f('infection_grade')];
  const blank = (id: string) => !answered(ctx.answers, f(id));
  return {
    grade: g === '1' || g === '2' || g === '3' || g === '4' ? g : null,
    recentAntibiotics: isYes(ctx.answers, f('recent_antibiotics')),
    mrsaRisk: isYes(ctx.answers, f('mrsa_risk')),
    pseudomonasRisk: isYes(ctx.answers, f('pseudomonas_risk')),
    osteomyelitis,
    unanswered: [
      blank('recent_antibiotics') ? 'recent antibiotics' : '',
      blank('mrsa_risk') ? 'MRSA risk' : '',
      blank('pseudomonas_risk') ? 'Pseudomonas risk' : '',
    ].filter(Boolean),
  };
}
