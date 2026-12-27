/**
 * Editable prescriptions in the procedure review (owner 27 Dec): the
 * reviewer changes a suggested prescription or adds a medicine from the
 * formulary; the change goes into the plan the consultant approves, the
 * PDFs and "Prescribe", survives the plan being rebuilt, and the final
 * prescriptions list reads it. Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import type { EncounterAnswers } from '../../data/encounterModel';
import type { AddedRx, PlanEdits } from '../types';
import { computeReview, toStored } from '../compute';
import { emptyCounselling } from '../consent';
import { adult } from './fixtures';
import { HAND_INFECTION_MODULE_ID, handInfectionReview as hand } from '../procedures/limb_hand_burns/handInfectionReview';
import {
  ADDED_RX_HEADING, applyRxEdits, finalPrescriptions, planWithMedicineEdits, prunePlanEdits, reviewBuilderContext, rxDrugName, rxLineText, rxLines,
} from '../prescriptions';
import { flattenPlan } from '../../scribe/planItems';
import { planAsText } from '../records';
import { buildReviewDocument } from '../pdf';
import { BNF_DRUG_DATABASE } from '../../../../data/bnfDrugDatabase';

const H = (x: string) => `${HAND_INFECTION_MODULE_ID}.${x}`;
const NOW = '2026-12-27T10:00:00.000Z';

/** A fictional adult with a simple hand cellulitis, seen as an outpatient. */
const answers = (over: EncounterAnswers = {}): EncounterAnswers => ({
  'core.weight_kg': 70, 'core.renal': 'normal', 'core.anticoagulant': ['none'], 'core.pain_present': 'moderate', 'core.intake': 'normal',
  [H('care_setting')]: 'outpatient', [H('antibiotic_allergy')]: 'none', [H('bleeding_risk')]: ['none'], [H('platelets')]: 250, [H('creatinine')]: 80,
  [H('side')]: 'right', [H('type')]: 'cellulitis', [H('digits')]: ['palm'], [H('cause')]: 'puncture',
  [H('kanavel')]: ['none'], [H('pus')]: 'no', [H('joint')]: 'no', [H('mrsa_risk')]: 'no', 'core.diabetes': 'none',
  ...over,
});

function compute(a: EncounterAnswers, planEdits?: PlanEdits) {
  const input = {
    module: hand, phase: 'wound_review' as const, answers: a, patient: adult(), prior: [], planEdits,
    counselling: emptyCounselling(), pdfPatient: { name: 'Test Patient', hospitalNumber: 'T-1' },
    clinician: { id: 'u1', name: 'Dr Test', role: 'registrar' }, now: NOW,
  };
  const c = computeReview(input);
  return { c, stored: toStored(input, c, { status: 'draft', version: 1, createdBy: 'u1', createdByName: 'Dr Test' }) };
}
const edits = (over: Partial<PlanEdits> = {}): PlanEdits => ({ excluded: [], additions: [], ...over });

const base = compute(answers()).c;
const suggested = rxLines(base.generated.plan);
const para = suggested.find(r => r.line.rx!.drugId === 'paracetamol')!;

const vitaminC: AddedRx = {
  id: 'added-1', drugId: 'ascorbic_acid', name: 'Ascorbic Acid (Vitamin C)', dose: '500 mg', frequency: 'od', route: 'oral', duration: '3 weeks',
};

describe('the review suggests prescriptions with stable keys', () => {
  it('finds the suggested prescriptions, keyed by drug id and occurrence', () => {
    expect(suggested.length).toBeGreaterThanOrEqual(2);
    expect(para.key).toBe('paracetamol#0');
    expect(new Set(suggested.map(r => r.key)).size).toBe(suggested.length);
    // Each also carries its plan position (the key unticking uses).
    const positions = new Set(flattenPlan(base.generated.plan).map(i => i.key));
    for (const r of suggested) expect(positions.has(r.posKey)).toBe(true);
  });
  it('reads the drug name from the line', () => {
    expect(rxDrugName(para.line)).toBe('Paracetamol');
  });
});

describe('an edit overrides the suggestion', () => {
  const e = edits({ rxEdits: { 'paracetamol#0': { dose: '500 mg', frequency: 'tds', route: 'oral', duration: '5 days', instructions: 'after food' } } });
  const { c, stored } = compute(answers(), e);
  const line = flattenPlan(c.plan).find(i => i.rx?.drugId === 'paracetamol')!;

  it('changes the prescription, its text, and keeps the reason with the suggestion', () => {
    expect(line.rx).toMatchObject({ dose: '500 mg', frequency: 'tds', route: 'oral', duration: '5 days', instructions: 'after food' });
    expect(line.text).toBe('Paracetamol 500 mg by mouth three times daily for 5 days. after food');
    expect(line.why).toContain(para.line.why!);
    expect(line.why).toContain('Edited by the reviewer (Dr Test)');
    expect(line.why).toContain(`suggested: ${para.line.text}`);
    expect(line.edited).toEqual({ by: 'Dr Test', suggested: para.line.text });
  });
  it('is saved with the review and reapplied on reload', () => {
    expect(stored.planEdits?.rxEdits?.['paracetamol#0']?.dose).toBe('500 mg');
    const again = compute(answers(), stored.planEdits).c;
    expect(flattenPlan(again.plan).find(i => i.rx?.drugId === 'paracetamol')!.text).toBe(line.text);
  });
  it('reaches the treatment-plan text and the PDF', () => {
    expect(planAsText(c.plan)).toContain('Paracetamol 500 mg by mouth three times daily for 5 days');
    const doc = buildReviewDocument({
      module: hand, phase: 'wound_review', reading: c.reading, patient: { name: 'Test Patient', hospitalNumber: 'T-1' }, date: new Date(NOW),
      review: { plan: c.plan, counselling: c.counselling, counsellingPoints: c.generated.counselling, consent: c.consent, followUp: c.generated.followUp, templateVersion: 'draft', status: 'draft' },
    });
    expect(JSON.stringify(doc)).toContain('Paracetamol 500 mg by mouth three times daily for 5 days');
  });
  it('an edit equal to the suggestion changes nothing', () => {
    const rx = para.line.rx!;
    const same = applyRxEdits(base.generated.plan, { 'paracetamol#0': { dose: rx.dose, frequency: rx.frequency, route: rx.route, duration: rx.duration, instructions: rx.instructions } });
    expect(same).toEqual(base.generated.plan);
  });
});

describe('the plan rebuilt after answers change', () => {
  it('keeps an edit for a prescription that is still there, even when lines above it move', () => {
    const e = edits({ rxEdits: { 'paracetamol#0': { dose: '665 mg', frequency: 'tds', route: 'oral' } } });
    // A different infection type changes the plan above the analgesia lines.
    const changed = compute(answers({ [H('pus')]: 'yes' }), e).c;
    const line = flattenPlan(changed.plan).find(i => i.rx?.drugId === 'paracetamol')!;
    expect(line.rx!.dose).toBe('665 mg');
  });
  it('drops an edit whose prescription has gone when the review is saved', () => {
    const e = edits({ rxEdits: { 'paracetamol#0': { dose: '665 mg', frequency: 'tds' }, 'gone_drug#0': { dose: '1 g', frequency: 'od' } } });
    const { stored } = compute(answers(), e);
    expect(Object.keys(stored.planEdits?.rxEdits ?? {})).toEqual(['paracetamol#0']);
    expect(prunePlanEdits(base.generated.plan, { excluded: [], additions: [], rxEdits: { 'gone_drug#0': { dose: '1 g', frequency: 'od' } } })).toEqual({ excluded: [], additions: [] });
  });
});

describe('a medicine the reviewer added', () => {
  const { c, stored } = compute(answers(), edits({ addedRx: [vitaminC] }));
  const group = c.plan.general.find(g => g.heading === ADDED_RX_HEADING)!;

  it('the vitamin C id is in the formulary', () => {
    expect(BNF_DRUG_DATABASE.some(d => d.id === vitaminC.drugId)).toBe(true);
  });
  it('becomes a plan line carrying the prescription, so "Prescribe" opens with it', () => {
    expect(group.items).toHaveLength(1);
    expect(group.items[0].text).toBe('Ascorbic Acid (Vitamin C) 500 mg by mouth once daily for 3 weeks');
    expect(group.items[0].rx).toEqual({ drugId: 'ascorbic_acid', dose: '500 mg', frequency: 'od', route: 'oral', duration: '3 weeks' });
    expect(group.items[0].why).toBe('Added by Dr Test at the review');
    expect(flattenPlan(c.plan).find(i => i.rx?.drugId === 'ascorbic_acid')?.kind).toBe('medication');
  });
  it('is saved with the review', () => {
    expect(stored.planEdits?.addedRx).toEqual([vitaminC]);
  });
  it('carries the formulary cautions into its reason', () => {
    const p = compute(answers(), edits({ addedRx: [{ ...vitaminC, cautions: ['Planned despite: a warning. Reason: "checked" (Dr Test).'] }] })).c.plan;
    expect(p.general.find(g => g.heading === ADDED_RX_HEADING)!.items[0].why).toContain('Cautions: Planned despite');
  });
  it('the handout / live-plan view shows it without shifting plan positions', () => {
    const v = planWithMedicineEdits(base.generated.plan, { addedRx: [vitaminC] }, 'Dr Test');
    expect(v.general.slice(0, -1)).toEqual(base.generated.plan.general);
    expect(v.general.at(-1)!.heading).toBe(ADDED_RX_HEADING);
  });
});

describe('the final prescriptions list', () => {
  it('lists suggested, edited and added medicines with route, dose, frequency, duration and note', () => {
    const p = compute(answers(), edits({
      rxEdits: { 'paracetamol#0': { dose: '500 mg', frequency: 'tds', route: 'oral', duration: '5 days', instructions: 'after food' } },
      addedRx: [vitaminC],
    })).c.plan;
    const rows = finalPrescriptions(p);
    expect(rows.find(r => r.drugId === 'paracetamol')).toMatchObject({
      drug: 'Paracetamol', route: 'by mouth', dose: '500 mg', frequency: 'three times daily', duration: '5 days', note: 'after food', status: 'edited',
    });
    expect(rows.find(r => r.drugId === 'ascorbic_acid')).toMatchObject({ drug: 'Ascorbic Acid (Vitamin C)', frequency: 'once daily', status: 'added' });
    expect(rows.filter(r => r.status === 'suggested').length).toBe(suggested.length - 1);
  });
  it('leaves out an unticked (routine) or declined (urgent) prescription', () => {
    const routine = suggested.find(r => r.line.priority !== 'urgent')!;
    const left = finalPrescriptions(compute(answers(), edits({ excluded: [routine.posKey] })).c.plan);
    expect(left.some(r => r.drugId === routine.line.rx!.drugId)).toBe(false);

    const plan = base.generated.plan;
    const urgentPlan = { ...plan, general: plan.general.map(g => ({ ...g, items: g.items.map(l => (l.rx?.drugId === 'paracetamol' ? { ...l, priority: 'urgent' as const, declined: { reason: 'not needed' } } : l)) })) };
    expect(finalPrescriptions(urgentPlan).some(r => r.drugId === 'paracetamol')).toBe(false);
  });
});

describe('the prescribing context for the picker', () => {
  it('reads age, sex, weight, pregnancy, eGFR and allergies from the review', () => {
    const ctx = reviewBuilderContext(adult({ sex: 'female', ageYears: 30, allergies: ['Penicillin'] }), { 'core.weight_kg': 62, 'core.pregnancy': 'possible', [H('egfr')]: 45 });
    expect(ctx.facts).toMatchObject({ isChild: false, sex: 'female', weightKg: 62, pregnancy: 'possible', penicillinAllergy: true });
    expect(ctx.egfr).toBe(45);
    const child = reviewBuilderContext(adult({ ageYears: 9 }), {});
    expect(child.facts.isChild).toBe(true);
    expect(child.egfr).toBeNull();
    expect(reviewBuilderContext(adult({ sex: 'female' }), {}).facts.pregnancy).toBe('unknown');
  });
  it('writes a free-typed frequency as typed', () => {
    expect(rxLineText('Pentoxifylline', { dose: '400 mg', frequency: 'every 48 hours', route: 'oral', duration: 'until review' }))
      .toBe('Pentoxifylline 400 mg by mouth every 48 hours until review');
  });
});
