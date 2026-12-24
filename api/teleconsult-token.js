// ---------------------------------------------------------------------------
// POST /api/teleconsult-token — the teleconsultation video call.
// ---------------------------------------------------------------------------
// The database decides who may be in a call (supabase/migrations/
// 20270110100000_teleconsult_video.sql); this function only turns its yes into
// a 10-minute LiveKit token, because the LiveKit secret must stay on the server.
//
//   { who: 'patient', token, pin }
//       The patient's private link and PIN (anonymous). Waiting room until the
//       clinician admits them, then a token for the call.
//   { who: 'staff', action: 'join' | 'state' | 'admit' | 'mode' | 'end', bookingId, mode? }
//       The booking's own clinician, signed in (Authorization: Bearer). 'end'
//       also closes the room so nobody can stay on.
//   { who: 'patient', token, pin, captions: true } / { who: 'staff', action: 'captions', bookingId }
//       Live captions: a 30-second Deepgram token for opening one caption
//       stream from this browser, ONLY while the patient's yes to
//       transcription stands and the call is on (not by phone). The account
//       key itself never leaves this server.
//
// No recording. Never logs the PIN, the link token or a call token.
// ---------------------------------------------------------------------------

import { createClient } from '@supabase/supabase-js';
import { guardSameOrigin } from './_lib/sameOrigin.js';
import { bearerToken, getCallerClient, supabaseUrl } from './_lib/supabaseServer.js';
import { callToken, closeRoom, livekitConfig, TOKEN_TTL_SECONDS } from './_lib/livekit.js';
import { deepgramKey, grantCaptionToken, TranscribeError } from './_lib/deepgram.js';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const STAFF_ACTIONS = new Set(['join', 'state', 'admit', 'mode', 'end', 'captions']);
const STAFF_RPC = {
  join: 'app_teleconsult_staff_join',
  state: 'app_teleconsult_staff_call_state',
  admit: 'app_teleconsult_admit',
  mode: 'app_teleconsult_set_call_mode',
  end: 'app_teleconsult_end_call',
  // Same check as the notes transcription: the clinician, the patient's yes, the call on.
  captions: 'app_teleconsult_recording_ok',
};

const CAPTION_WORDS = {
  no_consent: 'Captions need the patient\'s yes to turning the sound into text.',
  phone: 'Captions are not available during a phone call.',
  not_in_call: 'Captions start when the call is on.',
  signed: 'The note is signed, so the sound is no longer turned into text.',
  not_configured: 'Captions are not set up yet (no transcription account).',
  provider: 'Captions are not available right now. Try again in a moment.',
};

/** The yes has been checked: a temporary token from the transcription service. */
async function captionGrant(env, deps) {
  const key = deepgramKey(env);
  if (!key) return reply(503, { ok: false, error: 'captions_not_configured', message: CAPTION_WORDS.not_configured });
  try {
    const g = await grantCaptionToken(key, deps);
    return reply(200, { ok: true, captions: { token: g.token, expires_in: g.expires_in } });
  } catch (e) {
    const kind = e instanceof TranscribeError ? e.kind : 'provider';
    return reply(kind === 'key' ? 503 : 502, { ok: false, error: kind === 'key' ? 'captions_not_configured' : 'captions_unavailable',
      message: kind === 'key' ? CAPTION_WORDS.not_configured : CAPTION_WORDS.provider });
  }
}

function anonClient(env) {
  const url = supabaseUrl(env);
  const key = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || '';
  if (!url || !key) return null;
  return createClient(url, key, NO_SESSION);
}

const reply = (status, json) => ({ status, json });

/** A database error, in words the screen can show (never the raw SQL). */
function dbRefusal(error) {
  const msg = String(error?.message || '');
  if (error?.code === '42501' || /permission denied|Only .+ can hold|Your role|another hospital|Sign in again/i.test(msg)) {
    const shown = /^(Only .+ can hold this video consultation\.|Your role cannot do this in teleconsultations\.|This teleconsultation belongs to another hospital\.|Sign in again to use teleconsultations\.)$/.test(msg)
      ? msg : 'You cannot hold this video consultation.';
    return reply(403, { ok: false, error: 'not_allowed', message: shown });
  }
  if (/not found/i.test(msg)) return reply(404, { ok: false, error: 'not_found' });
  if (/function .* does not exist|Could not find the function/i.test(msg)) {
    return reply(503, { ok: false, error: 'not_installed', message: 'Video consultations are not switched on in the database yet.' });
  }
  return reply(502, { ok: false, error: 'server', message: 'The call service did not answer. Please try again.' });
}

/**
 * The whole decision, without the HTTP plumbing (injectable for tests).
 * deps: { env, anon?: client, caller?: (token) => client, roomService? }
 */
export async function handleTokenRequest(body, headers, deps = {}) {
  const env = deps.env || process.env;
  const b = body && typeof body === 'object' ? body : {};
  const cfg = livekitConfig(env);

  if (b.who === 'patient') {
    const token = typeof b.token === 'string' ? b.token : '';
    const pin = typeof b.pin === 'string' ? b.pin : '';
    if (!/^[0-9a-f]{64}$/.test(token)) return reply(400, { ok: false, error: 'invalid' });
    const db = deps.anon ?? anonClient(env);
    if (!db) return reply(503, { ok: false, error: 'not_configured' });
    if (b.captions === true) {
      // The patient's own yes to transcription (read only: p_allow NULL)…
      const rec = await db.rpc('app_teleconsult_patient_recording', { p_token: token, p_pin: pin, p_allow: null });
      if (rec.error) return dbRefusal(rec.error);
      if (!rec.data || rec.data.ok !== true) return reply(200, rec.data || { ok: false, error: 'invalid' });
      if (rec.data.recording !== true) return reply(200, { ok: false, error: 'no_consent', message: CAPTION_WORDS.no_consent });
      // …and the call is on, by video or sound (the join check, which also re-checks the PIN).
      const live = await db.rpc('app_teleconsult_patient_join', { p_token: token, p_pin: pin });
      if (live.error) return dbRefusal(live.error);
      if (!live.data || live.data.ok !== true) return reply(200, live.data || { ok: false, error: 'invalid' });
      if (live.data.state !== 'admitted') return reply(200, { ok: false, error: 'not_in_call', message: CAPTION_WORDS.not_in_call });
      if (live.data.call_mode === 'phone') return reply(200, { ok: false, error: 'phone', message: CAPTION_WORDS.phone });
      return captionGrant(env, deps);
    }
    const { data, error } = await db.rpc('app_teleconsult_patient_join', { p_token: token, p_pin: pin });
    if (error) return dbRefusal(error);
    if (!data || data.ok !== true) return reply(200, data || { ok: false, error: 'invalid' });
    if (data.state !== 'admitted') return reply(200, data);
    if (data.call_mode === 'phone') {
      return reply(200, { ok: true, state: 'phone', clinician_name: data.clinician_name, server_now: data.server_now });
    }
    if (!cfg) return reply(503, { ok: false, error: 'video_not_configured' });
    const jwt = await callToken(cfg, { room: data.room, identity: data.identity, name: data.name, staff: false });
    return reply(200, {
      ok: true, state: 'admitted', url: cfg.url, token: jwt, ttl: TOKEN_TTL_SECONDS,
      call_mode: data.call_mode, clinician_name: data.clinician_name, ends_at: data.ends_at, server_now: data.server_now,
    });
  }

  if (b.who === 'staff') {
    const action = typeof b.action === 'string' ? b.action : '';
    if (!STAFF_ACTIONS.has(action)) return reply(400, { ok: false, error: 'action' });
    const bookingId = typeof b.bookingId === 'string' ? b.bookingId.trim() : '';
    if (!bookingId || bookingId.length > 64) return reply(400, { ok: false, error: 'booking' });
    const bearer = headers?.bearer ?? null;
    if (!bearer) return reply(401, { ok: false, error: 'sign_in', message: 'Sign in to hold a video consultation.' });
    if (action === 'join' && !cfg) return reply(503, { ok: false, error: 'video_not_configured' });
    const db = deps.caller ? deps.caller(bearer) : getCallerClient(bearer, env);
    if (!db) return reply(503, { ok: false, error: 'not_configured' });
    const args = { p_booking: bookingId };
    if (action === 'mode') args.p_mode = typeof b.mode === 'string' ? b.mode : '';
    const { data, error } = await db.rpc(STAFF_RPC[action], args);
    if (error) {
      if (/JWT|jwt expired|invalid token/i.test(String(error.message || ''))) {
        return reply(401, { ok: false, error: 'sign_in', message: 'Your session has expired. Please sign in again.' });
      }
      return dbRefusal(error);
    }
    if (!data || data.ok !== true) {
      if (action === 'captions' && data && CAPTION_WORDS[data.error]) return reply(200, { ok: false, error: data.error, message: CAPTION_WORDS[data.error] });
      return reply(200, data || { ok: false, error: 'server' });
    }
    if (action === 'captions') return captionGrant(env, deps);
    if (action === 'join') {
      const jwt = await callToken(cfg, { room: data.room, identity: data.identity, name: data.name, staff: true });
      return reply(200, { ok: true, url: cfg.url, token: jwt, ttl: TOKEN_TTL_SECONDS, call: data.call });
    }
    if (action === 'end' || (action === 'mode' && args.p_mode === 'phone')) {
      const closed = await closeRoom(cfg, data.room, deps);
      return reply(200, { ok: true, room_closed: closed, call: data.call });
    }
    return reply(200, { ok: true, call: data.call });
  }

  return reply(400, { ok: false, error: 'who' });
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
    const out = await handleTokenRequest(body, { bearer: bearerToken(req) });
    res.status(out.status).json(out.json);
  } catch {
    res.status(500).json({ ok: false, error: 'server', message: 'The call service did not answer. Please try again.' });
  }
}
