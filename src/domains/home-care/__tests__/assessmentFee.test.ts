/**
 * The home assessment fee and proofs of payment (owner, 14 Dec 2026): the
 * welcome page's fee, the receipt rules (client = server), the WhatsApp
 * messages for applications sent before the change, the accept gate, and care
 * starting by itself once the plan fees are paid. Fictional data only.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { documentHash, patientDocument, type PatientBasics } from '../documents';
import { WHAT_HAPPENS_NEXT } from '../intake';
import { feeBlocksAccept, feeChip, feeConfirmedText, feeRequestText, plannedVisitText, type ApplicationRow } from '../intakeMapping';
import { newEnrolment, newMember, paymentFromProof, recordPayment, startIfReady, withDerived } from '../model';
import {
  BUILT_IN_ACCOUNT, DEFAULT_ASSESSMENT_FEE, PROOF_LIMITS, assessmentFeeOf, feePageFromHash, feePageUrl, proofPayloadOf, proofPayloadProblem, proofRefusalInWords,
} from '../paymentProof';
import { DEFAULT_SETTINGS, normaliseSettings } from '../settings';
import type { HomeCareEnrolment, TeamMember } from '../types';

const ROOT = join(__dirname, '../../../..');
const SQL_FILE = 'supabase/migrations/20261221100000_home_care_assessment_fee.sql';
const sql = readFileSync(join(ROOT, SQL_FILE), 'utf8').replace(/\r\n/g, '\n');
const fn = (name: string) => {
  const i = sql.indexOf(`FUNCTION public.${name}(`);
  return sql.slice(i, sql.indexOf('$$;', sql.indexOf('AS $$', i)));
};

const NOW = new Date('2026-12-14T10:00:00Z');
const bytes = (head: number[], n = 600) => {
  const b = Buffer.alloc(head.length + n, 7);
  head.forEach((x, i) => { b[i] = x; });
  const s = b.toString('base64');
  return s.slice(0, s.length - (s.length % 4));
};
const JPEG = bytes([0xff, 0xd8, 0xff, 0xe0]);
const PNG = bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const proof = (o: Record<string, unknown> = {}) => ({ v: 1, payerName: 'Emeka Testperson', amount: 30000, paidOn: '2026-12-14', reference: 'TRF-1', mime: 'image/jpeg', data: JPEG, width: 800, height: 1200, ...o });

describe('a proof of payment', () => {
  it('accepts a real receipt picture', () => {
    expect(proofPayloadProblem(proof(), NOW)).toBeNull();
    expect(proofPayloadProblem(proof({ reference: undefined, note: 'From my wife\'s account' }), NOW)).toBeNull();
  });

  it.each([
    ['png bytes sent as jpeg', { data: PNG }, 'not an image'],
    ['no payer', { payerName: ' ' }, 'payer'],
    ['amount 0', { amount: 0 }, 'amount'],
    ['amount as text', { amount: '30000' }, 'amount'],
    ['tomorrow+1', { paidOn: '2026-12-16' }, 'date'],
    ['not a date', { paidOn: '2026-02-30' }, 'date'],
    ['older than 90 days', { paidOn: '2026-09-01' }, 'date'],
    ['unknown key', { caption: 'x' }, 'unknown field caption'],
    ['svg', { mime: 'image/svg+xml' }, 'mime'],
    ['long reference', { reference: 'x'.repeat(81) }, 'reference'],
    ['short data', { data: '/9j/' }, 'data'],
  ])('refuses %s', (_l, patch, code) => {
    expect(proofPayloadProblem(proof(patch), NOW)).toBe(code);
  });

  it('builds the payload from the form (naira with commas) and says problems in words', () => {
    const p = proofPayloadOf({ payerName: ' Ada Testperson ', amount: '30,000', paidOn: '2026-12-14', reference: '', note: '' }, { data: JPEG, mime: 'image/jpeg', width: 10, height: 10 });
    expect(p).toMatchObject({ payerName: 'Ada Testperson', amount: 30000 });
    expect(p).not.toHaveProperty('reference');
    expect(proofRefusalInWords({ error: 'already_confirmed' })).toMatch(/already been confirmed/);
    expect(proofRefusalInWords({ error: 'bad_payload', detail: 'amount' })).toMatch(/amount/);
  });

  it('checks the same fields and limits as the server', () => {
    const problem = fn('app_home_care_payment_proof_problem');
    for (const k of ['v', 'payerName', 'amount', 'paidOn', 'reference', 'note', 'mime', 'data', 'width', 'height']) expect(problem).toContain(`'${k}'`);
    expect(problem).toMatch(/str_ok\(p -> 'payerName', 2, 120\)/);
    expect(problem).toMatch(/opt_str\(p -> 'reference', 80\)/);
    expect(problem).toMatch(/opt_str\(p -> 'note', 300\)/);
    expect(problem).toMatch(new RegExp(`- ${PROOF_LIMITS.oldestDays}\\b`));
    expect(fn('app_home_care_apply_fee')).toMatch(new RegExp(`c_max_proofs CONSTANT INTEGER := ${PROOF_LIMITS.perApplication};`));
    expect(fn('app_home_care_link_payment')).toMatch(new RegExp(`c_max_proofs CONSTANT INTEGER := ${PROOF_LIMITS.perPlanLink};`));
  });
});

describe('the fee and the welcome page', () => {
  it('defaults to N30,000 and the practice account, editable in Settings', () => {
    expect(DEFAULT_ASSESSMENT_FEE).toBe(30000);
    expect(DEFAULT_SETTINGS.assessmentFee).toBe(30000);
    expect(DEFAULT_SETTINGS.accountNumber).toBe(BUILT_IN_ACCOUNT.accountNumber);
    expect(normaliseSettings({ assessmentFee: 0 }).assessmentFee).toBe(0);
    expect(normaliseSettings({ assessmentFee: 'abc' }).assessmentFee).toBe(30000);
    expect(assessmentFeeOf('25000')).toBe(25000);
    expect(assessmentFeeOf(null)).toBe(30000);
    expect(fn('app_home_care_fee_settings')).toMatch(/v_fee NUMERIC := 30000;/);
  });

  it('keeps the private token in the #fragment and reads it back', () => {
    const t = 'a'.repeat(64);
    const url = feePageUrl('https://example.test/', 'HC-ABC234', t);
    expect(url).toBe(`https://example.test/home-care-apply#fee=HC-ABC234.${t}`);
    expect(feePageFromHash(new URL(url).hash)).toEqual({ reference: 'HC-ABC234', token: t });
    expect(feePageFromHash('#fee=HC-ABC234.short')).toBeNull();
    expect(feePageFromHash('')).toBeNull();
  });

  it('tells the applicant the fee comes first, then the home visit, then the plan', () => {
    expect(WHAT_HAPPENS_NEXT[0]).toMatch(/assessment fee/);
    expect(WHAT_HAPPENS_NEXT[2]).toMatch(/at home.*straight after/);
  });
});

const row = (patch: Partial<ApplicationRow> = {}) => ({
  reference: 'HC-ABC234',
  status: 'pending',
  payload: { applicant: { role: 'relative_carer', name: 'Emeka Testperson', phone: '08030000001' }, patient: { fullName: 'Ada Testperson' } },
  ...patch,
}) as unknown as ApplicationRow;

describe('staff: the fee before accepting', () => {
  it('blocks Accept only while the fee is awaited (nothing blocked before the SQL is run)', () => {
    expect(feeBlocksAccept(row({ fee_status: 'awaiting' }))).toBe(true);
    expect(feeBlocksAccept(row({ fee_status: 'confirmed' }))).toBe(false);
    expect(feeBlocksAccept(row({ fee_status: 'not_required' }))).toBe(false);
    expect(feeBlocksAccept(row())).toBe(false);
  });

  it('shows the fee state on the list', () => {
    expect(feeChip(row({ fee_status: 'awaiting' }), true)?.text).toBe('Receipt to check');
    expect(feeChip(row({ fee_status: 'awaiting' }), false)?.text).toBe('Fee awaited');
    expect(feeChip(row({ fee_status: 'confirmed' }), false)?.text).toBe('Fee confirmed');
    expect(feeChip(row(), false)).toBeNull();
  });

  it('the server refuses to accept before the fee is confirmed, and confirms it only once', () => {
    const guard = fn('app_home_care_applications_guard');
    expect(guard).toMatch(/NEW\.status = 'accepted' AND NEW\.fee_status NOT IN \('confirmed', 'not_required'\)/);
    expect(guard).toMatch(/OLD\.fee_status <> 'awaiting' OR NEW\.fee_status <> 'confirmed'/);
    expect(guard).toMatch(/NEW\.assessment_fee := OLD\.assessment_fee;/);
    expect(guard).toMatch(/NEW\.payload := OLD\.payload;/);
  });

  it('messages for an application sent before the change: the fee, the account and the planned visit', () => {
    const o = { practiceName: 'Test Practice', practicePhone: '0800 000 0000', signedBy: 'Nurse Test', fee: 30000, bankName: 'Test Bank', accountName: 'Test Practice', accountNumber: '0000000001' };
    const withVisit = feeRequestText(row(), { ...o, visit: { date: '2026-12-16', time: '10:00' } });
    expect(withVisit).toMatch(/^Dear Emeka Testperson,/);
    expect(withVisit).toContain('₦30,000');
    expect(withVisit).toContain('Account number: 0000000001');
    expect(withVisit).toContain('Use HC-ABC234 as the narration');
    expect(withVisit).toContain('planned for Wednesday 16 December 2026 at 10:00');
    expect(feeRequestText(row(), o)).toMatch(/we will call you to agree the date and time/);
    expect(feeConfirmedText(row(), { practiceName: 'Test Practice', visit: { date: '2026-12-16', time: '10:00' } })).toMatch(/received the home assessment fee[\s\S]*visit on Wednesday 16 December 2026 at 10:00/);
    expect(plannedVisitText({ date: 'bad' })).toBeNull();
    expect(plannedVisitText({ date: '2026-12-16' })).toBe('Wednesday 16 December 2026');
  });
});

describe('the SQL', () => {
  it('gives anon three SECURITY DEFINER functions and no table', () => {
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_apply_fee', 'app_home_care_apply_submit', 'app_home_care_link_payment']);
    for (const f of anon) expect(fn(f)).toMatch(/SECURITY DEFINER/);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+[^;]* TO [^;]*anon/i);
    expect(sql).toMatch(/ON public\.home_care_payment_proofs AS RESTRICTIVE FOR INSERT/);
    expect(sql).toMatch(/ON public\.home_care_payment_proofs AS RESTRICTIVE FOR DELETE/);
  });

  it('keeps only the SHA-256 of the private token', () => {
    expect(fn('app_home_care_apply_submit')).toMatch(/encode\(sha256\(convert_to\(v_token, 'UTF8'\)\), 'hex'\)/);
    expect(sql).not.toMatch(/fee_token TEXT/);
  });
});

// ── Care starts once the fees are paid ──────────────────────────────────────

const actor = { id: 'u1', name: 'Nurse Coordinator' };
const adult: PatientBasics = { firstName: 'Ada', lastName: 'Testperson', hospitalNumber: 'H1', dateOfBirth: '1980-03-01', gender: 'female' };
const member = (role: TeamMember['role'], patch: Partial<TeamMember> = {}): TeamMember => ({
  ...newMember({ id: `m-${role}`, role, source: 'external', name: `${role} person`, phone: '08031234567' }),
  visitsPerWeek: 3, feePerVisit: 10000, feeSource: 'coordinator', registrationNumber: 'R1', ...patch,
});
function ready(): { e: HomeCareEnrolment; hash: string } {
  const base = newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW, ageGroup: 'adult' });
  const e = withDerived({
    ...base,
    team: [member('nurse', { isLead: true })],
    schedule: { startDate: '2026-12-16', durationWeeks: 1 },
    fees: { terms: 'full_package' },
    assessment: { source: 'application', date: '2026-12-15', place: 'home', findings: 'Assessed at home', completedAt: NOW.toISOString(), completedBy: 'u1' },
  }, NOW);
  const hash = documentHash(patientDocument(e, adult, DEFAULT_SETTINGS, NOW));
  return {
    hash,
    e: {
      ...e,
      patientLink: { shareId: 's1', sentAt: NOW.toISOString(), expiresAt: NOW.toISOString(), contentHash: hash },
      agreement: {
        agreementVersion: 'v', contentHash: hash, signer: { name: 'Ada Testperson', capacity: 'patient' }, clauses: [], signatureDataUrl: 'data:image/png;base64,AAAA',
        signedAt: NOW.toISOString(), shareId: 's1', submissionId: 'sub1', acceptedBy: 'u1', acceptedAt: NOW.toISOString(),
      },
    },
  };
}

describe('care starts by itself once the plan fees are paid', () => {
  it('turns a confirmed receipt into a payment (with a reference even when the family gave none)', () => {
    const p = paymentFromProof({ id: 'abcdef1234', amount: 30000, paid_on: '2026-12-14', reference: null }, actor, 'pay-1', NOW);
    expect(p).toMatchObject({ id: 'pay-1', amount: 30000, date: '2026-12-14', method: 'transfer', reference: 'Uploaded receipt abcdef12', receivedBy: 'u1' });
  });

  it('does not start before the money, starts once it is paid, and never twice', () => {
    const { e, hash } = ready();
    expect(startIfReady(e, actor, NOW, hash, 'adult')).toBeNull();
    const part = recordPayment(e, paymentFromProof({ id: 'r1', amount: 10000, paid_on: '2026-12-14', reference: 'T1' }, actor, 'p1', NOW), actor, NOW);
    expect(startIfReady(part, actor, NOW, hash, 'adult')).toBeNull();
    const paid = recordPayment(part, paymentFromProof({ id: 'r2', amount: 20000, paid_on: '2026-12-14', reference: 'T2' }, actor, 'p2', NOW), actor, NOW);
    const started = startIfReady(paid, actor, NOW, hash, 'adult');
    expect(started?.status).toBe('active');
    expect(started?.history.at(-1)?.note).toMatch(/Started automatically/);
    expect(startIfReady(started!, actor, NOW, hash, 'adult')).toBeNull();
  });

  it('waits for the signature even when paid', () => {
    const { e, hash } = ready();
    const unsigned = { ...e, agreement: undefined };
    const paid = recordPayment(unsigned, paymentFromProof({ id: 'r1', amount: 30000, paid_on: '2026-12-14', reference: 'T1' }, actor, 'p1', NOW), actor, NOW);
    expect(startIfReady(paid, actor, NOW, hash, 'adult')).toBeNull();
  });
});
