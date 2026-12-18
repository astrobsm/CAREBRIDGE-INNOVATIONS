/**
 * Structured care tasks in the home care plan: the lines and steps, staff
 * tasks on the visit checklist and link, family tasks in the plan document,
 * and tracking from the visits. Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import { planSections, type PatientBasics } from '../documents';
import type { HomeCareEnrolment, TeamMember } from '../types';
import { memberServices, visitDocument } from '../visits/visitDocument';
import { FAMILY, newCareTask, taskCompliance, taskLine, taskSteps, unassignedTasks, woundSteps, type CareTask } from '../careTasks';
import { CARE_TASK_KINDS, FREQUENCIES_FOR } from '../careTaskProtocol';
import { COBAN_CAUTION } from '../../../data/woundFormulary';

const NOW = new Date('2026-12-18T09:00:00Z');
const nurse: TeamMember = { id: 'm1', role: 'nurse', source: 'external', name: 'Ada Testnurse', visitPattern: 'daily' } as TeamMember;
const physio: TeamMember = { id: 'm2', role: 'physiotherapist', source: 'external', name: 'Bayo Testphysio', visitPattern: 'Mon, Thu' } as TeamMember;
const who: PatientBasics = { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9', dateOfBirth: '1950-01-01', gender: 'male' };

function withTasks(tasks: CareTask[], team: TeamMember[] = [nurse, physio]): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return { ...e, status: 'active', team, plan: { ...e.plan, careTasks: tasks } };
}
const wound = { ...newCareTask('wound', 'm1'), id: 't1', site: 'sacrum' };
const turning = { ...newCareTask('reposition', FAMILY), id: 't2' };
const vitals = { ...newCareTask('vitals', 'm1'), id: 't3' };

describe('care task lines and steps', () => {
  it('every kind has frequencies and steps', () => {
    for (const k of CARE_TASK_KINDS) {
      expect(FREQUENCIES_FOR[k].length).toBeGreaterThan(0);
      expect(taskSteps(newCareTask(k, 'm1')).length).toBeGreaterThan(2);
    }
  });
  it('wound line names the site, the formulary products and how often', () => {
    expect(taskLine(wound)).toBe('Wound care (sacrum): Wound-Clex spray, Wound-care honey gauze, Coban self-adherent bandage (every 2 days)');
  });
  it('wound steps follow the products: cleanse, look for infection, primary, secondary with the Coban caution', () => {
    const s = woundSteps(wound).join('\n');
    expect(s).toMatch(/Clean the wound .* Wound-Clex/);
    expect(s).toMatch(/honey gauze/);
    expect(s).toContain(COBAN_CAUTION);
    expect(s.indexOf('signs of infection')).toBeLessThan(s.indexOf('honey gauze'));
    expect(s).not.toMatch(/numbing/);
    expect(woundSteps({ ...wound, products: ['stopain', 'wound_clex', 'hera_gel'] }).join(' ')).toMatch(/numbing spray/);
  });
  it('turning and continence default to the family; vitals list what to record', () => {
    expect(turning.frequency).toBe('every_2h');
    expect(taskSteps(turning)[0]).toMatch(/every 2 hours, day and night/);
    expect(taskLine(vitals)).toMatch(/Blood pressure, Pulse, Temperature, Oxygen saturation/);
  });
});

describe('staff tasks on the visit link, family tasks in the plan', () => {
  const e = withTasks([wound, turning, vitals]);
  it('the nurse checklist starts with her tasks; the physio gets none of them', () => {
    const s = memberServices(e, nurse);
    expect(s.slice(0, 2)).toEqual([taskLine(wound), taskLine(vitals)]);
    expect(memberServices(e, physio)).not.toContain(taskLine(wound));
  });
  it('the nurse link carries the steps and shows the wound section', () => {
    const d = visitDocument(e, nurse, who, DEFAULT_SETTINGS, NOW);
    expect(d.precautions[0].title).toBe('How to do it: Wound care (sacrum)');
    expect(d.woundCare).toBe(true);
    expect(visitDocument(e, physio, who, DEFAULT_SETTINGS, NOW).precautions.some(p => /How to do it/.test(p.title))).toBe(false);
  });
  it('the plan document lists who does what', () => {
    const sec = planSections(e).find(x => x.title === 'Care tasks: who does what, how often');
    expect(sec?.lines).toEqual([`Ada Testnurse: ${taskLine(wound)}`, `Family: ${taskLine(turning)}`, `Ada Testnurse: ${taskLine(vitals)}`]);
  });
  it('a plan without care tasks has no such section (signed documents unchanged)', () => {
    expect(planSections(withTasks([])).some(x => x.title.startsWith('Care tasks'))).toBe(false);
  });
  it('a task whose member declined is unassigned', () => {
    const gone = { ...physio, response: { decision: 'decline', respondedAt: '2026-12-10T00:00:00Z' } } as TeamMember;
    expect(unassignedTasks(withTasks([{ ...wound, doneBy: 'm2' }], [nurse, gone])).map(t => t.id)).toEqual(['t1']);
  });
});

describe('tracking from the visits', () => {
  const e = withTasks([wound, turning, vitals]);
  const v = (done: boolean, status = 'submitted', memberKey = 'm1') => ({ memberKey, status, services: { items: [{ text: taskLine(wound), done }, { text: taskLine(vitals), done: true }] } });
  it('counts completed visits that carried the task, and how many ticked it; family tasks are not counted here', () => {
    const c = taskCompliance(e, [v(true), v(false), v(true, 'in_progress'), v(true, 'submitted', 'm2')]);
    expect(c.map(x => [x.task.id, x.done, x.visits])).toEqual([['t1', 1, 2], ['t3', 2, 2]]);
  });
});
