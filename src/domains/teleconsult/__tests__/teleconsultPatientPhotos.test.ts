// Photos the patient sends before the visit (20270128100000): who sees the
// card, the 10-photo cap, the size, the API and RPC parameter names (checked
// against the SQL signatures), the staff service, and the wording rules.
// Fictional data only. The SQL itself was run on a throwaway Postgres
// (both RLS states) before the PR; these tests pin its shape.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createTeleconsultApi, RPC, type PhotosResult, type SendPhotoPayload } from '../public/api';
import { photosStart, sendShots } from '../public/PatientPhotosCard';
import * as content from '../content/patientPhotos';
import {
  BODY_SITE_MAX, PATIENT_PHOTO_CONSENT_VERSION, PATIENT_PHOTO_HARD_MAX_BYTES, PATIENT_PHOTO_MAX, PATIENT_PHOTO_MAX_EDGE,
  PATIENT_THUMB_MAX_BYTES, photoErrorText, photoSendProblem, sentCountText, showsPatientPhotos,
} from '../content/patientPhotos';
import { PATIENT_PHOTOS_MIGRATION_FILE, explainTeleconsultError, getBookingPhoto, listBookingPhotos, listPhotoCounts } from '../teleconsultService';
import { photoWhereText } from '../staff/BookingPhotos';
import { SERIES_MAX_BYTES, SERIES_MAX_EDGE } from '../../photos/gallery';
import { compressSeriesShot, type SeriesShot } from '../../photos/series';
import type { BookingStatus, CallStatus, PaymentStatus } from '../types';

const ROOT = resolve(__dirname, '../../../..');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const SQL = read(PATIENT_PHOTOS_MIGRATION_FILE);
const CARD = read('src/domains/teleconsult/public/PatientPhotosCard.tsx');
const VISIT = read('src/domains/teleconsult/public/VisitApp.tsx');

function fnBody(text: string, header: string): string {
  const i = text.indexOf(header);
  expect(i, header).toBeGreaterThanOrEqual(0);
  return text.slice(i, text.indexOf('\n$$;', i));
}
/** The parameter names of a SQL function, in order. */
function sqlParams(name: string): string[] {
  const m = SQL.match(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${name}\\(([^)]*)\\)`));
  expect(m, name).toBeTruthy();
  return m![1].split(',').map(s => s.trim().split(/\s+/)[0]).filter(Boolean);
}

const booking = (booking_status: BookingStatus, payment_status: PaymentStatus, call_status: CallStatus = 'not_started') => ({ booking_status, payment_status, call_status });

describe('who sees the card (showsPatientPhotos)', () => {
  it('a confirmed booking that is paid or free, before or during the call', () => {
    expect(showsPatientPhotos(booking('confirmed', 'confirmed'))).toBe(true);
    expect(showsPatientPhotos(booking('confirmed', 'waived'))).toBe(true);
    expect(showsPatientPhotos(booking('confirmed', 'confirmed', 'patient_waiting'))).toBe(true);
    expect(showsPatientPhotos(booking('confirmed', 'confirmed', 'in_progress'))).toBe(true);
  });
  it('never while a hold waits for payment, after the call, or on a finished booking', () => {
    for (const p of ['unpaid', 'proof_submitted', 'rejected', 'underpaid'] as PaymentStatus[]) expect(showsPatientPhotos(booking('held', p))).toBe(false);
    expect(showsPatientPhotos(booking('confirmed', 'confirmed', 'ended'))).toBe(false);
    expect(showsPatientPhotos(booking('confirmed', 'refund_due'))).toBe(false);
    for (const s of ['expired', 'completed', 'cancelled', 'rescheduled', 'no_show_patient', 'no_show_clinician', 'technical_failure'] as BookingStatus[])
      expect(showsPatientPhotos(booking(s, 'confirmed'))).toBe(false);
  });
  it('the server applies the same rule, and closes 2 hours after the booked end', () => {
    const open = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_open(');
    expect(open).toContain("b.booking_status = 'confirmed'");
    expect(open).toContain("b.payment_status IN ('confirmed', 'waived')");
    expect(open).toContain("b.call_status <> 'ended'");
    expect(open).toContain("now() < b.ends_at + interval '2 hours'");
    expect(open).toContain('b.revoked_at IS NULL');
  });
  it('the visit page mounts the card only behind the rule', () => {
    expect(VISIT).toContain('{token && showsPatientPhotos(view) && <PatientPhotosCard api={api} token={token} pin={pin} emergencyNumber={view.emergency_number} />}');
  });
});

describe('at most 10 photos per booking', () => {
  it('the page refuses a send that would pass 10', () => {
    const base = { kind: 'wound' as const, consent: true, bodySite: '' };
    expect(photoSendProblem({ ...base, count: 3, already: 7 })).toBeNull();
    expect(photoSendProblem({ ...base, count: 4, already: 7 })).toMatch(/send 3 more photos/);
    expect(photoSendProblem({ ...base, count: 1, already: 10 })).toMatch(/cannot send any more/);
    expect(photoSendProblem({ ...base, count: 0, already: 0 })).toMatch(/at least one/);
    expect(sentCountText(3)).toBe('3 photos sent. You can send 7 more.');
    expect(sentCountText(10)).toMatch(/cannot send any more/);
  });
  it('the server refuses the 11th', () => {
    expect(PATIENT_PHOTO_MAX).toBe(10);
    const send = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_public_send_photo(');
    expect(send).toContain('c_max CONSTANT INTEGER := 10;');
    expect(send).toContain("IF v_count >= c_max THEN\n    RETURN jsonb_build_object('ok', false, 'error', 'too_many', 'max', c_max);");
    expect(fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_state(')).toContain("'max', 10");
  });
  it('kind, consent and body site are checked before sending', () => {
    const base = { count: 1, already: 0, kind: 'wound' as const, consent: true, bodySite: '' };
    expect(photoSendProblem({ ...base, kind: null })).toMatch(/what the photos show/);
    expect(photoSendProblem({ ...base, consent: false })).toMatch(/Tick the box/);
    expect(photoSendProblem({ ...base, bodySite: 'x'.repeat(BODY_SITE_MAX + 1) })).toMatch(/120 characters/);
  });
});

describe('the size: the photo-series size, and the server ceilings', () => {
  it('the page shrinks with the photo series helper (1280 px, about 200 KB)', () => {
    expect(CARD).toContain("import { compressSeriesShot, type SeriesShot } from '../../photos/series';");
    expect(CARD).toContain('compressSeriesShot(await readFile(f), compressOnCanvas)');
    expect(PATIENT_PHOTO_MAX_EDGE).toBe(SERIES_MAX_EDGE);
    expect(SERIES_MAX_BYTES).toBeLessThan(PATIENT_PHOTO_HARD_MAX_BYTES);
  });
  it('the page does not load the review-link code (its compressor has its own file)', () => {
    expect(CARD).toContain("import { compressOnCanvas } from '../../photos/canvasCompress';");
    expect(CARD).not.toMatch(/review-share/);
    expect(read('src/domains/photos/canvasCompress.ts')).not.toMatch(/^import /m);
    expect(read('src/domains/review-share/photoCompress.ts')).toContain("import { compressOnCanvas } from '../photos/canvasCompress';");
  });
  it('a big photo comes out within the edge, through the shared ladder', async () => {
    const compress = vi.fn(async (_src: string, edge: number, q: number) => {
      // A 4000 x 3000 photo; the fake JPEG shrinks with the quality.
      const scale = Math.min(1, edge / 4000);
      return { dataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(Math.round(400_000 * q)), width: Math.round(4000 * scale), height: Math.round(3000 * scale) };
    });
    const shot = await compressSeriesShot('data:image/jpeg;base64,xx', compress);
    expect(shot.width).toBeLessThanOrEqual(1280);
    expect(shot.height).toBeLessThanOrEqual(1280);
    expect(shot.bytes).toBeLessThanOrEqual(SERIES_MAX_BYTES);
  });
  it('the server ceilings match the page', () => {
    const p = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_photo_problem(');
    expect(p).toContain(`octet_length(v_bin) > ${PATIENT_PHOTO_HARD_MAX_BYTES} OR octet_length(v_thumb) > ${PATIENT_THUMB_MAX_BYTES}`);
    expect(p).toContain(`(p ->> 'width')::int NOT BETWEEN 1 AND ${PATIENT_PHOTO_MAX_EDGE}`);
    expect(p).toContain("'^data:image/jpeg;base64,[A-Za-z0-9+/]+=*$'");
    expect(p).toContain("public.app_teleconsult_image_ok(v_bin, 'image/jpeg')");
    expect(p).toContain(`char_length(coalesce(p ->> 'bodySite', '')) > ${BODY_SITE_MAX}`);
    expect(SQL).toContain(`bytes BETWEEN 1 AND ${PATIENT_PHOTO_HARD_MAX_BYTES} AND width BETWEEN 1 AND ${PATIENT_PHOTO_MAX_EDGE}`);
  });
});

const shot = (i: number, bytes = 90_000): SeriesShot => ({
  id: `00000000-0000-4000-8000-00000000000${i}`, dataUrl: 'data:image/jpeg;base64,/9j/AA==', thumbDataUrl: 'data:image/jpeg;base64,/9j/AB==',
  width: 1280, height: 960, bytes, takenAt: '2026-12-26T09:00:00.000Z',
});
const okResult = (count: number): PhotosResult => ({ ok: true, open: true, count, max: 10, photos: [] });

describe('sending (sendShots)', () => {
  it('one series id for the send, the consent version on every photo, never a name', async () => {
    const sent: SendPhotoPayload[] = [];
    const api = { sendPhoto: vi.fn(async (_t: string, _p: string, photo: SendPhotoPayload) => { sent.push(photo); return okResult(sent.length); }) };
    const r = await sendShots(api, 'ab'.repeat(32), '2580', [shot(1), shot(2)], { kind: 'wound', bodySite: ' left leg ' }, '11111111-1111-4111-8111-111111111111');
    expect(r).toEqual({ sent: 2, last: okResult(2), problem: null });
    expect(new Set(sent.map(s => s.seriesId))).toEqual(new Set(['11111111-1111-4111-8111-111111111111']));
    expect(sent.every(s => s.consent === true && s.consentVersion === PATIENT_PHOTO_CONSENT_VERSION && s.bodySite === 'left leg')).toBe(true);
    expect(Object.keys(sent[0]).sort()).toEqual(['bodySite', 'consent', 'consentVersion', 'dataUrl', 'height', 'id', 'kind', 'seriesId', 'thumbDataUrl', 'width']);
  });
  it('stops at the first refusal and says how many went', async () => {
    let n = 0;
    const api = { sendPhoto: vi.fn(async () => (++n === 2 ? { ok: false, error: 'too_many', max: 10 } as PhotosResult : okResult(n))) };
    const r = await sendShots(api, 'ab'.repeat(32), '2580', [shot(1), shot(2), shot(3)], { kind: 'clinical', bodySite: '' });
    expect(r.sent).toBe(1);
    expect(r.problem).toBe(photoErrorText('too_many'));
    expect(api.sendPhoto).toHaveBeenCalledTimes(2);
  });
  it('a photo over the ceiling is never sent', async () => {
    const api = { sendPhoto: vi.fn(async () => okResult(1)) };
    const r = await sendShots(api, 'ab'.repeat(32), '2580', [shot(1, PATIENT_PHOTO_HARD_MAX_BYTES + 1)], { kind: 'wound', bodySite: '' });
    expect(api.sendPhoto).not.toHaveBeenCalled();
    expect(r.problem).toMatch(/too large/);
  });
  it('the card hides when photos are closed or anything fails', async () => {
    expect(await photosStart({ photos: async () => ({ ok: true, open: false, count: 0, max: 10, photos: [] }) }, 't', 'p')).toBeNull();
    expect(await photosStart({ photos: async () => ({ ok: false, error: 'wrong_pin' }) }, 't', 'p')).toBeNull();
    expect(await photosStart({ photos: async () => { throw new Error('offline'); } }, 't', 'p')).toBeNull();
    expect(await photosStart({ photos: async () => okResult(2) }, 't', 'p')).toEqual({ count: 2, max: 10, photos: [] });
  });
});

describe('RPC names and parameter names match the SQL', () => {
  it("the patient's page", async () => {
    expect(RPC.photos).toBe('app_teleconsult_public_photos');
    expect(RPC.sendPhoto).toBe('app_teleconsult_public_send_photo');
    expect(sqlParams('app_teleconsult_public_photos')).toEqual(['p_token', 'p_pin']);
    expect(sqlParams('app_teleconsult_public_send_photo')).toEqual(['p_token', 'p_pin', 'p_photo']);
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify(okResult(0)), { status: 200 });
    });
    const api = createTeleconsultApi({ url: 'https://fake-project.supabase.test', anonKey: 'anon-test', fetchImpl: fetchImpl as never });
    await api.photos('ab'.repeat(32), '2580');
    await api.sendPhoto('ab'.repeat(32), '2580', { id: shot(1).id, seriesId: shot(2).id, kind: 'wound', consent: true, consentVersion: PATIENT_PHOTO_CONSENT_VERSION,
      dataUrl: shot(1).dataUrl, thumbDataUrl: shot(1).thumbDataUrl, width: 1280, height: 960 });
    expect(calls[0].url).toMatch(/\/rest\/v1\/rpc\/app_teleconsult_public_photos$/);
    expect(Object.keys(calls[0].body)).toEqual(['p_token', 'p_pin']);
    expect(calls[1].url).toMatch(/\/rest\/v1\/rpc\/app_teleconsult_public_send_photo$/);
    expect(Object.keys(calls[1].body)).toEqual(['p_token', 'p_pin', 'p_photo']);
  });
  it('the staff side', async () => {
    expect(sqlParams('app_teleconsult_photo_counts')).toEqual(['p_hospital', 'p_bookings']);
    expect(sqlParams('app_teleconsult_patient_photos_staff')).toEqual(['p_booking']);
    expect(sqlParams('app_teleconsult_patient_photo')).toEqual(['p_photo']);
    const rpc = vi.fn(async () => ({ data: [{ booking_id: 'b1', count: 3, not_filed: 3 }], error: null }));
    const deps = { supabase: { rpc } as never, online: () => true };
    const counts = await listPhotoCounts('h1', ['b1', 'b2'], deps);
    expect(rpc).toHaveBeenLastCalledWith('app_teleconsult_photo_counts', { p_hospital: 'h1', p_bookings: ['b1', 'b2'] });
    expect(counts.get('b1')?.count).toBe(3);
    await listBookingPhotos('b1', deps);
    expect(rpc).toHaveBeenLastCalledWith('app_teleconsult_patient_photos_staff', { p_booking: 'b1' });
    await getBookingPhoto('ph1', deps);
    expect(rpc).toHaveBeenLastCalledWith('app_teleconsult_patient_photo', { p_photo: 'ph1' });
    expect(await listPhotoCounts('h1', [], deps)).toEqual(new Map());
  });
  it('a missing file is named', () => {
    for (const msg of ['Could not find the function public.app_teleconsult_public_send_photo', 'function app_teleconsult_photo_counts(text, text[]) does not exist',
      'relation "public.teleconsult_patient_photos" does not exist'])
      expect(explainTeleconsultError({ code: 'PGRST202', message: msg }).message).toContain(PATIENT_PHOTOS_MIGRATION_FILE);
    // The older files are still named for their own functions.
    expect(explainTeleconsultError({ code: 'PGRST202', message: 'app_teleconsult_release_papers' }).message).toContain('20270125100000');
  });
});

describe('the SQL file', () => {
  it('runs after the follow-up lock and the photo-analysis columns, and says so', () => {
    expect(SQL).toMatch(/Run 20270125100000_teleconsult_patient_papers\.sql and 20270126100000_teleconsult_followup_lock\.sql first/);
    expect(SQL).toMatch(/Run 20270127100000_patient_photo_analysis\.sql first/);
  });
  it('redefines no existing teleconsult function', () => {
    const others = [
      '20270107100000_teleconsult_booking.sql', '20270108100000_teleconsult_payment.sql', '20270117100000_teleconsult_rehearsal.sql',
      '20270122100000_teleconsult_feedback.sql', '20270125100000_teleconsult_patient_papers.sql',
    ].map(f => read(`supabase/migrations/${f}`)).join('\n');
    const mine = [...SQL.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)\(/g)].map(m => m[1]);
    expect(mine.length).toBe(10);
    for (const f of mine) expect(others).not.toContain(`FUNCTION public.${f}(`);
  });
  it('the table: no client access, scoped, cascades with the booking', () => {
    expect(SQL).toContain('booking_id TEXT NOT NULL REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE');
    expect(SQL).toContain('REVOKE ALL ON public.teleconsult_patient_photos FROM PUBLIC, anon, authenticated;');
    expect(SQL).toContain('ALTER TABLE public.teleconsult_patient_photos ENABLE ROW LEVEL SECURITY;');
    expect(read('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('teleconsult_patient_photos',\s+'service_only'/);
  });
  it("the patient's functions: link + PIN gate, definer, fixed search_path; the inside ones are not callable", () => {
    for (const f of ['app_teleconsult_public_photos(p_token TEXT, p_pin TEXT)', 'app_teleconsult_public_send_photo(p_token TEXT, p_pin TEXT, p_photo JSONB)']) {
      const b = fnBody(SQL, `CREATE OR REPLACE FUNCTION public.${f}`);
      expect(b).toMatch(/SECURITY DEFINER/);
      expect(b).toMatch(/SET search_path = public, pg_temp/);
      expect(b).toContain('public.app_teleconsult_gate(b, p_pin, c.ip)');
      expect(b).toContain('revoked_at IS NOT NULL');
    }
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_send_photo(TEXT, TEXT, JSONB) TO anon, authenticated;');
    for (const f of ['app_teleconsult_photos_open(public.teleconsult_bookings)', 'app_teleconsult_photo_problem(JSONB)', 'app_teleconsult_photos_attach(TEXT)',
      'app_teleconsult_photos_on_link()', 'app_teleconsult_photos_state(public.teleconsult_bookings)'])
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`);
    for (const f of ['app_teleconsult_photo_counts(TEXT, TEXT[])', 'app_teleconsult_patient_photos_staff(TEXT)', 'app_teleconsult_patient_photo(TEXT)']) {
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon;`);
      expect(SQL).toContain(`GRANT EXECUTE ON FUNCTION public.${f} TO authenticated;`);
    }
  });
  it('rate limits count one per send; bad photos count as failures', () => {
    const send = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_public_send_photo(');
    expect(send).toContain("public.app_teleconsult_intake_gate('patient_photo', coalesce(c.ip, 'unknown'))");
    expect(send).toContain("s.series_id = p_photo ->> 'seriesId'");
    expect(send).toContain("VALUES ('patient_photo', false, 'bad_payload'");
  });
  it('filed into the record as "to analyse", captioned without the name, moved on a corrected match', () => {
    const at = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_photos_attach(');
    expect(at).toContain("v_caption := 'Sent by patient before video visit ' || to_char(b.starts_at AT TIME ZONE 'Africa/Lagos', 'FMDD Mon YYYY');");
    expect(at).toContain("s.series_id, 'to_analyse'");
    expect(at).not.toMatch(/patient_name/);
    expect(at).toContain('SET patient_id = b.patient_id, hospital_id = b.hospital_id, updated_at = now()');
    expect(at).toContain('data_url = NULL, thumb_data_url = NULL');
    expect(at).toContain('b.is_rehearsal');
    expect(SQL).toContain('AFTER UPDATE OF patient_id ON public.teleconsult_bookings');
  });
});

describe('wording', () => {
  it('is DRAFT, versioned, and never names a company or AI', () => {
    expect(PATIENT_PHOTO_CONSENT_VERSION).toMatch(/^tc-photo-consent-\d{4}-\d{2}-\d{2}-draft\d+$/);
    expect(PATIENT_PHOTO_CONSENT_VERSION.length).toBeLessThanOrEqual(40);
    expect(read('src/domains/teleconsult/content/patientPhotos.ts')).toMatch(/DRAFT/);
    const all = Object.values(content).filter(v => typeof v === 'string' || Array.isArray(v)).flat().join('\n') + CARD;
    expect(all).not.toMatch(/claude|anthropic|deepgram|livekit|\bAI\b|openai|supabase/i);
  });
  it("staff see where each photo is", () => {
    expect(photoWhereText({ filed: true, analysis_status: 'to_analyse' }, true)).toMatch(/to analyse/);
    expect(photoWhereText({ filed: true, analysis_status: 'analysed' }, true)).toMatch(/analysed/);
    expect(photoWhereText({ filed: false, analysis_status: null }, false)).toMatch(/match the patient/);
  });
  it('the manual test sheet has the steps', () => {
    const sheet = read('docs/TELECONSULT_MANUAL_TEST_SHEET.md');
    expect(sheet).toContain('## Photos from the patient before the visit');
    expect(sheet).toMatch(/\| 130 \| End the call/);
    expect(read('docs/TELECONSULT_RUNBOOK.md')).toContain('21. `20270128100000_teleconsult_patient_photos.sql`');
  });
});
