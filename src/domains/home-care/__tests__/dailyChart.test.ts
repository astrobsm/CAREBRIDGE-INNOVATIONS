import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { patientLines } from '../../medications/lines';
import { NOW, daysAgo, med, rx } from '../../medications/__tests__/fixtures';
import { FAMILY, familyLinkTasks, newCareTask, newMedicineTask, type CareTask } from '../careTasks';
import { rxOf } from '../medicines';
import { DAILY_CHART_KINDS, withDailyChart } from '../family/dailyChart';

const src = (p: string) => readFileSync(resolve(__dirname, '../../..', p), 'utf8');
const lines = patientLines([rx('r1', daysAgo(1), [
  med({ id: 'm1', name: 'Paracetamol', dosage: '1 g', frequency: '8 hourly', duration: '5 days' }),
  med({ id: 'm2', name: 'Tenofovir/lamivudine/dolutegravir', dosage: '1 tab', frequency: 'daily', duration: '30 days', category: 'antiretrovirals' }),
  med({ id: 'm3', name: 'Amoxicillin', dosage: '500 mg', frequency: '8 hourly', duration: '7 days' }),
])], NOW).active;

describe('home care giver daily chart', () => {
  it('adds every chart and each prescribed medicine to an empty plan, as family tasks', () => {
    const { tasks, added } = withDailyChart([], lines, 1);
    expect(tasks.filter(t => t.kind !== 'medicine').map(t => t.kind)).toEqual([...DAILY_CHART_KINDS]);
    expect(tasks.every(t => t.doneBy === FAMILY)).toBe(true);
    expect(added).toEqual(expect.arrayContaining(['Vital signs', 'Feeding chart (meals, tube feeds, drinks)', 'Intake and output chart (fluids in and out)', 'Turning (repositioning)', 'Continence and diaper care', 'Medicine: Paracetamol', 'Medicine: Amoxicillin']));
    // The giver's link carries all of them.
    const onLink = familyLinkTasks({ plan: { careTasks: tasks } } as never).map(t => t.kind);
    expect(new Set(onLink)).toEqual(new Set([...DAILY_CHART_KINDS, 'medicine']));
  });

  it('never adds HIV medicines (the family link leaves them off)', () => {
    const { tasks } = withDailyChart([], lines, 1);
    expect(tasks.some(t => /Tenofovir/.test(t.rx?.name ?? ''))).toBe(false);
  });

  it('adds only what is missing, and leaves a nurse-given medicine with the nurse', () => {
    const nurseGives: CareTask = newMedicineTask(rxOf(lines.find(l => l.med.name === 'Amoxicillin')!), 'member-nurse', 1);
    const existing = [newCareTask('vitals', FAMILY, 1), nurseGives];
    const { tasks, added } = withDailyChart(existing, lines, 2);
    expect(added).not.toContain('Vital signs');
    expect(added).not.toContain('Medicine: Amoxicillin');
    expect(tasks.filter(t => t.kind === 'vitals')).toHaveLength(1);
    expect(tasks.find(t => t.rx?.name === 'Amoxicillin')!.doneBy).toBe('member-nurse');
    expect(withDailyChart(tasks, lines, 3).added).toEqual([]);
  });

  it('a nurse-only vitals task does not count: the family still gets its own', () => {
    const { added } = withDailyChart([newCareTask('vitals', 'member-nurse', 1)], [], 2);
    expect(added).toContain('Vital signs');
  });

  it('is offered in Send a link and opens the caregiver link there', () => {
    const sheet = src('domains/home-care/components/LinksSheet.tsx');
    expect(sheet).toContain("label: 'Home care giver: daily chart (vitals, medicines, meals, fluids, turning, nappies)'");
    expect(sheet).toContain('data-testid="hc-daily-chart-add"');
    expect(sheet).toMatch(/<FamilyLinkSection e=\{e\}/);
    expect(sheet).toContain('careTasksChangedAt: new Date().toISOString()');
  });
});
