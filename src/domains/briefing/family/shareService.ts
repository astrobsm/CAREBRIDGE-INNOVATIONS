/**
 * Family briefing links, staff side: create, list and revoke
 * (briefing_family_shares, supabase/migrations/20270102100000_briefing_family_shares.sql).
 *
 * The family sees a FROZEN copy built here, on the staff device, when the
 * link is made: the copy without HIV and without photographs (the caregiver
 * rule), with no presenter notes. A 4-digit PIN opens it, at most twice; the
 * raw token and PIN are returned once and kept nowhere. Online only.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { expiryDate, generatePin, generateSalt, generateToken, hashPin, sha256Hex, type ExpiryChoice } from '../../review-share/shareCrypto';
import { buildBriefing, type BriefingData } from '../buildBriefing';
import { toStored, type StoredBriefing } from '../stored';
import { familyBriefingUrl } from './route';

export const FAMILY_SHARES_TABLE = 'briefing_family_shares';
export const FAMILY_MIGRATION_FILE = 'supabase/migrations/20270102100000_briefing_family_shares.sql';
export const MAX_DECK_BYTES = 590_000;
export const FAMILY_MAX_VIEWS = 2;

/** What staff may read (never the token or PIN hash, never the deck). */
export const FAMILY_COLUMNS = 'id, patient_id, setting, patient_name, family_name, created_by_name, created_at, expires_at, revoked_at, revoked_reason, deck_at, max_views, view_count, last_viewed_at, locked_until';

export interface FamilyShareRow {
  id: string;
  patient_id: string;
  setting: 'ward' | 'home_care';
  patient_name: string | null;
  family_name: string | null;
  created_by_name: string | null;
  created_at: string;
  expires_at: string;
  revoked_at: string | null;
  revoked_reason: string | null;
  deck_at: string;
  max_views: number;
  view_count: number;
  last_viewed_at: string | null;
  locked_until: string | null;
}

export interface FamilyDeps {
  supabase: Pick<SupabaseClient, 'from'> | null;
  origin: string;
  now: () => Date;
  online: () => boolean;
  newId: () => string;
}

export class FamilyShareError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'too_large' | 'server') {
    super(message);
    this.name = 'FamilyShareError';
  }
}

export const OFFLINE_MESSAGE = 'Sharing with the family needs an internet connection. Connect and try again: nothing was shared.';

export function explainFamilyError(e: unknown): FamilyShareError {
  if (e instanceof FamilyShareError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new FamilyShareError('Your session is not signed in to the cloud, so the link could not be made. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || /does not exist|schema cache/i.test(msg)) {
    return new FamilyShareError(`Family links are not set up on the server yet. An administrator must run ${FAMILY_MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new FamilyShareError(OFFLINE_MESSAGE, 'offline');
  if (/expire within 30 days/i.test(msg)) return new FamilyShareError('A family link can last at most 30 days.', 'server');
  return new FamilyShareError(`The link could not be saved: ${msg || 'unknown error'}`, 'server');
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainFamilyError(e); }
  if (res.error) throw explainFamilyError(res.error);
  return res.data;
}

function ready(d: FamilyDeps) {
  if (!d.online()) throw new FamilyShareError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new FamilyShareError('Family links need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

/** Sections for the care team only: reports, documents and the full record are explained to the family by a clinician, not sent. */
export const TEAM_ONLY_SECTIONS = new Set(['reports', 'documents', 'course', 'record']);

/** The family's copy: without HIV, without photographs, without presenter notes, without the team-only record. */
export function familyDeck(data: BriefingData, now: Date): StoredBriefing {
  const stored = toStored(buildBriefing({ ...data, hiv: false, record: undefined }, now));
  return { ...stored, audience: 'family', slides: stored.slides.filter(s => !TEAM_ONLY_SECTIONS.has(s.section)).map(s => ({ ...s, notes: [] })) };
}

export interface CreateFamilyShareInput {
  data: BriefingData;
  familyName?: string;
  expiry: ExpiryChoice;
  sharedById?: string;
  sharedByName?: string;
  /** Staff confirmed the patient (or guardian) agreed to share with this family member. */
  consent: boolean;
}

export interface CreatedFamilyShare { id: string; link: string; pin: string; expiresAt: Date; patientName: string }

export async function createFamilyShare(input: CreateFamilyShareInput, deps: FamilyDeps): Promise<CreatedFamilyShare> {
  if (!input.consent) throw new FamilyShareError('Confirm that the patient agreed to share the briefing with the family first.', 'server');
  const sb = ready(deps);
  const now = deps.now();
  const deck = familyDeck(input.data, now);
  if (new TextEncoder().encode(JSON.stringify(deck)).length > MAX_DECK_BYTES) {
    throw new FamilyShareError('This briefing is too large to share as one link. Please tell the developer.', 'too_large');
  }
  const d = input.data;
  const scope = d.setting === 'ward' ? d.admission?.id : d.enrolment?.id;
  const hospital = (d.setting === 'ward' ? d.admission?.hospitalId : d.enrolment?.hospitalId) ?? d.patient.registeredHospitalId ?? null;
  const token = generateToken();
  const pin = generatePin();
  const salt = generateSalt();
  const id = deps.newId();
  const expiresAt = expiryDate(input.expiry, now);
  await check(sb.from(FAMILY_SHARES_TABLE).insert({
    id, token_hash: await sha256Hex(token), pin_hash: await hashPin(salt, pin), pin_salt: salt,
    patient_id: d.patient.id, hospital_id: hospital, setting: d.setting, scope_id: scope ?? null,
    patient_name: deck.patientName, family_name: input.familyName?.trim() || null,
    created_by: input.sharedById || 'unknown', created_by_name: input.sharedByName?.trim() || null, consent_confirmed_at: now.toISOString(),
    expires_at: expiresAt.toISOString(), deck, deck_at: now.toISOString(),
  }));
  return { id, link: familyBriefingUrl(deps.origin, token), pin, expiresAt, patientName: deck.patientName };
}

export async function listFamilyShares(patientId: string, deps: FamilyDeps): Promise<FamilyShareRow[]> {
  const sb = ready(deps);
  const rows = await check(sb.from(FAMILY_SHARES_TABLE).select(FAMILY_COLUMNS).eq('patient_id', patientId).order('created_at', { ascending: false }).limit(50) as unknown as PromiseLike<{ data: FamilyShareRow[]; error: unknown }>);
  return rows ?? [];
}

export async function revokeFamilyShare(id: string, deps: FamilyDeps): Promise<void> {
  const sb = ready(deps);
  await check(sb.from(FAMILY_SHARES_TABLE).update({ revoked_at: deps.now().toISOString(), revoked_reason: 'revoked' }).eq('id', id) as unknown as PromiseLike<{ data: unknown; error: unknown }>);
}

export type FamilyShareStatus = 'active' | 'used_up' | 'expired' | 'revoked' | 'locked';

export function familyShareStatus(r: Pick<FamilyShareRow, 'revoked_at' | 'expires_at' | 'view_count' | 'max_views' | 'locked_until'>, now: Date = new Date()): FamilyShareStatus {
  if (r.revoked_at) return 'revoked';
  if (new Date(r.expires_at).getTime() <= now.getTime()) return 'expired';
  if (r.view_count >= r.max_views) return 'used_up';
  if (r.locked_until && new Date(r.locked_until).getTime() > now.getTime()) return 'locked';
  return 'active';
}

export const STATUS_LABEL: Record<FamilyShareStatus, string> = {
  active: 'Can still open', used_up: 'Opened twice: used up', expired: 'Expired', revoked: 'Cancelled', locked: 'Locked (wrong PINs)',
};

/**
 * A WhatsApp message carrying the LINK only: the PIN goes by another route
 * (said in person or by phone). Staff press send themselves.
 */
export function familyWhatsAppUrl(link: string, opts: { familyName?: string; patientName: string; expiresAt: Date }): string {
  const who = opts.familyName?.trim() ? `Dear ${opts.familyName.trim()}, ` : '';
  const until = opts.expiresAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const text = `${who}here is the care briefing for ${opts.patientName} from AstroHEALTH. It opens twice, with the PIN we gave you, until ${until}. Please keep it confidential.\n${link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export const defaultFamilyDeps = async (): Promise<FamilyDeps> => {
  const { supabase } = await import('../../../services/supabaseClient');
  return {
    supabase,
    origin: typeof window !== 'undefined' ? window.location.origin : '',
    now: () => new Date(),
    online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
    newId: () => (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`),
  };
};
