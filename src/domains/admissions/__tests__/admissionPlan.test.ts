/**
 * The admission plan review: importing everything current on admission,
 * refreshing it, the doctor's decisions, completeness, approval and the
 * Today task. Pure (no Dexie).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Admission, Investigation, LabRequest, TreatmentPlan } from '../../../types';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clinical/clerking/records';
import type { ClerkingPlanRecord } from '../../clinical/clerkingPlan/records';
import type { FluidBalanceEntry } from '../../fluids/types';
import type { ConsumableRequest } from '../../consumables/types';
import { NOW, ae, daysAgo, med, rx } from '../../medications/__tests__/fixtures';
import { gatherTasks } from '../../dashboard/todayAgenda';
import {
  AdmissionPlanError, STOPPED_ON_ADMISSION, addOrder, admissionPlanTitle, admissionReviewTasks, applyDecision, approvePlan,
  buildDraftPlan, buildReviewItems, decisionLines, isComplete, newReview, ordersFromReview, planForAdmission, refreshReview,
  removeAddedOrder, reviewProgress, undecidedItems, type AdmissionReview, type ReviewDecision, type ReviewSources,
} from '../plan/admissionPlan';

const ADMISSION = { id: 'adm1', patientId: 'p1', admissionNumber: 'ADM26110001', admissionDate: NOW, allergies: ['Sulfonamides'] };
let n = 0;
const newId = () => `o-${++n}`;
const DR = { id: 'dr1', name: 'Dr Okafor', role: 'consultant' };
const decision = (itemId: string, d: ReviewDecision['decision'], extra: Partial<ReviewDecision> = {}): ReviewDecision => ({
  itemId, decision: d, at: NOW.toISOString(), byId: 'dr1', byName: 'Dr Okafor', ...extra,
});

const plan = (p: Partial<TreatmentPlan> & { id: string }): TreatmentPlan => ({
  patientId: 'p1', title: 'Leg wound care', clinicalGoals: [], orders: [], frequency: 'daily', startDate: daysAgo(10),
  status: 'active', createdBy: 'dr1', createdAt: daysAgo(10), updatedAt: daysAgo(10), ...p,
});

function sources(extra: Partial<ReviewSources> = {}): ReviewSources {
  return {
    patient: { allergies: ['Penicillin'] },
    admission: ADMISSION,
    prescriptions: [
      rx('rx1', daysAgo(2), [
        med({ id: 'm1', name: 'Ceftriaxone', dosage: '1g', route: 'intravenous', frequency: '12 hourly', duration: '5 days', isDispensed: true }),
        med({ id: 'm2', name: 'Paracetamol', dosage: '1g', route: 'oral', frequency: 'tds', duration: '5 days', heldAt: daysAgo(0.2).toISOString(), heldReason: 'rash', heldKind: 'review' }),
        med({ id: 'm3', name: 'Ibuprofen', withdrawnAt: daysAgo(1).toISOString(), withdrawnReason: 'gastritis' }),
      ]),
      rx('rx0', daysAgo(40), [med({ id: 'm0', name: 'Amoxicillin', duration: '5 days' })]),
    ],
    adverseEvents: [ae({ id: 'ae1', drug: 'Amoxicillin' })],
    nameOf: id => (id === 'dr1' ? 'Dr Okafor' : undefined),
    ...extra,
  };
}

describe('admission plan: importing what is current', () => {
  it('imports every running medicine line, skips withdrawn and completed ones, marks held and dispensed', () => {
    const b = buildReviewItems(sources(), NOW);
    const meds = b.items.filter(i => i.group === 'medicines');
    expect(meds.map(i => i.title)).toEqual(['Ceftriaxone', 'Paracetamol']);
    const cef = meds[0];
    expect(cef.id).toBe('rx:rx1|m1');
    expect(cef.ref).toEqual({ id: 'rx1', lineRef: 'm1' });
    expect(cef.detail).toBe('1g · intravenous · 12 hourly · for 5 days');
    expect(cef.sourceLabel).toMatch(/^Prescription .* · Dr Okafor$/);
    expect(cef.flags).toContain('Dispensed');
    const para = meds[1];
    expect(para.flags?.some(f => /^Held — awaiting senior review .*: rash$/.test(f))).toBe(true);
    expect(para.flags).toContain('Not yet dispensed');
    expect(para.warning).toBe(true);
  });

  it('warns on a medicine related to an allergy or a reaction, and lists allergies and reactions as a header (not orders)', () => {
    const b = buildReviewItems(sources({
      prescriptions: [rx('rx2', daysAgo(1), [med({ id: 'a1', name: 'Amoxicillin', duration: '7 days' })])],
    }), NOW);
    expect(b.items[0].warning).toBe(true);
    expect(b.items[0].flags?.some(f => f.startsWith('⚠') && /Penicillin/.test(f))).toBe(true);
    expect(b.warnings).toEqual(expect.arrayContaining(['Allergy: Penicillin', 'Allergy: Sulfonamides']));
    expect(b.warnings.some(w => /^Reaction: Amoxicillin/.test(w))).toBe(true);
    expect(b.items.some(i => /Penicillin|Sulfonamides/.test(i.title))).toBe(false);
  });

  it('imports active orders of other active treatment plans, not this admission plan, discontinued orders or a medicine already prescribed', () => {
    const b = buildReviewItems(sources({
      treatmentPlans: [
        plan({ id: 'tp1', orders: [
          { id: 'o1', category: 'dressing', order: 'Honey dressing right leg', frequency: 'daily', duration: '2 weeks', priority: 'routine', status: 'active', startDate: daysAgo(10) },
          { id: 'o2', category: 'activity', order: 'Bed rest', frequency: '', duration: '', priority: 'routine', status: 'discontinued', startDate: daysAgo(10) },
          { id: 'o3', category: 'medication', order: 'Ceftriaxone 1g IV 12 hourly', frequency: '', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(10) },
          { id: 'o4', category: 'medication', order: 'Zinc sulphate 20mg daily', frequency: 'daily', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(10) },
        ] }),
        plan({ id: 'tp2', status: 'completed', orders: [{ id: 'x', category: 'nutrition', order: 'High protein', frequency: '', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(10) }] }),
        plan({ id: 'adm-plan', relatedEntityType: 'admission', relatedEntityId: 'adm0', orders: [{ id: 'y', category: 'monitoring', order: 'Vitals 4 hourly', frequency: '', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(10) }] }),
      ],
    }), NOW);
    const fromPlans = b.items.filter(i => i.source === 'treatment_plan');
    expect(fromPlans.map(i => i.title)).toEqual(['Honey dressing right leg', 'Zinc sulphate 20mg daily']);
    expect(fromPlans[0]).toMatchObject({ category: 'dressing', group: 'care', ref: { id: 'tp1', orderId: 'o1' } });
    expect(fromPlans[1].rxDraft?.name).toBe('Zinc sulphate 20mg daily');
    expect(fromPlans[1].group).toBe('medicines');
  });

  it('imports open investigations, lab requests and accepted clerking items, staged care, fluids, nutrition, NPWT and consumables', () => {
    const problems: ClinicalProblem[] = [
      { id: 'pr1', patientId: 'p1', encounterId: 'e1', suggestionId: 's1', label: 'Infected TKA', reasons: [], dangerous: false, status: 'active', createdAt: daysAgo(50).toISOString(), updatedAt: daysAgo(1).toISOString(),
        pathway: { templateId: 'fri_pji_two_stage', label: 'FRI', startedAt: daysAgo(49).toISOString(), stageId: 'antibiotics', stageStartedAt: daysAgo(20).toISOString(), history: [], status: 'active' } },
      { id: 'pr2', patientId: 'p1', encounterId: 'e1', suggestionId: 's2', label: 'Anaemia', reasons: [], dangerous: false, status: 'resolved', createdAt: daysAgo(50).toISOString(), updatedAt: daysAgo(1).toISOString() },
    ];
    const planItems: ClinicalPlanItem[] = [
      { id: 'pi1', patientId: 'p1', encounterId: 'e1', suggestionId: 'x1', kind: 'investigation', text: 'Wound swab m/c/s', status: 'pending', problemId: 'pr1', createdAt: daysAgo(3).toISOString(), updatedAt: daysAgo(3).toISOString() },
      { id: 'pi2', patientId: 'p1', encounterId: 'e1', suggestionId: 'x2', kind: 'treatment', text: 'Elevate the limb', status: 'in_progress', createdAt: daysAgo(3).toISOString(), updatedAt: daysAgo(3).toISOString() },
      { id: 'pi3', patientId: 'p1', encounterId: 'e1', suggestionId: 'x3', kind: 'investigation', text: 'FBC', status: 'done', createdAt: daysAgo(3).toISOString(), updatedAt: daysAgo(3).toISOString() },
      { id: 'pi4', patientId: 'p1', encounterId: 'e1', suggestionId: 'x4', kind: 'investigation', text: 'CRP', status: 'pending', createdAt: daysAgo(3).toISOString(), updatedAt: daysAgo(3).toISOString() },
    ];
    const labRequests = [
      { id: 'lr1', patientId: 'p1', hospitalId: 'h1', tests: [{ id: 't1', name: 'E/U/Cr', category: 'biochemistry', specimen: 'blood' }], priority: 'urgent', status: 'pending', requestedBy: 'dr1', requestedAt: daysAgo(1) },
      { id: 'lr2', patientId: 'p1', hospitalId: 'h1', tests: [{ id: 't2', name: 'FBC', category: 'haematology', specimen: 'blood' }], priority: 'routine', status: 'completed', requestedBy: 'dr1', requestedAt: daysAgo(1) },
    ] as LabRequest[];
    const investigations = [
      { id: 'inv1', patientId: 'p1', hospitalId: 'h1', type: 'crp', typeName: 'C-reactive protein', category: 'laboratory', priority: 'routine', status: 'requested', requestedBy: 'dr1', requestedAt: daysAgo(1), planItemId: 'pi4', createdAt: daysAgo(1), updatedAt: daysAgo(1) },
      { id: 'inv2', patientId: 'p1', hospitalId: 'h1', type: 'xray', typeName: 'X-ray knee', category: 'radiology', priority: 'routine', status: 'completed', requestedBy: 'dr1', requestedAt: daysAgo(1), createdAt: daysAgo(1), updatedAt: daysAgo(1) },
    ] as Investigation[];
    const fluidEntries = [
      { id: 'f1', patientId: 'p1', direction: 'in', category: 'iv_fluid', fluidType: 'normal_saline', at: daysAgo(0.1).toISOString(), startedAt: daysAgo(0.1).toISOString(), rateMlPerHour: 125, infusionStatus: 'running', recordedBy: 'n1', createdAt: '', updatedAt: '' },
      { id: 'f2', patientId: 'p1', direction: 'target', category: 'target', at: daysAgo(1).toISOString(), targetMlPerDay: 2500, targetKind: 'target', recordedBy: 'dr1', createdAt: daysAgo(1).toISOString(), updatedAt: '' },
    ] as FluidBalanceEntry[];
    const consumableRequests = [
      { id: 'c1', patientId: 'p1', lines: [{ id: 'l1', itemId: 'x', name: 'IV cannula', variant: '20G', quantity: 2, unit: 'pcs', sourcing: 'in_hospital' }, { id: 'l2', itemId: 'y', name: 'Giving set', quantity: 1, unit: 'pcs', sourcing: 'in_hospital', dispensed: true }], status: 'partially_dispensed', requestedBy: 'n1', createdAt: daysAgo(1).toISOString(), updatedAt: '' },
      { id: 'c2', patientId: 'p1', lines: [{ id: 'l3', itemId: 'z', name: 'Gauze', quantity: 5, unit: 'packs', sourcing: 'in_hospital' }], status: 'cancelled', requestedBy: 'n1', createdAt: daysAgo(1).toISOString(), updatedAt: '' },
    ] as ConsumableRequest[];
    const b = buildReviewItems(sources({
      problems, planItems, labRequests, investigations, fluidEntries, consumableRequests,
      nutritionPlans: [{ id: 'np1', patientId: 'p1', status: 'active', calorieTarget: 2200, proteinTarget: 110, fluidTarget: 2000, startDate: daysAgo(3) } as never],
      npwtSessions: [{ id: 'n1', patientId: 'p1', woundLocation: 'Right leg', sessionDate: daysAgo(2), nextChangeDate: daysAgo(-1), pressureSetting: 125, therapyMode: 'continuous', cycleNumber: 2 } as never],
    }), NOW);
    const titles = b.items.map(i => i.title);
    expect(titles).toContain('Wound swab m/c/s');
    expect(titles).toContain('Elevate the limb');
    expect(titles).not.toContain('FBC');
    expect(titles).not.toContain('CRP'); // answered by the open investigation, listed once
    expect(titles).toContain('C-reactive protein');
    expect(titles).not.toContain('X-ray knee');
    expect(titles).toContain('E/U/Cr');
    expect(b.items.find(i => i.source === 'staged_care')?.title).toMatch(/Infection control \(antibiotics\), day 20/);
    expect(b.items.find(i => i.source === 'staged_care')?.detail).toMatch(/^For Infected TKA · Next: /);
    expect(titles.some(t => /^IV infusion running/.test(t))).toBe(true);
    expect(titles).toContain('Fluid target: 2500 mL/day');
    expect(titles).toContain('Nutrition plan: 2200 kcal and 110 g protein a day');
    expect(titles.some(t => /^NPWT · Right leg: next dressing change/.test(t))).toBe(true);
    expect(titles).toContain('IV cannula 20G ×2');
    expect(titles).not.toContain('Gauze ×5');
    expect(b.problems).toEqual(['Infected TKA']);
  });

  it('imports the latest approved clerking plan (last 30 days), skipping a medicine already prescribed', () => {
    const cp = (id: string, at: Date, lines: Array<{ id: string; section: string; text: string; medication?: { drug: string; dose: string; route: string; frequency: string; duration: string; cautions: string[] } }>) => ({
      id, patientId: 'p1', approvals: [{ version: 1, at: at.toISOString(), by: 'dr1', byName: 'Dr Okafor', lines: lines.map(l => ({ ...l, source: { kind: 'rule' } })) }],
    }) as unknown as ClerkingPlanRecord;
    const b = buildReviewItems(sources({
      clerkingPlans: [
        cp('old', daysAgo(60), [{ id: 'l0', section: 'nutrition', text: 'Old diet' }]),
        cp('cp1', daysAgo(2), [
          { id: 'l1', section: 'nutrition', text: 'High-protein diet with zinc' },
          { id: 'l2', section: 'medications', text: 'Ceftriaxone 1 g IV 12 hourly', medication: { drug: 'Ceftriaxone', dose: '1 g', route: 'IV', frequency: '12 hourly', duration: '5 days', cautions: [] } },
          { id: 'l3', section: 'medications', text: 'Metronidazole 500 mg IV 8 hourly', medication: { drug: 'Metronidazole', dose: '500 mg', route: 'IV', frequency: '8 hourly', duration: '5 days', cautions: [] } },
          { id: 'l4', section: 'investigations', text: 'FBC' },
          { id: 'l5', section: 'monitoring', text: 'Vitals 4 hourly' },
        ]),
      ],
    }), NOW);
    const cps = b.items.filter(i => i.source === 'clerking_plan');
    expect(cps.map(i => i.title)).toEqual(['High-protein diet with zinc', 'Metronidazole 500 mg IV 8 hourly', 'Vitals 4 hourly']);
    expect(cps[1].rxDraft).toEqual({ name: 'Metronidazole', dosage: '500 mg', route: 'IV', frequency: '8 hourly', duration: '5 days' });
    expect(cps[0].sourceLabel).toMatch(/^Clerking plan v1 approved .* · Dr Okafor$/);
  });

  it('nothing current: an empty list (the doctor adds the orders)', () => {
    const b = buildReviewItems({ admission: ADMISSION }, NOW);
    expect(b.items).toEqual([]);
    expect(b.warnings).toEqual(['Allergy: Sulfonamides']);
  });
});

describe('admission plan: the draft, decisions and approval', () => {
  const draft = () => buildDraftPlan({ id: 'plan1', admission: ADMISSION, review: newReview(sources({
    treatmentPlans: [plan({ id: 'tp1', orders: [{ id: 'o1', category: 'dressing', order: 'Honey dressing', frequency: 'daily', duration: '', priority: 'routine', status: 'active', startDate: daysAgo(1) }] })],
  }), NOW, 'dr1'), createdBy: 'dr1', now: NOW });

  it('drafts a plan pending review, linked to the admission', () => {
    const p = draft();
    expect(p).toMatchObject({ status: 'pending_review', relatedEntityType: 'admission', relatedEntityId: 'adm1', patientId: 'p1', orders: [] });
    expect(p.title).toBe(admissionPlanTitle(NOW));
    expect(p.title).toMatch(/^Admission plan — 30 Nov 2026$/);
    expect(p.admissionReview.state).toBe('pending_review');
    expect(reviewProgress(p.admissionReview)).toEqual({ decided: 0, total: 3, remaining: 3 });
  });

  it('approve needs every item decided', () => {
    const p = draft();
    expect(() => approvePlan(p, DR, NOW, newId)).toThrow(/3 still to review/);
    const r = applyDecision(p.admissionReview, decision('rx:rx1|m1', 'continue'));
    expect(isComplete(r)).toBe(false);
    expect(undecidedItems(r).map(i => i.title)).toEqual(['Paracetamol', 'Honey dressing']);
  });

  it('a modify needs the new text; a decision on an unknown item or an approved plan is refused', () => {
    const r = draft().admissionReview;
    expect(() => applyDecision(r, decision('tp:tp1:o1', 'modify'))).toThrow(AdmissionPlanError);
    expect(() => applyDecision(r, decision('nope', 'continue'))).toThrow(/not on the admission plan/);
    expect(() => applyDecision({ ...r, state: 'approved' }, decision('tp:tp1:o1', 'continue'))).toThrow(/already approved/);
  });

  it('a decision replaces the earlier one, but a medicine already changed on the chart cannot go back', () => {
    let r = draft().admissionReview;
    r = applyDecision(r, decision('tp:tp1:o1', 'continue'));
    r = applyDecision(r, decision('tp:tp1:o1', 'modify', { newText: 'Honey dressing twice daily' }));
    expect(r.decisions.filter(d => d.itemId === 'tp:tp1:o1')).toHaveLength(1);
    r = applyDecision(r, decision('rx:rx1|m1', 'stop', { effect: 'Withdrawn on the medication chart' }));
    expect(() => applyDecision(r, decision('rx:rx1|m1', 'continue'))).toThrow(/already changed on the medication chart/);
  });

  it('approves: active, approver recorded, orders from continued and modified items, the decisions listed', () => {
    const p = draft();
    let r = p.admissionReview;
    r = applyDecision(r, decision('rx:rx1|m1', 'continue'));
    r = applyDecision(r, decision('rx:rx1|m2', 'stop', { note: 'rash', effect: 'Withdrawn on the medication chart' }));
    r = applyDecision(r, decision('tp:tp1:o1', 'modify', { newText: 'Honey dressing twice daily' }));
    r = addOrder(r, { category: 'monitoring', text: 'Vitals 4 hourly', frequency: '4 hourly' }, { id: 'dr1', name: 'Dr Okafor' }, NOW, () => 'n1');
    expect(isComplete(r)).toBe(true);
    const approved = approvePlan({ ...p, admissionReview: r }, DR, NOW, newId);
    expect(approved.status).toBe('active');
    expect(approved.admissionReview).toMatchObject({ state: 'approved', approvedById: 'dr1', approvedByName: 'Dr Okafor', approvedByRole: 'consultant', approvedAt: NOW.toISOString() });
    expect(approved.orders.map(o => [o.category, o.order, o.status])).toEqual([
      ['medication', 'Ceftriaxone', 'active'],
      ['dressing', 'Honey dressing twice daily', 'active'],
      ['monitoring', 'Vitals 4 hourly', 'active'],
    ]);
    expect(approved.orders[2].frequency).toBe('4 hourly');
    expect(approved.description).toMatch(/^Approved by Dr Okafor on 30 Nov 2026\./);
    expect(decisionLines(approved.admissionReview)).toEqual([
      'Continued: Ceftriaxone',
      'Stopped: Paracetamol — rash — Withdrawn on the medication chart',
      'Modified: Honey dressing → Honey dressing twice daily',
      'Added: Vitals 4 hourly',
    ]);
    expect(() => approvePlan(approved, DR, NOW, newId)).toThrow(/already approved/);
  });

  it('added orders: not a medicine, removable before approval only', () => {
    const r = draft().admissionReview;
    expect(() => addOrder(r, { category: 'medication', text: 'Zinc' }, { id: 'dr1' }, NOW, () => 'x')).toThrow(/Prescribe a new medicine/);
    expect(() => addOrder(r, { category: 'other', text: '  ' }, { id: 'dr1' }, NOW, () => 'x')).toThrow(AdmissionPlanError);
    const added = addOrder(r, { category: 'activity', text: 'Mobilise with crutches' }, { id: 'dr1' }, NOW, () => 'x');
    expect(added.items.at(-1)).toMatchObject({ id: 'added:x', source: 'added', category: 'activity' });
    const removed = removeAddedOrder(added, 'added:x');
    expect(removed.items).toHaveLength(r.items.length);
    expect(removed.decisions).toHaveLength(0);
    expect(() => removeAddedOrder(r, 'rx:rx1|m1')).toThrow(/Only an order added/);
  });

  it('ordersFromReview leaves stopped items out', () => {
    let r = draft().admissionReview;
    for (const i of r.items) r = applyDecision(r, decision(i.id, 'stop'));
    expect(ordersFromReview(r, NOW, newId)).toEqual([]);
  });
});

describe('admission plan: refresh while waiting (idempotent)', () => {
  it('adds new items, marks gone undecided ones ended, keeps decided ones, never duplicates', () => {
    const r0 = newReview(sources(), NOW);
    const r1 = applyDecision(r0, decision('rx:rx1|m2', 'stop', { effect: 'Withdrawn on the medication chart' }));
    // Since the draft: Ceftriaxone withdrawn elsewhere, Paracetamol withdrawn by the review, Metronidazole prescribed.
    const fresh = buildReviewItems(sources({
      prescriptions: [
        rx('rx1', daysAgo(2), [
          med({ id: 'm1', name: 'Ceftriaxone', withdrawnAt: NOW.toISOString() }),
          med({ id: 'm2', name: 'Paracetamol', withdrawnAt: NOW.toISOString() }),
        ]),
        rx('rx3', daysAgo(0.1), [med({ id: 'm9', name: 'Metronidazole', dosage: '500mg', frequency: '8 hourly' })]),
      ],
    }), NOW);
    const r2 = refreshReview(r1, fresh);
    expect(r2.items.map(i => i.title)).toEqual(['Ceftriaxone', 'Paracetamol', 'Metronidazole']);
    expect(r2.items[0].endedNote).toMatch(/No longer current/);
    expect(r2.items[1].endedNote).toBeUndefined();
    expect(undecidedItems(r2).map(i => i.title)).toEqual(['Metronidazole']);
    expect(reviewProgress(r2)).toEqual({ decided: 1, total: 2, remaining: 1 });
    // Running it again changes nothing.
    expect(refreshReview(r2, fresh)).toBe(r2);
    // An approved review is never refreshed.
    const approved: AdmissionReview = { ...r2, state: 'approved' };
    expect(refreshReview(approved, fresh)).toBe(approved);
  });

  it('the new prescription of a dose change made at the review is not imported again', () => {
    const r0 = newReview(sources(), NOW);
    const r1 = applyDecision(r0, decision('rx:rx1|m1', 'modify', { newText: 'Ceftriaxone 2g intravenous daily', newPrescriptionId: 'rx-new', effect: 'Dose changed' }));
    const fresh = buildReviewItems(sources({
      prescriptions: [
        rx('rx1', daysAgo(2), [med({ id: 'm1', name: 'Ceftriaxone', withdrawnAt: NOW.toISOString() }), med({ id: 'm2', name: 'Paracetamol', duration: '5 days' })]),
        rx('rx-new', NOW, [med({ id: 'n1', name: 'Ceftriaxone', dosage: '2g', frequency: 'daily' })]),
      ],
    }), NOW);
    const r2 = refreshReview(r1, fresh);
    expect(r2.items.map(i => i.id)).toEqual(['rx:rx1|m1', 'rx:rx1|m2']);
  });

  it('an ended item needs no decision to approve', () => {
    const r0 = newReview(sources({ prescriptions: [rx('rx1', daysAgo(2), [med({ id: 'm1', name: 'Ceftriaxone' })])] }), NOW);
    const r1 = refreshReview(r0, buildReviewItems(sources({ prescriptions: [] }), NOW));
    expect(isComplete(r1)).toBe(true);
    const p = buildDraftPlan({ id: 'plan1', admission: ADMISSION, review: r1, createdBy: 'dr1', now: NOW });
    const a = approvePlan(p, DR, NOW, newId);
    expect(a.orders).toEqual([]);
    expect(decisionLines(a.admissionReview)).toEqual(['No longer current: Ceftriaxone']);
  });
});

describe('admission plan: finding it and the Today task', () => {
  const p1 = buildDraftPlan({ id: 'plan1', admission: ADMISSION, review: newReview(sources(), NOW), createdBy: 'dr1', now: NOW });
  const admissions = [{ id: 'adm1', status: 'active', admissionDate: NOW, wardName: 'Ward B', bedNumber: '4' }] as Array<Pick<Admission, 'id' | 'status' | 'admissionDate' | 'wardName' | 'bedNumber'>>;

  it('planForAdmission finds the plan of an admission', () => {
    expect(planForAdmission([plan({ id: 'other' }), p1], 'adm1')?.id).toBe('plan1');
    expect(planForAdmission([p1], 'adm2')).toBeUndefined();
  });

  it('one task while awaiting review and the patient is admitted; none once approved or discharged', () => {
    const tasks = admissionReviewTasks([p1], admissions);
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ source: 'admission_plan_review', patientId: 'p1', dueDay: '2026-11-30', href: '/treatment-planning/plan1', title: 'Review the admission plan' });
    expect(tasks[0].why).toMatch(/^2 of 2 items to decide · Ward B bed 4 · admitted 30 Nov 2026$/);
    expect(admissionReviewTasks([{ ...p1, admissionReview: { ...p1.admissionReview, state: 'approved' } }], admissions)).toEqual([]);
    expect(admissionReviewTasks([p1], [{ ...admissions[0], status: 'discharged' }])).toEqual([]);
    // Through the Today task list.
    const all = gatherTasks({ today: '2026-12-01', admissionPlanTasks: tasks });
    expect(all.map(t => t.source)).toEqual(['admission_plan_review']);
  });
});

describe('admission plan: wiring', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
  it('every admit path drafts the plan', () => {
    expect(src('../pages/AdmissionsPage.tsx')).toMatch(/ensureAdmissionPlan\(admission, user\)/);
    expect(src('../../../services/apiService.ts')).toMatch(/ensureAdmissionPlan\(newAdmission\)/);
    expect(src('../../../database/operations.ts')).toMatch(/ensureAdmissionPlan\(admission\)/);
  });
  it('medicines are stopped and changed through the medication service, with the admission reason', () => {
    const s = src('../plan/service.ts');
    expect(s).toMatch(/withdrawMedication\(prescriptionId, lineRef, reason, user\)/);
    expect(s).toMatch(/STOPPED_ON_ADMISSION/);
    expect(s).toMatch(/`\$\{DOSE_CHANGED\}: on admission review`/);
    expect(STOPPED_ON_ADMISSION).toBe('Stopped on admission review');
  });
  it('the plan review column has a migration', () => {
    expect(src('../../../../supabase/migrations/20261201140000_treatment_plan_admission_review.sql')).toMatch(/ADD COLUMN IF NOT EXISTS admission_review JSONB/);
  });
});
