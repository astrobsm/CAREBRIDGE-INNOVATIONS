/**
 * Staff ID card settings: what every card of the practice prints besides the
 * person. One row per hospital (or one 'practice' row) in the cloud table
 * staff_id_card_settings, changed only by members who may manage home care;
 * a copy is kept on the device so a card can be printed again offline.
 *
 * Pure (no storage here: see service.ts).
 */

/** Pictures: small PNG or JPEG data URLs, made on the device (see cardImages.ts). */
export const CARD_IMAGE_MAX_CHARS = 250_000;

export interface IdCardSettings {
  /** The practice's own logo; replaces the drawn logo when present. */
  logo: string | null;
  /** The authorised signatory's signature; a blank line when absent. */
  signature: string | null;
  signatoryName: string;
  signatoryTitle: string;
  tagline: string;
  /** The line in the blue footer (the website). */
  footer: string;
  /** How long a new card is valid for. */
  validityMonths: number;
}

/** The app's own address: the owner has not confirmed a separate website. */
export const DEFAULT_FOOTER = 'carebridge-innovations.vercel.app';

export const DEFAULT_CARD_SETTINGS: IdCardSettings = {
  logo: null,
  signature: null,
  signatoryName: 'Authorised Signatory',
  signatoryTitle: 'AstroHealth Services',
  tagline: 'Providing compassionate, professional healthcare at your home.',
  footer: DEFAULT_FOOTER,
  validityMonths: 12,
};

const IMAGE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;

/** A picture this app can print, or null. */
export function cardImage(v: unknown): string | null {
  return typeof v === 'string' && v.length <= CARD_IMAGE_MAX_CHARS && IMAGE.test(v) ? v : null;
}

const text = (v: unknown, def: string, max: number) => {
  if (typeof v !== 'string') return def;
  const t = v.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : def;
};

/** Settings merged over the defaults; anything missing or wrong falls back to the default. */
export function normaliseCardSettings(raw: unknown): IdCardSettings {
  const o = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const months = Number(o.validityMonths);
  return {
    logo: cardImage(o.logo),
    signature: cardImage(o.signature),
    signatoryName: text(o.signatoryName, DEFAULT_CARD_SETTINGS.signatoryName, 60),
    signatoryTitle: text(o.signatoryTitle, DEFAULT_CARD_SETTINGS.signatoryTitle, 60),
    tagline: text(o.tagline, DEFAULT_CARD_SETTINGS.tagline, 120),
    footer: text(o.footer, DEFAULT_CARD_SETTINGS.footer, 60),
    validityMonths: Number.isInteger(months) && months >= 1 && months <= 60 ? months : DEFAULT_CARD_SETTINGS.validityMonths,
  };
}

/** The settings row's id for a user: their hospital, or the practice-wide row. */
export const cardSettingsId = (hospitalId?: string | null): string => (hospitalId ?? '').trim() || 'practice';
