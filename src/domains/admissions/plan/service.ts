/**
 * The admission plan against the database: draft it when a patient is
 * admitted (idempotent: one plan per admission, the id derived from the
 * admission), bring it up to date while it waits, record the admitting
 * doctor's decisions, and approve it. The rules live in ./admissionPlan.ts.
 *
 * Medicines are changed only through the medication service: Stop is a
 * withdrawal ("Stopped on admission review"), Modify is the change-dose path
 * (withdraw "Dose changed", then a new prescription from the prescribe form).
 * Both happen at once, when decided. Every other Stop is taken to the item's
 * own record when the plan is approved (applyApprovedStops; what each one
 * does is in ./stops.ts).
 */
import { v4 as uuidv4, v5 as uuidv5 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import { logAuditEvent } from '../../../services/auditService';
import type { Admission, User } from '../../../types';
import type { ClerkingData } from '../../clinical/clerking/types';
import type { FollowUpData } from '../../clinical/clerking/engine';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf, updateTracked } from '../../clinical/services/clerkingService';
import { deriveImplantRegister } from '../../clinical/stagedCare/implants';
import { DOSE_CHANGED } from '../../medications/withdrawal';
import { lineText } from '../../medications/lines';
import { withdrawMedication } from '../../medications/service';
import { cancelConsumableRequest } from '../../consumables/service';
import { finishInfusion, setFluidTarget } from '../../fluids/service';
import { currentTarget, runningVolume } from '../../fluids/chart';
import { investigationLabService } from '../../../services/investigationLabService';
import {
  AdmissionPlanError, STOPPED_ON_ADMISSION, addOrder, applyDecision, approvePlan, buildDraftPlan, buildReviewItems, decisionFor,
  decisionLines, newReview, refreshReview, removeAddedOrder,
  type AdmissionPlan, type AdmissionReview, type NewOrderInput, type ReviewDecision, type ReviewItem, type ReviewSources,
} from './admissionPlan';
import {
  cancelNote, cancelledLabRequest, consumableStopCheck, discontinueOrder, discontinuedNutritionPlan, fluidTargetStopCheck,
  infusionStopCheck, investigationStopCheck, isInfusionItem, labRequestStopCheck, needsSourceChange, nutritionStopCheck,
  planItemStopCheck, stopReason, withEffects,
} from './stops';

/** Fixed namespace: the plan id is uuidv5(admission id), the same on every device. */
const PLAN_NAMESPACE = '6f1d3b52-8a4e-4c55-9c1e-2a7d0b9e4f31';
export const admissionPlanId = (admissionId: string) => uuidv5(`admission-plan:${admissionId}`, PLAN_NAMESPACE);

const asRecord = (r: unknown) => r as Record<string, unknown>;
const nameOfUser = (u: Pick<User, 'firstName' | 'lastName'>) => `${u.firstName || ''} ${u.lastName || ''}`.trim();

/** Only doctors decide and approve (the roles that sign clerkings); everyone else may view. */
export const canReviewAdmissionPlan = (user?: Pick<User, 'id' | 'role'> | null) => canSign(user ? { id: user.id, role: user.role } : null);

function assertDoctor(user: User) {
  if (!canReviewAdmissionPlan(user)) throw new AdmissionPlanError('Only a doctor can review and approve the admission plan.');
}

/** Everything current about the patient, read from Dexie. */
export async function gatherSources(admission: Pick<Admission, 'id' | 'patientId' | 'admissionNumber' | 'admissionDate'> & Partial<Pick<Admission, 'allergies'>>): Promise<ReviewSources> {
  const pid = admission.patientId;
  const [
    patient, prescriptions, adverseEvents, problems, planItems, labRequests, investigations, treatmentPlans,
    fluidEntries, consumableRequests, clerkingPlans, nutritionPlans, npwtSessions, encounters, surgeries, implantRecords, users,
  ] = await Promise.all([
    db.patients.get(pid),
    db.prescriptions.where('patientId').equals(pid).toArray(),
    db.adverseEvents.where('patientId').equals(pid).toArray(),
    db.clinicalProblems.where('patientId').equals(pid).toArray(),
    db.clinicalPlanItems.where('patientId').equals(pid).toArray(),
    db.labRequests.where('patientId').equals(pid).toArray(),
    db.investigations.where('patientId').equals(pid).toArray(),
    db.treatmentPlans.where('patientId').equals(pid).toArray(),
    db.fluidBalanceEntries.where('patientId').equals(pid).toArray(),
    db.consumableRequests.where('patientId').equals(pid).toArray(),
    db.clerkingPlans.where('patientId').equals(pid).toArray(),
    db.nutritionPlans.where('patientId').equals(pid).toArray(),
    db.npwtSessions.where('patientId').equals(pid).toArray(),
    db.clinicalEncounters.where('patientId').equals(pid).toArray(),
    db.surgeries.where('patientId').equals(pid).toArray(),
    db.patientImplants.where('patientId').equals(pid).toArray(),
    db.users.toArray(),
  ]);
  const clerkings = encounters
    .filter(e => e.clerking && e.clerking.status !== 'entered_in_error')
    .map(e => ({
      encounterId: e.id, at: new Date(e.createdAt).toISOString(),
      complaints: e.clerking!.kind === 'initial' ? (e.clerking!.data as ClerkingData).complaints ?? [] : (e.clerking!.data as FollowUpData).newComplaints ?? [],
    }));
  const names = new Map(users.map(u => [u.id, nameOfUser(u)]));
  return {
    patient: patient ?? null, admission, prescriptions, adverseEvents, problems, planItems, labRequests, investigations,
    treatmentPlans, fluidEntries, consumableRequests, clerkingPlans, nutritionPlans, npwtSessions,
    implants: deriveImplantRegister({ clerkings, surgeries, records: implantRecords }),
    nameOf: id => names.get(id) || undefined,
  };
}

async function save(plan: AdmissionPlan): Promise<AdmissionPlan> {
  await db.treatmentPlans.put(plan);
  await syncRecord('treatmentPlans', asRecord(plan));
  return plan;
}

async function load(planId: string): Promise<AdmissionPlan> {
  const plan = await db.treatmentPlans.get(planId);
  if (!plan?.admissionReview) throw new AdmissionPlanError('The admission plan was not found.');
  return plan as AdmissionPlan;
}

/**
 * Draft the admission plan for an admission, once. Returns the existing plan
 * when there is one (this device, or synced from another), so running it
 * again never duplicates.
 */
export async function ensureAdmissionPlan(
  admission: Admission,
  by?: Pick<User, 'id'> | null,
  now: Date = new Date(),
): Promise<{ plan: AdmissionPlan; created: boolean }> {
  const id = admissionPlanId(admission.id);
  const existing = await db.treatmentPlans.get(id);
  if (existing?.admissionReview) return { plan: existing as AdmissionPlan, created: false };
  const other = (await db.treatmentPlans.where('relatedEntityId').equals(admission.id).toArray()).find(p => p.admissionReview);
  if (other) return { plan: other as AdmissionPlan, created: false };

  const sources = await gatherSources(admission);
  const createdBy = by?.id || admission.admittedBy || 'system';
  const review = newReview(sources, now, createdBy);
  const draft = buildDraftPlan({ id, admission, review, createdBy, now });

  // Check and write in one transaction: two tabs admitting at once still make one plan.
  const created = await db.transaction('rw', db.treatmentPlans, async () => {
    if (await db.treatmentPlans.get(id)) return false;
    await db.treatmentPlans.add(draft);
    return true;
  });
  if (!created) return { plan: (await db.treatmentPlans.get(id)) as AdmissionPlan, created: false };
  await syncRecord('treatmentPlans', asRecord(draft));
  void logAuditEvent(createdBy, 'create', 'treatment_plans', id, {
    newValue: { admissionPlan: true, admissionId: admission.id, items: review.items.length },
  });
  return { plan: draft, created: true };
}

/** Bring a pending plan up to date with the patient's records (new prescriptions, results arrived). */
export async function refreshAdmissionPlan(planId: string, now: Date = new Date()): Promise<AdmissionPlan | null> {
  const plan = await db.treatmentPlans.get(planId);
  if (!plan?.admissionReview || plan.admissionReview.state !== 'pending_review') return (plan as AdmissionPlan) ?? null;
  const admission = await db.admissions.get(plan.admissionReview.admissionId);
  if (!admission) return plan as AdmissionPlan;
  const fresh = buildReviewItems(await gatherSources(admission), now);
  const next = refreshReview(plan.admissionReview, fresh);
  if (next === plan.admissionReview) return plan as AdmissionPlan;
  return save({ ...(plan as AdmissionPlan), admissionReview: next, updatedAt: now });
}

function stamp(review: AdmissionReview, user: User, now: Date): AdmissionReview {
  return { ...review, lastSavedAt: now.toISOString(), lastSavedByName: nameOfUser(user) || undefined };
}

async function writeDecision(planId: string, d: Omit<ReviewDecision, 'at' | 'byId' | 'byName'>, user: User, now = new Date()): Promise<AdmissionPlan> {
  const plan = await load(planId);
  const review = stamp(applyDecision(plan.admissionReview, { ...d, at: now.toISOString(), byId: user.id, byName: nameOfUser(user) || undefined }), user, now);
  const next = await save({ ...plan, admissionReview: review, updatedAt: now });
  void logAuditEvent(user.id, 'update', 'treatment_plans', planId, { newValue: { admissionPlanDecision: d.decision, item: d.itemId, effect: d.effect } });
  return next;
}

/** Continue / Modify / Stop for anything that is not a running prescription line (saved at once). */
export async function decideItem(planId: string, item: ReviewItem, decision: ReviewDecision['decision'], user: User, opts: { newText?: string; note?: string } = {}): Promise<AdmissionPlan> {
  assertDoctor(user);
  if (item.source === 'prescription' && decision !== 'continue') {
    throw new AdmissionPlanError('Stop or change a medicine through the medication chart (Stop / Modify on the medicine).');
  }
  return writeDecision(planId, { itemId: item.id, decision, newText: opts.newText, note: opts.note }, user);
}

const lineRefOf = (item: ReviewItem) => {
  if (item.source !== 'prescription' || !item.ref?.lineRef) throw new AdmissionPlanError('Not a prescription line.');
  return { prescriptionId: item.ref.id, lineRef: item.ref.lineRef };
};

/** Stop a medicine: withdrawn on the chart (reason "Stopped on admission review"), then the decision. */
export async function stopMedicine(planId: string, item: ReviewItem, note: string | undefined, user: User): Promise<AdmissionPlan> {
  assertDoctor(user);
  const plan = await load(planId);
  const prev = decisionFor(plan.admissionReview, item.id);
  if (prev?.effect) throw new AdmissionPlanError(`${item.title} was already changed on the chart (${prev.effect}).`);
  const { prescriptionId, lineRef } = lineRefOf(item);
  const reason = [STOPPED_ON_ADMISSION, (note || '').trim()].filter(Boolean).join(': ');
  await withdrawMedication(prescriptionId, lineRef, reason, user);
  return writeDecision(planId, { itemId: item.id, decision: 'stop', note, effect: 'Withdrawn on the medication chart' }, user);
}

/**
 * Change a dose, step 1 (the existing change-dose path): the line is
 * withdrawn "Dose changed"; the caller then opens the prescribe form,
 * prefilled. Returns when it started, for step 2.
 */
export async function beginDoseChange(planId: string, item: ReviewItem, user: User): Promise<string> {
  assertDoctor(user);
  const plan = await load(planId);
  const prev = decisionFor(plan.admissionReview, item.id);
  if (prev?.effect) throw new AdmissionPlanError(`${item.title} was already changed on the chart (${prev.effect}).`);
  const { prescriptionId, lineRef } = lineRefOf(item);
  const since = new Date().toISOString();
  await withdrawMedication(prescriptionId, lineRef, `${DOSE_CHANGED}: on admission review`, user);
  return since;
}

/**
 * Change a dose, step 2: the new prescription written from the prescribe
 * form (or none, when the form was closed: the medicine stays withdrawn and
 * the decision says so).
 */
export async function finishDoseChange(planId: string, item: ReviewItem, since: string, user: User): Promise<AdmissionPlan> {
  const plan = await load(planId);
  const newRx = (await db.prescriptions.where('patientId').equals(plan.patientId).toArray())
    .filter(p => new Date(p.prescribedAt).toISOString() >= since && p.prescribedBy === user.id)
    .sort((a, b) => new Date(b.prescribedAt).getTime() - new Date(a.prescribedAt).getTime())[0];
  if (!newRx) {
    return writeDecision(planId, {
      itemId: item.id, decision: 'stop', note: 'Dose change begun; the new dose was not prescribed',
      effect: `Withdrawn on the medication chart (${DOSE_CHANGED})`,
    }, user);
  }
  return writeDecision(planId, {
    itemId: item.id, decision: 'modify', newText: newRx.medications.map(m => lineText(m)).join('; '),
    effect: `${DOSE_CHANGED}: old line withdrawn, new prescription written`, newPrescriptionId: newRx.id,
  }, user);
}

/** A planned medicine (clerking plan / plan order) prescribed from the review: Continue, with the new prescription. */
export async function recordPrescribed(planId: string, item: ReviewItem, since: string, user: User): Promise<AdmissionPlan | null> {
  const plan = await load(planId);
  const newRx = (await db.prescriptions.where('patientId').equals(plan.patientId).toArray())
    .filter(p => new Date(p.prescribedAt).toISOString() >= since && p.prescribedBy === user.id)
    .sort((a, b) => new Date(b.prescribedAt).getTime() - new Date(a.prescribedAt).getTime())[0];
  if (!newRx) return null;
  return writeDecision(planId, {
    itemId: item.id, decision: 'continue', effect: `Prescribed: ${newRx.medications.map(m => lineText(m)).join('; ')}`, newPrescriptionId: newRx.id,
  }, user);
}

export async function addReviewOrder(planId: string, input: NewOrderInput, user: User): Promise<AdmissionPlan> {
  assertDoctor(user);
  const plan = await load(planId);
  const now = new Date();
  const review = stamp(addOrder(plan.admissionReview, input, { id: user.id, name: nameOfUser(user) || undefined }, now, uuidv4), user, now);
  return save({ ...plan, admissionReview: review, updatedAt: now });
}

export async function removeReviewOrder(planId: string, itemId: string, user: User): Promise<AdmissionPlan> {
  assertDoctor(user);
  const plan = await load(planId);
  const now = new Date();
  return save({ ...plan, admissionReview: stamp(removeAddedOrder(plan.admissionReview, itemId), user, now), updatedAt: now });
}

/** "Save and finish later": the decisions are already saved; this stamps who saved and when. */
export async function saveProgress(planId: string, user: User): Promise<AdmissionPlan> {
  assertDoctor(user);
  const plan = await load(planId);
  const now = new Date();
  return save({ ...plan, admissionReview: stamp(plan.admissionReview, user, now), updatedAt: now });
}

/**
 * Take one approved stop (or a modified order of another plan) to the item's
 * own record, through that domain's own path, and say what happened. Each
 * step first checks the record: anything already cancelled, resulted,
 * dispensed or ended is left alone (./stops.ts), so it never cancels twice.
 */
async function applyToSource(patientId: string, item: ReviewItem, d: ReviewDecision, user: User, now: Date): Promise<string> {
  const byName = nameOfUser(user) || undefined;
  const reason = stopReason(d.note);
  const note = cancelNote(reason, byName, now, item.source === 'treatment_plan' || item.source === 'nutrition' ? 'Discontinued' : 'Cancelled');
  const id = item.ref!.id;
  switch (item.source) {
    case 'treatment_plan': {
      const src = await db.treatmentPlans.get(id);
      const modified = d.decision === 'modify';
      const next = src && discontinueOrder(src, item.ref!.orderId!, modified ? cancelNote('Replaced by the admission plan', byName, now, 'Discontinued') : note, now);
      if (!next) return `Already discontinued in its treatment plan`;
      await db.treatmentPlans.put(next);
      await syncRecord('treatmentPlans', asRecord(next));
      return modified ? `The old order in "${src!.title}" is discontinued (this plan carries the new wording)` : `Discontinued in the treatment plan "${src!.title}"`;
    }
    case 'plan_item': {
      const skip = planItemStopCheck(await db.clinicalPlanItems.get(id));
      if (skip) return skip;
      await updateTracked('plan', id, 'stopped', reason, user);
      return 'Clerking item marked stopped';
    }
    case 'lab_request': {
      const r = await db.labRequests.get(id);
      const skip = labRequestStopCheck(r);
      if (skip) return skip;
      const next = cancelledLabRequest(r!, now);
      await db.labRequests.put(next);
      await syncRecord('labRequests', asRecord(next));
      void logAuditEvent(user.id, 'status_change', 'lab_requests', id, { oldValue: { status: r!.status }, newValue: { status: 'cancelled', reason, by: byName } });
      return 'Lab request cancelled';
    }
    case 'investigation': {
      const skip = investigationStopCheck(await db.investigations.get(id));
      if (skip) return skip;
      await investigationLabService.updateStatus(id, 'cancelled', user.id, byName, note);
      void logAuditEvent(user.id, 'status_change', 'investigations', id, { newValue: { status: 'cancelled', reason, by: byName } });
      return 'Investigation request cancelled';
    }
    case 'consumables': {
      const skip = consumableStopCheck(await db.consumableRequests.get(id));
      if (skip) return skip;
      await cancelConsumableRequest(id, reason, user);
      return 'Consumables request cancelled';
    }
    case 'nutrition': {
      const p = await db.nutritionPlans.get(id);
      const skip = nutritionStopCheck(p);
      if (skip) return skip;
      const next = discontinuedNutritionPlan(p!, note, now);
      await db.nutritionPlans.put(next);
      await syncRecord('nutritionPlans', asRecord(next));
      void logAuditEvent(user.id, 'status_change', 'nutrition_plans', id, { oldValue: { status: p!.status }, newValue: { status: 'discontinued', reason, by: byName } });
      return 'Nutrition plan discontinued';
    }
    case 'fluids': {
      if (isInfusionItem(item)) {
        const e = await db.fluidBalanceEntries.get(id);
        const skip = infusionStopCheck(e);
        if (skip) return skip;
        const given = Math.round(runningVolume(e!, now));
        await finishInfusion(id, 'stopped', given, now.toISOString(), cancelNote(reason, byName, now, 'Stopped'));
        return `Infusion stopped on the fluid chart (${given} mL given)`;
      }
      const entries = await db.fluidBalanceEntries.where('patientId').equals(patientId).toArray();
      const target = entries.find(e => e.id === id);
      const skip = fluidTargetStopCheck(id, currentTarget(entries));
      if (skip) return skip;
      await setFluidTarget({ patientId, hospitalId: target?.hospitalId, admissionId: target?.admissionId, kind: 'cleared', reason }, user);
      return 'Fluid target cleared on the fluid chart';
    }
    default:
      return 'Recorded on the admission plan only';
  }
}

/**
 * The approved plan's stops taken to their records (and a modified order of
 * another plan discontinued there). Safe to run again: decisions that already
 * have an effect are skipped and records already cancelled are left alone.
 * Medicines were changed on the chart when decided.
 */
export async function applyApprovedStops(planId: string, user: User, now: Date = new Date()): Promise<{ plan: AdmissionPlan; sourceErrors: string[] }> {
  assertDoctor(user);
  const plan = await load(planId);
  const review = plan.admissionReview;
  if (review.state !== 'approved') throw new AdmissionPlanError('Approve the admission plan first.');
  const effects: Record<string, string> = {};
  const sourceErrors: string[] = [];
  for (const item of review.items) {
    const d = decisionFor(review, item.id);
    if (!d || !needsSourceChange(item, d)) continue;
    try {
      effects[item.id] = await applyToSource(plan.patientId, item, d, user, now);
    } catch (e) {
      sourceErrors.push(`${item.title}: ${e instanceof Error ? e.message : 'could not be updated'}`);
    }
  }
  if (!Object.keys(effects).length) return { plan, sourceErrors };
  const next = await save(withEffects(plan, effects, now));
  void logAuditEvent(user.id, 'update', 'treatment_plans', planId, { newValue: { admissionPlanStops: effects } });
  return { plan: next, sourceErrors };
}

/**
 * Approve: every item decided. The plan becomes active with the approved
 * orders; then every Stop reaches its own record (applyApprovedStops): lab
 * requests, investigations and consumable requests cancelled, a running
 * infusion stopped, a fluid target cleared, a nutrition plan discontinued, an
 * order of another treatment plan discontinued, an accepted clerking item
 * marked stopped. NPWT, staged-care pathways and clerking-plan lines are
 * recorded on the plan only (no stop status in those records). Approving a
 * plan that is already approved (another tab) only re-applies the stops.
 */
export async function approveAdmissionPlan(planId: string, user: User): Promise<{ plan: AdmissionPlan; sourceErrors: string[] }> {
  assertDoctor(user);
  const plan = await load(planId);
  if (plan.admissionReview.state === 'approved') return applyApprovedStops(planId, user);
  const now = new Date();
  const actor = actorOf(user);
  const approved = approvePlan(plan, { id: user.id, name: actor.name, role: String(user.role) }, now, uuidv4);
  await save(approved);
  void logAuditEvent(user.id, 'approve', 'treatment_plans', planId, { newValue: { admissionPlan: true, decisions: decisionLines(approved.admissionReview) } });
  return applyApprovedStops(planId, user, now);
}
