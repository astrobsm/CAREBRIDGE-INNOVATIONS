/**
 * Where and when a visit was recorded: distance from the patient's home and
 * the flags the coordinator sees. Pure; the server computes the same with the
 * same thresholds (supabase/migrations/20261206140000_home_care_visits.sql)
 * and its answer is the one stored.
 *
 *  away        even allowing for the phone's own stated accuracy, it was more
 *              than AWAY_THRESHOLD_M (300 m) from the home GPS:
 *              distance − accuracy > 300 m;
 *  poor fix    the accuracy itself is worse than POOR_ACCURACY_M (500 m), so
 *              the place cannot be confirmed either way;
 *  no location the phone refused or could not get a fix (the visit is still
 *              recorded, flagged);
 *  no home GPS the enrolment has no home GPS, so nothing can be checked.
 *
 * Clock: the phone's time at submit against the server's time at receipt;
 * more than CLOCK_SKEW_LIMIT_S (10 minutes) either way is flagged.
 */

import {
  AWAY_THRESHOLD_M, CLOCK_SKEW_LIMIT_S, LATE_ENTRY_HOURS, POOR_ACCURACY_M, SHORT_VISIT_SHARE, hasFix,
  type VisitFlag, type VisitLocation,
} from './visitTypes';

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Great-circle distance in metres (haversine). */
export function distanceM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const validLatLng = (lat: unknown, lng: unknown) =>
  typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)
  && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180 && !(lat === 0 && lng === 0);

export type PointCheck =
  | { kind: 'ok'; distanceM: number }
  | { kind: 'away'; distanceM: number }
  | { kind: 'poor_accuracy'; distanceM: number | null }
  | { kind: 'no_location' }
  | { kind: 'no_home'; distanceM: null };

/** One recorded point against the home. */
export function checkPoint(loc: VisitLocation | undefined | null, home: { lat: number; lng: number } | undefined | null): PointCheck {
  if (!hasFix(loc) || !validLatLng(loc.lat, loc.lng)) return { kind: 'no_location' };
  if (!home || !validLatLng(home.lat, home.lng)) return { kind: 'no_home', distanceM: null };
  const d = Math.round(distanceM(loc, home));
  const acc = Number.isFinite(loc.accuracyM) && loc.accuracyM >= 0 ? loc.accuracyM : 0;
  if (acc > POOR_ACCURACY_M) return { kind: 'poor_accuracy', distanceM: d };
  if (d - acc > AWAY_THRESHOLD_M) return { kind: 'away', distanceM: d };
  return { kind: 'ok', distanceM: d };
}

/** Seconds the phone's clock is BEHIND the server (negative = ahead). */
export const clockSkewSeconds = (deviceAt: string, serverAt: string) =>
  Math.round((Date.parse(serverAt) - Date.parse(deviceAt)) / 1000);

export const clockFlag = (skewSeconds: number | null | undefined) =>
  typeof skewSeconds === 'number' && Number.isFinite(skewSeconds) && Math.abs(skewSeconds) > CLOCK_SKEW_LIMIT_S;

export function durationMinutes(arriveAt: string, leaveAt: string): number | null {
  const a = Date.parse(arriveAt);
  const b = Date.parse(leaveAt);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return Math.round((b - a) / 60_000);
}

export interface VisitFlagInput {
  arrive: VisitLocation;
  leave?: VisitLocation | null;
  home?: { lat: number; lng: number } | null;
  arriveDeviceAt: string;
  leaveDeviceAt?: string | null;
  deviceSubmittedAt: string;
  serverAt: string;
  plannedMinutes?: number | null;
  anyRedFlag?: boolean;
}

/** Every flag a visit earns (the same rules as the server's). */
export function visitFlags(i: VisitFlagInput): { flags: VisitFlag[]; arriveDistanceM: number | null; leaveDistanceM: number | null; skew: number | null; minutes: number | null } {
  const flags = new Set<VisitFlag>();
  const a = checkPoint(i.arrive, i.home);
  const l = i.leave === undefined ? null : checkPoint(i.leave, i.home);
  const mark = (c: PointCheck | null, which: 'arrive' | 'leave') => {
    if (!c) return;
    if (c.kind === 'no_location') flags.add(which === 'arrive' ? 'no_location_arrive' : 'no_location_leave');
    else if (c.kind === 'away') flags.add(which === 'arrive' ? 'away_arrive' : 'away_leave');
    else if (c.kind === 'poor_accuracy') flags.add('poor_accuracy');
    else if (c.kind === 'no_home') flags.add('no_home_gps');
  };
  mark(a, 'arrive');
  mark(l, 'leave');
  const skew = clockSkewSeconds(i.deviceSubmittedAt, i.serverAt);
  if (clockFlag(skew)) flags.add('clock');
  const minutes = i.leaveDeviceAt ? durationMinutes(i.arriveDeviceAt, i.leaveDeviceAt) : null;
  if (i.leaveDeviceAt && Date.parse(i.serverAt) - Date.parse(i.leaveDeviceAt) - (Number.isFinite(skew) ? skew * 1000 : 0) > LATE_ENTRY_HOURS * 3_600_000) flags.add('late_entry');
  if (minutes != null && i.plannedMinutes && i.plannedMinutes > 0 && minutes < i.plannedMinutes * SHORT_VISIT_SHARE) flags.add('short_visit');
  if (i.anyRedFlag) flags.add('red_flag');
  const dist = (c: PointCheck | null) => (c && 'distanceM' in c ? c.distanceM ?? null : null);
  return { flags: [...flags], arriveDistanceM: dist(a), leaveDistanceM: dist(l), skew: Number.isFinite(skew) ? skew : null, minutes };
}

/** A maps link for a point (opens Google Maps / the phone's map app). */
export const mapUrl = (lat: number, lng: number) => `https://maps.google.com/?q=${lat.toFixed(6)},${lng.toFixed(6)}`;

export function distanceText(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return '';
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0)} km`;
}
