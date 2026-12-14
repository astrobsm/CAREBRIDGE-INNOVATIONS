/**
 * The practice's home-care settings: name and contacts printed on the plan
 * and agreement, the payment instructions shown on the patient link, the
 * default coordination fee and the notice / refund periods the agreement
 * quotes.
 *
 * SHARED by every device of the hospital: one row per hospital (cloud
 * home_care_settings, Dexie homeCareSettings, synced like the clinical
 * tables; settingsService.ts). Only a member who may manage home care changes
 * them (the server refuses anyone else). Last write wins by updatedAt.
 *
 * loadSettings() stays synchronous for its many callers: it reads this
 * device's cached copy of the shared row (localStorage), which the screens
 * refresh from the shared row whenever it changes (useSharedSettings). Until a
 * shared row exists, it falls back to the settings kept on this device before
 * they were shared (the old per-device key), so nothing changes on the day of
 * the update; the Settings screen then offers "Use this device's settings for
 * everyone". A device's old copy never silently replaces a shared row.
 */

import { BUILT_IN_ACCOUNT, DEFAULT_ASSESSMENT_FEE } from './paymentProof';
import type { HomeCareSettings, SharedHomeCareSettings } from './types';

/** The settings kept on this device before they were shared. */
export const SETTINGS_KEY = 'astrohealth.homeCare.settings.v1';
/** This device's cached copy of the shared row. */
export const SHARED_CACHE_KEY = 'astrohealth.homeCare.sharedSettings.v1';
/** The shared row's id when the user has no hospital. */
export const PRACTICE_SETTINGS_ID = 'practice';

export const DEFAULT_SETTINGS: HomeCareSettings = {
  practiceName: 'AstroHEALTH Services',
  practiceAddress: 'Enugu, Nigeria',
  practicePhone: '+234 902 872 4839',
  practiceEmail: 'info.astrohealth@gmail.com',
  practiceWhatsApp: '',
  // The practice's home-care account (owner, 7 Dec 2026). Built in so every
  // device shows it even if Settings was never saved; a blank saved value
  // falls back to these (normaliseSettings), a different saved value wins.
  ...BUILT_IN_ACCOUNT,
  paymentNote: 'Use the patient\'s name as the payment reference and send the receipt to the coordinator.',
  // The home assessment fee (owner, 14 Dec 2026); the application's welcome page quotes it.
  assessmentFee: DEFAULT_ASSESSMENT_FEE,
  defaultCoordinationFee: 0,
  defaultCoordinationBasis: 'one_off',
  visitCancellationHours: 12,
  terminationNoticeDays: 7,
  refundDays: 14,
  complaintsContact: 'the Practice Manager',
  emergencyNumber: '112',
  disputeVenue: 'Enugu, Enugu State',
  safeguardingLead: '',
  safeguardingPhone: '',
};

type KV = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;
const browser = (): KV | null => { try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; } };

/** Payment fields where a blank saved value means "use the built-in account". */
const BLANK_USES_DEFAULT = new Set(['bankName', 'accountName', 'accountNumber']);

/** Settings merged over the defaults; a bad or missing value falls back to the default. */
export function normaliseSettings(raw: unknown): HomeCareSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_SETTINGS } as Record<string, unknown>;
  for (const [k, def] of Object.entries(DEFAULT_SETTINGS)) {
    const v = o[k];
    if (typeof def === 'number') {
      const n = Number(v);
      if (v !== undefined && v !== '' && Number.isFinite(n) && n >= 0) out[k] = n;
    } else if (typeof v === 'string') {
      if (BLANK_USES_DEFAULT.has(k) && !v.trim()) continue;
      out[k] = k === 'defaultCoordinationBasis' && !['one_off', 'per_week', 'per_month'].includes(v) ? def : v.slice(0, 500);
    }
  }
  return out as unknown as HomeCareSettings;
}

/** The shared row's id for a user: their hospital, or the practice-wide row. */
export const sharedSettingsId = (hospitalId?: string | null): string => (hospitalId ?? '').trim() || PRACTICE_SETTINGS_ID;

const time = (iso?: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? t : 0; };

/** Last write wins: the newer of two copies of the shared row (a when equal). */
export function newerShared(a: SharedHomeCareSettings | null | undefined, b: SharedHomeCareSettings | null | undefined): SharedHomeCareSettings | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return time(b.updatedAt) > time(a.updatedAt) ? b : a;
}

/** A shared row as read from storage or the cloud, or null when it is not one. */
export function asShared(raw: unknown): SharedHomeCareSettings | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const at = (v: unknown) => (v instanceof Date ? v.toISOString() : typeof v === 'string' ? v : '');
  const updatedAt = at(r.updatedAt);
  if (typeof r.id !== 'string' || !r.id || !updatedAt) return null;
  return {
    id: r.id,
    hospitalId: typeof r.hospitalId === 'string' && r.hospitalId ? r.hospitalId : undefined,
    settings: normaliseSettings(r.settings),
    updatedBy: typeof r.updatedBy === 'string' ? r.updatedBy : '',
    updatedByName: typeof r.updatedByName === 'string' ? r.updatedByName : undefined,
    createdAt: at(r.createdAt) || updatedAt,
    updatedAt,
  };
}

/**
 * The shared row as this user saves it now. Its updatedAt is never earlier
 * than the copy it replaces (a phone whose clock is behind still wins over
 * what it was shown).
 */
export function buildShared(s: HomeCareSettings, o: { hospitalId?: string | null; actor: { id: string; name?: string }; now?: Date; prev?: SharedHomeCareSettings | null }): SharedHomeCareSettings {
  const now = (o.now ?? new Date()).getTime();
  const at = new Date(Math.max(now, time(o.prev?.updatedAt) + 1)).toISOString();
  const hospitalId = (o.hospitalId ?? '').trim() || undefined;
  return {
    id: sharedSettingsId(hospitalId),
    hospitalId,
    settings: normaliseSettings(s),
    updatedBy: o.actor.id,
    updatedByName: o.actor.name,
    createdAt: o.prev?.createdAt ?? at,
    updatedAt: at,
  };
}

export function readSharedCache(store: KV | null = browser()): SharedHomeCareSettings | null {
  try { const raw = store?.getItem(SHARED_CACHE_KEY); return raw ? asShared(JSON.parse(raw)) : null; } catch { return null; }
}

function writeSharedCache(rec: SharedHomeCareSettings | null, store: KV | null) {
  try {
    if (rec) store?.setItem(SHARED_CACHE_KEY, JSON.stringify(rec));
    else store?.removeItem?.(SHARED_CACHE_KEY);
  } catch { /* storage full or blocked */ }
}

/**
 * Bring this device's cache in line with the shared row of the active user
 * (`activeId` = sharedSettingsId(their hospital)): replaced when the row is
 * newer; dropped when it is another hospital's and the active one has no row
 * yet. Returns the cached row in force.
 */
export function refreshSharedCache(row: SharedHomeCareSettings | null | undefined, activeId: string, store: KV | null = browser()): SharedHomeCareSettings | null {
  const cached = readSharedCache(store);
  const own = row && row.id === activeId ? row : null;
  if (!own) {
    if (cached && cached.id !== activeId) { writeSharedCache(null, store); return null; }
    return cached;
  }
  const keep = cached && cached.id === activeId ? newerShared(cached, own) : own;
  if (keep !== cached) writeSharedCache(keep, store);
  return keep;
}

/** The settings kept on this device before they were shared, or null when it never had any. */
export function loadDeviceSettings(store: KV | null = browser()): HomeCareSettings | null {
  try {
    const raw = store?.getItem(SETTINGS_KEY);
    return raw ? normaliseSettings(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** The settings in force on this device: the shared row's copy, else this device's own, else the defaults. */
export function loadSettings(store: KV | null = browser()): HomeCareSettings {
  return readSharedCache(store)?.settings ?? loadDeviceSettings(store) ?? { ...DEFAULT_SETTINGS };
}

/** This device's own copy (the fallback used before settings were shared). */
export function saveSettings(s: HomeCareSettings, store: KV | null = browser()): void {
  try { store?.setItem(SETTINGS_KEY, JSON.stringify(normaliseSettings(s))); } catch { /* storage full or blocked */ }
}

/** Whether two sets of settings say the same thing. */
export function sameSettings(a: HomeCareSettings, b: HomeCareSettings): boolean {
  const x = normaliseSettings(a) as unknown as Record<string, unknown>;
  const y = normaliseSettings(b) as unknown as Record<string, unknown>;
  return Object.keys(DEFAULT_SETTINGS).every(k => x[k] === y[k]);
}

/** The safeguarding lead and phone to print (falls back to the complaints contact and the practice phone). */
export const safeguardingOf = (s: HomeCareSettings) => ({
  lead: s.safeguardingLead.trim() || s.complaintsContact.trim() || undefined,
  phone: s.safeguardingPhone.trim() || s.practicePhone.trim() || undefined,
});

/** What the owner still has to fill in before the patient link is useful. */
export function settingsGaps(s: HomeCareSettings): string[] {
  const out: string[] = [];
  if (!s.bankName.trim() || !s.accountNumber.trim() || !s.accountName.trim()) out.push('Bank payment details');
  if (!s.practicePhone.trim()) out.push('Practice phone');
  if (!s.safeguardingLead.trim()) out.push('Named safeguarding lead');
  return out;
}
