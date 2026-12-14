/**
 * 2-weekly or monthly plan, chosen by the family on the link, paid up front,
 * renewed with a reminder from 72 hours before it ends (owner, 14 Dec 2026).
 * Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { agreementVersionFor, documentHash, feeSummaryText, patientDocument, patientOptionsSnapshot, periodEnd } from '../documents';
import { feeSummary, planOptionTotals } from '../fees';
import { signatureCurrent } from '../lifecycle';
import { acceptSignature, newEnrolment, type SubmissionRow } from '../model';
import { openedSnapshot, signFormToPayload } from '../public/HomeCareLinkApp';
import { markRenewalReminderSent, recordRenewal, renewalAmount, renewalReminderText, renewalState } from '../renewal';
import { DEFAULT_SETTINGS } from '../settings';
import type { HomeCareEnrolment, HomeCarePayment, PatientLinkDocument } from '../types';
import { patientPayloadProblem, patientRequirementsOf } from '../validate';

const NOW = new Date('2026-12-15T10:00:00Z');
const actor = { id: 'u1', name: 'Nurse Test' };
const S = { ...DEFAULT_SETTINGS, practiceName: 'Test Practice' };
const P = { firstName: 'Ada', lastName: 'Testperson', hospitalNumber: 'H1', dateOfBirth: '1960-01-01' };

const base = (fees: HomeCareEnrolment['fees'] = { planOptions: true }): HomeCareEnrolment => ({
  ...newEnrolment({ id: 'e1', patientId: 'p1', actor, settings: S, now: NOW }),
  team: [{ id: 'm1', role: 'nurse', source: 'external', name: 'Nurse Testperson', visitsPerWeek: 3, feePerVisit: 10000, isLead: true }],
  schedule: { startDate: '2026-12-20' },
  fees: { ...fees, coordinationFee: { amount: 20000, basis: 'one_off' } },
});

const sig = 'data:image/png;base64,iVBORw0KGgo' + 'A'.repeat(400);
const form = (doc: PatientLinkDocument) => ({
  name: 'Ada Testperson', capacity: 'patient', relationship: '', reason: '', phone: '', parentalResponsibility: false, childAssent: '',
  lacksCapacity: '', capacityConcern: '', kinRank: '', noHigherKin: false, clauses: doc.agreement.clauses.map(c => c.id), ypName: '', ypUnable: false, ypReason: '',
}) as never;

const submission = (payload: ReturnType<typeof signFormToPayload>, linkHash: string): SubmissionRow => ({
  id: 'sub1', share_id: 's1', enrolment_id: 'e1', patient_id: 'p1', kind: 'patient', recipient_key: 'patient', submitter_name: 'Ada Testperson', submitter_phone: null,
  content_hash: linkHash, ip: '10.0.0.1', user_agent: 'test', submitted_at: NOW.toISOString(), payload, status: 'pending',
});

describe('fees with plan options', () => {
  it('new enrolments offer the two plans', () => {
    expect(newEnrolment({ id: 'x', patientId: 'p', actor, settings: S, now: NOW }).fees.planOptions).toBe(true);
  });

  it('2-weekly until chosen; monthly = 4 weeks; both paid in full up front; one-offs only once', () => {
    expect(feeSummary(base())).toMatchObject({ weeks: 2, packageTotal: 80000, requiredUpfront: 80000 });
    expect(feeSummary(base({ planOptions: true, planChoice: 'monthly', terms: 'first_period', periodWeeks: 1 }))).toMatchObject({ weeks: 4, packageTotal: 140000, requiredUpfront: 140000 });
    expect(planOptionTotals(base())).toEqual([
      { id: '2_weekly', label: '2-weekly plan', weeks: 2, total: 80000, renewal: 60000, perWeek: 30000 },
      { id: 'monthly', label: 'Monthly plan', weeks: 4, total: 140000, renewal: 120000, perWeek: 30000 },
    ]);
    expect(feeSummary(base()).upfrontLabel).toMatch(/whole 2-week plan .* each renewal is paid before the next 2 weeks/);
  });

  it('without plan options nothing changes (the schedule sets the length)', () => {
    const e = { ...base({}), schedule: { startDate: '2026-12-20', durationWeeks: 6 } };
    expect(feeSummary(e)).toMatchObject({ weeks: 6, packageTotal: 200000 });
    expect(patientDocument(e, P, S, NOW).planOption).toBeUndefined();
  });

  it('the WhatsApp summary lists both plans until one is chosen', () => {
    const t = feeSummaryText(base(), P, S);
    expect(t).toContain('2-weekly plan (2 weeks): ₦80,000, then ₦60,000 each renewal');
    expect(t).toContain('Monthly plan (4 weeks): ₦140,000, then ₦120,000 each renewal');
    expect(feeSummaryText(base({ planOptions: true, planChoice: 'monthly' }), P, S)).toContain('Monthly plan (4 weeks): ₦140,000');
  });
});

describe('the link: one signed document per plan', () => {
  const snap = patientOptionsSnapshot(base(), P, S, NOW);

  it('carries both plans, each a complete document with its own hash; the first is the link\'s own', () => {
    expect(snap.options?.map(o => [o.id, o.weeks, o.total])).toEqual([['2_weekly', 2, 80000], ['monthly', 4, 140000]]);
    for (const o of snap.options!) expect(documentHash(o.document)).toBe(o.contentHash);
    expect(snap.contentHash).toBe(snap.options![0].contentHash);
    expect(snap.options![1].document.planOption).toEqual({ id: 'monthly', label: 'Monthly plan', weeks: 4, total: 140000 });
    expect(snap.options![1].document.schedule).toMatchObject({ startDate: '2026-12-20', endDate: '2027-01-16', weeks: 4 });
    expect(snap.options![0].document.schedule.endDate).toBe('2027-01-02');
    expect(snap.options![1].document.agreement.sections.flatMap(x => x.paragraphs).join(' ')).toContain('for 4 week(s)');
    expect(new TextEncoder().encode(JSON.stringify(snap)).length).toBeLessThan(500_000);
  });

  it('the page checks every plan against its hash', () => {
    expect(openedSnapshot(snap, snap.contentHash).hashOk).toBe(true);
    const bad = JSON.parse(JSON.stringify(snap)); bad.options[1].document.fees.packageTotal = 1;
    expect(openedSnapshot(bad, snap.contentHash).hashOk).toBe(false);
    expect(openedSnapshot(snap, 'f'.repeat(64)).hashOk).toBe(false);
  });

  it('signing a plan sends its choice and hash; the checks follow that document', () => {
    const m = snap.options![1];
    const pay = signFormToPayload(form(m.document), sig, m.document, m.contentHash, 'test');
    expect(pay).toMatchObject({ planChoice: 'monthly', contentHash: m.contentHash });
    expect(patientPayloadProblem(pay, patientRequirementsOf(m.document, m.contentHash))).toBeNull();
    expect(patientPayloadProblem({ ...pay, planChoice: '2_weekly' }, patientRequirementsOf(m.document, m.contentHash))).toBe('plan choice');
    const plainDoc = patientDocument(base({}), P, S, NOW);
    const plainPay = signFormToPayload(form(plainDoc), sig, plainDoc, documentHash(plainDoc));
    expect(plainPay.planChoice).toBeUndefined();
    expect(patientPayloadProblem({ ...plainPay, planChoice: 'monthly' }, patientRequirementsOf(plainDoc, documentHash(plainDoc)))).toMatch(/unknown field/);
  });

  it('accepting the monthly signature records the choice, and the signature stays current', () => {
    const m = snap.options![1];
    const pay = signFormToPayload(form(m.document), sig, m.document, m.contentHash, 'test');
    const e = acceptSignature(base(), submission(pay, snap.contentHash), actor, NOW);
    expect(e.fees.planChoice).toBe('monthly');
    expect(e.agreement?.contentHash).toBe(m.contentHash);
    const current = documentHash(patientDocument(e, P, S, NOW, agreementVersionFor(e)));
    expect(current).toBe(m.contentHash);
    expect(signatureCurrent(e, current)).toBe(true);
    expect(e.requiredUpfront).toBe(140000);
    expect(e.history.some(h => /Monthly plan chosen/.test(h.note ?? ''))).toBe(true);
  });

  it('an older page that signs without a choice = the first plan (2-weekly), still current', () => {
    const f = snap.options![0];
    const { planChoice: _c, ...pay } = signFormToPayload(form(f.document), sig, f.document, f.contentHash);
    const e = acceptSignature(base(), submission(pay, snap.contentHash), actor, NOW);
    expect(e.fees.planChoice).toBe('2_weekly');
    expect(signatureCurrent(e, documentHash(patientDocument(e, P, S, NOW, agreementVersionFor(e))))).toBe(true);
  });
});

describe('renewal', () => {
  const active = (choice: 'monthly' | '2_weekly' = 'monthly'): HomeCareEnrolment => ({ ...base({ planOptions: true, planChoice: choice }), status: 'active', activatedAt: '2026-12-20T09:00:00Z' });
  const at = (s: string) => new Date(s);
  const payment = (amount: number): HomeCarePayment => ({ id: 'pay-r1', amount, date: '2027-01-14', method: 'transfer', reference: 'TRF-9', receivedBy: 'u1', receivedByName: 'Nurse Test', recordedAt: '' });

  it('nothing to renew without a chosen plan or before care starts', () => {
    expect(renewalState({ ...active(), status: 'paid' }, NOW)).toBeNull();
    expect(renewalState({ ...active(), fees: { planOptions: true } }, NOW)).toBeNull();
    expect(renewalState({ ...active(), fees: {} }, NOW)).toBeNull();
  });

  it('runs from the start date; due from 72 hours before the end; ended after it', () => {
    const e = active();
    expect(periodEnd('2026-12-20', 4)).toBe('2027-01-16');
    expect(renewalState(e, at('2027-01-13T12:00:00'))).toMatchObject({ periodStart: '2026-12-20', periodEnd: '2027-01-16', state: 'ok', amount: 120000, next: { start: '2027-01-17', end: '2027-02-13' } });
    expect(renewalState(e, at('2027-01-14T00:00:00'))?.state).toBe('due');
    expect(renewalState(e, at('2027-01-16T23:00:00'))?.state).toBe('due');
    expect(renewalState(e, at('2027-01-17T00:00:01'))?.state).toBe('ended');
    expect(renewalAmount(active('2_weekly'))).toBe(60000);
  });

  it('the reminder: plan, end, amount for the next period, bank details; marked sent for this period only', () => {
    const e = active();
    const r = renewalState(e, at('2027-01-14T09:00:00'))!;
    const t = renewalReminderText(r, { recipientName: 'Emeka Testperson', patientName: 'Ada Testperson', practiceName: 'Test Practice', signedBy: 'Nurse Test', bankName: 'Test Bank', accountName: 'Test Practice', accountNumber: '0000000001' });
    expect(t).toMatch(/^Dear Emeka Testperson,/);
    expect(t).toContain("Ada Testperson's monthly plan with Test Practice ends on Saturday 16 January 2027");
    expect(t).toContain('₦120,000 for the next 4 weeks (Sunday 17 January 2027 to Saturday 13 February 2027), paid up front');
    expect(t).toContain('Account number: 0000000001');
    const sent = markRenewalReminderSent(e, r, actor, at('2027-01-14T09:00:00'));
    expect(renewalState(sent, at('2027-01-14T10:00:00'))?.reminderSent).toBe(true);
    const renewed = recordRenewal(sent, payment(120000), actor, at('2027-01-15T10:00:00'));
    expect(renewalState(renewed, at('2027-02-11T10:00:00'))).toMatchObject({ periodStart: '2027-01-17', periodEnd: '2027-02-13', state: 'due', reminderSent: false, renewals: 1 });
  });

  it('a renewal records the payment and one more period; the signature is untouched', () => {
    const e = { ...active(), agreement: { contentHash: 'a'.repeat(64) } as HomeCareEnrolment['agreement'] };
    const before = documentHash(patientDocument(e, P, S, NOW, agreementVersionFor(e)));
    const r = recordRenewal(e, payment(120000), actor, at('2027-01-15T10:00:00'));
    expect(r.payments.map(p => p.id)).toEqual(['pay-r1']);
    expect(r.renewals).toEqual([expect.objectContaining({ plan: 'monthly', periodStart: '2027-01-17', periodEnd: '2027-02-13', amount: 120000, paymentId: 'pay-r1' })]);
    expect(r.history.at(-1)?.note).toContain('Monthly plan renewed');
    expect(documentHash(patientDocument(r, P, S, NOW, agreementVersionFor(r)))).toBe(before);
    expect(() => recordRenewal({ ...e, status: 'paid' }, payment(1), actor, NOW)).toThrow();
    expect(() => recordRenewal(e, { ...payment(1), reference: '' }, actor, NOW)).toThrow(/reference/);
  });
});
