/**
 * The family link: the snapshot (family tasks only, first name only, never
 * HIV), the due times, the next side, the turning chart, the payload check,
 * the route, the public page's isolation and the migration's promises.
 * Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import type { PatientBasics } from '../documents';
import type { HomeCareEnrolment, TeamMember } from '../types';
import { FAMILY, newCareTask } from '../careTasks';
import { familyDocument, familySnapshotOf } from '../family/familyDocument';
import { dueState, expectedIn, familyTickProblem, nextSide, redSkin, turningChart } from '../family/familyLogic';
import type { FamilyTick, FamilyTickPayload } from '../family/familyTypes';
import { familyLinkText } from '../family/familyMessages';
import { homeCareFamilyLink, homeCareFamilyTokenFromPath, homeCareVisitTokenFromPath, isHomeCareFamilyPath } from '../visits/route';
import { loadQueue, saveQueue } from '../family/public/api';

const NOW = new Date('2026-12-18T12:00:00Z');
const nurse = { id: 'm1', role: 'nurse', source: 'external', name: 'Ada Testnurse' } as TeamMember;
const who: PatientBasics = { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9', dateOfBirth: '1950-01-01', gender: 'male' };
const turn = { ...newCareTask('reposition', FAMILY), id: 'tt' };
const diaper = { ...newCareTask('continence', FAMILY), id: 'td' };
const wound = { ...newCareTask('wound', 'm1'), id: 'tw' };

function enrolment(): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return { ...e, status: 'active', team: [nurse], coordinatorName: 'Chidi Coord', coordinatorPhone: '08031111111',
    plan: { ...e.plan, careTasks: [turn, diaper, wound], escalation: [...(e.plan.escalation ?? []), { sign: 'HIV medicine missed', action: 'call', urgency: 'same_day_review' }] } };
}
const tick = (task: string, hoursAgo: number, over: Partial<FamilyTick> = {}): FamilyTick =>
  ({ id: `${task}-${hoursAgo}`, task_id: task, task_kind: task === 'tt' ? 'reposition' : 'continence', done_at: new Date(NOW.getTime() - hoursAgo * 3600e3).toISOString(), done_by_name: 'Mama', ...over });

describe('the family snapshot', () => {
  const doc = familyDocument(enrolment(), who, DEFAULT_SETTINGS, NOW);
  it('holds only the family tasks, with steps and the interval', () => {
    expect(doc.tasks.map(t => t.id)).toEqual(['tt', 'td']);
    expect(doc.tasks[0]).toMatchObject({ kind: 'reposition', everyHours: 2, frequencyLabel: 'every 2 hours' });
    expect(doc.tasks[0].steps.length).toBeGreaterThan(3);
  });
  it('first name only, no HIV warning sign, coordinator and emergency number', () => {
    expect(doc.patient.firstName).toBe('Chika');
    expect(JSON.stringify(doc)).not.toMatch(/Testpatient|H9/);
    expect(doc.warningSigns.some(w => /HIV/.test(w.sign))).toBe(false);
    expect(doc.warningSigns.length).toBeGreaterThan(0);
    expect(doc.coordinator).toEqual({ name: 'Chidi Coord', phone: '08031111111' });
  });
  it('the snapshot hash follows the content', () => {
    const a = familySnapshotOf(doc, NOW);
    expect(a.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect(familySnapshotOf(doc, new Date(NOW.getTime() + 1000)).contentHash).toBe(a.contentHash);
  });
});

describe('due times, sides and the chart', () => {
  const t = { id: 'tt', everyHours: 2 };
  it('next due is the last turn plus 2 hours; overdue after that', () => {
    expect(dueState(t, [tick('tt', 1)], NOW)).toMatchObject({ overdue: false, dueAt: new Date(NOW.getTime() + 3600e3).toISOString() });
    expect(dueState(t, [tick('tt', 3)], NOW)).toMatchObject({ overdue: true, lateMinutes: 60 });
    expect(dueState(t, [], NOW)).toMatchObject({ lastAt: null, overdue: false });
  });
  it('the side goes left, back, right, left', () => {
    expect(nextSide([], 'tt')).toBe('left');
    expect(nextSide([tick('tt', 1, { details: { position: 'left' } })], 'tt')).toBe('back');
    expect(nextSide([tick('tt', 1, { details: { position: 'right' } }), tick('tt', 3, { details: { position: 'back' } })], 'tt')).toBe('left');
  });
  it('the chart is oldest first with long gaps marked; only the last 24 h', () => {
    const rows = turningChart(t, [tick('tt', 1), tick('tt', 5), tick('tt', 7), tick('tt', 30)], NOW);
    expect(rows.map(r => r.gapHours)).toEqual([23, 2, 4]);
    expect(rows.map(r => r.longGap)).toEqual([true, false, true]);
  });
  it('expected a day and red skin', () => {
    expect(expectedIn(t, 24)).toBe(12);
    expect(expectedIn({ everyHours: null }, 24)).toBe(0);
    expect(redSkin([tick('td', 2, { details: { skin: 'red' } }), tick('td', 30, { details: { skin: 'red' } })], NOW)).toHaveLength(1);
  });
});

describe('the tick payload (the server checks the same)', () => {
  const doc = familyDocument(enrolment(), who, DEFAULT_SETTINGS, NOW);
  const p = (over: Partial<FamilyTickPayload> = {}): FamilyTickPayload => ({ v: 1, kind: 'family_tick', clientTickId: 'abcdefgh12', taskId: 'tt', doneAt: NOW.toISOString(), deviceSubmittedAt: NOW.toISOString(), doneBy: 'Mama', details: { position: 'left', skin: 'ok' }, ...over });
  it('accepts a turn and a diaper change', () => {
    expect(familyTickProblem(p(), doc)).toBeNull();
    expect(familyTickProblem(p({ taskId: 'td', details: { output: 'both', skin: 'red' } }), doc)).toBeNull();
  });
  it('refuses a staff task, wrong details, no name, the future', () => {
    expect(familyTickProblem(p({ taskId: 'tw' }), doc)).toBe('task');
    expect(familyTickProblem(p({ taskId: 'td', details: { position: 'left' } }), doc)).toBe('details');
    expect(familyTickProblem(p({ doneBy: '  ' }), doc)).toBe('doneBy');
    expect(familyTickProblem(p({ doneAt: new Date(NOW.getTime() + 600e3).toISOString() }), doc)).toBe('time');
  });
});

describe('route, message, queue', () => {
  it('the family path is under the visit path and not read as a visit token', () => {
    const link = homeCareFamilyLink('https://x.test/', 'a'.repeat(40));
    expect(link).toBe(`https://x.test/home-care-visit/family/${'a'.repeat(40)}`);
    const path = new URL(link).pathname;
    expect(homeCareFamilyTokenFromPath(path)).toBe('a'.repeat(40));
    expect(isHomeCareFamilyPath(path)).toBe(true);
    expect(homeCareVisitTokenFromPath(path)).toBeNull();
    expect(isHomeCareFamilyPath(`/home-care-visit/${'a'.repeat(40)}`)).toBe(false);
  });
  it('the message uses initials and never carries the PIN', () => {
    const m = familyLinkText('https://x.test/l', { familyName: 'Ngozi Test', patientName: 'Chika Testpatient', practiceName: 'Test Clinic', expiresAt: NOW });
    expect(m).toMatch(/Dear Ngozi/);
    expect(m).toMatch(/C\.?T\.?/);
    expect(m).not.toMatch(/Testpatient/);
    expect(m).toMatch(/PIN separately/);
  });
  it('unsent entries survive on the phone and clear when sent', () => {
    const mem = new Map<string, string>();
    const store = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) };
    const tok = 'b'.repeat(40);
    const q: FamilyTickPayload[] = [{ v: 1, kind: 'family_tick', clientTickId: 'abcdefgh12', taskId: 'tt', doneAt: NOW.toISOString(), deviceSubmittedAt: NOW.toISOString(), doneBy: 'Mama' }];
    saveQueue(store, tok, q);
    expect(loadQueue(store, tok)).toEqual(q);
    expect([...mem.values()].join()).not.toMatch(/pin/i);
    saveQueue(store, tok, []);
    expect(loadQueue(store, tok)).toEqual([]);
  });
});

describe('the family link migration', () => {
  const sql = readFileSync(join(process.cwd(), 'supabase/migrations/20261229100000_home_care_family_link.sql'), 'utf8');
  it('gives anon only the three family RPCs and no table', () => {
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_family_link_status', 'app_home_care_family_open', 'app_home_care_family_tick']);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_family_[a-z_]+ TO anon/i);
  });
  it('idempotent ticks, a daily limit, scoping registered', () => {
    expect(sql).toMatch(/UNIQUE \(link_id, client_tick_id\)/);
    expect(sql).toMatch(/c_max_per_day CONSTANT INTEGER := 80;/);
    expect(sql).toMatch(/'home_care_family_ticks',\s+'patient'/);
  });
  it('the public page and the server agree on the RPC names', () => {
    const api = readFileSync(join(process.cwd(), 'src/domains/home-care/family/public/api.ts'), 'utf8');
    for (const n of [...api.matchAll(/'(app_home_care_family_[a-z_]+)'/g)].map(m => m[1])) expect(sql).toContain(`FUNCTION public.${n}(`);
  });
});
