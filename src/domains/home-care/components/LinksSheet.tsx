/**
 * Send a link (a team member's duty link, or the plan + agreement to the
 * patient), see the links already sent, and review what came back.
 *
 * As in ward sharing: the link and the PIN are shown once, the WhatsApp
 * message carries the link only, the PIN goes separately. A new link to the
 * same recipient revokes the earlier one (server trigger) — the screen says
 * so before it is made.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { patientLines } from '../../medications/lines';
import FamilyLinkSection from '../family/FamilyLinkSection';
import { withDailyChart } from '../family/dailyChart';
import toast from 'react-hot-toast';
import { Copy, MessageCircle, RefreshCw } from 'lucide-react';
import { AsyncButton, Sheet } from '../../../components/motion';
import { copyText, useOnline } from '../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../patients/patientTimeline';
import { patientName, type PatientBasics } from '../documents';
import {
  createLink, decideSubmission, explainError, linkState, listLinks, listSubmissions, revokeLink, type CreatedLink, type ShareRow,
} from '../homeCareService';
import { acceptMemberResponse, acceptSignature, type Actor, type SubmissionRow } from '../model';
import { initialsOf, memberInviteText, patientPlanText, pinText, whatsAppUrl } from '../whatsapp';
import { SIGNER_CAPACITY_LABEL, TEAM_ROLE_LABEL, type HomeCareEnrolment, type HomeCareSettings, type MemberSubmissionPayload, type PatientSubmissionPayload } from '../types';
import { naira } from '../fees';
import { canSendPlan } from '../lifecycle';
import { signatureSrc } from '../public/api';
import { Num, Select, Text, btn, btnPrimary } from './ui';

const STATE_LABEL: Record<ReturnType<typeof linkState>, string> = {
  active: 'Open', locked: 'Locked (wrong PINs)', answered: 'Answered', expired: 'Expired', revoked: 'Withdrawn', replaced: 'Replaced by a newer link',
};

export default function LinksSheet({ open, onClose, e, patient, patientPhone, settings, actor, onEnrolment, onVisitLinks }: {
  open: boolean; onClose: () => void; e: HomeCareEnrolment; patient: PatientBasics; patientPhone?: string;
  settings: HomeCareSettings; actor: Actor & { name: string }; onEnrolment: (next: HomeCareEnrolment) => Promise<void>;
  /** Once care is active: open the team's visit-log links (visits/components/VisitLinksSheet). */
  onVisitLinks?: () => void;
}) {
  const online = useOnline();
  const [to, setTo] = useState<string>('patient');
  const [recipientName, setRecipientName] = useState('');
  const [recipientPhone, setRecipientPhone] = useState('');
  const [days, setDays] = useState<number | undefined>(14);
  const [made, setMade] = useState<(CreatedLink & { text: string; phone?: string | null; forWhat: string }) | null>(null);
  const [links, setLinks] = useState<ShareRow[]>([]);
  const [subs, setSubs] = useState<SubmissionRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [feeOverride, setFeeOverride] = useState<Record<string, number | undefined>>({});
  const [rejectNote, setRejectNote] = useState<Record<string, string>>({});
  const eRef = useRef(e);
  eRef.current = e;

  // "Home care giver: daily chart": the caregiver link (family/FamilyLinkSection) with every chart in the family's tasks.
  const CHART = '__daily_chart';
  const rx = useLiveQuery(() => db.prescriptions.where('patientId').equals(e.patientId).toArray(), [e.patientId]);
  const chart = useMemo(() => withDailyChart(e.plan?.careTasks ?? [], patientLines(rx ?? [], new Date()).active), [e.plan?.careTasks, rx]);
  const addChart = async () => {
    if (!chart.added.length || !e.plan) return;
    if (!window.confirm(`Add these to the family's tasks in the plan?\n\n${chart.added.join('\n')}`)) return;
    setBusy(true);
    try {
      await onEnrolment({ ...e, plan: { ...e.plan, careTasks: chart.tasks, careTasksChangedAt: new Date().toISOString() } });
      toast.success('Daily chart added: the caregiver link now records all of it');
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(false); }
  };

  const member = e.team.find(m => m.id === to);
  const existing = to === 'patient' ? e.patientLink : member?.invite;
  const sendGate = canSendPlan(e);

  const refresh = useCallback(async () => {
    try {
      const [l, s] = await Promise.all([listLinks(eRef.current.id), listSubmissions({ enrolmentId: eRef.current.id })]);
      setLinks(l); setSubs(s);
    } catch (err) { toast.error(explainError(err).message); }
  }, []);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  useEffect(() => { if (open && online) void refreshRef.current(); }, [open, online]);

  useEffect(() => {
    if (to === 'patient') { setRecipientName(''); setRecipientPhone(patientPhone ?? ''); }
    else { setRecipientName(member?.name ?? ''); setRecipientPhone(member?.phone ?? ''); }
  }, [to, member?.name, member?.phone, patientPhone]);

  const make = async () => {
    setBusy(true);
    try {
      const kind = to === 'patient' ? 'patient' : 'member';
      const c = await createLink({
        enrolment: e, kind, member, patient, settings, recipientName, recipientPhone, expiresInDays: days ?? 14, sharedBy: { id: actor.id, name: actor.name },
      });
      const sentAt = new Date().toISOString();
      const info = { shareId: c.shareId, sentAt, expiresAt: c.expiresAt.toISOString(), sentBy: actor.name };
      const next: HomeCareEnrolment = kind === 'patient'
        ? { ...e, patientLink: { ...info, contentHash: c.snapshot.contentHash } }
        : { ...e, team: e.team.map(m => (m.id === to ? { ...m, invite: info } : m)) };
      await onEnrolment(next);
      const text = kind === 'patient'
        ? patientPlanText(c.link, { recipientName, practiceName: settings.practiceName, coordinatorName: e.coordinatorName, expiresAt: c.expiresAt })
        : memberInviteText(c.link, { memberName: recipientName, roleLabel: member ? TEAM_ROLE_LABEL[member.role].toLowerCase() : 'team member', patientInitials: initialsOf(patientName(patient)), practiceName: settings.practiceName, coordinatorName: e.coordinatorName, expiresAt: c.expiresAt });
      setMade({ ...c, text, phone: whatsappNumber(recipientPhone), forWhat: kind === 'patient' ? 'home-care plan' : 'home-care assignment' });
      void refresh();
    } catch (err) {
      toast.error(explainError(err).message);
    } finally { setBusy(false); }
  };

  const decide = async (s: SubmissionRow, decision: 'accepted' | 'rejected') => {
    setBusy(true);
    try {
      const now = new Date();
      // Check the answer fits the plan before marking it accepted on the server.
      const next = decision === 'accepted'
        ? (s.kind === 'member' ? acceptMemberResponse(eRef.current, s, actor, now, feeOverride[s.id]) : acceptSignature(eRef.current, s, actor, now))
        : null;
      await decideSubmission(s.id, decision, actor, rejectNote[s.id]);
      if (next) await onEnrolment(next);
      toast.success(decision === 'accepted' ? 'Accepted into the plan' : 'Rejected');
      void refresh();
    } catch (err) {
      toast.error(err instanceof Error && !(err as { code?: string }).code ? err.message : explainError(err).message);
    } finally { setBusy(false); }
  };

  const recipients = [{ id: 'patient', label: 'The patient / family (plan + agreement)' }, { id: CHART, label: 'Home care giver: daily chart (vitals, medicines, meals, fluids, turning, nappies)' }, ...e.team.map(m => ({ id: m.id, label: `${m.name || 'Unnamed'} — ${TEAM_ROLE_LABEL[m.role]}` }))];
  const pending = subs.filter(s => s.status === 'pending');
  const nameOf = (key: string) => (key === 'patient' ? 'Patient' : e.team.find(m => m.id === key)?.name || 'Team member');

  return (
    <Sheet open={open} onClose={() => { setMade(null); onClose(); }} label="Links and answers" size="lg">
      <div className="p-4 space-y-4" data-testid="hc-links">
        <h2 className="text-lg font-bold">Links and answers</h2>
        {onVisitLinks && e.status === 'active' && (
          <button type="button" className={btnPrimary} onClick={onVisitLinks} data-testid="hc-open-visit-links">Visit links — for recording visits</button>
        )}
        {!online && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">Links need an internet connection.</p>}

        {made ? (
          <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="hc-made">
            <p className="font-semibold">Link ready — the PIN is shown only now</p>
            <p className="font-mono text-3xl tracking-[0.4em] text-center" data-testid="hc-pin-once">{made.pin}</p>
            <p className="text-xs break-all">{made.link}</p>
            <div className="flex flex-wrap gap-2">
              <a className={btnPrimary + ' inline-flex items-center gap-1'} href={whatsAppUrl(made.text, made.phone)} target="_blank" rel="noreferrer"><MessageCircle size={16} />Send link on WhatsApp</a>
              <button type="button" className={btn} onClick={async () => toast[(await copyText(made.link)) ? 'success' : 'error']('Link copied')}><Copy size={16} className="inline" /> Copy link</button>
              <a className={btn + ' inline-flex items-center'} href={whatsAppUrl(pinText(made.pin, made.forWhat), made.phone)} target="_blank" rel="noreferrer">Send PIN separately</a>
            </div>
            <p className="text-xs text-gray-700">Send the PIN by a call, an SMS or a separate message — never in the same message as the link. Valid until {made.expiresAt.toLocaleDateString('en-GB')}.</p>
            <button type="button" className={btn} onClick={() => setMade(null)}>Done</button>
          </div>
        ) : to === CHART ? (
          <div className="rounded-xl border border-gray-200 p-3 space-y-3" data-testid="hc-daily-chart">
            <p className="font-semibold">Send a link</p>
            <Select label="To" value={to} options={recipients} onChange={setTo} />
            <div className="rounded-lg bg-teal-50 border border-teal-200 p-3 text-sm space-y-2">
              <p>The caregiver records on their phone, with the time and their name: <strong>vital signs</strong>, <strong>medicines given</strong> (from the prescriptions), <strong>meals and how much was eaten</strong>, tube feeds and drinks, <strong>fluid intake and output</strong>, <strong>repositioning</strong> and <strong>nappy changes</strong>. Each entry shows on this home care record as soon as it is sent.</p>
              {e.status !== 'active' && <p className="text-amber-800">Caregiver links open once home care is active.</p>}
              {chart.added.length > 0 ? (
                <>
                  <p className="text-amber-900" data-testid="hc-daily-chart-missing">Not yet in the family's tasks: {chart.added.join(', ')}.</p>
                  <AsyncButton type="button" className={btnPrimary + ' w-full sm:w-auto whitespace-normal'} busy={busy} disabled={busy || !e.plan} onClick={() => void addChart()} data-testid="hc-daily-chart-add" workingLabel="Adding…">
                    Add the full daily chart
                  </AsyncButton>
                </>
              ) : <p className="text-teal-900" data-testid="hc-daily-chart-complete">Every chart is in the family's tasks.</p>}
            </div>
            <FamilyLinkSection e={e} patient={patient} settings={settings} actor={{ id: actor.id, name: actor.name }} online={online} />
          </div>
        ) : (
          <div className="rounded-xl border border-gray-200 p-3 space-y-2">
            <p className="font-semibold">Send a link</p>
            <Select label="To" value={to} options={recipients} onChange={setTo} />
            <div className="grid grid-cols-2 gap-2">
              <Text label="Recipient name" value={recipientName} onChange={setRecipientName} />
              <Text label="WhatsApp number" inputMode="tel" value={recipientPhone} onChange={setRecipientPhone} />
            </div>
            <Num label="Valid for (days, 1–30)" value={days} onChange={setDays} />
            {existing && <p className="text-xs text-amber-800 bg-amber-50 rounded p-2">A link was already sent on {new Date(existing.sentAt).toLocaleDateString('en-GB')}. A new one replaces it: the old link stops working.</p>}
            {to === 'patient' && e.team.length === 0 && <p className="text-xs text-amber-800">The plan has no team yet.</p>}
            {to === 'patient' && !sendGate.ok && <p className="text-sm text-red-800 bg-red-50 rounded p-2" data-testid="hc-send-blocked">{sendGate.reason}</p>}
            {to === 'patient' && sendGate.warning && <p className="text-xs text-amber-800 bg-amber-50 rounded p-2">{sendGate.warning}</p>}
            <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!online || busy || (to !== 'patient' && !member) || (to === 'patient' && !sendGate.ok)} onClick={() => void make()} workingLabel="Making the link…">
              Make link and PIN
            </AsyncButton>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="font-semibold">Answers to review ({pending.length})</p>
            <button type="button" className={btn} onClick={() => void refresh()} aria-label="Refresh"><RefreshCw size={16} /></button>
          </div>
          {pending.length === 0 && <p className="text-sm text-gray-600">Nothing waiting.</p>}
          {pending.map(s => (
            <div key={s.id} className="rounded-lg border border-gray-200 p-3 space-y-2" data-testid="hc-submission">
              {s.kind === 'member' ? (() => {
                const p = s.payload as MemberSubmissionPayload;
                return (
                  <>
                    <p className="text-sm"><strong>{p.name}</strong> ({nameOf(s.recipient_key)}) {p.decision === 'accept' ? 'accepts' : 'declines'} · {new Date(s.submitted_at).toLocaleString('en-GB')}</p>
                    <ul className="text-sm text-gray-700 list-disc pl-5">
                      {p.decision === 'accept' && <li>Fee: {naira(p.feePerVisit ?? 0)} per visit</li>}
                      {p.registrationNumber && <li>Registration: {p.registrationBody} {p.registrationNumber}</li>}
                      {p.availability && <li>Availability: {p.availability}</li>}
                      {p.declineReason && <li>Reason: {p.declineReason}</li>}
                      {p.notes && <li>Notes: {p.notes}</li>}
                      <li>Phone: {p.phone}</li>
                      {p.decision === 'accept' && <li>Confirmed: {p.confirmations.length} statement(s)</li>}
                    </ul>
                    {p.decision === 'accept' && <Num label="Agreed fee per visit (₦) — leave blank to accept theirs" value={feeOverride[s.id]} onChange={v => setFeeOverride(o => ({ ...o, [s.id]: v }))} />}
                  </>
                );
              })() : (() => {
                const p = s.payload as PatientSubmissionPayload;
                const src = signatureSrc(p.signature?.data);
                const stale = !!e.patientLink && e.patientLink.contentHash !== s.content_hash;
                return (
                  <>
                    <p className="text-sm">Agreement signed by <strong>{p.signer.name}</strong> — {SIGNER_CAPACITY_LABEL[p.signer.capacity]}{p.signer.relationship ? ` (${p.signer.relationship})` : ''} · {new Date(s.submitted_at).toLocaleString('en-GB')}</p>
                    {p.signer.reasonPatientNotSigning && <p className="text-sm">Why not the patient: {p.signer.reasonPatientNotSigning}</p>}
                    {p.signer.patientLacksCapacity && <p className="text-sm text-amber-800">Capacity concern: {p.signer.capacityConcern}</p>}
                    {p.signer.childAssent && <p className="text-sm">Child's assent: {p.signer.childAssent}</p>}
                    {src && <img src={src} alt="Signature" className="h-16 border rounded bg-white" />}
                    {stale && <p className="text-xs text-amber-800">This signature is for an earlier version of the plan: accept it only if nothing important changed; otherwise send the plan again.</p>}
                  </>
                );
              })()}
              <Text label="Reason (needed to reject)" value={rejectNote[s.id]} onChange={v => setRejectNote(o => ({ ...o, [s.id]: v }))} />
              <div className="flex gap-2">
                <AsyncButton type="button" className={btnPrimary} busy={busy} onClick={() => void decide(s, 'accepted')}>Accept into the plan</AsyncButton>
                <button type="button" className={btn} disabled={busy || !rejectNote[s.id]?.trim()} onClick={() => void decide(s, 'rejected')}>Reject</button>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-1">
          <p className="font-semibold">Links sent</p>
          {links.length === 0 && <p className="text-sm text-gray-600">None yet.</p>}
          {links.map(l => (
            <div key={l.id} className="flex items-center justify-between gap-2 text-sm text-gray-700">
              <span>{l.kind === 'patient' ? 'Patient' : (l.recipient_name || nameOf(l.recipient_key))} · {new Date(l.created_at).toLocaleDateString('en-GB')} · {STATE_LABEL[linkState(l)]} · opened {l.access_count}×</span>
              {(linkState(l) === 'active' || linkState(l) === 'locked') && (
                <button type="button" className={btn} disabled={busy} onClick={async () => {
                  try { await revokeLink(l.id); toast.success('Link withdrawn'); void refresh(); } catch (err) { toast.error(explainError(err).message); }
                }}>Withdraw</button>
              )}
            </div>
          ))}
        </div>
      </div>
    </Sheet>
  );
}
