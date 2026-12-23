// ---------------------------------------------------------------------------
// POST /api/teleconsult-transcribe — one minute of a teleconsultation, as text.
// ---------------------------------------------------------------------------
// The booking's own clinician (Authorization: Bearer) sends:
//   { bookingId, seq, seconds, mime: 'audio/webm' | 'audio/ogg' | 'audio/mp4', audio: base64 }
//
// 1. The database is asked FIRST whether this call may be transcribed now
//    (the patient said yes and has not stopped it, the call is on or just
//    ended, not a phone call, the note not yet signed). If not, the sound is
//    dropped here and never leaves this server.
// 2. Deepgram turns it into lines (clinician / patient), with model
//    improvement switched off (see _lib/deepgram.js).
// 3. Only the lines are stored (app_teleconsult_transcript_add, which checks
//    everything again). The sound is held in memory for this request only.
//
// Never logs the sound, the words or any patient detail.
// ---------------------------------------------------------------------------

import { guardSameOrigin } from './_lib/sameOrigin.js';
import { bearerToken, getCallerClient } from './_lib/supabaseServer.js';
import { AUDIO_TYPES, deepgramKey, transcribe, TranscribeError } from './_lib/deepgram.js';

/** About 4 minutes of recorder sound at 48 kbit/s, comfortably under Vercel's 4.5 MB body limit. */
export const MAX_AUDIO_BYTES = 1_500_000;

const reply = (status, json) => ({ status, json });

function dbRefusal(error) {
  const msg = String(error?.message || '');
  if (/JWT|jwt expired|invalid token/i.test(msg)) {
    return reply(401, { ok: false, error: 'sign_in', message: 'Your session has expired. Please sign in again.' });
  }
  if (error?.code === '42501' || /permission denied|Only .+ can hold|Your role|another hospital|Sign in again/i.test(msg)) {
    return reply(403, { ok: false, error: 'not_allowed', message: 'Only the booked clinician can record this consultation.' });
  }
  if (/not found/i.test(msg)) return reply(404, { ok: false, error: 'not_found' });
  if (/function .* does not exist|Could not find the function/i.test(msg)) {
    return reply(503, { ok: false, error: 'not_installed', message: 'Recording for notes is not switched on in the database yet.' });
  }
  return reply(502, { ok: false, error: 'server' });
}

const PROVIDER_WORDS = {
  key: 'The transcription account is not set up correctly.',
  busy: 'The transcription service is busy. This minute will be tried again.',
  timeout: 'The transcription service took too long. This minute will be tried again.',
  network: 'The transcription service could not be reached. This minute will be tried again.',
  provider: 'The transcription service could not read this minute.',
};

/**
 * The whole decision, without the HTTP plumbing (injectable for tests).
 * deps: { env, caller?: (bearer) => client, fetch?, timeoutMs? }
 */
export async function handleTranscribe(body, headers, deps = {}) {
  const env = deps.env || process.env;
  const b = body && typeof body === 'object' ? body : {};
  const bookingId = typeof b.bookingId === 'string' ? b.bookingId.trim() : '';
  const seq = Number(b.seq);
  const seconds = Number(b.seconds);
  const mime = typeof b.mime === 'string' ? b.mime.split(';')[0].trim().toLowerCase() : '';
  const audio = typeof b.audio === 'string' ? b.audio : '';
  if (!bookingId || bookingId.length > 64) return reply(400, { ok: false, error: 'booking' });
  if (!Number.isInteger(seq) || seq < 0 || seq > 600) return reply(400, { ok: false, error: 'seq' });
  if (!Number.isFinite(seconds) || seconds < 0 || seconds > 900) return reply(400, { ok: false, error: 'seconds' });
  if (!AUDIO_TYPES.has(mime)) return reply(400, { ok: false, error: 'mime' });
  if (!audio || audio.length > Math.ceil(MAX_AUDIO_BYTES * 4 / 3) + 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) {
    return reply(400, { ok: false, error: 'audio' });
  }

  const bearer = headers?.bearer ?? null;
  if (!bearer) return reply(401, { ok: false, error: 'sign_in', message: 'Sign in to record the notes.' });
  const key = deepgramKey(env);
  if (!key) {
    return reply(503, { ok: false, error: 'transcription_not_configured', message: 'Recording for notes is not set up yet (no transcription account).' });
  }
  const db = deps.caller ? deps.caller(bearer) : getCallerClient(bearer, env);
  if (!db) return reply(503, { ok: false, error: 'not_configured' });

  // 1. May this call be transcribed now? Asked before any sound leaves.
  const okRes = await db.rpc('app_teleconsult_recording_ok', { p_booking: bookingId });
  if (okRes.error) return dbRefusal(okRes.error);
  if (!okRes.data || okRes.data.ok !== true) return reply(200, okRes.data || { ok: false, error: 'server' });

  // 2. Sound → lines.
  const bytes = Buffer.from(audio, 'base64');
  if (bytes.length < 1 || bytes.length > MAX_AUDIO_BYTES) return reply(400, { ok: false, error: 'audio' });
  let lines;
  try {
    lines = await transcribe(key, bytes, mime, deps);
  } catch (e) {
    const kind = e instanceof TranscribeError ? e.kind : 'provider';
    return reply(e instanceof TranscribeError ? e.status : 502, { ok: false, error: `transcribe_${kind}`, message: PROVIDER_WORDS[kind] || PROVIDER_WORDS.provider });
  }

  // 3. Keep the lines only (checked again by the database).
  const add = await db.rpc('app_teleconsult_transcript_add', {
    p_booking: bookingId, p_seq: seq, p_seconds: Math.round(seconds * 100) / 100, p_utterances: lines,
  });
  if (add.error) return dbRefusal(add.error);
  if (!add.data || add.data.ok !== true) return reply(200, add.data || { ok: false, error: 'server' });
  return reply(200, { ok: true, added: add.data.added === true, lines });
}

export default async function handler(req, res) {
  if (guardSameOrigin(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method' });
    return;
  }
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  try {
    const out = await handleTranscribe(body, { bearer: bearerToken(req) });
    res.status(out.status).json(out.json);
  } catch {
    res.status(500).json({ ok: false, error: 'server' });
  }
}
