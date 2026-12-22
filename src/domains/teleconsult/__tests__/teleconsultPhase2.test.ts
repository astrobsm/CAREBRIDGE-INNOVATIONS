/**
 * Phase 2 (payment): what can be checked without a database. The SQL itself
 * is exercised against a real Postgres before release (both RLS states).
 * Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { holdLapsed, isActiveBooking, shownBookingStatus, type TeleconsultBooking } from '../types';
import { ackFromTeleconsultFacts, ackNumberForTeleconsult, teleconsultAckProblem } from '../receipt';
import { decisionRefusal, explainTeleconsultError } from '../teleconsultService';
import { proofRefusalText } from '../public/VisitApp';
import { confirmedMessage, heldMessage } from '../content/messages';
import { invoiceNumberFor, invoiceProblem, teleconsultInvoice } from '../staff/invoice';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, 'supabase/migrations/20270108100000_teleconsult_payment.sql'), 'utf8');
const fn = (name: string) => new RegExp(`FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(SQL)?.[0] ?? '';

describe('the payment migration', () => {
  it('anon may run only the three patient functions it replaces or adds, and gets no table', () => {
    const anonFns = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anonFns).toEqual(['app_teleconsult_patient_cancel', 'app_teleconsult_submit_proof', 'app_teleconsult_visit']);
    expect(SQL).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON (TABLE )?public\.teleconsult_\w+[^;]*TO[^;]*\banon\b/);
    expect(SQL).not.toMatch(/CREATE POLICY[^;]*TO (anon|public)/i);
  });
  it('every SECURITY DEFINER function pins its search_path', () => {
    const defs = SQL.split(/CREATE OR REPLACE FUNCTION /).slice(1);
    expect(defs.length).toBeGreaterThan(10);
    for (const d of defs.filter(x => /SECURITY DEFINER/.test(x.slice(0, 500)))) {
      expect(d.slice(0, 500), d.slice(0, 60)).toMatch(/SET search_path = public, pg_temp/);
    }
  });
  it('members read receipts only through RLS and never write them directly', () => {
    expect(SQL).toMatch(/GRANT SELECT ON public\.teleconsult_payment_proofs TO authenticated/);
    expect(SQL).not.toMatch(/GRANT (INSERT|UPDATE|DELETE|ALL)[^;]*teleconsult_payment_proofs[^;]*TO[^;]*\b(authenticated|anon)\b/);
    expect(SQL).toMatch(/REVOKE ALL ON public\.teleconsult_payment_proofs FROM PUBLIC, anon, authenticated;/);
    expect(SQL).not.toMatch(/GRANT UPDATE[^;]*teleconsult_bookings/);
  });
  it('confirming sets the booking and the payment in ONE statement (the paid CHECK is per statement)', () => {
    for (const name of ['app_teleconsult_confirm_payment', 'app_teleconsult_waive']) {
      const body = fn(name);
      expect(body, name).toMatch(/booking_status\s*=\s*'confirmed'/);
      const update = /UPDATE public\.teleconsult_bookings\s+SET[\s\S]*?;/g;
      const confirming = [...body.matchAll(update)].map(m => m[0]).filter(u => /booking_status\s*=\s*'confirmed'/.test(u));
      expect(confirming.length, name).toBeGreaterThan(0);
      for (const u of confirming) expect(u, name).toMatch(/payment_status\s*=/);
    }
  });
  it('the invoice id is given once, by the server', () => {
    expect(fn('app_teleconsult_confirm_payment')).toMatch(/invoice_id = coalesce\(invoice_id, gen_random_uuid\(\)::text\)/);
  });
  it('staff decisions check the payments role', () => {
    for (const name of ['app_teleconsult_confirm_payment', 'app_teleconsult_reject_payment', 'app_teleconsult_refund_proof', 'app_teleconsult_waive', 'app_teleconsult_mark_refunded']) {
      expect(fn(name), name).toMatch(/app_teleconsult_require\('payments', (pp|b)\.hospital_id\)/);
    }
  });
  it('the receipts table is classified in the manual hospital-scoping file, as in the migration', () => {
    const scoping = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');
    expect(scoping).toMatch(/\('teleconsult_payment_proofs',\s+'parent',\s+NULL,\s+NULL,\s+'booking_id',\s+'teleconsult_bookings'\)/);
    expect(SQL).toMatch(/\('teleconsult_payment_proofs', 'parent', NULL, NULL, 'booking_id', 'teleconsult_bookings'\)/);
  });
  it('a missing payment column names this file', () => {
    const e = explainTeleconsultError({ code: '42703', message: 'column teleconsult_bookings.amount_received does not exist' });
    expect(e.message).toContain('20270108100000_teleconsult_payment.sql');
  });
});

describe('the hold rule with receipts and part payments', () => {
  const now = new Date('2027-01-01T10:00:00Z');
  const past = '2027-01-01T09:00:00Z';
  const later = '2027-01-01T11:00:00Z';
  it('a rejected or part-paid hold lapses when its new window ends', () => {
    for (const payment_status of ['rejected', 'underpaid'] as const) {
      expect(holdLapsed({ booking_status: 'held', payment_status, hold_expires_at: past }, now)).toBe(true);
      expect(isActiveBooking({ booking_status: 'held', payment_status, hold_expires_at: past }, now)).toBe(false);
      expect(isActiveBooking({ booking_status: 'held', payment_status, hold_expires_at: later }, now)).toBe(true);
    }
  });
  it('a receipt being checked never lapses', () => {
    const b = { booking_status: 'held' as const, payment_status: 'proof_submitted' as const, hold_expires_at: past };
    expect(holdLapsed(b, now)).toBe(false);
    expect(shownBookingStatus(b, now)).toBe('held');
  });
});

describe('the acknowledgement of payment', () => {
  const facts = { reference: 'TC-ABC123', patientName: 'Ada Test', amount: 15000, payerName: 'Ada Test', paidOn: '2027-01-02', clinicianName: 'Dr Example', startsAt: '2027-01-05T09:00:00Z', confirmedAt: '2027-01-02T10:00:00Z', confirmedBy: 'Accounts' };
  it('carries the booking reference as its number, so reprints match', () => {
    const a = ackFromTeleconsultFacts(facts, new Date('2027-01-03T00:00:00Z'));
    expect(a.number).toBe('ACK-TC-ABC123');
    expect(ackNumberForTeleconsult('TC-ABC123')).toBe(a.number);
    expect(a.kind).toBe('teleconsult');
    expect(a.amount).toBe(15000);
    expect(a.practice.name).toBe('AstroHEALTH');
    expect(a.note).toMatch(/Dr Example/);
    expect(a.note).toMatch(/10:00/); // 09:00Z is 10:00 in Nigeria
  });
  it('is made only for money actually received', () => {
    expect(teleconsultAckProblem({ paymentStatus: 'confirmed', amount: 15000 })).toBeNull();
    expect(teleconsultAckProblem({ paymentStatus: 'refund_due', amount: 15000 })).toBeNull();
    expect(teleconsultAckProblem({ paymentStatus: 'proof_submitted', amount: 0 })).not.toBeNull();
    expect(teleconsultAckProblem({ paymentStatus: 'waived', amount: 0 })).not.toBeNull();
  });
});

describe('the invoice', () => {
  const b = {
    id: 'b1', reference: 'TC-ABC123', hospital_id: 'h1', patient_id: 'p1', invoice_id: '11111111-1111-4111-8111-111111111111',
    payment_status: 'confirmed', amount_received: 15000, fee_quoted: 15000, visit_kind: 'new', clinician_name: 'Dr Example',
    starts_at: '2027-01-05T09:00:00Z', payment_confirmed_at: '2027-01-02T10:00:00Z',
  } as unknown as TeleconsultBooking;
  it('uses the server id and the booking reference, paid by transfer', () => {
    const inv = teleconsultInvoice(b, 'u1', new Date('2027-01-03T00:00:00Z'));
    expect(inv.id).toBe(b.invoice_id);
    expect(inv.invoiceNumber).toBe(invoiceNumberFor('TC-ABC123'));
    expect(inv.status).toBe('paid');
    expect(inv.paymentMethod).toBe('bank_transfer');
    expect(inv.items[0].category).toBe('consultation');
    expect(inv.totalAmount).toBe(15000);
    expect(inv.balance).toBe(0);
  });
  it('waits for a patient record, and is never made for an unpaid or waived booking', () => {
    expect(invoiceProblem(b)).toBeNull();
    expect(invoiceProblem({ ...b, patient_id: null })).toBe('no patient');
    expect(invoiceProblem({ ...b, payment_status: 'waived' })).toBe('not paid');
    expect(invoiceProblem({ ...b, payment_status: 'underpaid' })).toBe('not paid');
    expect(invoiceProblem({ ...b, invoice_id: null })).toBe('no invoice id');
  });
});

describe('refusals in plain words', () => {
  it('staff decisions explain each refusal and say nothing was changed where it matters', () => {
    for (const error of ['already_decided', 'already_paid', 'not_waiting', 'slot_gone', 'time_passed', 'booking_closed', 'booking_active', 'receipt_waiting', 'already_refunded', 'not_refund_due', 'something_new']) {
      expect(decisionRefusal({ error }).length, error).toBeGreaterThan(20);
    }
    expect(decisionRefusal({ error: 'already_decided', by: 'Accounts' })).toMatch(/Accounts/);
    expect(decisionRefusal({ error: 'slot_gone' })).toMatch(/Nothing was changed/);
  });
  it('the patient is told why a receipt was not taken', () => {
    expect(proofRefusalText({ ok: false, error: 'too_many', max: 5 } as never)).toMatch(/5 receipts/);
    expect(proofRefusalText({ ok: false, error: 'already_confirmed' } as never)).toMatch(/already been confirmed/);
    expect(proofRefusalText({ ok: false, error: 'bad_payload', detail: 'amount' } as never).length).toBeGreaterThan(10);
  });
});

describe('WhatsApp messages', () => {
  const f = { patientName: 'Ada Test', reference: 'TC-ABC123', clinicianName: 'Dr Example', startsAt: '2027-01-05T09:00:00Z' };
  it('the confirmed message says paid, or no fee when waived, and never a PIN', () => {
    expect(confirmedMessage(f)).toMatch(/received your payment/);
    expect(confirmedMessage(f, true)).toMatch(/no fee/);
    expect(confirmedMessage(f, true)).not.toMatch(/received your payment/);
    for (const m of [confirmedMessage(f), confirmedMessage(f, true), heldMessage({ ...f, amount: 5000 })]) expect(m).not.toMatch(/your PIN is|PIN: ?\d/i);
  });
});

describe('the patient pages still never load the EMR', () => {
  it('the boot import graph (now with the receipt form and PDF) stays out of the device database, sync and auth', () => {
    const seen = new Set<string>();
    const forbidden: string[] = [];
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/(?:import|export)(?!\s+type\b)([^'";]*)from\s+'(\.[^']+)'/g)) {
        if (/^\s*\{[^}]*\}\s*$/.test(m[1]) && m[1].replace(/[{}\s]/g, '').split(',').filter(Boolean).every(n => /^type\s/.test(n.trim()) || n.startsWith('type'))) continue;
        const base = resolve(dirname(file), m[2]);
        const target = ['.tsx', '.ts', '/index.ts', '/index.tsx'].map(ext => base + ext).find(p => { try { readFileSync(p); return true; } catch { return false; } });
        if (!target) continue;
        const rel = target.replace(/\\/g, '/');
        if (/\/src\/(database|services|contexts|components)\//.test(rel) || /bootEmr/.test(rel) || /\/teleconsult\/staff\//.test(rel)) forbidden.push(rel);
        visit(target);
      }
    };
    visit(join(ROOT, 'src/domains/teleconsult/public/boot.tsx'));
    expect(forbidden).toEqual([]);
    expect([...seen].some(p => /PaymentProofForm/.test(p))).toBe(true);
  });
});
