// Feedback after the call (20270122100000): the SQL file's shape and what it
// carries forward, the patient's card, the API, the report section, and the
// wording rules. Fictional data only.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createTeleconsultApi, RPC, TeleconsultApiError, type FeedbackPayload } from '../public/api';
import { FeedbackDone, FeedbackQuestions, feedbackStartPhase, submitFeedback } from '../public/FeedbackCard';
import {
  FEEDBACK_COMMENT_MAX, FEEDBACK_CONTENT_STATUS, FEEDBACK_INTRO, FEEDBACK_PRIVACY, FEEDBACK_SKIPPED, FEEDBACK_THANKS,
  QUALITY_LABELS, COMMENT_HINT, feedbackErrorText, feedbackProblem, type FeedbackAnswers,
} from '../content/feedback';
import * as feedbackContent from '../content/feedback';
import { HELP_SECTIONS } from '../content/help';
import { FEEDBACK_MIGRATION_FILE, explainTeleconsultError } from '../teleconsultService';
import { reportSections, reportTables, type TeleReport } from '../report/report';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const read = (f: string) => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const SQL = read(join(ROOT, FEEDBACK_MIGRATION_FILE));
const REHEARSAL = read(join(MIG, '20270117100000_teleconsult_rehearsal.sql'));
const REPORT = read(join(MIG, '20270119100000_teleconsult_report.sql'));

function fnBody(text: string, header: string): string {
  const i = text.indexOf(header);
  expect(i, header).toBeGreaterThanOrEqual(0);
  return text.slice(i, text.indexOf('\n$$;', i));
}
/** Every line of the earlier version is still in the new one, except the lines named (which were extended). */
function carries(older: string, newer: string, extended: string[]) {
  const lines = older.split('\n').map(l => l.trimEnd()).filter(l => l.trim() !== '');
  const missing = lines.filter(l => !newer.includes(l) && !extended.some(x => l.includes(x)));
  expect(missing).toEqual([]);
}

describe('the SQL file', () => {
  it('runs after the tidy and visit-summary files and says so', () => {
    expect(SQL).toMatch(/Run 20270120100000_teleconsult_tidy\.sql first/);
    expect(SQL).toMatch(/Run 20270121100000_teleconsult_visit_summary\.sql first/);
    expect(SQL).toContain("IF to_regclass('public.teleconsult_summary_releases') IS NULL THEN");
    expect(SQL).toContain("position('v_inv.visit_kind IS NOT NULL' IN pg_get_functiondef('public.app_teleconsult_reserve(jsonb)'::regprocedure))");
  });
  it('the table: one row per booking, no client access, never changed, deleted only by the deletion run', () => {
    expect(SQL).toContain('booking_id TEXT PRIMARY KEY REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE');
    expect(SQL).toContain('REVOKE ALL ON public.teleconsult_feedback FROM PUBLIC, anon, authenticated;');
    expect(SQL).toContain('ALTER TABLE public.teleconsult_feedback ENABLE ROW LEVEL SECURITY;');
    expect(SQL).toMatch(/BEFORE UPDATE OR DELETE ON public\.teleconsult_feedback/);
    expect(fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_guard()')).toMatch(/TG_OP = 'DELETE' AND public\.app_teleconsult_purging\(\)/);
    expect(SQL).toMatch(/quality BETWEEN 1 AND 5/);
    expect(SQL).toMatch(/char_length\(comment\) BETWEEN 1 AND 500/);
  });
  it('is registered for hospital scoping', () => {
    const scoping = read(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'));
    expect(scoping).toMatch(/\('teleconsult_feedback',\s+'service_only'/);
  });
  it("the patient's two functions: link + PIN gate, definer, fixed search_path, open to the page", () => {
    for (const f of ['app_teleconsult_public_feedback_status(p_token TEXT, p_pin TEXT)', 'app_teleconsult_public_feedback(p_token TEXT, p_pin TEXT, p_payload JSONB)']) {
      const b = fnBody(SQL, `CREATE OR REPLACE FUNCTION public.${f}`);
      expect(b).toMatch(/SECURITY DEFINER/);
      expect(b).toMatch(/SET search_path = public, pg_temp/);
      expect(b).toContain("encode(sha256(convert_to(p_token, 'UTF8')), 'hex')");
      expect(b).toContain('public.app_teleconsult_gate(b, p_pin, c.ip)');
      expect(b).toContain('revoked_at IS NOT NULL');
    }
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_feedback(TEXT, TEXT, JSONB) TO anon, authenticated;');
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_public_feedback_status(TEXT, TEXT) TO anon, authenticated;');
    for (const f of ['app_teleconsult_feedback_state(public.teleconsult_bookings)', 'app_teleconsult_feedback_keep()', 'app_teleconsult_feedback_window()', 'app_teleconsult_feedback_guard()'])
      expect(SQL).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`);
  });
  it('asked once, after signing, never for practice, for 30 days', () => {
    const st = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_state(');
    expect(st).toContain("b.booking_status = 'completed' AND b.is_rehearsal IS NOT TRUE");
    expect(st).toContain('b.signed_at > now() - public.app_teleconsult_feedback_window()');
    expect(fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_window()')).toContain("interval '30 days'");
    const give = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_public_feedback(');
    expect(give).toContain('ON CONFLICT (booking_id) DO NOTHING');
    expect(give).toMatch(/'already'/);
  });
  it('the trail says feedback happened, never what was answered', () => {
    const give = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_public_feedback(');
    expect(give).toContain("CASE WHEN v_skip THEN 'feedback_skipped' ELSE 'feedback_given' END, NULL, c.ip)");
  });
  it('the deletion run carries every earlier step and adds feedback after 1 year', () => {
    const extended = [
      'INSERT INTO public.teleconsult_purge_log (receipt_pictures', 'VALUES (v_pictures',
      "OR v_practice >= public.app_teleconsult_purge_batch('practice');", "'invitations', v_invites, 'practice', v_practice, 'more', v_more);",
    ];
    const newPurge = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge()\n');
    carries(fnBody(REHEARSAL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge()\n'), newPurge, extended);
    carries(fnBody(REHEARSAL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_batch('), fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_batch('), []);
    carries(fnBody(REHEARSAL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_due()'), fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_due()'),
      ["OR l.practice >= public.app_teleconsult_purge_batch('practice'))) THEN"]);
    for (const step of ["keep('receipt_picture')", "keep('transcript')", "keep('unfinished')", "keep('alert')", "purge_batch('invitation')", "keep('practice')"])
      expect(newPurge).toContain(step);
    expect(newPurge).toContain('WHERE f.created_at < now() - public.app_teleconsult_feedback_keep()');
    expect(newPurge).toContain("LIMIT public.app_teleconsult_purge_batch('feedback'));");
    expect(newPurge).toContain("OR v_feedback >= public.app_teleconsult_purge_batch('feedback');");
    expect(fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_purge_due()')).toContain("OR l.feedback >= public.app_teleconsult_purge_batch('feedback'))) THEN");
    expect(fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_feedback_keep()')).toContain("interval '1 year'");
    // app_teleconsult_keep belongs to the rehearsal file; this file must not change it.
    expect(SQL).not.toContain('CREATE OR REPLACE FUNCTION public.app_teleconsult_keep(');
    expect(SQL).toContain('ALTER TABLE public.teleconsult_purge_log ADD COLUMN IF NOT EXISTS feedback INTEGER NOT NULL DEFAULT 0;');
  });
  it('the report carries every earlier line and adds a feedback section without patient details', () => {
    const newer = fnBody(SQL, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_report(');
    carries(fnBody(REPORT, 'CREATE OR REPLACE FUNCTION public.app_teleconsult_report('), newer, ["'invitations', v_invites"]);
    const fb = newer.slice(newer.indexOf('-- ── Patient feedback'), newer.indexOf('RETURN jsonb_build_object('));
    expect(fb).toContain('bk.is_rehearsal IS NOT TRUE');
    expect(newer.indexOf("app_teleconsult_require('payments', p_hospital)")).toBeLessThan(newer.indexOf('-- ── Patient feedback'));
    const code = fb.split('\n').filter(l => !l.trim().startsWith('--')).join('\n');
    expect(code).not.toMatch(/patient_name|phone|reference|date_of_birth|reason/);
    expect(fb).toContain("jsonb_build_object('day', x.day, 'clinician_name', x.clinician_name, 'comment', x.comment)");
    expect(newer).toContain("'feedback', v_feedback");
    expect(SQL).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_report(TEXT, DATE, DATE, TEXT) TO authenticated;');
  });
  it('every function fixes its search_path; no extensions, no dropped tables', () => {
    for (const f of SQL.split('CREATE OR REPLACE FUNCTION ').slice(1)) expect(f.split('AS $$')[0]).toMatch(/SET search_path = public, pg_temp/);
    expect(SQL).not.toMatch(/CREATE EXTENSION|\bDROP TABLE\b|\bTRUNCATE\b/i);
  });
  it('a missing function names this file', () => {
    expect(FEEDBACK_MIGRATION_FILE).toBe('supabase/migrations/20270122100000_teleconsult_feedback.sql');
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_public_feedback_status' });
    expect(e.message).toContain(FEEDBACK_MIGRATION_FILE);
    const r = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_report' });
    expect(r.message).toContain('20270119100000_teleconsult_report.sql');
  });
});

describe('the wording (DRAFT)', () => {
  it('is marked DRAFT and never names a company or AI', () => {
    expect(FEEDBACK_CONTENT_STATUS).toMatch(/DRAFT/);
    const all = Object.values(feedbackContent).filter(v => typeof v === 'string' || Array.isArray(v)).map(v => JSON.stringify(v)).join(' ');
    expect(all).not.toMatch(/claude|anthropic|deepgram|livekit|\bAI\b|openai/i);
  });
  it('tells the patient not to ask medical questions here, and how long answers are kept', () => {
    expect(COMMENT_HINT).toMatch(/medical questions/);
    expect(COMMENT_HINT).toMatch(/call the clinic/);
    expect(COMMENT_HINT).toMatch(/112/);
    expect(FEEDBACK_PRIVACY).toMatch(/1 year/);
    expect(FEEDBACK_INTRO).toMatch(/without your name or phone number/);
  });
  it('the help page says the same about keeping answers', () => {
    expect(JSON.stringify(HELP_SECTIONS)).toMatch(/three short questions after your consultation.*deleted 1 year after you send them/);
  });
  it('checks the answers before sending', () => {
    const ok: FeedbackAnswers = { quality: 4, dealtWith: 'yes', useAgain: 'maybe', comment: '' };
    expect(feedbackProblem(ok)).toBeNull();
    expect(feedbackProblem({ ...ok, quality: null })).toMatch(/video and sound/);
    expect(feedbackProblem({ ...ok, quality: 6 })).toMatch(/video and sound/);
    expect(feedbackProblem({ ...ok, dealtWith: null })).toMatch(/dealt with/);
    expect(feedbackProblem({ ...ok, useAgain: null })).toMatch(/again/);
    expect(feedbackProblem({ ...ok, comment: 'x'.repeat(FEEDBACK_COMMENT_MAX) })).toBeNull();
    expect(feedbackProblem({ ...ok, comment: `  ${'x'.repeat(FEEDBACK_COMMENT_MAX)}  ` })).toBeNull();
    expect(feedbackProblem({ ...ok, comment: 'x'.repeat(FEEDBACK_COMMENT_MAX + 1) })).toMatch(/500/);
  });
  it("the server's refusals in words", () => {
    expect(feedbackErrorText('already')).toMatch(/already been sent/);
    expect(feedbackErrorText('bad_payload', 'comment')).toMatch(/500/);
    expect(feedbackErrorText('wrong_pin')).toMatch(/PIN/);
    expect(feedbackErrorText('something')).toMatch(/could not be sent/);
  });
});

const answers: FeedbackAnswers = { quality: 5, dealtWith: 'partly', useAgain: 'yes', comment: '  Clear and kind.  ' };

describe("the patient's card", () => {
  it('asks only when the server says it is due; any failure hides it', async () => {
    const s = (r: unknown) => ({ feedbackStatus: vi.fn(async () => r) }) as never;
    expect(await feedbackStartPhase(s({ ok: true, state: 'due' }), 't', '2580')).toBe('asking');
    for (const st of ['given', 'skipped', 'not_offered']) expect(await feedbackStartPhase(s({ ok: true, state: st }), 't', '2580')).toBe('hidden');
    expect(await feedbackStartPhase(s({ ok: false, error: 'wrong_pin' }), 't', '2580')).toBe('hidden');
    expect(await feedbackStartPhase({ feedbackStatus: vi.fn(async () => { throw new TeleconsultApiError('404', false); }) } as never, 't', '2580')).toBe('hidden');
    // An older page object without the function (or a server without the file): hidden, never a crash.
    expect(await feedbackStartPhase({} as never, 't', '2580')).toBe('hidden');
  });
  it('sends the answers with the comment trimmed, or no comment when empty', async () => {
    const sent: FeedbackPayload[] = [];
    const api = { sendFeedback: vi.fn(async (_t: string, _p: string, b: FeedbackPayload) => { sent.push(b); return { ok: true as const, state: 'given' as const }; }) };
    expect(await submitFeedback(api, 't', '2580', answers, false)).toEqual({ phase: 'thanks' });
    expect(sent[0]).toEqual({ quality: 5, dealtWith: 'partly', useAgain: 'yes', comment: 'Clear and kind.' });
    await submitFeedback(api, 't', '2580', { ...answers, comment: '   ' }, false);
    expect(sent[1]).toEqual({ quality: 5, dealtWith: 'partly', useAgain: 'yes' });
    expect(api.sendFeedback).toHaveBeenCalledWith('t', '2580', expect.anything());
  });
  it('a skip sends only the skip', async () => {
    const api = { sendFeedback: vi.fn(async () => ({ ok: true as const, state: 'skipped' as const })) };
    expect(await submitFeedback(api, 't', '2580', { quality: null, dealtWith: null, useAgain: null, comment: 'ignored' }, true)).toEqual({ phase: 'skipped' });
    expect(api.sendFeedback).toHaveBeenCalledWith('t', '2580', { skip: true });
  });
  it('missing answers are explained without calling the server', async () => {
    const api = { sendFeedback: vi.fn() };
    const r = await submitFeedback(api as never, 't', '2580', { ...answers, dealtWith: null }, false);
    expect(r).toEqual({ problem: expect.stringMatching(/dealt with/) });
    expect(api.sendFeedback).not.toHaveBeenCalled();
  });
  it('already sent reads as thanks; no longer offered hides it; other refusals and no connection are explained', async () => {
    const reply = (r: unknown) => ({ sendFeedback: vi.fn(async () => r) }) as never;
    expect(await submitFeedback(reply({ ok: false, error: 'already' }), 't', '2580', answers, false)).toEqual({ phase: 'thanks' });
    expect(await submitFeedback(reply({ ok: false, error: 'not_offered' }), 't', '2580', answers, false)).toEqual({ phase: 'hidden' });
    expect(await submitFeedback(reply({ ok: false, error: 'bad_payload', detail: 'comment' }), 't', '2580', answers, false)).toEqual({ problem: expect.stringMatching(/500/) });
    const offline = { sendFeedback: vi.fn(async () => { throw new TeleconsultApiError('No connection. Try again.', true); }) };
    expect(await submitFeedback(offline as never, 't', '2580', answers, false)).toEqual({ problem: 'No connection. Try again.' });
  });
  it('the questions: three groups with legends, five quality choices, the hint, the keeping period, send and skip', () => {
    const html = renderToStaticMarkup(<FeedbackQuestions answers={{ quality: null, dealtWith: null, useAgain: null, comment: '' }}
      onChange={() => undefined} problem="" busy={false} onSend={() => undefined} onSkip={() => undefined} />);
    expect(html.match(/<fieldset/g)?.length).toBe(3);
    expect(html.match(/<legend/g)?.length).toBe(3);
    expect(html.match(/type="radio"/g)?.length).toBe(5 + 3 + 3);
    for (const l of QUALITY_LABELS) expect(html).toContain(l);
    expect(html).toContain('500 characters left');
    expect(html).toContain('medical questions');
    expect(html).toContain('1 year');
    expect(html).toContain('data-testid="tc-feedback-send"');
    expect(html).toContain('data-testid="tc-feedback-skip"');
    expect(html).toMatch(/<textarea[^>]*aria-describedby="[^"]+"/);
    expect(html).not.toContain('role="alert"');
  });
  it('shows a problem as an alert, counts characters over the limit, and disables the buttons while sending', () => {
    const html = renderToStaticMarkup(<FeedbackQuestions answers={{ ...answers, comment: 'x'.repeat(503) }}
      onChange={() => undefined} problem="Say whether your problem was dealt with." busy onSend={() => undefined} onSkip={() => undefined} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('3 characters too many');
    expect(html.match(/disabled=""/g)?.length).toBe(2);
    expect(html).toMatch(/<input[^>]*(checked=""[^>]*value="5"|value="5"[^>]*checked="")/);
  });
  it('thanks and skipped messages', () => {
    expect(renderToStaticMarkup(<FeedbackDone phase="thanks" />)).toContain(FEEDBACK_THANKS);
    expect(renderToStaticMarkup(<FeedbackDone phase="skipped" />)).toContain(FEEDBACK_SKIPPED);
  });
  it('the visit page shows it only for a completed, real booking', () => {
    const src = read(join(ROOT, 'src/domains/teleconsult/public/VisitApp.tsx'));
    expect(src).toContain("{token && view.booking_status === 'completed' && !view.practice && <FeedbackCard api={api} token={token} pin={pin} />}");
  });
});

describe('the API', () => {
  it('calls the two functions with the link, the PIN and the answers', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchImpl = vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ ok: true, state: 'due' }), { status: 200 });
    });
    const api = createTeleconsultApi({ url: 'https://fake-project.supabase.test', anonKey: 'anon-test', fetchImpl: fetchImpl as never });
    await api.feedbackStatus('t'.repeat(64), '2580');
    await api.sendFeedback('t'.repeat(64), '2580', { skip: true });
    expect(RPC.feedbackStatus).toBe('app_teleconsult_public_feedback_status');
    expect(RPC.feedback).toBe('app_teleconsult_public_feedback');
    expect(calls[0]).toEqual({ url: 'https://fake-project.supabase.test/rest/v1/rpc/app_teleconsult_public_feedback_status', body: { p_token: 't'.repeat(64), p_pin: '2580' } });
    expect(calls[1]).toEqual({ url: 'https://fake-project.supabase.test/rest/v1/rpc/app_teleconsult_public_feedback', body: { p_token: 't'.repeat(64), p_pin: '2580', p_payload: { skip: true } } });
  });
});

const baseReport = (): TeleReport => ({
  ok: true, hospital_id: 'h1', from: '2026-11-01', to: '2026-11-30', clinician_id: null, generated_at: '2026-12-01T09:00:00Z',
  bookings: { made: 3, appointments: 3, completed: 2, upcoming: 0, cancelled_patient: 0, cancelled_staff: 0, no_show_patient: 0, no_show_clinician: 0, expired: 1, technical_failure: 0, rescheduled: 0 },
  payments: { paid: 2, waived: 0, unpaid: 1, part_paid: 0, receipt_waiting: 0, refund_due: 0, refunded: 0 },
  money: { received: 30000, received_for_refund: 0, refunds_paid: 0, net: 30000, by_clinician: [], by_week: [], by_month: [], refunds_owed: [], refunds_owed_total: 0 },
  receipts: { sent: 2, decided: 2, accepted: 2, rejected: 0, waiting: 0, average_minutes: 30, slowest_minutes: 40, over_2h: 0, over_24h: 0, oldest_waiting_minutes: null },
  calls: { started: 2, timed: 2, average_minutes: 18, video: 2, audio: 0, phone: 0, emergency_panel: 0, in_person_review: 0 },
  invitations: null,
});

describe('the report (screen and PDF share these rows)', () => {
  it('no feedback section or comments table before the feedback file', () => {
    expect(reportSections(baseReport()).map(s => s.id)).not.toContain('feedback');
    expect(reportTables(baseReport()).map(t => t.id)).not.toContain('comments');
  });
  it('the feedback section: counts, the average to one decimal, and the comments by date and doctor', () => {
    const r: TeleReport = { ...baseReport(), feedback: {
      answered: 3, skipped: 1, quality_average: '4.333', quality_low: 1, dealt_yes: 2, dealt_partly: 1, dealt_no: 0, again_yes: 2, again_maybe: 0, again_no: 1,
      comments: [{ day: '2026-11-20', clinician_name: 'Dr Test One', comment: 'The sound dropped twice.' }],
    } };
    const s = reportSections(r).find(x => x.id === 'feedback')!;
    expect(s.rows).toEqual([
      ['Answered', '3'], ['Said no thanks', '1'], ['Video and sound, average (1 to 5)', '4.3'], ['Video and sound poor or very poor', '1'],
      ['Problem dealt with: yes / partly / no', '2 / 1 / 0'], ['Would use video again: yes / maybe / no', '2 / 0 / 1'],
    ]);
    const t = reportTables(r).find(x => x.id === 'comments')!;
    expect(t.head).toEqual(['Date', 'Clinician', 'Comment']);
    expect(t.rows).toEqual([['20 Nov 2026', 'Dr Test One', 'The sound dropped twice.']]);
  });
  it('no answers: a dash for the average and an empty comments table that says so', () => {
    const r: TeleReport = { ...baseReport(), feedback: {
      answered: 0, skipped: 0, quality_average: null, quality_low: 0, dealt_yes: 0, dealt_partly: 0, dealt_no: 0, again_yes: 0, again_maybe: 0, again_no: 0, comments: [],
    } };
    expect(reportSections(r).find(x => x.id === 'feedback')!.rows[2]).toEqual(['Video and sound, average (1 to 5)', '-']);
    const t = reportTables(r).find(x => x.id === 'comments')!;
    expect(t.rows).toEqual([]);
    expect(t.empty).toBe('No comments in this period.');
  });
});
