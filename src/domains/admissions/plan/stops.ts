/**
 * What Stop on the admission plan does to the item's own record. Pure; the
 * service (./service.ts) reads the record, asks here whether there is still
 * something to cancel, and then uses the item's own domain path.
 *
 *   medicine (prescription line)  withdrawn on the medication chart AT ONCE
 *                                 (medications withdrawal path; the chart, the
 *                                 MAR and the pharmacy stop showing it)
 *   treatment-plan order          discontinued in its plan        on approval
 *   accepted clerking item        marked stopped                  on approval
 *   lab request                   cancelled                       on approval
 *   investigation request         cancelled (investigation lab
 *                                 service status path)            on approval
 *   consumables request           cancelled (consumables cancel)  on approval
 *   running IV infusion           stopped on the fluid chart,
 *                                 with the volume run so far      on approval
 *   fluid target / restriction    cleared on the fluid chart      on approval
 *   nutrition plan                discontinued                    on approval
 *   NPWT, staged-care pathway,    recorded on the plan only: those records
 *   clerking-plan line            have no cancel / stop status (see stopPlanFor)
 *
 * Every step is idempotent: a record already cancelled, resulted, dispensed or
 * ended is left alone and the decision says so, so approving again (another
 * tab) or retrying never cancels twice.
 */
import type { LabRequest, TreatmentPlan } from '../../../types';
import type { ConsumableRequest } from '../../consumables/types';
import type { FluidBalanceEntry } from '../../fluids/types';
import type { NutritionPlan } from '../../nutrition/types';
import type { ClinicalPlanItem } from '../../clinical/clerking/records';
import {
  STOPPED_ON_ADMISSION, decisionFor, decisionLines, fmtDay,
  type AdmissionPlan, type AdmissionReview, type ReviewDecision, type ReviewItem,
} from './admissionPlan';

export type StopTiming = 'now' | 'approve' | 'record_only';

export interface StopPlan {
  timing: StopTiming;
  /** What Stop will do: "The lab request is cancelled". */
  will: string;
  /** Record only: why nothing is cancelled. */
  why?: string;
}

/** An effect that changed nothing because nothing was left to cancel starts with this. */
export const NOTHING_TO_CANCEL = 'Nothing to cancel';

export const isInfusionItem = (item: Pick<ReviewItem, 'id' | 'source'>) => item.source === 'fluids' && item.id.startsWith('fl:');
export const isFluidTargetItem = (item: Pick<ReviewItem, 'id' | 'source'>) => item.source === 'fluids' && item.id.startsWith('ft:');

/** What Stop does to an item, and when. */
export function stopPlanFor(item: Pick<ReviewItem, 'id' | 'source'>): StopPlan {
  switch (item.source) {
    case 'prescription': return { timing: 'now', will: 'Withdrawn on the medication chart now' };
    case 'treatment_plan': return { timing: 'approve', will: 'The order is discontinued in its treatment plan' };
    case 'plan_item': return { timing: 'approve', will: 'The accepted clerking item is marked stopped' };
    case 'lab_request': return { timing: 'approve', will: 'The lab request is cancelled' };
    case 'investigation': return { timing: 'approve', will: 'The investigation request is cancelled' };
    case 'consumables': return { timing: 'approve', will: 'The consumables request is cancelled (lines already dispensed stay recorded)' };
    case 'nutrition': return { timing: 'approve', will: 'The nutrition plan is discontinued' };
    case 'fluids':
      if (isInfusionItem(item)) return { timing: 'approve', will: 'The infusion is stopped on the fluid chart (volume run so far recorded)' };
      return { timing: 'approve', will: 'The fluid target is cleared on the fluid chart' };
    case 'npwt':
      return { timing: 'record_only', will: 'Recorded on the admission plan only', why: 'NPWT sessions have no stop or cancel status: record the end of therapy on the NPWT page' };
    case 'staged_care':
      return { timing: 'record_only', will: 'Recorded on the admission plan only', why: 'A staged-care pathway can only be advanced or completed, not paused or stopped: change it on the problem' };
    case 'clerking_plan':
      return { timing: 'record_only', will: 'Recorded on the admission plan only', why: 'The approved clerking plan is a signed record: the line is simply not carried into this plan' };
    default:
      return { timing: 'record_only', will: 'Recorded on the admission plan only' };
  }
}

/** "Stopped on admission review: not needed on the ward". */
export const stopReason = (note?: string) => [STOPPED_ON_ADMISSION, (note || '').trim()].filter(Boolean).join(': ');

/** The line written into a record's own notes: "Cancelled 1 Dec 2026 by Dr Okafor: Stopped on admission review: …". */
export const cancelNote = (reason: string, byName: string | undefined, now: Date, verb = 'Cancelled') =>
  `${verb} ${fmtDay(now)}${byName ? ` by ${byName}` : ''}: ${reason}`;

const appendNote = (prev: string | undefined, add: string) => [(prev || '').trim(), add].filter(Boolean).join('\n');

/** Whether a stop / modify still has to reach the source after approval. */
export function needsSourceChange(item: ReviewItem, d: ReviewDecision | undefined): boolean {
  if (!d || d.decision === 'continue' || d.effect) return false;
  if (d.decision === 'modify') return item.source === 'treatment_plan' && !!item.ref?.orderId;
  return stopPlanFor(item).timing === 'approve' && !!item.ref?.id;
}

/** The approved plan's stops that have not reached their record yet (a failure to retry). */
export const unappliedStops = (review: AdmissionReview) =>
  review.state === 'approved' ? review.items.filter(i => needsSourceChange(i, decisionFor(review, i.id))) : [];

// ── Is there still something to cancel? (null = yes; else the effect to record) ──

export function labRequestStopCheck(r: Pick<LabRequest, 'status'> | undefined): string | null {
  if (!r) return `${NOTHING_TO_CANCEL}: the lab request is no longer on this device`;
  if (r.status === 'cancelled') return 'Lab request already cancelled';
  if (r.status === 'completed') return `${NOTHING_TO_CANCEL}: the lab request was already resulted`;
  return null;
}

export function investigationStopCheck(i: { status: string } | undefined): string | null {
  if (!i) return `${NOTHING_TO_CANCEL}: the investigation is no longer on this device`;
  if (i.status === 'cancelled') return 'Investigation already cancelled';
  if (i.status === 'completed') return `${NOTHING_TO_CANCEL}: the investigation was already resulted`;
  return null;
}

export function consumableStopCheck(r: Pick<ConsumableRequest, 'status'> | undefined): string | null {
  if (!r) return `${NOTHING_TO_CANCEL}: the consumables request is no longer on this device`;
  if (r.status === 'cancelled') return 'Consumables request already cancelled';
  if (r.status === 'dispensed') return `${NOTHING_TO_CANCEL}: the consumables were already dispensed`;
  return null;
}

export function infusionStopCheck(e: Pick<FluidBalanceEntry, 'infusionStatus' | 'enteredInErrorAt'> | undefined): string | null {
  if (!e || e.enteredInErrorAt) return `${NOTHING_TO_CANCEL}: the infusion is no longer on the fluid chart`;
  if (e.infusionStatus === 'stopped') return 'Infusion already stopped';
  if (e.infusionStatus !== 'running') return `${NOTHING_TO_CANCEL}: the infusion already ran through`;
  return null;
}

/** The target item is the one still in force (a newer target set since is left alone). */
export function fluidTargetStopCheck(targetId: string, current: Pick<FluidBalanceEntry, 'id'> | null): string | null {
  if (!current) return 'Fluid target already cleared';
  if (current.id !== targetId) return `${NOTHING_TO_CANCEL}: a newer fluid target was set since; it is left as it is`;
  return null;
}

export function nutritionStopCheck(p: Pick<NutritionPlan, 'status'> | undefined): string | null {
  if (!p) return `${NOTHING_TO_CANCEL}: the nutrition plan is no longer on this device`;
  if (p.status === 'discontinued') return 'Nutrition plan already discontinued';
  if (p.status !== 'active' && p.status !== 'on_hold') return `${NOTHING_TO_CANCEL}: the nutrition plan is ${p.status}`;
  return null;
}

export function planItemStopCheck(i: Pick<ClinicalPlanItem, 'status'> | undefined): string | null {
  if (!i) return `${NOTHING_TO_CANCEL}: the clerking item is no longer on this device`;
  if (i.status === 'stopped') return 'Clerking item already stopped';
  if (i.status !== 'pending' && i.status !== 'in_progress') return `${NOTHING_TO_CANCEL}: the clerking item is already ${String(i.status).replace(/_/g, ' ')}`;
  return null;
}

// ── The records changed (where the domain has no function of its own) ─────

/** A lab request cancelled (the status the laboratory and orders screens use). */
export const cancelledLabRequest = <T extends Pick<LabRequest, 'status'>>(r: T, now: Date): T & { updatedAt: Date } =>
  ({ ...r, status: 'cancelled', updatedAt: now });

/** A nutrition plan discontinued, ended today, with who and why in its notes. */
export function discontinuedNutritionPlan<T extends Pick<NutritionPlan, 'status' | 'notes'>>(p: T, note: string, now: Date): T & { endDate: Date; updatedAt: Date } {
  return { ...p, status: 'discontinued', endDate: now, notes: appendNote(p.notes, note), updatedAt: now };
}

/**
 * One order of another treatment plan discontinued (who and why added to its
 * instructions). `null` when the order is not there or no longer active.
 */
export function discontinueOrder(plan: TreatmentPlan, orderId: string, note: string, now: Date): TreatmentPlan | null {
  const o = (plan.orders ?? []).find(x => x.id === orderId);
  if (!o || o.status !== 'active') return null;
  return {
    ...plan,
    orders: plan.orders.map(x => (x.id === orderId ? { ...x, status: 'discontinued' as const, endDate: now, instructions: appendNote(x.instructions, note) } : x)),
    updatedAt: now,
  };
}

/**
 * The effects recorded on the decisions (what happened to each source), and
 * the plan's description rebuilt so it lists them. A decision that already
 * has an effect keeps it.
 */
export function withEffects(plan: AdmissionPlan, effects: Record<string, string>, now: Date): AdmissionPlan {
  const ids = Object.keys(effects);
  if (!ids.length) return plan;
  const review: AdmissionReview = {
    ...plan.admissionReview,
    decisions: plan.admissionReview.decisions.map(d => (effects[d.itemId] && !d.effect ? { ...d, effect: effects[d.itemId] } : d)),
  };
  const first = (plan.description || '').split('\n')[0];
  const head = /^Approved by /.test(first) ? [first] : [];
  return { ...plan, admissionReview: review, description: [...head, ...decisionLines(review)].join('\n'), updatedAt: now };
}

// ── What the screen shows ──────────────────────────────────────────────────

export interface StopBadge {
  label: 'Will be cancelled when you approve' | 'Cancelled' | 'Nothing to cancel' | 'Recorded only' | 'Not yet cancelled';
  tone: 'pending' | 'done' | 'info' | 'warn';
  text?: string;
}

/** The line under a stopped (non-medicine) item: before approval, after, or record only. */
export function stopBadge(item: ReviewItem, d: ReviewDecision | undefined, state: AdmissionReview['state']): StopBadge | null {
  if (!d || d.decision !== 'stop' || item.source === 'prescription' || item.source === 'added') return null;
  const p = stopPlanFor(item);
  if (p.timing === 'record_only') return { label: 'Recorded only', tone: 'info', text: p.why };
  if (d.effect) {
    return d.effect.startsWith(NOTHING_TO_CANCEL)
      ? { label: 'Nothing to cancel', tone: 'info', text: d.effect.slice(NOTHING_TO_CANCEL.length).replace(/^:\s*/, '') }
      : { label: 'Cancelled', tone: 'done', text: d.effect };
  }
  if (state === 'pending_review') return { label: 'Will be cancelled when you approve', tone: 'pending', text: p.will };
  return { label: 'Not yet cancelled', tone: 'warn', text: 'The record could not be updated: use "Apply the stops" to try again' };
}
