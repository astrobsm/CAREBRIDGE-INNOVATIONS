/**
 * Headshots of the home-care team, for the coordinator's screens (and, later,
 * ID cards). Cloud-only and online-only, best effort: the photos are never
 * copied into the enrolment's team JSON (enrolments sync to every device);
 * they are read on demand from
 *   home_care_team_profiles.photo_*   sent with the join form, and
 *   home_care_member_photos           sent from a member's invitation / visit link
 * (supabase/migrations/20261215100000_staff_headshots.sql). An app user's
 * photo is their users.avatar, already on the device.
 *
 * Every reader answers null / {} when the server cannot (offline, or the
 * migration not run yet) - a missing photo is never an error.
 */

import { headshotDataUrl, normalisePhone } from '../headshots/headshotRules';
import type { TeamPhotoSources } from './memberPhotoRules';
import { check, defaultDeps, ready, type Deps } from './homeCareService';
import { TEAM_PROFILES_TABLE } from './intakeService';
import type { TeamMember } from './types';

export { emptyPhotoSources, memberHeadshot, userPhotoMap, type TeamPhotoSources } from './memberPhotoRules';

export const MEMBER_PHOTOS_TABLE = 'home_care_member_photos';

type PhotoRow = { member_key?: string; member_phone_norm?: string | null; mime: string; data: string };

/** A join-form profile's headshot as a data URL, or null. */
export async function fetchProfilePhoto(profileId: string, deps: Partial<Deps> = {}): Promise<string | null> {
  try {
    const sb = ready({ ...defaultDeps(), ...deps });
    const rows = (await check(sb.from(TEAM_PROFILES_TABLE).select('photo_mime, photo_data').eq('id', profileId).limit(1))) as unknown as { photo_mime: string | null; photo_data: string | null }[] | null;
    const r = rows?.[0];
    return r ? headshotDataUrl(r.photo_mime, r.photo_data) : null;
  } catch { return null; }
}

/** The photos for an enrolment's team that are on the server (one round trip per source that is needed). */
export async function fetchTeamPhotos(enrolmentId: string, team: Pick<TeamMember, 'id' | 'userId' | 'profileId' | 'phone'>[], deps: Partial<Deps> = {}): Promise<Omit<TeamPhotoSources, 'byUser'>> {
  const out = { byMember: {} as Record<string, string>, byPhone: {} as Record<string, string>, byProfile: {} as Record<string, string> };
  let sb;
  try { sb = ready({ ...defaultDeps(), ...deps }); } catch { return out; }
  try {
    const rows = (await check(sb.from(MEMBER_PHOTOS_TABLE).select('member_key, mime, data').eq('enrolment_id', enrolmentId).limit(50))) as unknown as PhotoRow[] | null;
    for (const r of rows ?? []) { const src = headshotDataUrl(r.mime, r.data); if (src && r.member_key) out.byMember[r.member_key] = src; }
  } catch { /* not installed yet, or offline */ }
  const profileIds = [...new Set(team.filter(m => !out.byMember[m.id] && m.profileId).map(m => m.profileId as string))];
  if (profileIds.length) {
    try {
      const rows = (await check(sb.from(TEAM_PROFILES_TABLE).select('id, photo_mime, photo_data').in('id', profileIds))) as unknown as { id: string; photo_mime: string | null; photo_data: string | null }[] | null;
      for (const r of rows ?? []) { const src = headshotDataUrl(r.photo_mime, r.photo_data); if (src) out.byProfile[r.id] = src; }
    } catch { /* ignore */ }
  }
  const phones = [...new Set(team.filter(m => !out.byMember[m.id] && !(m.profileId && out.byProfile[m.profileId]))
    .map(m => normalisePhone(m.phone)).filter((p): p is string => !!p))];
  if (phones.length) {
    try {
      const rows = (await check(sb.from(MEMBER_PHOTOS_TABLE).select('member_phone_norm, mime, data').in('member_phone_norm', phones).order('updated_at', { ascending: false }).limit(50))) as unknown as PhotoRow[] | null;
      for (const r of rows ?? []) {
        const src = headshotDataUrl(r.mime, r.data);
        if (src && r.member_phone_norm && !out.byPhone[r.member_phone_norm]) out.byPhone[r.member_phone_norm] = src;
      }
    } catch { /* ignore */ }
  }
  return out;
}
