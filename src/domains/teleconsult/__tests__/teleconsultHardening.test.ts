/**
 * Phase 5, hardening: the fixes from the security review, the patient's link
 * and PIN (staff), the pre-call safety checks and emergency panel, and the
 * failures not covered by the earlier phases. The SQL also runs against a real
 * Postgres (both RLS states, parallel PIN guesses) before release.
 * Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
// @ts-expect-error -- plain JS serverless function
import { handleTranscribe } from '../../../../api/teleconsult-transcribe.js';
// @ts-expect-error -- plain JS serverless function
import { handleTokenRequest } from '../../../../api/teleconsult-token.js';
// @ts-expect-error -- plain JS helper
import { transcribe } from '../../../../api/_lib/deepgram.js';
import { buildEncounter, emptyNote, emptySafety, noteFromDraft, safetyProblems, signProblems, type TeleNote } from '../notes/noteModel';
import { newLinkMessage } from '../content/messages';
import { explainTeleconsultError, HARDENING_MIGRATION_FILE, logCallEvent, PROOF_COLUMNS, proofImage, reissueLink, resetPin, revokeLink } from '../teleconsultService';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const HARD = readFileSync(join(ROOT, HARDENING_MIGRATION_FILE), 'utf8');
const TELE_FILES = readdirSync(MIG).filter(f => /^2027\d+_teleconsult_.+\.sql$/.test(f)).sort();

/** The LAST definition of each function across the teleconsult files (what the database ends up with). */
function finalDefinitions(): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of TELE_FILES) {
    const sql = readFileSync(join(MIG, f), 'utf8');
    for (const part of sql.split(/CREATE OR REPLACE FUNCTION /).slice(1)) {
      const name = /^public\.(\w+)\(/.exec(part)?.[1];
      if (name) out.set(name, part.split(/\n\$\$;/)[0]);
    }
  }
  return out;
}

describe('the hardening migration', () => {
  it('sorts after every other migration and runs after the clinical file', () => {
    const all = readdirSync(MIG).filter(f => f.endsWith('.sql')).sort();
    expect(all[all.length - 1] >= '20270112100000_teleconsult_hardening.sql').toBe(true);
    expect(HARD).toMatch(/Run 20270111100000_teleconsult_clinical\.sql first/);
  });
  it('THE FIX: every link + PIN function locks the booking while the PIN is checked', () => {
    const defs = finalDefinitions();
    const linkFns = [...defs.entries()].filter(([, body]) => /^\(p_token TEXT, p_pin TEXT/.test(body.slice(body.indexOf('(') ))
      && /app_teleconsult_gate\(/.test(body));
    expect(linkFns.map(([n]) => n).sort()).toEqual(expect.arrayContaining([
      'app_teleconsult_patient_join', 'app_teleconsult_patient_reschedule', 'app_teleconsult_reschedule_slots', 'app_teleconsult_visit',
    ]));
    for (const [name, body] of linkFns) {
      expect(body, name).toMatch(/WHERE token_hash = encode\(sha256\(convert_to\(p_token, 'UTF8'\)\), 'hex'\) FOR UPDATE;/);
    }
  });
  it('the caller\'s address comes from the edge header first', () => {
    const fn = finalDefinitions().get('app_teleconsult_client') ?? '';
    expect(fn.indexOf("'cf-connecting-ip'")).toBeGreaterThan(0);
    expect(fn.indexOf("'cf-connecting-ip'")).toBeLessThan(fn.indexOf("'x-forwarded-for'"));
  });
  it('the new staff functions are for signed-in staff only; anon gets only what it had', () => {
    const anon = [...HARD.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO ([^;]+);/g)].filter(m => /\banon\b/.test(m[2])).map(m => m[1]);
    expect(anon).toEqual(['app_teleconsult_reschedule_slots']);
    for (const fn of ['revoke_link', 'reissue_link', 'reset_pin', 'call_event']) {
      expect(HARD).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.app_teleconsult_${fn}\\(TEXT, TEXT\\) FROM PUBLIC, anon;`));
      expect(HARD).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.app_teleconsult_${fn}\\(TEXT, TEXT\\) TO authenticated;`));
    }
    for (const fn of ['app_teleconsult_link_staff(TEXT, TEXT)', 'app_teleconsult_random_pin()', 'app_teleconsult_client()']) {
      expect(HARD).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated;`);
    }
    // The only table grant is the narrowed receipt columns (below); nothing is widened.
    const tableGrants = [...HARD.matchAll(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)[^;]*ON (TABLE )?public\.teleconsult_\w+/g)].map(m => m[0].replace(/\s+/g, ' '));
    expect(tableGrants).toHaveLength(1);
    expect(tableGrants[0]).toMatch(/^GRANT SELECT \(.+\) ON public\.teleconsult_payment_proofs$/);
  });
  it('receipt pictures: only the payments roles open them, and each view is logged', () => {
    const body = finalDefinitions().get('app_teleconsult_proof_image') ?? '';
    expect(body).toMatch(/app_teleconsult_require\('payments', p\.hospital_id\)/);
    expect(body).toMatch(/app_teleconsult_log\(p\.booking_id, 'staff', me\.id, me\.name, 'receipt_viewed', NULL\)/);
    expect(HARD).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_proof_image(TEXT) FROM PUBLIC, anon;');
    expect(HARD).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_proof_image(TEXT) TO authenticated;');
    expect(HARD).toContain('REVOKE SELECT ON public.teleconsult_payment_proofs FROM authenticated;');
    const cols = /GRANT SELECT \(([^)]+)\)\s+ON public\.teleconsult_payment_proofs/.exec(HARD)?.[1].split(',').map(s => s.trim()) ?? [];
    for (const hidden of ['data', 'ip', 'user_agent']) expect(cols).not.toContain(hidden);
    // Every column the app lists is granted by the last grant (a later file may widen it).
    const grants = TELE_FILES.flatMap(f => [...readFileSync(join(MIG, f), 'utf8').matchAll(/GRANT SELECT \(([^)]+)\)\s+ON public\.teleconsult_payment_proofs/g)].map(m => m[1]));
    const last = grants[grants.length - 1].split(',').map(s => s.trim());
    for (const hidden of ['data', 'ip', 'user_agent']) expect(last).not.toContain(hidden);
    for (const c of PROOF_COLUMNS.split(',').map(s => s.trim())) expect(last, c).toContain(c);
  });
  it('the new link and PIN are returned once and never logged', () => {
    const defs = finalDefinitions();
    for (const fn of ['app_teleconsult_reissue_link', 'app_teleconsult_reset_pin']) {
      const body = defs.get(fn) ?? '';
      const log = /app_teleconsult_log\([^;]*;/.exec(body)?.[0] ?? '';
      expect(log, fn).not.toMatch(/v_token|v_pin/);
      expect(body, fn).toMatch(/pin_hash = encode\(sha256/);
    }
  });
  it('a closed link cannot simply get a new PIN', () => {
    expect(finalDefinitions().get('app_teleconsult_reset_pin')).toMatch(/IF b\.revoked_at IS NOT NULL THEN\s+RETURN jsonb_build_object\('ok', false, 'error', 'link_closed'\)/);
  });
  it('call events carry no details, and only three names', () => {
    const body = finalDefinitions().get('app_teleconsult_call_event') ?? '';
    expect(body).toMatch(/p_event NOT IN \('safety_checked', 'emergency_opened', 'in_person_needed'\)/);
    expect(body).toMatch(/app_teleconsult_log\(b\.id, 'staff', me\.id, me\.name, p_event, NULL\)/);
    expect(body).toMatch(/app_teleconsult_my_booking\(p_booking\)/);
  });
  it('every SECURITY DEFINER function pins its search_path; no pgcrypto', () => {
    for (const d of HARD.split(/CREATE OR REPLACE FUNCTION /).slice(1).filter(x => /SECURITY DEFINER/.test(x.slice(0, 400)))) {
      expect(d.slice(0, 400), d.slice(0, 60)).toMatch(/SET search_path = public, pg_temp/);
    }
    expect(HARD).not.toMatch(/gen_random_bytes|crypt\(|digest\(/);
  });
});

describe('the patient\'s link and PIN (staff)', () => {
  const sb = (data: unknown) => ({ rpc: vi.fn(async () => ({ data, error: null })) });
  const deps = (s: ReturnType<typeof sb>) => ({ supabase: s as never, online: () => true });
  it('calls the server functions with the reason, trimmed', async () => {
    const s = sb({ ok: true, token: 'f'.repeat(64), pin: '0420' });
    await reissueLink('bk-1', '  lost phone  ', deps(s));
    await resetPin('bk-1', 'forgot PIN', deps(s));
    await revokeLink('bk-1', 'stolen phone', deps(s));
    await logCallEvent('bk-1', 'emergency_opened', deps(s));
    expect(s.rpc.mock.calls).toEqual([
      ['app_teleconsult_reissue_link', { p_booking: 'bk-1', p_reason: 'lost phone' }],
      ['app_teleconsult_reset_pin', { p_booking: 'bk-1', p_reason: 'forgot PIN' }],
      ['app_teleconsult_revoke_link', { p_booking: 'bk-1', p_reason: 'stolen phone' }],
      ['app_teleconsult_call_event', { p_booking: 'bk-1', p_event: 'emergency_opened' }],
    ]);
  });
  it('a receipt picture comes through the server function, never the table', async () => {
    const s = sb({ ok: true, mime: 'image/jpeg', data: 'QUJD' });
    expect(await proofImage('pf-1', deps(s))).toBe('data:image/jpeg;base64,QUJD');
    expect(s.rpc.mock.calls).toEqual([['app_teleconsult_proof_image', { p_proof: 'pf-1' }]]);
    expect(await proofImage('pf-1', deps(sb({ ok: true, mime: 'text/html', data: 'QUJD' })))).toBeNull();
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_proof_image' });
    expect(e.message).toContain('20270112100000_teleconsult_hardening.sql');
  });
  it('offline: refused before anything is sent', async () => {
    const s = sb({ ok: true });
    await expect(revokeLink('bk-1', 'x reason', { supabase: s as never, online: () => false })).rejects.toMatchObject({ kind: 'offline' });
    expect(s.rpc).not.toHaveBeenCalled();
  });
  it('names the hardening file when its functions are missing', () => {
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_reissue_link' });
    expect(e.message).toContain('20270112100000_teleconsult_hardening.sql');
  });
  it('the new-link message carries the link, never a PIN', () => {
    const m = newLinkMessage({ patientName: 'Ada Test', reference: 'TC-ABCDEF', clinicianName: 'Dr Test', startsAt: '2027-02-01T09:00:00Z', link: 'https://example.invalid/teleconsult/visit/' + 'a'.repeat(64) });
    expect(m).toContain('/teleconsult/visit/' + 'a'.repeat(64));
    expect(m).toMatch(/phone call/);
    expect(m).not.toMatch(/PIN is \d|PIN: ?\d/);
  });
  it('the PIN is shown on screen to be said by phone; the WhatsApp message never has it', () => {
    const src = readFileSync(join(ROOT, 'src/domains/teleconsult/staff/BookingsPanel.tsx'), 'utf8');
    expect(src).toMatch(/Tell the patient on a phone call\. Do not write it in WhatsApp or SMS\./);
    expect(src).toMatch(/newLinkMessage\(\{ patientName: b\.patient_name, reference: b\.reference, clinicianName: b\.clinician_name, startsAt: b\.starts_at, link: shown\.link \}\)/);
  });
});

describe('the pre-call safety checks', () => {
  const full = { location: '12 Test Road, near the test market', callback: '08030000000', privatePlace: 'yes' as const, present: 'nobody', consentConfirmed: true };
  it('names what is missing', () => {
    expect(safetyProblems(undefined)).toHaveLength(5);
    expect(safetyProblems(emptySafety('08030000000'))).toHaveLength(4);
    expect(safetyProblems(full)).toEqual([]);
    expect(safetyProblems({ ...full, callback: '123' })).toEqual(['Record a call-back number.']);
  });
  it('a note cannot be signed until the checks are saved', () => {
    const n: TeleNote = { ...emptyNote('enc-test-0001'), chiefComplaint: 'Wound review', assessment: 'Healing', plan: 'Continue dressings' };
    expect(signProblems(n)).toEqual(['Complete and save the safety checks.']);
    expect(signProblems({ ...n, safety: full })).toEqual(['Complete and save the safety checks.']);
    expect(signProblems({ ...n, safety: { ...full, at: '2027-02-01T09:05:00Z' } })).toEqual([]);
  });
  it('a saved draft is read field by field', () => {
    const n = noteFromDraft({ encounterId: 'enc-test-0001', safety: { location: 'x'.repeat(900), callback: 5, privatePlace: 'maybe', present: 'mother', consentConfirmed: 'yes', at: '2027-02-01T09:05:00Z' }, inPersonReview: 'yes' });
    expect(n?.safety).toEqual({ location: 'x'.repeat(300), callback: '', privatePlace: '', present: 'mother', consentConfirmed: false, at: '2027-02-01T09:05:00Z' });
    expect(n?.inPersonReview).toBeUndefined();
    expect(noteFromDraft({ encounterId: 'enc-test-0001', inPersonReview: true })?.inPersonReview).toBe(true);
  });
  it('the signed note records the checks and an in-person review', () => {
    const n: TeleNote = { ...emptyNote('enc-test-0001'), chiefComplaint: 'Wound review', plan: 'Dressings', safety: { ...full, at: '2027-02-01T09:05:00Z' }, inPersonReview: true };
    const enc = buildEncounter(n, {
      patientId: 'p-1', hospitalId: 'h-1', clinicianId: 'u-1', reference: 'TC-ABCDEF', callMode: 'video',
      startedAt: new Date('2027-02-01T09:00:00Z'), endedAt: new Date('2027-02-01T09:20:00Z'), recorded: false, identityCheckedBy: 'Dr Test',
    });
    expect(enc.notes).toContain("patient's location 12 Test Road, near the test market; call-back number 08030000000; in a private place; others present: nobody; agreed to go ahead.");
    expect(enc.notes).toContain('In-person review needed.');
  });
  it('the emergency panel shows the location, call-back and emergency number, and logs the time', () => {
    const src = readFileSync(join(ROOT, 'src/domains/teleconsult/notes/TeleNotePanel.tsx'), 'utf8');
    expect(src).toMatch(/logCallEvent\(booking\.id, 'emergency_opened'\)/);
    expect(src).toMatch(/data-testid="tc-emergency-location"/);
    expect(src).toMatch(/Call \{emergencyNumber\}/);
    expect(src).toMatch(/\/appointments\/new\?patientId=/);
  });
});

describe('failures not covered by the earlier phases', () => {
  const ENV = { DEEPGRAM_API_KEY: 'dg-test-key-0123456789abcdef', SUPABASE_URL: 'https://x.supabase.invalid', SUPABASE_ANON_KEY: 'anon' };
  const okDb = () => ({ rpc: vi.fn(async () => ({ data: { ok: true }, error: null })) });
  it('the transcription service cannot be reached: "try again", nothing stored', async () => {
    const down = vi.fn(async () => { throw new TypeError('fetch failed'); });
    await expect(transcribe('k'.repeat(20), Buffer.from('a'), 'audio/webm', { fetch: down })).rejects.toMatchObject({ kind: 'network', status: 504 });
    const d = okDb();
    const r = await handleTranscribe({ bookingId: 'bk-1', seq: 0, seconds: 60, mime: 'audio/webm', audio: Buffer.from('x').toString('base64') }, { bearer: 't' }, { env: ENV, caller: () => d, fetch: down });
    expect(r.json.error).toBe('transcribe_network');
    expect(r.json.message).toMatch(/tried again/);
    expect(d.rpc.mock.calls.map((c: unknown[]) => c[0])).toEqual(['app_teleconsult_recording_ok']);
  });
  it('the database does not answer: the call page gets words, never the raw error', async () => {
    const LK = { LIVEKIT_URL: 'wss://t.livekit.invalid', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's'.repeat(40), SUPABASE_URL: 'https://x.supabase.invalid', SUPABASE_ANON_KEY: 'anon' };
    const broken = { rpc: vi.fn(async () => ({ data: null, error: { message: 'connection terminated unexpectedly at 10.0.0.1:5432' } })) };
    const p = await handleTokenRequest({ who: 'patient', token: 'a'.repeat(64), pin: '1234' }, {}, { env: LK, anon: broken });
    expect(p.status).toBe(502);
    expect(JSON.stringify(p.json)).not.toMatch(/10\.0\.0\.1|5432|connection terminated/);
    const s = await handleTokenRequest({ who: 'staff', action: 'state', bookingId: 'bk-1' }, { bearer: 't' }, { env: LK, caller: () => broken });
    expect(s.status).toBe(502);
    expect(JSON.stringify(s.json)).not.toMatch(/10\.0\.0\.1|5432/);
  });
  it('the database is missing the video file: says so plainly', async () => {
    const LK = { LIVEKIT_URL: 'wss://t.livekit.invalid', LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's'.repeat(40), SUPABASE_URL: 'https://x.supabase.invalid', SUPABASE_ANON_KEY: 'anon' };
    const missing = { rpc: vi.fn(async () => ({ data: null, error: { message: 'Could not find the function public.app_teleconsult_patient_join' } })) };
    const r = await handleTokenRequest({ who: 'patient', token: 'a'.repeat(64), pin: '1234' }, {}, { env: LK, anon: missing });
    expect(r.status).toBe(503);
    expect(r.json.error).toBe('not_installed');
  });
  it('a malformed link never reaches the database', async () => {
    const d = okDb();
    for (const token of ['', 'A'.repeat(64), 'a'.repeat(63), "a'; drop table x; --"]) {
      const r = await handleTokenRequest({ who: 'patient', token, pin: '1234' }, {}, { env: ENV, anon: d });
      expect(r.status).toBe(400);
    }
    expect(d.rpc).not.toHaveBeenCalled();
  });
});
