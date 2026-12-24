/**
 * Follow-up by video, invited from the call (20270118200000_teleconsult_followup.sql).
 * The SQL also ran against a real Postgres (both RLS states, with every earlier
 * teleconsultation file, including 20270117100000 rehearsal) before release.
 * Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  explainTeleconsultError, FOLLOWUP_MIGRATION_FILE, followUpInvite, followUpRefusal, PILOT_MIGRATION_FILE,
} from '../teleconsultService';
import { followUpInviteMessage, waLink } from '../content/messages';
import { buildEncounter, emptyNote, FOLLOW_UP_WEEKS, isFollowUpWeeks, noteFromDraft, summaryFromNote, weeksWords } from '../notes/noteModel';
import { followUpText, isPracticeBooking } from '../notes/FollowUpInvite';
import { lagosDayLong } from '../timezone';
import type { TeleconsultBooking } from '../types';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, FOLLOWUP_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const PILOT = readFileSync(join(ROOT, PILOT_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const fnIn = (src: string, name: string) => src.split('CREATE OR REPLACE FUNCTION ').find(p => p.startsWith(`public.${name}(`))?.split(/\n\$\$;/)[0] ?? '';
const fn = (name: string) => fnIn(SQL, name);
const TOKEN = 'ab'.repeat(32);

/** Every line of the old function is still there, in order (this file only adds lines). */
function keepsEveryLine(oldFn: string, newFn: string) {
  const want = oldFn.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('--'));
  const have = newFn.split('\n').map(l => l.trim());
  let at = 0;
  const missing: string[] = [];
  for (const l of want) {
    const i = have.indexOf(l, at);
    if (i < 0) missing.push(l); else at = i + 1;
  }
  return missing;
}

describe('the migration', () => {
  it('refuses to run before the pilot and rehearsal files', () => {
    expect(SQL).toContain("RAISE EXCEPTION 'Run 20270115100000_teleconsult_pilot_invites.sql first.'");
    expect(SQL).toContain("RAISE EXCEPTION 'Run 20270117100000_teleconsult_rehearsal.sql first (then this file).'");
    expect(SQL.indexOf('column_name = \'is_rehearsal\'')).toBeLessThan(SQL.indexOf('ALTER TABLE'));
  });
  it('adds three columns, with a rule tying them together; no new table', () => {
    for (const col of ['from_booking_id TEXT', 'visit_kind TEXT', 'follow_up_around DATE']) {
      expect(SQL).toContain(`ALTER TABLE public.teleconsult_invitations ADD COLUMN IF NOT EXISTS ${col};`);
    }
    expect(SQL).toMatch(/teleconsult_invitations_followup CHECK/);
    expect(SQL).not.toMatch(/CREATE TABLE/);
  });
  it('does not touch the booking, the deletion run or anything else', () => {
    const made = [...SQL.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]).sort();
    expect(made).toEqual(['app_teleconsult_followup_invite', 'app_teleconsult_invites', 'app_teleconsult_public_invite']);
  });
  it('every function is SECURITY DEFINER with a fixed search_path', () => {
    for (const name of ['app_teleconsult_followup_invite', 'app_teleconsult_invites', 'app_teleconsult_public_invite']) {
      expect(fn(name)).toMatch(/SECURITY DEFINER\nSET search_path = public, pg_temp/);
    }
  });
  it('privileges: the new function for signed-in users only; the others as before', () => {
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_followup_invite(TEXT, INTEGER) FROM PUBLIC, anon;');
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_followup_invite(TEXT, INTEGER) TO authenticated;');
    expect(SQL).not.toMatch(/followup_invite\(TEXT, INTEGER\) TO [^;]*anon/);
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_invite(TEXT) TO anon, authenticated;');
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_invites(TEXT) FROM PUBLIC, anon;');
    expect(SQL.trim().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });
});

describe('making a follow-up invitation', () => {
  const F = fn('app_teleconsult_followup_invite');
  it('only the booking\'s doctor or a hospital administrator', () => {
    expect(F).toMatch(/IF me\.id IS DISTINCT FROM b\.clinician_id AND NOT public\.app_teleconsult_role_can\(me\.role, 'manage'\) THEN/);
    expect(F).toContain("USING ERRCODE = '42501'");
  });
  it('never from a practice booking, never before signing, only 1, 2, 4 or 6 weeks', () => {
    const insert = F.indexOf('INSERT INTO public.teleconsult_invitations');
    for (const rule of ["'error', 'practice'", "'error', 'not_signed'", "'error', 'weeks'", "'error', 'open'"]) {
      const at = F.indexOf(rule);
      expect(at).toBeGreaterThan(0);
      expect(at).toBeLessThan(insert);
    }
    expect(F).toContain('IF b.is_rehearsal THEN');
    expect(F).toContain('p_weeks NOT IN (1, 2, 4, 6)');
  });
  it('takes the phone, name, record and doctor from the booking, never from the page', () => {
    expect(F).toMatch(/VALUES \(v_id, b\.hospital_id, encode\(sha256\(convert_to\(v_token, 'UTF8'\)\), 'hex'\), b\.phone, b\.phone_key,/);
    expect(F).toContain('b.patient_id,');
    expect(F).toMatch(/cl\.user_id = b\.clinician_id AND cl\.active/);
    expect(F).not.toMatch(/p_payload|jsonb_object_keys/);
  });
  it('keeps only the token\'s hash, and logs on the booking', () => {
    expect(F).not.toMatch(/token_hash[^,]*v_token[^)]*\)\s*,\s*v_token/);
    expect(F).toContain("PERFORM public.app_teleconsult_log(b.id, 'staff', me.id, me.name, 'followup_invited',");
  });
  it('lasts until 14 days after the suggested date, and at least 14 days', () => {
    expect(F).toContain('v_around := public.app_teleconsult_lagos_today() + p_weeks * 7;');
    expect(F).toContain("v_expires := greatest(now() + interval '14 days', ((v_around + 14)::timestamp AT TIME ZONE 'Africa/Lagos'));");
  });
  it('locks the booking so two taps make one invitation', () => {
    expect(F).toContain('SELECT * INTO b FROM public.teleconsult_bookings WHERE id = p_booking FOR UPDATE;');
  });
});

describe('the pilot functions it redefines keep every line', () => {
  it('the link check: every old line, plus the kind and the suggested date; never the phone', () => {
    expect(keepsEveryLine(fnIn(PILOT, 'app_teleconsult_public_invite'), fn('app_teleconsult_public_invite'))).toEqual([]);
    expect(fn('app_teleconsult_public_invite')).toContain("'visit_kind', v_inv.visit_kind,");
    expect(fn('app_teleconsult_public_invite')).toContain("'around', v_inv.follow_up_around,");
    expect(fn('app_teleconsult_public_invite')).not.toMatch(/'phone', /);
  });
  it('the Invitations list: every old line, plus the booking it follows; never the token', () => {
    expect(keepsEveryLine(fnIn(PILOT, 'app_teleconsult_invites'), fn('app_teleconsult_invites'))).toEqual([]);
    expect(fn('app_teleconsult_invites')).toContain("'from_booking_id', i.from_booking_id, 'from_reference', fb.reference,");
    expect(fn('app_teleconsult_invites')).not.toMatch(/token/);
  });
});

describe('the note', () => {
  it('keeps the follow-up weeks only when they are 1, 2, 4 or 6', () => {
    expect([...FOLLOW_UP_WEEKS]).toEqual([1, 2, 4, 6]);
    const n = emptyNote('enc-test-0001');
    expect(noteFromDraft({ ...n, videoFollowUpWeeks: 4 })?.videoFollowUpWeeks).toBe(4);
    expect(noteFromDraft({ ...n, videoFollowUpWeeks: 3 })?.videoFollowUpWeeks).toBeUndefined();
    expect(noteFromDraft({ ...n, videoFollowUpWeeks: '2' })?.videoFollowUpWeeks).toBeUndefined();
    expect(noteFromDraft(n)?.videoFollowUpWeeks).toBeUndefined();
    expect(isFollowUpWeeks(6)).toBe(true);
    expect(weeksWords(1)).toBe('1 week');
    expect(weeksWords(6)).toBe('6 weeks');
  });
  it('says so in the record and in the patient\'s summary', () => {
    const n = { ...emptyNote('enc-test-0002'), chiefComplaint: 'Wound review', plan: 'Dressings', videoFollowUpWeeks: 2 as const };
    const enc = buildEncounter(n, {
      patientId: 'p-1', hospitalId: 'h1', clinicianId: 'u-doc', reference: 'TC-TEST', callMode: 'video', recorded: false,
      startedAt: new Date('2027-01-20T10:00:00Z'), endedAt: new Date('2027-01-20T10:20:00Z'),
    } as never);
    expect(enc.notes).toContain('Follow-up by video in about 2 weeks.');
    expect(summaryFromNote(n, 'Dr Test')).toContain('Video follow-up: in about 2 weeks. The clinic will send you a link to book it.');
    expect(summaryFromNote({ ...n, videoFollowUpWeeks: undefined }, 'Dr Test')).not.toContain('Video follow-up');
  });
});

describe('the staff service', () => {
  const deps = (data: unknown) => {
    const rpc = vi.fn(async () => ({ data, error: null }));
    return { rpc, d: { supabase: { rpc } as never, online: () => true } };
  };
  it('sends only the booking and the weeks', async () => {
    const s = deps({ ok: true, id: 'i-1', token: TOKEN, expires_at: '2027-02-17T23:00:00Z', around: '2027-02-03', phone: '08061110001', patient_name: 'Test Patient', clinician_name: 'Dr Test' });
    const r = await followUpInvite('b-1', 2, s.d);
    expect(s.rpc).toHaveBeenCalledWith('app_teleconsult_followup_invite', { p_booking: 'b-1', p_weeks: 2 });
    expect(r.ok).toBe(true);
  });
  it('explains each refusal in plain words', () => {
    expect(followUpRefusal({ ok: false, error: 'open', id: 'i-1', expires_at: '2027-02-17T23:00:00Z', around: '2027-02-03' })).toMatch(/already open .*Revoke it on the Invitations tab/);
    expect(followUpRefusal({ ok: false, error: 'practice' })).toMatch(/practice booking/);
    expect(followUpRefusal({ ok: false, error: 'not_signed' })).toBe('Sign the note first.');
    expect(followUpRefusal({ ok: false, error: 'weeks' })).toMatch(/1, 2, 4 or 6/);
    expect(followUpRefusal({ ok: false, error: 'phone' })).toMatch(/Invitations tab/);
  });
  it('a server without this file names it', () => {
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_followup_invite(p_booking, p_weeks)' });
    expect(e.kind).toBe('not_installed');
    expect(e.message).toContain(FOLLOWUP_MIGRATION_FILE);
    const p = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_create_invite(p)' });
    expect(p.message).toContain(PILOT_MIGRATION_FILE);
  });
});

describe('the message staff send', () => {
  const made = { ok: true as const, id: 'i-1', token: TOKEN, expires_at: '2027-02-17T23:00:00Z', around: '2027-02-03', phone: '0806 111 0001', patient_name: 'Test Patient', clinician_name: 'Dr Test' };
  it('has the link, the suggested date and the end date, and asks for no PIN', () => {
    const { link, text } = followUpText(made, 'https://clinic.test');
    expect(link).toBe(`https://clinic.test/teleconsult/book?invite=${TOKEN}`);
    expect(text).toContain(link);
    expect(text).toContain(`around ${lagosDayLong('2027-02-03')}`);
    expect(text).toContain('Hello Test, Dr Test would like to see you again by video for a follow-up');
    expect(text).toMatch(/we will never ask you for it/);
  });
  it('without a doctor still reads well', () => {
    const text = followUpInviteMessage({ patientName: null, clinicianName: null, link: 'L', aroundText: 'Wednesday 3 February', untilText: 'X' });
    expect(text).toMatch(/the doctor would like to see you again/);
  });
  it('the WhatsApp link only opens WhatsApp with the text (staff press send)', () => {
    const { text } = followUpText(made, 'https://clinic.test');
    expect(waLink(made.phone, text)).toMatch(/^https:\/\/wa\.me\/2348061110001\?text=/);
  });
  it('the suggested date reads as a day', () => {
    expect(lagosDayLong('2027-02-03')).toBe('Wednesday 3 February');
  });
});

describe('practice bookings', () => {
  it('are recognised, so the panel never offers a real invitation', () => {
    expect(isPracticeBooking({ is_rehearsal: true } as unknown as TeleconsultBooking)).toBe(true);
    expect(isPracticeBooking({ is_rehearsal: false } as unknown as TeleconsultBooking)).toBe(false);
    expect(isPracticeBooking({} as TeleconsultBooking)).toBe(false);
  });
});
