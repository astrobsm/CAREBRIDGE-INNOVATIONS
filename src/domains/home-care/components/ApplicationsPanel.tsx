/**
 * Applications from the open link (/home-care-apply): the list, and the
 * review sheet with everything submitted (and the signature, with its hash
 * re-checked), and the decisions:
 *
 *   Fee      the home assessment fee: the receipts the family uploaded
 *            (confirm against the bank, or "not received" with a reason),
 *            or "paid another way" with a note. Accepting needs the fee
 *            confirmed (owner, 14 Dec 2026; the server refuses otherwise).
 *
 *   Accept   find the patient among existing records (hospital number,
 *            phone, name + date of birth) or register a new one
 *            (registerNewPatient — never silently: when candidates exist the
 *            coordinator confirms none of them is the patient), then create
 *            the DRAFT enrolment prefilled from the application with the
 *            needs assessment as its first step, link the three, and open it.
 *   Decline  with a reason, and a polite WhatsApp message to the applicant.
 *   Spam     (and back to pending if that was a mistake).
 *   Call / WhatsApp the applicant.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { MessageCircle, Phone, RefreshCw } from 'lucide-react';
import { db } from '../../../database/db';
import { AsyncButton, Sheet } from '../../../components/motion';
import { useOnline } from '../../review-share/components/ShareForReviewSheet';
import { whatsappNumber } from '../../patients/patientTimeline';
import { registerNewPatient } from '../../patients/services/registration';
import { ageProfile } from '../ageProfile';
import { saveEnrolment } from '../homeCareService';
import { APPLY_CONSENTS, intakeHashMatches } from '../intake';
import {
  applicantContact, applicationSummary, assessmentFromApplication, assessmentInviteText, declineText, enrolmentFromApplication, feeBlocksAccept, feeChip, feeConfirmedText, feeRequestText,
  matchCandidates, registrationInputFrom, type ApplicationRow, type ApplicationStatus,
} from '../intakeMapping';
import { acceptApplication, declineApplication, intakeErrorMessage, listApplications, markApplicationSpam, restoreApplication } from '../intakeService';
import { newEnrolment } from '../model';
import { loadSettings } from '../settings';
import { signatureSrc } from '../public/api';
import { whatsAppUrl } from '../whatsapp';
import { naira } from '../fees';
import { applicationsWithPendingProofs, confirmApplicationFee, confirmProof, proofErrorMessage } from '../proofService';
import ProofReview, { useProofs } from './ProofReview';
import AckButtons from './AckButtons';
import { ackFromApplication } from '../receipt';
import type { PlannedVisit } from '../intakeMapping';
import { plannedVisitText } from '../intakeMapping';
import type { HomeCareSettings } from '../types';
import { Text, btn, btnPrimary } from './ui';

export interface StaffUser { id: string; firstName?: string; lastName?: string; role?: string; hospitalId?: string; phone?: string }

const STATUS_TEXT: Record<ApplicationStatus, string> = { pending: 'Pending', accepted: 'Accepted', declined: 'Declined', spam: 'Spam' };
const TONE: Record<ApplicationStatus, string> = {
  pending: 'bg-amber-50 text-amber-900', accepted: 'bg-teal-100 text-teal-900', declined: 'bg-gray-100 text-gray-700', spam: 'bg-red-50 text-red-800',
};
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nameOf = (u: StaffUser) => [u.firstName, u.lastName].filter(Boolean).join(' ') || 'Coordinator';

export default function ApplicationsPanel({ user, canManage, onPendingChange }: { user: StaffUser; canManage: boolean; onPendingChange?: (n: number) => void }) {
  const online = useOnline();
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [show, setShow] = useState<'pending' | 'all'>('pending');
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<Set<string>>(new Set());
  const open = rows.find(r => r.id === openId) ?? null;

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const all = await listApplications();
      setRows(all); setError(null);
      onPendingChange?.(all.filter(r => r.status === 'pending').length);
      if (all.some(r => r.fee_status)) setReceipts(await applicationsWithPendingProofs().catch(() => new Set<string>()));
    } catch (e) { setError(intakeErrorMessage(e)); } finally { setLoading(false); }
  }, [onPendingChange]);
  useEffect(() => { if (online) void refresh(); }, [online, refresh]);

  const list = rows.filter(r => show === 'all' || r.status === 'pending');
  return (
    <div className="space-y-2" data-testid="hc-applications">
      <div className="flex items-center gap-2 text-sm">
        {(['pending', 'all'] as const).map(s => (
          <button key={s} type="button" aria-pressed={show === s} onClick={() => setShow(s)}
            className={`px-3 min-h-[36px] rounded-full border ${show === s ? 'bg-teal-700 text-white border-teal-700' : 'bg-white border-gray-300'}`}>{s === 'pending' ? 'To review' : 'All'}</button>
        ))}
        <button type="button" className={`${btn} ml-auto`} onClick={() => void refresh()} disabled={!online || loading} aria-label="Refresh"><RefreshCw size={16} /></button>
      </div>
      {!online && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2 text-sm">Applications are read from the server: connect to the internet to see them.</p>}
      {error && <p className="rounded-lg bg-red-50 border border-red-200 p-2 text-sm text-red-800">{error}</p>}
      {online && !error && list.length === 0 && <p className="text-sm text-gray-600">{loading ? 'Loading…' : show === 'pending' ? 'No applications waiting.' : 'No applications yet.'}</p>}
      <ul className="space-y-2">
        {list.map(r => {
          const chip = r.status === 'pending' ? feeChip(r, receipts.has(r.id)) : null;
          return (
          <li key={r.id}>
            <button type="button" onClick={() => setOpenId(r.id)} className="w-full text-left rounded-xl border border-gray-200 bg-white p-3 hover:border-teal-400">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold">{r.patient_name}</span>
                <span className="flex gap-1">
                  {chip && <span className={`text-xs rounded-full px-2 py-0.5 ${chip.tone}`} data-testid="hc-app-fee-chip">{chip.text}</span>}
                  <span className={`text-xs rounded-full px-2 py-0.5 ${TONE[r.status]}`}>{STATUS_TEXT[r.status]}</span>
                </span>
              </div>
              <p className="text-xs text-gray-600">{r.reference} · {when(r.submitted_at)} · {[r.lga, r.state].filter(Boolean).join(', ')} · {r.care_needs.length} need(s){r.applicant_role !== 'patient' && r.applicant_name ? ` · by ${r.applicant_name}` : ''}</p>
            </button>
          </li>
          );
        })}
      </ul>
      {open && <ApplicationSheet row={open} user={user} canManage={canManage} onClose={() => setOpenId(null)} onChanged={() => { setOpenId(null); void refresh(); }} onRefresh={() => void refresh()} />}
    </div>
  );
}

function ApplicationSheet({ row, user, canManage, onClose, onChanged, onRefresh }: { row: ApplicationRow; user: StaffUser; canManage: boolean; onClose: () => void; onChanged: () => void; onRefresh: () => void }) {
  const navigate = useNavigate();
  const settings = useMemo(() => loadSettings(), []);
  const app = row.payload;
  const summary = useMemo(() => applicationSummary(app), [app]);
  const hashOk = useMemo(() => intakeHashMatches(app), [app]);
  const contact = applicantContact(row);
  const wa = whatsappNumber(contact.phone);
  const actor = { id: user.id, name: nameOf(user) };
  const [mode, setMode] = useState<'view' | 'accept' | 'decline'>('view');
  const [reason, setReason] = useState('');
  const [declined, setDeclined] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const sig = signatureSrc(app.signature?.data);
  const consents = APPLY_CONSENTS.filter(c => app.consents.includes(c.id));

  const decline = async () => {
    setBusy(true);
    try {
      await declineApplication(row.id, reason, actor);
      setDeclined(declineText(row, reason, { practiceName: settings.practiceName, practicePhone: settings.practicePhone, signedBy: actor.name }));
      toast.success('Application declined');
    } catch (e) { toast.error(intakeErrorMessage(e)); } finally { setBusy(false); }
  };
  const spam = async () => {
    setBusy(true);
    try { await markApplicationSpam(row.id, actor); toast.success('Marked as spam'); onChanged(); } catch (e) { toast.error(intakeErrorMessage(e)); } finally { setBusy(false); }
  };
  const restore = async () => {
    setBusy(true);
    try { await restoreApplication(row.id, actor); toast.success('Back to pending'); onChanged(); } catch (e) { toast.error(intakeErrorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <Sheet open onClose={onClose} label={`Application ${row.reference}`} size="lg">
      <div className="p-4 space-y-3" data-testid="hc-application-sheet">
        <div>
          <h2 className="text-lg font-bold">{row.patient_name}</h2>
          <p className="text-xs text-gray-600">{row.reference} · received {when(row.submitted_at)} · {STATUS_TEXT[row.status]}{row.reviewed_by_name ? ` by ${row.reviewed_by_name}` : ''}{row.decision_note ? ` — ${row.decision_note}` : ''}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {contact.phone && <a className={`${btn} inline-flex items-center gap-1`} href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}><Phone size={16} /> Call {contact.name.split(' ')[0]}</a>}
          {wa && <a className={`${btn} inline-flex items-center gap-1`} href={whatsAppUrl(`Hello ${contact.name.split(' ')[0]}, this is ${actor.name} from ${settings.practiceName} about your home-care application ${row.reference}.`, wa)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> WhatsApp</a>}
        </div>

        {row.fee_status && row.fee_status !== 'not_required' && (
          <FeeSection row={row} canManage={canManage && row.status === 'pending'} actor={actor} wa={wa} settings={settings} onRefresh={onRefresh} />
        )}

        {summary.map(b => (
          <section key={b.title} className="rounded-lg border border-gray-200 p-2.5">
            <h3 className="text-sm font-semibold">{b.title}</h3>
            <ul className="text-sm text-gray-800 space-y-0.5">{b.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          </section>
        ))}
        <section className="rounded-lg border border-gray-200 p-2.5 space-y-1">
          <h3 className="text-sm font-semibold">Consents and signature</h3>
          <ul className="text-sm text-gray-800 list-disc pl-5">{consents.map(c => <li key={c.id}>{c.text}</li>)}</ul>
          <p className="text-sm">Signed by <strong>{app.signature.signerName}</strong> on {when(row.submitted_at)} (device time {when(app.signature.signedAt)}) · consent text {row.consent_version}</p>
          {sig && <img src={sig} alt="Signature" className="h-20 border rounded bg-white" />}
          <p className={`text-xs ${hashOk ? 'text-gray-600' : 'text-red-700 font-semibold'}`}>SHA-256 {row.content_hash} — {hashOk ? 'matches the content above' : 'DOES NOT match the content: treat with caution'}</p>
          <p className="text-xs text-gray-500">Sent from {row.ip ?? 'unknown IP'} · {(row.user_agent ?? '').slice(0, 80)}</p>
        </section>

        {declined && (
          <div className="rounded-xl border-2 border-teal-300 bg-teal-50 p-3 space-y-2">
            <p className="text-sm font-semibold">Declined. Let the applicant know:</p>
            <a className={`${btnPrimary} inline-flex items-center gap-1`} href={whatsAppUrl(declined, wa)} target="_blank" rel="noreferrer"><MessageCircle size={16} /> Send the message on WhatsApp</a>
            <button type="button" className={btn} onClick={onChanged}>Done</button>
          </div>
        )}

        {!declined && canManage && row.status === 'pending' && mode === 'view' && (
          <div className="flex flex-wrap gap-2 sticky bottom-0 bg-white py-2">
            <button type="button" className={btnPrimary} onClick={() => setMode('accept')} disabled={feeBlocksAccept(row)} data-testid="hc-app-accept"
              title={feeBlocksAccept(row) ? 'Confirm the assessment fee first' : undefined}>Accept…</button>
            <button type="button" className={btn} onClick={() => setMode('decline')}>Decline…</button>
            <AsyncButton type="button" className={btn} busy={busy} onClick={() => void spam()}>Spam</AsyncButton>
          </div>
        )}
        {!declined && canManage && row.status === 'pending' && mode === 'view' && feeBlocksAccept(row) && (
          <p className="text-xs text-amber-800" data-testid="hc-app-fee-first">Confirm the assessment fee above before accepting: the home visit is booked only after the fee is paid.</p>
        )}
        {!declined && canManage && row.status === 'spam' && <AsyncButton type="button" className={btn} busy={busy} onClick={() => void restore()}>Not spam — back to pending</AsyncButton>}
        {row.status === 'accepted' && row.enrolment_id && <button type="button" className={btnPrimary} onClick={() => navigate(`/home-care/${row.enrolment_id}`)}>Open the enrolment</button>}

        {mode === 'decline' && !declined && (
          <div className="rounded-xl border border-gray-300 p-3 space-y-2">
            <Text label="Reason (shared with the applicant)" value={reason} onChange={setReason} placeholder="e.g. The address is outside the area we cover" />
            <div className="flex gap-2">
              <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!reason.trim()} onClick={() => void decline()}>Decline</AsyncButton>
              <button type="button" className={btn} onClick={() => setMode('view')}>Back</button>
            </div>
          </div>
        )}
        {mode === 'accept' && (
          <AcceptFlow row={row} user={user} onBack={() => setMode('view')}
            onAccepted={(enrolmentId, text) => { onChanged(); navigate(`/home-care/${enrolmentId}`); if (wa) toast(t => (<span>Accepted. <a className="underline" href={whatsAppUrl(text, wa)} target="_blank" rel="noreferrer" onClick={() => toast.dismiss(t.id)}>Tell the applicant on WhatsApp</a></span>), { duration: 12000 }); }} />
        )}
      </div>
    </Sheet>
  );
}

function AcceptFlow({ row, user, onBack, onAccepted }: { row: ApplicationRow; user: StaffUser; onBack: () => void; onAccepted: (enrolmentId: string, message: string) => void }) {
  const app = row.payload;
  const patients = useLiveQuery(() => db.patients.toArray(), []);
  const candidates = useMemo(() => (patients ? matchCandidates(app, patients) : []), [app, patients]);
  const [choice, setChoice] = useState<string>('');
  const [noneMatch, setNoneMatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const actor = { id: user.id, name: nameOf(user) };

  useEffect(() => {
    if (!choice && patients) setChoice(candidates[0]?.score >= 100 ? candidates[0].patient.id : candidates.length === 0 ? 'new' : '');
  }, [patients, candidates, choice]);

  const ready = choice && (choice !== 'new' || candidates.length === 0 || noneMatch);

  const accept = async () => {
    setBusy(true);
    try {
      let patientId = choice;
      if (choice === 'new') {
        const r = await registerNewPatient(registrationInputFrom(app, user.hospitalId || row.hospital_id || undefined), user);
        patientId = r.patient.id;
        toast.success(r.message);
      }
      const p = await db.patients.get(patientId);
      const now = new Date();
      // A retry after a failed step re-uses the enrolment already made for this application.
      const existing = (await db.homeCareEnrolments.where('patientId').equals(patientId).toArray()).find(x => x.applicationId === row.id);
      let enrolmentId = existing?.id;
      if (!existing) {
        const base = newEnrolment({
          id: globalThis.crypto.randomUUID(), patientId, hospitalId: user.hospitalId ?? p?.registeredHospitalId ?? row.hospital_id ?? undefined, actor,
          settings: loadSettings(), now, ageGroup: ageProfile(p?.dateOfBirth).group,
          assessment: assessmentFromApplication(app), applicationId: row.id,
        });
        const saved = await saveEnrolment({ ...enrolmentFromApplication(base, row, now), coordinatorPhone: user.phone }, actor);
        enrolmentId = saved.id;
      }
      await acceptApplication(row.id, { patientId, enrolmentId: enrolmentId! }, actor);
      const s = loadSettings();
      onAccepted(enrolmentId!, assessmentInviteText(row, { practiceName: s.practiceName, practicePhone: s.practicePhone, signedBy: actor.name }));
    } catch (e) {
      toast.error(e instanceof Error && !(e as { code?: string }).code && !/fetch|network/i.test(e.message) ? e.message : intakeErrorMessage(e));
    } finally { setBusy(false); }
  };

  return (
    <div className="rounded-xl border-2 border-teal-300 p-3 space-y-2" data-testid="hc-accept-flow">
      <p className="font-semibold">Accept: who is the patient?</p>
      {!patients && <p className="text-sm text-gray-600">Searching the patient records…</p>}
      {patients && candidates.length > 0 && <p className="text-sm text-amber-900 bg-amber-50 rounded p-2">Possible existing records — check before registering a new patient:</p>}
      <ul className="space-y-1">
        {candidates.map(c => (
          <li key={c.patient.id}>
            <label className="flex items-start gap-2 rounded-lg border border-gray-200 p-2 cursor-pointer">
              <input type="radio" name="hc-who" className="mt-1 h-5 w-5" checked={choice === c.patient.id} onChange={() => setChoice(c.patient.id)} />
              <span className="text-sm">
                <strong>{[c.patient.firstName, c.patient.middleName, c.patient.lastName].filter(Boolean).join(' ')}</strong> · {c.patient.hospitalNumber || 'no number'}
                {c.patient.dateOfBirth ? ` · born ${new Date(c.patient.dateOfBirth).toLocaleDateString('en-GB')}` : ''}{c.patient.phone ? ` · ${c.patient.phone}` : ''}
                <span className="block text-xs text-gray-600">Same {c.reasons.join(', ')}</span>
              </span>
            </label>
          </li>
        ))}
        <li>
          <label className="flex items-start gap-2 rounded-lg border border-gray-200 p-2 cursor-pointer">
            <input type="radio" name="hc-who" className="mt-1 h-5 w-5" checked={choice === 'new'} onChange={() => setChoice('new')} data-testid="hc-accept-new" />
            <span className="text-sm"><strong>Register a new patient</strong> from the application ({app.patient.fullName}, {app.patient.sex}{app.patient.dateOfBirth ? `, born ${app.patient.dateOfBirth}` : app.patient.ageYears != null ? `, about ${app.patient.ageYears}` : ''}). A folder number is issued as usual.</span>
          </label>
        </li>
      </ul>
      {choice === 'new' && candidates.length > 0 && (
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 h-5 w-5" checked={noneMatch} onChange={e => setNoneMatch(e.target.checked)} />I have checked: none of the records above is this patient.</label>
      )}
      <p className="text-xs text-gray-600">A draft home-care enrolment is created from the application, starting with the needs assessment. Build the team and the plan there, then send the plan.</p>
      <div className="flex gap-2">
        <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={!ready} onClick={() => void accept()} workingLabel="Accepting…">Accept and create the enrolment</AsyncButton>
        <button type="button" className={btn} onClick={onBack}>Back</button>
      </div>
    </div>
  );
}

/** The home assessment fee: the receipts, Confirm / not received, or "paid another way". */
function FeeSection({ row, canManage, actor, wa, settings, onRefresh }: {
  row: ApplicationRow; canManage: boolean; actor: { id: string; name: string }; wa: string | null; settings: HomeCareSettings; onRefresh: () => void;
}) {
  const { proofs, error, loading, reload } = useProofs({ applicationId: row.id });
  const [other, setOther] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [justConfirmed, setJustConfirmed] = useState(false);
  const [visit, setVisit] = useState<PlannedVisit>({});
  // Sent before the fee page existed: the family never saw the fee — staff send it on WhatsApp.
  const legacy = row.assessment_fee == null;
  const fee = row.assessment_fee ?? settings.assessmentFee;
  const confirmed = row.fee_status === 'confirmed';
  const who = { practiceName: settings.practiceName, practicePhone: settings.practicePhone, signedBy: actor.name, visit };
  const request = feeRequestText(row, { ...who, fee, bankName: settings.bankName, accountName: settings.accountName, accountNumber: settings.accountNumber });
  const message = feeConfirmedText(row, who);

  const done = () => { setJustConfirmed(true); toast.success('Assessment fee confirmed — you can now accept the application'); onRefresh(); };
  const confirmReceipt = async (p: { id: string }) => {
    await confirmProof(p.id, actor);
    await confirmApplicationFee(row.id, actor);
    done();
  };
  const confirmOther = async () => {
    setBusy(true);
    try { await confirmApplicationFee(row.id, actor, note); done(); } catch (e) { toast.error(proofErrorMessage(e)); } finally { setBusy(false); }
  };

  return (
    <section className={`rounded-lg border-2 p-2.5 space-y-2 ${confirmed ? 'border-teal-200' : 'border-amber-300'}`} data-testid="hc-app-fee">
      <h3 className="text-sm font-semibold">Home assessment fee · {naira(fee)}</h3>
      {confirmed ? (
        <p className="text-sm text-teal-900" data-testid="hc-app-fee-confirmed">Confirmed{row.fee_confirmed_by_name ? ` by ${row.fee_confirmed_by_name}` : ''}{row.fee_confirmed_at ? ` on ${when(row.fee_confirmed_at)}` : ''}{row.fee_note ? ` — ${row.fee_note}` : ''}.</p>
      ) : (
        <p className="text-sm text-amber-900">Not confirmed yet. Check the account, then confirm the family's receipt — or record a fee paid another way.</p>
      )}
      {legacy && !confirmed && <p className="text-xs text-gray-700" data-testid="hc-app-fee-legacy">Sent before the fee page existed: the family has not been told the fee. Send it on WhatsApp below; they send the receipt back there, and you confirm it with "Receipt on WhatsApp / cash / POS".</p>}
      {(canManage || confirmed) && (
        <div className="grid grid-cols-2 gap-2">
          <Text label="Planned visit date" type="date" value={visit.date} onChange={v => setVisit(x => ({ ...x, date: v }))} testId="hc-app-visit-date" />
          <Text label="Time" type="time" value={visit.time} onChange={v => setVisit(x => ({ ...x, time: v }))} testId="hc-app-visit-time" />
        </div>
      )}
      {!confirmed && !justConfirmed && wa && canManage && (
        <a className={`${legacy ? btnPrimary : btn} inline-flex items-center gap-1`} href={whatsAppUrl(request, wa)} target="_blank" rel="noreferrer" data-testid="hc-app-fee-request">
          <MessageCircle size={16} /> {legacy ? 'Send the fee and visit details on WhatsApp' : 'Remind the family of the fee on WhatsApp'}</a>
      )}
      {(confirmed || justConfirmed) && wa && (
        <a className={`${btnPrimary} inline-flex items-center gap-1`} href={whatsAppUrl(message, wa)} target="_blank" rel="noreferrer" data-testid="hc-app-fee-confirmed-msg"><MessageCircle size={16} /> Send the confirmation{plannedVisitText(visit) ? ' and visit time' : ''} on WhatsApp</a>
      )}
      {confirmed && <AckButtons testId="hc-app-fee-ack" label="Receipt" make={() => ackFromApplication(row, proofs, settings, new Date())} />}
      {!wa && <p className="text-xs text-gray-600">No WhatsApp number on the application: call the family instead.</p>}
      <ProofReview proofs={proofs} error={error} loading={loading} reload={reload} canDecide={canManage && !confirmed} actor={actor}
        confirmLabel="Money received — confirm" onConfirm={confirmReceipt}
        empty={row.fee_status && row.assessment_fee == null ? 'Sent before receipts could be uploaded: confirm the fee below once it is paid.' : 'No receipt uploaded yet.'} />
      {canManage && !confirmed && (other ? (
        <div className="space-y-2">
          <Text label="How was it paid? (e.g. transfer, receipt sent on WhatsApp 14 Dec; or cash, receipt no. 123)" value={note} onChange={setNote} />
          <div className="flex gap-2">
            <AsyncButton type="button" className={btnPrimary} busy={busy} disabled={note.trim().length < 3} onClick={() => void confirmOther()}>Confirm the fee</AsyncButton>
            <button type="button" className={btn} onClick={() => setOther(false)}>Back</button>
          </div>
        </div>
      ) : <button type="button" className={btn} onClick={() => setOther(true)} data-testid="hc-app-fee-other">Receipt on WhatsApp / cash / POS…</button>)}
    </section>
  );
}
