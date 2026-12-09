/**
 * Who a card is for, and their current headshot, read from where the app
 * keeps them: app staff from this device's users table (photo = users.avatar),
 * home-care team members from their team profile on the server (the join-form
 * photo, else a photo they sent from a team link with the same phone).
 */

import { db } from '../../database';
import { supabase } from '../../services/supabaseClient';
import { normalisePhone, headshotDataUrl, userHeadshot } from '../headshots/headshotRules';
import { MEMBER_PHOTOS_TABLE, fetchProfilePhoto } from '../home-care/memberPhotos';
import { TEAM_PROFILES_TABLE } from '../home-care/intakeService';
import { subjectFromProfile, subjectFromUser, type CardSubject, type StaffCardRow } from './rules';

/** A team member's headshot: their join-form photo, else the newest photo sent from a team link with the same phone. */
export async function teamMemberPhoto(profileId: string, phone: string | null): Promise<string | null> {
  const own = await fetchProfilePhoto(profileId);
  if (own) return own;
  const norm = normalisePhone(phone);
  if (!norm || !supabase) return null;
  try {
    const { data } = await supabase.from(MEMBER_PHOTOS_TABLE).select('mime, data').eq('member_phone_norm', norm).order('updated_at', { ascending: false }).limit(1);
    const r = (data as { mime: string; data: string }[] | null)?.[0];
    return r ? headshotDataUrl(r.mime, r.data) : null;
  } catch { return null; }
}

/** The person behind a card, with their headshot now (null when none is known). */
export async function subjectOfCard(c: StaffCardRow): Promise<{ subject: CardSubject; photo: string | null }> {
  const fallback: CardSubject = {
    kind: c.kind, subjectId: c.subject_id, name: c.name, roleLabel: c.role_label, phone: c.contact_phone,
    band: c.band, hospitalId: c.hospital_id, eligible: true,
  };
  if (c.kind === 'staff') {
    const u = await db.users.get(c.subject_id);
    return u ? { subject: subjectFromUser(u), photo: userHeadshot(u) } : { subject: fallback, photo: null };
  }
  try {
    if (!supabase) throw new Error('offline');
    const { data, error } = await supabase.from(TEAM_PROFILES_TABLE).select('id, name, role, phone, status, hospital_id').eq('id', c.subject_id).maybeSingle();
    if (error || !data) throw new Error('not found');
    const p = data as { id: string; name: string; role: string; phone: string; status: string; hospital_id: string | null };
    const subject = { ...subjectFromProfile(p), roleLabel: c.role_label };
    return { subject, photo: await teamMemberPhoto(p.id, p.phone) };
  } catch {
    return { subject: fallback, photo: null };
  }
}
