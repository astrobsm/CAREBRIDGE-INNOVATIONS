// Treatment plan sections: frequencies and due items, checks, ICD-10-CM data and search, the cloud rule. Fictional data only.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { addDays, dayOf, daysBetween, dueState, everyFromText, isDueOn, PLAN_EVERY, timesPerDay } from '../carePlan/frequency';
import { CARE_PLAN_LIMITS, carePlanProblems, hasContent, trimDone } from '../carePlan/validate';
import { emptyCarePlan, type CarePlan, type ScheduledLine } from '../carePlan/types';
import { scheduledLines } from '../carePlan/due';
import { DEBRIDEMENT_METHODS, investigationOptions, MONITORING_OPTIONS, NURSING_OPTIONS, nutritionMonitoringLines, physioOptions, riskOptions, WOUND_SCALES } from '../carePlan/catalogues';
import { decodeIcd, formatIcdCode, indexOf, loadIcd10cm, searchIcd } from '../../../data/icd10cm/icd10cm';

const line = (p: Partial<ScheduledLine> = {}): ScheduledLine => ({ id: 'l1', key: 'free:x', label: 'Line', every: 'daily', ...p });
const none = () => 0;

describe('frequencies', () => {
  it('every frequency has a label, and only the several-a-day ones count more than once', () => {
    for (const e of PLAN_EVERY) expect(e.label.length).toBeGreaterThan(1);
    expect(timesPerDay('every_4h')).toBe(6);
    expect(timesPerDay('twice_daily')).toBe(2);
    expect(timesPerDay('weekly')).toBe(1);
  });

  it('counts calendar days, across months and years', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28');
    expect(dayOf(new Date(2026, 11, 19, 23, 59))).toBe('2026-12-19');
  });

  it('due days: once, daily, alternate days, twice weekly, weekly, monthly', () => {
    const from = '2026-12-14';
    expect(isDueOn('once', from, from)).toBe(true);
    expect(isDueOn('once', from, '2026-12-15')).toBe(false);
    expect(isDueOn('daily', from, '2026-12-13')).toBe(false);
    expect(isDueOn('alternate_days', from, '2026-12-16')).toBe(true);
    expect(isDueOn('alternate_days', from, '2026-12-17')).toBe(false);
    expect(['2026-12-14', '2026-12-17', '2026-12-21', '2026-12-24'].every(d => isDueOn('twice_weekly', from, d))).toBe(true);
    expect(isDueOn('twice_weekly', from, '2026-12-15')).toBe(false);
    expect(isDueOn('weekly', from, '2026-12-21')).toBe(true);
    expect(isDueOn('monthly', from, addDays(from, 28))).toBe(true);
  });

  it('due today, done today, with counts for several-a-day lines', () => {
    expect(dueState('daily', '2026-12-19', '2026-12-19', none)).toEqual({ kind: 'due_today', done: 0, target: 1 });
    expect(dueState('daily', '2026-12-19', '2026-12-19', () => 1)).toEqual({ kind: 'done_today', done: 1, target: 1 });
    expect(dueState('every_6h', '2026-12-01', '2026-12-19', () => 2)).toEqual({ kind: 'due_today', done: 2, target: 4 });
  });

  it('a missed day-or-longer line is overdue until its next due day', () => {
    // weekly from Mon 14 Dec, not ticked; on Wed 16 Dec it is overdue since the 14th
    expect(dueState('weekly', '2026-12-14', '2026-12-16', none)).toEqual({ kind: 'overdue', since: '2026-12-14' });
    // ticked on the day: next due on the 21st
    expect(dueState('weekly', '2026-12-14', '2026-12-16', d => (d === '2026-12-14' ? 1 : 0))).toEqual({ kind: 'upcoming', next: '2026-12-21' });
    // a once-only investigation not done stays overdue
    expect(dueState('once', '2026-12-10', '2026-12-19', none)).toEqual({ kind: 'overdue', since: '2026-12-10' });
    expect(dueState('once', '2026-12-10', '2026-12-19', () => 1)).toEqual({ kind: 'finished' });
  });

  it('several-a-day lines never show overdue from earlier days', () => {
    expect(dueState('every_4h', '2026-12-01', '2026-12-19', none).kind).toBe('due_today');
  });

  it('a line starting later is upcoming; when-needed lines are not scheduled', () => {
    expect(dueState('daily', '2026-12-25', '2026-12-19', none)).toEqual({ kind: 'upcoming', next: '2026-12-25' });
    expect(dueState('when_needed', '2026-12-01', '2026-12-19', none)).toEqual({ kind: 'not_scheduled' });
  });

  it('reads catalogue frequency text', () => {
    expect(everyFromText('Twice weekly (daily if fluid shifts expected)')).toBe('twice_weekly');
    expect(everyFromText('Weekly while an inpatient')).toBe('weekly');
    expect(everyFromText('On admission and when needed')).toBe('as_directed');
  });
});

describe('checks before saving', () => {
  const ok = (): CarePlan => ({
    ...emptyCarePlan(),
    diagnoses: [{ id: 'd1', code: 'L89.154', title: 'Pressure ulcer of sacral region, stage 4', kind: 'primary', comment: 'Fictional' }],
    investigations: [line({ id: 'i1', label: 'Full blood count', every: 'twice_weekly' })],
    wounds: [
      { id: 'w1', site: 'Sacrum', stage: 'Stage 4', phase: 'Extension', primary: ['Honey'], secondary: [], every: 'daily', debridement: [{ id: 'b1', method: 'Sharp (bedside)', when: 'Now' }] },
      { id: 'w2', site: 'Heel', side: 'Left', stage: 'Stage 2', phase: 'Repair', primary: [], secondary: [], every: 'alternate_days', debridement: [] },
    ],
  });

  it('a complete plan with several wounds at different stages and phases passes', () => {
    expect(carePlanProblems(ok())).toEqual([]);
  });

  it('flags two primary diagnoses, a bad code, an "as directed" line with no note, a wound with no site, an unnamed debridement', () => {
    const cp = ok();
    cp.diagnoses.push({ id: 'd2', code: 'XX', title: 'Something', kind: 'primary' });
    cp.nursing.push(line({ id: 'n1', label: 'Turn', every: 'as_directed' }));
    cp.wounds.push({ id: 'w3', site: '', primary: [], secondary: [], every: 'daily', debridement: [{ id: 'b2', method: '', when: 'Now' }] });
    const p = carePlanProblems(cp);
    expect(p).toContain('Only one diagnosis can be the primary diagnosis.');
    expect(p).toContain('"XX" is not an ICD-10 code.');
    expect(p.some(x => x.includes('"Turn" is "as directed"'))).toBe(true);
    expect(p).toContain('Wound 3: choose the site.');
    expect(p).toContain('wound 3: choose the debridement method.');
  });

  it('a section over the cloud limit is refused', () => {
    const cp = ok();
    cp.physio = Array.from({ length: CARE_PLAN_LIMITS.perSection + 1 }, (_, i) => line({ id: `p${i}`, label: `Exercise ${i}` }));
    expect(carePlanProblems(cp).some(x => x.startsWith('Too many lines in physiotherapy'))).toBe(true);
  });

  it('stops short of the cloud size rule, which measures the spaced-out jsonb text', () => {
    expect(CARE_PLAN_LIMITS.bytes).toBeLessThan(512 * 1024 * 0.9);
  });

  it('an empty plan is not stored; any one line or nutrition target is', () => {
    expect(hasContent(emptyCarePlan())).toBe(false);
    expect(hasContent({ ...emptyCarePlan(), nutrition: { monitoring: [], energyKcal: 1800 } })).toBe(true);
    expect(hasContent(ok())).toBe(true);
  });

  it('keeps 90 days of ticks, newest first', () => {
    const cp = { ...emptyCarePlan(), done: [
      { line: 'l1', day: '2026-08-01', at: '2026-08-01T09:00:00Z' },
      { line: 'l1', day: '2026-12-18', at: '2026-12-18T09:00:00Z' },
      { line: 'l1', day: '2026-12-19', at: '2026-12-19T09:00:00Z' },
    ] };
    expect(trimDone(cp, '2026-12-19').done.map(d => d.day)).toEqual(['2026-12-19', '2026-12-18']);
  });
});

describe('due lines on the plan page', () => {
  it('every wound has its own dressing line, named by site and side', () => {
    const cp: CarePlan = { ...emptyCarePlan(), wounds: [
      { id: 'w1', site: 'Sacrum', primary: ['Honey'], secondary: [], every: 'daily', debridement: [] },
      { id: 'w2', site: 'Heel', side: 'Left', primary: [], secondary: [], every: 'alternate_days', debridement: [] },
    ], nursing: [line({ id: 'n1', label: 'Reposition', every: 'every_2h' })] };
    const ls = scheduledLines(cp, '2026-12-19');
    expect(ls.map(l => l.label)).toEqual(['Reposition', 'Dressing: Sacrum', 'Dressing: Heel (left)']);
    expect(ls.find(l => l.id === 'w2')?.every).toBe('alternate_days');
  });
});

describe('catalogues', () => {
  it('offers investigations, nursing, risk tools, monitoring, physiotherapy and wound scales', () => {
    expect(investigationOptions().flatMap(c => c.groups.flatMap(g => g.options)).length).toBeGreaterThan(30);
    expect(NURSING_OPTIONS.length).toBeGreaterThan(10);
    expect(MONITORING_OPTIONS.length).toBeGreaterThan(5);
    expect(physioOptions().length).toBeGreaterThan(5);
    expect(riskOptions('1950-01-01').length).toBeGreaterThan(3);
    expect(WOUND_SCALES.map(s => s.id)).toEqual(['npiap', 'wagner', 'depth']);
    expect(DEBRIDEMENT_METHODS.length).toBeGreaterThan(3);
  });

  it('option keys are unique within each list', () => {
    const inv = investigationOptions().flatMap(c => c.groups.flatMap(g => g.options));
    for (const list of [NURSING_OPTIONS, MONITORING_OPTIONS, physioOptions(), riskOptions('1950-01-01'), inv]) {
      const ids = list.map(o => o.key);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('nutrition risk fills a monitoring schedule with valid frequencies', () => {
    let n = 0;
    const ls = nutritionMonitoringLines('high', () => `m${n++}`);
    expect(ls.length).toBeGreaterThan(0);
    expect(carePlanProblems({ ...emptyCarePlan(), nutrition: { monitoring: ls } })).toEqual([]);
  });
});

describe('ICD-10-CM', () => {
  it('formats codes with the dot', () => {
    expect(formatIcdCode('L89154')).toBe('L89.154');
    expect(formatIcdCode('A00')).toBe('A00');
  });

  it('decodes the whole FY2027 list, and finds by word, synonym and code', async () => {
    const idx = await loadIcd10cm();
    expect(idx.entries.length).toBeGreaterThan(90000);
    const byCode = new Map(idx.entries.map(e => [e.code, e]));
    expect(byCode.get('L89.154')?.title).toMatch(/pressure ulcer of sacral region, stage 4/i);
    expect(byCode.get('A00.0')?.title).toMatch(/cholera/i);
    expect(byCode.get('L89')?.billable).toBe(false);
    expect(byCode.get('L89.154')?.billable).toBe(true);
    // codes are unique
    expect(byCode.size).toBe(idx.entries.length);

    const sacral = searchIcd(idx, 'pressure ulcer sacral stage 4', 10);
    expect(sacral.map(e => e.code)).toContain('L89.154');
    expect(searchIcd(idx, 'bedsore heel', 20).some(e => e.code.startsWith('L89.6'))).toBe(true);
    expect(searchIcd(idx, 'sickle cell crisis', 20).some(e => e.code.startsWith('D57'))).toBe(true);
    expect(searchIcd(idx, 'L89.15', 20).every(e => e.code.startsWith('L89.15'))).toBe(true);
    expect(searchIcd(idx, 'type 2 diabetes foot ulcer', 20).some(e => e.code.startsWith('E11.621'))).toBe(true);
    expect(searchIcd(idx, '', 10)).toEqual([]);
  }, 30000);

  it('front-coding round-trips', () => {
    const entries = decodeIcd('0A00*\t0Cholera\n30\t7 due to Vibrio cholerae 01, biovar cholerae\n');
    expect(entries.map(e => [e.code, e.title, e.billable])).toEqual([
      ['A00', 'Cholera', false],
      ['A00.0', 'Cholera due to Vibrio cholerae 01, biovar cholerae', true],
    ]);
    expect(indexOf(entries).entries).toHaveLength(2);
  });
});

describe('the cloud column', () => {
  const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261231100000_treatment_plan_care_plan.sql'), 'utf8').replace(/\r\n/g, '\n');
  it('adds one JSONB column with a CHECK that matches the device limits, and grants nothing', () => {
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS care_plan JSONB');
    expect(sql).toContain("care_plan->>'version' = '1'");
    expect(sql).toContain('octet_length(care_plan::text) <= 524288');
    expect(sql).toContain(`jsonb_array_length(COALESCE(care_plan->'done', '[]'::jsonb)) <= ${CARE_PLAN_LIMITS.done}`);
    for (const k of ['diagnoses', 'investigations', 'nursing', 'risks', 'monitoring', 'medicines', 'wounds', 'physio', 'procedures']) {
      expect(sql).toContain(`jsonb_array_length(COALESCE(care_plan->'${k}', '[]'::jsonb)) <= ${CARE_PLAN_LIMITS.perSection}`);
    }
    expect(sql).not.toMatch(/\bGRANT\b/);
    expect(sql).not.toMatch(/\bDROP\b/i);
  });
});
