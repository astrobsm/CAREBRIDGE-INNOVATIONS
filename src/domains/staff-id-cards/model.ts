/**
 * What a card shows (draw.ts CardModel), built from an issued card or, for
 * the preview before issuing, from the person. Pure.
 */

import type { CardModel } from './draw';
import { verifyStaffUrl } from './route';
import type { CardSubject, StaffCardRow } from './rules';
import type { IdCardSettings } from './settings';

/** An issued card, as printed. The QR code needs the card's code (null: drawn as a placeholder). */
export function modelFromCard(c: StaffCardRow, settings: IdCardSettings, o: { token: string | null; origin: string }): CardModel {
  return {
    kind: c.kind,
    band: c.band,
    name: c.name,
    roleLabel: c.role_label,
    staffId: c.staff_id,
    phone: c.contact_phone,
    photo: c.photo_data ? `data:${c.photo_mime};base64,${c.photo_data}` : null,
    validUntil: c.expires_at,
    verifyUrl: o.token ? verifyStaffUrl(o.origin, o.token) : null,
    settings,
  };
}

/** Add whole months (the date the card expires, as the server counts it). */
export function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  const day = d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth() + months);
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  d.setUTCDate(Math.min(day, last));
  return d;
}

/** The card a person would get now (before the Staff ID is known). */
export function previewModel(s: CardSubject, o: { photo: string | null; roleLabel?: string; staffId?: string; settings: IdCardSettings; now?: Date; months?: number }): CardModel {
  const now = o.now ?? new Date();
  return {
    kind: s.kind,
    band: s.band,
    name: s.name || 'Name',
    roleLabel: (o.roleLabel ?? s.roleLabel).trim() || 'Role',
    staffId: o.staffId ?? (s.kind === 'team' ? 'AHS-HC-....' : 'AHS-ST-....'),
    phone: s.phone,
    photo: o.photo,
    validUntil: addMonths(now, o.months ?? o.settings.validityMonths).toISOString(),
    verifyUrl: null,
    settings: o.settings,
  };
}
