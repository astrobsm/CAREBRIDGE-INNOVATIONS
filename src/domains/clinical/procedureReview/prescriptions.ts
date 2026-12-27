/**
 * The review's prescriptions: every plan line that carries a suggested
 * prescription (PlanRx), the reviewer's changes to them, and the medicines
 * the reviewer added from the formulary. Pure.
 *
 * - A suggested prescription is found by a key that survives the plan being
 *   rebuilt as answers change: its formulary drug id and which occurrence of
 *   that drug it is ("ceftriaxone#0"). Plan positions ("g2|1") shift when a
 *   line above appears or goes; drug ids do not. An edit whose line is no
 *   longer in the plan is ignored, and dropped when the review is saved.
 * - An edited line keeps the rule's reason ("why") and says it was edited
 *   by the reviewer and what was suggested, so the consultant sees both.
 * - Added medicines become ordinary plan lines carrying a PlanRx, under one
 *   heading, so approval, "Prescribe", the PDFs and the treatment plan read
 *   them as they read every other line. No second prescribing system.
 */
import type { PlanLine, PlanRx, ScribePlan } from '../scribe/scribePlan';
import { flattenPlan } from '../scribe/planItems';
import type { PatientFacts } from '../clerkingPlan/facts';
import type { BuilderContext } from '../clerkingPlan/manualPlan';
import type { EncounterAnswers } from '../data/encounterModel';
import { FREQUENCY_WORDS, ROUTE_WORDS } from './condition/rx';
import type { AddedRx, PlanEdits, ReviewPatient, RxEdit } from './types';

/** The heading the reviewer's added medicines sit under. */
export const ADDED_RX_HEADING = 'Medicines added at review';

const MORE_FREQUENCY_WORDS: Record<string, string> = {
  mane: 'in the morning', q3h: 'every 3 hours', q4h: 'every 4 hours', alternate_days: 'every other day',
};
export const frequencyWords = (f: string) => FREQUENCY_WORDS[f] ?? MORE_FREQUENCY_WORDS[f] ?? f;
export const routeWords = (r?: string) => (r ? ROUTE_WORDS[r] ?? r : '');

/** "Ceftriaxone 2 g IV once daily for 14 days. Before food" */
export function rxLineText(name: string, rx: Omit<PlanRx, 'drugId'>, form?: string): string {
  const d = rx.duration?.trim();
  return [
    `${name} ${rx.dose.trim()}`,
    rx.route ? ` ${routeWords(rx.route)}` : '',
    form ? ` (${form})` : '',
    ` ${frequencyWords(rx.frequency)}`,
    d ? ` ${/^\d/.test(d) ? 'for ' : ''}${d}` : '',
    rx.instructions?.trim() ? `. ${rx.instructions.trim()}` : '',
  ].join('');
}

/** The drug's name as the line shows it: the text before the dose (rxText writes "<name> <dose> …"). */
export function rxDrugName(l: Pick<PlanLine, 'text' | 'rx'>): string {
  const rx = l.rx;
  if (!rx) return l.text;
  const i = l.text.indexOf(` ${rx.dose} `);
  return i > 0 ? l.text.slice(0, i) : rx.drugId.replace(/_/g, ' ');
}

/** Walk every line of the plan in plan order (the order scribe/planItems uses), replacing each. */
function mapLines(plan: ScribePlan, fn: (l: PlanLine) => PlanLine): ScribePlan {
  return {
    ...plan,
    problems: plan.problems.map(p => ({
      ...p, goals: p.goals.map(fn), investigations: p.investigations.map(fn), treatment: p.treatment.map(fn),
      monitoring: p.monitoring.map(fn), referrals: p.referrals.map(fn),
    })),
    comorbidities: plan.comorbidities.map(c => ({ ...c, actions: c.actions.map(fn) })),
    general: plan.general.map(g => ({ ...g, items: g.items.map(fn) })),
    carriedOver: plan.carriedOver.map(fn),
  };
}

/**
 * Each suggested prescription with its stable key and its plan position key
 * (the key unticking uses, scribe/planItems), in plan order: the same order
 * applyRxEdits walks.
 */
export function rxLines(plan: ScribePlan): { key: string; posKey: string; line: ReturnType<typeof flattenPlan>[number] }[] {
  const seen: Record<string, number> = {};
  return flattenPlan(plan).filter(i => i.rx).map(i => {
    const n = seen[i.rx!.drugId] ?? 0;
    seen[i.rx!.drugId] = n + 1;
    return { key: `${i.rx!.drugId}#${n}`, posKey: i.key, line: i };
  });
}

const sameRx = (rx: PlanRx, e: RxEdit) =>
  rx.dose === e.dose && rx.frequency === e.frequency && (rx.route ?? '') === (e.route ?? '')
  && (rx.duration ?? '') === (e.duration ?? '') && (rx.instructions ?? '') === (e.instructions ?? '');

/** The plan with the reviewer's changes to suggested prescriptions applied. */
export function applyRxEdits(plan: ScribePlan, edits: Record<string, RxEdit> | undefined, by?: string): ScribePlan {
  if (!edits || !Object.keys(edits).length) return plan;
  const seen: Record<string, number> = {};
  return mapLines(plan, l => {
    if (!l.rx) return l;
    const n = seen[l.rx.drugId] ?? 0;
    seen[l.rx.drugId] = n + 1;
    const e = edits[`${l.rx.drugId}#${n}`];
    if (!e || !e.dose.trim() || !e.frequency.trim() || sameRx(l.rx, e)) return l;
    const rx: PlanRx = {
      drugId: l.rx.drugId, dose: e.dose.trim(), frequency: e.frequency.trim(),
      ...(e.route ? { route: e.route } : {}),
      ...(e.duration?.trim() ? { duration: e.duration.trim() } : {}),
      ...(e.instructions?.trim() ? { instructions: e.instructions.trim() } : {}),
    };
    return {
      ...l, rx,
      text: rxLineText(rxDrugName(l), rx),
      why: `${l.why ? `${l.why}. ` : ''}Edited by the reviewer${by ? ` (${by})` : ''}; suggested: ${l.text}`,
      edited: { by, suggested: l.text },
    };
  });
}

/** The reviewer's added medicines as plan lines. */
export function addedRxLines(added: AddedRx[] | undefined, by?: string): PlanLine[] {
  return (added ?? []).filter(a => a.drugId && a.dose.trim() && a.frequency.trim()).map(a => {
    const rx: PlanRx = {
      drugId: a.drugId, dose: a.dose.trim(), frequency: a.frequency.trim(),
      ...(a.route ? { route: a.route } : {}),
      ...(a.duration?.trim() ? { duration: a.duration.trim() } : {}),
      ...(a.instructions?.trim() ? { instructions: a.instructions.trim() } : {}),
    };
    return {
      text: rxLineText(a.name, rx, a.form),
      why: `Added by ${by || 'the reviewer'} at the review${a.cautions?.length ? `. Cautions: ${a.cautions.join(' ')}` : ''}`,
      priority: 'routine' as const,
      rx,
    };
  });
}

/** The edits worth keeping: changes to prescriptions still in the plan. */
export function prunePlanEdits(generated: ScribePlan, edits: PlanEdits | undefined): PlanEdits | undefined {
  if (!edits?.rxEdits) return edits;
  const keys = new Set(rxLines(generated).map(r => r.key));
  const rxEdits = Object.fromEntries(Object.entries(edits.rxEdits).filter(([k]) => keys.has(k)));
  const { rxEdits: _drop, ...rest } = edits;
  return Object.keys(rxEdits).length ? { ...rest, rxEdits } : rest;
}

export type PrescriptionStatus = 'suggested' | 'edited' | 'added' | 'continued';

export interface PrescriptionRow {
  drug: string;
  drugId: string;
  route: string;
  dose: string;
  frequency: string;
  duration: string;
  note: string;
  status: PrescriptionStatus;
  urgent: boolean;
}

/**
 * The final prescriptions of a review's plan (the plan after edits, so after
 * unticked lines were removed, urgent ones declined, prescriptions edited and
 * medicines added): one row each, in plan order. Declined lines are left out;
 * a follow-up's "continue" line is included as continued.
 */
export function finalPrescriptions(plan: ScribePlan): PrescriptionRow[] {
  const rows: PrescriptionRow[] = [];
  const addedHeading = new Set(plan.general.filter(g => g.heading === ADDED_RX_HEADING).flatMap(g => g.items));
  mapLines(plan, l => {
    const rx = l.rx ?? l.continued?.rx;
    if (!rx || l.declined) return l;
    rows.push({
      drug: l.rx ? rxDrugName(l) : rx.drugId.replace(/_/g, ' '),
      drugId: rx.drugId,
      route: routeWords(rx.route),
      dose: rx.dose,
      frequency: frequencyWords(rx.frequency),
      duration: rx.duration ?? '',
      note: rx.instructions ?? '',
      status: !l.rx ? 'continued' : addedHeading.has(l) ? 'added' : l.edited ? 'edited' : 'suggested',
      urgent: l.priority === 'urgent',
    });
    return l;
  });
  return rows;
}

/**
 * What the formulary picker needs to know about the patient, from the
 * review: age, sex, weight, pregnancy, kidneys and allergies. Everything
 * else is left unknown (false); the prescribing safety check reads the record.
 */
export function reviewBuilderContext(patient: ReviewPatient, answers: EncounterAnswers, adultFromYears = 18): BuilderContext {
  const numAt = (re: RegExp) => {
    for (const [k, v] of Object.entries(answers)) {
      if (!re.test(k)) continue;
      const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''));
      if (Number.isFinite(n) && n > 0) return n;
    }
    return null;
  };
  const ageYears = patient.ageMonths != null ? patient.ageMonths / 12 : patient.ageYears;
  const preg = answers['core.pregnancy'];
  const pregnancy: PatientFacts['pregnancy'] = patient.sex !== 'female' ? 'not_applicable'
    : preg === 'pregnant' ? 'confirmed' : preg === 'possible' ? 'possible' : preg === 'not_pregnant' || preg === 'not_applicable' ? 'excluded' : 'unknown';
  const allergies = patient.allergies.map(a => a.toLowerCase());
  const meds = patient.medications.join(' | ').toLowerCase();
  const facts: PatientFacts = {
    ageYears, ageMonths: patient.ageMonths ?? (patient.ageYears != null ? patient.ageYears * 12 : null),
    isChild: ageYears != null && ageYears < adultFromYears,
    isNeonate: patient.ageMonths != null && patient.ageMonths < 1,
    sex: patient.sex, weightKg: numAt(/(^|\.)weight_kg$/), heightCm: numAt(/(^|\.)height_cm$/), pregnancy,
    breastfeeding: false, diabetes: false, sickleCell: false, ckd: false, liverDisease: false, hiv: false, steroids: false,
    immunosuppressed: false, smoker: false, poorIntake: false, malnourished: false, elderly: ageYears != null && ageYears >= 65,
    febrile: false, sepsis: false,
    penicillinAllergy: allergies.some(a => /penicillin|amoxicillin|ampicillin|flucloxacillin|augmentin|co-amoxiclav/.test(a)),
    nsaidAllergy: allergies.some(a => /nsaid|aspirin|ibuprofen|diclofenac/.test(a)),
    anticoagulated: /warfarin|rivaroxaban|apixaban|heparin|enoxaparin|dabigatran/.test(meds),
    thyroidDisease: false, labs: {}, qualitative: {},
  };
  const egfr = numAt(/(^|\.)egfr$/);
  return egfr != null ? { facts, egfr, egfrSource: 'reported', allergies } : { facts, egfr: null, allergies };
}

/**
 * The generated plan with the reviewer's medicine changes (edited
 * prescriptions, added medicines) but before unticked lines are removed:
 * plan positions are unchanged (added medicines go last), so the unticked
 * keys still apply. For views that filter the plan themselves (the handout,
 * the live plan).
 */
export function planWithMedicineEdits(plan: ScribePlan, edits: Pick<PlanEdits, 'rxEdits' | 'addedRx'> | undefined, by?: string): ScribePlan {
  if (!edits) return plan;
  const edited = applyRxEdits(plan, edits.rxEdits, by);
  const added = addedRxLines(edits.addedRx, by);
  return added.length ? { ...edited, general: [...edited.general, { heading: ADDED_RX_HEADING, items: added }] } : edited;
}
