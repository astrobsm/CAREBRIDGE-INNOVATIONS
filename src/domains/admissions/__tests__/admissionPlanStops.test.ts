/**
 * Stop on the admission plan cancels the item in its own record: what each
 * kind of item does and when, the idempotency checks (never cancels twice),
 * the records changed, the effects recorded after approval and what the
 * review screen says. Pure, plus source checks of the service wiring.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { LabRequest, TreatmentPlan } from '../../../types';
import { NOW, daysAgo } from '../../medications/__tests__/fixtures';
import {
  STOPPED_ON_ADMISSION, applyDecision, approvePlan, buildDraftPlan, decisionLines, newReview,
  type ReviewDecision, type ReviewItem, type ReviewSource,
} from '../plan/admissionPlan';
import {
  NOTHING_TO_CANCEL, cancelNote, cancelledLabRequest, consumableStopCheck, discontinueOrder, discontinuedNutritionPlan,
  fluidTargetStopCheck, infusionStopCheck, investigationStopCheck, labRequestStopCheck, needsSourceChange, nutritionStopCheck,
  planItemStopCheck, stopBadge, stopPlanFor, stopReason, unappliedStops, withEffects,
} from '../plan/stops';

const item = (source: ReviewSource, id: string, extra: Partial<ReviewItem> = {}): ReviewItem => ({
  id, source, group: 'care', category: 'other', title: id, sourceLabel: 'x', ref: { id: id.split(':')[1] ?? id }, ...extra,
});
const decision = (itemId: string, d: ReviewDecision['decision'], extra: Partial<ReviewDecision> = {}): ReviewDecision => ({
  itemId, decision: d, at: NOW.toISOString(), byId: 'dr1', byName: 'Dr Okafor', ...extra,
});
const tp = (orders: TreatmentPlan['orders']): TreatmentPlan => ({
  id: 'tp1', patientId: 'p1', title: 'Leg wound care', clinicalGoals: [], orders, frequency: 'daily', startDate: daysAgo(10),
  status: 'active', createdBy: 'dr1', createdAt: daysAgo(10), updatedAt: daysAgo(10),
});

describe('admission plan Stop: what is cancelled, and when', () => {
  it('a medicine is withdrawn at once; every cancellable source on approval; the rest recorded only, with the reason', () => {
    expect(stopPlanFor(item('prescription', 'rx:rx1|m1')).timing).toBe('now');
    for (const s of ['treatment_plan', 'plan_item', 'lab_request', 'investigation', 'consumables', 'nutrition'] as ReviewSource[]) {
      expect(stopPlanFor(item(s, `${s}:1`)).timing).toBe('approve');
    }
    expect(stopPlanFor(item('fluids', 'fl:f1'))).toMatchObject({ timing: 'approve', will: expect.stringMatching(/infusion is stopped/) });
    expect(stopPlanFor(item('fluids', 'ft:f2'))).toMatchObject({ timing: 'approve', will: expect.stringMatching(/target is cleared/) });
    expect(stopPlanFor(item('lab_request', 'lab:lr1')).will).toBe('The lab request is cancelled');
    for (const s of ['npwt', 'staged_care', 'clerking_plan'] as ReviewSource[]) {
      const p = stopPlanFor(item(s, `${s}:1`));
      expect(p.timing).toBe('record_only');
      expect(p.why).toBeTruthy();
    }
  });

  it('the reason: "Stopped on admission review" plus the doctor\'s, and who cancelled it when', () => {
    expect(stopReason()).toBe(STOPPED_ON_ADMISSION);
    expect(stopReason('  not needed on the ward ')).toBe('Stopped on admission review: not needed on the ward');
    expect(cancelNote(stopReason('repeat tomorrow'), 'Dr Okafor', NOW)).toBe('Cancelled 30 Nov 2026 by Dr Okafor: Stopped on admission review: repeat tomorrow');
    expect(cancelNote('x', undefined, NOW, 'Discontinued')).toBe('Discontinued 30 Nov 2026: x');
  });
});

describe('admission plan Stop: never cancels twice', () => {
  it('lab requests and investigations: open ones are cancelled; cancelled or resulted are left', () => {
    expect(labRequestStopCheck({ status: 'pending' })).toBeNull();
    expect(labRequestStopCheck({ status: 'processing' })).toBeNull();
    expect(labRequestStopCheck({ status: 'cancelled' })).toBe('Lab request already cancelled');
    expect(labRequestStopCheck({ status: 'completed' })).toMatch(new RegExp(`^${NOTHING_TO_CANCEL}: .*resulted`));
    expect(labRequestStopCheck(undefined)).toMatch(new RegExp(`^${NOTHING_TO_CANCEL}`));
    expect(investigationStopCheck({ status: 'requested' })).toBeNull();
    expect(investigationStopCheck({ status: 'sample_collected' })).toBeNull();
    expect(investigationStopCheck({ status: 'cancelled' })).toBe('Investigation already cancelled');
    expect(investigationStopCheck({ status: 'completed' })).toMatch(/^Nothing to cancel/);
  });

  it('consumables: pending or partly dispensed are cancelled; cancelled or fully dispensed are left', () => {
    expect(consumableStopCheck({ status: 'pending' })).toBeNull();
    expect(consumableStopCheck({ status: 'partially_dispensed' })).toBeNull();
    expect(consumableStopCheck({ status: 'cancelled' })).toBe('Consumables request already cancelled');
    expect(consumableStopCheck({ status: 'dispensed' })).toMatch(/^Nothing to cancel: .*dispensed/);
  });

  it('infusions, fluid targets, nutrition plans and clerking items', () => {
    expect(infusionStopCheck({ infusionStatus: 'running' })).toBeNull();
    expect(infusionStopCheck({ infusionStatus: 'stopped' })).toBe('Infusion already stopped');
    expect(infusionStopCheck({ infusionStatus: 'completed' })).toMatch(/^Nothing to cancel: .*ran through/);
    expect(infusionStopCheck({ infusionStatus: 'running', enteredInErrorAt: NOW.toISOString() })).toMatch(/^Nothing to cancel/);
    expect(fluidTargetStopCheck('f2', { id: 'f2' })).toBeNull();
    expect(fluidTargetStopCheck('f2', null)).toBe('Fluid target already cleared');
    expect(fluidTargetStopCheck('f2', { id: 'f9' })).toMatch(/^Nothing to cancel: a newer fluid target/);
    expect(nutritionStopCheck({ status: 'active' })).toBeNull();
    expect(nutritionStopCheck({ status: 'discontinued' })).toBe('Nutrition plan already discontinued');
    expect(nutritionStopCheck({ status: 'completed' })).toMatch(/^Nothing to cancel/);
    expect(planItemStopCheck({ status: 'pending' })).toBeNull();
    expect(planItemStopCheck({ status: 'in_progress' })).toBeNull();
    expect(planItemStopCheck({ status: 'stopped' })).toBe('Clerking item already stopped');
    expect(planItemStopCheck({ status: 'done' })).toMatch(/^Nothing to cancel: .*done/);
  });
});

describe('admission plan Stop: the records changed', () => {
  it('a lab request is cancelled with the status the laboratory screens use', () => {
    const r = { id: 'lr1', status: 'pending', tests: [] } as unknown as LabRequest;
    expect(cancelledLabRequest(r, NOW)).toMatchObject({ id: 'lr1', status: 'cancelled', updatedAt: NOW });
    expect(r.status).toBe('pending');
  });

  it('a nutrition plan is discontinued, ended, with who and why added to its notes', () => {
    const p = discontinuedNutritionPlan({ status: 'active' as const, notes: 'High protein' }, 'Discontinued 30 Nov 2026 by Dr Okafor: Stopped on admission review', NOW);
    expect(p).toMatchObject({ status: 'discontinued', endDate: NOW, updatedAt: NOW });
    expect(p.notes).toBe('High protein\nDiscontinued 30 Nov 2026 by Dr Okafor: Stopped on admission review');
  });

  it('an order of another plan is discontinued once (the others untouched); again changes nothing', () => {
    const src = tp([
      { id: 'o1', category: 'dressing', order: 'Honey dressing', instructions: 'Daily', frequency: 'daily', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(1) },
      { id: 'o2', category: 'activity', order: 'Mobilise', frequency: '', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(1) },
    ]);
    const next = discontinueOrder(src, 'o1', 'Discontinued 30 Nov 2026 by Dr Okafor: Stopped on admission review', NOW)!;
    expect(next.orders[0]).toMatchObject({ status: 'discontinued', endDate: NOW, instructions: 'Daily\nDiscontinued 30 Nov 2026 by Dr Okafor: Stopped on admission review' });
    expect(next.orders[1].status).toBe('active');
    expect(discontinueOrder(next, 'o1', 'again', NOW)).toBeNull();
    expect(discontinueOrder(src, 'missing', 'x', NOW)).toBeNull();
  });
});

describe('admission plan Stop: after approval', () => {
  const ADMISSION = { id: 'adm1', patientId: 'p1', admissionNumber: 'ADM1', admissionDate: NOW };
  const approved = () => {
    const review = newReview({
      admission: ADMISSION,
      labRequests: [{ id: 'lr1', patientId: 'p1', hospitalId: 'h1', tests: [{ id: 't1', name: 'E/U/Cr', category: 'biochemistry', specimen: 'blood' }], priority: 'routine', status: 'pending', requestedBy: 'dr1', requestedAt: daysAgo(1) }] as LabRequest[],
      npwtSessions: [{ id: 'n1', patientId: 'p1', woundLocation: 'Right leg', sessionDate: daysAgo(2), nextChangeDate: daysAgo(-1) } as never],
      treatmentPlans: [tp([{ id: 'o1', category: 'dressing', order: 'Honey dressing', frequency: 'daily', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(1) }])],
    }, NOW, 'dr1');
    let r = review;
    for (const i of review.items) r = applyDecision(r, decision(i.id, i.source === 'treatment_plan' ? 'continue' : 'stop', { note: 'not needed' }));
    const draft = buildDraftPlan({ id: 'plan1', admission: ADMISSION, review: r, createdBy: 'dr1', now: NOW });
    return approvePlan(draft, { id: 'dr1', name: 'Dr Okafor' }, NOW, () => 'o-new');
  };

  it('the stops still to take to their records: approve-time stops only (not continued, not record-only)', () => {
    const p = approved();
    expect(unappliedStops(p.admissionReview).map(i => i.id)).toEqual(['lab:lr1']);
    const lab = p.admissionReview.items.find(i => i.id === 'lab:lr1')!;
    expect(needsSourceChange(lab, decision('lab:lr1', 'stop'))).toBe(true);
    expect(needsSourceChange(lab, decision('lab:lr1', 'stop', { effect: 'Lab request cancelled' }))).toBe(false);
    expect(needsSourceChange(lab, decision('lab:lr1', 'continue'))).toBe(false);
    const order = item('treatment_plan', 'tp:tp1:o1', { ref: { id: 'tp1', orderId: 'o1' } });
    expect(needsSourceChange(order, decision(order.id, 'modify', { newText: 'x' }))).toBe(true);
    expect(needsSourceChange(item('lab_request', 'lab:lr1'), decision('lab:lr1', 'modify', { newText: 'x' }))).toBe(false);
    expect(needsSourceChange(item('prescription', 'rx:a|b'), decision('rx:a|b', 'stop'))).toBe(false);
  });

  it('records each effect on its decision, keeps an earlier one, lists them in the description; nothing left to apply', () => {
    const p = approved();
    const once = withEffects(p, { 'lab:lr1': 'Lab request cancelled' }, NOW);
    expect(once.admissionReview.decisions.find(d => d.itemId === 'lab:lr1')?.effect).toBe('Lab request cancelled');
    expect(once.description!.split('\n')[0]).toMatch(/^Approved by Dr Okafor on /);
    expect(once.description).toContain('Stopped: E/U/Cr — not needed — Lab request cancelled');
    expect(unappliedStops(once.admissionReview)).toEqual([]);
    const again = withEffects(once, { 'lab:lr1': 'Lab request already cancelled' }, NOW);
    expect(again.admissionReview.decisions.find(d => d.itemId === 'lab:lr1')?.effect).toBe('Lab request cancelled');
    expect(withEffects(p, {}, NOW)).toBe(p);
    expect(decisionLines(once.admissionReview).some(l => /^Stopped: NPWT/.test(l))).toBe(true);
  });
});

describe('admission plan Stop: what the review screen says', () => {
  const lab = item('lab_request', 'lab:lr1');
  it('before approval: "Will be cancelled when you approve"; after: "Cancelled" or "Nothing to cancel"', () => {
    expect(stopBadge(lab, decision(lab.id, 'stop'), 'pending_review')).toEqual({ label: 'Will be cancelled when you approve', tone: 'pending', text: 'The lab request is cancelled' });
    expect(stopBadge(lab, decision(lab.id, 'stop', { effect: 'Lab request cancelled' }), 'approved')).toMatchObject({ label: 'Cancelled', tone: 'done' });
    expect(stopBadge(lab, decision(lab.id, 'stop', { effect: 'Lab request already cancelled' }), 'approved')).toMatchObject({ label: 'Cancelled' });
    expect(stopBadge(lab, decision(lab.id, 'stop', { effect: 'Nothing to cancel: the lab request was already resulted' }), 'approved'))
      .toEqual({ label: 'Nothing to cancel', tone: 'info', text: 'the lab request was already resulted' });
    expect(stopBadge(lab, decision(lab.id, 'stop'), 'approved')).toMatchObject({ label: 'Not yet cancelled', tone: 'warn' });
  });
  it('record-only items say so; medicines, continued items and added orders show no stop line', () => {
    expect(stopBadge(item('npwt', 'npwt:n1'), decision('npwt:n1', 'stop'), 'pending_review')).toMatchObject({ label: 'Recorded only', text: expect.stringMatching(/NPWT/) });
    expect(stopBadge(item('staged_care', 'sc:pr1'), decision('sc:pr1', 'stop'), 'approved')).toMatchObject({ label: 'Recorded only' });
    expect(stopBadge(item('prescription', 'rx:a|b'), decision('rx:a|b', 'stop', { effect: 'Withdrawn on the medication chart' }), 'pending_review')).toBeNull();
    expect(stopBadge(lab, decision(lab.id, 'continue'), 'pending_review')).toBeNull();
    expect(stopBadge(lab, undefined, 'pending_review')).toBeNull();
  });
});

describe('admission plan Stop: wiring to each domain\'s own path', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
  const service = src('../plan/service.ts');
  it('uses each domain\'s cancel / stop path with the admission reason', () => {
    expect(service).toMatch(/withdrawMedication\(prescriptionId, lineRef, reason, user\)/);
    expect(service).toMatch(/updateTracked\('plan', id, 'stopped', reason, user\)/);
    expect(service).toMatch(/investigationLabService\.updateStatus\(id, 'cancelled', user\.id, byName, note\)/);
    expect(service).toMatch(/cancelConsumableRequest\(id, reason, user\)/);
    expect(service).toMatch(/finishInfusion\(id, 'stopped', given, now\.toISOString\(\)/);
    expect(service).toMatch(/setFluidTarget\(\{[^}]*kind: 'cleared', reason \}, user\)/);
    expect(service).toMatch(/cancelledLabRequest\(r!, now\)/);
    expect(service).toMatch(/discontinuedNutritionPlan\(p!, note, now\)/);
    expect(service).toMatch(/const reason = stopReason\(d\.note\)/);
  });
  it('approving again only re-applies the stops (idempotent); each step checks the record first', () => {
    expect(service).toMatch(/if \(plan\.admissionReview\.state === 'approved'\) return applyApprovedStops\(planId, user\)/);
    expect(service).toMatch(/if \(!d \|\| !needsSourceChange\(item, d\)\) continue/);
    for (const check of ['planItemStopCheck', 'labRequestStopCheck', 'investigationStopCheck', 'consumableStopCheck', 'nutritionStopCheck', 'infusionStopCheck', 'fluidTargetStopCheck']) {
      expect(service).toMatch(new RegExp(`const skip = ${check}\\(`));
    }
  });
  it('the investigation service records the cancelling note', () => {
    expect(src('../../../services/investigationLabService.ts')).toMatch(/case 'cancelled':\s*\r?\n\s*if \(note\?\.trim\(\)\) updateData\.notes = /);
  });
  it('the review screen shows the stop status and offers to apply stops that failed', () => {
    const ui = src('../plan/components/AdmissionPlanReview.tsx');
    expect(ui).toMatch(/stopBadge\(item, d, review\.state\)/);
    expect(ui).toMatch(/applyApprovedStops\(plan\.id, user!\)/);
    expect(ui).toMatch(/when you approve/);
  });
});
