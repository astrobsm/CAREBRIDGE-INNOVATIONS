// ---------------------------------------------------------------------------
// POST /api/teleconsult-readiness: which server keys are set, as yes/no only.
// ---------------------------------------------------------------------------
// For the hospital admin's "Ready to open?" list in Settings → Video
// consultations. The caller must be signed in (Authorization: Bearer) with an
// active account whose role may manage teleconsultations.
//
// The answer is booleans and nothing else: never a key, a part of a key, or
// its length.
// ---------------------------------------------------------------------------

import { guardSameOrigin } from './_lib/sameOrigin.js';
import { requireAppUser } from './_lib/requireUser.js';
import { livekitConfig } from './_lib/livekit.js';
import { deepgramKey } from './_lib/deepgram.js';

/** Mirrors teleconsultRoles('manage') in src/domains/teleconsult/permissions.ts (a test keeps them in step). */
export const MANAGE_ROLES = ['super_admin', 'hospital_admin'];

/** Whether each server setting is present. Booleans only. */
export function keysStatus(env = process.env) {
  return {
    video: livekitConfig(env) !== null,
    callHistory: String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim() !== '',
    transcription: deepgramKey(env) !== null,
  };
}

/** The whole request after the origin check (injectable for tests). deps: requireAppUser deps + env. */
export async function handleReadiness(req, res, deps = {}) {
  if (req.method !== 'POST') {
    res.status(405).json({ ok: false, error: 'method' });
    return;
  }
  const who = await requireAppUser(req, res, deps);
  if (!who) return;
  if (!MANAGE_ROLES.includes(String(who.appUser.role || ''))) {
    res.status(403).json({ ok: false, error: 'not_allowed', message: 'Only a hospital administrator can see this.' });
    return;
  }
  res.status(200).json({ ok: true, keys: keysStatus(deps.env || process.env) });
}

export default async function handler(req, res) {
  if (guardSameOrigin(req, res)) return;
  res.setHeader('Cache-Control', 'no-store');
  try {
    await handleReadiness(req, res);
  } catch {
    res.status(500).json({ ok: false, error: 'server' });
  }
}
