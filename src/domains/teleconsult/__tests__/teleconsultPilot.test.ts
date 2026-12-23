/**
 * Pilot mode: booking by invitation only (20270115100000_teleconsult_pilot_invites.sql).
 * The SQL also ran against a real Postgres (both RLS states, with a
 * two-connection race on one invitation) before release. Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  createInvite, explainTeleconsultError, INVITE_DAYS, invitePhoneOk, listInvites, NOTIFY_MIGRATION_FILE, PILOT_MIGRATION_FILE,
  revokeInvite, setInviteOnly, TELECONSULT_MIGRATION_FILE,
} from '../teleconsultService';
import { inviteTokenFromSearch, teleconsultInviteLink } from '../route';
import { inviteMessage, waLink } from '../content/messages';
import { createTeleconsultApi, INVITE_INVALID_TEXT, INVITE_ONLY_TEXT, reserveErrorText } from '../public/api';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const SQL = readFileSync(join(ROOT, PILOT_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const BOOKING = readFileSync(join(ROOT, TELECONSULT_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const NOTIFY = readFileSync(join(ROOT, NOTIFY_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const fnIn = (src: string, name: string) => src.split('CREATE OR REPLACE FUNCTION ').find(p => p.startsWith(`public.${name}(`))?.split(/\n\$\$;/)[0] ?? '';
const fn = (name: string) => fnIn(SQL, name);

/** Every line of the old function is still there, in order (the pilot only adds lines). */
function keepsEveryLine(oldFn: string, newFn: string, changed: Record<string, string> = {}) {
  const want = oldFn.split('\n').map(l => changed[l.trim()] ?? l.trim()).filter(l => l && !l.startsWith('--'));
  const have = newFn.split('\n').map(l => l.trim());
  let at = 0;
  const missing: string[] = [];
  for (const l of want) {
    const i = have.indexOf(l, at);
    if (i < 0) missing.push(l); else at = i + 1;
  }
  return missing;
}

const TOKEN = 'ab'.repeat(32);

describe('the migration', () => {
  it('sorts after every earlier migration and runs after the notify/retention file', () => {
    const all = readdirSync(MIG).filter(f => f.endsWith('.sql')).sort();
    expect(all[all.length - 1] >= '20270115100000_teleconsult_pilot_invites.sql').toBe(true);
    expect(SQL).toMatch(/to_regprocedure\('public\.app_teleconsult_purge\(\)'\) IS NULL THEN\s+RAISE EXCEPTION 'Run 20270113100000_teleconsult_notify_retention\.sql first\.'/);
    expect(SQL).toMatch(/NOTIFY pgrst, 'reload schema';\s*$/);
  });
  it('invitation-only is per hospital and off by default', () => {
    expect(SQL).toContain('ALTER TABLE public.teleconsult_settings ADD COLUMN IF NOT EXISTS invite_only BOOLEAN NOT NULL DEFAULT false;');
  });
  it('keeps only the token\'s sha256; 14 days; one booking', () => {
    const make = fn('app_teleconsult_create_invite');
    expect(make).toMatch(/encode\(sha256\(convert_to\(v_token, 'UTF8'\)\), 'hex'\)/);
    expect(make).toContain("now() + interval '14 days'");
    expect(INVITE_DAYS).toBe(14);
    expect(SQL).toMatch(/token_hash ~ '\^\[0-9a-f\]\{64\}\$'/);
    expect(SQL).toMatch(/NOT \(used_at IS NOT NULL AND revoked_at IS NOT NULL\)/);
  });
  it('the table has no client access and is classified service_only', () => {
    expect(SQL).toContain('REVOKE ALL ON public.teleconsult_invitations FROM PUBLIC, anon, authenticated;');
    expect(SQL).toContain('ALTER TABLE public.teleconsult_invitations ENABLE ROW LEVEL SECURITY;');
    expect(SQL).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE)[^;]*teleconsult_invitations[^;]*TO (anon|authenticated)/);
    expect(SQL).toMatch(/\('teleconsult_invitations', 'service_only'/);
    const manual = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');
    expect(manual).toMatch(/\('teleconsult_invitations',\s+'service_only'/);
  });
  it('anon gets only the invitation lookup (plus the two functions it already had)', () => {
    const anon = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO ([^;]+);/g)].filter(m => /\banon\b/.test(m[2])).map(m => m[1]).sort();
    expect(anon).toEqual(['app_teleconsult_public_invite', 'app_teleconsult_public_options', 'app_teleconsult_reserve']);
    for (const f of ['set_invite_only(TEXT, BOOLEAN)', 'create_invite(JSONB)', 'invites(TEXT)', 'revoke_invite(TEXT)']) {
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.app_teleconsult_${f} FROM PUBLIC, anon;`);
      expect(SQL).toContain(`GRANT EXECUTE ON FUNCTION public.app_teleconsult_${f} TO authenticated;`);
    }
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_purge() FROM PUBLIC, anon, authenticated;');
  });
  it('every function is SECURITY DEFINER with a fixed search_path', () => {
    for (const f of ['public_options', 'public_invite', 'reserve', 'set_invite_only', 'create_invite', 'invites', 'revoke_invite', 'purge']) {
      const body = fn(`app_teleconsult_${f}`);
      expect(body, f).toMatch(/SECURITY DEFINER\nSET search_path = public, pg_temp/);
    }
  });
  it('staff functions check the role and the hospital', () => {
    expect(fn('app_teleconsult_set_invite_only')).toMatch(/app_teleconsult_require\('manage', p_hospital\)/);
    expect(fn('app_teleconsult_create_invite')).toMatch(/app_teleconsult_require\('book', v_hospital\)/);
    expect(fn('app_teleconsult_create_invite')).toMatch(/app_can_access_patient\(v_patient, v_hospital\)/);
    expect(fn('app_teleconsult_invites')).toMatch(/app_teleconsult_require\('book', p_hospital\)/);
    expect(fn('app_teleconsult_revoke_invite')).toMatch(/app_teleconsult_require\('book', v_inv\.hospital_id\)/);
  });
  it('the list and the lookup never return the token or the full phone', () => {
    expect(fn('app_teleconsult_invites')).not.toMatch(/token/);
    const look = fn('app_teleconsult_public_invite');
    expect(look).toMatch(/'phone_end', right\(v_inv\.phone_key, 4\)/);
    expect(look).not.toMatch(/'phone',|'patient_id'/);
  });
  it('the lookup is rate-limited like the other public forms', () => {
    expect(fn('app_teleconsult_public_invite')).toMatch(/app_teleconsult_intake_gate\('invite', v_ip\)/);
  });
});

describe('the booking (reserve) keeps every old rule', () => {
  const OLD = fnIn(BOOKING, 'app_teleconsult_reserve');
  const NEW = fn('app_teleconsult_reserve');
  it('every line of the Phase 1 reserve is still there, in order', () => {
    expect(OLD.length).toBeGreaterThan(1000);
    expect(keepsEveryLine(OLD, NEW, {
      'v_problem := public.app_teleconsult_reserve_problem(p_payload);': "v_problem := public.app_teleconsult_reserve_problem(p_payload - 'invite');",
    })).toEqual([]);
  });
  it('checks the invitation before taking the clinician lock, and locks the invitation row', () => {
    const inv = NEW.indexOf('FROM public.teleconsult_invitations');
    expect(inv).toBeGreaterThan(0);
    expect(inv).toBeLessThan(NEW.indexOf("pg_advisory_xact_lock(hashtext('app_teleconsult_clinician:'"));
    expect(NEW).toMatch(/WHERE token_hash = encode\(sha256\(convert_to\(v_invite, 'UTF8'\)\), 'hex'\) FOR UPDATE;/);
  });
  it('one answer for unknown, used, revoked, expired, another hospital\'s and another phone\'s', () => {
    expect(NEW).toMatch(/v_inv\.id IS NULL OR v_inv\.hospital_id <> cfg\.hospital_id OR v_inv\.used_at IS NOT NULL\s+OR v_inv\.revoked_at IS NOT NULL OR v_inv\.expires_at <= now\(\) OR v_inv\.phone_key <> v_phone_key/);
    expect([...NEW.matchAll(/'invite_invalid'\)/g)]).toHaveLength(1);
    expect(NEW).toMatch(/ELSIF cfg\.invite_only THEN[\s\S]*'error', 'invite_required'/);
  });
  it('uses the invitation up only after the booking is inserted', () => {
    expect(NEW.indexOf('SET used_at = now(), booking_id = v_id')).toBeGreaterThan(NEW.indexOf('INSERT INTO public.teleconsult_bookings'));
  });
  it('the public options keep every old line and add invite_only', () => {
    expect(keepsEveryLine(fnIn(BOOKING, 'app_teleconsult_public_options'), fn('app_teleconsult_public_options'))).toEqual([]);
    expect(fn('app_teleconsult_public_options')).toContain("'invite_only', coalesce(cfg.invite_only, false),");
  });
});

describe('the keeping period', () => {
  it('the purge keeps every old step and deletes invitations a year after use, revoke or expiry', () => {
    const OLD = fnIn(NOTIFY, 'app_teleconsult_purge');
    const NEW = fn('app_teleconsult_purge');
    expect(keepsEveryLine(OLD, NEW, {
      'INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts)': 'INSERT INTO public.teleconsult_purge_log (receipt_pictures, transcripts, bookings, alerts, invitations)',
      'VALUES (v_pictures, v_transcripts, v_bookings, v_alerts);': 'VALUES (v_pictures, v_transcripts, v_bookings, v_alerts, v_invites);',
      "'bookings', v_bookings, 'alerts', v_alerts);": "'bookings', v_bookings, 'alerts', v_alerts, 'invitations', v_invites);",
    })).toEqual([]);
    expect(NEW).toMatch(/DELETE FROM public\.teleconsult_invitations\s+WHERE coalesce\(used_at, revoked_at, expires_at\) < now\(\) - public\.app_teleconsult_keep\('unfinished'\);/);
  });
});

describe('links and messages', () => {
  it('builds the invitation link and reads it back', () => {
    const link = teleconsultInviteLink('https://clinic.test/', TOKEN);
    expect(link).toBe(`https://clinic.test/teleconsult/book?invite=${TOKEN}`);
    expect(inviteTokenFromSearch(new URL(link).search)).toBe(TOKEN);
    expect(inviteTokenFromSearch(`?invite=${TOKEN.toUpperCase()}`)).toBe(TOKEN);
  });
  it('ignores anything that is not a 64-hex token', () => {
    for (const s of ['', '?invite=', '?invite=abc', `?invite=${TOKEN}0`, '?invite=../../x', `?other=${TOKEN}`]) expect(inviteTokenFromSearch(s), s).toBeNull();
  });
  it('the WhatsApp message carries the link and never a PIN', () => {
    const link = teleconsultInviteLink('https://clinic.test', TOKEN);
    const m = inviteMessage({ patientName: 'Test Patient', clinicianName: 'Dr Test Doctor', link, days: INVITE_DAYS });
    expect(m).toContain(link);
    expect(m).toMatch(/^Hello Test, Dr Test Doctor has invited you/);
    expect(m).toMatch(/works once, for 14 days/);
    expect(m).toMatch(/never ask you for it/);
    expect(inviteMessage({ link, days: 14 })).toMatch(/^Hello there, the clinic has invited you/);
    expect(waLink('0803 123 4567', m)).toMatch(/^https:\/\/wa\.me\/2348031234567\?text=/);
  });
  it('the staff form accepts the numbers the server accepts', () => {
    for (const p of ['08031234567', '0803 123 4567', '+234 803 123 4567', '2348031234567', '(0803) 123-4567', '09011112222']) expect(invitePhoneOk(p), p).toBe(true);
    for (const p of ['', '12345', '0603 123 4567', '080312345678', '+44 7700 900123']) expect(invitePhoneOk(p), p).toBe(false);
  });
});

describe('the patient page API', () => {
  it('looks up an invitation with the anon key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createTeleconsultApi({ url: 'https://db.test', anonKey: 'anon-test', fetchImpl: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: false, error: 'invalid' }), { status: 200 }); }) as unknown as typeof fetch });
    expect(await api.invite(TOKEN)).toEqual({ ok: false, error: 'invalid' });
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/app_teleconsult_public_invite');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_token: TOKEN });
    expect(calls[0].init.credentials).toBe('omit');
  });
  it('explains the two new refusals', () => {
    expect(reserveErrorText({ ok: false, error: 'invite_required' })).toBe(INVITE_ONLY_TEXT);
    expect(reserveErrorText({ ok: false, error: 'invite_invalid' })).toBe(INVITE_INVALID_TEXT);
    expect(INVITE_ONLY_TEXT).toMatch(/call the clinic/);
    // The same words for every kind of bad invitation: nothing about which.
    expect(INVITE_INVALID_TEXT).toMatch(/used already, has run out, or was for a different phone number/);
  });
});

describe('the staff service', () => {
  const deps = (data: unknown = { ok: true }) => {
    const rpc = vi.fn(async () => ({ data, error: null }));
    return { rpc, d: { supabase: { rpc } as never, online: () => true } };
  };
  it('creates an invitation with only the fields given', async () => {
    const s = deps({ ok: true, id: 'i-1', token: TOKEN, expires_at: '2027-02-01T00:00:00Z' });
    await createInvite({ hospitalId: 'h1', phone: ' 0803 123 4567 ', patientName: '  ', patientId: undefined, clinicianId: '' }, s.d);
    expect(s.rpc).toHaveBeenCalledWith('app_teleconsult_create_invite', { p: { hospitalId: 'h1', phone: '0803 123 4567' } });
    const s2 = deps({ ok: true, id: 'i-2', token: TOKEN, expires_at: '2027-02-01T00:00:00Z' });
    await createInvite({ hospitalId: 'h1', phone: '08031234567', patientName: ' Test Patient ', patientId: 'p-1', clinicianId: 'u-doc' }, s2.d);
    expect(s2.rpc).toHaveBeenCalledWith('app_teleconsult_create_invite', { p: { hospitalId: 'h1', phone: '08031234567', patientName: 'Test Patient', patientId: 'p-1', clinicianId: 'u-doc' } });
  });
  it('lists, revokes and switches', async () => {
    const s = deps({ ok: true, items: [{ id: 'i-1' }] });
    expect(await listInvites('h1', s.d)).toEqual([{ id: 'i-1' }]);
    expect(s.rpc).toHaveBeenCalledWith('app_teleconsult_invites', { p_hospital: 'h1' });
    const r = deps();
    await revokeInvite('i-1', r.d);
    expect(r.rpc).toHaveBeenCalledWith('app_teleconsult_revoke_invite', { p_id: 'i-1' });
    const o = deps({ ok: true, invite_only: true });
    await setInviteOnly('h1', true, o.d);
    expect(o.rpc).toHaveBeenCalledWith('app_teleconsult_set_invite_only', { p_hospital: 'h1', p_on: true });
  });
  it('names the pilot SQL file when it has not been run', () => {
    for (const m of ['Could not find the function public.app_teleconsult_create_invite in the schema cache', 'column teleconsult_settings.invite_only does not exist', 'function public.app_teleconsult_invites(text) does not exist']) {
      expect(explainTeleconsultError({ code: 'PGRST202', message: m }).message, m).toContain(PILOT_MIGRATION_FILE);
    }
  });
});
