/**
 * The practice's home-care settings: name and contacts printed on the plan
 * and agreement, the payment instructions shown on the patient link, the
 * default coordination fee and the notice / refund periods the agreement
 * quotes.
 *
 * Stored per device in localStorage (like the letter profile and the other
 * practice settings). Each link freezes what was set on the sending device,
 * so set them on the device the coordinator sends from.
 */

import type { HomeCareSettings } from './types';

export const SETTINGS_KEY = 'astrohealth.homeCare.settings.v1';

export const DEFAULT_SETTINGS: HomeCareSettings = {
  practiceName: 'AstroHEALTH Services',
  practiceAddress: 'Enugu, Nigeria',
  practicePhone: '+234 902 872 4839',
  practiceEmail: 'info.astrohealth@gmail.com',
  practiceWhatsApp: '',
  bankName: '',
  accountName: '',
  accountNumber: '',
  paymentNote: 'Use the patient\'s name as the payment reference and send the receipt to the coordinator.',
  defaultCoordinationFee: 0,
  defaultCoordinationBasis: 'one_off',
  visitCancellationHours: 24,
  terminationNoticeDays: 7,
  refundDays: 14,
  complaintsContact: 'the Practice Manager',
  emergencyNumber: '112',
  disputeVenue: 'Enugu State',
  safeguardingLead: '',
  safeguardingPhone: '',
};

type KV = Pick<Storage, 'getItem' | 'setItem'>;
const browser = (): KV | null => { try { return typeof window !== 'undefined' ? window.localStorage : null; } catch { return null; } };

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
      out[k] = k === 'defaultCoordinationBasis' && !['one_off', 'per_week', 'per_month'].includes(v) ? def : v.slice(0, 500);
    }
  }
  return out as unknown as HomeCareSettings;
}

export function loadSettings(store: KV | null = browser()): HomeCareSettings {
  try {
    const raw = store?.getItem(SETTINGS_KEY);
    return normaliseSettings(raw ? JSON.parse(raw) : {});
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: HomeCareSettings, store: KV | null = browser()): void {
  try { store?.setItem(SETTINGS_KEY, JSON.stringify(normaliseSettings(s))); } catch { /* storage full or blocked */ }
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
