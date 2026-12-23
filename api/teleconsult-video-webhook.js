// ---------------------------------------------------------------------------
// POST /api/teleconsult-video-webhook — LiveKit tells us who joined and left.
// ---------------------------------------------------------------------------
// Set this URL in the LiveKit Cloud dashboard (Settings -> Webhooks):
//   https://<the app's domain>/api/teleconsult-video-webhook
// LiveKit signs every call with the project's API secret; anything unsigned or
// wrongly signed is refused. Each event is recorded once (LiveKit retries), in
// the booking's trail, without names. Nothing about the call's content is sent.
// Needs SUPABASE_SERVICE_ROLE_KEY (server only) to write the trail.
// ---------------------------------------------------------------------------

import { getServiceClient } from './_lib/supabaseServer.js';
import { livekitConfig, readWebhook } from './_lib/livekit.js';

const MAX_BODY = 64 * 1024;
const RECORDED = new Set(['participant_joined', 'participant_left', 'room_started', 'room_finished']);

/**
 * The exact bytes LiveKit sent (the signature covers them). The stream is read
 * first, before anything touches req.body (Vercel parses that lazily, from the
 * same stream). LiveKit sends application/webhook+json, which Vercel does not
 * parse, so a body that was buffered anyway arrives as a Buffer or a string.
 */
export async function rawBody(req) {
  const chunks = [];
  let size = 0;
  if (typeof req[Symbol.asyncIterator] === 'function' && req.readableEnded !== true) {
    for await (const chunk of req) {
      size += chunk.length;
      if (size > MAX_BODY) throw new Error('too_large');
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
  }
  if (size > 0) return Buffer.concat(chunks).toString('utf8');
  const b = req.body;
  if (typeof b === 'string') return b;
  if (Buffer.isBuffer(b)) return b.toString('utf8');
  return '';
}

/** deps: { env, receiver?, db? } — injectable for tests. */
export async function handleWebhook(body, authHeader, deps = {}) {
  const env = deps.env || process.env;
  const cfg = livekitConfig(env);
  if (!cfg) return { status: 503, json: { error: 'video_not_configured' } };
  if (!authHeader) return { status: 401, json: { error: 'unsigned' } };
  let event;
  try {
    event = await readWebhook(cfg, body, authHeader, deps);
  } catch {
    return { status: 401, json: { error: 'bad_signature' } };
  }
  const kind = String(event?.event || '');
  if (!RECORDED.has(kind)) return { status: 200, json: { ok: true, ignored: true } };
  const db = deps.db ?? getServiceClient(env);
  if (!db) return { status: 503, json: { error: 'not_configured' } };
  const { data, error } = await db.rpc('app_teleconsult_video_event', {
    p_id: String(event.id || ''),
    p_event: kind,
    p_room: String(event.room?.name || ''),
    p_identity: event.participant?.identity ? String(event.participant.identity) : null,
  });
  // A failure makes LiveKit retry later; the event id keeps it to one entry.
  if (error) return { status: 500, json: { error: 'not_recorded' } };
  return { status: 200, json: data || { ok: true } };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method' });
    return;
  }
  let body;
  try {
    body = await rawBody(req);
  } catch {
    res.status(413).json({ error: 'too_large' });
    return;
  }
  const auth = req.headers?.authorization ?? req.headers?.Authorization ?? '';
  try {
    const out = await handleWebhook(body, String(auth), {});
    res.status(out.status).json(out.json);
  } catch {
    res.status(500).json({ error: 'server' });
  }
}
