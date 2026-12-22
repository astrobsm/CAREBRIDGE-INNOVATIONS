/**
 * Caregiver-link medicine doses go straight onto the medication chart, on
 * the server (owner, 22 Dec 2026). The SQL itself is run on PGlite outside
 * the suite; here: the migration replaces only what it says, and reads the
 * dose exactly as the app's own copy does (caregiverDoses.ts).
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { CHART_STATUS, caregiverAdministration } from '../family/caregiverDoses';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');
const sql = read('supabase/migrations/20270106100000_home_care_family_doses_to_chart.sql');
const prev = read('supabase/migrations/20270105100000_home_care_family_vitals_to_record.sql');
const fn = (s: string, name: string) => { const i = s.indexOf(`CREATE OR REPLACE FUNCTION public.${name}`); return s.slice(i, s.indexOf('$$;', i) + 3); };

describe('caregiver doses straight onto the chart (migration)', () => {
  it('is the staged copy, when staged', () => {
    let staged: string | null = null;
    try { staged = readFileSync(join(ROOT, '../stage5-inputs/run-in-supabase-home-care-family-doses-to-chart.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql);
  });

  it('the tick function is the previous one plus the chart step, word for word', () => {
    const now = fn(sql, 'app_home_care_family_tick');
    const before = fn(prev, 'app_home_care_family_tick');
    const stripped = now
      .replace('  v_tick public.home_care_family_ticks%ROWTYPE;\n', '')
      .replace(/  -- The patient's medication chart:[\s\S]*?  END IF;\n\n(?=  UPDATE public\.home_care_family_links)/, '');
    expect(stripped).toBe(before);
    expect(now).toMatch(/PERFORM public\.app_home_care_family_dose_to_chart\(v_tick\);\n    EXCEPTION WHEN OTHERS THEN\n      PERFORM public\.app_home_care_family_log\(l\.id, false, 'dose_chart_failed'/);
  });

  it('adds no table or column, and the helper is not callable from outside', () => {
    expect(sql).not.toMatch(/CREATE TABLE|ALTER TABLE|DROP |GRANT [^\n]*TO PUBLIC/);
    expect(sql).not.toMatch(/GRANT [^\n]*app_home_care_family_dose_to_chart/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_home_care_family_dose_to_chart\(public\.home_care_family_ticks\) FROM anon, authenticated;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_home_care_family_tick\(TEXT, TEXT, JSONB\) TO anon, authenticated, service_role;/);
    expect([...sql.matchAll(/CREATE OR REPLACE FUNCTION/g)]).toHaveLength(4);
  });

  it('writes the dose as the app copy does (same id, statuses, reasons, names)', () => {
    const helper = fn(sql, 'app_home_care_family_dose_to_chart');
    expect(helper).toMatch(/'id', 'hcfam-' \|\| t\.id/);
    expect(helper).toContain(`WHEN 'refused' THEN '${CHART_STATUS.refused}' WHEN 'missed' THEN '${CHART_STATUS.missed}' ELSE '${CHART_STATUS.given}'`);
    const row = { id: 's1', prescriptionId: 'r1', medicationName: 'X', dosage: '1', route: 'oral' } as never;
    const tick = (med: 'refused' | 'missed') => caregiverAdministration({ id: 'c' }, row, { id: 'k', task_id: 't', task_kind: 'medicine', done_at: '2026-12-22T08:00:00Z', done_by_name: 'A', details: { med } }, new Date());
    expect(helper).toContain(`'${tick('refused').reasonNotGiven}'`);
    expect(helper).toContain(`'${tick('missed').reasonNotGiven}'`);
    expect(helper).toContain("'Entered on the caregiver link by '");
    expect(helper).toContain("' (caregiver link)'");
    expect(helper).toContain("'unscheduled', true");
  });

  it('backfills the last 7 days once (the helper skips a dose already there)', () => {
    expect(sql).toMatch(/WHERE task_kind = 'medicine' AND done_at > now\(\) - interval '7 days'/);
    expect(fn(sql, 'app_home_care_family_dose_to_chart')).toMatch(/WHERE x ->> 'id' = 'hcfam-' \|\| t\.id\) THEN\n    RETURN 'already';/);
  });
});
