// ---------------------------------------------------------------------------
// The teleconsultation load test (scripts/teleconsult-load-test.mjs) must only
// ever run against a database on this machine, and the fixes it led to
// (20270116100000_teleconsult_load_fixes.sql) must keep the rules they touch.
// ---------------------------------------------------------------------------

import { describe, it, expect, beforeAll } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

let checkLoadTestTarget: (raw: unknown) => { ok: boolean; problem?: string; url?: URL };
let percentile: (values: number[], p: number) => number | null;
let throwawayDbName: (now?: number) => string;
let referenceFor: (n: number) => string;

beforeAll(async () => {
  const libPath = '../../../scripts/lib/loadTestTarget.mjs';
  const lib: any = await import(/* @vite-ignore */ libPath);
  ({ checkLoadTestTarget, percentile, throwawayDbName, referenceFor } = lib);
});

const root = join(__dirname, '..', '..', '..');
const script = readFileSync(join(root, 'scripts', 'teleconsult-load-test.mjs'), 'utf8');
const fixes = readFileSync(join(root, 'supabase', 'migrations', '20270116100000_teleconsult_load_fixes.sql'), 'utf8');

describe('load test target', () => {
  it.each([
    'postgres://postgres:pw@127.0.0.1:55641/postgres',
    'postgres://postgres:pw@localhost:5432/postgres',
    'postgresql://postgres@[::1]:5432/postgres',
    'postgres://postgres:pw@127.0.0.1:55641/postgres?sslmode=disable',
  ])('accepts a database on this machine: %s', (url) => {
    expect(checkLoadTestTarget(url).ok).toBe(true);
  });

  it.each([
    ['a hosted Supabase database', 'postgres://postgres:pw@db.abcdefghijklmnopqrst.supabase.co:5432/postgres'],
    ['the Supabase pooler', 'postgres://postgres.ref:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres'],
    ['another machine on the network', 'postgres://postgres:pw@192.168.1.20:5432/postgres'],
    ['a name that only looks local', 'postgres://postgres:pw@localhost.example.com:5432/postgres'],
    ['a local tunnel to Supabase', 'postgres://postgres:pw@127.0.0.1:6543/postgres?host=db.x.supabase.co'],
    ['a TLS connection (a tunnel, not a throwaway)', 'postgres://postgres:pw@127.0.0.1:5432/postgres?sslmode=require'],
    ['an http URL', 'http://127.0.0.1:5432/postgres'],
    ['nothing', ''],
    ['not a string', undefined],
    ['garbage', 'not a url'],
  ])('refuses %s', (_label, url) => {
    const r = checkLoadTestTarget(url);
    expect(r.ok).toBe(false);
    expect(r.problem).toBeTruthy();
  });

  it('checks the target before it connects to anything', () => {
    const guard = script.indexOf('checkLoadTestTarget(opt(');
    const firstConnect = script.indexOf('.connect()');
    expect(guard).toBeGreaterThan(0);
    expect(guard).toBeLessThan(firstConnect);
    expect(script).toMatch(/if \(!target\.ok\) \{.*process\.exit\(2\); \}/);
  });

  it('only ever creates and drops its own throwaway database', () => {
    expect(throwawayDbName(0)).toBe('tc_load_0');
    expect(throwawayDbName()).toMatch(/^tc_load_[0-9a-z]+$/);
    const drops = script.match(/DROP DATABASE [^`]*/g) ?? [];
    expect(drops).toEqual(['DROP DATABASE ${DB} WITH (FORCE)']);
    expect(script).toMatch(/const DB = throwawayDbName\(\)/);
  });

  it('runs requests the way PostgREST does, with Supabase\'s time limits', () => {
    expect(script).toMatch(/SET LOCAL ROLE \$\{role\}/);
    expect(script).toMatch(/anon: '3s', authenticated: '8s'/);
  });

  it('uses fictional people only', () => {
    expect(script).not.toMatch(/@(?!test\.invalid)[a-z0-9-]+\.(com|ng|org)/i);
    expect(script).toMatch(/fullName: 'Test Patient'/);
  });
});

describe('load test helpers', () => {
  it('percentile is nearest-rank', () => {
    expect(percentile([], 50)).toBeNull();
    expect(percentile([5], 99)).toBe(5);
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 50)).toBe(50);
    expect(percentile(v, 95)).toBe(95);
    expect(percentile(v, 100)).toBe(100);
  });

  it('references match the app\'s shape and do not repeat', () => {
    const shape = /^TC-[A-HJ-NP-Z2-9]{6}$/;
    const seen = new Set<string>();
    for (const n of [0, 1, 31, 32, 1023, 300000000, 300020000, 600000000]) {
      const r = referenceFor(n);
      expect(r).toMatch(shape);
      seen.add(r);
    }
    expect(seen.size).toBe(8);
  });
});

describe('load fixes migration', () => {
  const body = (fn: string) => {
    const start = fixes.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    expect(start).toBeGreaterThan(0);
    return fixes.slice(start, fixes.indexOf('\n$$;', start)).replace(/\r/g, '');
  };

  it('keeps every rate limit at its old value', () => {
    const gate = body('app_teleconsult_intake_gate');
    for (const c of ['c_ip_per_hour CONSTANT INTEGER := 5', 'c_ip_per_day CONSTANT INTEGER := 15',
      'c_ip_failed_per_hour CONSTANT INTEGER := 30', 'c_global_per_day CONSTANT INTEGER := 300']) {
      expect(gate).toContain(c);
    }
  });

  it('locks per address first, and the whole practice only near the cap', () => {
    const gate = body('app_teleconsult_intake_gate');
    const perIp = gate.indexOf(`hashtext('app_teleconsult_intake:' || p_form || ':' || coalesce(p_ip, ''))`);
    const global = gate.indexOf(`hashtext('app_teleconsult_intake:' || p_form))`);
    expect(perIp).toBeGreaterThan(0);
    expect(global).toBeGreaterThan(perIp);
    expect(gate.slice(0, global)).toMatch(/IF v_global >= c_global_per_day - c_global_margin THEN\s*(--[^\n]*\n\s*)*PERFORM pg_advisory_xact_lock\($/m);
    expect(gate).toContain('c_global_margin CONSTANT INTEGER := 50');
  });

  it('no longer reads information_schema in the per-slot clash check', () => {
    const clash = body('app_teleconsult_appointment_clash');
    expect(clash).not.toMatch(/information_schema/);
    for (const col of ['clinician_id', 'appointment_date', 'appointment_time', 'end_time']) {
      expect(clash).toContain(`a.attname = '${col}'`);
    }
    expect(clash).toContain("IN ('timestamptz'::regtype, 'timestamp'::regtype, 'date'::regtype)");
  });

  it('changes no table and opens nothing to the public', () => {
    expect(fixes).not.toMatch(/\b(CREATE|ALTER|DROP) TABLE\b/i);
    expect(fixes).not.toMatch(/\bGRANT\b/);
    // Only the two deletion functions run as the owner, as they already did.
    const definers = fixes.replace(/\r/g, '').split('CREATE OR REPLACE FUNCTION ').slice(1)
      .filter(f => /\nSECURITY DEFINER\n/.test(f.slice(0, f.indexOf('AS $$')))).map(f => f.slice(0, f.indexOf('(')));
    expect(definers).toEqual(['public.app_teleconsult_purge', 'public.app_teleconsult_purge_due']);
    expect(fixes).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_intake_gate\(TEXT, TEXT\) FROM PUBLIC, anon, authenticated;/);
    expect(fixes).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_appointment_clash\(TEXT, TIMESTAMPTZ, TIMESTAMPTZ\) FROM PUBLIC, anon, authenticated;/);
  });

  it('runs after the other teleconsultation files', () => {
    expect(fixes).toContain("to_regprocedure('public.app_teleconsult_purge()') IS NULL");
  });

  it('runs after the pilot file (20270115100000), whose deletion step it keeps', () => {
    expect(fixes).toContain("to_regclass('public.teleconsult_invitations') IS NULL");
    expect(fixes).toContain("to_regprocedure('public.app_teleconsult_create_invite(jsonb)') IS NULL");
    expect(fixes).toContain("attname = 'invitations'");
    expect(fixes).toContain("RAISE EXCEPTION 'Run 20270115100000_teleconsult_pilot_invites.sql first (then this file).'");
  });
});

describe('automatic deletion in batches', () => {
  const body = (fn: string) => {
    const start = fixes.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
    expect(start).toBeGreaterThan(0);
    return fixes.slice(start, fixes.indexOf('\n$$;', start)).replace(/\r/g, '');
  };
  const notify = readFileSync(join(root, 'supabase', 'migrations', '20270113100000_teleconsult_notify_retention.sql'), 'utf8').replace(/\r/g, '');

  it('keeps the batch sizes in one place', () => {
    const batch = body('app_teleconsult_purge_batch');
    expect(batch).toMatch(/WHEN 'receipt_picture' THEN 300/);
    expect(batch).toMatch(/WHEN 'transcript'\s+THEN 100/);
    expect(batch).toMatch(/WHEN 'unfinished'\s+THEN 300/);
    expect(batch).toMatch(/WHEN 'alert'\s+THEN 2000/);
    expect(batch).toMatch(/WHEN 'invitation'\s+THEN 2000/);
  });

  it('limits every kind of deletion in one run', () => {
    const purge = body('app_teleconsult_purge');
    for (const k of ['receipt_picture', 'transcript', 'unfinished', 'alert', 'invitation']) {
      expect(purge).toContain(`LIMIT public.app_teleconsult_purge_batch('${k}')`);
    }
  });

  it('deletes exactly what it deleted before: same periods, same conditions', () => {
    const purge = body('app_teleconsult_purge');
    for (const rule of [
      "q.status <> 'pending' AND q.image_deleted_at IS NULL",
      "q.decided_at < now() - public.app_teleconsult_keep('receipt_picture')",
      "b.signed_at < now() - public.app_teleconsult_keep('transcript')",
      "b.booking_status IN ('expired', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure')",
      'b.signed_at IS NULL AND b.encounter_id IS NULL',
      "b.payment_status <> 'refund_due'",
      "greatest(b.ends_at, b.updated_at) < now() - public.app_teleconsult_keep('unfinished')",
      "a.at < now() - public.app_teleconsult_keep('alert')",
    ]) expect(purge).toContain(rule);
    // The old file had the same conditions (without the q./a. aliases on the first and last).
    for (const rule of ["status <> 'pending' AND image_deleted_at IS NULL", "b.payment_status <> 'refund_due'",
      'b.signed_at IS NULL AND b.encounter_id IS NULL']) expect(notify).toContain(rule);
    expect(purge).not.toMatch(/interval '\d+ days'/);
  });

  it("keeps the pilot's invitation deletion: same rule, counted and logged the same way", () => {
    const purge = body('app_teleconsult_purge');
    const rule = "coalesce(used_at, revoked_at, expires_at) < now() - public.app_teleconsult_keep('unfinished')";
    expect(purge).toContain(rule.replace(/(used_at|revoked_at|expires_at)/g, 'i.$1'));
    expect(purge).toContain('DELETE FROM public.teleconsult_invitations');
    expect(purge).toContain('GET DIAGNOSTICS v_invites = ROW_COUNT;');
    expect(purge).toContain('INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations)');
    expect(purge).toContain('VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites);');
    expect(purge).toContain("'invitations', v_invites");
    // Once the pilot file is in the repository, its rule must be the same one.
    const pilotFile = join(root, 'supabase', 'migrations', '20270115100000_teleconsult_pilot_invites.sql');
    if (existsSync(pilotFile)) expect(readFileSync(pilotFile, 'utf8').replace(/\r/g, '')).toContain(rule);
  });

  it('still logs each deletion, sets the purge flag once and turns it off', () => {
    const purge = body('app_teleconsult_purge');
    expect(purge.match(/set_config\('app\.teleconsult_purge', 'on', true\)/g)).toHaveLength(1);
    expect(purge).toContain("set_config('app.teleconsult_purge', 'off', true)");
    expect(purge).toContain("'receipt_picture_deleted'");
    expect(purge).toContain("'transcript_deleted'");
    expect(purge).toContain('pg_try_advisory_xact_lock');
  });

  it('closes lapsed holds last, so it holds them only for a moment', () => {
    const purge = body('app_teleconsult_purge');
    const expire = purge.indexOf('PERFORM public.app_teleconsult_expire(NULL);');
    expect(expire).toBeGreaterThan(purge.indexOf('DELETE FROM public.teleconsult_alert_pushes'));
    expect(expire).toBeLessThan(purge.indexOf('INSERT INTO public.teleconsult_purge_log'));
  });

  it('catches up a minute later when a run stopped at a limit; otherwise every 6 hours', () => {
    const due = body('app_teleconsult_purge_due');
    expect(due).toContain("l.at < now() - interval '6 hours'");
    expect(due).toContain("l.at < now() - interval '1 minute'");
    for (const [col, k] of [['receipt_pictures', 'receipt_picture'], ['transcripts', 'transcript'], ['bookings', 'unfinished'], ['alerts', 'alert'], ['invitations', 'invitation']]) {
      expect(due).toContain(`l.${col} >= public.app_teleconsult_purge_batch('${k}')`);
    }
  });

  it('keeps the deletion private', () => {
    for (const sig of ['app_teleconsult_purge_batch\\(TEXT\\)', 'app_teleconsult_purge\\(\\)', 'app_teleconsult_purge_due\\(\\)',
      'app_teleconsult_free_slots\\(TEXT, TEXT, DATE, DATE, TEXT\\)']) {
      expect(fixes).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${sig} FROM PUBLIC, anon, authenticated;`));
    }
  });
});
