// ---------------------------------------------------------------------------
// LiveKit (the video service for teleconsultations), server side only.
// ---------------------------------------------------------------------------
// Configure in Vercel (Project -> Settings -> Environment Variables), never in
// the browser and never with a VITE_ prefix:
//   LIVEKIT_URL         wss://<project>.livekit.cloud
//   LIVEKIT_API_KEY     the LiveKit project's API key
//   LIVEKIT_API_SECRET  its secret: signs the 10-minute call tokens and checks
//                       the webhook's signature
//
// Without all three, the video endpoints answer 503 video_not_configured and
// the app offers the phone call instead. Nothing here records a call.
// ---------------------------------------------------------------------------

import { AccessToken, RoomServiceClient, TrackSource, WebhookReceiver } from 'livekit-server-sdk';

/** How long a call token is good for (to join; a joined call continues). */
export const TOKEN_TTL_SECONDS = 600;

/** The three settings, or null when any is missing. */
export function livekitConfig(env = process.env) {
  const url = String(env.LIVEKIT_URL || '').trim();
  const apiKey = String(env.LIVEKIT_API_KEY || '').trim();
  const apiSecret = String(env.LIVEKIT_API_SECRET || '').trim();
  if (!url || !apiKey || !apiSecret) return null;
  if (!/^wss?:\/\//i.test(url)) return null;
  return { url, apiKey, apiSecret };
}

/**
 * A token for one person in one room. Camera and microphone only; the
 * clinician may also share their screen. Nobody may record, change the room
 * or see a hidden participant.
 */
export async function callToken(cfg, { room, identity, name, staff }) {
  const at = new AccessToken(cfg.apiKey, cfg.apiSecret, {
    identity,
    name: String(name || '').slice(0, 60),
    ttl: TOKEN_TTL_SECONDS,
  });
  const sources = [TrackSource.CAMERA, TrackSource.MICROPHONE];
  if (staff) sources.push(TrackSource.SCREEN_SHARE);
  at.addGrant({
    room,
    roomJoin: true,
    roomCreate: false,
    roomAdmin: false,
    roomRecord: false,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
    canPublishSources: sources,
    canUpdateOwnMetadata: false,
    hidden: false,
  });
  return at.toJwt();
}

/** The REST host for a wss:// URL. */
export function restHost(url) {
  return String(url).replace(/^ws(s?):\/\//i, 'http$1://');
}

/** Close a room (everyone in it is disconnected). Never throws. */
export async function closeRoom(cfg, room, deps = {}) {
  if (!cfg || !room) return false;
  try {
    const client = deps.roomService ?? new RoomServiceClient(restHost(cfg.url), cfg.apiKey, cfg.apiSecret);
    await client.deleteRoom(room);
    return true;
  } catch {
    // Already gone (nobody joined, or LiveKit closed it when empty): fine.
    return false;
  }
}

/** Check the webhook's signature and read the event. Throws when it fails. */
export async function readWebhook(cfg, rawBody, authHeader, deps = {}) {
  const receiver = deps.receiver ?? new WebhookReceiver(cfg.apiKey, cfg.apiSecret);
  return receiver.receive(rawBody, authHeader);
}
