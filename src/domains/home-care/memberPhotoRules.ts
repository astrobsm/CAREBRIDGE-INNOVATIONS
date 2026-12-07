/**
 * Which headshot to show for a home-care team member (pure: the coordinator's
 * screens and, later, ID cards). The sources are read by memberPhotos.ts.
 */

import { normalisePhone, userHeadshot } from '../headshots/headshotRules';
import type { TeamMember } from './types';

/** The photos known for a team, by source, as data URLs. */
export interface TeamPhotoSources {
  /** home_care_member_photos of this enrolment, by member id. */
  byMember: Record<string, string>;
  /** home_care_member_photos of any enrolment, by normalised phone. */
  byPhone: Record<string, string>;
  /** home_care_team_profiles photos, by profile id. */
  byProfile: Record<string, string>;
  /** App users' avatars, by user id. */
  byUser: Record<string, string>;
}

export const emptyPhotoSources = (): TeamPhotoSources => ({ byMember: {}, byPhone: {}, byProfile: {}, byUser: {} });

/**
 * A team member's headshot as a data URL (or https address), or null. In
 * order: the app user's own photo, the photo they sent for this enrolment,
 * their join-form photo, then a photo sent for another patient from the same
 * phone. Pure: ID cards use it with the same sources.
 */
export function memberHeadshot(m: Pick<TeamMember, 'id' | 'userId' | 'profileId' | 'phone'>, s: TeamPhotoSources): string | null {
  if (m.userId && s.byUser[m.userId]) return s.byUser[m.userId];
  if (s.byMember[m.id]) return s.byMember[m.id];
  if (m.profileId && s.byProfile[m.profileId]) return s.byProfile[m.profileId];
  const phone = normalisePhone(m.phone);
  return phone && s.byPhone[phone] ? s.byPhone[phone] : null;
}

/** App users' photos, by id (from the local users table). */
export function userPhotoMap(users: { id: string; avatar?: string | null }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const u of users) { const src = userHeadshot(u); if (src) out[u.id] = src; }
  return out;
}
