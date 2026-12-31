/**
 * A new prescription from the patient's Medications tab. Pure.
 *
 *   draftProblems     what a line still needs (drug, dose, frequency, route, duration)
 *   prescribeSafety   the MDT safety checks (reconcile.checkSafety: interactions,
 *                     class duplication, allergies with cross-reactivity, confirmed
 *                     reactions, kidney / liver, children's weight-based doses) over
 *                     the medicines already running plus the new lines, keeping
 *                     only the flags about a new line; and the SAME medicine
 *                     already running or entered twice (a major flag)
 *   buildPrescription the Prescription row (status pending: the pharmacy
 *                     dispenses it), with the acknowledged flags written into
 *                     its notes, and each overridden warning on its line
 *                     (safetyOverrides: the reason, who, when)
 * Only doctors prescribe (canSign). A warning is never an outright refusal:
 * major / contraindicated flags and any allergy or reaction flag need a typed
 * reason (needsOverride, MIN_REASON characters), tracked to the prescriber.
 */
import type { Medication, MedicationRoute, Prescription, SafetyOverride } from '../../types';
import { calculateQuantity } from '../../data/prescribingCatalogue';
import { canSign, type Actor } from '../clinical/clerking/lifecycle';
import { checkSafety, MUST_ACKNOWLEDGE, sortFlags, type CheckLine } from '../mdt/reconcile';
import { resolveDrug } from '../mdt/drugLexicon';
import type { Harmonisation, SafetyFlag } from '../mdt/records';
import { lineText, normName, type RxLine } from './lines';
import { DOSE_CHANGED, lineRefOfMed } from './withdrawal';

export const canPrescribe = (u?: Actor | null) => canSign(u);

export interface DraftLine {
  id: string;
  category: string;
  name: string;
  genericName?: string;
  dosage: string;
  frequency: string;
  route: MedicationRoute;
  duration: string;
  quantity: number;
  /** The quantity was typed (not recalculated when frequency / duration change). */
  quantityEdited?: boolean;
  instructions?: string;
  /** Fields the prescriber typed in: a dose suggestion does not overwrite them (medications/autofill.ts). Not saved. */
  touched?: Array<'dosage' | 'frequency' | 'duration' | 'instructions' | 'route'>;
}

export const emptyDraft = (id: string, category = ''): DraftLine => ({
  id, category, name: '', dosage: '', frequency: '', route: 'oral', duration: '', quantity: 0, instructions: '',
});

/** The quantity for a frequency and duration (doses a day x days), or the typed one. */
export function draftQuantity(d: Pick<DraftLine, 'frequency' | 'duration' | 'quantity' | 'quantityEdited'>): number {
  if (d.quantityEdited) return d.quantity;
  const q = calculateQuantity(d.frequency || '', d.duration || '');
  return q > 0 ? q : d.quantity;
}

export function draftProblems(lines: DraftLine[]): string[] {
  const out: string[] = [];
  if (!lines.length) out.push('Add at least one medicine');
  lines.forEach((l, n) => {
    const who = l.name.trim() || `Medicine ${n + 1}`;
    if (!l.name.trim()) out.push(`Medicine ${n + 1}: choose the drug`);
    if (!l.dosage.trim()) out.push(`${who}: enter the dose`);
    if (!l.frequency.trim()) out.push(`${who}: enter how often`);
    if (!l.route) out.push(`${who}: choose the route`);
    if (!l.duration.trim()) out.push(`${who}: enter the duration`);
  });
  return out;
}

const keyOf = (name: string) => { const r = resolveDrug(name); return r.known ? r.key : `name:${normName(name)}`; };
const NEW = (d: DraftLine) => `new:${d.id}`;
const CUR = (l: RxLine) => `cur:${l.key}`;

/**
 * Safety flags for the new lines against the medicines already running.
 * `basis` is loadMedContext's (allergies, weight, age, eGFR, liver, confirmed reactions).
 */
export function prescribeSafety(drafts: DraftLine[], active: RxLine[], basis: Harmonisation['basis']): SafetyFlag[] {
  const named = drafts.filter(d => d.name.trim());
  if (!named.length) return [];
  const lines: CheckLine[] = [
    ...active.map((l): CheckLine => ({ id: CUR(l), action: 'continue', drug: l.med.name || l.med.genericName || '', dose: l.med.dosage, route: l.med.route, frequency: l.med.frequency })),
    ...named.map((d): CheckLine => ({ id: NEW(d), action: 'start', drug: d.name, dose: d.dosage, route: d.route, frequency: d.frequency })),
  ];
  const newIds = new Set(named.map(NEW));
  const flags = checkSafety(lines, basis).filter(f => f.lineIds.some(id => newIds.has(id)));

  // The same medicine already running, or entered twice on this prescription.
  for (const d of named) {
    const k = keyOf(d.name);
    for (const l of active) {
      if (keyOf(l.med.name || l.med.genericName || '') !== k) continue;
      flags.push({
        id: `duplicate_drug:${NEW(d)}:${CUR(l)}`, kind: 'duplicate_drug', severity: 'major', lineIds: [NEW(d), CUR(l)], newWithMdt: true,
        message: `${d.name} is already prescribed: ${lineText(l.med)} since ${l.startedAt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}.`,
        action: 'Withdraw the running prescription first (Change dose does both), or give the reason for giving both.',
      });
    }
  }
  for (let i = 0; i < named.length; i++) for (let j = i + 1; j < named.length; j++) {
    if (keyOf(named[i].name) !== keyOf(named[j].name)) continue;
    flags.push({
      id: `duplicate_drug:${NEW(named[i])}:${NEW(named[j])}`, kind: 'duplicate_drug', severity: 'major', lineIds: [NEW(named[i]), NEW(named[j])], newWithMdt: true,
      message: `${named[i].name} is entered twice on this prescription.`, action: 'Remove one line, or give the reason for keeping both.',
    });
  }
  return sortFlags(flags);
}

export const MUST_ACK = MUST_ACKNOWLEDGE;
export const mustAcknowledge = (flags: SafetyFlag[]) => flags.filter(MUST_ACKNOWLEDGE);

/**
 * A warning that is never an outright refusal but needs the prescriber's TYPED
 * reason (a tick is not enough): any major / contraindicated flag, and any
 * allergy or drug-reaction flag whatever its severity. Owner rule 2026-11-30.
 */
export const needsOverride = (f: SafetyFlag) => MUST_ACKNOWLEDGE(f) || f.kind === 'allergy' || f.kind === 'adverse_reaction'
  // A medicine against the latest results (owner 30 Dec 2026): any warning needs the one-line reason; a missing result is information only.
  || (f.kind === 'lab_result' && f.severity !== 'info')
  // An antimicrobial combination (owner 30 Dec 2026): red or amber, continuing needs the one-line reason.
  || (!!f.abxCombo && f.severity !== 'info');
export const MIN_REASON = 10;
export const reasonOk = (r?: string) => (r || '').trim().length >= MIN_REASON;

/** Flags still waiting for a reason. */
export const missingReasons = (flags: SafetyFlag[], reasons: Record<string, string>) => flags.filter(needsOverride).filter(f => !reasonOk(reasons[f.id]));

/** @deprecated kept for the tick-only callers: flags that still need a tick. */
export const unacknowledged = (flags: SafetyFlag[], acknowledged: string[]) => mustAcknowledge(flags).filter(f => !acknowledged.includes(f.id));

const OVERRIDE_KIND = (f: SafetyFlag) => (f.kind === 'adverse_reaction' ? 'reaction' : f.kind);

/** The override records for one line (new:<draftId>) from the flags and the reasons typed. */
export function overridesFor(lineId: string, flags: SafetyFlag[], reasons: Record<string, string>, by: Actor, now: Date): SafetyOverride[] {
  return flags.filter(needsOverride).filter(f => f.lineIds.includes(lineId) && reasonOk(reasons[f.id])).map(f => ({
    flagId: f.id, kind: OVERRIDE_KIND(f), severity: f.severity, message: f.message, reason: reasons[f.id].trim(),
    byId: by.id, ...(by.name ? { byName: by.name } : {}), ...(by.role ? { byRole: String(by.role) } : {}), at: now.toISOString(),
  }));
}

/** The override kind of a result warning a doctor continued through on the medication chart (not at prescribing). */
export const RESULT_CONTINUED = 'lab_result_continued';

/** "Prescribed despite: Allergy recorded to penicillin — reason — Dr A, 30 Nov 2026". */
export function overrideText(o: SafetyOverride): string {
  const d = new Date(o.at);
  const when = Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  return `${o.kind === RESULT_CONTINUED ? 'Continued despite' : 'Prescribed despite'}: ${o.message} — "${o.reason}" — ${[o.byName, when].filter(Boolean).join(', ')}`;
}

export interface BuildInput {
  drafts: DraftLine[];
  patientId: string;
  hospitalId: string;
  encounterId?: string;
  prescriber: Actor;
  flags: SafetyFlag[];
  /** The typed reason for each overridden flag (flag id → reason). */
  reasons: Record<string, string>;
  notes?: string;
  /** A dose change or a switch to another medicine: the line it replaces. */
  replaces?: Replaces;
  now: Date;
  newId: () => string;
}

/**
 * The line a new prescription replaces. With prescriptionId + lineRef the old
 * line is withdrawn when the new prescription is saved (never before, so
 * cancelling the change never loses the medicine).
 */
export interface Replaces {
  name: string;
  text: string;
  /** 'dose': same medicine, new dose / frequency / duration; 'switch': another medicine. */
  kind?: 'dose' | 'switch';
  prescriptionId?: string;
  lineRef?: string;
}

export const MEDICINE_CHANGED = 'Changed to another medicine';

/** The withdrawal reason written on the replaced line. */
export function replacedReason(r: Pick<Replaces, 'kind'>, medications: Pick<Medication, 'name' | 'dosage' | 'frequency'>[]): string {
  const now = medications.map(m => [m.name, m.dosage, m.frequency].map(s => (s || '').trim()).filter(Boolean).join(' ')).filter(Boolean).join(', ');
  return r.kind === 'switch' ? `${MEDICINE_CHANGED}: ${now}` : `${DOSE_CHANGED}: now ${now}`;
}

export class PrescribeError extends Error {}

export function buildPrescription(i: BuildInput): Prescription {
  if (!canPrescribe(i.prescriber)) throw new PrescribeError('Only a doctor can prescribe.');
  const problems = draftProblems(i.drafts);
  if (problems.length) throw new PrescribeError(problems[0]);
  const missing = missingReasons(i.flags, i.reasons);
  if (missing.length) throw new PrescribeError(`Type the reason for prescribing despite: ${missing[0].message}`);
  const medications: Medication[] = i.drafts.map(d => {
    const safetyOverrides = overridesFor(NEW(d), i.flags, i.reasons, i.prescriber, i.now);
    return {
      id: d.id,
      name: d.name.trim(),
      genericName: d.genericName?.trim() || undefined,
      dosage: d.dosage.trim(),
      frequency: d.frequency.trim(),
      route: d.route,
      duration: d.duration.trim(),
      quantity: Math.max(0, Math.round(draftQuantity(d) || 0)),
      instructions: d.instructions?.trim() || undefined,
      isDispensed: false,
      ...(d.category ? { category: d.category } : {}),
      ...(safetyOverrides.length ? { safetyOverrides } : {}),
    };
  });
  const overridden = medications.flatMap(m => (m.safetyOverrides ?? []).map(o => `${m.name}: ${o.message} Reason: ${o.reason}`));
  const notes = [
    (i.notes || '').trim(),
    i.replaces ? `${i.replaces.kind === 'switch' ? MEDICINE_CHANGED : DOSE_CHANGED}: replaces ${i.replaces.text}.` : '',
    overridden.length ? `Prescribed despite safety warnings (${i.prescriber.name || 'the prescriber'}): ${overridden.join(' | ')}` : '',
  ].filter(Boolean).join('\n');
  return {
    id: i.newId(),
    patientId: i.patientId,
    hospitalId: i.hospitalId,
    ...(i.encounterId ? { encounterId: i.encounterId } : {}),
    medications,
    status: 'pending',
    prescribedBy: i.prescriber.id,
    prescribedAt: i.now,
    ...(notes ? { notes } : {}),
  };
}

/**
 * A doctor continues a running medicine despite a result warning (the
 * medication chart): the warning and the typed reason are kept on the line
 * as a SafetyOverride (kind RESULT_CONTINUED), so it is not asked again for
 * the same result. Never a refusal; holding or changing the dose are the
 * chart's own buttons.
 */
export function continueThroughResult(p: Prescription, lineRef: string, flag: SafetyFlag, reason: string, by: Actor, now: Date): Prescription {
  if (!canPrescribe(by)) throw new PrescribeError('Only a doctor can continue a medicine through a result warning.');
  if (!reasonOk(reason)) throw new PrescribeError(`Type the reason to continue (at least ${MIN_REASON} characters).`);
  let found = false;
  const medications = (p.medications ?? []).map(m => {
    if (lineRefOfMed(m) !== lineRef) return m;
    found = true;
    const override: SafetyOverride = {
      flagId: flag.id, kind: RESULT_CONTINUED, severity: flag.severity, message: flag.message, reason: reason.trim(),
      byId: by.id, ...(by.name ? { byName: by.name } : {}), ...(by.role ? { byRole: String(by.role) } : {}), at: now.toISOString(),
    };
    return { ...m, safetyOverrides: [...(m.safetyOverrides ?? []).filter(o => o.flagId !== flag.id), override] };
  });
  if (!found) throw new PrescribeError('That medicine is not on this prescription.');
  return { ...p, medications };
}

/**
 * A doctor records an antibiotic's indication and its stop / review date
 * (antibiotic stewardship, owner 30 Dec 2026). The date is the doctor's: the
 * default by indication is only a suggestion. Kept on the line.
 */
export function setLineReview(p: Prescription, lineRef: string, review: { indication: string; reviewAt: string }, by: Actor, now: Date): Prescription {
  if (!canPrescribe(by)) throw new PrescribeError('Only a doctor can set an antibiotic review date.');
  const at = new Date(review.reviewAt);
  if (!review.indication || Number.isNaN(at.getTime())) throw new PrescribeError('Choose the indication and a review date.');
  let found = false;
  const medications = (p.medications ?? []).map(m => {
    if (lineRefOfMed(m) !== lineRef) return m;
    found = true;
    return { ...m, abxIndication: review.indication, abxReviewAt: at.toISOString(), ...(by.name ? { abxReviewSetByName: by.name } : {}), abxReviewSetAt: now.toISOString() };
  });
  if (!found) throw new PrescribeError('That medicine is not on this prescription.');
  return { ...p, medications };
}

/** A draft prefilled from a running line (Change dose). */
export function draftFromLine(l: RxLine, id: string): DraftLine {
  return {
    id, category: l.med.category || '', name: l.med.name, genericName: l.med.genericName, dosage: l.med.dosage, frequency: l.med.frequency,
    route: l.med.route, duration: l.med.duration, quantity: l.med.quantity || 0, instructions: l.med.instructions || '',
  };
}
