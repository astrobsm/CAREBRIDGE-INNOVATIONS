/**
 * Proof of payment: a picture of a bank-transfer receipt and what the payer
 * says (who paid, how much, when, the transfer reference). Pure.
 *
 * Two places send one, with no login:
 *   the application's fee page   the home ASSESSMENT FEE (default N30,000,
 *                                Settings), right after the application is
 *                                sent or later from its private link;
 *   the patient's plan link      the PLAN FEES, once the plan has been sent.
 * Staff check the bank and confirm or reject each one (with a reason the
 * family sees). An application is accepted only after its fee is confirmed;
 * a confirmed plan-fees receipt becomes a payment on the enrolment, and care
 * starts by itself when nothing else is missing (lifecycle.startIfReady).
 * The assessment fee is separate: it is not deducted from the plan fees
 * (owner, 14 Dec 2026).
 *
 * proofPayloadProblem mirrors app_home_care_payment_proof_problem in
 * supabase/migrations/20261221100000_home_care_assessment_fee.sql.
 */

import { PHOTO_MAX_BASE64, PHOTO_MAX_BYTES, base64Bytes, sniffMime } from './visits/photoRules';

export const PROOF_MIGRATION_FILE = 'supabase/migrations/20261221100000_home_care_assessment_fee.sql';
export const PROOFS_TABLE = 'home_care_payment_proofs';

/** The fee quoted when nothing is set in Settings (owner, 14 Dec 2026). */
export const DEFAULT_ASSESSMENT_FEE = 30000;

/**
 * The practice's home-care account (owner, 7 Dec 2026): DEFAULT_SETTINGS
 * uses it, and the open fee page shows it when Settings leaves it blank.
 */
export const BUILT_IN_ACCOUNT = {
  bankName: 'Moniepoint MFB',
  accountName: 'Bonnesante Medicals - Astrohealth Services',
  accountNumber: '4006537219',
} as const;

export const PROOF_LIMITS = {
  payerMin: 2,
  payerMax: 120,
  referenceMax: 80,
  noteMax: 300,
  amountMax: 100_000_000,
  /** A receipt dated more than this many days ago is refused. */
  oldestDays: 90,
  perApplication: 5,
  perPlanLink: 10,
} as const;

export interface ProofPayload {
  v: 1;
  payerName: string;
  amount: number;
  /** YYYY-MM-DD */
  paidOn: string;
  reference?: string;
  note?: string;
  mime: 'image/jpeg' | 'image/png' | 'image/webp';
  /** base64, no data: prefix */
  data: string;
  width?: number;
  height?: number;
}

export type ProofPurpose = 'assessment_fee' | 'plan_fees';
export type ProofStatus = 'pending' | 'confirmed' | 'rejected';

/** A receipt as the payer's page lists it (never the picture). */
export interface ProofListItem {
  id: string;
  status: ProofStatus;
  amount: number;
  paid_on: string;
  reference: string | null;
  sent_at: string;
  /** Only when rejected: the reason the family is shown. */
  decision_note: string | null;
}

/** A receipt as staff see it (the picture is fetched separately: proofImage). */
export interface ProofRow {
  id: string;
  purpose: ProofPurpose;
  application_id: string | null;
  enrolment_id: string | null;
  share_id: string | null;
  patient_id: string | null;
  payer_name: string;
  amount: number;
  paid_on: string;
  reference: string | null;
  note: string | null;
  mime: string;
  bytes: number;
  status: ProofStatus;
  decided_at: string | null;
  decided_by_name: string | null;
  decision_note: string | null;
  payment_id: string | null;
  created_at: string;
}

export const PROOF_STATUS_TEXT: Record<ProofStatus, string> = {
  pending: 'Waiting to be checked',
  confirmed: 'Confirmed — money received',
  rejected: 'Not accepted',
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A real calendar date written YYYY-MM-DD. */
export function isRealDay(s: unknown): s is string {
  if (typeof s !== 'string' || !DAY.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Today in Lagos (YYYY-MM-DD). */
export function lagosToday(now: Date = new Date()): string {
  return new Date(now.getTime() + 60 * 60 * 1000).toISOString().slice(0, 10);
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/** What is wrong with a proof, as a short code (see proofProblemInWords), or null. */
export function proofPayloadProblem(p: unknown, now: Date = new Date()): string | null {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'not an object';
  const o = p as Record<string, unknown>;
  for (const k of Object.keys(o)) {
    if (!['v', 'payerName', 'amount', 'paidOn', 'reference', 'note', 'mime', 'data', 'width', 'height'].includes(k)) return `unknown field ${k.slice(0, 40)}`;
  }
  const payer = typeof o.payerName === 'string' ? o.payerName.trim() : '';
  if (payer.length < PROOF_LIMITS.payerMin || payer.length > PROOF_LIMITS.payerMax) return 'payer';
  if (typeof o.amount !== 'number' || !Number.isFinite(o.amount) || o.amount <= 0 || o.amount > PROOF_LIMITS.amountMax) return 'amount';
  if (!isRealDay(o.paidOn)) return 'date';
  const today = lagosToday(now);
  if (o.paidOn > addDays(today, 1) || o.paidOn < addDays(today, -PROOF_LIMITS.oldestDays)) return 'date';
  if (o.reference !== undefined && (typeof o.reference !== 'string' || o.reference.length > PROOF_LIMITS.referenceMax)) return 'reference';
  if (o.note !== undefined && (typeof o.note !== 'string' || o.note.length > PROOF_LIMITS.noteMax)) return 'note';
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(String(o.mime))) return 'mime';
  for (const k of ['width', 'height'] as const) {
    const v = o[k];
    if (v !== undefined && (typeof v !== 'number' || v < 1 || v > 8000)) return 'dimensions';
  }
  if (typeof o.data !== 'string') return 'data';
  if (o.data.length > PHOTO_MAX_BASE64) return 'too large';
  if (o.data.length < 200 || o.data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(o.data)) return 'data';
  if (base64Bytes(o.data) > PHOTO_MAX_BYTES) return 'too large';
  if (sniffMime(o.data) !== o.mime) return 'not an image';
  return null;
}

/** A refusal code in plain words for the payer. */
export function proofProblemInWords(code: string): string {
  if (code === 'payer') return 'Write the name of the person who paid.';
  if (code === 'amount') return 'Write the amount paid, in naira.';
  if (code === 'date') return `Choose the date of the payment (today or in the last ${PROOF_LIMITS.oldestDays} days).`;
  if (code === 'reference') return `The transfer reference is too long (at most ${PROOF_LIMITS.referenceMax} characters).`;
  if (code === 'note') return `The note is too long (at most ${PROOF_LIMITS.noteMax} characters).`;
  if (code === 'too large') return 'The picture is too large. Take a screenshot of the receipt instead.';
  if (code === 'not an image' || code === 'mime' || code === 'data' || code === 'dimensions') return 'Add a picture or screenshot of the receipt (JPEG or PNG).';
  return 'Something on the form is not right. Check it and try again.';
}

/** An upload refusal from the server, in plain words. */
export function proofRefusalInWords(r: { error: string; detail?: string; max?: number }): string {
  if (r.error === 'bad_payload') return proofProblemInWords(r.detail ?? '');
  if (r.error === 'too_many') return `You have sent ${r.max ?? 'the most'} receipts already. Please call the practice.`;
  if (r.error === 'already_confirmed') return 'Your payment has already been confirmed — nothing more to send.';
  if (r.error === 'closed') return 'This application is closed. Please call the practice.';
  if (r.error === 'rate_limited') return 'Too many attempts from this connection. Please try again in an hour, or call the practice.';
  if (r.error === 'wrong_pin' || r.error === 'pin_required' || r.error === 'locked') return 'The PIN was not accepted. Reload the page and enter the PIN again.';
  return 'This link is no longer valid. Please call the practice.';
}

export interface ProofForm { payerName: string; amount: string; paidOn: string; reference: string; note: string }

export function proofPayloadOf(f: ProofForm, photo: { data: string; mime: ProofPayload['mime']; width?: number; height?: number }): ProofPayload {
  const amount = Number(f.amount.replace(/[,\s₦]/g, ''));
  return {
    v: 1,
    payerName: f.payerName.trim(),
    amount: Number.isFinite(amount) ? amount : NaN,
    paidOn: f.paidOn,
    ...(f.reference.trim() ? { reference: f.reference.trim() } : {}),
    ...(f.note.trim() ? { note: f.note.trim() } : {}),
    mime: photo.mime,
    data: photo.data,
    ...(photo.width ? { width: photo.width } : {}),
    ...(photo.height ? { height: photo.height } : {}),
  };
}

/** The assessment fee in force: Settings, or the default when unset or bad. */
export function assessmentFeeOf(raw: unknown): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d{1,9}(\.\d{1,2})?$/.test(raw.trim()) ? Number(raw) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : DEFAULT_ASSESSMENT_FEE;
}

// ── The application's fee page: where to come back to it ──────────────────

/** The fee page's address: the token rides in the #fragment, never sent to a server. */
export function feePageUrl(origin: string, reference: string, token: string): string {
  return `${origin.replace(/\/+$/, '')}/home-care-apply#fee=${encodeURIComponent(reference)}.${token}`;
}

/** The reference and token from a fee page's #fragment, or null. */
export function feePageFromHash(hash: string): { reference: string; token: string } | null {
  const m = /^#?fee=(HC-[A-HJ-NP-Z2-9]{6})\.([0-9a-f]{64})$/i.exec(decodeURIComponent(hash.trim()));
  return m ? { reference: m[1].toUpperCase(), token: m[2].toLowerCase() } : null;
}
