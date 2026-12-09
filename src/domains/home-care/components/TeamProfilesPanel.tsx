/**
 * Team profiles from the open link (/home-care-join): the list, and the
 * review sheet with everything submitted (the signature and its hash
 * re-checked), and the decisions:
 *
 *   Approve  optionally recording that the registration was verified, and
 *            when — the profile joins the TeamEditor directory;
 *   Reject   with a reason, and a polite WhatsApp message (an approved
 *            profile can be taken out of the directory the same way);
 *   Spam     (and back to pending);
 *   Call / WhatsApp.
 */
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CreditCard, MessageCircle, Phone, RefreshCw } from 'lucide-react';
import { AsyncButton, Sheet } from '../../../components/motion';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../patients/patientTimeline';
import { JOIN_CONSENTS, intakeHashMatches } from '../intake';
import {
  REGISTRATION_FLAG_TEXT, profileApprovedText, profileRejectText, profileSummary, registrationFlag, type ProfileStatus, type TeamProfileRow,
} from '../intakeMapping';
import { fetchProfilePhoto } from '../memberPhotos';
import HeadshotThumb from '../../headshots/HeadshotThumb';
import { approveProfile, intakeErrorMessage, listTeamProfiles, markProfileSpam, rejectProfile, restoreProfile } from '../intakeService';
import { loadSettings } from '../settings';
import { signatureSrc } from '../public/api';
import { TEAM_ROLE_LABEL } from '../types';
import { whatsAppUrl } from '../whatsapp';
import type { StaffUser } from './ApplicationsPanel';
import { Text, Toggle, btn, btnPrimary } from './ui';
import { subjectFromProfile } from '../../staff-id-cards/rules';

// The ID card sheet draws with jsPDF and the QR library: loaded when opened.
const StaffCardSheet = lazy(() => import('../../staff-id-cards/components/StaffCardSheet'));

const STATUS_TEXT: Record<ProfileStatus, string> = { pending: 'Pending', approved: 'In the directory', rejected: 'Rejected', spam: 'Spam' };
const TONE: Record<ProfileStatus, string> = {
  pending: 'bg-amber-50 text-amber-900', approved: 'bg-teal-100 text-teal-900', rejected: 'bg-gray-100 text-gray-700', spam: 'bg-red-50 text-red-800',
};
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nameOf = (u: StaffUser) => [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Coordinator';

export default function TeamProfilesPanel({ user, canManage, onPendingChange }: { user: StaffUser; canManage: boolean; onPendingChange?: (n: number) => void }) {
  const online = useOnline();
  const [rows, setRows] = useState<TeamProfileRow[]>([]);
  const [show, setShow] = useState<'pending' | 'approved' | 'all'>('pending');
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<TeamProfileRow | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const all = await listTeamProfiles();
      setRows(all); setError(null);
      onPendingChange?.(all.filter(r => r.status === 'pending').length);
    } catch (e) { setError(intakeErrorMessage(e)); } finally { setLoading(false); }
  }, [onPendingChange]);
  useEffect(() => { if (online) void refresh(); }, [online, refresh]);

  const list = rows.filter(r => show === 'all' || r.status === show);
  return (
    <div className="space-y-2" data-testid="hc-profiles">
      <div className="flex items-center gap-2 text-sm">
        {(['pending', 'approved', 'all'] as const).map(s => (
          <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}
            className={`px-3 min-h-[36px] rounded-full border ${show === s ? 'bg-teal-700 text-white border-teal-700' : 'bg-white border-gray-300'}`}>{s === 'pending' ? 'To review' : s === 'approved' ? 'Directory' : 'All'}</button>
        ))}
        <button type="button" className={`${btn} ml-auto`} onClick={() => void refresh()} disabled={!online || loading} aria-label="Refresh"><RefreshCw size={16} /></button>
      </div>
      {!online && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">Team profiles are read from the server: connect to the internet to see them.</p>}
      {error && <p className="rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-800">{error}</p>}
      {online && !error && list.length === 0 && <p className="text-sm text-gray-600">{loading ? 'Loading…' : 'Nothing here yet.'}</p>}
      <ul className="space-y-2">
        {list.map(r => {
          const flag = registrationFlag(r.registration_expires_on);
          return (
            <li key={r.id}>
              <button type="button" onClick={() => setOpen(r)} className="w-full text-left rounded-xl border border-gray-200 bg-white p-3 hover:border-teal-400">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{r.name}</span>
                  <span className={`text-xs rounded-full px-2 py-0.5 ${TONE[r.status]}`}>{STATUS_TEXT[r.status]}</span>
                </div>
                <p className="text-xs text-gray-600">
                  {TEAM_ROLE_LABEL[r.role] ?? r.role} · {r.home_area} · {r.reference} · {when(r.submitted_at)}
                  {(flag === 'expired' || flag === 'expiring') && <span className="text-red-700 font-semibold"> · {REGISTRATION_FLAG_TEXT[flag]}</span>}
                </p>
              </button>
            </li>
          );
        })}
      </ul>
      {open && <ProfileSheet row={open} user={user} canManage={canManage} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); void refresh(); }} />}
    </div>
  );
}

function ProfileSheet({ row, user, canManage, onClose, onChanged }: { row: TeamProfileRow; user: StaffUser; canManage: boolean; onClose: () => void; onChanged: () => void }) {
  const settings = useMemo(() => loadSettings(), []);
  const p = row.payload;
  const summary = useMemo(() => profileSummary(p), [p]);
  const hashOk = useMemo(() => intakeHashMatches(p), [p]);
  const flag = registrationFlag(row.registration_expires_on);
  const wa = whatsappNumber(row.phone);
  const actor = { id: user.id, name: nameOf(user) };
  const [mode, setMode] = useState<'view' | 'approve' | 'reject'>('view');
  const [verified, setVerified] = useState(false);
  const [verifiedOn, setVerifiedOn] = useState(new Date().toISOString().slice(0, 10));
  const [note, setNote] = useState('');
  const [reason, setReason] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [idCard, setIdCard] = useState(false);
  const sig = signatureSrc(p.signature?.data);
  // The headshot is read on its own (it is not in the list query): online, best effort.
  const [photo, setPhoto] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let live = true;
    fetchProfilePhoto(row.id).then(src => { if (live) setPhoto(src); }).catch(() => { if (live) setPhoto(null); });
    return () => { live = false; };
  }, [row.id]);

  const run = async (fn: () => Promise<void>, ok: string, text?: string) => {
    setBusy(true);
    try { await fn(); toast.success(ok); if (text) setMessage(text); else onChanged(); } catch (e) { toast.error(intakeErrorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet open onClose={onClose} label={`Team profile ${row.reference}`} size="lg">
      <div className="p-4 space-y-3" data-testid="hc-profile-sheet">
        <div className="flex gap-3 items-start">
          <HeadshotThumb src={photo ?? null} name={row.name} large testId="hc-profile-photo" />
          <div className="min-w-0">
          <h2 className="text-lg font-bold">{row.name}</h2>
          <p className="text-xs text-gray-600">{row.reference} · received {when(row.submitted_at)} · {STATUS_TEXT[row.status]}{row.reviewed_by_name ? ` by ${row.reviewed_by_name}` : ''}{row.decision_note ? ` — ${row.decision_note}` : ''}</p>
          {row.registration_verified_on && <p className="text-xs text-teal-800">Registration verified on {row.registration_verified_on}{row.verification_note ? ` — ${row.verification_note}` : ''}</p>}
          {(flag === 'expired' || flag === 'expiring') && <p className="text-sm font-semibold text-red-700">{REGISTRATION_FLAG_TEXT[flag]} ({row.registration_expires_on})</p>}
          {photo === null && <p className="text-xs text-gray-500">No photo was sent with this profile (it was sent before photos were asked for, or the photo could not be loaded). They are asked for one when they open a team link.</p>}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className={`${btn} inline-flex items-center gap-1`} href={`tel:${row.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} /> Call</a>
          {wa && <a className={`${btn} inline-flex items-center gap-1`} href={whatsAppUrl(`Hello ${row.name.split(' ')[0]}, this is ${actor.name} from ${settings.practiceName} about your home-care team profile ${row.reference}.`, wa)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp</a>}
          {canManage && row.status === 'approved' && <button type="button" className={`${btn} inline-flex items-center gap-1`} onClick={() => setIdCard(true)} data-testid="hc-profile-idcard"><CreditCard size={16} /> ID card</button>}
        </div>
        {idCard && (
          <Suspense fallback={null}>
            <StaffCardSheet subject={subjectFromProfile(row)} photo={photo ?? null} canManage={canManage} hospitalId={user.hospitalId} onClose={() => setIdCard(false)} />
          </Suspense>
        )}
        {summary.map(b => (
          <section key={b.title} className="rounded-lg border border-gray-200 p-2.5">
            <h3 className="text-sm font-semibold">{b.title}</h3>
            <ul className="text-sm text-gray-800 space-y-0.5">{b.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </section>
        ))}
        <section className="rounded-lg border border-gray-200 p-2.5 space-y-1">
          <h3 className="text-sm font-semibold">Declarations and signature</h3>
          <ul className="text-sm text-gray-800 list-disc pl-5">{JOIN_CONSENTS.filter(c => p.consents.includes(c.id)).map(c => <li key={c.id}>{c.text}</li>)}</ul>
          <p className="text-sm">Signed by <strong>{p.signature.signerName}</strong> on {when(row.submitted_at)} · consent text {row.consent_version}</p>
          {sig && <img src={sig} alt="Signature" className="h-20 border rounded bg-white" />}
          <p className={`text-xs ${hashOk ? 'text-gray-600' : 'text-red-700 font-semibold'}`}>SHA-256 {row.content_hash} — {hashOk ? 'matches the content above' : 'DOES NOT match the content: treat with caution'}</p>
          <p className="text-xs text-gray-500">Sent from {row.ip ?? 'unknown IP'} · {(row.user_agent ?? '').slice(0, 80)}</p>
        </section>

        {message ? (
          <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2">
            <a className={`${btnPrimary} inline-flex items-center gap-1`} href={whatsAppUrl(message, wa)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Send the message on WhatsApp</a>
            <button type="button" className={btn} onClick={onChanged}>Done</button>
          </div>
        ) : canManage && (
          <>
            {mode === 'view' && (
              <div className="flex flex-wrap gap-2">
                {row.status === 'pending' && <button type="button" className={btnPrimary} onClick={() => setMode('approve')}>Approve…</button>}
                {(row.status === 'pending' || row.status === 'approved') && <button type="button" className={btn} onClick={() => setMode('reject')}>{row.status === 'approved' ? 'Remove from directory…' : 'Reject…'}</button>}
                {row.status === 'pending' && <AsyncButton type="button" className={btn} busy={busy} onClick={() => void run(() => markProfileSpam(row.id, actor), 'Marked as spam')}>Spam</AsyncButton>}
                {row.status === 'spam' && <AsyncButton type="button" className={btn} busy={busy} onClick={() => void run(() => restoreProfile(row.id, actor), 'Back to pending')}>Not spam — back to pending</AsyncButton>}
              </div>
            )}
            {mode === 'approve' && (
              <div className="rounded-xl border-2 border-teal-300 p-3 space-y-2">
                {flag === 'expired' && <p className="text-sm text-red-700">The registration they gave has expired. Approve only if you have seen a current licence.</p>}
                <Toggle checked={verified} onChange={setVerified}>I checked the registration with the regulator / saw the current licence</Toggle>
                {verified && <Text label="Verified on" type="date" value={verifiedOn} onChange={setVerifiedOn} />}
                <Text label="Note (optional)" value={note} onChange={setNote} placeholder="e.g. NMCN portal checked; referee called" />
                <div className="flex gap-2">
                  <AsyncButton type="button" className={btnPrimary} busy={busy}
                    onClick={() => void run(() => approveProfile(row.id, { verifiedOn: verified ? verifiedOn : undefined, note }, actor), 'Added to the team directory', profileApprovedText(row, { practiceName: settings.practiceName, signedBy: actor.name }))}>
                    Approve
                  </AsyncButton>
                  <button type="button" className={btn} onClick={() => setMode('view')}>Back</button>
                </div>
              </div>
            )}
            {mode === 'reject' && (
              <div className="rounded-xl border border-gray-300 p-3 space-y-2">
                <Text label="Reason (shared with them)" value={reason} onChange={setReason} placeholder="e.g. We could not verify the registration" />
                <div className="flex gap-2">
                  <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!reason.trim()}
                    onClick={() => void run(() => rejectProfile(row.id, reason, actor), 'Rejected', profileRejectText(row, reason, { practiceName: settings.practiceName, signedBy: actor.name }))}>
                    {row.status === 'approved' ? 'Remove' : 'Reject'}
                  </AsyncButton>
                  <button type="button" className={btn} onClick={() => setMode('view')}>Back</button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}
