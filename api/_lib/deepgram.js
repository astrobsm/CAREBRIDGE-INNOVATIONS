// ---------------------------------------------------------------------------
// Deepgram speech-to-text, for the teleconsultation notes.
// ---------------------------------------------------------------------------
// One minute of sound in, the words out. The sound is sent once and never kept:
// mip_opt_out=true takes the request out of Deepgram's model-improvement
// programme, so Deepgram keeps it only for as long as it takes to answer
// (https://developers.deepgram.com/trust-security/your-data). Nothing here
// writes the sound anywhere.
//
// The clinician's browser records two channels: 0 = the clinician's own
// microphone, 1 = the patient. multichannel=true keeps them apart, so every
// line is labelled with who said it without guessing between voices.
//
// Server env var (NON-VITE): DEEPGRAM_API_KEY.
// ---------------------------------------------------------------------------

export const DEEPGRAM_LISTEN_URL = 'https://api.deepgram.com/v1/listen';
export const DEEPGRAM_MODEL = 'nova-3-medical';
export const TRANSCRIBE_TIMEOUT_MS = 25_000;
/** The audio formats the browsers' recorders make. */
export const AUDIO_TYPES = new Set(['audio/webm', 'audio/ogg', 'audio/mp4']);

export function deepgramKey(env = process.env) {
  const k = String(env.DEEPGRAM_API_KEY || '').trim();
  return k.length >= 20 ? k : null;
}

export function listenUrl() {
  const q = new URLSearchParams({
    model: DEEPGRAM_MODEL,
    language: 'en',
    smart_format: 'true',
    punctuate: 'true',
    multichannel: 'true',
    utterances: 'true',
    mip_opt_out: 'true',
  });
  return `${DEEPGRAM_LISTEN_URL}?${q}`;
}

const WHO = ['clinician', 'patient'];

/** Deepgram's answer → [{ who, start, text }] in time order (channel 0 = clinician). */
export function utterancesFrom(json) {
  const out = [];
  const utts = json?.results?.utterances;
  if (Array.isArray(utts) && utts.length) {
    for (const u of utts) {
      const text = typeof u?.transcript === 'string' ? u.transcript.trim() : '';
      const ch = Number(u?.channel);
      if (!text || !(ch === 0 || ch === 1)) continue;
      out.push({ who: WHO[ch], start: Math.max(0, Math.round(Number(u.start || 0) * 100) / 100), text: text.slice(0, 2000) });
    }
  } else if (Array.isArray(json?.results?.channels)) {
    // No utterances: one line per channel.
    json.results.channels.forEach((c, ch) => {
      const text = String(c?.alternatives?.[0]?.transcript || '').trim();
      if (text && (ch === 0 || ch === 1)) out.push({ who: WHO[ch], start: 0, text: text.slice(0, 2000) });
    });
  }
  // Deepgram orders multichannel utterances by channel; the note wants time order.
  return out.sort((a, b) => a.start - b.start).slice(0, 500);
}

export class TranscribeError extends Error {
  constructor(kind, status) { super(kind); this.kind = kind; this.status = status; }
}

/** Send the bytes, get the lines. Throws TranscribeError. */
export async function transcribe(key, bytes, mime, deps = {}) {
  const doFetch = deps.fetch || fetch;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), deps.timeoutMs ?? TRANSCRIBE_TIMEOUT_MS);
  let res;
  try {
    res = await doFetch(listenUrl(), {
      method: 'POST',
      headers: { Authorization: `Token ${key}`, 'Content-Type': mime },
      body: bytes,
      signal: ctl.signal,
    });
  } catch (e) {
    throw new TranscribeError(e?.name === 'AbortError' ? 'timeout' : 'network', 504);
  } finally {
    clearTimeout(timer);
  }
  if (res.status === 401 || res.status === 403) throw new TranscribeError('key', 503);
  if (res.status === 429) throw new TranscribeError('busy', 429);
  if (!res.ok) throw new TranscribeError('provider', 502);
  let json;
  try { json = await res.json(); } catch { throw new TranscribeError('provider', 502); }
  return utterancesFrom(json);
}
