/**
 * Drug reactions shown wherever the patient is prescribed or given a
 * medicine, and the warning whenever the same drug OR A RELATED ONE comes up.
 * Pure.
 *
 *   reactionBanner         under the patient's name: recorded allergies,
 *                          CONFIRMED reactions (red) and REPORTED reactions not
 *                          yet reviewed by a doctor (amber); refuted and
 *                          entered-in-error events are left out
 *   relatedReactionWarnings for one drug: the same medicine, a medicine of the
 *                          same class (another penicillin, another NSAID,
 *                          another sulfonamide, another opioid…), or a
 *                          cross-reactive class (penicillin → cephalosporin
 *                          caution), from the adverse events log and the
 *                          allergy list
 *
 * Owner rule (2026-11-30): a reaction is never an outright refusal. A
 * prescription that matches one needs a typed reason, kept on the line with
 * the prescriber (prescribe.ts, SafetyOverride).
 */
import type { Patient } from '../../types';
import type { AdverseEvent } from '../riskScores/records';
import { AE_SEVERITY_LABEL } from '../riskScores/records';
import { agentOf, effectsText, sameMedicine } from '../riskScores/adverseEvents';
import { resolveDrug, type DrugClass } from '../mdt/drugLexicon';
import { ALLERGY_CLASS_RULES } from '../mdt/safetyRules';

/** Classes whose members stand in for each other in a reaction: a reaction to one is a warning for the rest. */
export const RELATIVE_CLASSES: DrugClass[] = [
  'penicillin', 'cephalosporin', 'carbapenem', 'sulfonamide', 'nsaid', 'opioid', 'quinolone', 'macrolide', 'tetracycline',
  'aminoglycoside', 'nitroimidazole', 'acei', 'arb', 'lmwh', 'glycopeptide', 'lincosamide',
];

/** Cross-reactive classes beyond the class itself (from the MDT allergy rules, plus NSAID → aspirin). */
export function crossReactiveClasses(cls: DrugClass): DrugClass[] {
  const rule = ALLERGY_CLASS_RULES.find(r => r.avoid.includes(cls));
  return [...new Set([...(rule?.crossReact ?? [])].filter(c => c !== cls))];
}

export type Relation = 'same' | 'class' | 'cross';

export interface ReactionAlert {
  key: string;
  /** confirmed: a doctor confirmed it; reported: awaiting a doctor's review; allergy: on the allergy list. */
  source: 'confirmed' | 'reported' | 'allergy';
  /** What it was to. */
  agent: string;
  text: string;
  severity?: string;
  at?: string;
  eventId?: string;
}

const shortDate = (v?: string) => { const d = v ? new Date(v) : null; return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''; };
const LIVE = (e: AdverseEvent) => e.status !== 'refuted' && e.status !== 'entered_in_error';

/** The banner under the patient's name. */
export function reactionBanner(patient: Pick<Patient, 'allergies'> | null | undefined, events: AdverseEvent[] = []): { alerts: ReactionAlert[]; confirmed: number; reported: number; allergies: number } {
  const alerts: ReactionAlert[] = [];
  const seen = new Set<string>();
  for (const a of (patient?.allergies ?? []).map(x => String(x ?? '').trim()).filter(Boolean)) {
    if (/^(nil|none|nkda|nka|no known( drug)? allerg(y|ies)|n\/a|-)$/i.test(a) || seen.has(`a:${a.toLowerCase()}`)) continue;
    seen.add(`a:${a.toLowerCase()}`);
    alerts.push({ key: `allergy:${a.toLowerCase()}`, source: 'allergy', agent: a, text: `Allergy: ${a}` });
  }
  const meds = events.filter(e => e.kind === 'medication' && LIVE(e) && (e.status === 'confirmed' || e.status === 'reported'))
    .sort((a, b) => (a.status === b.status ? b.onsetAt.localeCompare(a.onsetAt) : a.status === 'confirmed' ? -1 : 1));
  for (const e of meds) {
    const agent = agentOf(e);
    const what = effectsText(e) || 'reaction';
    const sev = AE_SEVERITY_LABEL[e.severity]?.toLowerCase();
    alerts.push({
      key: `ae:${e.id}`, source: e.status === 'confirmed' ? 'confirmed' : 'reported', agent, severity: e.severity, at: e.onsetAt, eventId: e.id,
      text: e.status === 'confirmed'
        ? `Reaction: ${agent} — ${what}${sev ? ` (${sev})` : ''}, ${shortDate(e.onsetAt)}`
        : `Reported, awaiting review: ${agent} — ${what}${sev ? ` (${sev})` : ''}, ${shortDate(e.onsetAt)}`,
    });
  }
  return {
    alerts,
    confirmed: alerts.filter(a => a.source === 'confirmed').length,
    reported: alerts.filter(a => a.source === 'reported').length,
    allergies: alerts.filter(a => a.source === 'allergy').length,
  };
}

export interface RelatedWarning {
  key: string;
  drug: string;
  relation: Relation;
  source: ReactionAlert['source'];
  agent: string;
  /** Severe / life-threatening confirmed reaction to the same drug or class, or an allergy to it. */
  serious: boolean;
  text: string;
  eventId?: string;
}

/** How a drug relates to what a reaction / allergy was to (null: unrelated). */
export function relationTo(drug: string, agent: string, agentKey?: string): Relation | null {
  if (!drug.trim() || !agent.trim()) return null;
  const d = resolveDrug(drug);
  const a = agentKey ? { key: agentKey, classes: resolveDrug(agent).classes } : resolveDrug(agent);
  if (sameMedicine({ kind: 'medication', agent, drugKey: agentKey ?? (resolveDrug(agent).known ? resolveDrug(agent).key : undefined) }, drug) || (d.known && d.key === a.key)) return 'same';
  // An allergy written as a class ("penicillin allergy", "NSAIDs", "sulpha").
  const rule = ALLERGY_CLASS_RULES.find(r => r.match.test(agent.toLowerCase()));
  const agentClasses = new Set<DrugClass>([...a.classes, ...(rule?.avoid ?? [])]);
  if (d.classes.some(c => RELATIVE_CLASSES.includes(c) && agentClasses.has(c)) || (rule?.avoidKeys?.includes(d.key))) return 'class';
  const cross = new Set<DrugClass>([...agentClasses].flatMap(c => crossReactiveClasses(c)));
  if (d.classes.some(c => cross.has(c))) return 'cross';
  return null;
}

const RELATION_WORDS: Record<Relation, string> = { same: 'the same medicine', class: 'the same class', cross: 'a cross-reactive class' };

/** Warnings for a drug from the patient's allergies and drug reactions (same drug, same class, cross-reactive class). */
export function relatedReactionWarnings(drug: string, i: { allergies?: string[]; events?: AdverseEvent[] }): RelatedWarning[] {
  const out: RelatedWarning[] = [];
  if (!drug.trim()) return out;
  for (const a of (i.allergies ?? []).map(x => String(x ?? '').trim()).filter(Boolean)) {
    const rel = relationTo(drug, a);
    if (!rel) continue;
    out.push({ key: `allergy:${a.toLowerCase()}`, drug, relation: rel, source: 'allergy', agent: a, serious: rel !== 'cross',
      text: `Allergy recorded: ${a}. ${drug} is ${RELATION_WORDS[rel]}.` });
  }
  for (const e of (i.events ?? []).filter(x => x.kind === 'medication' && LIVE(x) && (x.status === 'confirmed' || x.status === 'reported'))) {
    const agent = agentOf(e);
    const rel = relationTo(drug, agent, e.drugKey);
    if (!rel) continue;
    const severe = e.severity === 'severe' || e.severity === 'life_threatening';
    const sev = AE_SEVERITY_LABEL[e.severity]?.toLowerCase();
    out.push({
      key: `ae:${e.id}`, drug, relation: rel, source: e.status === 'confirmed' ? 'confirmed' : 'reported', agent, eventId: e.id,
      serious: e.status === 'confirmed' && severe && rel !== 'cross',
      text: `${e.status === 'confirmed' ? 'Confirmed' : 'Reported (not yet reviewed)'} ${sev ?? ''} reaction to ${agent} (${effectsText(e) || 'reaction'}, ${shortDate(e.onsetAt)}). ${drug} is ${RELATION_WORDS[rel]}.`.replace(/\s+/g, ' '),
    });
  }
  return out;
}
