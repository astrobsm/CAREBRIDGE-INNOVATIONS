// "Ready to open?": the list logic, the key endpoint (booleans only, manage
// roles only) and the SQL file's shape. Fictional data only.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  bankComplete, fetchKeyReadiness, hasBookableTime, lagosToday, notReady, readinessItems,
  READINESS_ENDPOINT, READINESS_MIGRATION_FILE, type ReadinessFacts,
} from '../readiness';
import { explainTeleconsultError, READINESS_MIGRATION_FILE as SERVICE_FILE } from '../teleconsultService';
import { teleconsultRoles } from '../permissions';
import type { TeleconsultAvailability, TeleconsultClinician, TeleconsultSettings } from '../types';
// @ts-expect-error -- plain JS serverless function
import { handleReadiness, keysStatus, MANAGE_ROLES } from '../../../../api/teleconsult-readiness.js';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, READINESS_MIGRATION_FILE), 'utf8');

const settings = (over: Partial<TeleconsultSettings> = {}): TeleconsultSettings => ({
  hospital_id: 'h1', enabled: false, bank_name: 'Test Bank', account_name: 'Test Clinic', account_number: '0123456789',
  ...over,
} as TeleconsultSettings);
const clin = (id: string, over: Partial<TeleconsultClinician> = {}): TeleconsultClinician => ({
  hospital_id: 'h1', user_id: id, public_id: `p-${id}`, display_name: `Dr Test ${id}`, title: null, mdcn_number: 'MDCN/T/1',
  fee_new: 15000, fee_follow_up: null, follows_weekly_sessions: true, active: true, ...over,
});
const slot = (kind: TeleconsultAvailability['kind'], over: Partial<TeleconsultAvailability> = {}): TeleconsultAvailability => ({
  id: Math.random().toString(36).slice(2), hospital_id: 'h1', clinician_id: 'c1', kind, weekday: 1, on_date: null, until_date: null,
  start_time: '09:00', end_time: '12:00', note: null, active: true, ...over,
});
const facts = (over: Partial<ReadinessFacts> = {}): ReadinessFacts => ({
  settings: settings(), clinicians: [clin('c1')], availability: { c1: [slot('weekly')] },
  server: { lockdown: true, payment_checkers: 2 }, keys: { video: true, callHistory: true, transcription: true },
  pushConfigured: true, today: '2027-01-10', ...over,
});
const byId = (f: ReadinessFacts) => Object.fromEntries(readinessItems(f).map(i => [i.id, i]));

describe('readiness list', () => {
  it('all ready: every item ticked, nothing to confirm', () => {
    const items = readinessItems(facts());
    expect(items.map(i => i.id)).toEqual(['bank', 'clinician', 'fee', 'mdcn', 'availability', 'checkers', 'lockdown', 'video', 'transcription', 'call_history', 'push']);
    expect(notReady(items)).toEqual([]);
  });

  it('bank account needs bank, name and 10 digits', () => {
    expect(bankComplete(settings())).toBe(true);
    expect(bankComplete(null)).toBe(false);
    expect(bankComplete(settings({ account_number: '12345' }))).toBe(false);
    expect(bankComplete(settings({ account_name: ' ' }))).toBe(false);
    expect(byId(facts({ settings: null })).bank.ok).toBe(false);
  });

  it('no active clinician: clinician, fee, mdcn and availability all red', () => {
    const r = byId(facts({ clinicians: [clin('c1', { active: false })], availability: {} }));
    expect([r.clinician.ok, r.fee.ok, r.mdcn.ok, r.availability.ok]).toEqual([false, false, false, false]);
    expect(r.fee.fix).toMatch(/Add a clinician first/);
  });

  it('names the clinicians with no fee, no MDCN number or no bookable time', () => {
    const f = facts({
      clinicians: [clin('c1'), clin('c2', { fee_new: null, fee_follow_up: null, mdcn_number: '' })],
      availability: { c1: [slot('weekly')], c2: [slot('block')] },
    });
    const r = byId(f);
    expect(r.fee.ok).toBe(false);
    expect(r.fee.fix).toContain('Dr Test c2');
    expect(r.fee.fix).not.toContain('Dr Test c1');
    expect(r.mdcn.ok).toBe(false);
    expect(r.mdcn.required).toBe(false);
    expect(r.availability.ok).toBe(false);
    expect(r.availability.fix).toContain('Dr Test c2');
  });

  it('inactive clinicians are ignored', () => {
    const r = byId(facts({ clinicians: [clin('c1'), clin('c9', { active: false, fee_new: null })] }));
    expect(r.fee.ok).toBe(true);
    expect(r.availability.ok).toBe(true);
  });

  it('bookable time: weekly, or an opening today or later; blocks and past openings do not count', () => {
    expect(hasBookableTime([slot('weekly')], '2027-01-10')).toBe(true);
    expect(hasBookableTime([slot('opening', { on_date: '2027-01-10' })], '2027-01-10')).toBe(true);
    expect(hasBookableTime([slot('opening', { on_date: '2027-01-01', until_date: '2027-01-20' })], '2027-01-10')).toBe(true);
    expect(hasBookableTime([slot('opening', { on_date: '2027-01-09' })], '2027-01-10')).toBe(false);
    expect(hasBookableTime([slot('block')], '2027-01-10')).toBe(false);
    expect(hasBookableTime([slot('weekly', { active: false })], '2027-01-10')).toBe(false);
    expect(hasBookableTime(undefined, '2027-01-10')).toBe(false);
  });

  it('availability still loading: unknown, not red', () => {
    expect(byId(facts({ availability: {} })).availability.ok).toBeNull();
  });

  it('server SQL missing: checkers and lockdown unknown, and the fix names the SQL file', () => {
    const r = byId(facts({ server: null }));
    expect(r.checkers.ok).toBeNull();
    expect(r.lockdown.ok).toBeNull();
    expect(r.lockdown.fix).toContain(READINESS_MIGRATION_FILE);
  });

  it('lockdown off or never applied is red; no receipt checker is red', () => {
    expect(byId(facts({ server: { lockdown: false, payment_checkers: 1 } })).lockdown.ok).toBe(false);
    const never = byId(facts({ server: { lockdown: null, payment_checkers: 0 } }));
    expect(never.lockdown.ok).toBeNull();
    expect(never.lockdown.fix).toMatch(/never been applied/);
    expect(never.checkers.ok).toBe(false);
  });

  it('keys: missing ones are red with how to add them; unknown when the server cannot be asked', () => {
    const r = byId(facts({ keys: { video: false, callHistory: false, transcription: false } }));
    expect([r.video.ok, r.transcription.ok, r.call_history.ok]).toEqual([false, false, false]);
    expect(r.video.fix).toMatch(/Vercel/);
    expect(r.video.fix).toMatch(/phone call/);
    const u = byId(facts({ keys: null }));
    expect([u.video.ok, u.transcription.ok, u.call_history.ok]).toEqual([null, null, null]);
  });

  it('push not configured is red but only recommended', () => {
    const r = byId(facts({ pushConfigured: false }));
    expect(r.push.ok).toBe(false);
    expect(r.push.required).toBe(false);
  });

  it('notReady includes unknown items as well as red ones', () => {
    expect(notReady(readinessItems(facts({ keys: null }))).map(i => i.id)).toEqual(['video', 'transcription', 'call_history']);
  });

  it('wording names no outside company (staff screen still kept plain)', () => {
    const text = JSON.stringify(readinessItems(facts({ settings: null, clinicians: [], server: null, keys: null, pushConfigured: false })))
      + JSON.stringify(readinessItems(facts({ keys: { video: false, callHistory: false, transcription: false }, server: { lockdown: false, payment_checkers: 0 } })));
    expect(text).not.toMatch(/LiveKit|Deepgram|Claude|\bAI\b|SERVICE_ROLE|API_KEY/i);
  });

  it('lagosToday is UTC+1', () => {
    expect(lagosToday(Date.UTC(2027, 0, 9, 23, 30))).toBe('2027-01-10');
    expect(lagosToday(Date.UTC(2027, 0, 9, 22, 59))).toBe('2027-01-09');
  });
});

describe('fetchKeyReadiness', () => {
  it('no token: null without calling the server', async () => {
    const f = vi.fn();
    expect(await fetchKeyReadiness(null, f as unknown as typeof fetch)).toBeNull();
    expect(f).not.toHaveBeenCalled();
  });
  it('posts with the bearer and keeps booleans only', async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: true, keys: { video: true, callHistory: 'yes', transcription: false, extra: 'x' } }), { status: 200 }));
    expect(await fetchKeyReadiness('tok', f as unknown as typeof fetch)).toEqual({ video: true, callHistory: false, transcription: false });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(READINESS_ENDPOINT);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
  });
  it('refusal or network failure: null', async () => {
    expect(await fetchKeyReadiness('t', (async () => new Response('{}', { status: 403 })) as unknown as typeof fetch)).toBeNull();
    expect(await fetchKeyReadiness('t', (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toBeNull();
  });
});

describe('/api/teleconsult-readiness', () => {
  const fakeRes = () => {
    const r: { statusCode: number; body: unknown; headers: Record<string, string>; status: (c: number) => typeof r; json: (b: unknown) => typeof r; setHeader: (k: string, v: string) => void } = {
      statusCode: 0, body: undefined, headers: {},
      status(c) { r.statusCode = c; return r; },
      json(b) { r.body = b; return r; },
      setHeader(k, v) { r.headers[k] = v; },
    };
    return r;
  };
  const verifier = { auth: { getUser: async (t: string) => (t === 'good' ? { data: { user: { id: 'auth-1' } }, error: null } : { data: { user: null }, error: { message: 'bad' } }) } };
  const lookupWith = (row: unknown) => ({ from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: row ? [row] : [], error: null }) }) }) }) });
  const SECRET_ENV = {
    LIVEKIT_URL: 'wss://fake.example.invalid', LIVEKIT_API_KEY: 'APIfakekey123', LIVEKIT_API_SECRET: 'fake-secret-value-0123456789',
    DEEPGRAM_API_KEY: 'fake-transcription-key-0123456789', SUPABASE_SERVICE_ROLE_KEY: 'fake-service-key-abcdef',
  };
  const call = async (role: string | null, opts: { method?: string; token?: string | null; env?: Record<string, string> } = {}) => {
    const res = fakeRes();
    const token = opts.token === undefined ? 'good' : opts.token;
    await handleReadiness(
      { method: opts.method ?? 'POST', headers: token ? { authorization: `Bearer ${token}` } : {} },
      res,
      { verifier, lookup: lookupWith(role ? { id: 'u1', role, hospital_id: 'h1', is_active: true } : null), env: opts.env ?? SECRET_ENV },
    );
    return res;
  };

  it('the manage roles match the app', () => {
    expect([...MANAGE_ROLES].sort()).toEqual([...teleconsultRoles('manage')].sort());
  });

  it('not signed in: 401; bad token: 401; unlinked account: 403', async () => {
    expect((await call('hospital_admin', { token: null })).statusCode).toBe(401);
    expect((await call('hospital_admin', { token: 'nope' })).statusCode).toBe(401);
    expect((await call(null)).statusCode).toBe(403);
  });

  it('other staff roles are refused', async () => {
    for (const role of ['nurse', 'consultant', 'accountant', 'surgeon']) {
      const r = await call(role);
      expect(r.statusCode, role).toBe(403);
      expect(JSON.stringify(r.body)).not.toMatch(/video|transcription/);
    }
  });

  it('only POST', async () => {
    expect((await call('hospital_admin', { method: 'GET' })).statusCode).toBe(405);
  });

  it('hospital admin and super admin get booleans only, never any part of a key', async () => {
    for (const role of ['hospital_admin', 'super_admin']) {
      const r = await call(role);
      expect(r.statusCode).toBe(200);
      expect(r.body).toEqual({ ok: true, keys: { video: true, callHistory: true, transcription: true } });
      const text = JSON.stringify(r.body);
      for (const v of Object.values(SECRET_ENV)) {
        expect(text).not.toContain(v);
        expect(text).not.toContain(v.slice(0, 6));
      }
      expect(text).not.toMatch(/\d{2,}/); // no lengths
    }
  });

  it('missing or malformed settings read as false', () => {
    expect(keysStatus({})).toEqual({ video: false, callHistory: false, transcription: false });
    expect(keysStatus({ LIVEKIT_URL: 'https://not-wss', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', DEEPGRAM_API_KEY: 'short', SUPABASE_SERVICE_ROLE_KEY: '  ' }))
      .toEqual({ video: false, callHistory: false, transcription: false });
  });

  it('the handler checks the origin and is not cached', () => {
    const src = readFileSync(join(ROOT, 'api/teleconsult-readiness.js'), 'utf8');
    expect(src).toMatch(/guardSameOrigin\(req, res\)/);
    expect(src).toMatch(/Cache-Control', 'no-store'/);
    expect(src).not.toMatch(/console\.log/);
  });

  it('stays within Vercel Hobby\'s 12-function limit', () => {
    const fns = readdirSync(join(ROOT, 'api')).filter(f => f.endsWith('.js'));
    expect(fns.length).toBeLessThanOrEqual(12);
  });
});

describe('20270114100000_teleconsult_readiness.sql', () => {
  it('is gated on manage, security definer with a fixed search_path, and granted to signed-in staff only', () => {
    expect(SQL).toMatch(/app_teleconsult_require\('manage', p_hospital\)/);
    expect(SQL).toMatch(/SECURITY DEFINER\s+SET search_path = public, pg_temp/);
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_readiness\(TEXT\) FROM PUBLIC, anon;/);
    expect(SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_teleconsult_readiness\(TEXT\) TO authenticated;/);
    expect(SQL).not.toMatch(/GRANT[^;]*\banon\b/);
  });
  it('changes nothing: no table, no insert/update/delete, no extension', () => {
    const body = SQL.replace(/--.*$/gm, '');
    expect(body).not.toMatch(/\b(CREATE TABLE|INSERT|UPDATE|DELETE|ALTER TABLE|CREATE EXTENSION|DROP)\b/i);
  });
  it('reads the lockdown only if the table exists, and returns no names', () => {
    expect(SQL).toMatch(/to_regclass\('app_private\.rls_lockdown_state'\)/);
    expect(SQL).not.toMatch(/first_name|last_name|email|display_name/);
  });
  it('the service names the file when the function is missing', () => {
    expect(SERVICE_FILE).toBe(READINESS_MIGRATION_FILE);
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_readiness(p_hospital) in the schema cache' });
    expect(e.kind).toBe('not_installed');
    expect(e.message).toContain(READINESS_MIGRATION_FILE);
  });
});
