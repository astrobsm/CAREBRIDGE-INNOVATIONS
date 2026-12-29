// ---------------------------------------------------------------------------
// Client helper for the server-side AI proxy (/api/ai-chat, /api/ai-vision).
// Every AI feature in AstroHEALTH is answered by Claude (Anthropic); the model
// and the key live on the server (api/_lib/claude.js), never in the browser.
// Every call carries the signed-in person's Supabase access token, which the
// functions verify before spending anything (see api/_lib/requireUser.js).
// ---------------------------------------------------------------------------

import { withAuthHeaders } from './authToken';

export interface ProxyChatArgs {
  prompt: string;
  system?: string;
  /** Upper bound on the reply; the server keeps it inside its own limits. */
  maxTokens?: number;
  /** Ask for a single JSON object back (the server extracts and validates it). */
  responseFormat?: { type: 'json_object' };
  /** How hard Claude thinks (server default: medium). 'low' suits extraction. */
  effort?: 'low' | 'medium' | 'high';
  /** Cancel the request (a timeout, or the sheet was closed). */
  signal?: AbortSignal;
}

/**
 * A failed AI request that carries the HTTP status, so a caller can tell a
 * passing problem (5xx, 408, 429: try again later) from a refusal. The
 * message is unchanged, so aiFailureReason reads it as before.
 */
export class AiHttpError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'AiHttpError';
    this.status = status;
  }
}

async function errorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const j = await res.json();
    if (j?.error) return j.error as string;
  } catch {
    /* ignore */
  }
  return `${fallback} (${res.status})`;
}

/**
 * Why an AI request failed, in words a clinician can act on. Callers used to
 * swallow the error and say only "did not respond", which hid a missing
 * server key (HTTP 501) behind what looked like a network problem.
 */
export function aiFailureReason(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e ?? '');
  if (/not configured|ANTHROPIC_API_KEY/i.test(msg)) return 'Assisted features are switched off on the server: the server key (ANTHROPIC_API_KEY) is not set in Vercel.';
  if (/sign in|\(401\)|unauthori[sz]ed/i.test(msg)) return 'Please sign in online again to use assisted features (this device is signed in offline or the session expired).';
  if (/key was refused|\(502\)/i.test(msg)) return 'The server\'s Anthropic key was refused. Check ANTHROPIC_API_KEY in Vercel.';
  if (/\(504\)|timed? ?out|took too long/i.test(msg)) return 'The assisted reading took too long. Please try again.';
  if (/\(429\)|rate limit|overloaded|\(529\)/i.test(msg)) return 'The assisted service is busy right now. Please try again in a minute.';
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) return 'No internet connection reached the server. Check the connection and try again.';
  return `The assisted request failed (${msg || 'no reason given'}).`;
}

/** Send a text request to Claude through the server proxy. Returns the text content. */
export async function proxyChat(args: ProxyChatArgs): Promise<string> {
  const res = await fetch('/api/ai-chat', {
    method: 'POST',
    headers: await withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({
      system: args.system ?? '',
      prompt: args.prompt,
      max_tokens: args.maxTokens,
      response_format: args.responseFormat,
      ...(args.effort ? { effort: args.effort } : {}),
    }),
    signal: args.signal,
  });
  if (!res.ok) throw new Error(await errorMessage(res, 'Assisted request failed'));
  const data = await res.json();
  return (data.content || '').trim();
}

/**
 * Claude reads images at up to about 1568 px on the long edge and refuses
 * anything over 5 MB, so a phone photo is resized and re-encoded as JPEG
 * before upload. That also makes the upload far quicker on mobile data.
 * Outside a browser (tests) the data URL is returned unchanged.
 */
export const AI_IMAGE_MAX_EDGE = 1568;

export async function prepareImageForAI(dataUrl: string, maxEdge = AI_IMAGE_MAX_EDGE): Promise<string> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return dataUrl;
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = dataUrl;
    });
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    // Already small and already JPEG: send as is.
    if (scale === 1 && /^data:image\/jpe?g;/i.test(dataUrl) && dataUrl.length < 4_000_000) return dataUrl;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.fillStyle = '#fff'; // transparent PNG regions become white, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch {
    return dataUrl; // the server still validates type and size
  }
}

/** Read the text in an image (handwritten or printed) with Claude vision. Returns '' if none. */
export async function proxyVision(imageDataUrl: string, medicalContext = true, signal?: AbortSignal): Promise<string> {
  const res = await fetch('/api/ai-vision', {
    method: 'POST',
    headers: await withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ imageDataUrl: await prepareImageForAI(imageDataUrl), medicalContext }),
    signal,
  });
  if (!res.ok) throw new AiHttpError(await errorMessage(res, 'Vision request failed'), res.status);
  const data = await res.json();
  return (data.text || '').trim();
}

/** At most this many photos go to Claude in one request (the derm & rheum review). */
export const AI_MAX_IMAGES = 3;
/** Several photos in one request stay well under the server's body limit at this size. */
export const AI_MULTI_IMAGE_EDGE = 1100;

/**
 * A structured question about up to three images, answered as one JSON
 * document (raw text; the caller validates it). Used by the derm & rheum
 * review, where the clinical text and the lesion photos go together.
 */
export async function proxyVisionJsonText(imageDataUrls: string[], system: string, userText: string, maxTokens?: number, signal?: AbortSignal): Promise<string> {
  const images = await Promise.all(imageDataUrls.slice(0, AI_MAX_IMAGES).map(u => prepareImageForAI(u, AI_MULTI_IMAGE_EDGE)));
  const res = await fetch('/api/ai-vision', {
    method: 'POST',
    headers: await withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ imageDataUrls: images, system, userText, jsonMode: true, max_tokens: maxTokens }),
    signal,
  });
  if (!res.ok) throw new AiHttpError(await errorMessage(res, 'Vision analysis failed'), res.status);
  const data = await res.json();
  return (data.text || '').trim();
}

/**
 * Ask a structured question about an image and get parsed JSON back.
 *
 * Unlike `proxyVision` (which is OCR — "what text is in this image"), this
 * sends a caller-supplied system prompt and asks Claude for a JSON document.
 * Used by the Wound Progress Monitor to enrich an on-device measurement with a
 * qualitative wound-bed assessment.
 *
 * Throws on transport/HTTP failure or unparseable output, so callers can decide
 * whether to degrade — the wound monitor treats any failure as "no enrichment"
 * and keeps its on-device result.
 */
export async function proxyVisionJson<T = unknown>(
  imageDataUrl: string,
  system: string,
  userText?: string,
  opts: { signal?: AbortSignal } = {}
): Promise<T> {
  const res = await fetch('/api/ai-vision', {
    method: 'POST',
    headers: await withAuthHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ imageDataUrl: await prepareImageForAI(imageDataUrl), system, userText, jsonMode: true }),
    signal: opts.signal,
  });
  if (!res.ok) throw new AiHttpError(await errorMessage(res, 'Vision analysis failed'), res.status);
  const data = await res.json();
  const raw = (data.text || '').trim();
  if (!raw) throw new Error('Vision analysis returned an empty response');
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new Error('Vision analysis returned malformed JSON');
  }
}
