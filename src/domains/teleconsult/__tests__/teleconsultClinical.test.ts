/**
 * Phase 4, the clinical side: recording for the notes (only with the patient's
 * yes; the sound is never stored), the note, signing, the summary, outcomes,
 * and prescribing from a teleconsultation. The SQL runs against a real
 * Postgres before release. Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
// @ts-expect-error -- plain JS serverless function
import { handleTranscribe, MAX_AUDIO_BYTES } from '../../../../api/teleconsult-transcribe.js';
// @ts-expect-error -- plain JS helper
import { deepgramKey, listenUrl, transcribe, utterancesFrom, DEEPGRAM_MODEL } from '../../../../api/_lib/deepgram.js';
import { CallRecorder, MIN_SLICE_SECONDS, pickMime, type RecorderEnv, type Slice } from '../notes/callRecorder';
import { RETRY_DELAYS_MS, TranscribeQueue, transcribeProblemText, type TranscribeResult } from '../notes/transcribeQueue';
import { buildEncounter, emptyNote, noteFromDraft, signProblems, summaryFromNote, transcriptText, type TeleNote } from '../notes/noteModel';
import { buildDraftPrompt, DRAFT_SYSTEM_PROMPT, mergeDraft, nameParts, parseDraftAnswer } from '../notes/draftFromConversation';
import { controlledInPrescription, isControlledMedicine, teleconsultControlledRefusal, teleconsultPharmacyLink } from '../notes/controlledDrugs';
import { clinicalRefusal } from '../teleconsultService';
import { RECORDING_CONSENT_PARAGRAPHS, RECORDING_CONSENT_VERSION } from '../video/RecordingChoice';
import { ENCOUNTER_TYPES } from '../../clinical/data/encounterTypes';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, 'supabase/migrations/20270111100000_teleconsult_clinical.sql'), 'utf8');
const KEY = 'dg-test-key-0123456789abcdef';
const ENV = { DEEPGRAM_API_KEY: KEY, SUPABASE_URL: 'https://x.supabase.invalid', SUPABASE_ANON_KEY: 'anon' };
const AUDIO = Buffer.from('fake-webm-bytes-for-tests').toString('base64');
const body = (o: Record<string, unknown> = {}) => ({ bookingId: 'bk-1', seq: 0, seconds: 60, mime: 'audio/webm;codecs=opus', audio: AUDIO, ...o });
const dgAnswer = {
  results: {
    channels: [{ alternatives: [{ transcript: 'How is the wound?' }] }, { alternatives: [{ transcript: 'Better, less pain.' }] }],
    // Deepgram groups multichannel utterances by channel: the patient's (channel 1) come after.
    utterances: [
      { channel: 0, start: 0.4, end: 1.9, transcript: 'How is the wound?' },
      { channel: 0, start: 8.1, end: 9.0, transcript: 'Any fever?' },
      { channel: 1, start: 2.5, end: 4.0, transcript: 'Better, less pain.' },
      { channel: 2, start: 3, end: 4, transcript: 'ignored: no such person' },
      { channel: 1, start: 9.5, end: 10, transcript: '   ' },
    ],
  },
};
const okFetch = (json: unknown = dgAnswer, status = 200) => vi.fn(async () => new Response(JSON.stringify(json), { status }));
function fakeDb(recOk: unknown = { ok: true }, add: unknown = { ok: true, added: true }, errors: Record<string, unknown> = {}) {
  return {
    rpc: vi.fn(async (fn: string) => {
      if (errors[fn]) return { data: null, error: errors[fn] };
      return { data: fn === 'app_teleconsult_recording_ok' ? recOk : add, error: null };
    }),
  };
}

describe('the clinical migration', () => {
  it('stores text only: no column or table can hold sound', () => {
    expect(SQL).not.toMatch(/\b(audio|sound_data|recording_url|bytea)\b[^\n]*(TEXT|BYTEA|JSONB)/i);
    expect(SQL).toMatch(/CREATE TABLE IF NOT EXISTS public\.teleconsult_transcript_parts/);
    expect(SQL).toMatch(/utterances JSONB NOT NULL/);
  });
  it('nobody reads the transcript table directly; it is never changed or deleted', () => {
    expect(SQL).toMatch(/REVOKE ALL ON public\.teleconsult_transcript_parts FROM PUBLIC, anon, authenticated;/);
    expect(SQL).not.toMatch(/GRANT [^;]*ON public\.teleconsult_transcript_parts TO [^;]*authenticated/);
    expect(SQL).toMatch(/BEFORE UPDATE OR DELETE ON public\.teleconsult_transcript_parts/);
  });
  it('anon may only answer the recording question and read the released summary', () => {
    const anonFns = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anonFns).toEqual(['app_teleconsult_patient_recording', 'app_teleconsult_patient_summary']);
  });
  it('the draft, the summary text and the transcript are not in the staff column grant', () => {
    const grant = /GRANT SELECT \(([^)]*)\)\s+ON public\.teleconsult_bookings TO authenticated/.exec(SQL)?.[1] ?? '';
    expect(grant).toMatch(/signed_at/);
    expect(grant).not.toMatch(/note_draft|summary_text|transcript/);
  });
  it('sound may be turned into text only with a yes, in a call, not by phone, before signing', () => {
    const f = /app_teleconsult_recording_refusal[\s\S]*?\$\$;/.exec(SQL)?.[0] ?? '';
    expect(f).toMatch(/recording_consent IS NOT TRUE THEN 'no_consent'/);
    expect(f).toMatch(/signed_at IS NOT NULL THEN 'signed'/);
    expect(f).toMatch(/'phone' THEN 'phone'/);
    expect(f).toMatch(/ended_at > now\(\) - interval '10 minutes'/);
  });
  it('every SECURITY DEFINER function pins its search_path', () => {
    const fns = SQL.split(/CREATE OR REPLACE FUNCTION/).slice(1).filter(f => /SECURITY DEFINER/.test(f.split('$$')[0]));
    expect(fns.length).toBeGreaterThan(8);
    for (const f of fns) expect(f.split('$$')[0]).toMatch(/SET search_path = public, pg_temp/);
  });
  it('replaces no function of the earlier files (re-running them is safe)', () => {
    for (const fn of ['app_teleconsult_bookings_guard', 'app_teleconsult_patient_view', 'app_teleconsult_patient_join', 'app_teleconsult_staff_call_state', 'app_teleconsult_visit']) {
      expect(SQL).not.toMatch(new RegExp(`CREATE OR REPLACE FUNCTION public\\.${fn}\\(`));
    }
  });
  it('a booking is completed only by signing its note', () => {
    expect(SQL).toMatch(/A teleconsultation is completed by signing its note/);
  });
});

describe('Deepgram', () => {
  it('the medical model, two labelled channels, and model improvement switched off', () => {
    const u = new URL(listenUrl());
    expect(u.origin + u.pathname).toBe('https://api.deepgram.com/v1/listen');
    expect(u.searchParams.get('model')).toBe(DEEPGRAM_MODEL);
    expect(DEEPGRAM_MODEL).toBe('nova-3-medical');
    expect(u.searchParams.get('multichannel')).toBe('true');
    expect(u.searchParams.get('utterances')).toBe('true');
    // Without this Deepgram keeps the sound to train its models.
    expect(u.searchParams.get('mip_opt_out')).toBe('true');
  });
  it('the key is a server variable, never VITE_', () => {
    expect(deepgramKey({ DEEPGRAM_API_KEY: KEY })).toBe(KEY);
    expect(deepgramKey({ VITE_DEEPGRAM_API_KEY: KEY })).toBeNull();
    expect(deepgramKey({ DEEPGRAM_API_KEY: 'short' })).toBeNull();
  });
  it('channel 0 is the clinician, 1 the patient, in time order; blanks and strangers dropped', () => {
    expect(utterancesFrom(dgAnswer)).toEqual([
      { who: 'clinician', start: 0.4, text: 'How is the wound?' },
      { who: 'patient', start: 2.5, text: 'Better, less pain.' },
      { who: 'clinician', start: 8.1, text: 'Any fever?' },
    ]);
  });
  it('without utterances, one line per channel', () => {
    expect(utterancesFrom({ results: { channels: dgAnswer.results.channels } }).map((l: { who: string }) => l.who)).toEqual(['clinician', 'patient']);
  });
  it('sends the key as a Token header and the bytes as they are', async () => {
    const f = okFetch();
    await transcribe(KEY, Buffer.from('abc'), 'audio/webm', { fetch: f });
    const [, init] = (f.mock.calls[0] as unknown) as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`);
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('audio/webm');
  });
  it('names its failures', async () => {
    await expect(transcribe(KEY, Buffer.from('a'), 'audio/webm', { fetch: okFetch({}, 401) })).rejects.toMatchObject({ kind: 'key' });
    await expect(transcribe(KEY, Buffer.from('a'), 'audio/webm', { fetch: okFetch({}, 429) })).rejects.toMatchObject({ kind: 'busy' });
    await expect(transcribe(KEY, Buffer.from('a'), 'audio/webm', { fetch: okFetch({}, 500) })).rejects.toMatchObject({ kind: 'provider' });
    const hang = vi.fn((_u: string, init: RequestInit) => new Promise((_r, rej) => init.signal?.addEventListener('abort', () => rej(Object.assign(new Error('x'), { name: 'AbortError' })))));
    await expect(transcribe(KEY, Buffer.from('a'), 'audio/webm', { fetch: hang, timeoutMs: 10 })).rejects.toMatchObject({ kind: 'timeout' });
  });
});

describe('POST /api/teleconsult-transcribe', () => {
  it('checks the request before anything else', async () => {
    const f = okFetch();
    for (const bad of [body({ bookingId: '' }), body({ seq: -1 }), body({ seq: 1.5 }), body({ seconds: 5000 }), body({ mime: 'video/webm' }), body({ audio: 'not base64!' }), body({ audio: '' })]) {
      const r = await handleTranscribe(bad, { bearer: 't' }, { env: ENV, caller: () => fakeDb(), fetch: f });
      expect(r.status).toBe(400);
    }
    expect(f).not.toHaveBeenCalled();
  });
  it('needs a sign-in, and says when the transcription key is missing', async () => {
    expect((await handleTranscribe(body(), {}, { env: ENV, caller: () => fakeDb() })).status).toBe(401);
    const r = await handleTranscribe(body(), { bearer: 't' }, { env: { ...ENV, DEEPGRAM_API_KEY: '' }, caller: () => fakeDb() });
    expect(r.status).toBe(503);
    expect(r.json.error).toBe('transcription_not_configured');
  });
  it('THE RULE: without the database\'s yes, no sound leaves the server', async () => {
    for (const refusal of ['no_consent', 'phone', 'signed', 'not_in_call']) {
      const f = okFetch();
      const d = fakeDb({ ok: false, error: refusal });
      const r = await handleTranscribe(body(), { bearer: 't' }, { env: ENV, caller: () => d, fetch: f });
      expect(r.json).toEqual({ ok: false, error: refusal });
      expect(f).not.toHaveBeenCalled();
      expect(d.rpc).toHaveBeenCalledTimes(1);
    }
  });
  it('acts as the caller: their sign-in, not a server key', async () => {
    const caller = vi.fn(() => fakeDb());
    await handleTranscribe(body(), { bearer: 'their-token' }, { env: ENV, caller, fetch: okFetch() });
    expect(caller).toHaveBeenCalledWith('their-token');
  });
  it('with a yes: the lines are stored and returned', async () => {
    const d = fakeDb();
    const r = await handleTranscribe(body({ seq: 3, seconds: 59.987 }), { bearer: 't' }, { env: ENV, caller: () => d, fetch: okFetch() });
    expect(r.status).toBe(200);
    expect(r.json.ok).toBe(true);
    expect(r.json.lines).toHaveLength(3);
    const add = d.rpc.mock.calls.find(c => c[0] === 'app_teleconsult_transcript_add') as unknown as [string, Record<string, unknown>];
    expect(add[1]).toMatchObject({ p_booking: 'bk-1', p_seq: 3, p_seconds: 59.99 });
    expect((add[1].p_utterances as unknown[]).length).toBe(3);
  });
  it('a transcription failure is reported and nothing is stored', async () => {
    const d = fakeDb();
    const r = await handleTranscribe(body(), { bearer: 't' }, { env: ENV, caller: () => d, fetch: okFetch({}, 429) });
    expect(r.json.error).toBe('transcribe_busy');
    expect(d.rpc.mock.calls.map(c => c[0])).toEqual(['app_teleconsult_recording_ok']);
  });
  it('database refusals and expired sign-ins', async () => {
    let r = await handleTranscribe(body(), { bearer: 't' }, { env: ENV, caller: () => fakeDb(null, null, { app_teleconsult_recording_ok: { code: '42501', message: 'Only Dr X can hold this video consultation.' } }), fetch: okFetch() });
    expect(r.status).toBe(403);
    r = await handleTranscribe(body(), { bearer: 't' }, { env: ENV, caller: () => fakeDb(null, null, { app_teleconsult_recording_ok: { message: 'JWT expired' } }), fetch: okFetch() });
    expect(r.status).toBe(401);
    r = await handleTranscribe(body(), { bearer: 't' }, { env: ENV, caller: () => fakeDb(null, null, { app_teleconsult_recording_ok: { message: 'Could not find the function public.app_teleconsult_recording_ok' } }), fetch: okFetch() });
    expect(r.json.error).toBe('not_installed');
  });
  it('a minute of recorder sound fits well inside the limit', () => {
    expect(48_000 / 8 * 60).toBeLessThan(MAX_AUDIO_BYTES / 3);
  });
  it('the server never writes the sound anywhere', () => {
    for (const f of ['api/teleconsult-transcribe.js', 'api/_lib/deepgram.js']) {
      const s = readFileSync(join(ROOT, f), 'utf8');
      expect(s, f).not.toMatch(/from 'node:fs'|require\('fs'\)|writeFile|storage\.from|console\.(log|info|warn|error)\([^)]*(audio|bytes|lines)/);
    }
  });
});

// ── The recorder, with a fake browser ───────────────────────────────────────
function fakeEnv() {
  const recorders: FakeRecorder[] = [];
  const connects: Array<{ ch: number; id: string }> = [];
  let now = 0;
  class FakeRecorder {
    static isTypeSupported = (t: string) => t.startsWith('audio/webm');
    state: 'inactive' | 'recording' = 'inactive';
    ondataavailable: ((e: { data: Blob }) => void) | null = null;
    onstop: ((e: Event) => void) | null = null;
    constructor(public stream: unknown, public opts: { mimeType: string; audioBitsPerSecond: number }) { recorders.push(this); }
    start() { this.state = 'recording'; }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['x'.repeat(10)]) }); this.onstop?.(new Event('stop')); }
  }
  class FakeContext {
    createChannelMerger() { return { connect: () => undefined }; }
    createMediaStreamDestination() { return { stream: {}, channelCount: 0 }; }
    createMediaStreamSource(s: { tracks: Array<{ id: string }> }) { return { connect: (_m: unknown, _o: number, ch: number) => connects.push({ ch, id: s.tracks[0].id }), disconnect: () => undefined }; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  class FakeStream { constructor(public tracks: Array<{ id: string }>) {} }
  const env = { AudioContext: FakeContext, MediaRecorder: FakeRecorder, MediaStream: FakeStream, now: () => now } as unknown as RecorderEnv;
  return { env, recorders, connects, tick: (ms: number) => { now += ms; } };
}

describe('the notes recorder', () => {
  it('picks the format the browser makes', () => {
    expect(pickMime(t => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMime(t => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickMime(() => false)).toBeNull();
  });
  it('clinician on channel 0, patient on channel 1; one complete file per minute; the last piece on stop', async () => {
    vi.useFakeTimers();
    try {
      const f = fakeEnv();
      const slices: Slice[] = [];
      const tracks = { local: { id: 'mine', readyState: 'live' }, remote: { id: 'theirs', readyState: 'live' } } as unknown as { local: MediaStreamTrack; remote: MediaStreamTrack };
      const r = new CallRecorder(() => tracks, s => slices.push(s), f.env, { firstSeq: 4, sliceMs: 60_000 });
      expect(r.start()).toBe(true);
      expect(f.connects).toEqual([{ ch: 0, id: 'mine' }, { ch: 1, id: 'theirs' }]);
      expect(f.recorders[0].opts).toEqual({ mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 48_000 });
      f.tick(60_000); vi.advanceTimersByTime(60_000);
      expect(slices.map(s => [s.seq, s.seconds, s.mime])).toEqual([[4, 60, 'audio/webm']]);
      expect(f.recorders).toHaveLength(2);
      f.tick(20_000);
      await r.stop();
      expect(slices.map(s => [s.seq, s.seconds])).toEqual([[4, 60], [5, 20]]);
      expect(r.nextSeq).toBe(6);
      f.tick(60_000); vi.advanceTimersByTime(120_000);
      expect(slices).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });
  it('follows a new microphone (the patient rejoining) and drops a last moment too short to send', async () => {
    vi.useFakeTimers();
    try {
      const f = fakeEnv();
      const slices: Slice[] = [];
      let remote: { id: string; readyState: string } | null = null;
      const r = new CallRecorder(() => ({ local: { id: 'mine', readyState: 'live' } as unknown as MediaStreamTrack, remote: remote as unknown as MediaStreamTrack }), s => slices.push(s), f.env);
      r.start();
      expect(f.connects).toEqual([{ ch: 0, id: 'mine' }]);
      remote = { id: 'theirs-2', readyState: 'live' };
      vi.advanceTimersByTime(2_000);
      expect(f.connects).toContainEqual({ ch: 1, id: 'theirs-2' });
      f.tick((MIN_SLICE_SECONDS - 0.5) * 1000);
      await r.stop();
      expect(slices).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });
  it('says no when the browser cannot record', () => {
    const f = fakeEnv();
    (f.env.MediaRecorder as unknown as { isTypeSupported: () => boolean }).isTypeSupported = () => false;
    expect(new CallRecorder(() => ({ local: null, remote: null }), () => undefined, f.env).start()).toBe(false);
  });
});

describe('sending the minutes', () => {
  const slice = (seq: number): Slice => ({ seq, seconds: 60, blob: new Blob(['x']), mime: 'audio/webm' });
  const noWait = () => Promise.resolve();
  it('in order, one at a time, with the lines handed on', async () => {
    const order: number[] = [];
    const lines: string[] = [];
    const q = new TranscribeQueue('bk', async (_b, s) => { order.push(s.seq); return { ok: true, added: true, lines: [{ who: 'patient', start: 0, text: `m${s.seq}` }] }; },
      (_st, l) => { if (l) lines.push(...l.map(x => x.text)); }, noWait);
    q.push(slice(0)); q.push(slice(1)); q.push(slice(2));
    await q.drain();
    expect(order).toEqual([0, 1, 2]);
    expect(lines).toEqual(['m0', 'm1', 'm2']);
    expect(q.state).toMatchObject({ sent: 3, lost: 0, waiting: 0 });
  });
  it('tries a passing failure again, then gives up', async () => {
    let n = 0;
    const q = new TranscribeQueue('bk', async () => { n++; return { ok: false, error: 'transcribe_busy' }; }, () => undefined, noWait);
    q.push(slice(0));
    await q.drain();
    expect(n).toBe(RETRY_DELAYS_MS.length + 1);
    expect(q.state).toMatchObject({ sent: 0, lost: 1 });
  });
  it('a refusal (no consent) is not tried again', async () => {
    const send = vi.fn(async (): Promise<TranscribeResult> => ({ ok: false, error: 'no_consent' }));
    const q = new TranscribeQueue('bk', send, () => undefined, noWait);
    q.push(slice(0));
    await q.drain();
    expect(send).toHaveBeenCalledTimes(1);
    expect(transcribeProblemText(q.state.lastError!)).toMatch(/not agreed/);
  });
  it('withdrawal drops what is waiting, unsent', async () => {
    let release: () => void = () => undefined;
    const send = vi.fn(() => new Promise<TranscribeResult>(r => { release = () => r({ ok: true, added: true, lines: [] }); }));
    const q = new TranscribeQueue('bk', send, () => undefined, noWait);
    q.push(slice(0)); q.push(slice(1)); q.push(slice(2));
    await Promise.resolve();
    q.clear();
    release();
    await q.drain();
    expect(send).toHaveBeenCalledTimes(1);
    expect(q.state).toMatchObject({ sent: 1, lost: 2 });
  });
});

// ── The note ────────────────────────────────────────────────────────────────
const note = (o: Partial<TeleNote> = {}): TeleNote => ({
  ...emptyNote('enc-test-0001'),
  chiefComplaint: 'Leg ulcer review',
  assessment: 'Healing well',
  plan: 'Continue dressings twice weekly',
  diagnoses: [{ description: 'Venous leg ulcer', type: 'primary', code: 'I83.0' }, { description: 'Cellulitis', type: 'differential' }],
  examination: 'Wound bed pink on camera',
  safetyNet: 'Fever or spreading redness',
  followUp: '2 weeks',
  // Phase 5: the pre-call safety checks, saved (a note cannot be signed without them).
  safety: { location: 'Test Street, near the test school', callback: '08030000000', privatePlace: 'yes', present: 'nobody', consentConfirmed: true, at: '2027-01-05T09:01:00Z' },
  ...o,
});
const ctx = { patientId: 'p-1', hospitalId: 'h-1', clinicianId: 'u-doc', reference: 'TC-ABC234', callMode: 'video' as const, startedAt: new Date('2027-01-05T09:00:00Z'), endedAt: new Date('2027-01-05T09:20:00Z'), recorded: true, identityCheckedBy: 'Dr Test Doctor', now: new Date('2027-01-05T09:30:00Z') };

describe('the note', () => {
  it('becomes a completed telemedicine encounter with the chosen id', () => {
    const e = buildEncounter(note(), ctx);
    expect(e).toMatchObject({ id: 'enc-test-0001', type: 'telemedicine', status: 'completed', patientId: 'p-1', hospitalId: 'h-1', attendingClinician: 'u-doc', chiefComplaint: 'Leg ulcer review' });
    expect(e.physicalExamination?.additionalFindings).toBe('Seen on the call: Wound bed pink on camera');
    expect(e.treatmentPlan).toBe('Continue dressings twice weekly\n\nFollow-up: 2 weeks');
    expect(e.diagnosis).toEqual([
      { id: 'enc-test-0001-dx-1', description: 'Venous leg ulcer', icdCode: 'I83.0', code: 'I83.0', type: 'primary', status: 'confirmed' },
      { id: 'enc-test-0001-dx-2', description: 'Cellulitis', type: 'differential', status: 'suspected' },
    ]);
    expect(e.notes).toMatch(/Teleconsultation \(video\), booking TC-ABC234\. No hands-on examination\./);
    expect(e.notes).toMatch(/agreed to recording/);
    expect(e.notes).toMatch(/Assessment: Healing well/);
    expect(e.pastMedicalHistory).toBeUndefined();
  });
  it('says when it was not recorded', () => {
    expect(buildEncounter(note(), { ...ctx, recorded: false }).notes).toMatch(/Not recorded\./);
  });
  it('the telemedicine type is in the one list of encounter types', () => {
    expect(ENCOUNTER_TYPES.find(t => t.id === 'telemedicine')?.shortLabel).toBe('Teleconsult');
  });
  it('a saved draft is checked field by field', () => {
    expect(noteFromDraft(null)).toBeNull();
    expect(noteFromDraft({ encounterId: 'x' })).toBeNull();
    const n = noteFromDraft({ encounterId: 'enc-test-0001', chiefComplaint: 'a'.repeat(9000), plan: 42, diagnoses: [{ description: 'X', type: 'nonsense' }, { nope: 1 }], evil: '<script>' })!;
    expect(n.chiefComplaint).toHaveLength(4000);
    expect(n.plan).toBe('');
    expect(n.diagnoses).toEqual([{ description: 'X', type: 'differential' }]);
    expect('evil' in n).toBe(false);
  });
  it('cannot be signed without a complaint, an assessment or diagnosis, and a plan', () => {
    expect(signProblems(note())).toEqual([]);
    // complaint, assessment, plan, and (Phase 5) the safety checks
    expect(signProblems(emptyNote('enc-test-0001'))).toHaveLength(4);
    expect(signProblems(note({ assessment: '' }))).toEqual([]);
    expect(signProblems(note({ assessment: '', diagnoses: [] }))).toHaveLength(1);
  });
  it('the transcript reads with times into the call', () => {
    const t = transcriptText([
      { seq: 1, seconds: 60, utterances: [{ who: 'patient', start: 5, text: 'Yes, it hurts.' }] },
      { seq: 0, seconds: '60.00', utterances: [{ who: 'clinician', start: 1.2, text: 'Does it hurt?' }] },
    ]);
    expect(t).toBe('[00:01] Clinician: Does it hurt?\n[01:05] Patient: Yes, it hurts.');
  });
  it('the patient summary comes from the note, in plain words, with urgent-care advice', () => {
    const s = summaryFromNote(note(), 'Dr Test Doctor');
    expect(s).toMatch(/What we talked about: Leg ulcer review\./);
    expect(s).toMatch(/Your plan:\nContinue dressings/);
    expect(s).toMatch(/Get help urgently[^\n]*Fever or spreading redness/);
    expect(s.length).toBeLessThanOrEqual(6000);
    expect(summaryFromNote(note({ safetyNet: '' }), 'Dr X')).toMatch(/Get help urgently/);
  });
});

describe('filling the note from the conversation', () => {
  const p = { identifiers: ['Ada Test-Obi', null, '08061234567', 'HN-778899'], age: 42, sex: 'female' as const, reason: 'Ada has a sore leg' };
  it('names are taken out whole and in parts; phones and hospital numbers too', () => {
    expect(nameParts(['Ada Test-Obi'])).toEqual(['Ada Test-Obi', 'Test-Obi', 'Ada']);
    const prompt = buildDraftPrompt('[00:01] Clinician: Good morning Ada, is this 08061234567? Your number HN-778899.', p);
    expect(prompt).not.toMatch(/Ada|08061234567|HN-778899/);
    expect(prompt).toMatch(/\[PATIENT\]/);
    expect(prompt).toMatch(/42 years old, female/);
  });
  it('the instructions forbid inventing anything and say there was no examination', () => {
    expect(DRAFT_SYSTEM_PROMPT).toMatch(/Never invent/);
    expect(DRAFT_SYSTEM_PROMPT).toMatch(/no hands-on examination/);
    expect(DRAFT_SYSTEM_PROMPT).toMatch(/If a dose was not said, do not add one/);
  });
  it('a damaged answer is refused; a good one is checked', () => {
    expect(parseDraftAnswer('not json')).toBeNull();
    const a = parseDraftAnswer('```json\n{"chiefComplaint":" Sore leg ","plan":"","diagnoses":[{"description":"Ulcer","type":"primary"}],"gaps":["Allergies not asked", 3],"extra":"x"}\n```')!;
    expect(a.fields).toEqual({ chiefComplaint: 'Sore leg' });
    expect(a.diagnoses).toEqual([{ description: 'Ulcer', type: 'primary' }]);
    expect(a.gaps).toEqual(['Allergies not asked']);
  });
  it('fills only empty sections; what the clinician typed is kept', () => {
    const typed = { ...emptyNote('enc-test-0001'), chiefComplaint: 'Typed by me' };
    const { note: n, kept, filled } = mergeDraft(typed, { fields: { chiefComplaint: 'From the call', plan: 'Dressings' }, diagnoses: [{ description: 'Ulcer', type: 'primary' }], gaps: [] }, 7, '2027-01-05T09:30:00Z');
    expect(n.chiefComplaint).toBe('Typed by me');
    expect(n.plan).toBe('Dressings');
    expect(kept).toEqual(['chiefComplaint']);
    expect(filled).toEqual(['plan']);
    expect(n.diagnoses).toHaveLength(1);
    expect(n.fromConversation).toEqual({ at: '2027-01-05T09:30:00Z', minutes: 7 });
  });
});

describe('prescribing from a teleconsultation', () => {
  it('controlled drugs are recognised by brand or generic name', () => {
    expect(isControlledMedicine('Tramadol')).toBe(true);
    expect(isControlledMedicine('Morphine')).toBe(true);
    expect(isControlledMedicine('Codeine Phosphate', 'Codeine')).toBe(true);
    expect(isControlledMedicine('Paracetamol')).toBe(false);
    expect(isControlledMedicine('Amoxicillin')).toBe(false);
  });
  it('the pharmacy refuses them, naming them', () => {
    const c = controlledInPrescription([{ name: 'Paracetamol' }, { name: 'Tramadol' }]);
    expect(c).toEqual(['Tramadol']);
    expect(teleconsultControlledRefusal(c)).toMatch(/Tramadol is a controlled drug: not prescribed from a teleconsultation/);
  });
  it('the link carries the patient, the source and the note\'s encounter', () => {
    expect(teleconsultPharmacyLink('p-1', 'enc-test-0001')).toBe('/pharmacy?patientId=p-1&from=teleconsult&encounter=enc-test-0001');
    const page = readFileSync(join(ROOT, 'src/domains/pharmacy/pages/PharmacyPage.tsx'), 'utf8');
    expect(page).toMatch(/if \(fromTeleconsult\) \{\s*const controlled = controlledInPrescription\(medications\);/);
  });
});

describe('words', () => {
  it('every clinical refusal has words', () => {
    for (const e of ['not_in_call', 'signed', 'already_signed', 'call_open', 'identity_not_checked', 'not_matched', 'not_signed', 'length', 'shape', 'too_early', 'patient_came', 'clinician_came', 'note', 'outcome', 'status', 'whatever']) {
      expect(clinicalRefusal({ error: e }).length).toBeGreaterThan(10);
    }
  });
  it('the consent wording is versioned, says the video is not recorded, that no is fine, and that it can be stopped', () => {
    expect(RECORDING_CONSENT_VERSION).toMatch(/draft/);
    const t = RECORDING_CONSENT_PARAGRAPHS.join(' ');
    expect(t).toMatch(/video is never recorded/);
    expect(t).toMatch(/outside Nigeria/);
    expect(t).toMatch(/do not have to agree/);
    expect(t).toMatch(/stop the recording at any time/);
    expect(t).toMatch(/deleted 30 days later/);
    expect(t).not.toMatch(/only the text is kept/);
  });
  it('nothing the patient or clinician sees names the AI or the transcription company', () => {
    const shown = [...RECORDING_CONSENT_PARAGRAPHS, ...['no_consent', 'phone', 'signed', 'transcription_not_configured', 'x'].map(e => transcribeProblemText({ error: e }))].join(' ');
    expect(shown).not.toMatch(/claude|anthropic|deepgram|\bAI\b|openai/i);
    for (const f of ['src/domains/teleconsult/notes/TeleNotePanel.tsx', 'src/domains/teleconsult/video/RecordingChoice.tsx', 'src/domains/teleconsult/staff/ClinicianCallPage.tsx']) {
      const jsxText = readFileSync(join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      expect(jsxText, f).not.toMatch(/>[^<{]*\b(Claude|Anthropic|Deepgram|AI)\b[^<]*</);
    }
  });
});

describe('the recording code stays where it belongs', () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (f !== 'node_modules') walk(p); } else if (/\.(ts|tsx)$/.test(f)) files.push(p); } };
  walk(join(ROOT, 'src'));
  it('the note panel loads only when the call page needs it', () => {
    const page = readFileSync(join(ROOT, 'src/domains/teleconsult/staff/ClinicianCallPage.tsx'), 'utf8');
    expect(page).toMatch(/lazy\(\(\) => import\('\.\.\/notes\/TeleNotePanel'\)\)/);
    const users = files.filter(f => !/__tests__/.test(f) && /^import (?!type )[^;]*from '[./]*notes\/TeleNotePanel'/m.test(readFileSync(f, 'utf8')));
    expect(users).toEqual([]);
  });
  it('the recorder is used only by the clinician\'s call page', () => {
    const users = files.filter(f => !/__tests__|[\\/]notes[\\/]/.test(f) && /from '[./]*notes\/(useNotesRecorder|callRecorder|transcribeQueue)'/.test(readFileSync(f, 'utf8')))
      .map(f => relative(ROOT, f).replace(/\\/g, '/'));
    expect(users).toEqual(['src/domains/teleconsult/staff/ClinicianCallPage.tsx']);
  });
  it('the patient pages never import the notes code', () => {
    for (const f of ['public/VisitApp.tsx', 'public/BookApp.tsx', 'video/PatientCall.tsx', 'video/RecordingChoice.tsx']) {
      expect(readFileSync(join(ROOT, 'src/domains/teleconsult', f), 'utf8'), f).not.toMatch(/notes\//);
    }
  });
  it('the service worker never queues the transcription endpoint', () => {
    expect(readFileSync(join(ROOT, 'public/sw.js'), 'utf8')).toMatch(/LIVE_API_PREFIXES = \[[^\]]*'\/api\/teleconsult-transcribe'/);
  });
  it('the transcription function may run for a minute', () => {
    const v = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
    expect(v.functions['api/teleconsult-transcribe.js'].maxDuration).toBe(60);
  });

  // Found in the browser test: the camera can take a long time to start, and
  // the recorder (which needs the call) then never started. The call is handed
  // over once the room is joined; the microphone and camera start as before.
  it('the page gets the call before the camera starts', () => {
    const lk = readFileSync(join(ROOT, 'src/domains/teleconsult/video/livekitProvider.ts'), 'utf8');
    const handed = lk.indexOf('h.onLive?.(api)');
    expect(handed).toBeGreaterThan(lk.indexOf('await room.connect('));
    expect(handed).toBeLessThan(lk.indexOf('await room.localParticipant.setMicrophoneEnabled(true)'));
    expect(lk.indexOf('await room.localParticipant.setMicrophoneEnabled(true)')).toBeLessThan(lk.indexOf('return api;'));
    const view = readFileSync(join(ROOT, 'src/domains/teleconsult/video/CallView.tsx'), 'utf8');
    expect(view).toMatch(/onLive: c => \{ if \(alive\.current\) setLive\(c\); \}/);
  });
});
