/**
 * Staff alerts and automatic deletion after the keeping period
 * (20270113100000_teleconsult_notify_retention.sql). The SQL also ran against
 * a real Postgres (both RLS states) before release. Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  alertLink, alertText, alertTitle, ALERT_EVENTS, mergeAlerts, pushable, pushPayload, readSeen, unreadCount, writeSeen, type TeleAlert,
} from '../alerts/alerts';
import { pollOnce } from '../alerts/useTeleconsultAlerts';
import {
  explainTeleconsultError, fetchAlerts, NOTIFY_MIGRATION_FILE, proofImage, PROOF_COLUMNS, pushToStaff, RECEIPT_PICTURE_DELETED,
  retentionStatus, transcriptDeleted,
} from '../teleconsultService';
import { icsFor } from '../public/VisitApp';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const SQL = readFileSync(join(ROOT, NOTIFY_MIGRATION_FILE), 'utf8');
const fn = (name: string) => SQL.split('CREATE OR REPLACE FUNCTION ').find(p => p.startsWith(`public.${name}(`))?.split(/\n\$\$;/)[0] ?? '';

const NOW = Date.parse('2027-01-20T10:00:00Z');
const alert = (o: Partial<TeleAlert> = {}): TeleAlert => ({
  id: 10, at: new Date(NOW - 60_000).toISOString(), event: 'reserved', booking_id: 'bk-1', reference: 'TC-ABC234',
  starts_at: '2027-01-21T09:00:00Z', clinician_id: 'u-doc', clinician_name: 'Dr Test Doctor', for_me: false, ...o,
});

describe('the migration', () => {
  it('sorts after every earlier migration and runs after the hardening file', () => {
    const all = readdirSync(MIG).filter(f => f.endsWith('.sql')).sort();
    expect(all[all.length - 1] >= '20270113100000_teleconsult_notify_retention.sql').toBe(true);
    expect(SQL).toMatch(/Run 20270112100000_teleconsult_hardening\.sql first/);
  });
  it('keeps the owner\'s periods in one place: 90 days, 30 days, 1 year', () => {
    const keep = fn('app_teleconsult_keep');
    expect(keep).toMatch(/WHEN 'receipt_picture' THEN interval '90 days'/);
    expect(keep).toMatch(/WHEN 'transcript'\s+THEN interval '30 days'/);
    expect(keep).toMatch(/WHEN 'unfinished'\s+THEN interval '1 year'/);
    const purge = fn('app_teleconsult_purge');
    expect(purge).not.toMatch(/interval '\d+ days'/);
  });
  it('deletes only bookings that never became a visit, and never while a refund is owed', () => {
    const purge = fn('app_teleconsult_purge');
    expect(purge).toMatch(/b\.booking_status IN \('expired', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure'\)/);
    expect(purge).not.toMatch(/'completed'/);
    expect(purge).toMatch(/b\.signed_at IS NULL AND b\.encounter_id IS NULL/);
    expect(purge).toMatch(/b\.payment_status <> 'refund_due'/);
  });
  it('only the purge may delete: the flag is set in one place, and the guards check it', () => {
    expect(SQL.match(/set_config\('app\.teleconsult_purge', 'on', true\)/g)).toHaveLength(1);
    expect(fn('app_teleconsult_purge')).toContain("set_config('app.teleconsult_purge', 'on', true)");
    for (const g of ['app_teleconsult_events_append_only', 'app_teleconsult_transcript_guard']) {
      expect(fn(g)).toMatch(/IF TG_OP = 'DELETE' AND public\.app_teleconsult_purging\(\) THEN\s+RETURN OLD;/);
      expect(fn(g)).toMatch(/RAISE EXCEPTION/);
    }
    expect(fn('app_teleconsult_proofs_guard')).toMatch(/OLD\.status <> 'pending' AND OLD\.image_deleted_at IS NULL/);
  });
  it('anon gets nothing; the purge is not callable by any client', () => {
    const grants = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO ([^;]+);/g)];
    expect(grants.filter(m => /\banon\b/.test(m[2]))).toEqual([]);
    expect(grants.map(m => m[1]).sort()).toEqual(['app_teleconsult_alerts', 'app_teleconsult_claim_alert', 'app_teleconsult_proof_image', 'app_teleconsult_retention_status']);
    for (const f of ['app_teleconsult_purge()', 'app_teleconsult_purge_due()', 'app_teleconsult_purging()', 'app_teleconsult_keep(TEXT)']) {
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`);
    }
  });
  it('every SECURITY DEFINER function pins its search_path', () => {
    for (const d of SQL.split(/CREATE OR REPLACE FUNCTION /).slice(1).filter(x => /SECURITY DEFINER/.test(x.slice(0, 400)))) {
      expect(d.slice(0, 400), d.slice(0, 60)).toMatch(/SET search_path = public, pg_temp/);
    }
  });
  it('does not install pg_cron; schedules the night run only where it is already installed', () => {
    expect(SQL).not.toMatch(/CREATE EXTENSION/i);
    expect(SQL).toMatch(/IF EXISTS \(SELECT 1 FROM pg_extension WHERE extname = 'pg_cron'\)/);
  });
  it('alerts carry no patient details', () => {
    const alerts = fn('app_teleconsult_alerts');
    for (const col of ['patient_name', 'phone', 'reason', 'date_of_birth', 'email', 'guardian']) expect(alerts).not.toContain(`b.${col}`);
    expect(alerts).toMatch(/e\.actor_kind = 'patient'/);
  });
  it('the alert events are the same in the app and the server', () => {
    const list = /e\.event IN \(([^)]+)\)/.exec(fn('app_teleconsult_alerts'))?.[1].split(',').map(s => s.trim().replace(/'/g, '')) ?? [];
    expect(list.sort()).toEqual([...ALERT_EVENTS].sort());
  });
  it('the app reads the new receipt column', () => {
    expect(PROOF_COLUMNS).toContain('image_deleted_at');
  });
});

describe('alert wording and links', () => {
  it('each kind has a title, text and an in-app link; no patient details are possible', () => {
    for (const event of ALERT_EVENTS) {
      const a = alert({ event });
      expect(alertTitle(a).length).toBeGreaterThan(5);
      expect(alertText(a)).toContain('TC-ABC234');
      expect(alertLink(a)).toMatch(/^\/teleconsultations/);
      const p = pushPayload(a);
      expect(p.data?.url).toBe(alertLink(a));
      expect(p.tag).toBe('tc-alert-10');
    }
    expect(alertLink(alert({ event: 'proof_submitted' }))).toBe('/teleconsultations?tab=payments');
    expect(alertLink(alert({ event: 'patient_waiting' }))).toBe('/teleconsultations/call/bk-1');
    expect(alertLink(alert())).toBe('/teleconsultations?tab=bookings&booking=bk-1');
    expect(alertText(alert({ for_me: true }))).toContain('with you');
    expect(alertText(alert())).toContain('with Dr Test Doctor');
  });
  it('pushes only fresh alerts: 6 hours, and 20 minutes for a waiting patient', () => {
    expect(pushable(alert({ at: new Date(NOW - 5 * 3600_000).toISOString() }), NOW)).toBe(true);
    expect(pushable(alert({ at: new Date(NOW - 7 * 3600_000).toISOString() }), NOW)).toBe(false);
    expect(pushable(alert({ event: 'patient_waiting', at: new Date(NOW - 10 * 60_000).toISOString() }), NOW)).toBe(true);
    expect(pushable(alert({ event: 'patient_waiting', at: new Date(NOW - 25 * 60_000).toISOString() }), NOW)).toBe(false);
  });
  it('the bell keeps one per id, newest first, a week at most', () => {
    const old = alert({ id: 1, at: new Date(NOW - 8 * 86_400_000).toISOString() });
    const m = mergeAlerts([alert({ id: 5 }), old], [alert({ id: 7 }), alert({ id: 5 }), { junk: true } as never], NOW);
    expect(m.map(a => a.id)).toEqual([7, 5]);
    expect(unreadCount(m, 5)).toBe(1);
  });
  it('remembers what was seen, per user', () => {
    const store = new Map<string, string>();
    const s = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    expect(readSeen('u-1', s)).toBe(0);
    writeSeen('u-1', 42, s);
    expect(readSeen('u-1', s)).toBe(42);
    expect(readSeen('u-2', s)).toBe(0);
  });
});

describe('the poll: claim once, then push', () => {
  const fake = (alerts: unknown[], claim: (id: number) => unknown) => {
    const rpc = vi.fn(async (name: string, args: Record<string, unknown>) => {
      if (name === 'app_teleconsult_alerts') return { data: { ok: true, items: alerts }, error: null };
      if (name === 'app_teleconsult_claim_alert') return { data: claim(args.p_event as number), error: null };
      return { data: null, error: { message: 'unexpected' } };
    });
    const invoke = vi.fn(async () => ({ data: null, error: null }));
    return { rpc, invoke, deps: { supabase: { rpc, functions: { invoke } } as never, online: () => true } };
  };
  it('claims fresh alerts, pushes to the people named, never old ones', async () => {
    const fresh = alert({ id: 3 });
    const stale = alert({ id: 2, at: new Date(NOW - 7 * 3600_000).toISOString() });
    const f = fake([fresh, stale], () => ({ ok: true, recipients: ['u-doc', 'u-admin'] }));
    const tried = new Set<number>();
    const r = await pollOnce([], tried, f.deps, NOW);
    expect(r.items.map(a => a.id)).toEqual([3, 2]);
    const claims = f.rpc.mock.calls.filter(c => c[0] === 'app_teleconsult_claim_alert');
    expect(claims).toEqual([['app_teleconsult_claim_alert', { p_event: 3 }]]);
    expect(f.invoke).toHaveBeenCalledTimes(1);
    const [name, opts] = f.invoke.mock.calls[0] as unknown as [string, { body: { userIds: string[]; payload: { title: string; body: string } } }];
    expect(name).toBe('send-push-notification');
    expect(opts.body.userIds).toEqual(['u-doc', 'u-admin']);
    expect(opts.body.payload.title).toBe('New teleconsultation booking');
    expect(JSON.stringify(opts.body)).not.toMatch(/hospitalId/);
    // Next poll asks only for newer alerts and claims nothing again.
    const f2 = fake([], () => ({ ok: true, recipients: ['u-doc'] }));
    await pollOnce(r.items, tried, f2.deps, NOW);
    expect(f2.rpc.mock.calls[0]).toEqual(['app_teleconsult_alerts', { p_after: 3 }]);
    expect(f2.invoke).not.toHaveBeenCalled();
  });
  it('another device claimed it: no push', async () => {
    const f = fake([alert({ id: 4 })], () => ({ ok: false, error: 'taken' }));
    await pollOnce([], new Set(), f.deps, NOW);
    expect(f.invoke).not.toHaveBeenCalled();
  });
  it('a failed claim or push never breaks the bell', async () => {
    const f = fake([alert({ id: 4 })], () => { throw new Error('boom'); });
    const r = await pollOnce([], new Set(), f.deps, NOW);
    expect(r.items).toHaveLength(1);
    const p = await pushToStaff(['u-1'], pushPayload(alert()), { supabase: { functions: { invoke: async () => { throw new Error('x'); } } } as never, online: () => true });
    expect(p).toBe(false);
  });
  it('drops anything that is not an alert', async () => {
    const f = fake([{ id: 'x' }, alert({ id: 9, event: 'wrong_pin' as never })], () => ({ ok: false }));
    expect(await fetchAlerts(0, f.deps)).toEqual([]);
  });
  it('the server not set up: names the new file', () => {
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_alerts(p_after)' });
    expect(e.kind).toBe('not_installed');
    expect(e.message).toContain('20270113100000_teleconsult_notify_retention.sql');
  });
});

describe('after the keeping period', () => {
  it('a deleted receipt picture says so in words', async () => {
    const s = { rpc: vi.fn(async () => ({ data: { ok: false, error: 'deleted', deleted_at: '2027-01-01T00:00:00Z' }, error: null })) };
    await expect(proofImage('pf-1', { supabase: s as never, online: () => true })).rejects.toThrow(RECEIPT_PICTURE_DELETED);
  });
  it('the transcript is gone 30 days after signing', () => {
    const signed = new Date(NOW - 31 * 86_400_000).toISOString();
    expect(transcriptDeleted(signed, 0, NOW)).toBe(true);
    expect(transcriptDeleted(signed, 3, NOW)).toBe(false);
    expect(transcriptDeleted(new Date(NOW - 29 * 86_400_000).toISOString(), 0, NOW)).toBe(false);
    expect(transcriptDeleted(null, 0, NOW)).toBe(false);
  });
  it('the Settings summary reads the server', async () => {
    const s = { rpc: vi.fn(async () => ({ data: { ok: true, receipt_picture_days: 90 }, error: null })) };
    await retentionStatus('h1', { supabase: s as never, online: () => true });
    expect(s.rpc).toHaveBeenCalledWith('app_teleconsult_retention_status', { p_hospital: 'h1' });
  });
});

describe('the patient reminds themselves', () => {
  it('the calendar file reminds the day before and 15 minutes before, with no patient details', () => {
    const ics = icsFor({ reference: 'TC-ABC234', starts_at: '2027-01-21T09:00:00Z', ends_at: '2027-01-21T09:30:00Z', clinician: { name: 'Dr Test Doctor' } as never }, 'https://example.test/teleconsult/visit/x');
    expect(ics).toContain('TRIGGER:-P1D');
    expect(ics).toContain('TRIGGER:-PT15M');
    expect(ics).not.toMatch(/Test Patient|PIN/);
  });
});
