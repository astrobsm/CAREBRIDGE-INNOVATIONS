// "The doctor is running late" (20270123100000) and today's video clinic
// board: the SQL file's shape, the wording, the patient's API call and notice,
// the staff controls, and the board's rules. Fictional data only.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import * as lateContent from '../content/runningLate';
import { LATE_CHOICES, LATE_CONTENT_STATUS, lateRefusal, patientLateText, staffLateLabel } from '../content/runningLate';
import { createTeleconsultApi, RPC } from '../public/api';
import { LateNoticeView } from '../public/RunningLateNotice';
import { LATE_MIGRATION_FILE, explainTeleconsultError, BOARD_COLUMNS, BOOKING_COLUMNS, type BoardBooking, type StaffLate } from '../teleconsultService';
import { OVERDUE_AFTER_MIN, boardCall, boardCounts, boardPayment, boardRow, boardRows, lagosDayRange } from '../staff/board';
import RunningLateControls from '../staff/RunningLateControls';
import ClinicBoard from '../staff/ClinicBoard';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const SQL = read(join(ROOT, LATE_MIGRATION_FILE));
const src = (f: string) => read(join(ROOT, 'src/domains/teleconsult', f));
const clock = (iso: string) => `${new Date(iso).toISOString().slice(11, 16)} (Nigeria time, WAT)`;

describe('the SQL file', () => {
  it('runs after the feedback file and says so', () => {
    expect(SQL).toMatch(/to_regclass\('public\.teleconsult_feedback'\) IS NULL/);
    expect(SQL).toContain("RAISE EXCEPTION 'Run 20270122100000_teleconsult_feedback.sql first (then this file).'");
    const all = readFileSync(join(MIG, '20270122100000_teleconsult_feedback.sql'), 'utf8');
    expect(all.length).toBeGreaterThan(0);
  });
  it('adds four functions and replaces none', () => {
    const made = [...SQL.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z_]+)\(/g)].map(m => m[1]).sort();
    expect(made).toEqual(['public.app_teleconsult_late_applies', 'public.app_teleconsult_late_list', 'public.app_teleconsult_public_late', 'public.app_teleconsult_set_late']);
    // None of these names existed before this file.
    const earlier = readFileSync(join(MIG, '20270122100000_teleconsult_feedback.sql'), 'utf8');
    for (const f of made) expect(earlier.includes(`FUNCTION ${f}(`)).toBe(false);
    expect(SQL).not.toMatch(/app_teleconsult_patient_view|app_teleconsult_purge|app_teleconsult_reserve\(/);
  });
  it('the notice table: one row per booking, deleted with it, no client access', () => {
    expect(SQL).toContain('booking_id TEXT PRIMARY KEY REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE');
    expect(SQL).toContain('CHECK (minutes IN (0, 10, 20, 30))');
    expect(SQL).toContain('REVOKE ALL ON public.teleconsult_running_late FROM PUBLIC, anon, authenticated;');
    expect(SQL).toContain('ALTER TABLE public.teleconsult_running_late ENABLE ROW LEVEL SECURITY;');
  });
  it('is registered for hospital scoping', () => {
    const reg = read(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'));
    expect(reg).toMatch(/\('teleconsult_running_late',\s+'service_only'/);
  });
  it('staff functions are for members; the patient function is open to the page', () => {
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_set_late(TEXT, INTEGER) TO authenticated;');
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_late_list(TEXT, TEXT[]) TO authenticated;');
    expect(SQL).toContain('REVOKE ALL ON FUNCTION public.app_teleconsult_set_late(TEXT, INTEGER) FROM PUBLIC, anon;');
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_late(TEXT, TEXT) TO anon, authenticated;');
    expect(SQL).not.toMatch(/app_teleconsult_(set_late|late_list)\([^)]*\) TO anon/);
  });
  it('the staff set: the doctor or staff who may book; only confirmed and not started', () => {
    expect(SQL).toContain("me.id IS DISTINCT FROM b.clinician_id AND NOT public.app_teleconsult_role_can(me.role, 'book')");
    expect(SQL).toContain("b.booking_status = 'confirmed' AND b.call_status IN ('not_started', 'patient_waiting')");
    expect(SQL).toMatch(/app_teleconsult_log\(b\.id, 'staff', me\.id, me\.name,\s+CASE WHEN p_minutes = 0 THEN 'ready_now' ELSE 'running_late' END/);
    expect(SQL).toContain("'late_cleared'");
  });
  it('the patient function uses the link + PIN gate and never says who set it', () => {
    const fn = SQL.slice(SQL.indexOf('FUNCTION public.app_teleconsult_public_late('), SQL.indexOf('-- ── 4.'));
    expect(fn).toContain('public.app_teleconsult_gate(b, p_pin, c.ip)');
    expect(fn).toContain("token_hash = encode(sha256(convert_to(p_token, 'UTF8')), 'hex')");
    expect(fn).not.toContain('set_by');
  });
  it('every function fixes its search_path', () => {
    for (const f of SQL.split('CREATE OR REPLACE FUNCTION ').slice(1)) expect(f.split('AS $$')[0]).toMatch(/SET search_path = public, pg_temp/);
  });
  it('a missing function names this file', () => {
    for (const fn of ['app_teleconsult_set_late', 'app_teleconsult_late_list', 'app_teleconsult_public_late']) {
      const e = explainTeleconsultError({ code: 'PGRST202', message: `Could not find the function public.${fn}` });
      expect(e.message).toContain(LATE_MIGRATION_FILE);
    }
    // Feedback still names its own file.
    expect(explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_public_feedback' }).message)
      .toContain('20270122100000_teleconsult_feedback.sql');
  });
  it('the runbook lists it as step 18', () => {
    expect(read(join(ROOT, 'docs/TELECONSULT_RUNBOOK.md'))).toMatch(/18\. `20270123100000_teleconsult_running_late\.sql`/);
  });
});

describe('the wording (DRAFT)', () => {
  it('is marked DRAFT and never names a company or AI', () => {
    expect(LATE_CONTENT_STATUS).toMatch(/DRAFT/);
    const n = { minutes: 20 as const, set_at: '2027-01-04T09:05:00Z' };
    const all = [patientLateText(n, 'Dr Test', clock, 'page'), patientLateText({ ...n, minutes: 0 }, 'Dr Test', clock, 'waiting'),
      ...LATE_CHOICES.map(m => staffLateLabel(m)), staffLateLabel(0), ...['not_confirmed', 'started', 'minutes', 'x'].map(lateRefusal),
      JSON.stringify(lateContent)].join(' ');
    expect(all).not.toMatch(/claude|anthropic|deepgram|livekit|\bAI\b|openai/i);
  });
  it('the patient reads minutes late with the time it was set, or ready now', () => {
    const t = patientLateText({ minutes: 30, set_at: '2027-01-04T09:05:00Z' }, 'Dr Test Doctor', clock, 'page');
    expect(t).toBe('Dr Test Doctor is running about 30 minutes late. Please keep this page open: you will be let in as soon as they are ready. Updated at 09:05 (Nigeria time, WAT).');
    expect(patientLateText({ minutes: 0, set_at: '2027-01-04T09:05:00Z' }, 'Dr Test Doctor', clock, 'waiting')).toMatch(/ready now and will let you in shortly/);
    expect(patientLateText({ minutes: 0, set_at: '2027-01-04T09:05:00Z' }, 'Dr Test Doctor', clock, 'page')).toMatch(/Join button/);
  });
  it('staff labels and refusals', () => {
    expect(LATE_CHOICES.map(staffLateLabel)).toEqual(['Running 10 min late', 'Running 20 min late', 'Running 30 min late']);
    expect(staffLateLabel(0)).toBe('Ready now');
    expect(lateRefusal('started')).toMatch(/call has started/);
    expect(lateRefusal('not_confirmed')).toMatch(/confirmed booking/);
  });
});

describe("the patient's page", () => {
  it('asks the server with the link and PIN', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const fetchImpl = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(url), body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ ok: true, late: { minutes: 10, set_at: '2027-01-04T09:00:00Z', clinician_name: 'Dr Test' } }), { status: 200 });
    });
    const api = createTeleconsultApi({ url: 'https://fake-project.supabase.test', anonKey: 'anon', fetchImpl: fetchImpl as never });
    const r = await api.late('t'.repeat(64), '2580');
    expect(RPC.late).toBe('app_teleconsult_public_late');
    expect(calls[0].url).toBe('https://fake-project.supabase.test/rest/v1/rpc/app_teleconsult_public_late');
    expect(calls[0].body).toEqual({ p_token: 't'.repeat(64), p_pin: '2580' });
    expect(r.ok && r.late?.minutes).toBe(10);
  });
  it('the notice: nothing without one; amber when late, green when ready', () => {
    expect(renderToStaticMarkup(<LateNoticeView late={null} doctor="Dr Test" clock={clock} where="page" />)).toBe('');
    const late = renderToStaticMarkup(<LateNoticeView late={{ minutes: 20, set_at: '2027-01-04T09:00:00Z' }} doctor="Dr Test" clock={clock} where="page" />);
    expect(late).toContain('data-testid="tc-running-late"');
    expect(late).toContain('about 20 minutes late');
    expect(late).toContain('amber');
    const ready = renderToStaticMarkup(<LateNoticeView late={{ minutes: 0, set_at: '2027-01-04T09:00:00Z' }} doctor="Dr Test" clock={clock} where="waiting" />);
    expect(ready).toContain('emerald');
  });
  it('the page asks while confirmed (every 30 s), the waiting room every 15 s; the region is a live status', () => {
    const visit = src('public/VisitApp.tsx');
    expect(visit).toMatch(/<RunningLateNotice api=\{api\} token=\{token\} pin=\{pin\} enabled=\{view\.booking_status === 'confirmed'\} intervalMs=\{30_000\}/);
    expect(visit).toMatch(/waitingExtra=\{<RunningLateNotice api=\{api\} token=\{token\} pin=\{pin\} enabled intervalMs=\{15_000\}/);
    expect(src('video/PatientCall.tsx')).toMatch(/\{waitingExtra\}\n\s+<p className="text-xs text-gray-600">Find a quiet/);
    const notice = src('public/RunningLateNotice.tsx');
    expect(notice).toContain('role="status" aria-live="polite" data-testid="tc-running-late-region"');
    expect(notice).toContain("document.addEventListener('visibilitychange', onShow)");
  });
});

describe('the staff controls', () => {
  it('three late choices, Ready now, and the patient sees it without a message', () => {
    const html = renderToStaticMarkup(<RunningLateControls bookingId="b1" hospitalId="h1" />);
    for (const t of ['Running 10 min late', 'Running 20 min late', 'Running 30 min late', 'Ready now', 'Tell the patient', 'No message is sent.']) expect(html).toContain(t);
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain('min-h-[44px]');
  });
  it('on the call page before the call starts, and on the booking card for the doctor or staff who may book', () => {
    expect(src('staff/ClinicianCallPage.tsx')).toMatch(/booking\.booking_status === 'confirmed' && call && \(call\.call_status === 'not_started' \|\| call\.call_status === 'patient_waiting'\)/);
    const card = src('staff/BookingsPanel.tsx');
    expect(card).toContain("const canLate = b.booking_status === 'confirmed' && (b.call_status === 'not_started' || b.call_status === 'patient_waiting')");
    expect(card).toContain("&& (isClinician || canTeleconsult(role, 'book'));");
    expect(card).toContain('Running late?');
  });
});

const day = '2027-01-04';
function booking(o: Partial<BoardBooking> = {}): BoardBooking {
  return {
    id: 'b1', reference: 'TC-ABCDEF', hospital_id: 'h1', clinician_id: 'u-doc', clinician_name: 'Dr Test Doctor', patient_id: null, appointment_id: null,
    visit_kind: 'new', patient_name: 'Test Patient', date_of_birth: '1980-01-01', sex: 'female', phone: '08060000000', email: null, hospital_number: null,
    guardian_name: null, guardian_relationship: null, guardian_phone: null, reason: 'Wound review',
    starts_at: '2027-01-04T09:00:00Z', ends_at: '2027-01-04T09:20:00Z', fee_quoted: 15000, hold_expires_at: '2027-01-03T09:00:00Z',
    booking_status: 'confirmed', payment_status: 'confirmed', call_status: 'not_started', is_rehearsal: false,
    signed_at: null, patient_waiting_at: null, admitted_at: null,
    ...o,
  } as BoardBooking;
}
const at = (iso: string) => new Date(iso);

describe('the clinic board', () => {
  it('payment in words', () => {
    expect(boardPayment({ payment_status: 'confirmed' })).toBe('paid');
    expect(boardPayment({ payment_status: 'waived' })).toBe('waived');
    expect(boardPayment({ payment_status: 'proof_submitted' })).toBe('receipt');
    for (const p of ['unpaid', 'rejected', 'underpaid'] as const) expect(boardPayment({ payment_status: p })).toBe('unpaid');
    expect(boardPayment({ payment_status: 'refund_due' })).toBe('refund_due');
  });
  it('call state in words', () => {
    expect(boardCall({ booking_status: 'confirmed', call_status: 'not_started' })).toBe('not_started');
    expect(boardCall({ booking_status: 'confirmed', call_status: 'patient_waiting' })).toBe('waiting');
    expect(boardCall({ booking_status: 'confirmed', call_status: 'in_progress' })).toBe('in_call');
    expect(boardCall({ booking_status: 'completed', call_status: 'ended' })).toBe('ended');
    expect(boardCall({ booking_status: 'cancelled', call_status: 'not_started' })).toBe('cancelled');
    expect(boardCall({ booking_status: 'no_show_patient', call_status: 'not_started' })).toBe('did_not_happen');
  });
  it('overdue: 10 minutes past the start with nobody in the call', () => {
    expect(OVERDUE_AFTER_MIN).toBe(10);
    expect(boardRow(booking(), undefined, at('2027-01-04T09:09:59Z')).overdue).toBe(false);
    expect(boardRow(booking(), undefined, at('2027-01-04T09:10:00Z')).overdue).toBe(true);
    expect(boardRow(booking({ call_status: 'patient_waiting', patient_waiting_at: '2027-01-04T08:58:00Z' }), undefined, at('2027-01-04T09:15:00Z')).overdue).toBe(true);
    expect(boardRow(booking({ call_status: 'in_progress' }), undefined, at('2027-01-04T09:30:00Z')).overdue).toBe(false);
    expect(boardRow(booking({ booking_status: 'held', payment_status: 'unpaid' }), undefined, at('2027-01-04T09:30:00Z')).overdue).toBe(false);
  });
  it('the late notice shows only before the call', () => {
    const late: StaffLate = { booking_id: 'b1', minutes: 20, set_at: '2027-01-04T08:55:00Z' };
    expect(boardRow(booking(), late, at('2027-01-04T09:00:00Z')).late).toBe('Running 20 min late');
    expect(boardRow(booking({ call_status: 'in_progress' }), late, at('2027-01-04T09:00:00Z')).late).toBeNull();
  });
  it('rows by time, expired holds left off, practice tagged; counts', () => {
    const list = [
      booking({ id: 'c', starts_at: '2027-01-04T11:00:00Z', call_status: 'ended', booking_status: 'completed' }),
      booking({ id: 'a', starts_at: '2027-01-04T08:00:00Z', call_status: 'patient_waiting', patient_waiting_at: '2027-01-04T07:58:00Z' }),
      booking({ id: 'x', booking_status: 'expired', payment_status: 'unpaid' }),
      booking({ id: 'p', starts_at: '2027-01-04T10:00:00Z', is_rehearsal: true }),
    ];
    const rows = boardRows(list, new Map(), at('2027-01-04T08:05:00Z'));
    expect(rows.map(r => r.id)).toEqual(['a', 'p', 'c']);
    expect(rows.find(r => r.id === 'p')?.practice).toBe(true);
    expect(rows[0].waitingSince).toBe('2027-01-04T07:58:00Z');
    expect(boardCounts(rows)).toEqual({ total: 3, waiting: 1, inCall: 0, overdue: 0, unsigned: 1 });
  });
  it('the Lagos clinic day', () => {
    expect(lagosDayRange(day)).toEqual({ fromIso: '2027-01-03T23:00:00.000Z', toIso: '2027-01-04T23:00:00.000Z' });
  });
  it('asks for the waiting and start times too', () => {
    expect(BOARD_COLUMNS.startsWith(BOOKING_COLUMNS)).toBe(true);
    expect(BOARD_COLUMNS).toMatch(/patient_waiting_at, admitted_at$/);
  });
  it('a Today tab for everyone who can see bookings; rows open the booking card (practice ones too)', () => {
    const page = src('staff/TeleconsultPage.tsx');
    expect(page).toContain("['today', 'Today', canTeleconsult(role, 'view')]");
    expect(page).toContain("{tab === 'today' && <ClinicBoard hospitalId={hospitalId} />}");
    expect(page).toContain("practice={params.get('practice') === '1'}");
    const board = src('staff/ClinicBoard.tsx');
    expect(board).toContain("`/teleconsultations?tab=bookings&booking=${encodeURIComponent(r.id)}${r.practice ? '&practice=1' : ''}`");
    expect(board).toContain('BOARD_REFRESH_MS = 30_000');
    expect(board).toContain("window.addEventListener('focus', onShow)");
  });
  it('renders its frame before the first answer', () => {
    const html = renderToStaticMarkup(<MemoryRouter><ClinicBoard hospitalId="h1" now={at('2027-01-04T09:00:00Z')} /></MemoryRouter>);
    expect(html).toContain('Today, ');
    expect(html).toContain('Loading');
    expect(html).toContain('Overdue: 10 minutes past the start and nobody in the call.');
  });
});
