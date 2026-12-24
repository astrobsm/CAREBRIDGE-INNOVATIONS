/**
 * Live captions on the video call: the words of both people on screen, for
 * anyone who finds the sound hard to follow. Pure logic only (no browser
 * objects), so it can be tested; captionStream.ts does the streaming.
 *
 * Rules:
 * - Only while the patient's yes to turning the sound into text stands (the
 *   same yes as the notes), and never in a phone call. The server checks this
 *   again before it hands out the short-lived streaming token.
 * - Each person turns captions on for their own screen. The browser that shows
 *   captions streams the call's sound (its own microphone on channel 0, the
 *   other person on channel 1) to the transcription service and shows the
 *   words. Nothing is stored: captions live only on that screen, and are gone
 *   when the call ends. The note still comes only from the notes recorder.
 */

/** The transcription service's live endpoint (the browser never sees the account key). */
export const CAPTION_LISTEN_URL = 'wss://api.deepgram.com/v1/listen';
export const CAPTION_MODEL = 'nova-3-medical';
/** Finished lines kept on screen. */
export const CAPTION_LINES = 3;
export const CAPTION_TEXT_MAX = 300;
/** Small pieces keep the words close behind the speech. */
export const CAPTION_SLICE_MS = 250;
export const CAPTION_PCM_RATE = 16_000;
/** Reconnects in a row before giving up (each asks the server again). */
export const CAPTION_MAX_RETRIES = 5;

export type CaptionFormat = { kind: 'recorder'; mime: string } | { kind: 'pcm'; sampleRate: number };

/** Opus in WebM/Ogg streams well and is small (about 32 kbit/s); otherwise raw sound at 16 kHz. */
export function pickCaptionFormat(isSupported: ((t: string) => boolean) | null): CaptionFormat {
  if (isSupported) {
    for (const t of ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus']) {
      try { if (isSupported(t)) return { kind: 'recorder', mime: t }; } catch { /* try the next */ }
    }
  }
  return { kind: 'pcm', sampleRate: CAPTION_PCM_RATE };
}

export function captionUrl(format: CaptionFormat): string {
  const q = new URLSearchParams({
    model: CAPTION_MODEL,
    language: 'en',
    smart_format: 'true',
    punctuate: 'true',
    interim_results: 'true',
    endpointing: '300',
    multichannel: 'true',
    // Out of the provider's model-improvement programme, as for the notes.
    mip_opt_out: 'true',
  });
  if (format.kind === 'pcm') {
    q.set('encoding', 'linear16');
    q.set('sample_rate', String(format.sampleRate));
    q.set('channels', '2');
  }
  return `${CAPTION_LISTEN_URL}?${q}`;
}

export interface CaptionEvent { channel: 0 | 1; text: string; final: boolean }

/** One message from the live service → the words and whose they are (null: not words). */
export function parseCaptionMessage(data: unknown): CaptionEvent | null {
  let m: unknown = data;
  if (typeof data === 'string') {
    try { m = JSON.parse(data); } catch { return null; }
  }
  const o = m as { type?: string; channel_index?: unknown; is_final?: unknown; channel?: { alternatives?: { transcript?: unknown }[] } } | null;
  if (!o || typeof o !== 'object' || o.type !== 'Results') return null;
  const ch = Array.isArray(o.channel_index) ? Number(o.channel_index[0]) : 0;
  if (ch !== 0 && ch !== 1) return null;
  const raw = o.channel?.alternatives?.[0]?.transcript;
  const text = typeof raw === 'string' ? raw.trim().slice(0, CAPTION_TEXT_MAX) : '';
  return { channel: ch, text, final: o.is_final === true };
}

export type CaptionWho = 'me' | 'peer';
export interface CaptionLine { id: number; who: CaptionWho; text: string }
export interface CaptionState { lines: CaptionLine[]; interim: Record<CaptionWho, string>; nextId: number }

export const EMPTY_CAPTIONS: CaptionState = { lines: [], interim: { me: '', peer: '' }, nextId: 1 };

/** Channel 0 is this screen's own microphone. */
export const whoOf = (channel: 0 | 1): CaptionWho => (channel === 0 ? 'me' : 'peer');

export function addCaption(s: CaptionState, ev: CaptionEvent): CaptionState {
  const who = whoOf(ev.channel);
  if (!ev.final) return { ...s, interim: { ...s.interim, [who]: ev.text } };
  const interim = { ...s.interim, [who]: '' };
  if (!ev.text) return { ...s, interim };
  const lines = [...s.lines, { id: s.nextId, who, text: ev.text }].slice(-CAPTION_LINES);
  return { lines, interim, nextId: s.nextId + 1 };
}

export type CaptionAvailability = { available: true } | { available: false; reason: string };

/** May captions be turned on? `patient`: the words are for the patient's own screen. */
export function captionAvailability(o: { consent: boolean | null | undefined; phone?: boolean; patient?: boolean }): CaptionAvailability {
  if (o.phone) return { available: false, reason: 'Captions are not available during a phone call.' };
  if (o.consent !== true) {
    return {
      available: false,
      reason: o.patient
        ? 'Captions use the same service that turns the sound into text for your notes. They can only be turned on if you allow that.'
        : 'Captions need the patient\'s yes to turning the sound into text.',
    };
  }
  return { available: true };
}

export interface CaptionCredential { token: string; expires_in: number }

export type CaptionResult =
  | { ok: true; captions: CaptionCredential }
  | { ok: false; error: string; message?: string };

/** The server said no. `permanent`: asking again will not help (no yes, a phone call, not set up). */
export class CaptionRefused extends Error {
  constructor(message: string, readonly permanent: boolean) {
    super(message);
    this.name = 'CaptionRefused';
  }
}

const PERMANENT = new Set(['no_consent', 'phone', 'signed', 'captions_not_configured', 'not_allowed', 'sign_in', 'not_found',
  'invalid', 'wrong_pin', 'locked', 'pin_required', 'ended', 'not_installed', 'too_late']);

/** The server's answer → a token, or a CaptionRefused with words to show. */
export function captionCredential(r: CaptionResult): CaptionCredential {
  if (r.ok && r.captions && typeof r.captions.token === 'string' && r.captions.token) return r.captions;
  const err = r.ok ? 'server' : r.error;
  const words = (!r.ok && r.message) || (PERMANENT.has(err) ? 'Captions are not available for this call.' : 'Captions are not available right now. Trying again…');
  throw new CaptionRefused(words, PERMANENT.has(err));
}

/** Two channels of sound → interleaved 16-bit samples at `toRate` (for browsers that cannot make Opus). */
export function toInterleavedPcm16(left: Float32Array, right: Float32Array, fromRate: number, toRate = CAPTION_PCM_RATE): Int16Array {
  const ratio = fromRate > toRate ? fromRate / toRate : 1;
  const n = Math.floor(left.length / ratio);
  const out = new Int16Array(n * 2);
  const clamp = (v: number) => Math.max(-1, Math.min(1, v));
  for (let i = 0; i < n; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
    let l = 0, r = 0, c = 0;
    for (let j = a; j < b && j < left.length; j++) { l += left[j]; r += right[j] ?? 0; c++; }
    out[i * 2] = Math.round(clamp(l / (c || 1)) * 0x7fff);
    out[i * 2 + 1] = Math.round(clamp(r / (c || 1)) * 0x7fff);
  }
  return out;
}
