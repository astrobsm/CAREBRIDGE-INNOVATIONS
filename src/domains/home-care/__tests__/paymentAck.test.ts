/** Acknowledgement of payment: the words, the two sources, the PDF. Fictional people only. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ackFromPaymentFacts, feeFactsFromAnswer, ackFromFeeFacts, lagosDay, type FeeReceiptAnswer } from '../receiptCore';
import { practiceOf } from '../receipt';
import type { PatientBasics } from '../documents';
import type { ApplicationRow } from '../intakeMapping';
import { newEnrolment, withDerived } from '../model';
import type { ProofRow } from '../paymentProof';
import { ackFileName, ackFromApplication, ackFromPayment, ackNumberForPayment, ackShareText, nairaInWords } from '../receipt';
import { ackRows, dayText, lagosTimeText, renderAckPdf } from '../receiptPdf';
import { DEFAULT_SETTINGS } from '../settings';
import type { HomeCareEnrolment, HomeCarePayment, TeamMember } from '../types';
import { newMember } from '../model';

const NOW = new Date('2026-12-14T10:00:00Z');
const S = { ...DEFAULT_SETTINGS, practiceName: 'Test Practice', practicePhone: '0800 000 0000', practiceAddress: '1 Test Road, Enugu' };

describe('naira in words', () => {
  it.each([
    [0, 'Zero naira only'],
    [7, 'Seven naira only'],
    [21, 'Twenty-one naira only'],
    [100, 'One hundred naira only'],
    [115, 'One hundred and fifteen naira only'],
    [1050, 'One thousand and fifty naira only'],
    [30000, 'Thirty thousand naira only'],
    [45500, 'Forty-five thousand five hundred naira only'],
    [150000, 'One hundred and fifty thousand naira only'],
    [1_250_075, 'One million two hundred and fifty thousand and seventy-five naira only'],
    [2_000_000_000, 'Two billion naira only'],
    [29999.6, 'Thirty thousand naira only'],
  ])('%s → %s', (n, words) => expect(nairaInWords(n)).toBe(words));
});

const row = (patch: Partial<ApplicationRow> = {}) => ({
  id: 'a1', reference: 'HC-ABC234', patient_name: 'Ada Testperson', status: 'pending',
  payload: { applicant: { role: 'relative_carer', name: 'Emeka Testperson', phone: '08030000001' }, patient: { fullName: 'Ada Testperson' } },
  assessment_fee: 30000, fee_status: 'confirmed', fee_confirmed_at: '2026-12-13T15:00:00Z', fee_confirmed_by_name: 'Nurse Coordinator', fee_note: null,
  ...patch,
}) as unknown as ApplicationRow;

const proof = (patch: Partial<ProofRow> = {}): ProofRow => ({
  id: 'p1', purpose: 'assessment_fee', application_id: 'a1', enrolment_id: null, share_id: null, patient_id: null,
  payer_name: 'Chika Testperson', amount: 30000, paid_on: '2026-12-12', reference: 'MNP123', note: null, mime: 'image/jpeg', bytes: 1000,
  status: 'confirmed', decided_at: '2026-12-13T15:00:00Z', decided_by_name: 'Dr Test', decision_note: null, payment_id: null, created_at: '2026-12-12T10:00:00Z',
  ...patch,
});

describe('assessment-fee acknowledgement', () => {
  it('is refused until the fee is confirmed', () => {
    expect(() => ackFromApplication(row({ fee_status: 'awaiting' }), [], S, NOW)).toThrow(/not confirmed/);
  });
  it('uses the confirmed receipt: payer, amount, date, reference', () => {
    const a = ackFromApplication(row(), [proof({ id: 'old', status: 'rejected', payer_name: 'Wrong' }), proof()], S, NOW);
    expect(a).toMatchObject({ kind: 'assessment_fee', number: 'ACK-HC-ABC234', payerName: 'Chika Testperson', amount: 30000, paidOn: '2026-12-12', reference: 'MNP123', confirmedBy: 'Dr Test', method: 'Bank transfer', applicationRef: 'HC-ABC234' });
    expect(a.practice.name).toBe('Test Practice');
  });
  it('without a receipt (paid another way): the fee, the applicant and the note', () => {
    const a = ackFromApplication(row({ fee_note: 'Cash, receipt no. 12' }), [], S, NOW);
    expect(a).toMatchObject({ payerName: 'Emeka Testperson', amount: 30000, paidOn: '2026-12-13', confirmedBy: 'Nurse Coordinator', note: 'Cash, receipt no. 12' });
    expect(a.method).toBeUndefined();
  });
  it('old applications without a stored fee use the settings fee', () => {
    expect(ackFromApplication(row({ assessment_fee: null }), [], { ...S, assessmentFee: 25000 }, NOW).amount).toBe(25000);
  });
});

const actor = { id: 'u1', name: 'Nurse Coordinator' };
const basics: PatientBasics = { firstName: 'Ada', lastName: 'Testperson', hospitalNumber: 'H1' };
const pay = (id: string, amount: number, recordedAt: string, patch: Partial<HomeCarePayment> = {}): HomeCarePayment => ({
  id, amount, date: recordedAt.slice(0, 10), method: 'transfer', reference: `REF-${id}`, receivedBy: 'u1', receivedByName: 'Nurse Coordinator', recordedAt, ...patch,
});
function enrolment(payments: HomeCarePayment[]): HomeCareEnrolment {
  const base = newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: DEFAULT_SETTINGS, now: NOW, ageGroup: 'adult' });
  const m: TeamMember = { ...newMember({ id: 'm1', role: 'nurse', source: 'external', name: 'Nurse Test', phone: '08031234567' }), visitsPerWeek: 3, feePerVisit: 10000, feeSource: 'coordinator', isLead: true };
  return { ...withDerived({ ...base, team: [m], schedule: { startDate: '2026-12-16', durationWeeks: 1 }, fees: { terms: 'full_package' } }, NOW), payments };
}

describe('plan-fee acknowledgement', () => {
  const e = enrolment([
    pay('aaaa1111-x', 10000, '2026-12-10T09:00:00Z'),
    pay('bbbb2222-x', 5000, '2026-12-11T09:00:00Z', { voidedAt: '2026-12-11T10:00:00Z', voidReason: 'typo' }),
    pay('cccc3333-x', 15000, '2026-12-12T09:00:00Z', { method: 'cash', reference: undefined }),
  ]);
  it('counts this and earlier payments, not voided ones, and what is still owed', () => {
    const first = ackFromPayment(e, 'aaaa1111-x', basics, S, NOW, 'Chika Testperson');
    expect(first).toMatchObject({ kind: 'plan_fees', number: 'ACK-HP-AAAA1111', payerName: 'Chika Testperson', amount: 10000, method: 'Bank transfer', reference: 'REF-aaaa1111-x', paidToDate: 10000, patientName: 'Ada Testperson', hospitalNumber: 'H1' });
    expect(first.stillToPay).toBe(20000);
    const third = ackFromPayment(e, 'cccc3333-x', basics, S, NOW);
    expect(third).toMatchObject({ paidToDate: 25000, stillToPay: 5000, method: 'Cash' });
    expect(third.payerName).toBeUndefined();
  });
  it('a voided or missing payment gets none', () => {
    expect(() => ackFromPayment(e, 'bbbb2222-x', basics, S, NOW)).toThrow(/voided/);
    expect(() => ackFromPayment(e, 'nope', basics, S, NOW)).toThrow(/not found/);
  });
  it('the number is stable for a payment', () => expect(ackNumberForPayment('aaaa1111-2222')).toBe('ACK-HP-AAAA1111'));
});

describe('the PDF', () => {
  it('dates print without a time-zone shift, the issue time in Lagos', () => {
    expect(dayText('2026-12-12')).toBe('12 December 2026');
    expect(lagosTimeText('2026-12-14T23:30:00Z')).toBe('15 December 2026, 00:30');
  });
  it('prints only the rows it has, the amount in words, and the closing words', async () => {
    const a = ackFromApplication(row(), [proof()], S, NOW);
    const labels = ackRows(a).map(r => r[0]);
    expect(labels).toContain('Amount in words');
    expect(labels).not.toContain('Still to pay before care starts');
    const pdf = await renderAckPdf(a);
    const raw = pdf.output();
    expect(raw.startsWith('%PDF')).toBe(true);
    expect(pdf.getNumberOfPages()).toBe(1);
    for (const s of ['ACKNOWLEDGEMENT OF PAYMENT', 'ACK-HC-ABC234', 'NGN 30,000', 'Thirty thousand naira only', 'Chika Testperson', 'Test Practice', 'We acknowledge with thanks']) expect(raw).toContain(s);
    expect(raw).not.toContain('₦');
  });
  it('a plan payment with many rows still fits one page', async () => {
    const e = enrolment([pay('aaaa1111-x', 10000, '2026-12-10T09:00:00Z', { note: 'Part payment; the rest on Friday' })]);
    const pdf = await renderAckPdf(ackFromPayment(e, 'aaaa1111-x', basics, S, NOW, 'Chika Testperson'));
    expect(pdf.getNumberOfPages()).toBe(1);
    expect(pdf.output()).toContain('Still to pay before care starts');
  });
  it('file name and share text', () => {
    const a = ackFromApplication(row(), [proof()], S, NOW);
    expect(ackFileName(a)).toBe('payment-acknowledgement-ack-hc-abc234-ada-testperson.pdf');
    expect(ackShareText(a)).toContain('NGN 30,000 received');
  });
});

// ── The family's pages print the same receipt ────────────────────────────────

describe('family receipts match the staff receipts', () => {
  it('fee page answer -> the same acknowledgement as the staff application', () => {
    const answer: FeeReceiptAnswer = {
      applicant_name: 'Emeka Testperson', fee: 30000, confirmed_at: '2026-12-13T15:00:00Z', confirmed_by_name: 'Nurse Coordinator', note: null,
      proof: { payer_name: 'Chika Testperson', amount: 30000, paid_on: '2026-12-12', reference: 'MNP123', decided_by_name: 'Dr Test' },
    };
    const family = ackFromFeeFacts(feeFactsFromAnswer('HC-ABC234', 'Ada Testperson', answer), practiceOf(S), NOW);
    expect(family).toEqual(ackFromApplication(row(), [proof()], S, NOW));
    const cash = ackFromFeeFacts(feeFactsFromAnswer('HC-ABC234', 'Ada Testperson', { ...answer, proof: null, note: 'Cash, receipt no. 12' }), practiceOf(S), NOW);
    expect(cash).toEqual(ackFromApplication(row({ fee_note: 'Cash, receipt no. 12' }), [], S, NOW));
  });
  it('a fee confirmed late at night is dated by the Lagos calendar', () => {
    expect(lagosDay('2026-12-13T23:30:00Z')).toBe('2026-12-14');
    expect(lagosDay(null)).toBeUndefined();
    expect(ackFromApplication(row({ fee_confirmed_at: '2026-12-13T23:30:00Z' }), [], S, NOW).paidOn).toBe('2026-12-14');
  });
  it('plan link payments (server keys) -> the same acknowledgement as the staff enrolment', () => {
    const pays = [pay('aaaa1111-x', 10000, '2026-12-10T09:00:00Z'), pay('cccc3333-x', 15000, '2026-12-12T09:00:00Z', { method: 'cash', reference: undefined })];
    const e = enrolment(pays);
    const required = 30000;
    const family = ackFromPaymentFacts({ payments: pays.map(p => ({ ...p, payerName: null })), paymentId: 'cccc3333-x', requiredUpfront: required, patientName: 'Ada Testperson', hospitalNumber: 'H1', payerName: null, practice: practiceOf(S), now: NOW });
    expect(family).toEqual(ackFromPayment(e, 'cccc3333-x', basics, S, NOW));
  });
});

describe('the family-receipts migration', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261222100000_home_care_family_receipts.sql'), 'utf8');
  it('adds no table and grants anon nothing new', () => {
    expect(sql).not.toMatch(/CREATE TABLE/i);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.\w+ TO anon/i);
    const anonGrants = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anonGrants).toEqual(['app_home_care_apply_fee', 'app_home_care_link_payment']);
    for (const h of ['app_home_care_fee_receipt', 'app_home_care_link_payment_list']) expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${h}\\([^)]*\\) FROM PUBLIC, anon, authenticated`));
  });
  it('the fee page sends the receipt only once confirmed, never the picture', () => {
    expect(sql).toMatch(/a\.fee_status IS DISTINCT FROM 'confirmed' THEN NULL/);
    const receiptFn = sql.slice(sql.indexOf('FUNCTION public.app_home_care_fee_receipt('), sql.indexOf('$$;', sql.indexOf('FUNCTION public.app_home_care_fee_receipt(')));
    expect(receiptFn).not.toMatch(/'data'|pp\.data/);
  });
  it('the plan link leaves voided payments out', () => expect(sql).toMatch(/\(p ->> 'voidedAt'\) IS NULL/));
  it('the staged copy is the migration', () => {
    let staged: string | null = null;
    try { staged = readFileSync(join(process.cwd(), '..', 'stage5-inputs', 'run-in-supabase-home-care-family-receipts.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql.replace(/\r\n/g, '\n'));
  });
});
