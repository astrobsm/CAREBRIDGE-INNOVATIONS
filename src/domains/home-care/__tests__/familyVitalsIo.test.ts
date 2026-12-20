/**
 * Caregiver links: vital signs with real numbers and the intake and output
 * chart (owner's request, 20 Dec 2026). The payload check (the same rules as
 * the server), the 24-hour balance, the worrying readings, the form helpers,
 * the snapshot and the migration's promises. Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import type { PatientBasics } from '../documents';
import type { HomeCareEnrolment } from '../types';
import { FAMILY, newCareTask, taskLine, taskSteps } from '../careTasks';
import { ADDABLE_TASK_KINDS, CARE_TASK_LABEL, FREQUENCIES_FOR } from '../careTaskProtocol';
import { familyDocument } from '../family/familyDocument';
import { familyTickProblem, ioChart, signedMl, vitalConcerns, vitalOk, vitalRows, vitalsText } from '../family/familyLogic';
import type { FamilyTaskDoc, FamilyTick, FamilyTickPayload } from '../family/familyTypes';
import { fluidDetails, newFluidForm, vitalFieldsFor, vitalsDetails } from '../family/public/ChartParts';

const NOW = new Date('2026-12-20T12:00:00Z');
const ROOT = process.cwd();
const who: PatientBasics = { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9', dateOfBirth: '1950-01-01', gender: 'male' };
const vit = { ...newCareTask('vitals', FAMILY), id: 'tv' };
const io = { ...newCareTask('fluids', FAMILY), id: 'tio' };
const feed = { ...newCareTask('feeding', FAMILY), id: 'tf' };

function enrolment(): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return { ...e, status: 'active', plan: { ...e.plan, careTasks: [{ ...vit, items: ['bp', 'pulse', 'glucose'] }, io, feed] } };
}
const doc = { tasks: [{ id: 'tv', kind: 'vitals' }, { id: 'tio', kind: 'fluids' }, { id: 'tf', kind: 'feeding' }, { id: 'tt', kind: 'reposition' }] as FamilyTaskDoc[] };
const pay = (taskId: string, details?: FamilyTickPayload['details']): FamilyTickPayload => ({
  v: 1, kind: 'family_tick', clientTickId: 'c-12345678', taskId, doneAt: NOW.toISOString(), deviceSubmittedAt: NOW.toISOString(), doneBy: 'Ada Test', ...(details ? { details } : {}),
});
const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3600e3).toISOString();
const t = (kind: string, hoursAgo: number, details: FamilyTick['details']): FamilyTick => ({ id: `${kind}-${hoursAgo}-${Math.random()}`, task_id: `t-${kind}`, task_kind: kind, done_at: at(hoursAgo), done_by_name: 'Mama', details });

describe('the plan and the snapshot', () => {
  it('intake and output is a task the plan can give the family', () => {
    expect(ADDABLE_TASK_KINDS).toContain('fluids');
    expect(CARE_TASK_LABEL.fluids).toMatch(/Intake and output/);
    expect(FREQUENCIES_FOR.fluids[0]).toBe('every_4h');
    expect(taskLine(io)).toMatch(/24-hour balance/);
    expect(taskSteps(io).join(' ')).toMatch(/catheter bag/);
  });
  it('the vital signs task carries the readings the plan asks for', () => {
    const d = familyDocument(enrolment(), who, DEFAULT_SETTINGS, NOW);
    expect(d.tasks.find(x => x.id === 'tv')?.items).toEqual(['bp', 'pulse', 'glucose']);
    expect(d.tasks.find(x => x.id === 'tio')?.items).toBeUndefined();
    expect(d.tasks.map(x => x.kind)).toEqual(['vitals', 'fluids', 'feeding']);
  });
  it('an older link without items shows the default four', () => {
    expect(vitalFieldsFor({}).map(f => f.key)).toEqual(['sbp', 'dbp', 'pulse', 'temp', 'spo2']);
    expect(vitalFieldsFor({ items: ['glucose'] }).map(f => f.key)).toEqual(['glucose']);
  });
});

describe('the payload check (as the server)', () => {
  it('vital signs', () => {
    expect(familyTickProblem(pay('tv', { sbp: 128, dbp: 82, pulse: 76, temp: 36.8, spo2: 97 }), doc)).toBeNull();
    expect(familyTickProblem(pay('tv', { sbp: 70, dbp: 40 }), doc)).toBeNull();
    expect(familyTickProblem(pay('tv', {}), doc)).toBe('vitals');
    expect(familyTickProblem(pay('tv'), doc)).toBe('vitals');
    expect(familyTickProblem(pay('tv', { sbp: 120 }), doc)).toBe('vitals');
    expect(familyTickProblem(pay('tv', { sbp: 80, dbp: 80 }), doc)).toBe('vitals');
    expect(familyTickProblem(pay('tv', { pulse: 400 }), doc)).toBe('details');
    expect(familyTickProblem(pay('tv', { temp: 36.85 }), doc)).toBe('details');
    expect(familyTickProblem(pay('tv', { pulse: 72.5 }), doc)).toBe('details');
    expect(familyTickProblem(pay('tt', { pulse: 80 }), doc)).toBe('details');
  });
  it('one decimal is exact even where floating point is not', () => {
    for (const v of [36.6, 37.2, 38.1, 35.5, 41.3]) expect(vitalOk('temp', v)).toBe(true);
    expect(vitalOk('glucose', 5.4)).toBe(true);
    expect(vitalOk('weightKg', 61.5)).toBe(true);
    expect(vitalOk('sbp', 120.5)).toBe(false);
  });
  it('intake and output', () => {
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'urine', ml: 350, urineRoute: 'catheter' }), doc)).toBeNull();
    expect(familyTickProblem(pay('tio', { io: 'in', what: 'drink', ml: 200, offered: 'ORS' }), doc)).toBeNull();
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'vomit', ml: 150, estimated: true }), doc)).toBeNull();
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'drain', ml: 40, site: 'Right side drain' }), doc)).toBeNull();
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'drain', ml: 40, site: '  ' }), doc)).toBe('details');
    expect(familyTickProblem(pay('tio', { io: 'in', what: 'urine', ml: 100 }), doc)).toBe('details');
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'urine' }), doc)).toBe('fluids');
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'urine', ml: 3001 }), doc)).toBe('details');
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'vomit', ml: 50, urineRoute: 'voided' }), doc)).toBe('details');
    expect(familyTickProblem(pay('tio', { io: 'out', what: 'vomit', ml: 50, estimated: false }), doc)).toBe('details');
  });
  it('the server file states the same ranges as the page', () => {
    const sql = readFileSync(join(ROOT, 'supabase/migrations/20261231110000_home_care_family_vitals_io.sql'), 'utf8');
    expect(sql).toMatch(/WHEN 'sbp'\s+THEN x BETWEEN 40 AND 300/);
    expect(sql).toMatch(/WHEN 'temp'\s+THEN x BETWEEN 25 AND 45 AND x \* 10 = round\(x \* 10\)/);
    expect(sql).toMatch(/WHEN 'weightKg' THEN x BETWEEN 0\.5 AND 400/);
    expect(sql).toMatch(/'urine', 'vomit', 'stool', 'drain', 'other_out'/);
  });
});

describe('the 24-hour intake and output', () => {
  const ticks = [
    t('fluids', 1, { io: 'out', what: 'urine', ml: 350, urineRoute: 'catheter' }),
    t('fluids', 2, { io: 'in', what: 'drink', ml: 200 }),
    t('fluids', 3, { io: 'out', what: 'vomit', ml: 150, estimated: true }),
    t('feeding', 4, { feed: 'tube', ml: 250, flushMl: 50 }),
    t('feeding', 5, { feed: 'drink', ml: 100 }),
    t('feeding', 6, { feed: 'meal', eaten: 'half' }),
    t('fluids', 30, { io: 'in', what: 'drink', ml: 999 }),
    t('vitals', 1, { pulse: 80 }),
  ];
  it('in, out, balance, urine; the feeding chart counts; a meal and yesterday do not', () => {
    const c = ioChart(ticks, NOW);
    expect(c).toMatchObject({ inMl: 600, outMl: 500, balanceMl: 100, urineMl: 350, anyEstimated: true });
    expect(c.rows).toHaveLength(5);
    expect(c.rows[0].at < c.rows[4].at).toBe(true);
    expect(c.byWhat).toMatchObject({ tube: 300, drink: 300, urine: 350, vomit: 150 });
  });
  it('signed balance', () => {
    expect(signedMl(100)).toBe('+100 ml');
    expect(signedMl(-250)).toBe('−250 ml');
    expect(signedMl(0)).toBe('0 ml');
  });
});

describe('the readings and when to call (draft thresholds)', () => {
  it('flags the worrying ones in an adult', () => {
    expect(vitalConcerns({ sbp: 85, dbp: 50 }, 'adult')).toHaveLength(1);
    expect(vitalConcerns({ temp: 38.4, pulse: 125, spo2: 90 }, 'older')).toHaveLength(3);
    expect(vitalConcerns({ sbp: 128, dbp: 82, pulse: 76, temp: 36.8, spo2: 97 }, 'adult')).toEqual([]);
    expect(vitalConcerns({ glucose: 3.2 }, 'unknown')[0]).toMatch(/sugary drink/);
  });
  it('never applies adult thresholds to a child', () => {
    expect(vitalConcerns({ pulse: 140, rr: 30 }, 'child')).toEqual([]);
  });
  it('the readings list, newest first, with the text', () => {
    const rows = vitalRows([t('vitals', 5, { sbp: 120, dbp: 80 }), t('vitals', 1, { temp: 38.5 }), t('vitals', 80, { pulse: 70 })], NOW, 'adult');
    expect(rows.map(r => Object.keys(r.values))).toEqual([['temp'], ['sbp', 'dbp']]);
    expect(rows[0].concerns).toHaveLength(1);
    expect(vitalsText({ sbp: 120, dbp: 80, pulse: 72, temp: 36.8 })).toBe('BP 120/80 · pulse 72 · 36.8 °C');
  });
});

describe('the caregiver forms', () => {
  const task = { items: ['bp', 'pulse', 'temp'] };
  it('readings: blanks skipped, commas read as points, nonsense refused', () => {
    expect(vitalsDetails(task, { sbp: '128', dbp: '82', temp: '36,8' })).toEqual({ sbp: 128, dbp: 82, temp: 36.8 });
    expect(vitalsDetails(task, { pulse: '' })).toBeNull();
    expect(vitalsDetails(task, { sbp: '128' })).toBeNull();
    expect(vitalsDetails(task, { pulse: '7a' })).toBeNull();
    expect(vitalsDetails(task, { pulse: '500' })).toBeNull();
    expect(vitalsDetails(task, { spo2: '95' })).toBeNull(); // not asked for: ignored, so nothing entered
  });
  it('every form result passes the payload check', () => {
    const d = vitalsDetails(task, { sbp: '128', dbp: '82', pulse: '76', temp: '37.2' })!;
    expect(familyTickProblem(pay('tv', d), doc)).toBeNull();
    const f = fluidDetails({ ...newFluidForm(), io: 'out', what: 'drain', ml: '40', site: ' Right side drain ', estimated: true })!;
    expect(f).toEqual({ io: 'out', what: 'drain', ml: 40, estimated: true, site: 'Right side drain' });
    expect(familyTickProblem(pay('tio', f), doc)).toBeNull();
    const u = fluidDetails({ ...newFluidForm(), what: 'urine', ml: '300', urineRoute: 'catheter' })!;
    expect(familyTickProblem(pay('tio', u), doc)).toBeNull();
  });
  it('intake: no estimate, no route, needs what and ml', () => {
    expect(fluidDetails({ ...newFluidForm(), io: 'in', what: 'drink', ml: '200', estimated: true, offered: 'Pap' })).toEqual({ io: 'in', what: 'drink', ml: 200, offered: 'Pap' });
    expect(fluidDetails({ ...newFluidForm(), io: 'in', what: '', ml: '200' })).toBeNull();
    expect(fluidDetails({ ...newFluidForm(), io: 'in', what: 'urine', ml: '200' })).toBeNull();
    expect(fluidDetails({ ...newFluidForm(), what: 'urine', ml: '' })).toBeNull();
    expect(fluidDetails({ ...newFluidForm(), what: 'drain', ml: '20', site: '' })).toBeNull();
  });
});

describe('the migration', () => {
  const sql = readFileSync(join(ROOT, 'supabase/migrations/20261231110000_home_care_family_vitals_io.sql'), 'utf8');
  it('the staged copy is the migration', () => {
    let staged: string | null = null;
    try { staged = readFileSync(join(ROOT, '../stage5-inputs/run-in-supabase-home-care-family-vitals-io.sql'), 'utf8'); } catch { /* not on CI */ }
    // Line endings differ by checkout (CRLF here, LF in the staged copy); the text must not.
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql.replace(/\r\n/g, '\n'));
  });
  it('gives anon nothing new, raises the daily limit, never loses an entry to the chart', () => {
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_family_open', 'app_home_care_family_tick']);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_home_care_vital_ok\(TEXT, NUMERIC\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/c_max_per_day CONSTANT INTEGER := 150;/);
    expect(sql).toMatch(/EXCEPTION WHEN OTHERS THEN\s+-- Never lose the caregiver's entry/);
    expect(sql).toMatch(/to_regclass\('public\.fluid_balance_entries'\) IS NOT NULL/);
    expect(sql).not.toMatch(/CREATE TABLE|ALTER TABLE|DROP /);
  });
  it('the public chart parts import nothing of the EMR', () => {
    const src = readFileSync(join(ROOT, 'src/domains/home-care/family/public/ChartParts.tsx'), 'utf8');
    expect([...src.matchAll(/from '([^']+)'/g)].map(m => m[1]).sort()).toEqual(['../familyLogic', '../familyTypes']);
  });
});
