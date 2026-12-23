/**
 * Free times when a clinician's hours end close to midnight. The search
 * stepped through the day with a TIME, which wraps past midnight, so hours
 * ending 23:50-23:59 made it loop for ever (the booking page never loaded).
 * A real Postgres run proves it now finishes; this keeps the guard in place.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const FIX = '20270112090000_teleconsult_free_slots_midnight.sql';

/** The last definition of the five-argument free_slots across the teleconsult files. */
function finalFreeSlots(): { file: string; body: string } {
  let last = { file: '', body: '' };
  for (const f of readdirSync(MIG).filter(x => /^2027\d+_teleconsult_.+\.sql$/.test(x)).sort()) {
    const sql = readFileSync(join(MIG, f), 'utf8');
    for (const part of sql.split(/CREATE OR REPLACE FUNCTION /).slice(1)) {
      if (part.startsWith('public.app_teleconsult_free_slots(p_clinician TEXT, p_hospital TEXT, p_from DATE, p_to DATE, p_except TEXT)')) {
        last = { file: f, body: part.split(/\n\$\$;/)[0] };
      }
    }
  }
  return last;
}

describe('free times near midnight', () => {
  it('the final search stops before a step wraps past midnight', () => {
    const { file, body } = finalFreeSlots();
    expect(file >= FIX).toBe(true);
    const guard = body.indexOf('EXIT WHEN t + v_step <= t;');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(body.indexOf('t := t + v_step;'));
  });
  it('the fix replaces nothing else and keeps the function private', () => {
    const sql = readFileSync(join(MIG, FIX), 'utf8');
    expect(sql.match(/CREATE OR REPLACE FUNCTION/g)).toHaveLength(1);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_free_slots\(TEXT, TEXT, DATE, DATE, TEXT\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).not.toMatch(/GRANT /);
    expect(sql).toMatch(/Run 20270109100000_teleconsult_reschedule\.sql first/);
  });
  it('the fixed function is otherwise the same as before', () => {
    const before = readFileSync(join(MIG, '20270109100000_teleconsult_reschedule.sql'), 'utf8').replace(/\r/g, '');
    const a = before.indexOf('CREATE OR REPLACE FUNCTION public.app_teleconsult_free_slots(p_clinician TEXT, p_hospital TEXT, p_from DATE, p_to DATE, p_except TEXT)');
    const orig = before.slice(a, before.indexOf('\n$$;', a));
    const fixed = finalFreeSlots().body.replace(/\r/g, '');
    const withoutGuard = fixed.replace(/\n {8}-- A TIME wraps[^\n]*\n[^\n]*\n {8}EXIT WHEN t \+ v_step <= t;/, '');
    expect('CREATE OR REPLACE FUNCTION ' + withoutGuard).toBe(orig);
  });
});
