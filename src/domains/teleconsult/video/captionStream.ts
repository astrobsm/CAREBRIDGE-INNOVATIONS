/**
 * Streams the call's sound to the live transcription service for on-screen
 * captions, and hands back the words (captions.ts explains the rules).
 *
 * Two channels: 0 = this screen's own microphone, 1 = the other person, so
 * every line says who spoke without guessing between voices. The sound is
 * held in memory only, never written down; the words are kept on this
 * screen only (the last few lines), never sent to our server.
 *
 * Each connection starts with a fresh 30-second token from our server, which
 * checks the patient's yes again. A dropped connection is reopened (with a new
 * token) up to CAPTION_MAX_RETRIES times in a row.
 */

import {
  CAPTION_MAX_RETRIES, CAPTION_SLICE_MS, CaptionRefused, captionUrl, parseCaptionMessage, pickCaptionFormat, toInterleavedPcm16,
  type CaptionCredential, type CaptionEvent, type CaptionFormat,
} from './captions';

export interface CaptionTracks { local: MediaStreamTrack | null; remote: MediaStreamTrack | null }

export type CaptionStatus =
  | { s: 'starting' }
  | { s: 'live' }
  | { s: 'retrying' }
  | { s: 'failed'; words: string };

export interface CaptionEnv {
  AudioContext: typeof AudioContext;
  MediaRecorder: typeof MediaRecorder | null;
  MediaStream: typeof MediaStream;
  WebSocket: typeof WebSocket;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (t: unknown) => void;
}

export function browserCaptionEnv(): CaptionEnv | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext; MediaRecorder?: typeof MediaRecorder; MediaStream?: typeof MediaStream; WebSocket?: typeof WebSocket };
  const AC = w.AudioContext ?? w.webkitAudioContext;
  if (!AC || !w.MediaStream || !w.WebSocket) return null;
  return {
    AudioContext: AC, MediaRecorder: w.MediaRecorder ?? null, MediaStream: w.MediaStream, WebSocket: w.WebSocket,
    setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: t => window.clearTimeout(t as number),
  };
}

const RECHECK_TRACKS_MS = 2_000;
const KEEPALIVE_MS = 8_000;
/** A connection that stayed up this long resets the retry count. */
const STEADY_MS = 30_000;

export class CaptionStream {
  private ctx: AudioContext | null = null;
  private merger: ChannelMergerNode | null = null;
  private sources: [{ id: string; node: MediaStreamAudioSourceNode } | null, { id: string; node: MediaStreamAudioSourceNode } | null] = [null, null];
  private ws: WebSocket | null = null;
  private rec: MediaRecorder | null = null;
  private proc: ScriptProcessorNode | null = null;
  private mute: GainNode | null = null;
  private silence: ConstantSourceNode | null = null;
  private timers: unknown[] = [];
  private retryTimer: unknown = null;
  private running = false;
  private retries = 0;
  private openedAt = 0;
  readonly format: CaptionFormat;

  constructor(
    private readonly getTracks: () => CaptionTracks,
    private readonly getCredential: () => Promise<CaptionCredential>,
    private readonly onWords: (e: CaptionEvent) => void,
    private readonly onStatus: (s: CaptionStatus) => void,
    private readonly env: CaptionEnv,
    private readonly now: () => number = () => Date.now(),
  ) {
    const MR = env.MediaRecorder;
    this.format = pickCaptionFormat(MR ? (t => MR.isTypeSupported(t)) : null);
  }

  get active() { return this.running; }

  start() {
    if (this.running) return;
    this.running = true;
    this.retries = 0;
    const ctx = new this.env.AudioContext();
    this.ctx = ctx;
    this.merger = ctx.createChannelMerger(2);
    // A silent source on both channels: without it, a moment with no microphone
    // (before it starts, or while the other person reconnects) sends no sound
    // at all, and the recorder never even starts its file.
    try {
      const silence = ctx.createConstantSource();
      silence.offset.value = 0;
      silence.connect(this.merger, 0, 0);
      silence.connect(this.merger, 0, 1);
      silence.start();
      this.silence = silence;
    } catch { /* older browsers: the microphones alone */ }
    void ctx.resume?.().catch(() => undefined);
    this.refreshTracks();
    const t = setInterval(() => this.refreshTracks(), RECHECK_TRACKS_MS);
    this.timers.push(t);
    this.onStatus({ s: 'starting' });
    void this.connect();
  }

  /** The microphones change (a rejoin, the other person arriving): follow them. */
  private refreshTracks() {
    if (!this.ctx || !this.merger) return;
    let t: CaptionTracks;
    try { t = this.getTracks(); } catch { return; }
    ([t.local, t.remote] as const).forEach((track, ch) => {
      const cur = this.sources[ch];
      const live = track && track.readyState !== 'ended' ? track : null;
      if ((cur?.id ?? null) === (live?.id ?? null)) return;
      if (cur) { try { cur.node.disconnect(); } catch { /* gone */ } }
      this.sources[ch] = null;
      if (live && this.ctx && this.merger) {
        const node = this.ctx.createMediaStreamSource(new this.env.MediaStream([live]));
        node.connect(this.merger, 0, ch);
        this.sources[ch] = { id: live.id, node };
      }
    });
  }

  private async connect() {
    if (!this.running) return;
    let cred: CaptionCredential;
    try {
      cred = await this.getCredential();
    } catch (e) {
      if (!this.running) return;
      if (e instanceof CaptionRefused && e.permanent) { this.fail(e.message); return; }
      this.retryLater();
      return;
    }
    if (!this.running) return;
    let ws: WebSocket;
    try {
      // The token goes in the WebSocket sub-protocol: browsers cannot set headers here.
      ws = new this.env.WebSocket(captionUrl(this.format), ['bearer', cred.token]);
    } catch {
      this.retryLater();
      return;
    }
    ws.binaryType = 'arraybuffer';
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws || !this.running) { try { ws.close(); } catch { /* gone */ } return; }
      this.openedAt = this.now();
      this.onStatus({ s: 'live' });
      this.startSound(ws);
      const k = setInterval(() => { if (ws.readyState === 1) { try { ws.send(JSON.stringify({ type: 'KeepAlive' })); } catch { /* closing */ } } }, KEEPALIVE_MS);
      this.timers.push(k);
    };
    ws.onmessage = ev => {
      const words = parseCaptionMessage(ev.data);
      if (words && this.running) this.onWords(words);
    };
    ws.onerror = () => { /* onclose follows */ };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.stopSound();
      if (!this.running) return;
      if (this.openedAt && this.now() - this.openedAt > STEADY_MS) this.retries = 0;
      this.openedAt = 0;
      this.retryLater();
    };
  }

  private retryLater() {
    if (!this.running) return;
    this.retries += 1;
    if (this.retries > CAPTION_MAX_RETRIES) {
      this.fail('Captions stopped: the connection to the captions service kept dropping. Turn them on again to retry.');
      return;
    }
    this.onStatus({ s: 'retrying' });
    const wait = Math.min(16_000, 1000 * 2 ** (this.retries - 1));
    this.retryTimer = this.env.setTimeout(() => { this.retryTimer = null; void this.connect(); }, wait);
  }

  private fail(words: string) {
    this.stop();
    this.onStatus({ s: 'failed', words });
  }

  /** The sound, as it happens: small Opus pieces, or raw 16 kHz samples. */
  private startSound(ws: WebSocket) {
    if (!this.ctx || !this.merger) return;
    const send = (d: Blob | ArrayBuffer) => { if (ws.readyState === 1) { try { ws.send(d); } catch { /* closing */ } } };
    if (this.format.kind === 'recorder' && this.env.MediaRecorder) {
      const dest = this.ctx.createMediaStreamDestination();
      dest.channelCount = 2;
      this.merger.connect(dest);
      // A new recorder for each connection: the service needs the file's header first.
      const rec = new this.env.MediaRecorder(dest.stream, { mimeType: this.format.mime, audioBitsPerSecond: 32_000 });
      rec.ondataavailable = e => { if (e.data && e.data.size > 0) send(e.data); };
      rec.start(CAPTION_SLICE_MS);
      this.rec = rec;
      return;
    }
    const rate = this.ctx.sampleRate;
    const proc = this.ctx.createScriptProcessor(4096, 2, 2);
    proc.onaudioprocess = e => {
      const L = e.inputBuffer.getChannelData(0);
      const R = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : new Float32Array(L.length);
      send(toInterleavedPcm16(L, R, rate).buffer as ArrayBuffer);
    };
    // The processor only runs when connected onward; a silent gain keeps it from being heard.
    const mute = this.ctx.createGain();
    mute.gain.value = 0;
    this.merger.connect(proc);
    proc.connect(mute);
    mute.connect(this.ctx.destination);
    this.proc = proc;
    this.mute = mute;
  }

  private stopSound() {
    const rec = this.rec;
    this.rec = null;
    if (rec && rec.state !== 'inactive') { try { rec.stop(); } catch { /* gone */ } }
    if (this.proc) {
      this.proc.onaudioprocess = null;
      try { this.proc.disconnect(); } catch { /* gone */ }
      try { this.mute?.disconnect(); } catch { /* gone */ }
      this.proc = null;
      this.mute = null;
    }
    try { this.merger?.disconnect(); } catch { /* gone */ }
  }

  /** Captions off (or the call is over). Safe to call twice. */
  stop() {
    if (!this.running && !this.ctx) return;
    this.running = false;
    if (this.retryTimer !== null) { this.env.clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.timers.forEach(t => clearInterval(t as ReturnType<typeof setInterval>));
    this.timers = [];
    const ws = this.ws;
    this.ws = null;
    this.stopSound();
    if (ws) {
      try { if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'CloseStream' })); } catch { /* closing */ }
      try { ws.close(); } catch { /* gone */ }
    }
    this.sources.forEach(s => { try { s?.node.disconnect(); } catch { /* gone */ } });
    this.sources = [null, null];
    if (this.silence) {
      try { this.silence.stop(); } catch { /* not started */ }
      try { this.silence.disconnect(); } catch { /* gone */ }
      this.silence = null;
    }
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.merger = null;
  }
}
