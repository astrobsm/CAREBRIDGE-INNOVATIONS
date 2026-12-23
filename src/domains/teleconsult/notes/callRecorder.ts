/**
 * Records the SOUND of a teleconsultation for the notes, on the clinician's
 * page, and only while the patient's yes stands (the page starts and stops it;
 * the server refuses anything without that yes as well).
 *
 * Two channels: 0 = the clinician's own microphone, 1 = the patient. The
 * transcription service keeps them apart, so every line says who spoke.
 *
 * The sound is cut into one-minute pieces, each a complete file, handed to
 * onSlice and then forgotten: it is held in memory only, never written to the
 * device, never stored on the server (the server keeps the words only).
 */

export const SLICE_MS = 60_000;
/** Pieces shorter than this (the last moments of a call) are not worth sending. */
export const MIN_SLICE_SECONDS = 1.5;
const RECHECK_TRACKS_MS = 2_000;

export interface Slice { seq: number; seconds: number; blob: Blob; mime: string }

export interface Tracks { local: MediaStreamTrack | null; remote: MediaStreamTrack | null }

/** The recorder format this browser can make (Chrome/Edge/Firefox: WebM-Opus; Safari: MP4). */
export function pickMime(isSupported: (t: string) => boolean): string | null {
  for (const t of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4']) {
    try { if (isSupported(t)) return t; } catch { /* try the next */ }
  }
  return null;
}

export interface RecorderEnv {
  AudioContext: typeof AudioContext;
  MediaRecorder: typeof MediaRecorder;
  MediaStream: typeof MediaStream;
  now: () => number;
}

export function browserRecorderEnv(): RecorderEnv | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext; MediaRecorder?: typeof MediaRecorder; MediaStream?: typeof MediaStream };
  const AC = w.AudioContext ?? w.webkitAudioContext;
  if (!AC || !w.MediaRecorder || !w.MediaStream) return null;
  return { AudioContext: AC, MediaRecorder: w.MediaRecorder, MediaStream: w.MediaStream, now: () => Date.now() };
}

export class CallRecorder {
  private ctx: AudioContext | null = null;
  private merger: ChannelMergerNode | null = null;
  private dest: MediaStreamAudioDestinationNode | null = null;
  private sources: [{ id: string; node: MediaStreamAudioSourceNode } | null, { id: string; node: MediaStreamAudioSourceNode } | null] = [null, null];
  private rec: MediaRecorder | null = null;
  private seq: number;
  private sliceTimer: ReturnType<typeof setTimeout> | null = null;
  private trackTimer: ReturnType<typeof setInterval> | null = null;
  private stopping: Promise<void> | null = null;
  readonly mime: string;

  constructor(
    private readonly getTracks: () => Tracks,
    private readonly onSlice: (s: Slice) => void,
    private readonly env: RecorderEnv,
    opts: { firstSeq?: number; sliceMs?: number } = {},
  ) {
    this.seq = opts.firstSeq ?? 0;
    this.sliceMs = opts.sliceMs ?? SLICE_MS;
    this.mime = pickMime(t => env.MediaRecorder.isTypeSupported(t)) ?? '';
  }

  private readonly sliceMs: number;

  get running() { return this.rec !== null; }
  get nextSeq() { return this.seq; }

  /** Starts recording. False when this browser cannot (no recorder format). */
  start(): boolean {
    if (this.rec || !this.mime) return !!this.rec;
    const ctx = new this.env.AudioContext();
    this.ctx = ctx;
    this.merger = ctx.createChannelMerger(2);
    this.dest = ctx.createMediaStreamDestination();
    this.dest.channelCount = 2;
    this.merger.connect(this.dest);
    void ctx.resume?.().catch(() => undefined);
    this.refreshTracks();
    this.trackTimer = setInterval(() => this.refreshTracks(), RECHECK_TRACKS_MS);
    this.beginSlice();
    return true;
  }

  /** The people's microphones change (a rejoin, the patient arriving): follow them. */
  private refreshTracks() {
    if (!this.ctx || !this.merger) return;
    let t: Tracks;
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

  private beginSlice() {
    if (!this.dest) return;
    const rec = new this.env.MediaRecorder(this.dest.stream, { mimeType: this.mime, audioBitsPerSecond: 48_000 });
    const chunks: Blob[] = [];
    const started = this.env.now();
    const seq = this.seq++;
    rec.ondataavailable = e => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    rec.onstop = () => {
      const seconds = Math.min(900, (this.env.now() - started) / 1000);
      if (chunks.length && seconds >= MIN_SLICE_SECONDS) {
        this.onSlice({ seq, seconds: Math.round(seconds * 100) / 100, blob: new Blob(chunks, { type: this.mime.split(';')[0] }), mime: this.mime.split(';')[0] });
      }
    };
    rec.start();
    this.rec = rec;
    // A new file every minute: each piece can be read on its own.
    this.sliceTimer = setTimeout(() => {
      if (this.rec !== rec || this.stopping) return;
      rec.stop();
      this.beginSlice();
    }, this.sliceMs);
  }

  /** Stops, handing over the last piece first. Safe to call twice. */
  stop(): Promise<void> {
    if (this.stopping) return this.stopping;
    const rec = this.rec;
    if (this.sliceTimer) clearTimeout(this.sliceTimer);
    if (this.trackTimer) clearInterval(this.trackTimer);
    this.sliceTimer = null;
    this.trackTimer = null;
    this.stopping = new Promise<void>(resolve => {
      const finish = () => {
        this.sources.forEach(s => { try { s?.node.disconnect(); } catch { /* gone */ } });
        this.sources = [null, null];
        void this.ctx?.close().catch(() => undefined);
        this.ctx = null; this.merger = null; this.dest = null; this.rec = null;
        resolve();
      };
      if (!rec || rec.state === 'inactive') { finish(); return; }
      const prev = rec.onstop;
      rec.onstop = ev => { try { prev?.call(rec, ev); } finally { finish(); } };
      try { rec.stop(); } catch { finish(); }
    }).finally(() => { this.stopping = null; });
    return this.stopping;
  }
}
