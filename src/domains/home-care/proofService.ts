/**
 * The staff side of proofs of payment (paymentProof.ts): read the receipts
 * families uploaded, see the picture, and confirm or reject each one. Like
 * the applications, these rows are written only by the server functions and
 * are read online, straight from Supabase (no Dexie, no sync).
 *
 *   confirmProof   pending -> confirmed (with the payment it became, for plan fees)
 *   rejectProof    pending -> rejected, with a reason the family sees
 *   confirmApplicationFee  the application's fee: after a confirmed receipt,
 *                  or with a note saying how it was paid (cash, POS...)
 */

import { logAuditEvent } from '../../services/auditService';
import { HomeCareError, check, defaultDeps, explainError, ready, type Deps } from './homeCareService';
import { PROOF_MIGRATION_FILE, PROOFS_TABLE, type ProofRow } from './paymentProof';

export const PROOF_COLUMNS = 'id, purpose, application_id, enrolment_id, share_id, patient_id, payer_name, amount, paid_on, reference, note, mime, bytes, status, decided_at, decided_by_name, decision_note, payment_id, created_at';

type Who = { id: string; name: string };

/** An error in words, naming THIS migration when the table is missing. */
export function proofErrorMessage(e: unknown): string {
  const err = explainError(e);
  return err.kind === 'not_installed'
    ? `Receipts are not set up on the server yet. An administrator must run ${PROOF_MIGRATION_FILE} in Supabase.`
    : err.message;
}

export async function listProofs(q: { applicationId?: string; enrolmentId?: string }, deps: Partial<Deps> = {}): Promise<ProofRow[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  let query = sb.from(PROOFS_TABLE).select(PROOF_COLUMNS);
  if (q.applicationId) query = query.eq('purpose', 'assessment_fee').eq('application_id', q.applicationId);
  else if (q.enrolmentId) query = query.eq('purpose', 'plan_fees').eq('enrolment_id', q.enrolmentId);
  else throw new HomeCareError('Say which application or enrolment.', 'server');
  const rows = (await check(query.order('created_at', { ascending: false }).limit(50))) as unknown as ProofRow[];
  return rows.map(r => ({ ...r, amount: Number(r.amount) }));
}

/** Application ids with a receipt waiting to be checked (for the list's badges). */
export async function applicationsWithPendingProofs(deps: Partial<Deps> = {}): Promise<Set<string>> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = (await check(sb.from(PROOFS_TABLE).select('application_id').eq('purpose', 'assessment_fee').eq('status', 'pending').limit(500))) as unknown as { application_id: string | null }[];
  return new Set(rows.map(r => r.application_id).filter((x): x is string => !!x));
}

/** The receipt's picture, as an <img> source (only a real image mime). */
export async function proofImage(id: string, deps: Partial<Deps> = {}): Promise<string | null> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = (await check(sb.from(PROOFS_TABLE).select('mime, data').eq('id', id).limit(1))) as unknown as { mime: string; data: string }[];
  const r = rows?.[0];
  if (!r || !['image/jpeg', 'image/png', 'image/webp'].includes(r.mime) || !/^[A-Za-z0-9+/]+={0,2}$/.test(r.data)) return null;
  return `data:${r.mime};base64,${r.data}`;
}

async function decide(id: string, patch: Record<string, unknown>, user: Who, deps: Partial<Deps>) {
  const sb = ready({ ...defaultDeps(), ...deps });
  const updated = (await check(sb.from(PROOFS_TABLE).update({ ...patch, decided_by: user.id, decided_by_name: user.name })
    .eq('id', id).eq('status', 'pending').select('id'))) as unknown as { id: string }[] | null;
  if (!updated || updated.length === 0) throw new HomeCareError('Someone else has already checked this receipt. Refresh.', 'decided');
  void logAuditEvent(user.id, 'update', PROOFS_TABLE, id, { newValue: patch });
}

export async function confirmProof(id: string, user: Who, paymentId?: string, deps: Partial<Deps> = {}) {
  await decide(id, { status: 'confirmed', ...(paymentId ? { payment_id: paymentId } : {}) }, user, deps);
}

export async function rejectProof(id: string, reason: string, user: Who, deps: Partial<Deps> = {}) {
  if (!reason.trim()) throw new HomeCareError('Say why the receipt is not accepted (the family sees it).', 'server');
  await decide(id, { status: 'rejected', decision_note: reason.trim() }, user, deps);
}

/** Confirm an application's assessment fee (after a confirmed receipt, or with a note on how it was paid). */
export async function confirmApplicationFee(applicationId: string, user: Who, note?: string, deps: Partial<Deps> = {}) {
  const sb = ready({ ...defaultDeps(), ...deps });
  const patch = { fee_status: 'confirmed', fee_confirmed_by_name: user.name, ...(note?.trim() ? { fee_note: note.trim() } : {}) };
  const updated = (await check(sb.from('home_care_applications').update(patch)
    .eq('id', applicationId).eq('fee_status', 'awaiting').select('id'))) as unknown as { id: string }[] | null;
  if (!updated || updated.length === 0) throw new HomeCareError('The fee was already confirmed. Refresh the list.', 'decided');
  void logAuditEvent(user.id, 'update', 'home_care_applications', applicationId, { newValue: patch });
}
