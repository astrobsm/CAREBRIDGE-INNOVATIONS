/**
 * Condition-specific home care: sickle cell disease and HIV. Pure.
 *
 * SICKLE CELL — switched on when the record's genotype is SS or SC (or chosen
 * by the coordinator, e.g. HbS-beta-thalassaemia). Its prompts, red flags
 * (straight to hospital) and the nearest facility able to transfuse go into
 * the plan, the escalation plan and EVERY team member's duty link.
 *
 * HIV — confidentiality first:
 *  - the HIV section appears only in the duty links of members the
 *    coordinator shares it with: on by default for the doctor, nurses and the
 *    pharmacist; OFF by default for everyone else (care assistant, other…),
 *    and switchable per member (TeamMember.shareHivInfo);
 *  - for a member it is not shared with, any HIV wording is also removed from
 *    the diagnosis summary and duties shown to them (redactHiv);
 *  - it never appears in the team list or the general escalation plan (its
 *    red flags live inside the HIV section);
 *  - it appears on the patient's own link as the patient's own information.
 * HIV status is never a reason to refuse or limit care; sharps and blood
 * exposure (PEP) precautions are in every member's standards, whoever the
 * patient (standards.ts), so no patient is singled out.
 */

import type { TeamMember, TeamRole } from './types';

// ── Plans ──────────────────────────────────────────────────────────────────

export interface SickleCellPlan {
  enabled?: boolean;
  genotype?: string;
  hydrationTarget?: string;
  fluidChart?: boolean;
  warmth?: string;
  /** The home pain plan: the analgesic ladder with doses and maximums agreed by the doctor. */
  painPlan?: string;
  hydroxyurea?: string;
  folicAcid?: string;
  penicillinProphylaxis?: string;
  vaccinations?: string;
  legUlcerCare?: string;
  incentiveSpirometry?: string;
  schoolWorkNotes?: string;
  /** The nearest facility able to transfuse. */
  transfusionFacility?: string;
}

export interface HivPlan {
  enabled?: boolean;
  artRegimen?: string;
  adherenceSupport?: string;
  dosesSupervisedBy?: string;
  /** YYYY-MM-DD */
  nextRefill?: string;
  clinic?: string;
  cotrimoxazole?: string;
  tbPreventiveTherapy?: string;
  /** As entered by the doctor. */
  latestCd4?: string;
  latestViralLoad?: string;
  resultsDate?: string;
  nutrition?: string;
  woundInfectionWatch?: string;
}

export interface ConditionPlans {
  sickleCell?: SickleCellPlan;
  hiv?: HivPlan;
}

/** SS and SC in the record mean sickle cell disease (AS is the trait, not the disease). */
export const isSickleGenotype = (g: unknown) => /^(SS|SC|S\s*-?\s*β|Sβ|S-?beta)/i.test(String(g ?? '').trim());

export const sickleOn = (c: ConditionPlans | undefined) => !!c?.sickleCell?.enabled;
export const hivOn = (c: ConditionPlans | undefined) => !!c?.hiv?.enabled;

// ── HIV sharing ────────────────────────────────────────────────────────────

/** Roles that see the HIV section by default (the clinicians who need it). */
export const HIV_DEFAULT_ROLES: TeamRole[] = ['doctor', 'nurse', 'wound_care_nurse', 'pharmacist'];

export const hivDefaultFor = (role: TeamRole) => HIV_DEFAULT_ROLES.includes(role);

/** Whether this member's duty link includes the HIV section. */
export function hivSharedWith(m: Pick<TeamMember, 'role' | 'shareHivInfo'>): boolean {
  return typeof m.shareHivInfo === 'boolean' ? m.shareHivInfo : hivDefaultFor(m.role);
}

const HIV_WORDS = /\b(HIV|AIDS|PLHIV|PLWHA|retrovir\w*|antiretrovir\w*|ART|ARVs?|TLD|dolutegravir|tenofovir|efavirenz|lamivudine|viral load|CD4)\b/i;

/** Lines that do not mention HIV (for members it is not shared with). */
export const redactHiv = (lines: string[]) => lines.filter(l => !HIV_WORDS.test(l));
export const mentionsHiv = (text: string | undefined) => !!text && HIV_WORDS.test(text);

// ── Red flags ──────────────────────────────────────────────────────────────

type Rule = { sign: string; action: string; urgency: 'call_coordinator' | 'same_day_review' | 'go_to_hospital' };

export const SICKLE_RED_FLAGS: Rule[] = [
  { sign: 'Sickle cell: fever 38.0 °C or more (urgent — the spleen does not protect against infection)', action: 'Go to hospital now; tell the coordinator.', urgency: 'go_to_hospital' },
  { sign: 'Sickle cell: chest pain, breathing difficulty, fast breathing or SpO₂ below 94% (acute chest syndrome)', action: 'Call 112 / go to hospital now.', urgency: 'go_to_hospital' },
  { sign: 'Sickle cell: severe pain not controlled by the home pain plan', action: 'Go to hospital now.', urgency: 'go_to_hospital' },
  { sign: 'Sickle cell: stroke signs — weakness of face, arm or leg, speech change, sudden severe headache, fits', action: 'Call 112 / go to hospital now.', urgency: 'go_to_hospital' },
  { sign: 'Sickle cell: painful erection lasting more than 2 hours (priapism)', action: 'Go to hospital now.', urgency: 'go_to_hospital' },
  { sign: 'Sickle cell: sudden pallor, weakness or tiredness, or a swelling, painful tummy (spleen) in a child', action: 'Go to hospital now (possible splenic sequestration).', urgency: 'go_to_hospital' },
  { sign: 'Sickle cell: yellow eyes or dark urine in the days or weeks after a blood transfusion', action: 'Go to hospital now (possible delayed haemolysis).', urgency: 'go_to_hospital' },
];

export const HIV_RED_FLAGS: Rule[] = [
  { sign: 'Fever, or night sweats with weight loss', action: 'Call the coordinator the same day.', urgency: 'same_day_review' },
  { sign: 'Cough for 2 weeks or more, or coughing blood (possible TB)', action: 'Call the coordinator; same-day review.', urgency: 'same_day_review' },
  { sign: 'New headache, confusion, weakness, fits or change in vision', action: 'Go to hospital now; tell the coordinator.', urgency: 'go_to_hospital' },
  { sign: 'Severe diarrhoea or vomiting with signs of dehydration', action: 'Call the coordinator now; go to hospital if drowsy or unable to drink.', urgency: 'call_coordinator' },
  { sign: 'Missed ART doses (two or more), or medicines about to run out', action: 'Tell the coordinator the same day so supply and support are arranged.', urgency: 'same_day_review' },
];

// ── What each document shows ───────────────────────────────────────────────

const clean = (xs: (string | undefined | null | false)[]) => xs.map(x => (x || '').trim()).filter(Boolean);
const fmtDay = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : s || '');

export function sickleLines(p: SickleCellPlan): string[] {
  return clean([
    p.genotype && `Genotype: ${p.genotype}`,
    p.hydrationTarget && `Fluids: ${p.hydrationTarget}${p.fluidChart ? ' — keep a fluid chart' : ''}`,
    !p.hydrationTarget && p.fluidChart && 'Keep a fluid chart',
    `Keep warm; avoid cold, dehydration and over-exertion${p.warmth ? ` — ${p.warmth}` : ''}`,
    p.painPlan && `Home pain plan (doses and maximums agreed by the doctor): ${p.painPlan}`,
    p.hydroxyurea && `Hydroxyurea: ${p.hydroxyurea}`,
    p.folicAcid && `Folic acid: ${p.folicAcid}`,
    p.penicillinProphylaxis && `Penicillin prophylaxis: ${p.penicillinProphylaxis}`,
    p.vaccinations && `Vaccinations (no working spleen): ${p.vaccinations}`,
    p.legUlcerCare && `Leg-ulcer care: ${p.legUlcerCare}`,
    p.incentiveSpirometry && `Incentive spirometry: ${p.incentiveSpirometry}`,
    p.schoolWorkNotes && `School / work: ${p.schoolWorkNotes}`,
    p.transfusionFacility && `Nearest facility able to transfuse: ${p.transfusionFacility}`,
  ]);
}

export function hivLines(p: HivPlan): string[] {
  return clean([
    p.artRegimen && `ART: ${p.artRegimen}`,
    p.adherenceSupport && `Adherence support: ${p.adherenceSupport}`,
    p.dosesSupervisedBy && `Doses supervised by: ${p.dosesSupervisedBy}`,
    (p.nextRefill || p.clinic) && `Next refill: ${fmtDay(p.nextRefill) || 'not set'}${p.clinic ? ` at ${p.clinic}` : ''}`,
    p.cotrimoxazole && `Cotrimoxazole: ${p.cotrimoxazole}`,
    p.tbPreventiveTherapy && `TB preventive therapy: ${p.tbPreventiveTherapy}`,
    (p.latestCd4 || p.latestViralLoad) && `Latest results${p.resultsDate ? ` (${fmtDay(p.resultsDate)})` : ''}: ${clean([p.latestCd4 && `CD4 ${p.latestCd4}`, p.latestViralLoad && `viral load ${p.latestViralLoad}`]).join(', ')}`,
    p.nutrition && `Nutrition: ${p.nutrition}`,
    p.woundInfectionWatch && `Wound and infection watch: ${p.woundInfectionWatch}`,
    'Any new medicine (including herbal and over-the-counter) may interact with ART: check with the doctor or pharmacist first (e.g. the University of Liverpool HIV drug interactions checker).',
  ]);
}

const flagLines = (rules: Rule[]) => rules.map(r => `${r.sign} → ${r.action}`);

/** The condition blocks on a team member's duty link. */
export function memberConditionBlocks(c: ConditionPlans | undefined, m: Pick<TeamMember, 'role' | 'shareHivInfo'>): { title: string; points: string[] }[] {
  const out: { title: string; points: string[] }[] = [];
  if (sickleOn(c)) {
    out.push({ title: 'Sickle cell disease — care', points: sickleLines(c!.sickleCell!) });
    out.push({ title: 'Sickle cell disease — go to hospital immediately if', points: flagLines(SICKLE_RED_FLAGS) });
  }
  if (hivOn(c) && hivSharedWith(m)) {
    out.push({
      title: 'HIV — confidential (shared with you because you need it for this patient\'s care)',
      points: [
        ...hivLines(c!.hiv!),
        'Do not disclose the patient\'s HIV status to anyone outside the named clinicians, including family members and other team members, unless the patient agrees.',
        'HIV status is never a reason to refuse, delay or limit care. Use the same universal precautions as for every patient.',
      ],
    });
    out.push({ title: 'HIV — escalate if', points: flagLines(HIV_RED_FLAGS) });
  }
  return out;
}

/** The condition sections of the plan on the patient's own link (and the plan PDF). */
export function patientConditionSections(c: ConditionPlans | undefined): { title: string; lines: string[] }[] {
  const out: { title: string; lines: string[] }[] = [];
  if (sickleOn(c)) {
    out.push({ title: 'Sickle cell care', lines: sickleLines(c!.sickleCell!) });
    out.push({ title: 'Sickle cell: go to hospital immediately if', lines: SICKLE_RED_FLAGS.map(r => r.sign.replace(/^Sickle cell: /, '')) });
  }
  if (hivOn(c)) {
    out.push({ title: 'Your HIV care (confidential: shared only with the clinicians who need it)', lines: hivLines(c!.hiv!) });
    out.push({ title: 'HIV: tell the coordinator if', lines: HIV_RED_FLAGS.map(r => r.sign) });
  }
  return out;
}
