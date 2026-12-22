/**
 * Rescheduling: what can be checked without a database. The SQL itself runs
 * against a real Postgres before release (both RLS states). Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { explainTeleconsultError, moveRefusal, staffReschedule, staffMoveSlots, TeleconsultError } from '../teleconsultService';
import { rescheduleRefusalText } from '../public/VisitApp';
import { createTeleconsultApi } from '../public/api';
import { rescheduledMessage } from '../content/messages';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, 'supabase/migrations/20270109100000_teleconsult_reschedule.sql'), 'utf8');
const fn = (name: string) => new RegExp(`FUNCTION public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(SQL)?.[0] ?? '';

describe('the rescheduling migration', () => {
  it('anon may run only the two patient functions, and gets no table', () => {
    const anonFns = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anonFns).toEqual(['app_teleconsult_patient_reschedule', 'app_teleconsult_reschedule_slots']);
    expect(SQL).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON (TABLE )?public\.teleconsult_\w+[^;]*TO[^;]*\banon\b/);
  });
  it('every SECURITY DEFINER function pins its search_path', () => {
    const defs = SQL.split(/CREATE OR REPLACE FUNCTION /).slice(1);
    for (const d of defs.filter(x => /SECURITY DEFINER/.test(x.slice(0, 500)))) {
      expect(d.slice(0, 500), d.slice(0, 60)).toMatch(/SET search_path = public, pg_temp/);
    }
  });
  it('the shared helpers are not callable by anyone but the functions', () => {
    for (const sig of ['app_teleconsult_move(TEXT, TIMESTAMPTZ, TEXT)', 'app_teleconsult_move_slots(TEXT, DATE)', 'app_teleconsult_free_slots(TEXT, TEXT, DATE, DATE, TEXT)']) {
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${sig} FROM PUBLIC, anon, authenticated;`);
    }
  });
  it('staff moves need the book role, a reason, and refuse a booking that has started', () => {
    for (const name of ['app_teleconsult_staff_reschedule', 'app_teleconsult_staff_move_slots']) {
      expect(fn(name), name).toMatch(/app_teleconsult_require\('book', b\.hospital_id\)/);
    }
    expect(fn('app_teleconsult_staff_reschedule')).toMatch(/length\(v_reason\) < 3/);
    expect(fn('app_teleconsult_staff_reschedule')).toMatch(/'started'/);
  });
  it('the patient is held to the window and the count (the owner chose 12 h and two changes)', () => {
    const view = fn('app_teleconsult_patient_view');
    expect(view).toMatch(/v_free_change/);
    expect(view).toMatch(/b\.reschedule_count < v_max/);
    expect(view).toMatch(/coalesce\(cfg\.max_reschedules, 2\)/);
    expect(SQL).toMatch(/SET max_reschedules = 2 WHERE max_reschedules = 1/);
    expect(SQL).toMatch(/ALTER COLUMN max_reschedules SET DEFAULT 2/);
  });
  it('the move is checked under the clinician lock, against free times that leave the booking itself out', () => {
    const move = fn('app_teleconsult_move');
    expect(move).toMatch(/pg_advisory_xact_lock\(hashtext\('app_teleconsult_clinician:' \|\| b\.clinician_id\)\)/);
    expect(move).toMatch(/app_teleconsult_free_slots\(b\.clinician_id, b\.hospital_id, v_day, v_day, b\.id\)/);
    expect(move).not.toMatch(/clinician_id\s*=/); // never another clinician
  });
  it('the guard lets the time change only as a counted move', () => {
    const guard = fn('app_teleconsult_bookings_guard');
    expect(guard).toMatch(/only by rescheduling/);
    expect(guard).toMatch(/keeps its length/);
    expect(guard).toMatch(/NEW\.clinician_id IS DISTINCT FROM OLD\.clinician_id/);
    expect(guard).toMatch(/only with its time/);
  });
  it('a missing reschedule column names this file', () => {
    const e = explainTeleconsultError({ code: '42703', message: 'column teleconsult_bookings.moved_from does not exist' });
    expect(e.message).toContain('20270109100000_teleconsult_reschedule.sql');
  });
});

describe('the patient API', () => {
  it('posts the move with the anon key, no cookies and no referrer', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createTeleconsultApi({ url: 'https://db.test', anonKey: 'anon-test', fetchImpl: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: false, error: 'slot_taken' }), { status: 200 }); }) as unknown as typeof fetch });
    const r = await api.reschedule('a'.repeat(64), '2580', '2027-01-05T09:00:00Z');
    expect(r).toEqual({ ok: false, error: 'slot_taken' });
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/app_teleconsult_patient_reschedule');
    expect(calls[0].init.credentials).toBe('omit');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_token: 'a'.repeat(64), p_pin: '2580', p_starts: '2027-01-05T09:00:00Z' });
    await api.moveSlots('a'.repeat(64), '2580', '2027-01-05');
    expect(calls[1].url).toBe('https://db.test/rest/v1/rpc/app_teleconsult_reschedule_slots');
  });
  it('explains each refusal to the patient', () => {
    expect(rescheduleRefusalText({ ok: false, error: 'slot_taken' })).toMatch(/just been taken/);
    expect(rescheduleRefusalText({ ok: false, error: 'cannot_reschedule' })).toMatch(/call the clinic/);
    expect(rescheduleRefusalText({ ok: false, error: 'wrong_pin', attempts_left: 2 })).toMatch(/PIN/);
  });
});

describe('the staff service', () => {
  const deps = (result: unknown) => ({
    online: () => true,
    supabase: { rpc: async () => ({ data: result, error: null }) } as never,
  });
  it('a refused move throws the reason in words; nothing is changed', async () => {
    await expect(staffReschedule('b1', '2027-01-05T09:00:00Z', 'Clinician in theatre', deps({ ok: false, error: 'slot_taken' }))).rejects.toThrow(/just been taken/);
    await expect(staffReschedule('b1', '2027-01-05T09:00:00Z', 'x', deps({ ok: false, error: 'reason' }))).rejects.toBeInstanceOf(TeleconsultError);
  });
  it('a move returns the new and old times', async () => {
    const r = await staffReschedule('b1', '2027-01-05T09:00:00Z', 'Clinician in theatre', deps({ ok: true, starts_at: '2027-01-05T09:00:00Z', ends_at: '2027-01-05T09:20:00Z', moved_from: '2027-01-04T09:00:00Z' }));
    expect(r.moved_from).toBe('2027-01-04T09:00:00Z');
    const s = await staffMoveSlots('b1', null, deps({ ok: true, from: '2027-01-04', to: '2027-01-10', slots: ['2027-01-05T09:00:00Z'], current: 'x', server_now: 'y' }));
    expect(s.slots).toHaveLength(1);
  });
  it('every refusal code has words', () => {
    for (const error of ['reason', 'slot_taken', 'same_time', 'started', 'not_movable', 'new_code']) expect(moveRefusal({ error }).length).toBeGreaterThan(15);
  });
});

describe('the WhatsApp message after staff move a booking', () => {
  it('gives the old and new time in Nigeria time, never a PIN', () => {
    const m = rescheduledMessage({ patientName: 'Ada Test', reference: 'TC-ABC123', clinicianName: 'Dr Example', startsAt: '2027-01-06T09:00:00Z' }, '2027-01-05T09:00:00Z');
    expect(m).toMatch(/TC-ABC123/);
    expect(m).toMatch(/moved from .*5 Jan.* to .*6 Jan/);
    expect(m).toMatch(/WAT/);
    expect(m).not.toMatch(/PIN/);
  });
});
