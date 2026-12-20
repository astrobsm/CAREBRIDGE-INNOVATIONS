// Home care stage 2c: physiotherapy exercises from a library (draft), each
// done by a team member or the family, tracked like the care tasks.
// Fictional data only.
import { describe, expect, it } from 'vitest';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import { planSections, type PatientBasics } from '../documents';
import type { HomeCareEnrolment, TeamMember } from '../types';
import { FAMILY, exerciseAmount, exercisePlanLines, familyTasks, newExerciseTask, taskCompliance, taskLine, taskSteps, type CareTask } from '../careTasks';
import { EXERCISES, EXERCISE_GROUPS, EXERCISE_SAFETY, OWNER_CONFIRMED } from '../physioProtocol';
import { memberServices, visitDocument } from '../visits/visitDocument';
import { familyDocument } from '../family/familyDocument';

const NOW = new Date('2026-12-18T09:00:00Z');
const physio: TeamMember = { id: 'm2', role: 'physiotherapist', source: 'external', name: 'Bayo Testphysio', visitPattern: 'Mon, Thu' } as TeamMember;
const who: PatientBasics = { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9', dateOfBirth: '1950-01-01', gender: 'male' };
const ankle = { ...newExerciseTask('ankle_pumps', FAMILY), id: 'x1', frequency: 'three_daily' as const };
const sts = { ...newExerciseTask('sit_to_stand', 'm2'), id: 'x2' };
const quads = { ...newExerciseTask('quad_sets', FAMILY), id: 'x3', exercise: { id: 'quad_sets', sets: 2, reps: 10, holdSeconds: 5, side: 'left' as const } };

function withTasks(tasks: CareTask[]): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return { ...e, status: 'active', team: [physio], plan: { ...e.plan, careTasks: tasks } };
}

describe('the exercise library', () => {
  it('is confirmed by the owner (20 Dec 2026)', () => { expect(OWNER_CONFIRMED).toBe(true); });
  it('every exercise has a group, an amount and at least two plain steps; ids are unique', () => {
    expect(new Set(EXERCISES.map(x => x.id)).size).toBe(EXERCISES.length);
    for (const x of EXERCISES) {
      expect(EXERCISE_GROUPS.some(g => g.id === x.group), x.id).toBe(true);
      expect(x.sets, x.id).toBeGreaterThan(0);
      expect(x.reps ?? x.holdSeconds, x.id).toBeGreaterThan(0);
      expect(x.steps.length, x.id).toBeGreaterThanOrEqual(2);
    }
  });
  it('standing and walking always with someone beside the patient', () => {
    expect(EXERCISES.find(x => x.id === 'sit_to_stand')!.steps.join(' ')).toMatch(/Someone stands beside/);
    expect(EXERCISES.find(x => x.id === 'supported_walking')!.caution).toMatch(/Never walk alone/);
  });
});

describe('an exercise task', () => {
  it('starts with the library amount, both sides when sided, twice a day', () => {
    expect(newExerciseTask('ankle_pumps', FAMILY)).toMatchObject({ kind: 'exercise', frequency: 'twice_daily', exercise: { id: 'ankle_pumps', sets: 1, reps: 10, side: 'both' } });
    expect(newExerciseTask('deep_breathing', FAMILY).exercise).not.toHaveProperty('side');
  });
  it('amount and line', () => {
    expect(exerciseAmount({ id: 'quad_sets', sets: 2, reps: 10, holdSeconds: 5 })).toBe('2 sets of 10 times, hold 5 seconds');
    expect(taskLine(ankle)).toBe('Exercise: Ankle pumps (both sides): 10 times (3 times a day)');
    expect(taskLine(quads)).toBe('Exercise: Thigh tightening (knee press) (left): 2 sets of 10 times, hold 5 seconds (twice a day (morning and night))');
  });
  it('steps: the amount, the exercise, its caution, then the safety rules', () => {
    const s = taskSteps(ankle);
    expect(s[0]).toBe('Do it 3 times a day: 10 times, both sides.');
    expect(s).toContain('Stop and call the coordinator if the calf is swollen, hot, red or painful.');
    expect(s.slice(-EXERCISE_SAFETY.length)).toEqual(EXERCISE_SAFETY);
  });
});

describe('where exercises go', () => {
  const e = withTasks([ankle, sts, quads]);
  it('the physiotherapist\'s on their visit checklist, with the steps on their link', () => {
    expect(memberServices(e, physio)).toContain(taskLine(sts));
    expect(visitDocument(e, physio, who, DEFAULT_SETTINGS, NOW).precautions.some(p => p.title === 'How to do it: Exercise: Sit to stand')).toBe(true);
  });
  it('the family\'s on the family link with the interval', () => {
    expect(familyTasks(e).map(t => t.id)).toEqual(['x1', 'x3']);
    const doc = familyDocument(e, who, DEFAULT_SETTINGS, NOW);
    expect(doc.tasks[0]).toMatchObject({ kind: 'exercise', title: 'Exercise: Ankle pumps (both sides)', everyHours: 8 });
  });
  it('the plan document has its own section, in library order; not repeated under care tasks', () => {
    expect(exercisePlanLines(e)).toEqual([
      'Family: Ankle pumps (both sides): 10 times (3 times a day)',
      'Family: Thigh tightening (knee press) (left): 2 sets of 10 times, hold 5 seconds (twice a day (morning and night))',
      'Bayo Testphysio: Sit to stand: 5 times (twice a day (morning and night))',
    ]);
    const s = planSections(e);
    expect(s.find(x => x.title === 'Exercises (physiotherapy)')?.lines).toEqual(exercisePlanLines(e));
    expect(s.find(x => x.title.startsWith('Care tasks'))).toBeUndefined();
  });
  it('tracking counts the physiotherapist\'s ticks', () => {
    const v = (done: boolean) => ({ memberKey: 'm2', status: 'completed', services: { items: [{ text: taskLine(sts), done }] } });
    expect(taskCompliance(e, [v(true), v(true), v(false)])[0]).toMatchObject({ visits: 3, done: 2 });
  });
});
