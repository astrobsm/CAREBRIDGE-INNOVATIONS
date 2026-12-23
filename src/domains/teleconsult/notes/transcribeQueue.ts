/**
 * Sends the recorded minutes to /api/teleconsult-transcribe, one at a time, in
 * order. A minute that fails for a passing reason (no connection, the service
 * busy) is tried again a few times; one the server refuses (the patient said
 * no or stopped it, the note is signed, a phone call) is dropped at once.
 *
 * The sound is held in memory only while it waits: never saved on the device.
 */

import type { Slice } from './callRecorder';

export const TRANSCRIBE_ENDPOINT = '/api/teleconsult-transcribe';

export interface TranscriptLine { who: 'clinician' | 'patient'; start: number; text: string }

export type TranscribeResult =
  | { ok: true; added: boolean; lines: TranscriptLine[] }
  | { ok: false; error: string; message?: string };

/** Worth trying again later. */
export const RETRYABLE = new Set(['server', 'network', 'transcribe_busy', 'transcribe_timeout', 'transcribe_network', 'transcribe_provider']);
export const RETRY_DELAYS_MS = [3_000, 10_000, 30_000];

export async function blobToBase64(b: Blob): Promise<string> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export function createTranscribeSender(cfg: { bearer: () => Promise<string | null> | string | null; fetchImpl?: typeof fetch }) {
  const doFetch = cfg.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  return async (bookingId: string, s: Slice): Promise<TranscribeResult> => {
    const bearer = await cfg.bearer();
    if (!bearer) return { ok: false, error: 'sign_in', message: 'Sign in online to record the notes.' };
    let res: Response;
    try {
      res = await doFetch(TRANSCRIBE_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${bearer}` },
        body: JSON.stringify({ bookingId, seq: s.seq, seconds: s.seconds, mime: s.mime, audio: await blobToBase64(s.blob) }),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
      });
    } catch {
      return { ok: false, error: 'network' };
    }
    let data: unknown = null;
    try { data = await res.json(); } catch { /* not JSON */ }
    if (data && typeof data === 'object' && 'ok' in data) return data as TranscribeResult;
    if (res.status === 404) return { ok: false, error: 'not_installed' };
    return { ok: false, error: 'server' };
  };
}

export interface QueueState {
  /** Minutes turned into text. */
  sent: number;
  /** Minutes that could not be (after the retries, or refused). */
  lost: number;
  waiting: number;
  /** The last refusal or problem, as the server said it. */
  lastError: TranscribeResult & { ok: false } | null;
}

export class TranscribeQueue {
  private items: Slice[] = [];
  private busy = false;
  private closed = false;
  private s: QueueState = { sent: 0, lost: 0, waiting: 0, lastError: null };

  constructor(
    private readonly bookingId: string,
    private readonly send: (bookingId: string, s: Slice) => Promise<TranscribeResult>,
    private readonly onChange: (state: QueueState, lines: TranscriptLine[] | null) => void,
    private readonly wait: (ms: number) => Promise<void> = ms => new Promise(r => setTimeout(r, ms)),
    private readonly delays: number[] = RETRY_DELAYS_MS,
  ) {}

  get state(): QueueState { return { ...this.s, waiting: this.items.length + (this.busy ? 1 : 0) }; }

  push(s: Slice) {
    if (this.closed) return;
    this.items.push(s);
    this.emit(null);
    void this.pump();
  }

  /** Forget anything still waiting (the patient stopped the recording). */
  clear() {
    this.s.lost += this.items.length;
    this.items = [];
    this.emit(null);
  }

  close() { this.closed = true; this.clear(); }

  /** Resolves once everything queued now has been sent or given up. */
  async drain(): Promise<void> {
    while (this.busy || this.items.length) await this.wait(200);
  }

  private emit(lines: TranscriptLine[] | null) { this.onChange(this.state, lines); }

  private async pump() {
    if (this.busy) return;
    this.busy = true;
    try {
      while (this.items.length) {
        const slice = this.items.shift()!;
        let r: TranscribeResult = { ok: false, error: 'server' };
        for (let attempt = 0; attempt <= this.delays.length; attempt++) {
          try { r = await this.send(this.bookingId, slice); } catch { r = { ok: false, error: 'network' }; }
          if (r.ok || !RETRYABLE.has(r.error) || attempt === this.delays.length || this.closed) break;
          await this.wait(this.delays[attempt]);
        }
        if (r.ok) {
          this.s.sent++;
          this.emit(r.lines);
        } else {
          this.s.lost++;
          this.s.lastError = r;
          this.emit(null);
        }
      }
    } finally {
      this.busy = false;
      this.emit(null);
    }
  }
}

/** Why a minute was not turned into text, for the clinician. */
export function transcribeProblemText(e: { error: string; message?: string }): string {
  switch (e.error) {
    case 'no_consent': return 'The patient has not agreed to recording (or stopped it). Nothing more is being recorded.';
    case 'phone': return 'Phone calls are not recorded.';
    case 'signed': return 'The note is signed: nothing more is recorded.';
    case 'not_in_call': return 'Recording works only during the call.';
    case 'transcription_not_configured': return 'Recording for notes is not set up yet (the transcription account key is missing on the server). Type the note instead.';
    case 'not_installed': return 'Recording for notes is not switched on in the database yet.';
    case 'not_allowed': return e.message || 'Only the booked clinician can record this consultation.';
    case 'sign_in': return e.message || 'Sign in again to keep recording the notes.';
    default: return e.message || 'Some of the conversation could not be turned into text. Add anything missing to the note yourself.';
  }
}
