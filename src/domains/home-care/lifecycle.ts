/**
 * The home-care lifecycle. Pure.
 *
 *   draft → team invited → fees received → plan sent to patient →
 *   signed by patient/relative → paid → active → completed | withdrawn
 *
 * Everything up to 'paid' is DERIVED from facts on the record (links sent,
 * fees in, signature accepted, payments recorded), so the status can never
 * disagree with the record. 'active', 'completed' and 'withdrawn' are set by
 * a person, and only when allowed:
 *
 *   start (active)  needs every item of commencementChecklist() done — above
 *                   all the agreement signed for the CURRENT plan (its hash
 *                   matches) and the up-front payment recorded in full;
 *   complete        only from active;
 *   withdraw        from anything not yet completed or withdrawn, with a reason.
 */

import { feeSummary, paidTotal, naira, activeMembers } from './fees';
import type { HomeCareAgeGroup } from './ageProfile';
import { TEAM_ROLE_LABEL, type EnrolmentStatus, type HomeCareEnrolment, type TeamMember } from './types';

export type Facts = Pick<HomeCareEnrolment, 'team' | 'fees' | 'schedule' | 'payments' | 'patientLink' | 'agreement' | 'status' | 'patientId'>;

const EXPLICIT: EnrolmentStatus[] = ['active', 'completed', 'withdrawn'];

export const anyInvited = (e: Pick<Facts, 'team'>) => (e.team ?? []).some(m => !!m.invite);

/** Every active member has a fee (theirs, accepted, or the coordinator's). */
export const feesComplete = (e: Pick<Facts, 'team'>) => {
  const members = activeMembers(e.team);
  return members.length > 0 && members.every(m => typeof m.feePerVisit === 'number' && m.feePerVisit >= 0);
};

/** Members invited who have not answered (or whose answer is not yet accepted). */
export const awaitingResponse = (e: Pick<Facts, 'team'>) => (e.team ?? []).filter(m => m.invite && !m.response);

/** The signature on record covers the plan as it stands now. */
export function signatureCurrent(e: Pick<Facts, 'agreement'>, currentHash: string | null | undefined): boolean {
  if (!e.agreement) return false;
  if (!currentHash) return true; // not computed yet: trust the record
  return e.agreement.contentHash === currentHash;
}

export function isPaid(e: Facts): boolean {
  const f = feeSummary(e);
  return f.requiredUpfront > 0 ? paidTotal(e.payments) >= f.requiredUpfront : paidTotal(e.payments) > 0 || f.packageTotal === 0;
}

/** The status the facts give (explicit statuses are kept). */
export function deriveStatus(e: Facts): EnrolmentStatus {
  if (EXPLICIT.includes(e.status)) return e.status;
  if (e.agreement && isPaid(e)) return 'paid';
  if (e.agreement) return 'signed';
  if (e.patientLink) return 'plan_sent';
  if (anyInvited(e) && feesComplete(e)) return 'fees_received';
  if (anyInvited(e)) return 'team_invited';
  return 'draft';
}

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
  /** Plain-English help when not done. */
  hint?: string;
}

/** A member competent in paediatric care: ticked by the coordinator or confirmed on their link. */
export const paediatricCompetent = (m: TeamMember) => !!m.paediatricCompetent || !!m.response?.confirmations?.includes('paediatric_competence');

/** For a child: clinical members not yet known to be competent in paediatric care (care assistants excepted). */
export const membersLackingPaediatricCompetence = (e: Pick<Facts, 'team'>) =>
  activeMembers(e.team).filter(m => m.role !== 'care_assistant' && !paediatricCompetent(m));

export function commencementChecklist(e: Facts, currentHash?: string | null, ageGroup: HomeCareAgeGroup = 'adult'): ChecklistItem[] {
  const f = feeSummary(e);
  const members = activeMembers(e.team);
  const paid = paidTotal(e.payments);
  const signed = !!e.agreement;
  const current = signatureCurrent(e, currentHash);
  const child = ageGroup === 'child';
  const lacking = child ? membersLackingPaediatricCompetence(e) : [];
  const ageItems: ChecklistItem[] = child ? [
    { id: 'paediatric', label: 'Team competent in paediatric care', done: lacking.length === 0, hint: `Not yet confirmed: ${lacking.map(m => m.name || TEAM_ROLE_LABEL[m.role]).join(', ')}.` },
    { id: 'guardian', label: 'Signed by a parent or legal guardian', done: !signed || e.agreement?.signer.capacity === 'parent_guardian', hint: 'A child\'s agreement must be signed by a parent or legal guardian: send it again for signing.' },
  ] : [];
  return [
    ...ageItems,
    { id: 'patient', label: 'Patient chosen', done: !!e.patientId },
    { id: 'team', label: 'At least one team member', done: members.length > 0, hint: 'Add the nurse, doctor, physiotherapist… in Team.' },
    { id: 'lead', label: 'A lead / coordinator in the team', done: members.some(m => m.isLead), hint: 'Mark one member as lead.' },
    { id: 'responses', label: 'Every invited member has answered', done: awaitingResponse(e).length === 0, hint: `${awaitingResponse(e).length} invitation(s) awaiting an answer or your review.` },
    { id: 'fees', label: 'A fee for every team member', done: feesComplete(e), hint: f.missingFees.length ? `No fee yet: ${f.missingFees.join(', ')}.` : undefined },
    { id: 'start', label: 'Start date set', done: !!e.schedule?.startDate },
    { id: 'sent', label: 'Plan sent to the patient', done: !!e.patientLink || signed },
    { id: 'signed', label: 'Agreement signed by the patient or a relative', done: signed && current, hint: signed && !current ? 'The plan changed after it was signed: send it again for signing.' : 'Waiting for the signature on the patient link.' },
    { id: 'paid', label: `Up-front payment received (${naira(f.requiredUpfront)})`, done: f.requiredUpfront > 0 ? paid >= f.requiredUpfront : f.packageTotal === 0, hint: paid > 0 && paid < f.requiredUpfront ? `${naira(paid)} recorded; ${naira(f.requiredUpfront - paid)} outstanding.` : 'Record the payment (amount, date, method, reference).' },
  ];
}

export function canStart(e: Facts, currentHash?: string | null, ageGroup: HomeCareAgeGroup = 'adult'): { ok: boolean; missing: string[] } {
  if (e.status === 'active') return { ok: false, missing: ['Already active'] };
  if (e.status === 'completed' || e.status === 'withdrawn') return { ok: false, missing: ['This enrolment has ended'] };
  const missing = commencementChecklist(e, currentHash, ageGroup).filter(i => !i.done).map(i => i.label);
  return { ok: missing.length === 0, missing };
}

export const canComplete = (e: Pick<Facts, 'status'>) => e.status === 'active';
export const canWithdraw = (e: Pick<Facts, 'status'>) => e.status !== 'completed' && e.status !== 'withdrawn';

/** Editing the plan is allowed until care ends. */
export const isEditable = (e: Pick<Facts, 'status'>) => e.status !== 'completed' && e.status !== 'withdrawn';

/** The step index for a progress bar (withdrawn shows where it stopped as -1). */
export const STEPS: EnrolmentStatus[] = ['draft', 'team_invited', 'fees_received', 'plan_sent', 'signed', 'paid', 'active', 'completed'];
export const stepIndex = (s: EnrolmentStatus) => STEPS.indexOf(s);
