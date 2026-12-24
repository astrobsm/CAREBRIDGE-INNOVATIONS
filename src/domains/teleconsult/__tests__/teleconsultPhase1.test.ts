// Teleconsultation Phase 1 (booking). Fictional data only.
// The SQL itself is exercised on a real Postgres outside this suite (see the PR);
// these tests keep the code and the SQL in step and check the pure rules.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { WEEKLY_SESSIONS } from '../../../data/clinicLocations';
import { TELECONSULT_ROLES, canTeleconsult, teleconsultRoles } from '../permissions';
import { isPublicTeleconsultPath, teleconsultTokenFromPath, teleconsultVisitLink } from '../route';
import { addDays, countdown, deviceUsesClinicTime, lagosDay, lagosTime } from '../timezone';
import { CONSENT_VERSION, consentHash, consentText } from '../content/consent';
import { EMERGENCY_SIGNS, SAFETY_CONTENT_STATUS, withEmergency } from '../content/safety';
import { heldMessage, waLink } from '../content/messages';
import { bookingProblem, isMinorOn, isNigerianMobile, pinProblem, type BookingDraft } from '../public/validate';
import { savedBookings, rememberBooking } from '../public/ui';
import { suggestPatients } from '../matching';
import { isActiveBooking, shownBookingStatus } from '../types';
import { createTeleconsultApi, reserveErrorText } from '../public/api';
import type { Patient } from '../../../types';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, 'supabase/migrations/20270107100000_teleconsult_booking.sql'), 'utf8');

describe('the SQL mirror of the weekly timetable', () => {
  it('lists exactly the active WEEKLY_SESSIONS (change one, change both)', () => {
    const block = /INSERT INTO public\.teleconsult_fixed_sessions[^;]*?VALUES([\s\S]*?)ON CONFLICT/.exec(SQL)?.[1] ?? '';
    const rows = [...block.matchAll(/\('([^']+)',\s*'(\w+)',\s*'(\w+)',\s*(\d),\s*'([\d:]+)',\s*'([\d:]+)'\)/g)]
      .map(m => `${m[1]}|${m[2]}|${m[3]}|${m[4]}|${m[5]}|${m[6]}`).sort();
    const want = WEEKLY_SESSIONS.filter(s => s.isActive)
      .map(s => `${s.id}|${s.type}|${s.hospitalCode}|${s.dayOfWeek}|${s.startTime}|${s.endTime}`).sort();
    expect(rows).toEqual(want);
    // and the clean-up list names the same ids
    const keep = /DELETE FROM public\.teleconsult_fixed_sessions WHERE source_id NOT IN \(([\s\S]*?)\);/.exec(SQL)?.[1] ?? '';
    expect([...keep.matchAll(/'([^']+)'/g)].map(m => m[1]).sort()).toEqual(WEEKLY_SESSIONS.filter(s => s.isActive).map(s => s.id).sort());
  });
});

describe('roles: the server and the app agree', () => {
  it('app_teleconsult_role_can lists the same roles as permissions.ts', () => {
    const fn = /FUNCTION public\.app_teleconsult_role_can[\s\S]*?\$\$([\s\S]*?)\$\$/.exec(SQL)?.[1] ?? '';
    for (const action of ['view', 'book', 'payments'] as const) {
      const arr = new RegExp(`WHEN '${action}' THEN p_role = ANY \\(ARRAY\\[([\\s\\S]*?)\\]\\)`).exec(fn)?.[1] ?? '';
      expect([...arr.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort(), action).toEqual([...TELECONSULT_ROLES[action]].sort());
    }
    expect(fn).toMatch(/WHEN 'manage' THEN p_role = 'hospital_admin'/);
    expect(TELECONSULT_ROLES.manage).toEqual(['hospital_admin']);
    expect(fn).toMatch(/p_role = 'super_admin' OR/);
  });
  it('super_admin may do everything; an accountant sees but cannot book; a driver sees nothing', () => {
    for (const a of ['view', 'book', 'payments', 'manage'] as const) expect(canTeleconsult('super_admin', a)).toBe(true);
    expect(canTeleconsult('accountant', 'view')).toBe(true);
    expect(canTeleconsult('accountant', 'book')).toBe(false);
    expect(canTeleconsult('accountant', 'payments')).toBe(true);
    expect(canTeleconsult('nurse', 'payments')).toBe(false);
    expect(canTeleconsult('driver', 'view')).toBe(false);
    expect(canTeleconsult(undefined, 'view')).toBe(false);
    expect(teleconsultRoles('view')[0]).toBe('super_admin');
  });
  it('the payments roles are the home-care payments roles', async () => {
    const hc = await import('../../home-care/permissions');
    expect([...TELECONSULT_ROLES.payments].sort()).toEqual(hc.homeCareRoles('payments').filter(r => r !== 'super_admin').sort());
  });
});

describe('the migration keeps patients away from the tables', () => {
  it('anon may run only the five patient functions, and gets no table', () => {
    const anonFns = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anonFns).toEqual(['app_teleconsult_patient_cancel', 'app_teleconsult_public_options', 'app_teleconsult_public_slots', 'app_teleconsult_reserve', 'app_teleconsult_visit']);
    expect(SQL).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON (TABLE )?public\.teleconsult_\w+[^;]*TO[^;]*\banon\b/);
    expect(SQL).not.toMatch(/CREATE POLICY[^;]*TO (anon|public)/i);
  });
  it('every SECURITY DEFINER function pins its search_path', () => {
    const defs = SQL.split(/CREATE OR REPLACE FUNCTION /).slice(1);
    for (const d of defs.filter(x => /SECURITY DEFINER/.test(x.slice(0, 400)))) {
      expect(d.slice(0, 400), d.slice(0, 60)).toMatch(/SET search_path = public, pg_temp/);
    }
  });
  it('members never read the token or the PIN, and never update a booking directly', () => {
    const grant = /GRANT SELECT \(([\s\S]*?)\)\s*ON public\.teleconsult_bookings TO authenticated/.exec(SQL)?.[1] ?? '';
    expect(grant).not.toMatch(/token_hash|pin_hash|pin_salt|created_ip/);
    expect(SQL).not.toMatch(/GRANT UPDATE[^;]*teleconsult_bookings/);
  });
  it('the fee is read from the clinician row, never from the request', () => {
    const reserve = /FUNCTION public\.app_teleconsult_reserve\(p_payload JSONB\)[\s\S]*?\n\$\$;/.exec(SQL)?.[0] ?? '';
    expect(reserve).toMatch(/v_fee := CASE p_payload ->> 'visitKind' WHEN 'new' THEN cl\.fee_new ELSE cl\.fee_follow_up END;/);
    expect(reserve).not.toMatch(/p_payload ->> '(fee|amount|price)'/);
  });
  it('the new tables are classified in the manual hospital-scoping file', () => {
    const scoping = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');
    for (const t of ['teleconsult_settings', 'teleconsult_clinicians', 'teleconsult_availability', 'teleconsult_fixed_sessions', 'teleconsult_bookings', 'teleconsult_events', 'teleconsult_intake_log']) {
      expect(scoping, t).toContain(`('${t}',`);
    }
  });
});

describe('the patient pages never load the EMR', () => {
  // Follow every relative import from the public boot; none may reach the EMR's start-up.
  it('the import graph of the boot stays out of the device database, sync and auth', () => {
    const seen = new Set<string>();
    const forbidden: string[] = [];
    const visit = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = readFileSync(file, 'utf8');
      // Type-only imports are erased from the build; follow only the real ones.
      for (const m of src.matchAll(/(?:import|export)(?!\s+type\b)([^'";]*)from\s+'(\.[^']+)'/g)) {
        if (/^\s*\{[^}]*\}\s*$/.test(m[1]) && m[1].replace(/[{}\s]/g, '').split(',').filter(Boolean).every(n => /^type\s/.test(n.trim()) || n.startsWith('type'))) continue;
        const base = resolve(dirname(file), m[2]);
        const target = ['.tsx', '.ts', '/index.ts', '/index.tsx'].map(ext => base + ext).find(p => { try { readFileSync(p); return true; } catch { return false; } });
        if (!target) continue;
        const rel = target.replace(/\\/g, '/');
        if (/\/src\/(database|services|contexts|components)\//.test(rel) || /bootEmr/.test(rel)) forbidden.push(rel);
        visit(target);
      }
    };
    visit(join(ROOT, 'src/domains/teleconsult/public/boot.tsx'));
    expect(forbidden).toEqual([]);
    expect(seen.size).toBeGreaterThan(5);
  });
  it('main.tsx starts the light boot, the service worker sends it to the network, and vercel sends no-store/noindex', () => {
    const main = readFileSync(join(ROOT, 'src/main.tsx'), 'utf8');
    expect(main).toMatch(/isPublicTeleconsultPath\(window\.location\.pathname\)\) \{[\s\S]*?import\('\.\/domains\/teleconsult\/public\/boot'\)/);
    const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const block = vercel.headers.find(h => h.source === '/teleconsult/(.*)');
    const get = (k: string) => block?.headers.find(h => h.key === k)?.value;
    expect(get('Cache-Control')).toBe('no-store');
    expect(get('X-Robots-Tag')).toMatch(/noindex/);
    expect(get('Referrer-Policy')).toBe('no-referrer');
    expect(get('X-Frame-Options')).toBe('DENY');
    expect(get('Permissions-Policy')).toMatch(/camera=\(self\)/);
  });
});

describe('routes', () => {
  const token = 'ab'.repeat(32);
  it('public paths, and the staff screen is not one of them', () => {
    expect(isPublicTeleconsultPath('/teleconsult/book')).toBe(true);
    expect(isPublicTeleconsultPath(`/teleconsult/visit/${token}`)).toBe(true);
    expect(isPublicTeleconsultPath('/teleconsultations')).toBe(false);
    expect(teleconsultTokenFromPath(`/teleconsult/visit/${token}`)).toBe(token);
    expect(teleconsultTokenFromPath(`/teleconsult/visit/${token.toUpperCase()}`)).toBe(token);
    expect(teleconsultTokenFromPath('/teleconsult/visit/short')).toBeNull();
    expect(teleconsultVisitLink('https://x.test/', token)).toBe(`https://x.test/teleconsult/visit/${token}`);
  });
});

describe('Nigeria time', () => {
  it('formats in WAT whatever the device zone', () => {
    // 23:30 UTC on 31 Dec is 00:30 WAT on 1 Jan: a slot near midnight lands on the right day.
    expect(lagosDay('2026-12-31T23:30:00Z')).toBe('2027-01-01');
    expect(lagosTime('2026-12-31T23:30:00Z')).toBe('00:30');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
  });
  it('tells a patient abroad that times are Nigeria time', () => {
    expect(deviceUsesClinicTime(new Date('2026-12-22T12:00:00Z'), 'Africa/Lagos')).toBe(true);
    expect(deviceUsesClinicTime(new Date('2026-12-22T12:00:00Z'), 'Europe/London')).toBe(false);
    expect(deviceUsesClinicTime(new Date('2026-12-22T12:00:00Z'), 'Africa/Kinshasa')).toBe(true); // same offset
  });
  it('counts down', () => {
    expect(countdown(65_000)).toBe('1 min 05 s');
    expect(countdown(2 * 3600e3 + 5 * 60e3)).toBe('2 h 05 min');
    expect(countdown(-1)).toBe('0 s');
  });
});

describe('the booking form checks', () => {
  const ok: BookingDraft = {
    safety: 'none', hospitalId: 'h1', clinicianId: 'c', visitKind: 'new', startsAt: '2027-01-10T09:00:00Z',
    fullName: 'Test Patient', dateOfBirth: '1980-05-01', sex: 'female', phone: '0803 123 4567', email: '', hospitalNumber: '',
    reason: 'Wound review', guardianName: '', guardianRelationship: '', guardianPhone: '', consent: true,
  };
  it('accepts a complete adult booking', () => {
    expect(bookingProblem(ok, { requireConsent: true, today: '2026-12-22' })).toBeNull();
  });
  it('refuses without the safety answer, and with an emergency', () => {
    expect(bookingProblem({ ...ok, safety: '' })).toMatch(/safety/);
    expect(bookingProblem({ ...ok, safety: 'some' })).toMatch(/safety/);
  });
  it('refuses a child without a parent or guardian (14)', () => {
    const child = { ...ok, dateOfBirth: '2015-03-01' };
    expect(bookingProblem(child, { today: '2026-12-22' })).toMatch(/under 18/);
    expect(bookingProblem({ ...child, guardianName: 'Test Mother', guardianRelationship: 'Mother', guardianPhone: '08031234568' }, { today: '2026-12-22' })).toBeNull();
  });
  it('turns 18 on the appointment day, in Lagos', () => {
    expect(isMinorOn('2009-01-10', '2027-01-09T22:59:00Z')).toBe(true); // 23:59 WAT on 9 Jan
    expect(isMinorOn('2009-01-10', '2027-01-09T23:00:00Z')).toBe(false); // 00:00 WAT on 10 Jan
  });
  it('phones: Nigerian mobiles in any usual format', () => {
    for (const p of ['08031234567', '0803 123 4567', '+2348031234567', '2348031234567', '(0803)-123-4567']) expect(isNigerianMobile(p), p).toBe(true);
    for (const p of ['0603123456', '12345', '+447700900123']) expect(isNigerianMobile(p), p).toBe(false);
  });
  it('PINs: four digits, not obvious, typed twice', () => {
    expect(pinProblem('2580', '2580')).toBeNull();
    expect(pinProblem('1111', '1111')).toMatch(/harder/);
    expect(pinProblem('1234', '1234')).toMatch(/harder/);
    expect(pinProblem('258', '258')).toMatch(/4-digit/);
    expect(pinProblem('2580', '2581')).toMatch(/not the same/);
  });
});

describe('content', () => {
  it('the consent is a DRAFT with a version, and its hash is the sha256 of the exact text', async () => {
    expect(CONSENT_VERSION).toMatch(/draft/);
    const want = createHash('sha256').update(consentText(), 'utf8').digest('hex');
    expect(await consentHash()).toBe(want);
    expect(consentText()).toMatch(/not for emergencies|Not for emergencies/);
    expect(consentText()).toMatch(/The video is never recorded\./);
    expect(consentText()).toMatch(/You do not have to agree/);
    expect(consentText()).toMatch(/30 days after the doctor signs/);
    expect(consentText()).not.toMatch(/one move|not recorded by the clinic/);
  });
  it('the consent states the same free-change hours and number of changes as the settings defaults', () => {
    const dir = 'supabase/migrations';
    const files = readdirSync(dir).filter(f => /_teleconsult_.+\.sql$/.test(f)).sort();
    const latest = (col: string) => {
      let v: number | null = null;
      const re = new RegExp(`${col}\\s+(?:INTEGER\\s+NOT\\s+NULL\\s+|SET\\s+)DEFAULT\\s+(\\d+)`, 'gi');
      for (const f of files) for (const m of readFileSync(`${dir}/${f}`, 'utf8').matchAll(re)) v = Number(m[1]);
      return v;
    };
    const hours = latest('free_change_hours');
    const changes = latest('max_reschedules');
    expect(hours).toBe(12);
    expect(changes).toBe(2);
    expect(consentText()).toContain(`up to ${hours} hours before the appointment starts`);
    expect(consentText()).toContain(`You can change the time up to ${changes} times`);
  });
  it('the safety check is a DRAFT and names the emergency number', () => {
    expect(SAFETY_CONTENT_STATUS).toMatch(/DRAFT/);
    expect(EMERGENCY_SIGNS.length).toBeGreaterThan(5);
    expect(withEmergency('call {emergency} now', '112')).toBe('call 112 now');
  });
  it('WhatsApp messages carry the link, never a PIN, and staff send them', () => {
    const m = heldMessage({ patientName: 'Test Patient', reference: 'TC-ABCDEF', clinicianName: 'Dr Test', startsAt: '2027-01-10T09:00:00Z', amount: 15000, link: 'https://x.test/teleconsult/visit/abc' });
    expect(m).toMatch(/TC-ABCDEF/);
    expect(m).toMatch(/₦15,000/);
    expect(m).toMatch(/10:00/); // WAT
    expect(m).toMatch(/never ask you for the PIN/);
    expect(waLink('0803 123 4567', 'hi')).toBe('https://wa.me/2348031234567?text=hi');
    expect(waLink('12345', 'hi')).toBeNull();
  });
});

describe('the phone remembers bookings (link only)', () => {
  const mem = (): Storage => {
    const m = new Map<string, string>();
    return { getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: k => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 } as Storage;
  };
  it('keeps the reference, token and time, never a PIN, newest first, and drops old ones', () => {
    const s = mem();
    const t = (c: string) => c.repeat(64);
    rememberBooking({ reference: 'TC-AAAAAA', token: t('a'), startsAt: '2027-01-10T09:00:00Z' }, s);
    rememberBooking({ reference: 'TC-BBBBBB', token: t('b'), startsAt: '2027-01-12T09:00:00Z' }, s);
    rememberBooking({ reference: 'TC-OLD', token: t('c'), startsAt: '2026-01-01T09:00:00Z' }, s);
    const list = savedBookings(s, Date.parse('2027-01-01T00:00:00Z'));
    expect(list.map(b => b.reference)).toEqual(['TC-BBBBBB', 'TC-AAAAAA']);
    expect(JSON.stringify(list)).not.toMatch(/pin/i);
  });
});

describe('patient matching suggests, never links', () => {
  const p = (o: Partial<Patient>): Patient => ({ id: 'x', firstName: 'Ada', lastName: 'Test', phone: '', dateOfBirth: new Date(1980, 4, 1), hospitalNumber: 'H1', ...o } as Patient);
  it('ranks phone + date of birth first, and ignores weak hints', () => {
    const booking = { patient_name: 'Ada Test', date_of_birth: '1980-05-01', phone: '+234 803 123 4567' };
    const s = suggestPatients(booking, [
      p({ id: 'both', phone: '08031234567' }),
      p({ id: 'dob-only', firstName: 'Other', lastName: 'Person', phone: '08099999999' }),
      p({ id: 'nothing', firstName: 'Zed', lastName: 'None', phone: '08011111111', dateOfBirth: new Date(1990, 0, 1) }),
    ]);
    expect(s[0].patient.id).toBe('both');
    expect(s[0].reasons).toEqual(expect.arrayContaining(['same phone', 'same date of birth']));
    expect(s.map(x => x.patient.id)).not.toContain('nothing');
  });
});

describe('the hold rule, as the server has it', () => {
  const now = new Date('2027-01-01T10:00:00Z');
  it('an unpaid hold past its time no longer holds the slot, and shows as ended', () => {
    const b = { booking_status: 'held' as const, payment_status: 'unpaid' as const, hold_expires_at: '2027-01-01T09:59:00Z' };
    expect(isActiveBooking(b, now)).toBe(false);
    expect(shownBookingStatus(b, now)).toBe('expired');
  });
  it('a hold with a receipt waiting keeps its slot (3)', () => {
    const b = { booking_status: 'held' as const, payment_status: 'proof_submitted' as const, hold_expires_at: '2027-01-01T09:00:00Z' };
    expect(isActiveBooking(b, now)).toBe(true);
    expect(shownBookingStatus(b, now)).toBe('held');
  });
});

describe('the patient API', () => {
  it('posts to the RPC with the anon key, no cookies and no referrer', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const api = createTeleconsultApi({ url: 'https://db.test/', anonKey: 'anon-test', fetchImpl: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(JSON.stringify({ ok: false, error: 'invalid' }), { status: 200 }); }) as unknown as typeof fetch });
    const r = await api.visit('f'.repeat(64), '2580');
    expect(r).toEqual({ ok: false, error: 'invalid' });
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/app_teleconsult_visit');
    expect(calls[0].init.credentials).toBe('omit');
    expect(calls[0].init.referrerPolicy).toBe('no-referrer');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ p_token: 'f'.repeat(64), p_pin: '2580' });
  });
  it('explains every refusal in plain words', () => {
    for (const e of ['closed', 'rate_limited', 'slot_taken', 'too_many_holds', 'not_offered'] as const) {
      expect(reserveErrorText({ ok: false, error: e }).length).toBeGreaterThan(40);
    }
    expect(reserveErrorText({ ok: false, error: 'bad_payload', detail: 'guardian' })).toMatch(/guardian/);
  });
});

describe('nothing teleconsultation is synced to the device', () => {
  it('no Dexie table and no sync entry', () => {
    const db = readFileSync(join(ROOT, 'src/database/db.ts'), 'utf8');
    const sync = readFileSync(join(ROOT, 'src/services/cloudSyncService.ts'), 'utf8');
    expect(db).not.toMatch(/teleconsult/i);
    expect(sync).not.toMatch(/teleconsult/i);
  });
  it('the domain files exist where the plan says', () => {
    const files = readdirSync(join(ROOT, 'src/domains/teleconsult/public'));
    expect(files).toEqual(expect.arrayContaining(['boot.tsx', 'BookApp.tsx', 'VisitApp.tsx', 'api.ts']));
  });
});
