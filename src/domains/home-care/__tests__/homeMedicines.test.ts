// Home care stage 2b: medicines from the real prescriptions, grouped by
// category, each given by a team member, the family or the patient, ticked on
// the visit checklist or the family link; courses and antibiotic ends flagged.
// Fictional data only.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import { planSections, type PatientBasics } from '../documents';
import type { HomeCareEnrolment, TeamMember } from '../types';
import type { Medication, Prescription } from '../../../types';
import {
  FAMILY, SELF, courseState, familyLinkTasks, hivHomeMedicines, doneByName, familyTasks, isHivMedicine, medicineFrequency, medicinePlanLines, newMedicineTask,
  taskCompliance, taskLine, taskSteps, unassignedTasks, type CareTask, type TaskRx,
} from '../careTasks';
import { ANTIBIOTIC_STEP, MEDICINE_STEPS } from '../careTaskProtocol';
import { memberServices, visitDocument } from '../visits/visitDocument';
import { familyDocument } from '../family/familyDocument';
import { lineOf } from '../../medications/lines';
import { medicineFlag, rxOf } from '../medicines';

const NOW = new Date('2026-12-18T09:00:00Z');
const nurse: TeamMember = { id: 'm1', role: 'nurse', source: 'external', name: 'Ada Testnurse', visitPattern: 'daily' } as TeamMember;
const aide: TeamMember = { id: 'm2', role: 'care_assistant', source: 'external', name: 'Bisi Testaide', visitPattern: 'daily' } as TeamMember;
const who: PatientBasics = { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9', dateOfBirth: '1950-01-01', gender: 'male' };

const rx = (p: Partial<TaskRx> = {}): TaskRx => ({
  key: 'rx1|med1', prescriptionId: 'rx1', name: 'Amoxicillin', dosage: '500mg', route: 'oral', frequency: '8 hourly', duration: '7 days',
  category: 'antibiotics', startedAt: '2026-12-16T08:00:00Z', ...p,
});
const amox = { ...newMedicineTask(rx(), 'm1'), id: 'k1' };
const para = { ...newMedicineTask(rx({ key: 'rx1|med2', name: 'Paracetamol', dosage: '1g', frequency: 'TDS', duration: '', category: 'analgesics' }), FAMILY), id: 'k2' };
const arv = { ...newMedicineTask(rx({ key: 'rx2|med1', name: 'Zidovudine', dosage: '300mg', frequency: 'BD', duration: '', category: 'antiretrovirals' }), SELF), id: 'k3' };
const arvNurse = { ...arv, id: 'k4', doneBy: 'm1' };
const arvAide = { ...arv, id: 'k5', doneBy: 'm2' };

function withTasks(tasks: CareTask[]): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return { ...e, status: 'active', team: [nurse, aide], plan: { ...e.plan, careTasks: tasks } };
}

describe('a medicine task', () => {
  it('frequency follows the prescription', () => {
    expect(medicineFrequency('8 hourly')).toBe('every_8h');
    expect(medicineFrequency('TDS')).toBe('three_daily');
    expect(medicineFrequency('BD')).toBe('twice_daily');
    expect(medicineFrequency('nocte')).toBe('daily');
    expect(medicineFrequency('PRN')).toBe('when_needed');
    expect(medicineFrequency('stat')).toBe('once');
    expect(medicineFrequency('as directed by the doctor')).toBe('as_prescribed');
  });
  it('line: name, dose, route, frequency, duration (the checklist line, matched word for word)', () => {
    expect(taskLine(amox)).toBe('Medicine: Amoxicillin 500mg, Oral (PO), 8 hourly, for 7 days');
    expect(taskLine(para)).toBe('Medicine: Paracetamol 1g, Oral (PO), TDS');
  });
  it('steps: what to give, the home steps (draft), and "finish the course" for antibiotics only', () => {
    expect(taskSteps(amox)[0]).toBe('Give: Amoxicillin 500mg, Oral (PO), 8 hourly, for 7 days.');
    expect(taskSteps(amox)).toEqual(expect.arrayContaining([...MEDICINE_STEPS, ANTIBIOTIC_STEP]));
    expect(taskSteps(para)).not.toContain(ANTIBIOTIC_STEP);
  });
  it('HIV medicines are known by category or name', () => {
    expect(isHivMedicine(arv)).toBe(true);
    expect(isHivMedicine({ kind: 'medicine', rx: rx({ name: 'Tenofovir/lamivudine/dolutegravir', category: 'others' }) })).toBe(true);
    expect(isHivMedicine(amox)).toBe(false);
  });
  it('the copy of a prescription line', () => {
    const p = { id: 'rx9', patientId: 'p1', hospitalId: 'h', status: 'pending', prescribedBy: 'u', prescribedAt: new Date('2026-12-17T10:00:00Z'), medications: [] } as unknown as Prescription;
    const m = { id: 'mm', name: 'Ceftriaxone', dosage: '1g', route: 'intravenous', frequency: 'daily', duration: '5 days', quantity: 5, isDispensed: false } as unknown as Medication;
    expect(rxOf(lineOf(p, m, NOW))).toEqual({ key: 'rx9|mm', prescriptionId: 'rx9', name: 'Ceftriaxone', dosage: '1g', route: 'intravenous', frequency: 'daily', duration: '5 days', category: 'antibiotics', startedAt: '2026-12-17T10:00:00.000Z' });
  });
});

describe('who gives it', () => {
  const e = withTasks([amox, para, arv]);
  it('the patient\'s own medicines are home-side, like the family\'s, and never "not assigned"', () => {
    expect(familyTasks(e).map(t => t.id)).toEqual(['k2', 'k3']);
    expect(doneByName(e, SELF)).toBe('Patient');
    expect(unassignedTasks(e)).toEqual([]);
  });
  it('a team member\'s medicine is on their visit checklist; HIV medicines only where HIV is shared', () => {
    const e2 = withTasks([amox, arvNurse, arvAide]);
    expect(memberServices(e2, nurse)).toEqual(expect.arrayContaining([taskLine(amox), taskLine(arvNurse)]));
    expect(memberServices(e2, aide).some(l => /Zidovudine/.test(l))).toBe(false);
  });
  it('the visit link lists the prescribed medicines; staff get no home steps for them', () => {
    const d = visitDocument(withTasks([amox, arvNurse]), aide, who, DEFAULT_SETTINGS, NOW);
    expect(d.medicines?.map(m => m.name)).toEqual(['Amoxicillin 500mg']);
    expect(visitDocument(withTasks([amox]), nurse, who, DEFAULT_SETTINGS, NOW).precautions.some(p => /Medicine/.test(p.title))).toBe(false);
  });
  it('the family link: family and patient medicines, never HIV medicines, with the dose interval', () => {
    const doc = familyDocument(e, who, DEFAULT_SETTINGS, NOW);
    expect(doc.tasks.map(t => t.title)).toEqual(['Medicine: Paracetamol']);
    expect(doc.tasks[0]).toMatchObject({ kind: 'medicine', everyHours: 8 });
    expect(JSON.stringify(doc)).not.toMatch(/Zidovudine/);
  });
  it('the coordinator\'s list of family-link tasks is the snapshot\'s list: HIV medicines counted, left off', () => {
    expect(familyLinkTasks(e).map(t => t.id)).toEqual(['k2']);
    expect(hivHomeMedicines(e).map(t => t.id)).toEqual(['k3']);
  });
  it('tracking counts the checklist ticks of a staff medicine', () => {
    const v = (done: boolean) => ({ memberKey: 'm1', status: 'completed', services: { items: [{ text: taskLine(amox), done }] } });
    expect(taskCompliance(withTasks([amox]), [v(true), v(false)])[0]).toMatchObject({ visits: 2, done: 1 });
  });
});

describe('the plan document', () => {
  it('medicines by category with who gives them; not repeated under care tasks', () => {
    const e = withTasks([amox, para]);
    expect(medicinePlanLines(e)).toEqual([
      'Analgesics/Pain Relief: Paracetamol 1g, Oral (PO), TDS (given by Family)',
      'Antibiotics: Amoxicillin 500mg, Oral (PO), 8 hourly, for 7 days (given by Ada Testnurse)',
    ]);
    const s = planSections(e);
    expect(s.find(x => x.title === 'Medicines at home')?.lines).toEqual(medicinePlanLines(e));
    expect(s.find(x => x.title.startsWith('Care tasks'))).toBeUndefined();
  });
});

describe('courses and review flags', () => {
  it('day n of N', () => {
    expect(courseState(amox, NOW)).toEqual({ day: 3, of: 7, daysLeft: 4, ended: false });
    expect(courseState(para, NOW)).toBeNull();
  });
  it('an antibiotic ending within a day, or ended, is flagged; a stopped prescription too', () => {
    const keys = new Set(['rx1|med1', 'rx1|med2']);
    expect(medicineFlag(amox, keys, NOW)).toBeNull();
    expect(medicineFlag(amox, keys, new Date('2026-12-21T09:00:00Z'))).toBe('ending');
    expect(medicineFlag(amox, keys, new Date('2026-12-24T09:00:00Z'))).toBe('ended');
    expect(medicineFlag(para, new Set(['rx1|med1']), NOW)).toBe('stopped');
    expect(medicineFlag(para, keys, new Date('2027-03-01T00:00:00Z'))).toBeNull();
  });
});

describe('wiring', () => {
  const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
  it('the care-task editor shows other tasks but keeps the medicines in the list it saves', () => {
    const src = read('src/domains/home-care/components/CareTasksEditor.tsx');
    expect(src).toContain("tasks.filter(t => t.kind !== 'medicine' && t.kind !== 'exercise').map(t =>");
    expect(src).toContain('ADDABLE_TASK_KINDS.map');
  });
  it('new medicines are prescribed with the shared form (its safety checks)', () => {
    expect(read('src/domains/home-care/components/MedicinesEditor.tsx')).toContain('<PrescribeForm');
  });
});
