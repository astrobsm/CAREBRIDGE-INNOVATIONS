/**
 * Changes to an enrolment, as pure functions returning a new record: create,
 * keep the derived fields current, accept a team member's answer or the
 * patient's signature into the plan, record / void a payment, and the
 * explicit transitions (start, complete, withdraw). The service saves what
 * these return.
 */

import { ageRedFlags, extraSafetyChecks, type HomeCareAgeGroup } from './ageProfile';
import { SICKLE_RED_FLAGS } from './conditions';
import { feeSummary, paidTotal } from './fees';
import { assessmentProblem, canComplete, canStart, canWithdraw, deriveStatus } from './lifecycle';
import { DEFAULT_DOCUMENTATION, DEFAULT_ESCALATION, DEFAULT_INFECTION_PREVENTION, DEFAULT_MONITORING_RECORD } from './standards';
import type {
  CapacityNote, EnrolmentStatus, HomeCareEnrolment, HomeCarePayment, HomeCareSettings, MemberSubmissionPayload, NeedsAssessment, PatientSubmissionPayload,
  SignedAgreement, StatusEvent, TeamMember, TeamRole,
} from './types';
import { DEFAULT_REGISTRATION_BODY, PLAN_OPTIONS } from './types';
import { hivDefaultFor } from './conditions';

export interface Actor { id: string; name?: string }

const iso = (d: Date) => d.toISOString();

export function newEnrolment(o: {
  id: string; patientId: string; hospitalId?: string; actor: Actor; settings: HomeCareSettings; now: Date; ageGroup?: HomeCareAgeGroup;
  /** Prefilled from an application; a direct enrolment starts with an empty one. */
  assessment?: NeedsAssessment; applicationId?: string;
}): HomeCareEnrolment {
  const ts = iso(o.now);
  const e: HomeCareEnrolment = {
    id: o.id,
    patientId: o.patientId,
    hospitalId: o.hospitalId,
    status: 'draft',
    coordinatorId: o.actor.id,
    coordinatorName: o.actor.name,
    team: [],
    address: {},
    schedule: {},
    plan: {
      escalation: [...ageRedFlags(o.ageGroup ?? 'adult'), ...DEFAULT_ESCALATION.map(r => ({ ...r }))],
      infectionPrevention: [...DEFAULT_INFECTION_PREVENTION],
      documentation: [...DEFAULT_DOCUMENTATION],
      monitoring: { record: [...DEFAULT_MONITORING_RECORD] },
    },
    diet: {},
    fees: o.settings.defaultCoordinationFee > 0
      ? { coordinationFee: { amount: o.settings.defaultCoordinationFee, basis: o.settings.defaultCoordinationBasis }, terms: 'full_package' as const, planOptions: true }
      : { terms: 'full_package' as const, planOptions: true },
    payments: [],
    assessment: o.assessment ?? { source: 'direct' },
    ...(o.applicationId ? { applicationId: o.applicationId } : {}),
    history: [{ status: 'draft', at: ts, by: o.actor.id, byName: o.actor.name, ...(o.applicationId ? { note: 'Created from an application.' } : {}) }],
    createdBy: o.actor.id,
    createdByName: o.actor.name,
    createdAt: ts,
    updatedAt: ts,
  };
  return withDerived(e, o.now);
}

export function newMember(o: { id: string; role: TeamRole; source: 'app' | 'external'; name?: string; userId?: string; phone?: string; email?: string }): TeamMember {
  return {
    id: o.id, role: o.role, source: o.source, userId: o.userId, name: o.name ?? '', phone: o.phone, email: o.email,
    registrationBody: DEFAULT_REGISTRATION_BODY[o.role] || undefined,
    shareHivInfo: hivDefaultFor(o.role),
  };
}

/** Status, required up-front amount and paid total brought up to date; a status change is added to the history. */
export function withDerived(e: HomeCareEnrolment, now: Date, actor?: Actor): HomeCareEnrolment {
  const status = deriveStatus(e);
  const f = feeSummary(e);
  const history: StatusEvent[] = status !== e.status
    ? [...(e.history ?? []), { status, at: iso(now), by: actor?.id, byName: actor?.name }]
    : e.history ?? [];
  return { ...e, status, history, requiredUpfront: f.requiredUpfront, paidTotal: paidTotal(e.payments), updatedAt: iso(now) };
}

/** A pending submission row, as read from home_care_submissions. */
export interface SubmissionRow {
  id: string;
  share_id: string;
  enrolment_id: string;
  patient_id: string;
  kind: 'member' | 'patient';
  recipient_key: string;
  submitter_name: string;
  submitter_phone: string | null;
  content_hash: string;
  ip: string | null;
  user_agent: string | null;
  submitted_at: string;
  payload: MemberSubmissionPayload | PatientSubmissionPayload;
  status: 'pending' | 'accepted' | 'rejected';
  decided_at?: string | null;
  decided_by_name?: string | null;
  decision_note?: string | null;
}

/**
 * Accept a team member's answer: their decision, fee (the coordinator may
 * adjust it), registration and confirmations go onto the member.
 */
export function acceptMemberResponse(e: HomeCareEnrolment, sub: SubmissionRow, actor: Actor, now: Date, feeOverride?: number): HomeCareEnrolment {
  if (sub.kind !== 'member') throw new Error('Not a team member\'s response.');
  const p = sub.payload as MemberSubmissionPayload;
  const idx = e.team.findIndex(m => m.id === sub.recipient_key);
  if (idx < 0) throw new Error('This team member is no longer on the plan.');
  const m = e.team[idx];
  const fee = p.decision === 'accept' ? (typeof feeOverride === 'number' && feeOverride >= 0 ? feeOverride : p.feePerVisit) : undefined;
  const updated: TeamMember = {
    ...m,
    phone: m.phone || p.phone,
    registrationBody: p.registrationBody?.trim() || m.registrationBody,
    registrationNumber: p.registrationNumber?.trim() || m.registrationNumber,
    ...(p.decision === 'accept' ? { feePerVisit: fee, feeSource: 'member' as const } : {}),
    paediatricCompetent: m.paediatricCompetent || p.confirmations.includes('paediatric_competence'),
    response: {
      decision: p.decision, feePerVisit: p.feePerVisit, availability: p.availability, notes: p.notes, declineReason: p.declineReason,
      registrationBody: p.registrationBody, registrationNumber: p.registrationNumber, confirmations: [...p.confirmations],
      respondedAt: sub.submitted_at, submissionId: sub.id, acceptedBy: actor.id, acceptedAt: iso(now),
    },
  };
  const team = [...e.team];
  team[idx] = updated;
  return withDerived({ ...e, team, history: [...e.history, { status: 'note', at: iso(now), by: actor.id, byName: actor.name, note: `${updated.name || 'Team member'} ${p.decision === 'accept' ? 'accepted' : 'declined'} the assignment${p.decision === 'accept' && typeof fee === 'number' ? ` (fee ₦${fee.toLocaleString('en-GB')} per visit)` : ''}.` }] }, now, actor);
}

/** Accept the patient's (or relative's) signature: the signed agreement goes on the record. */
export function acceptSignature(e: HomeCareEnrolment, sub: SubmissionRow, actor: Actor, now: Date): HomeCareEnrolment {
  if (sub.kind !== 'patient') throw new Error('Not a signed agreement.');
  const p = sub.payload as PatientSubmissionPayload;
  const agreement: SignedAgreement = {
    agreementVersion: p.agreementVersion,
    // The plan chosen on a link with plan options has its own document hash (the server checked it).
    contentHash: p.planChoice && /^[0-9a-f]{64}$/.test(p.contentHash ?? '') ? p.contentHash : sub.content_hash,
    signer: { ...p.signer },
    clauses: [...p.clauses],
    signatureDataUrl: `data:image/png;base64,${p.signature.data}`,
    signedAt: sub.submitted_at,
    device: p.device,
    ip: sub.ip,
    userAgent: sub.user_agent,
    ...(p.youngPerson ? { youngPerson: { ...p.youngPerson } } : {}),
    shareId: sub.share_id,
    submissionId: sub.id,
    acceptedBy: actor.id,
    acceptedByName: actor.name,
    acceptedAt: iso(now),
  };
  const chosen = e.fees?.planOptions ? PLAN_OPTIONS.find(o => o.id === p.planChoice) ?? PLAN_OPTIONS[0] : null;
  const fees = chosen ? { ...e.fees, planChoice: chosen.id } : e.fees;
  return withDerived({ ...e, fees, agreement, history: [...e.history, { status: 'note', at: iso(now), by: actor.id, byName: actor.name, note: `Agreement signed by ${p.signer.name} (${p.signer.capacity.replace('_', ' ')}) accepted${chosen ? ` — ${chosen.label} chosen` : ''}.` }] }, now, actor);
}

/** What is missing from a doctor's capacity note, or null. */
export function capacityNoteProblem(n: { assessedByName?: string; assessedOn?: string; reason?: string }): string | null {
  if (!n.assessedByName || n.assessedByName.trim().length < 2) return 'Name the doctor who assessed the patient\'s capacity.';
  if (!n.assessedOn || !/^\d{4}-\d{2}-\d{2}$/.test(n.assessedOn)) return 'Enter the date of the capacity assessment.';
  if (!n.reason || n.reason.trim().length < 3) return 'Say why the patient cannot make this decision.';
  if (n.reason.length > 1000) return 'Keep the reason under 1000 characters.';
  return null;
}

/**
 * A doctor records why an adult patient cannot decide (who assessed, when,
 * why). Kept in plan.capacityNote, which no link document reads, so it never
 * changes what was signed.
 */
export function recordCapacityNote(e: HomeCareEnrolment, n: { assessedByName: string; assessedOn: string; reason: string }, actor: Actor, now: Date): HomeCareEnrolment {
  const problem = capacityNoteProblem(n);
  if (problem) throw new Error(problem);
  const capacityNote: CapacityNote = {
    assessedByName: n.assessedByName.trim(), assessedOn: n.assessedOn, reason: n.reason.trim(),
    recordedBy: actor.id, recordedByName: actor.name, recordedAt: iso(now),
  };
  return withDerived({
    ...e, plan: { ...e.plan, capacityNote },
    history: [...e.history, { status: 'note', at: iso(now), by: actor.id, byName: actor.name, note: `Capacity note recorded (assessed by ${capacityNote.assessedByName} on ${capacityNote.assessedOn}).` }],
  }, now, actor);
}

/** Mark the needs assessment complete (all its fields, checked). */
export function completeAssessment(e: HomeCareEnrolment, a: NeedsAssessment, actor: Actor, now: Date): HomeCareEnrolment {
  const problem = assessmentProblem(a);
  if (problem) throw new Error(problem);
  const assessment: NeedsAssessment = {
    ...a, assessedBy: a.assessedBy || actor.id, assessedByName: a.assessedByName || actor.name,
    completedAt: iso(now), completedBy: actor.id, completedByName: actor.name, quick: false,
  };
  return withDerived({ ...e, assessment, history: [...e.history, { status: 'note', at: iso(now), by: actor.id, byName: actor.name, note: 'Needs assessment completed.' }] }, now, actor);
}

/** Complete the assessment in one tap with a short note (e.g. the patient was assessed in clinic before the referral). */
export function quickCompleteAssessment(e: HomeCareEnrolment, note: string, actor: Actor, now: Date): HomeCareEnrolment {
  const problem = assessmentProblem(e.assessment, note);
  if (problem) throw new Error(problem);
  const prior = e.assessment ?? { source: 'direct' as const };
  const assessment: NeedsAssessment = {
    ...prior,
    date: prior.date || iso(now).slice(0, 10),
    findings: [prior.findings?.trim(), note.trim()].filter(Boolean).join('\n'),
    assessedBy: prior.assessedBy || actor.id, assessedByName: prior.assessedByName || actor.name,
    completedAt: iso(now), completedBy: actor.id, completedByName: actor.name, quick: true,
  };
  return withDerived({ ...e, assessment, history: [...e.history, { status: 'note', at: iso(now), by: actor.id, byName: actor.name, note: `Needs assessment completed: ${note.trim()}` }] }, now, actor);
}

/** Re-open a completed assessment (to correct it); the plan already sent stays as sent. */
export function reopenAssessment(e: HomeCareEnrolment, actor: Actor, now: Date): HomeCareEnrolment {
  if (!e.assessment?.completedAt) return e;
  const { completedAt: _c, completedBy: _b, completedByName: _n, quick: _q, ...rest } = e.assessment;
  return withDerived({ ...e, assessment: rest, history: [...e.history, { status: 'note', at: iso(now), by: actor.id, byName: actor.name, note: 'Needs assessment re-opened.' }] }, now, actor);
}

export function paymentProblem(p: Partial<HomeCarePayment>): string | null {
  if (!(typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount > 0 && p.amount <= 100_000_000)) return 'Enter the amount received in naira.';
  if (!p.date || !/^\d{4}-\d{2}-\d{2}$/.test(p.date)) return 'Enter the date of payment.';
  if (!p.method || !['cash', 'transfer', 'pos'].includes(p.method)) return 'Choose how it was paid (cash, transfer or POS).';
  if ((p.method === 'transfer' || p.method === 'pos') && !p.reference?.trim()) return 'Enter the transfer / POS reference.';
  if (!p.receivedBy?.trim()) return 'Record who received it.';
  return null;
}

export function recordPayment(e: HomeCareEnrolment, p: HomeCarePayment, actor: Actor, now: Date): HomeCareEnrolment {
  const problem = paymentProblem(p);
  if (problem) throw new Error(problem);
  return withDerived({ ...e, payments: [...e.payments, { ...p, recordedAt: iso(now) }] }, now, actor);
}

export function voidPayment(e: HomeCareEnrolment, paymentId: string, reason: string, actor: Actor, now: Date): HomeCareEnrolment {
  if (!reason.trim()) throw new Error('Give a reason for voiding the payment.');
  return withDerived({
    ...e,
    payments: e.payments.map(p => (p.id === paymentId && !p.voidedAt ? { ...p, voidedAt: iso(now), voidedBy: actor.id, voidReason: reason.trim() } : p)),
  }, now, actor);
}

function transition(e: HomeCareEnrolment, status: EnrolmentStatus, actor: Actor, now: Date, note?: string, extra: Partial<HomeCareEnrolment> = {}): HomeCareEnrolment {
  const at = iso(now);
  return { ...withDerived({ ...e, ...extra, status }, now, actor), history: [...e.history, { status, at, by: actor.id, byName: actor.name, note }] };
}

export function startCare(e: HomeCareEnrolment, actor: Actor, now: Date, currentHash: string | null, ageGroup: HomeCareAgeGroup): HomeCareEnrolment {
  const gate = canStart(withDerived(e, now), currentHash, ageGroup);
  if (!gate.ok) throw new Error(`Care cannot start yet: ${gate.missing.join('; ')}.`);
  return transition(e, 'active', actor, now, undefined, { activatedAt: iso(now) });
}

/**
 * Care starts by itself once every item of the checklist is done — above all
 * the up-front fees confirmed and the agreement signed (owner, 14 Dec 2026:
 * "once the fees are paid the plan begins"). null = not yet (or already
 * started / ended).
 */
export function startIfReady(e: HomeCareEnrolment, actor: Actor, now: Date, currentHash: string | null, ageGroup: HomeCareAgeGroup): HomeCareEnrolment | null {
  if (e.status === 'active' || e.status === 'completed' || e.status === 'withdrawn') return null;
  if (!canStart(withDerived(e, now), currentHash, ageGroup).ok) return null;
  return transition(e, 'active', actor, now, 'Started automatically: the up-front fees are paid and every item is in place.', { activatedAt: iso(now) });
}

/** A receipt the family uploaded, confirmed by staff, as a payment on the enrolment. */
export function paymentFromProof(p: { id: string; amount: number; paid_on: string; reference: string | null }, actor: Actor, paymentId: string, now: Date): HomeCarePayment {
  return {
    id: paymentId,
    recordedAt: iso(now),
    amount: Number(p.amount),
    date: p.paid_on,
    method: 'transfer',
    reference: p.reference?.trim() || `Uploaded receipt ${p.id.slice(0, 8)}`,
    receivedBy: actor.id,
    receivedByName: actor.name,
  };
}

export function completeCare(e: HomeCareEnrolment, actor: Actor, now: Date, note?: string): HomeCareEnrolment {
  if (!canComplete(e)) throw new Error('Only active home care can be completed.');
  return transition(e, 'completed', actor, now, note, { completedAt: iso(now) });
}

export function withdrawCare(e: HomeCareEnrolment, reason: string, actor: Actor, now: Date): HomeCareEnrolment {
  if (!canWithdraw(e)) throw new Error('This enrolment has already ended.');
  if (!reason.trim()) throw new Error('Give the reason for withdrawal.');
  return transition(e, 'withdrawn', actor, now, reason.trim(), { withdrawnAt: iso(now), withdrawnReason: reason.trim() });
}

/** Red flags to add for this patient (age group, sickle cell) that the plan does not have yet. */
export function missingRedFlags(e: HomeCareEnrolment, group: HomeCareAgeGroup): { sign: string; action: string; urgency: 'call_coordinator' | 'same_day_review' | 'go_to_hospital' }[] {
  const have = new Set((e.plan.escalation ?? []).map(r => r.sign.trim()));
  const want = [...ageRedFlags(group), ...(e.plan.conditions?.sickleCell?.enabled ? SICKLE_RED_FLAGS.map(r => ({ ...r })) : [])];
  return want.filter(r => !have.has(r.sign));
}

/** The safety checks to show for this patient's age group (general + age-specific). */
export const safetyChecksFor = (group: HomeCareAgeGroup) => extraSafetyChecks(group);
