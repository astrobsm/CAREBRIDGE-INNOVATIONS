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
    // The load-test fix (20270116100000) adds only the window that lets the index find nearby bookings.
    const withoutWindow = withoutGuard
      .replace(/\n {2}-- The longest a booking can be[^\n]*\n {2}c_longest CONSTANT INTERVAL := interval '3 hours';/, '')
      .replace(/\n {16}-- Only bookings that could touch this slot[^\n]*\n {16}AND o\.starts_at > s - v_gap - c_longest\n {16}AND o\.starts_at < e \+ v_gap/, '')
      // Practice bookings (20270117100000) never take a real time: the only line that file adds.
      .replace(/\n {16}AND NOT o\.is_rehearsal {2}-- practice bookings never take a real time \(20270117100000\)/, '');
    expect('CREATE OR REPLACE FUNCTION ' + withoutWindow).toBe(orig);
  });
  it('the load-test window can never hide a booking that overlaps the slot', () => {
    const { file, body } = finalFreeSlots();
    expect(file).toBe('20270117100000_teleconsult_rehearsal.sql');
    // A booking overlaps [s, e) with its gap when starts - gap < e and ends + gap > s. Bookings last at most
    // 3 hours (CHECK teleconsult_bookings_times), so ends > s - gap means starts > s - gap - 3 hours.
    expect(body).toContain("c_longest CONSTANT INTERVAL := interval '3 hours';");
    expect(body).toContain('AND o.starts_at > s - v_gap - c_longest');
    expect(body).toContain('AND o.starts_at < e + v_gap');
    const booking = readFileSync(join(MIG, '20270107100000_teleconsult_booking.sql'), 'utf8');
    expect(booking).toMatch(/CONSTRAINT teleconsult_bookings_times CHECK \(ends_at > starts_at AND ends_at - starts_at <= interval '3 hours'\)/);
  });
});
