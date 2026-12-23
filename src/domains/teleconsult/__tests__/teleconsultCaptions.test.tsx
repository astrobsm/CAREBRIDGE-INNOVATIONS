/**
 * Live captions on the video call: the consent gate (server and screen), the
 * streaming token (never the account key), the caption words and the stream.
 * Fictional data only; the real service is never called.
 */
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
// @ts-expect-error -- plain JS serverless function
import { handleTokenRequest } from '../../../../api/teleconsult-token.js';
// @ts-expect-error -- plain JS helper
import { CAPTION_TTL_SECONDS, DEEPGRAM_GRANT_URL } from '../../../../api/_lib/deepgram.js';
import {
  addCaption, CAPTION_LINES, captionAvailability, captionCredential, CaptionRefused, captionUrl, EMPTY_CAPTIONS,
  parseCaptionMessage, pickCaptionFormat, toInterleavedPcm16,
} from '../video/captions';
import { CaptionStream, type CaptionEnv, type CaptionStatus } from '../video/captionStream';
import { CaptionBox } from '../video/CaptionBox';
import CallView from '../video/CallView';
import { createCallApi } from '../video/callApi';
import type { VideoProvider } from '../video/VideoProvider';

const KEY = 'dg-test-key-0123456789abcdefghij';
const ENV = { DEEPGRAM_API_KEY: KEY, SUPABASE_URL: 'https://x.supabase.invalid', SUPABASE_ANON_KEY: 'anon' };
const TOKEN = 'b'.repeat(64);
const GRANTED = 'temporary-caption-token-xyz';

/** A fake database: answers per function name. */
function rpcs(answers: Record<string, { data?: unknown; error?: unknown }>) {
  return { rpc: vi.fn(async (fn: string) => ({ data: answers[fn]?.data ?? null, error: answers[fn]?.error ?? null })) };
}
function grantFetch(status = 200, body: unknown = { access_token: GRANTED, expires_in: 30 }) {
  return vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('captions token: the clinician', () => {
  it('needs a signed-in clinician', async () => {
    const r = await handleTokenRequest({ who: 'staff', action: 'captions', bookingId: 'b1' }, {}, { env: ENV, fetch: grantFetch() });
    expect(r.status).toBe(401);
  });

  it('asks the database the notes question first, and asks nothing else of the service without a yes', async () => {
    const fetch = grantFetch();
    const caller = vi.fn(() => rpcs({ app_teleconsult_recording_ok: { data: { ok: false, error: 'no_consent' } } }));
    const r = await handleTokenRequest({ who: 'staff', action: 'captions', bookingId: 'b1' }, { bearer: 'jwt' }, { env: ENV, caller, fetch });
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ ok: false, error: 'no_consent' });
    expect(r.json.message).toMatch(/patient's yes/);
    expect(fetch).not.toHaveBeenCalled();
    const db = caller.mock.results[0].value;
    expect(db.rpc).toHaveBeenCalledWith('app_teleconsult_recording_ok', { p_booking: 'b1' });
  });

  it('a phone call gets no captions', async () => {
    const fetch = grantFetch();
    const r = await handleTokenRequest({ who: 'staff', action: 'captions', bookingId: 'b1' }, { bearer: 'jwt' },
      { env: ENV, caller: () => rpcs({ app_teleconsult_recording_ok: { data: { ok: false, error: 'phone' } } }), fetch });
    expect(r.json).toMatchObject({ ok: false, error: 'phone' });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('with the yes: a 30-second token from the service, never the key', async () => {
    const fetch = grantFetch();
    const r = await handleTokenRequest({ who: 'staff', action: 'captions', bookingId: 'b1' }, { bearer: 'jwt' },
      { env: ENV, caller: () => rpcs({ app_teleconsult_recording_ok: { data: { ok: true } } }), fetch });
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, captions: { token: GRANTED, expires_in: 30 } });
    expect(JSON.stringify(r.json)).not.toContain(KEY);
    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(DEEPGRAM_GRANT_URL);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe(`Token ${KEY}`);
    expect(JSON.parse(String(init.body))).toEqual({ ttl_seconds: CAPTION_TTL_SECONDS });
    expect(CAPTION_TTL_SECONDS).toBe(30);
  });

  it('no transcription key: says so, asks nothing', async () => {
    const fetch = grantFetch();
    const r = await handleTokenRequest({ who: 'staff', action: 'captions', bookingId: 'b1' }, { bearer: 'jwt' },
      { env: { ...ENV, DEEPGRAM_API_KEY: '' }, caller: () => rpcs({ app_teleconsult_recording_ok: { data: { ok: true } } }), fetch });
    expect(r.status).toBe(503);
    expect(r.json.error).toBe('captions_not_configured');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a key that may not make temporary tokens, or an odd answer: no key leaks', async () => {
    for (const [status, body] of [[403, { err_msg: 'Insufficient permissions' }], [200, { access_token: KEY }], [200, {}], [500, {}]] as const) {
      const r = await handleTokenRequest({ who: 'staff', action: 'captions', bookingId: 'b1' }, { bearer: 'jwt' },
        { env: ENV, caller: () => rpcs({ app_teleconsult_recording_ok: { data: { ok: true } } }), fetch: grantFetch(status, body) });
      expect(r.json.ok).toBe(false);
      expect(JSON.stringify(r.json)).not.toContain(KEY);
      expect(r.json.error).toBe(status === 403 ? 'captions_not_configured' : 'captions_unavailable');
    }
  });
});

describe('captions token: the patient (link + PIN)', () => {
  const join = (data: unknown) => ({ data });
  it('refuses a malformed link', async () => {
    const r = await handleTokenRequest({ who: 'patient', token: 'nope', pin: '2580', captions: true }, {}, { env: ENV, anon: rpcs({}), fetch: grantFetch() });
    expect(r.status).toBe(400);
  });

  it('reads the yes without changing it, and stops at a no', async () => {
    const fetch = grantFetch();
    const anon = rpcs({ app_teleconsult_patient_recording: { data: { ok: true, recording: false } } });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580', captions: true }, {}, { env: ENV, anon, fetch });
    expect(r.json).toMatchObject({ ok: false, error: 'no_consent' });
    expect(anon.rpc).toHaveBeenCalledWith('app_teleconsult_patient_recording', { p_token: TOKEN, p_pin: '2580', p_allow: null });
    expect(anon.rpc).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('a wrong PIN is the database\'s answer, passed on', async () => {
    const anon = rpcs({ app_teleconsult_patient_recording: { data: { ok: false, error: 'wrong_pin', attempts_left: 4 } } });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '1111', captions: true }, {}, { env: ENV, anon, fetch: grantFetch() });
    expect(r.json).toEqual({ ok: false, error: 'wrong_pin', attempts_left: 4 });
  });

  it('only in the call itself, and not by phone', async () => {
    const yes = { data: { ok: true, recording: true } };
    const waiting = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580', captions: true }, {},
      { env: ENV, anon: rpcs({ app_teleconsult_patient_recording: yes, app_teleconsult_patient_join: join({ ok: true, state: 'waiting' }) }), fetch: grantFetch() });
    expect(waiting.json).toMatchObject({ ok: false, error: 'not_in_call' });
    const phone = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580', captions: true }, {},
      { env: ENV, anon: rpcs({ app_teleconsult_patient_recording: yes, app_teleconsult_patient_join: join({ ok: true, state: 'admitted', call_mode: 'phone' }) }), fetch: grantFetch() });
    expect(phone.json).toMatchObject({ ok: false, error: 'phone' });
    const fetch = grantFetch();
    const ok = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580', captions: true }, {},
      { env: ENV, anon: rpcs({ app_teleconsult_patient_recording: yes, app_teleconsult_patient_join: join({ ok: true, state: 'admitted', call_mode: 'video', room: 'tc-r', identity: 'p-1' }) }), fetch });
    expect(ok.json).toEqual({ ok: true, captions: { token: GRANTED, expires_in: 30 } });
    // The call's room and identity are not handed out with the captions token.
    expect(JSON.stringify(ok.json)).not.toMatch(/tc-r|p-1|livekit/i);
    expect(JSON.stringify(ok.json)).not.toContain(KEY);
  });

  it('the call itself is unchanged when captions is not asked for', async () => {
    const anon = rpcs({ app_teleconsult_patient_join: join({ ok: true, state: 'waiting', clinician_name: 'Dr Test' }) });
    const r = await handleTokenRequest({ who: 'patient', token: TOKEN, pin: '2580' }, {}, { env: ENV, anon });
    expect(r.json).toMatchObject({ ok: true, state: 'waiting' });
    expect(anon.rpc).toHaveBeenCalledTimes(1);
  });
});

describe('the call API carries the captions requests', () => {
  it('patient and staff bodies', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ ok: true, captions: { token: 't', expires_in: 30 } }), { status: 200 }));
    const api = createCallApi({ fetchImpl: fetchImpl as unknown as typeof fetch, bearer: async () => 'jwt' });
    await api.patientCaptions(TOKEN, '2580');
    await api.staffCaptions('b1');
    const bodies = fetchImpl.mock.calls.map(c => JSON.parse(String((c as unknown as [string, RequestInit])[1].body)));
    expect(bodies[0]).toEqual({ who: 'patient', token: TOKEN, pin: '2580', captions: true });
    expect(bodies[1]).toEqual({ who: 'staff', action: 'captions', bookingId: 'b1' });
    expect(((fetchImpl.mock.calls[1] as unknown as [string, RequestInit])[1].headers as Record<string, string>).Authorization).toBe('Bearer jwt');
  });
  it('a signed-out clinician is told, without a request', async () => {
    const fetchImpl = vi.fn();
    const api = createCallApi({ fetchImpl: fetchImpl as unknown as typeof fetch, bearer: async () => null });
    expect(await api.staffCaptions('b1')).toMatchObject({ ok: false, error: 'sign_in' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe('caption words', () => {
  it('Opus when the browser can make it, else raw 16 kHz sound', () => {
    expect(pickCaptionFormat(t => t.startsWith('audio/webm'))).toEqual({ kind: 'recorder', mime: 'audio/webm;codecs=opus' });
    expect(pickCaptionFormat(t => t.startsWith('audio/ogg'))).toEqual({ kind: 'recorder', mime: 'audio/ogg;codecs=opus' });
    expect(pickCaptionFormat(() => false)).toEqual({ kind: 'pcm', sampleRate: 16000 });
    expect(pickCaptionFormat(null).kind).toBe('pcm');
  });

  it('the stream asks for two speakers, live words, and no model training', () => {
    const u = new URL(captionUrl({ kind: 'recorder', mime: 'audio/webm;codecs=opus' }));
    expect(u.protocol).toBe('wss:');
    expect(u.searchParams.get('multichannel')).toBe('true');
    expect(u.searchParams.get('interim_results')).toBe('true');
    expect(u.searchParams.get('mip_opt_out')).toBe('true');
    expect(u.searchParams.get('encoding')).toBeNull();
    const p = new URL(captionUrl({ kind: 'pcm', sampleRate: 16000 }));
    expect(p.searchParams.get('encoding')).toBe('linear16');
    expect(p.searchParams.get('sample_rate')).toBe('16000');
    expect(p.searchParams.get('channels')).toBe('2');
  });

  it('reads the service\'s messages', () => {
    const msg = (ch: number, text: string, final: boolean) => JSON.stringify({ type: 'Results', channel_index: [ch, 2], is_final: final, channel: { alternatives: [{ transcript: text }] } });
    expect(parseCaptionMessage(msg(1, ' Good morning ', true))).toEqual({ channel: 1, text: 'Good morning', final: true });
    expect(parseCaptionMessage(msg(0, 'How are', false))).toEqual({ channel: 0, text: 'How are', final: false });
    expect(parseCaptionMessage(JSON.stringify({ type: 'Metadata' }))).toBeNull();
    expect(parseCaptionMessage('not json')).toBeNull();
    expect(parseCaptionMessage(msg(3, 'x', true))).toBeNull();
    expect(parseCaptionMessage(msg(1, 'y'.repeat(900), true))!.text.length).toBe(300);
  });

  it('keeps the last lines, and the words still being heard apart', () => {
    let s = addCaption(EMPTY_CAPTIONS, { channel: 1, text: 'I have a', final: false });
    expect(s.interim.peer).toBe('I have a');
    s = addCaption(s, { channel: 1, text: 'I have a cough.', final: true });
    expect(s.interim.peer).toBe('');
    expect(s.lines).toEqual([{ id: 1, who: 'peer', text: 'I have a cough.' }]);
    s = addCaption(s, { channel: 0, text: '', final: true });
    expect(s.lines.length).toBe(1);
    for (let i = 0; i < 6; i++) s = addCaption(s, { channel: (i % 2) as 0 | 1, text: `line ${i}`, final: true });
    expect(s.lines.length).toBe(CAPTION_LINES);
    expect(s.lines.map(l => l.text)).toEqual(['line 3', 'line 4', 'line 5']);
  });

  it('only with the patient\'s yes, and never on the phone', () => {
    expect(captionAvailability({ consent: true })).toEqual({ available: true });
    expect(captionAvailability({ consent: null }).available).toBe(false);
    expect(captionAvailability({ consent: false, patient: true })).toMatchObject({ available: false, reason: expect.stringMatching(/allow/) });
    expect(captionAvailability({ consent: false })).toMatchObject({ reason: expect.stringMatching(/patient's yes/) });
    expect(captionAvailability({ consent: true, phone: true })).toMatchObject({ available: false, reason: expect.stringMatching(/phone call/) });
  });

  it('the server\'s answer: a token, or words (and whether to keep trying)', () => {
    expect(captionCredential({ ok: true, captions: { token: 't', expires_in: 30 } })).toEqual({ token: 't', expires_in: 30 });
    const no = (() => { try { captionCredential({ ok: false, error: 'no_consent', message: 'Need a yes.' }); } catch (e) { return e; } })() as CaptionRefused;
    expect(no).toBeInstanceOf(CaptionRefused);
    expect(no.permanent).toBe(true);
    expect(no.message).toBe('Need a yes.');
    const busy = (() => { try { captionCredential({ ok: false, error: 'captions_unavailable' }); } catch (e) { return e; } })() as CaptionRefused;
    expect(busy.permanent).toBe(false);
  });

  it('raw sound: two channels interleaved, down to 16 kHz', () => {
    const L = new Float32Array(48).fill(0.5);
    const R = new Float32Array(48).fill(-1);
    const out = toInterleavedPcm16(L, R, 48000);
    expect(out.length).toBe(32);
    expect(out[0]).toBe(Math.round(0.5 * 0x7fff));
    expect(out[1]).toBe(-0x7fff);
    expect(toInterleavedPcm16(new Float32Array([2]), new Float32Array([0]), 16000)[0]).toBe(0x7fff);
  });
});

// ── The stream, with fake browser objects ────────────────────────────────────

class FakeNode { connect = vi.fn(); disconnect = vi.fn(); }
class FakeCtx {
  static last: FakeCtx | null = null;
  sampleRate = 48000; destination = {};
  closed = false;
  constructor() { FakeCtx.last = this; }
  resume() { return Promise.resolve(); }
  close() { this.closed = true; return Promise.resolve(); }
  createChannelMerger() { return new FakeNode(); }
  createMediaStreamSource() { return new FakeNode(); }
  createMediaStreamDestination() { return Object.assign(new FakeNode(), { channelCount: 1, stream: {} }); }
  createScriptProcessor() { return Object.assign(new FakeNode(), { onaudioprocess: null }); }
  createGain() { return Object.assign(new FakeNode(), { gain: { value: 1 } }); }
  silence: (FakeNode & { started: boolean; stopped: boolean }) | null = null;
  createConstantSource() {
    const n = Object.assign(new FakeNode(), { offset: { value: 1 }, started: false, stopped: false,
      start() { n.started = true; }, stop() { n.stopped = true; } });
    this.silence = n;
    return n;
  }
}
class FakeRecorder {
  static made: FakeRecorder[] = [];
  static isTypeSupported(t: string) { return t.startsWith('audio/webm'); }
  state = 'inactive'; ondataavailable: ((e: { data: Blob }) => void) | null = null;
  slice = 0;
  constructor(public stream: unknown, public opts: { mimeType: string }) { FakeRecorder.made.push(this); }
  start(ms: number) { this.state = 'recording'; this.slice = ms; }
  stop() { this.state = 'inactive'; }
}
class FakeSocket {
  static made: FakeSocket[] = [];
  readyState = 0; binaryType = ''; sent: unknown[] = []; closed = false;
  onopen: (() => void) | null = null; onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null; onerror: (() => void) | null = null;
  constructor(public url: string, public protocols: string[]) { FakeSocket.made.push(this); }
  send(d: unknown) { this.sent.push(d); }
  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  drop() { this.readyState = 3; this.onclose?.(); }
}
function fakeEnv(): CaptionEnv & { timers: (() => void)[] } {
  const timers: (() => void)[] = [];
  return {
    AudioContext: FakeCtx as unknown as typeof AudioContext,
    MediaRecorder: FakeRecorder as unknown as typeof MediaRecorder,
    MediaStream: class { constructor(public t: unknown[]) {} } as unknown as typeof MediaStream,
    WebSocket: FakeSocket as unknown as typeof WebSocket,
    setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; },
    clearTimeout: () => undefined,
    timers,
  };
}
const flush = () => new Promise(r => setTimeout(r, 0));
const track = (id: string) => ({ id, readyState: 'live' }) as unknown as MediaStreamTrack;

describe('the caption stream', () => {
  it('opens with the short token in the sub-protocol, streams small Opus pieces, passes on the words', async () => {
    FakeSocket.made = []; FakeRecorder.made = [];
    const env = fakeEnv();
    const words: unknown[] = []; const statuses: CaptionStatus[] = [];
    const getCredential = vi.fn(async () => ({ token: 'tok-1', expires_in: 30 }));
    const s = new CaptionStream(() => ({ local: track('a'), remote: track('b') }), getCredential, w => words.push(w), st => statuses.push(st), env);
    s.start();
    await flush();
    expect(getCredential).toHaveBeenCalledTimes(1);
    const ws = FakeSocket.made[0];
    expect(ws.protocols).toEqual(['bearer', 'tok-1']);
    expect(ws.url).toContain('multichannel=true');
    ws.open();
    expect(statuses.map(x => x.s)).toEqual(['starting', 'live']);
    expect(FakeRecorder.made[0].slice).toBe(250);
    expect(FakeRecorder.made[0].opts.mimeType).toBe('audio/webm;codecs=opus');
    FakeRecorder.made[0].ondataavailable!({ data: new Blob(['x']) });
    expect(ws.sent.length).toBe(1);
    ws.onmessage!({ data: JSON.stringify({ type: 'Results', channel_index: [1, 2], is_final: true, channel: { alternatives: [{ transcript: 'Hello' }] } }) });
    expect(words).toEqual([{ channel: 1, text: 'Hello', final: true }]);
    s.stop();
    expect(ws.sent).toContain(JSON.stringify({ type: 'CloseStream' }));
    expect(ws.closed).toBe(true);
    expect(FakeCtx.last!.closed).toBe(true);
    expect(FakeCtx.last!.silence).toMatchObject({ started: true, stopped: true, offset: { value: 0 } });
    expect(s.active).toBe(false);
  });

  it('a dropped connection is reopened with a NEW token; a permanent no stops it', async () => {
    FakeSocket.made = [];
    const env = fakeEnv();
    const statuses: CaptionStatus[] = [];
    let n = 0;
    const getCredential = vi.fn(async () => {
      n += 1;
      if (n === 3) throw new CaptionRefused('Captions need the patient\'s yes.', true);
      return { token: `tok-${n}`, expires_in: 30 };
    });
    const s = new CaptionStream(() => ({ local: null, remote: null }), getCredential, () => undefined, st => statuses.push(st), env);
    s.start();
    await flush();
    FakeSocket.made[0].open();
    FakeSocket.made[0].drop();
    expect(statuses.at(-1)).toEqual({ s: 'retrying' });
    env.timers.shift()!();
    await flush();
    expect(FakeSocket.made[1].protocols).toEqual(['bearer', 'tok-2']);
    FakeSocket.made[1].drop();
    env.timers.shift()!();
    await flush();
    expect(statuses.at(-1)).toEqual({ s: 'failed', words: 'Captions need the patient\'s yes.' });
    expect(FakeSocket.made.length).toBe(2);
    expect(s.active).toBe(false);
  });

  it('gives up after repeated drops', async () => {
    FakeSocket.made = [];
    const env = fakeEnv();
    const statuses: CaptionStatus[] = [];
    const s = new CaptionStream(() => ({ local: null, remote: null }), async () => ({ token: 't', expires_in: 30 }), () => undefined, st => statuses.push(st), env);
    s.start();
    await flush();
    for (let i = 0; i < 6; i++) {
      FakeSocket.made.at(-1)!.drop();
      const t = env.timers.shift();
      if (!t) break;
      t();
      await flush();
    }
    expect(statuses.at(-1)?.s).toBe('failed');
  });

  it('browsers without Opus recording send raw sound instead', async () => {
    FakeSocket.made = [];
    const env = { ...fakeEnv(), MediaRecorder: null };
    const s = new CaptionStream(() => ({ local: null, remote: null }), async () => ({ token: 't', expires_in: 30 }), () => undefined, () => undefined, env);
    expect(s.format).toEqual({ kind: 'pcm', sampleRate: 16000 });
    s.start();
    await flush();
    expect(FakeSocket.made[0].url).toContain('encoding=linear16');
    s.stop();
  });
});

describe('on screen', () => {
  const provider = {} as unknown as VideoProvider;
  const view = (captions?: Parameters<typeof CallView>[0]['captions']) => renderToStaticMarkup(
    <CallView provider={provider} getToken={async () => ({ stop: 'x' })} audioOnly={false} peerLabel="Dr Test" waitingFor="Waiting…"
      onLeave={() => undefined} onEnded={() => undefined} fallback={null} captions={captions} />,
  );
  const getCredential = async () => ({ token: 't', expires_in: 30 });

  it('no captions button unless the page offers captions', () => {
    expect(view()).not.toContain('tc-captions-toggle');
  });
  it('the button is there, marked unavailable, without the yes', () => {
    const html = view({ consent: false, patient: true, peerShort: 'Doctor', getCredential });
    expect(html).toMatch(/aria-disabled="true"[^>]*data-testid="tc-captions-toggle"/);
    expect(html).not.toContain('data-testid="tc-captions"');
  });
  it('with the yes: a plain button, off until pressed', () => {
    const html = view({ consent: true, peerShort: 'Ngozi', getCredential });
    expect(html).toMatch(/data-testid="tc-captions-toggle" data-on="no"/);
    expect(html).not.toMatch(/aria-disabled="true"[^>]*data-testid="tc-captions-toggle"/);
    expect(html).toContain('>Captions<');
  });

  it('the caption box: large text, labelled lines, only finished lines announced', () => {
    let c = addCaption(EMPTY_CAPTIONS, { channel: 1, text: 'Good morning, doctor.', final: true });
    c = addCaption(c, { channel: 0, text: 'Good morn', final: false });
    const html = renderToStaticMarkup(<CaptionBox captions={c} status={{ s: 'live' }} label={w => (w === 'me' ? 'You' : 'Ngozi')} />);
    expect(html).toContain('aria-label="Live captions"');
    expect(html).toMatch(/aria-live="polite"[^>]*data-testid="tc-captions-lines"/);
    expect(html).toMatch(/text-lg[^>]*data-testid="tc-caption-line" data-who="peer"><span[^>]*>Ngozi:<\/span> Good morning, doctor\./);
    expect(html).toMatch(/aria-hidden="true" data-testid="tc-caption-interim" data-who="me"><span[^>]*>You:<\/span> Good morn/);
    expect(html).toContain('not saved');
    expect(html).not.toMatch(/deepgram|livekit|\bAI\b|claude/i);
  });
  it('reconnecting and failure are said in words', () => {
    expect(renderToStaticMarkup(<CaptionBox captions={EMPTY_CAPTIONS} status={{ s: 'retrying' }} label={() => 'x'} />)).toContain('Captions reconnecting');
    expect(renderToStaticMarkup(<CaptionBox captions={EMPTY_CAPTIONS} status={{ s: 'failed', words: 'Stopped.' }} label={() => 'x'} />)).toMatch(/role="status"[^>]*>Stopped\./);
  });
});

describe('source rules', () => {
  const src = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');
  it('no new serverless function (captions ride on the call endpoint)', () => {
    expect(src('../../../../api/teleconsult-token.js')).toContain("captions: 'app_teleconsult_recording_ok'");
  });
  it('screens never name the services', () => {
    for (const f of ['../video/CaptionBox.tsx', '../video/CallView.tsx']) {
      const s = src(f).split('\n').filter(l => !/^\s*(\*|\/\/|\/\*)/.test(l) && !/^import /.test(l)).join('\n');
      expect(s).not.toMatch(/Deepgram|LiveKit/);
    }
  });
  it('captions are never stored or posted to our server', () => {
    const s = src('../video/captionStream.ts') + src('../video/CaptionBox.tsx');
    expect(s).not.toMatch(/localStorage|sessionStorage|indexedDB|supabase|fetch\(/);
  });
});
