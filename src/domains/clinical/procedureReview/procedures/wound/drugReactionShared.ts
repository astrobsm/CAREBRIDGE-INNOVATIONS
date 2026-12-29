/**
 * The culprit-drug part shared by the Stevens-Johnson syndrome / TEN review
 * and the drug reaction review (owner request 28 Dec 2026: two chips with
 * shared parts; owner-confirmed 29 Dec 2026). One set of questions (which drug, when it started,
 * whether it is still being taken, earlier reactions), one "stop the drug and
 * record the allergy" rule, and the ICD-10-CM adverse-effect codes, so the
 * two reviews never disagree about the culprit.
 *
 * Sources (cited in the PR, not on screen): BAD UK guidelines for SJS/TEN in
 * adults 2016 (Creamer et al.); EuroSCAR (Mockenhaupt 2008) for the drugs
 * strongly linked to SJS/TEN; NICE CG183 drug allergy (2014, 2018) for
 * documentation and the alert card; NAFDAC pharmacovigilance (ADR reporting).
 */
import type { EncounterAnswers, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanContribution, ReviewPhase, RuleLine } from '../../types';
import { answered, chosen, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import type { ConditionDiagnosis } from '../../condition/types';

export const DRUG_REACTION_BASIS = 'NICE CG183 drug allergy; BAD SJS/TEN guideline 2016; EuroSCAR 2008';

/** Drug groups the culprit question offers, with how strongly each is linked to SJS/TEN (EuroSCAR). */
export const CULPRIT_GROUPS = {
  allopurinol: { label: 'Allopurinol', code: 'T50.4X5', notoriety: 'strong' },
  carbamazepine: { label: 'Carbamazepine / oxcarbazepine', code: 'T42.1X5', notoriety: 'strong' },
  phenytoin: { label: 'Phenytoin', code: 'T42.0X5', notoriety: 'strong' },
  phenobarbital: { label: 'Phenobarbital', code: 'T42.3X5', notoriety: 'strong' },
  lamotrigine: { label: 'Lamotrigine', code: 'T42.6X5', notoriety: 'strong' },
  nevirapine: { label: 'Nevirapine', code: 'T37.5X5', notoriety: 'strong' },
  sulfonamide: { label: 'Co-trimoxazole / sulfadoxine-pyrimethamine (Fansidar) / other sulfonamide', code: 'T37.0X5', notoriety: 'strong' },
  oxicam: { label: 'Piroxicam / meloxicam (oxicam NSAID)', code: 'T39.395', notoriety: 'strong' },
  other_nsaid: { label: 'Diclofenac, ibuprofen or another NSAID', code: 'T39.395', notoriety: 'associated' },
  penicillin: { label: 'Penicillin (amoxicillin, ampicillin, cloxacillin, Ampiclox)', code: 'T36.0X5', notoriety: 'associated' },
  cephalosporin: { label: 'Cephalosporin (ceftriaxone, cefuroxime)', code: 'T36.1X5', notoriety: 'associated' },
  antituberculous: { label: 'TB medicines', code: 'T37.1X5', notoriety: 'associated' },
  antimalarial: { label: 'Other antimalarial', code: 'T37.2X5', notoriety: 'suspected' },
  paracetamol: { label: 'Paracetamol', code: 'T39.1X5', notoriety: 'suspected' },
  herbal: { label: 'Herbal or traditional medicine', code: 'T50.905', notoriety: 'unknown' },
  other: { label: 'Another medicine', code: 'T50.995', notoriety: 'unknown' },
  unknown: { label: 'Not known yet', code: null, notoriety: 'unknown' },
} as const;
export type CulpritGroup = keyof typeof CULPRIT_GROUPS;

/** Families whose members cross-react, so the whole family is avoided. */
const CROSS_REACTION: Partial<Record<CulpritGroup, string>> = {
  carbamazepine: 'all aromatic antiepileptics (carbamazepine, oxcarbazepine, phenytoin, phenobarbital, lamotrigine) — use levetiracetam or valproate with neurology',
  phenytoin: 'all aromatic antiepileptics (carbamazepine, oxcarbazepine, phenytoin, phenobarbital, lamotrigine) — use levetiracetam or valproate with neurology',
  phenobarbital: 'all aromatic antiepileptics (carbamazepine, oxcarbazepine, phenytoin, phenobarbital, lamotrigine) — use levetiracetam or valproate with neurology',
  lamotrigine: 'lamotrigine and the other aromatic antiepileptics where possible',
  sulfonamide: 'all sulfonamide antibiotics, including co-trimoxazole and sulfadoxine-pyrimethamine (Fansidar); no silver sulfadiazine on the skin',
  allopurinol: 'allopurinol (febuxostat only with specialist advice)',
  oxicam: 'all oxicam NSAIDs (piroxicam, meloxicam)',
  penicillin: 'all penicillins; a cephalosporin only after specialist advice when the reaction was severe',
};

const f0 = (moduleId: string) => (id: string) => `${moduleId}.${id}`;

/** The shared culprit questions, namespaced to the module. */
export function culpritSection(moduleId: string, title = 'The culprit drug'): EncounterSection {
  const f = f0(moduleId);
  return {
    id: f('culprit'),
    title,
    intent: 'Every medicine, herbal or traditional remedy taken in the last 8 weeks. The likeliest culprit is usually a drug started 4 days to 4 weeks before the rash.',
    fields: [
      {
        id: f('culprit_group'), label: 'Suspected drug(s) (tick all taken in the last 8 weeks)', kind: 'multiselect', important: true,
        options: (Object.keys(CULPRIT_GROUPS) as CulpritGroup[]).map(k => ({ value: k, label: CULPRIT_GROUPS[k].label })),
      },
      { id: f('culprit_name'), label: 'Name of the main suspect drug (as on the packet)', kind: 'text', important: true },
      { id: f('onset_days'), label: 'Days from the first dose of the main suspect to the first skin sign', kind: 'number', unit: 'days', min: 0, max: 365, important: true },
      {
        id: f('culprit_status'), label: 'The main suspect drug now', kind: 'select', important: true,
        options: [
          { value: 'still_taking', label: 'Still being taken', flag: 'red', flagReason: 'Suspect drug still being taken: stop it now.' },
          { value: 'stopped_now', label: 'Stopped today, or stopped when the rash began' },
          { value: 'stopped_long_before', label: 'Stopped well before the rash began (more than 5 half-lives)' },
        ],
      },
      {
        id: f('previous_reaction'), label: 'Earlier reactions to this or a similar drug', kind: 'select', important: true,
        options: [
          { value: 'none_known', label: 'None known' },
          { value: 'same_drug_same_reaction', label: 'The same reaction with the same drug before', flag: 'red', flagReason: 'Same reaction with the same drug before: the culprit is almost certain; never give it again.' },
          { value: 'similar', label: 'The same reaction with a similar drug, or another reaction with this drug' },
          { value: 'other_reaction', label: 'A different reaction with a similar drug' },
          { value: 'taken_safely', label: 'Taken before without any reaction' },
        ],
      },
      { id: f('other_suspect'), label: 'Another drug in the list is an equally likely culprit', kind: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }] },
    ],
  };
}

export interface Culprit {
  groups: CulpritGroup[];
  name: string | null;
  onsetDays: number | null;
  status: 'still_taking' | 'stopped_now' | 'stopped_long_before' | null;
  previous: string | null;
}

export function readCulprit(a: EncounterAnswers, moduleId: string): Culprit {
  const f = f0(moduleId);
  const name = a[f('culprit_name')];
  const st = a[f('culprit_status')];
  const prev = a[f('previous_reaction')];
  return {
    groups: chosen(a, f('culprit_group')).filter((g): g is CulpritGroup => g in CULPRIT_GROUPS),
    name: typeof name === 'string' && name.trim() ? name.trim() : null,
    onsetDays: numOf(a, f('onset_days')),
    status: st === 'still_taking' || st === 'stopped_now' || st === 'stopped_long_before' ? st : null,
    previous: typeof prev === 'string' ? prev : null,
  };
}

/** The adverse-effect codes for the suspect drug groups (initial encounter A; follow-up D). */
export function adverseEffectDiagnoses(ctx: PlanContext, moduleId: string): ConditionDiagnosis[] {
  const c = readCulprit(ctx.answers, moduleId);
  const ch = ctx.phase === 'follow_up' ? 'D' : 'A';
  const seen = new Set<string>();
  const out: ConditionDiagnosis[] = [];
  for (const g of c.groups) {
    const code = CULPRIT_GROUPS[g].code;
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push({
      problem: `Adverse effect of ${CULPRIT_GROUPS[g].label.split(' (')[0].toLowerCase()}`, code: `${code}${ch}`, why: 'Suspected culprit drug',
      goal: L('Never give this drug again; it is recorded as an allergy', 'Suspected culprit drug', 'urgent'),
    });
  }
  return out;
}

/**
 * Stop the drug, record the allergy, warn about the family of drugs, give
 * the alert card and report the reaction. `severe`: SJS/TEN, DRESS or
 * anaphylaxis — every new drug of the last 8 weeks stops, not only the main
 * suspect.
 */
export function culpritPlan(ctx: PlanContext, moduleId: string, severe: boolean, phase: ReviewPhase = 'wound_review'): PlanContribution | null {
  if (ctx.phase !== phase) return null;
  const a = ctx.answers;
  const f = f0(moduleId);
  const c = readCulprit(a, moduleId);
  const why = (t: string) => `${t} (${DRUG_REACTION_BASIS})`;
  const name = c.name ?? (c.groups.length === 1 && c.groups[0] !== 'unknown' ? CULPRIT_GROUPS[c.groups[0]].label : null);
  const treat: RuleLine[] = [];
  const goals: RuleLine[] = [];
  if (!answered(a, f('culprit_group')) && !c.name) {
    goals.push(L('List every medicine, injection, herbal and traditional remedy taken in the last 8 weeks (ask the family and check the drug chart): the culprit must be found and stopped', 'Culprit drug not recorded', 'urgent'));
  }
  if (severe) {
    treat.push(L('Stop every medicine started in the last 8 weeks, and every herbal or traditional remedy, now; keep only medicines that are essential and long established, after a senior review', why('Severe drug reaction'), 'urgent'));
  } else if (c.status === 'still_taking') {
    treat.push(L(`Stop ${name ?? 'the suspect drug'} now; choose an alternative from a different drug family if the treatment is still needed`, why('Suspect drug still being taken'), 'urgent'));
  }
  if (c.status === 'still_taking' && severe && name) treat.push(L(`${name} is still being taken: stop it now`, why('Suspect drug still being taken'), 'urgent'));
  const families = [...new Set(c.groups.map(g => CROSS_REACTION[g]).filter((x): x is string => !!x))];
  const general = [
    G('Patient education',
      L(`Record the reaction in the allergy list now: ${name ?? 'the drug (name it when known)'}, the reaction, and the date`, why('Drug allergy documentation'), 'urgent'),
      L('Give an allergy alert card with the drug name and the reaction; tell the patient and family the drug name, and to show the card before any new medicine, including at a chemist or a traditional healer', why('Drug allergy alert card')),
      ...families.map(t => L(`Avoid ${t}`, why('Related drugs can cause the same reaction'), severe ? 'urgent' : undefined)),
      L('Report the reaction to NAFDAC pharmacovigilance (adverse drug reaction form)', why('Pharmacovigilance reporting')),
    ),
  ];
  return { ...(treat.length || goals.length ? { problem: { treatment: treat, goals } } : {}), general, counselling: [
    P('The drug that caused the reaction', `${name ? `The medicine ${name}` : 'A medicine'} probably caused this reaction. Never take it again, and show your allergy card to every nurse, doctor, chemist or traditional healer before any new medicine.`, why('Drug allergy counselling')),
  ] };
}

/** Strongly linked groups: shown in the review's notes and used by ALDEN. */
export const isStrong = (g: CulpritGroup) => CULPRIT_GROUPS[g].notoriety === 'strong';
export const isOneOfGroups = (a: EncounterAnswers, moduleId: string, ...groups: CulpritGroup[]) =>
  groups.some(g => chosen(a, `${moduleId}.culprit_group`).includes(g));
export const stillTaking = (a: EncounterAnswers, moduleId: string) => isOneOf(a, `${moduleId}.culprit_status`, 'still_taking');
