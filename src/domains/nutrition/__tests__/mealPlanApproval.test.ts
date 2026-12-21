import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { approvalOf, approvalRecords, mayApproveMealPlan } from '../planner/persist';
import type { NutritionApproval, NutritionPlan } from '../types';

const NOW = new Date('2026-12-21T12:00:00.000Z');
const plan = (over: Partial<NutritionPlan> = {}): NutritionPlan => ({
  id: 'plan-1', patientId: 'pt-fictional', hospitalId: 'h1', version: 2, status: 'draft', approvalStatus: 'draft',
  optimiser: {} as NutritionPlan['optimiser'], createdAt: NOW, updatedAt: NOW, startDate: NOW, createdBy: 'u1',
  ...over,
} as NutritionPlan);
const doctor = { id: 'u-doc', name: 'Dr Fictional Approver', role: 'consultant' };

describe('approving a meal plan', () => {
  it('doctors and dietitians approve; nurses and others do not', () => {
    for (const r of ['consultant', 'senior_registrar', 'house_officer', 'dietitian', 'dietician', 'super_admin']) expect(mayApproveMealPlan(r)).toBe(true);
    for (const r of ['nurse', 'pharmacist', 'hospital_admin', 'receptionist', undefined, null]) expect(mayApproveMealPlan(r)).toBe(false);
    expect(() => approvalRecords(plan(), { ...doctor, role: 'nurse' }, [], NOW)).toThrow(/doctor or a dietitian/);
  });

  it('the plan becomes approved and active, with only existing columns changed; one approval row for this version', () => {
    const r = approvalRecords(plan(), doctor, [], NOW);
    expect(r.plan).toMatchObject({ status: 'active', approvalStatus: 'approved' });
    expect(Object.keys(r.plan).sort()).toEqual(Object.keys(plan()).sort());
    expect(r.approval).toMatchObject({ planId: 'plan-1', planVersion: 2, decision: 'approved', decidedBy: 'u-doc', decidedByName: 'Dr Fictional Approver', role: 'consultant', patientId: 'pt-fictional' });
  });

  it("the patient's other active optimiser plans are completed; other patients and older manual plans are left alone", () => {
    const older = plan({ id: 'old', status: 'active', approvalStatus: 'approved' });
    const manual = plan({ id: 'manual', status: 'active', optimiser: undefined });
    const someoneElse = plan({ id: 'other', patientId: 'pt-other', status: 'active' });
    const r = approvalRecords(plan(), doctor, [plan(), older, manual, someoneElse], NOW);
    expect(r.superseded.map(p => [p.id, p.status])).toEqual([['old', 'completed']]);
  });

  it('the PDF stamp comes from the approval of this plan AND this version', () => {
    const { plan: approved, approval } = approvalRecords(plan(), doctor, [], NOW);
    expect(approvalOf(approved, [approval])).toEqual({ byName: 'Dr Fictional Approver', role: 'consultant', at: NOW });
    expect(approvalOf(plan(), [approval])).toBeNull(); // still a draft
    expect(approvalOf({ ...approved, version: 3 }, [approval])).toBeNull(); // a new version needs its own approval
    const rejected: NutritionApproval = { ...approval, id: 'x', decision: 'rejected', reason: 'no' };
    expect(approvalOf(approved, [rejected])).toBeNull();
    expect(approvalOf(null, [approval])).toBeNull();
  });
});

describe('the meal plan screen', () => {
  const src = readFileSync(join(process.cwd(), 'src/domains/nutrition/pages/planner/MealPlanTab.tsx'), 'utf8');
  it('has a prominent approve button, and the PDF gets the approval', () => {
    expect(src).toMatch(/data-testid="meal-plan-approve"/);
    expect(src).toMatch(/text-base px-6 py-3/);
    expect(src).toMatch(/clinician: \{ name: props\.userName \}, approval,/);
  });
  it('the planner page passes the role', () => {
    expect(readFileSync(join(process.cwd(), 'src/domains/nutrition/pages/NutritionPlannerPage.tsx'), 'utf8')).toMatch(/userRole=\{user\?\.role\}/);
  });
});
