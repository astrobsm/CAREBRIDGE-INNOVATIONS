/**
 * The care team: app users or people typed in, each with a role, the lead
 * flag, visits, duties and fee; their invitation and answer; for a child, the
 * paediatric-competence tick; when the plan includes HIV, whether this
 * member's duty link carries it (off by default for non-clinical roles).
 */
import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Plus, Trash2 } from 'lucide-react';
import HeadshotThumb from '../../headshots/HeadshotThumb';
import { db } from '../../../database/db';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { hivDefaultFor, hivOn } from '../conditions';
import { naira, ownWeeks } from '../fees';
import { REGISTRATION_FLAG_TEXT, profileOptionLabel, registrationFlag, teamMemberFromProfile, type TeamProfileRow } from '../intakeMapping';
import { listDirectory } from '../intakeService';
import { emptyPhotoSources, fetchProfilePhoto, fetchTeamPhotos, memberHeadshot, userPhotoMap, type TeamPhotoSources } from '../memberPhotos';
import { paediatricCompetent } from '../lifecycle';
import { newMember } from '../model';
import { REGISTRATION_BODIES, TEAM_ROLES, TEAM_ROLE_LABEL, type HomeCareEnrolment, type TeamMember, type TeamRole } from '../types';
import type { HomeCareAgeGroup } from '../ageProfile';
import { Area, Num, Select, Text, Toggle, btn } from './ui';

const ROLE_OPTIONS = TEAM_ROLES.map(r => ({ id: r, label: TEAM_ROLE_LABEL[r] }));
const BODY_OPTIONS = REGISTRATION_BODIES.map(b => ({ id: b.id as string, label: b.label }));

export default function TeamEditor({ e, onChange, disabled, ageGroup }: {
  e: HomeCareEnrolment; onChange: (team: TeamMember[]) => void; disabled: boolean; ageGroup: HomeCareAgeGroup;
}) {
  const users = useLiveQuery(() => db.users.toArray(), []) ?? [];
  const active = useMemo(() => users.filter(u => u.isActive !== false).sort((a, b) => `${a.firstName} ${a.lastName}`.localeCompare(`${b.firstName} ${b.lastName}`)), [users]);
  const [role, setRole] = useState<TeamRole>('nurse');
  const [userId, setUserId] = useState('');
  const hiv = hivOn(e.plan.conditions);
  const child = ageGroup === 'child';
  // The approved team directory (from /home-care-join): online only, best effort.
  const online = useOnline();
  const [directory, setDirectory] = useState<TeamProfileRow[]>([]);
  const [profileId, setProfileId] = useState('');
  useEffect(() => {
    if (disabled || !online) return;
    let live = true;
    listDirectory().then(rows => { if (live) setDirectory(rows); }).catch(() => undefined);
    return () => { live = false; };
  }, [disabled, online]);
  // Headshots (never stored in the enrolment): app users' from the device, the rest from the server, best effort.
  const [serverPhotos, setServerPhotos] = useState<Omit<TeamPhotoSources, 'byUser'>>(emptyPhotoSources);
  const photoKey = e.team.map(m => `${m.id}:${m.profileId ?? ''}:${m.phone ?? ''}`).join('|');
  useEffect(() => {
    if (!online || e.team.length === 0) return;
    let live = true;
    fetchTeamPhotos(e.id, e.team).then(p => { if (live) setServerPhotos(p); }).catch(() => undefined);
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch only when who is in the team changes
  }, [online, e.id, photoKey]);
  const photos = useMemo<TeamPhotoSources>(() => ({ ...serverPhotos, byUser: userPhotoMap(users) }), [serverPhotos, users]);
  const [profilePhoto, setProfilePhoto] = useState<string | null>(null);
  useEffect(() => {
    setProfilePhoto(null);
    if (!profileId || !online) return;
    let live = true;
    fetchProfilePhoto(profileId).then(src => { if (live) setProfilePhoto(src); }).catch(() => undefined);
    return () => { live = false; };
  }, [profileId, online]);
  const inTeam = new Set(e.team.map(m => m.profileId).filter(Boolean));
  const addFromDirectory = () => {
    const row = directory.find(r => r.id === profileId);
    if (!row) return;
    const m = teamMemberFromProfile(row, globalThis.crypto.randomUUID());
    onChange([...e.team, { ...m, isLead: e.team.length === 0, shareHivInfo: hiv ? hivDefaultFor(m.role) : m.shareHivInfo }]);
    setProfileId('');
  };

  const set = (id: string, patch: Partial<TeamMember>) => onChange(e.team.map(m => {
    if (m.id !== id) return m;
    const next = { ...m, ...patch };
    if (patch.isLead) return next;
    return next;
  }).map(m => (patch.isLead && m.id !== id ? { ...m, isLead: false } : m)));

  const add = () => {
    const u = active.find(x => x.id === userId);
    const m = newMember({
      id: globalThis.crypto.randomUUID(), role, source: u ? 'app' : 'external', userId: u?.id,
      name: u ? `${u.firstName} ${u.lastName}`.trim() : '', phone: u?.phone, email: u?.email,
    });
    onChange([...e.team, { ...m, isLead: e.team.length === 0 }]);
    setUserId('');
  };

  return (
    <div className="space-y-3" data-testid="hc-team">
      {e.team.length === 0 && <p className="text-sm text-gray-600">No one yet. Add the nurse, doctor, physiotherapist and others below.</p>}
      {e.team.map(m => (
        <div key={m.id} className="rounded-lg border border-gray-200 p-3 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <HeadshotThumb src={memberHeadshot(m, photos)} name={m.name} testId={`hc-member-photo-${m.id}`} />
              <p className="font-medium text-gray-900">{m.name || 'Unnamed'} · {TEAM_ROLE_LABEL[m.role]}{m.isLead ? ' · lead' : ''}</p>
            </div>
            <button type="button" className={btn} disabled={disabled || !!m.invite} title={m.invite ? 'Invited: cannot remove (the link is on record)' : 'Remove'}
              onClick={() => onChange(e.team.filter(x => x.id !== m.id))} aria-label={`Remove ${m.name || 'member'}`}><Trash2 size={16} /></button>
          </div>
          <p className="text-xs text-gray-600">
            {m.source === 'app' ? 'App user' : 'External'}
            {m.invite ? ` · invited ${new Date(m.invite.sentAt).toLocaleDateString('en-GB')}` : ' · not invited'}
            {m.response ? ` · ${m.response.decision === 'accept' ? 'accepted' : 'declined'}` : m.invite ? ' · awaiting answer' : ''}
            {m.feePerVisit != null ? ` · ${naira(m.feePerVisit)}/visit (${m.feeSource === 'member' ? 'their fee' : 'set here'})` : ''}
            {ownWeeks(m) != null ? ` · ${ownWeeks(m)} week${ownWeeks(m) === 1 ? '' : 's'} only` : ''}
            {m.profileId ? ' · from the team directory' : ''}
          </p>
          {(() => {
            const flag = registrationFlag(m.registrationExpiresOn);
            return flag === 'expired' || flag === 'expiring'
              ? <p className="text-sm font-semibold text-red-700" data-testid={`hc-reg-${flag}-${m.id}`}>{REGISTRATION_FLAG_TEXT[flag]} ({m.registrationExpiresOn}): check a current licence before visits.</p>
              : null;
          })()}
          <fieldset disabled={disabled} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Select label="Role" value={m.role} options={ROLE_OPTIONS} onChange={r => set(m.id, { role: r, shareHivInfo: m.shareHivInfo ?? hivDefaultFor(r) })} />
            <Text label="Name" value={m.name} onChange={v => set(m.id, { name: v })} />
            {m.role === 'other' && <Text label="Role (describe)" value={m.roleDetail} onChange={v => set(m.id, { roleDetail: v })} />}
            <Text label="Phone (WhatsApp)" inputMode="tel" value={m.phone} onChange={v => set(m.id, { phone: v })} />
            <Select label="Registration body" value={m.registrationBody as string | undefined} options={BODY_OPTIONS} onChange={v => set(m.id, { registrationBody: v })} />
            <Text label="Registration number" value={m.registrationNumber} onChange={v => set(m.id, { registrationNumber: v })} />
            <Num label="Visits a week" value={m.visitsPerWeek} onChange={v => set(m.id, { visitsPerWeek: v })} />
            <Num label="Minutes per visit" value={m.visitMinutes} onChange={v => set(m.id, { visitMinutes: v })} />
            <Text label="When (days / times)" value={m.visitPattern} onChange={v => set(m.id, { visitPattern: v })} placeholder="Mon, Wed, Fri mornings" />
            <Num label="Fee per visit (₦)" value={m.feePerVisit} onChange={v => set(m.id, { feePerVisit: v, feeSource: 'coordinator' })} help="Or leave for the member to propose on their link." />
            <Num label="Weeks they work" value={m.weeks} onChange={v => set(m.id, { weeks: v })} testId={`hc-member-weeks-${m.id}`}
              help={ownWeeks(m) != null ? `From the start of care: fees and visits stop after week ${ownWeeks(m)}.` : 'Blank: the whole package. Set it when this member works fewer weeks (e.g. a nurse for the first week only).'} />
          </fieldset>
          <fieldset disabled={disabled} className="space-y-1">
            <Area label="Duties" value={m.duties} onChange={v => set(m.id, { duties: v })} rows={2} placeholder="e.g. Daily wound dressing, vital signs, medicines" />
            <Toggle checked={!!m.isLead} onChange={v => set(m.id, { isLead: v })}>Team lead / coordinator</Toggle>
            {child && (
              <Toggle checked={paediatricCompetent(m)} onChange={v => set(m.id, { paediatricCompetent: v })} testId={`hc-paed-${m.id}`}>
                Competent in paediatric care{m.response?.confirmations?.includes('paediatric_competence') ? ' (confirmed by them)' : ''}
              </Toggle>
            )}
            {hiv && (
              <Toggle checked={m.shareHivInfo ?? hivDefaultFor(m.role)} onChange={v => set(m.id, { shareHivInfo: v })} testId={`hc-hiv-${m.id}`}>
                Share the HIV section with this member{hivDefaultFor(m.role) ? '' : ' (not usually needed for this role)'}
              </Toggle>
            )}
          </fieldset>
        </div>
      ))}
      {!disabled && (
        <div className="rounded-lg border border-dashed border-gray-300 p-3 space-y-2">
          <p className="text-sm font-medium">Add a team member</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Select label="Role" value={role} options={ROLE_OPTIONS} onChange={setRole} />
            <Select label="App user (or leave blank for someone outside the app)" value={userId}
              options={active.map(u => ({ id: u.id, label: `${u.firstName} ${u.lastName} (${String(u.role).replace(/_/g, ' ')})` }))} onChange={setUserId} />
          </div>
          <button type="button" className={btn} onClick={add}><Plus size={16} className="inline mr-1" />Add</button>
        </div>
      )}
      {!disabled && directory.length > 0 && (
        <div className="rounded-lg border border-dashed border-teal-300 p-3 space-y-2" data-testid="hc-team-directory">
          <p className="text-sm font-medium">From the team directory</p>
          <Select label="Approved professional" value={profileId}
            options={directory.filter(r => !inTeam.has(r.id)).map(r => ({ id: r.id, label: profileOptionLabel(r) }))} onChange={setProfileId} />
          {profileId && (
            <div className="flex items-center gap-2 text-xs text-gray-600">
              <HeadshotThumb src={profilePhoto} name={directory.find(r => r.id === profileId)?.name ?? ''} large testId="hc-directory-photo" />
              {profilePhoto ? 'Their photo from the join form.' : 'No photo on their profile yet: they are asked for one when they open their link.'}
            </div>
          )}
          <p className="text-xs text-gray-600">Fills in their role, contact, registration, availability and the fee they asked for. Check and adjust before inviting.</p>
          <button type="button" className={btn} onClick={addFromDirectory} disabled={!profileId}><Plus size={16} className="inline mr-1" />Add from directory</button>
        </div>
      )}
    </div>
  );
}
