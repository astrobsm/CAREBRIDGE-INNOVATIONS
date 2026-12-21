/**
 * Caregiver links: each medicine dose recorded as given, refused or not given
 * (owner's request, 21 Dec 2026). The payload check (the same rules as the
 * server), the 24-hour medicines list and the migration's promises.
 * Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { familyTickProblem, medicineChart } from '../family/familyLogic';
import { MED_OUTCOME_LABEL, type FamilyTaskDoc, type FamilyTick, type FamilyTickPayload } from '../family/familyTypes';

const NOW = new Date('2026-12-21T12:00:00Z');
const ROOT = process.cwd();
const doc = { tasks: [{ id: 'tm', kind: 'medicine', title: 'Medicine: Paracetamol 1 g' }, { id: 'tt', kind: 'reposition' }, { id: 'tv', kind: 'vitals' }] as FamilyTaskDoc[] };
const pay = (taskId: string, details?: FamilyTickPayload['details']): FamilyTickPayload => ({
  v: 1, kind: 'family_tick', clientTickId: 'c-12345678', taskId, doneAt: NOW.toISOString(), deviceSubmittedAt: NOW.toISOString(), doneBy: 'Ada Test', ...(details ? { details } : {}),
});
const at = (hoursAgo: number) => new Date(NOW.getTime() - hoursAgo * 3600e3).toISOString();
const tick = (hoursAgo: number, details: FamilyTick['details'], over: Partial<FamilyTick> = {}): FamilyTick =>
  ({ id: `m-${hoursAgo}`, task_id: 'tm', task_kind: 'medicine', task_title: 'Medicine: Paracetamol 1 g', done_at: at(hoursAgo), done_by_name: 'Mama Test', details, ...over });

describe('the payload check (as the server)', () => {
  it('accepts given, refused and not given on a medicine task', () => {
    for (const med of ['given', 'refused', 'missed'] as const) expect(familyTickProblem(pay('tm', { med }), doc)).toBeNull();
  });
  it('still accepts a medicine entry with no details (older pages)', () => {
    expect(familyTickProblem(pay('tm'), doc)).toBeNull();
  });
  it('refuses an unknown outcome, other keys, and med on another task', () => {
    expect(familyTickProblem(pay('tm', { med: 'half' as never }), doc)).toBe('details');
    expect(familyTickProblem(pay('tm', { med: 'given', ml: 5 }), doc)).toBe('details');
    expect(familyTickProblem(pay('tt', { position: 'left', med: 'given' }), doc)).toBe('details');
    expect(familyTickProblem(pay('tv', { pulse: 80, med: 'given' }), doc)).toBe('details');
  });
});

describe('the medicines list', () => {
  it('lists the last 24 hours newest first, an entry with no outcome as given', () => {
    const rows = medicineChart([tick(30, { med: 'given' }), tick(8, { med: 'refused' }, { note: 'Vomited' }), tick(1, null), { ...tick(2, { position: 'left' }), task_kind: 'reposition' }], NOW);
    expect(rows.map(r => [r.outcome, r.title])).toEqual([['given', 'Paracetamol 1 g'], ['refused', 'Paracetamol 1 g']]);
    expect(rows[1].note).toBe('Vomited');
  });
  it('prefers the title on the current plan', () => {
    expect(medicineChart([tick(1, { med: 'missed' })], NOW, () => 'Medicine: Paracetamol 500 mg')[0].title).toBe('Paracetamol 500 mg');
  });
  it('has plain labels', () => {
    expect(MED_OUTCOME_LABEL).toEqual({ given: 'Given', refused: 'Refused by the patient', missed: 'Not given' });
  });
});

describe('the migration', () => {
  const name = 'supabase/migrations/20270104100000_home_care_family_medicine.sql';
  const sql = readFileSync(join(ROOT, name), 'utf8').replace(/\r\n/g, '\n');
  const prev = readFileSync(join(ROOT, 'supabase/migrations/20261231110000_home_care_family_vitals_io.sql'), 'utf8').replace(/\r\n/g, '\n');
  it('is the staged copy, when staged', () => {
    let staged: string | null = null;
    try { staged = readFileSync(join(ROOT, '../stage5-inputs/run-in-supabase-home-care-family-medicine.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql);
  });
  it('replaces only the problem check, word for word plus the medicine line', () => {
    const fn = (s: string) => s.slice(s.indexOf('CREATE OR REPLACE FUNCTION public.app_home_care_family_problem'), s.indexOf('REVOKE ALL ON FUNCTION public.app_home_care_family_problem'));
    const medLines = /      -- A medicine entry: given, refused by the patient, or not given\.\n      IF k = 'med' AND task ->> 'kind' = 'medicine' AND d ->> 'med' IN \('given', 'refused', 'missed'\) THEN CONTINUE; END IF;\n/;
    expect(fn(sql)).toMatch(medLines);
    expect(fn(sql).replace(medLines, '')).toBe(fn(prev));
    expect([...sql.matchAll(/CREATE OR REPLACE FUNCTION/g)]).toHaveLength(1);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_home_care_family_problem\(public\.home_care_family_links, JSONB\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).not.toMatch(/GRANT |CREATE TABLE|ALTER TABLE|DROP /);
  });
});
