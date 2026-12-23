/**
 * Phase 3, the video call: what can be checked without a database or a video
 * server. The SQL runs against a real Postgres before release (both RLS
 * states), and a real call runs in a browser against a local LiveKit server.
 * Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
// @ts-expect-error -- plain JS serverless function
import { handleTokenRequest } from '../../../../api/teleconsult-token.js';
// @ts-expect-error -- plain JS serverless function
import { handleWebhook, rawBody } from '../../../../api/teleconsult-video-webhook.js';
// @ts-expect-error -- plain JS helper
import { callToken, livekitConfig, restHost, TOKEN_TTL_SECONDS } from '../../../../api/_lib/livekit.js';
import { canStartCall, joinWindow } from '../video/joinRules';
import { createCallApi, patientRefusalText, staffRefusalText, CALL_ENDPOINT } from '../video/callApi';
import { problemText } from '../video/DeviceCheck';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, 'supabase/migrations/20270110100000_teleconsult_video.sql'), 'utf8');
const ENV = { LIVEKIT_URL: 'wss://test-project.livekit.invalid', LIVEKIT_API_KEY: 'APItestkey', LIVEKIT_API_SECRET: 'test-secret-that-is-long-enough-0123456789', SUPABASE_URL: 'https://x.supabase.invalid', SUPABASE_ANON_KEY: 'anon' };
const TOKEN = 'a'.repeat(64);
const claims = (jwt: string) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
const db = (data: unknown, error: unknown = null) => ({ rpc: vi.fn(async () => ({ data, error })) });

describe('the video migration', () => {
  it('anon may run only the patient join, and gets no table', () => {
    const anonFns = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]);
    expect(anonFns).toEqual(['app_teleconsult_patient_join']);
    expect(SQL).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON (TABLE )?public\.teleconsult_\w+[^;]*TO[^;]*\banon\b/);
  });
  it('the webhook function is for the server only', () => {
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_video_event\(TEXT, TEXT, TEXT, TEXT\) FROM PUBLIC, anon, authenticated;/);
    expect(SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_teleconsult_video_event\(TEXT, TEXT, TEXT, TEXT\) TO service_role;/);
  });
  it('staff cannot read the room name or the identities', () => {
    const grant = /GRANT SELECT \(([^)]*)\)\s+ON public\.teleconsult_bookings TO authenticated/.exec(SQL)?.[1] ?? '';
    expect(grant).toMatch(/patient_waiting_at/);
    expect(grant).not.toMatch(/room_name|identity/);
  });
  it('every SECURITY DEFINER function pins its search_path', () => {
    const defs = SQL.split(/CREATE OR REPLACE FUNCTION /).slice(1);
    expect(defs.length).toBeGreaterThan(8);
    for (const d of defs.filter(x => /SECURITY DEFINER/.test(x.slice(0, 500)))) {
      expect(d.slice(0, 500), d.slice(0, 60)).toMatch(/SET search_path = public, pg_temp/);
    }
  });
  it('replaces neither the booking guard nor the patient view (the re-run hazard)', () => {
    expect(SQL).not.toMatch(/FUNCTION public\.app_teleconsult_bookings_guard\(/);
    expect(SQL).not.toMatch(/FUNCTION public\.app_teleconsult_patient_view\(/);
  });
  it('uses no pgcrypto (not on the search path in Supabase)', () => {
    expect(SQL).not.toMatch(/gen_random_bytes|crypt\(|digest\(/);
  });
  it('the join window is 15 minutes before to 30 after, paid or waived only', () => {
    expect(SQL).toMatch(/now\(\) < b\.starts_at - interval '15 minutes' THEN 'too_early'/);
    expect(SQL).toMatch(/now\(\) > b\.ends_at \+ interval '30 minutes' THEN 'too_late'/);
    expect(SQL).toMatch(/b\.payment_status NOT IN \('confirmed', 'waived'\) THEN 'not_paid'/);
  });
});

describe('the call token', () => {
  it('needs all three LiveKit settings, never prefixed VITE_', () => {
    expect(livekitConfig({})).toBeNull();
    expect(livekitConfig({ ...ENV, LIVEKIT_API_SECRET: '' })).toBeNull();
    expect(livekitConfig({ ...ENV, LIVEKIT_URL: 'https://x' })).toBeNull();
    expect(livekitConfig(ENV)).toMatchObject({ url: ENV.LIVEKIT_URL });
    const lib = readFileSync(join(ROOT, 'api/_lib/livekit.js'), 'utf8');
    expect(lib).not.toMatch(/VITE_LIVEKIT/);
  });
  it('lasts 10 minutes, one room, camera and microphone only; no recording or admin', async () => {
    const jwt = await callToken(livekitConfig(ENV), { room: 'tc-room', identity: 'p-abc', name: 'Test', staff: false });
    const c = claims(jwt);
    expect(c.sub).toBe('p-abc');
    expect(c.exp - c.nbf).toBe(TOKEN_TTL_SECONDS);
    expect(TOKEN_TTL_SECONDS).toBe(600);
    expect(c.video).toMatchObject({ room: 'tc-room', roomJoin: true, canPublish: true, canSubscribe: true });
    expect(c.video.canPublishSources).toEqual(['camera', 'microphone']);
    expect(c.video.roomRecord).toBeFalsy();
    expect(c.video.roomAdmin).toBeFalsy();
    expect(c.video.roomCreate).toBeFalsy();
  });
  it('the clinician may also share their screen', async () => {
    const c = claims(await callToken(livekitConfig(ENV), { room: 'tc-room', identity: 's-abc', name: 'Dr Test', staff: true }));
    expect(c.video.canPublishSources).toEqual(['camera', 'microphone', 'screen_share']);
  });
  it('the REST host follows the wss URL', () => {
    expect(restHost('wss://a.livekit.cloud')).toBe('https://a.livekit.cloud');
    expect(restHost('ws://localhost:7880')).toBe('http://localhost:7880');
  });
});

describe('POST /api/teleconsult-token', () => {
  it('refuses a malformed link before asking the database', async () => {
    const anon = db(null);
    const r = await handleTokenRequest({ who: 'patient', token: 'nope', pin: '2580' }, {}, { env: ENV, anon });
    expect(r).toMatchObject({ status: 400, json: { error: 'invalid' } });
    expect(anon.rpc).not.toHaveBeenCalled();
  });
  it('waiting: passes the waiting room on, no token', async () => {
    const anon = db({ ok: true, state: 'waiting', clinician_name: 'Dr Test', clinician_here: false });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580' }, {}, { env: ENV, anon });
    expect(anon.rpc).toHaveBeenCalledWith('app_teleconsult_patient_join', { p_token: TOKEN, p_pin: '2580' });
    expect(r.status).toBe(200);
    expect(r.json.state).toBe('waiting');
    expect(r.json.token).toBeUndefined();
  });
  it('admitted: a token for the database\'s room and identity, never the room name itself', async () => {
    const anon = db({ ok: true, state: 'admitted', room: 'tc-secret', identity: 'p-xyz', name: 'Test', clinician_name: 'Dr Test', call_mode: 'video' });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580' }, {}, { env: ENV, anon });
    expect(r.json).toMatchObject({ ok: true, state: 'admitted', url: ENV.LIVEKIT_URL });
    expect(r.json.room).toBeUndefined();
    expect(r.json.identity).toBeUndefined();
    expect(claims(r.json.token)).toMatchObject({ sub: 'p-xyz', video: { room: 'tc-secret' } });
  });
  it('a phone call instead: no token', async () => {
    const anon = db({ ok: true, state: 'admitted', room: 'tc-secret', identity: 'p-xyz', call_mode: 'phone', clinician_name: 'Dr Test' });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580' }, {}, { env: ENV, anon });
    expect(r.json).toMatchObject({ ok: true, state: 'phone' });
    expect(r.json.token).toBeUndefined();
  });
  it('refusals from the database are passed on as they are', async () => {
    const anon = db({ ok: false, error: 'wrong_pin', attempts_left: 3 });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '1111' }, {}, { env: ENV, anon });
    expect(r).toMatchObject({ status: 200, json: { ok: false, error: 'wrong_pin', attempts_left: 3 } });
  });
  it('without the LiveKit keys: says so once admitted (the waiting room still works)', async () => {
    const env = { SUPABASE_URL: ENV.SUPABASE_URL, SUPABASE_ANON_KEY: 'anon' };
    const wait = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580' }, {}, { env, anon: db({ ok: true, state: 'waiting' }) });
    expect(wait.json.state).toBe('waiting');
    const adm = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580' }, {}, { env, anon: db({ ok: true, state: 'admitted', room: 'r', identity: 'p' }) });
    expect(adm).toMatchObject({ status: 503, json: { error: 'video_not_configured' } });
  });
  it('staff: needs a sign-in; join needs the keys', async () => {
    expect((await handleTokenRequest({ who: 'staff', action: 'join', bookingId: 'b1' }, {}, { env: ENV })).status).toBe(401);
    const r = await handleTokenRequest({ who: 'staff', action: 'join', bookingId: 'b1' }, { bearer: 'jwt' }, { env: {}, caller: () => db({}) });
    expect(r).toMatchObject({ status: 503, json: { error: 'video_not_configured' } });
  });
  it('staff join: acts as the caller (their own token), returns a screen-share token', async () => {
    const caller = vi.fn(() => db({ ok: true, room: 'tc-r', identity: 's-1', name: 'Dr Test', call: { call_status: 'patient_waiting' } }));
    const r = await handleTokenRequest({ who: 'staff', action: 'join', bookingId: 'b1' }, { bearer: 'their-jwt' }, { env: ENV, caller });
    expect(caller).toHaveBeenCalledWith('their-jwt');
    expect(r.json.ok).toBe(true);
    expect(claims(r.json.token).video.canPublishSources).toContain('screen_share');
    expect(r.json.call.call_status).toBe('patient_waiting');
  });
  it('staff end and switch to phone close the room; other actions do not', async () => {
    const roomService = { deleteRoom: vi.fn(async () => undefined) };
    const caller = () => db({ ok: true, room: 'tc-r', call: { call_status: 'ended' } });
    const end = await handleTokenRequest({ who: 'staff', action: 'end', bookingId: 'b1' }, { bearer: 'j' }, { env: ENV, caller, roomService });
    expect(end.json).toMatchObject({ ok: true, room_closed: true });
    await handleTokenRequest({ who: 'staff', action: 'mode', mode: 'phone', bookingId: 'b1' }, { bearer: 'j' }, { env: ENV, caller, roomService });
    expect(roomService.deleteRoom).toHaveBeenCalledTimes(2);
    await handleTokenRequest({ who: 'staff', action: 'mode', mode: 'audio', bookingId: 'b1' }, { bearer: 'j' }, { env: ENV, caller, roomService });
    await handleTokenRequest({ who: 'staff', action: 'admit', bookingId: 'b1' }, { bearer: 'j' }, { env: ENV, caller, roomService });
    expect(roomService.deleteRoom).toHaveBeenCalledTimes(2);
  });
  it('the room already gone is not an error', async () => {
    const roomService = { deleteRoom: vi.fn(async () => { throw new Error('not found'); }) };
    const r = await handleTokenRequest({ who: 'staff', action: 'end', bookingId: 'b1' }, { bearer: 'j' }, { env: ENV, caller: () => db({ ok: true, room: 'tc-r', call: {} }), roomService });
    expect(r.json).toMatchObject({ ok: true, room_closed: false });
  });
  it('a database refusal shows its own words only when they are the known ones', async () => {
    const only = await handleTokenRequest({ who: 'staff', action: 'admit', bookingId: 'b1' }, { bearer: 'j' },
      { env: ENV, caller: () => db(null, { code: '42501', message: 'Only Dr Test Doctor can hold this video consultation.' }) });
    expect(only).toMatchObject({ status: 403, json: { error: 'not_allowed', message: 'Only Dr Test Doctor can hold this video consultation.' } });
    const raw = await handleTokenRequest({ who: 'staff', action: 'admit', bookingId: 'b1' }, { bearer: 'j' },
      { env: ENV, caller: () => db(null, { code: '42501', message: 'permission denied for function app_teleconsult_admit' }) });
    expect(raw.json.message).toBe('You cannot hold this video consultation.');
    const missing = await handleTokenRequest({ who: 'staff', action: 'state', bookingId: 'b1' }, { bearer: 'j' },
      { env: ENV, caller: () => db(null, { code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_staff_call_state' }) });
    expect(missing).toMatchObject({ status: 503, json: { error: 'not_installed' } });
  });
  it('unknown actions and callers are refused', async () => {
    expect((await handleTokenRequest({ who: 'staff', action: 'record', bookingId: 'b1' }, { bearer: 'j' }, { env: ENV })).json.error).toBe('action');
    expect((await handleTokenRequest({ who: 'robot' }, {}, { env: ENV })).json.error).toBe('who');
    expect((await handleTokenRequest(null, {}, { env: ENV })).status).toBe(400);
  });
  it('runs the same-origin guard and never caches', () => {
    const src = readFileSync(join(ROOT, 'api/teleconsult-token.js'), 'utf8');
    expect(src).toMatch(/if \(guardSameOrigin\(req, res\)\) return;/);
    expect(src).toMatch(/Cache-Control', 'no-store'/);
    expect(src).not.toMatch(/console\.(log|info)\(/);
  });
});

describe('POST /api/teleconsult-video-webhook', () => {
  const receiver = (event: unknown) => ({ receive: vi.fn(async () => event) });
  it('refuses unsigned and wrongly signed calls', async () => {
    expect((await handleWebhook('{}', '', { env: ENV })).status).toBe(401);
    const bad = { receive: vi.fn(async () => { throw new Error('sha256 checksum of body does not match'); }) };
    expect((await handleWebhook('{}', 'x', { env: ENV, receiver: bad, db: db({}) })).status).toBe(401);
  });
  it('records joins with the event id (LiveKit retries), ignores the rest', async () => {
    const store = db({ ok: true });
    const ev = { id: 'EV_x', event: 'participant_joined', room: { name: 'tc-r' }, participant: { identity: 'p-1' } };
    const r = await handleWebhook('{}', 'sig', { env: ENV, receiver: receiver(ev), db: store });
    expect(r.status).toBe(200);
    expect(store.rpc).toHaveBeenCalledWith('app_teleconsult_video_event', { p_id: 'EV_x', p_event: 'participant_joined', p_room: 'tc-r', p_identity: 'p-1' });
    const other = db({});
    const t = await handleWebhook('{}', 'sig', { env: ENV, receiver: receiver({ id: 'EV_y', event: 'track_published' }), db: other });
    expect(t.json.ignored).toBe(true);
    expect(other.rpc).not.toHaveBeenCalled();
  });
  it('a failed write answers 500, so LiveKit sends it again', async () => {
    const r = await handleWebhook('{}', 'sig', { env: ENV, receiver: receiver({ id: 'E', event: 'room_finished', room: { name: 'tc-r' } }), db: db(null, { message: 'down' }) });
    expect(r.status).toBe(500);
  });
  it('reads the exact bytes sent (the signature covers them)', async () => {
    async function* chunks() { yield Buffer.from('{"a":'); yield Buffer.from('1}'); }
    const req = Object.assign(chunks(), { headers: {} });
    expect(await rawBody(req)).toBe('{"a":1}');
    expect(await rawBody({ body: Buffer.from('xyz') })).toBe('xyz');
  });
});

describe('the screens\' rules', () => {
  const base = { booking_status: 'confirmed' as const, payment_status: 'confirmed' as const, call_status: 'not_started' as const, starts_at: '2027-01-10T10:00:00Z', ends_at: '2027-01-10T10:30:00Z' };
  const at = (iso: string) => new Date(iso).getTime();
  it('the patient\'s Join opens 15 minutes before and closes 30 after the end', () => {
    expect(joinWindow(base, at('2027-01-10T09:44:00Z'))).toBe('before');
    expect(joinWindow(base, at('2027-01-10T09:45:00Z'))).toBe('open');
    expect(joinWindow(base, at('2027-01-10T11:00:00Z'))).toBe('open');
    expect(joinWindow(base, at('2027-01-10T11:01:00Z'))).toBe('after');
    expect(joinWindow({ ...base, payment_status: 'waived' }, at('2027-01-10T10:00:00Z'))).toBe('open');
    expect(joinWindow({ ...base, booking_status: 'held', payment_status: 'unpaid' } as never, at('2027-01-10T10:00:00Z'))).toBe('not_yet_confirmed');
    expect(joinWindow({ ...base, call_status: 'ended' }, at('2027-01-10T10:00:00Z'))).toBe('ended');
  });
  it('only the booked clinician sees Start the video call, in the window', () => {
    const b = { ...base, clinician_id: 'u-doc' };
    const now = new Date('2027-01-10T09:50:00Z');
    expect(canStartCall(b, 'u-doc', now)).toBe(true);
    expect(canStartCall(b, 'u-nurse', now)).toBe(false);
    expect(canStartCall(b, undefined, now)).toBe(false);
    expect(canStartCall(b, 'u-doc', new Date('2027-01-10T09:40:00Z'))).toBe(false);
    expect(canStartCall({ ...b, call_status: 'ended' }, 'u-doc', now)).toBe(false);
  });
  it('every refusal has words, and none mentions the video company or AI', () => {
    const clock = () => '10:45';
    const p = ['too_early', 'too_late', 'ended', 'not_confirmed', 'not_paid', 'wrong_pin', 'locked', 'invalid', 'video_not_configured', 'server'] as const;
    for (const e of p) {
      const t = patientRefusalText({ ok: false, error: e } as never, clock);
      expect(t.length, e).toBeGreaterThan(10);
      expect(t).not.toMatch(/livekit|claude|\bAI\b/i);
    }
    expect(patientRefusalText({ ok: false, error: 'too_early', opens_at: '2027-01-10T09:45:00Z' }, clock)).toMatch(/from 10:45/);
    for (const e of ['too_early', 'too_late', 'ended', 'not_paid', 'not_matched', 'not_waiting', 'not_started', 'mode', 'not_allowed', 'sign_in', 'not_found', 'video_not_configured', 'not_installed', 'server'] as const) {
      expect(staffRefusalText({ ok: false, error: e } as never, clock).length, e).toBeGreaterThan(10);
    }
    for (const p2 of ['blocked', 'no_camera', 'no_devices', 'busy', 'insecure', 'unsupported'] as const) expect(problemText(p2).length).toBeGreaterThan(20);
  });
  it('the call client posts to the endpoint, and staff calls carry the sign-in', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, state: 'waiting' }), { status: 200 }));
    const api = createCallApi({ fetchImpl: fetchImpl as never, bearer: async () => 'jwt-1' });
    await api.patient(TOKEN, '2580');
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(CALL_ENDPOINT);
    expect((init.headers as Record<string, string>).Authorization).toBeUndefined();
    await api.staff('admit', 'b1');
    const [, init2] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect((init2.headers as Record<string, string>).Authorization).toBe('Bearer jwt-1');
    const noSign = createCallApi({ fetchImpl: fetchImpl as never, bearer: async () => null });
    expect(await noSign.staff('join', 'b1')).toMatchObject({ ok: false, error: 'sign_in' });
  });
});

describe('the video library stays out of every other page', () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== 'node_modules') walk(p); } else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
  walk(join(ROOT, 'src'));
  it('only livekitProvider.ts imports livekit-client, and only dynamically', () => {
    const users = files.filter(f => /['"]livekit-client['"]/.test(readFileSync(f, 'utf8')) && !/__tests__/.test(f)).map(f => relative(ROOT, f).replace(/\\/g, '/'));
    expect(users).toEqual(['src/domains/teleconsult/video/livekitProvider.ts']);
    const src = readFileSync(join(ROOT, 'src/domains/teleconsult/video/livekitProvider.ts'), 'utf8');
    expect(src).not.toMatch(/^import[^;]*from 'livekit-client'/m);
    expect(src).toMatch(/await import\('livekit-client'\)/);
  });
  it('nothing imports the provider or the call screens statically except through lazy()', () => {
    for (const f of files.filter(x => !/__tests__|[\\/]video[\\/]/.test(x))) {
      const s = readFileSync(f, 'utf8');
      // Type-only imports are erased from the build, so they are allowed.
      expect(s, f).not.toMatch(/^import (?!type )[^;]*from '[./]*video\/(livekitProvider|CallView|PatientCall|DeviceCheck)'/m);
    }
    const visit = readFileSync(join(ROOT, 'src/domains/teleconsult/public/VisitApp.tsx'), 'utf8');
    expect(visit).toMatch(/lazy\(\(\) => import\('\.\.\/video\/PatientCall'\)\)/);
  });
  it('the server SDK is never imported by the app', () => {
    expect(files.filter(f => /livekit-server-sdk/.test(readFileSync(f, 'utf8')) && !/__tests__/.test(f))).toEqual([]);
  });
  it('the service worker never caches or queues the call endpoint', () => {
    expect(readFileSync(join(ROOT, 'public/sw.js'), 'utf8')).toMatch(/LIVE_API_PREFIXES = \[[^\]]*'\/api\/teleconsult-token'/);
  });
});
