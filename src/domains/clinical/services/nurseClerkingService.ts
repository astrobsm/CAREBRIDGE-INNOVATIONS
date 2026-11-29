/**
 * Nurse's clerking: sending a clerking and its draft plan for a doctor's
 * approval, and the doctor's "Approve clerking and plan" (clerking/
 * nurseClerking.ts has the rules and the labels).
 *
 *   submitForApproval     the author (who cannot sign) sends it: status
 *                         pending_review, the plan lines as they stood are
 *                         kept, NOTHING is tracked, booked or filed.
 *   approveClerkingAndPlan  a doctor approves: the plan is approved (with who
 *                         drafted it and what the doctor changed), results
 *                         already entered are filed to investigations, and
 *                         the clerking is signed, which writes the problems,
 *                         plan items and follow-up reviews exactly as if the
 *                         doctor had signed it themself.
 *   returnClerking        (clerkingService) back to the author with comments.
 *
 * Kept apart from clerkingService because it joins the clerking to the plan
 * service, which itself imports clerkingService.
 */
import { db } from '../../../database';
import { logAuditEvent } from '../../../services/auditService';
import type { User } from '../../../types';
import { assertCanSubmit, ClerkingError } from '../clerking/lifecycle';
import { planChanges, type PlanChanges, type SectionDecision, type SentPlanLine } from '../clerking/nurseClerking';
import type { ClerkingPlanRecord } from '../clerkingPlan/records';
import { approvePlan, finalLinesOf, latestApproval, saveResultsToInvestigations } from '../clerkingPlan/service';
import { actorOf, submitClerking, type ClerkedEncounter } from './clerkingService';

const sentLines = (r: ClerkingPlanRecord): SentPlanLine[] => finalLinesOf(r).map(l => ({ id: l.id, text: l.text }));
const signature = (lines: SentPlanLine[]) => lines.map(l => `${l.id}:${l.text}`).sort().join('|');

/** The plan built in this encounter: the given one, else the newest linked to it. */
export async function planForEncounter(encounterId: string, planId?: string | null): Promise<ClerkingPlanRecord | undefined> {
  if (planId) {
    const r = await db.clerkingPlans.get(planId);
    if (r) return r;
  }
  const rows = await db.clerkingPlans.where('encounterId').equals(encounterId).toArray().catch(() => [] as ClerkingPlanRecord[]);
  return rows.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
}

/** Send a clerking (and its draft plan) for a doctor's approval. Nothing is actioned. */
export async function submitForApproval(id: string, version: number | undefined, user: User, planId?: string | null): Promise<ClerkedEncounter> {
  const plan = await planForEncounter(id, planId);
  return submitClerking(id, version, user, false, plan ? { plan: { id: plan.id, lines: sentLines(plan) } } : {});
}

export interface ApproveInput {
  planId?: string | null;
  /** The doctor's decision on each step of the form. */
  sections?: Record<string, SectionDecision>;
}

/**
 * Approve a clerking sent for approval, and its plan. Doctors (SIGN_ROLES)
 * only. A rejected section stops it: that is a return to the author.
 */
export async function approveClerkingAndPlan(id: string, version: number | undefined, user: User, input: ApproveInput = {}): Promise<{ encounter: ClerkedEncounter; plan?: ClerkingPlanRecord }> {
  const actor = actorOf(user);
  const existing = await db.clinicalEncounters.get(id);
  // Checked before the plan is touched, so a refused approval changes nothing.
  assertCanSubmit(existing, version, actor, true);
  const c = existing!.clerking!;
  if (c.status !== 'pending_review') throw new ClerkingError('Only a clerking sent for approval can be approved', 409);
  const rejected = Object.entries(input.sections ?? {}).filter(([, d]) => d === 'rejected').map(([s]) => s);
  if (rejected.length) throw new ClerkingError(`Rejected: ${rejected.join(', ')}. Return the clerking to the author with your comments instead.`, 400);

  let plan = await planForEncounter(id, input.planId ?? c.review?.submitted?.planId);
  let changes: PlanChanges | undefined;
  if (plan) {
    const lines = sentLines(plan);
    changes = planChanges(c.review?.submitted?.planLines, lines);
    const approved = latestApproval(plan);
    const unchanged = approved && signature(approved.lines.map(l => ({ id: l.id, text: l.text }))) === signature(lines);
    if (lines.length && !unchanged) {
      plan = await approvePlan(plan.id, user, { draftedBy: c.createdBy, draftedByName: c.createdByName, draftedByRole: c.createdByRole, changes });
    }
    // Results the author entered stayed on the plan; filed now that it is approved.
    if (latestApproval(plan) && plan.results.some(v => v.confirmed && !v.error)) {
      const patient = await db.patients.get(plan.patientId).catch(() => undefined);
      plan = await saveResultsToInvestigations(plan, user, patient).catch(e => { console.warn('[NurseClerking] filing results failed', e); return plan!; });
    }
  }

  const encounter = await submitClerking(id, version, user, true, {
    review: { sections: input.sections, planId: plan?.id, planVersion: plan && latestApproval(plan)?.version, planChanges: changes },
  });
  void logAuditEvent(user.id, 'approve_clerking_and_plan', 'clinical_encounters', id, {
    newValue: { authoredBy: c.createdBy, authorRole: c.createdByRole, planId: plan?.id ?? null, planVersion: plan?.planVersion ?? null, editedParts: encounter.clerking.review?.editedParts ?? [] },
  });
  return { encounter, plan };
}
