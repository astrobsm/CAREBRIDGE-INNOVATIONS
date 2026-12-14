/**
 * The home assessment visit, on the enrolment page (assessmentVisit.ts):
 *   1. the day and time;  2. "Send day, time and fee on WhatsApp";
 *   3. the fee received (a receipt from the application's fee page, or paid
 *      another way) or waived;  4. "Send the visit confirmation on WhatsApp".
 * Nothing is sent by itself: each message opens WhatsApp for staff to send.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { CalendarClock, MessageCircle } from 'lucide-react';
import { AsyncButton } from '../../../components/motion';
import { whatsappNumber } from '../../patients/patientTimeline';
import {
  bookVisit, clearVisitFee, markVisitSent, recordVisitFee, visitConfirmed, visitConfirmedText, visitBookingText, visitFeeOf, visitFeeProblem,
  visitFeeState, visitProblem, visitRecipients, visitWhen, type ApplicationFeeFacts, type VisitFeeState,
} from '../assessmentVisit';
import { naira } from '../fees';
import { applicantContact, type ApplicationRow } from '../intakeMapping';
import { getApplication, intakeErrorMessage } from '../intakeService';
import type { ProofRow } from '../paymentProof';
import { confirmApplicationFee, confirmProof, proofErrorMessage } from '../proofService';
import type { HomeCareEnrolment, HomeCareSettings, NeedsAssessment } from '../types';
import { whatsAppUrl } from '../whatsapp';
import ProofReview, { useProofs } from './ProofReview';
import { Num, Section, Select, Text, btn, btnPrimary } from './ui';

type Actor = { id: string; name: string };

/** The application this enrolment came from (online only; null when none or offline). */
export function useApplicationRow(applicationId: string | undefined) {
  const [row, setRow] = useState<ApplicationRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!applicationId) return;
    try { setRow(await getApplication(applicationId)); setError(null); } catch (e) { setError(intakeErrorMessage(e)); }
  }, [applicationId]);
  useEffect(() => { void reload(); }, [reload]);
  return { row, error, reload };
}

const FEE_TEXT: Record<VisitFeeState, string> = { paid: 'fee received', waived: 'fee waived', awaiting: 'fee awaited', none: 'no fee' };
const when = (s: string) => new Date(s).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export default function AssessmentVisitSection({ e, editable, canPay, actor, settings, patient, app, appError, onAppChanged, onEdit, persist, dirty }: {
  e: HomeCareEnrolment;
  editable: boolean;
  canPay: boolean;
  actor: Actor;
  settings: HomeCareSettings;
  patient: { firstName?: string; name: string; phone?: string; nextOfKin?: { name?: string; relationship?: string; phone?: string } } | null;
  app: ApplicationRow | null;
  appError: string | null;
  onAppChanged: () => void;
  onEdit: (a: NeedsAssessment) => void;
  /** Save the enrolment now (throws in words). */
  persist: (next: HomeCareEnrolment) => Promise<void>;
  dirty: boolean;
}) {
  const a: NeedsAssessment = e.assessment ?? { source: 'direct' };
  const facts: ApplicationFeeFacts | null = app;
  const fee = visitFeeOf(a, settings.assessmentFee, facts);
  const feeState = visitFeeState(a, fee, facts);
  const confirmed = visitConfirmed(a, fee, facts);
  const visit = a.visit ?? {};
  const problem = visitProblem(visit, new Date());
  const done = !!a.completedAt;
  const proofs = useProofs({ applicationId: e.applicationId }, !!e.applicationId && feeState === 'awaiting');

  const recipients = useMemo(() => visitRecipients({
    applicant: app ? { ...applicantContact(app), isPatient: app.payload.applicant.role === 'patient' } : null,
    contacts: e.plan?.emergencyContacts,
    nextOfKin: patient?.nextOfKin,
    patient: patient ? { name: patient.name, phone: patient.phone } : null,
  }), [app, e.plan?.emergencyContacts, patient]);
  const [to, setTo] = useState<string>('');
  const recipient = recipients.find(r => r.key === to) ?? recipients[0];

  const [mode, setMode] = useState<'view' | 'paid' | 'waive' | 'clear'>('view');
  const [amount, setAmount] = useState<number | undefined>(undefined);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const msgFacts = {
    recipientName: recipient?.name,
    patientIsRecipient: !!recipient?.isPatient,
    patientFirstName: patient?.firstName,
    practiceName: settings.practiceName,
    practicePhone: settings.practicePhone,
    signedBy: actor.name,
    reference: app?.reference,
    visit,
    fee,
    bankName: settings.bankName, accountName: settings.accountName, accountNumber: settings.accountNumber,
    fromApplication: !!e.applicationId,
  };
  const phone = whatsappNumber(recipient?.phone);

  const sent = async (which: 'booking' | 'confirmed') => {
    // The link opens WhatsApp at once; the enrolment (with the day and time) is saved behind it.
    try { await persist(markVisitSent(e, which, actor, new Date())); } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); }
  };

  const reset = () => { setMode('view'); setNote(''); setAmount(undefined); };

  /** A receipt from the application's fee page: confirmed on the server, then on this enrolment. */
  const confirmReceipt = async (p: ProofRow) => {
    if (dirty) throw new Error('Save your changes first.');
    await confirmProof(p.id, actor);
    if (e.applicationId && app?.fee_status === 'awaiting') await confirmApplicationFee(e.applicationId, actor);
    await persist(recordVisitFee(e, { status: 'paid', amount: p.amount, note: `Receipt uploaded on the fee page${p.reference ? ` (ref ${p.reference})` : ''}, checked`, viaApplication: true }, actor, new Date()));
    onAppChanged();
    toast.success('Fee received — the visit is confirmed');
  };

  const saveFee = async () => {
    const r = mode === 'paid' ? { status: 'paid' as const, amount: amount ?? fee, note } : { status: 'waived' as const, note };
    const p = visitFeeProblem(r);
    if (p) { toast.error(p); return; }
    setBusy(true);
    try {
      if (r.status === 'paid' && e.applicationId && app?.fee_status === 'awaiting') {
        // Keep the application in step (its fee page then shows "confirmed").
        try { await confirmApplicationFee(e.applicationId, actor, note); onAppChanged(); } catch (err) { toast(`Recorded here; the application could not be updated: ${proofErrorMessage(err)}`, { icon: '⚠️' }); }
      }
      await persist(recordVisitFee(e, { ...r, viaApplication: r.status === 'paid' && !!e.applicationId }, actor, new Date()));
      toast.success(r.status === 'paid' ? 'Fee received — the visit is confirmed' : 'Fee waived — the visit is confirmed');
      reset();
    } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(false); }
  };

  const clear = async () => {
    setBusy(true);
    try { await persist(clearVisitFee(e, note, actor, new Date())); toast.success('Fee record removed'); reset(); } catch (err) { toast.error(err instanceof Error ? err.message : 'Could not save'); } finally { setBusy(false); }
  };

  const whenText = visitWhen(visit);
  const summary = !whenText ? 'not booked' : confirmed ? `${whenText} · confirmed` : `${whenText} · ${FEE_TEXT[feeState]}`;

  return (
    <Section id="hc-visit" title="Assessment visit" summary={summary} open={!done && !confirmed} tone={!done && whenText && !confirmed ? 'amber' : undefined}>
      <div className="space-y-3" data-testid="hc-visit">
        {/* 1. Day and time */}
        <div className="space-y-2">
          <p className="text-sm font-medium flex items-center gap-1"><CalendarClock size={16} /> 1. Day and time of the home visit</p>
          <fieldset disabled={!editable || done} className="grid grid-cols-2 gap-2">
            <Text label="Day" type="date" value={visit.date} onChange={v => onEdit(bookVisit(a, { date: v, time: visit.time }))} testId="hc-visit-date" />
            <Text label="Time" type="time" value={visit.time} onChange={v => onEdit(bookVisit(a, { date: visit.date, time: v }))} testId="hc-visit-time" />
          </fieldset>
          {!app?.assessment_fee && (
            <fieldset disabled={!editable || done || feeState === 'paid'}>
              <Num label="Assessment visit fee (₦)" value={a.visitFee ?? settings.assessmentFee} onChange={v => onEdit({ ...a, visitFee: v })} testId="hc-visit-fee"
                help="Separate from the care fees; never added to the package. 0 = no fee. The default is in Settings." />
            </fieldset>
          )}
          {app?.assessment_fee != null && <p className="text-sm">Assessment visit fee: <strong>{naira(fee)}</strong> (quoted on the application).</p>}
          {editable && !done && problem && (visit.date || visit.time) && <p className="text-xs text-amber-800">{problem}</p>}
        </div>

        {/* 2. Tell the family */}
        <div className="space-y-2 border-t pt-2">
          <p className="text-sm font-medium">2. Tell the family the day, time and fee</p>
          {recipients.length > 1 && (
            <Select label="Send to" value={recipient?.key} options={recipients.map(r => ({ id: r.key, label: r.label }))} onChange={setTo} />
          )}
          {recipients.length === 0 && <p className="text-xs text-gray-600">No phone number for the patient or a relative: WhatsApp opens and you choose the contact. Add a contact in the plan to skip this.</p>}
          {problem ? (
            <button type="button" className={btn} disabled data-testid="hc-visit-send">
              <MessageCircle size={16} className="inline" /> Send day, time and fee on WhatsApp</button>
          ) : (
            <a className={`${visit.notifiedAt ? btn : btnPrimary} inline-flex items-center gap-1`} href={whatsAppUrl(visitBookingText(msgFacts), phone)} target="_blank" rel="noreferrer"
              onClick={() => { if (editable) void sent('booking'); }} data-testid="hc-visit-send">
              <MessageCircle size={16} /> {visit.notifiedAt ? 'Send the day, time and fee again' : `Send day, time and fee on WhatsApp${recipient ? ` to ${recipient.name}` : ''}`}</a>
          )}
          {visit.notifiedAt && <p className="text-xs text-gray-600" data-testid="hc-visit-sent">Sent {when(visit.notifiedAt)}.</p>}
        </div>

        {/* 3. The fee */}
        <div className="space-y-2 border-t pt-2">
          <p className="text-sm font-medium">3. Fee received → visit confirmed</p>
          {feeState === 'none' && <p className="text-sm text-teal-900" data-testid="hc-visit-fee-state">No fee for this visit.</p>}
          {feeState === 'paid' && (
            <p className="text-sm text-teal-900" data-testid="hc-visit-fee-state">
              {naira(a.visitFeeRecord?.amount ?? fee)} received{a.visitFeeRecord ? ` — ${a.visitFeeRecord.note} (${a.visitFeeRecord.byName}, ${when(a.visitFeeRecord.at)})` : app?.fee_confirmed_by_name ? ` — confirmed on the application by ${app.fee_confirmed_by_name}` : ' — confirmed on the application'}.
            </p>
          )}
          {feeState === 'waived' && <p className="text-sm text-teal-900" data-testid="hc-visit-fee-state">Waived — {a.visitFeeRecord?.note} ({a.visitFeeRecord?.byName}).</p>}
          {feeState === 'awaiting' && (
            <>
              <p className="text-sm text-amber-900" data-testid="hc-visit-fee-state">{naira(fee)} awaited. The visit is confirmed once it is received.</p>
              {e.applicationId && (
                <ProofReview {...proofs} canDecide={canPay} actor={actor} confirmLabel="Money received — confirm the visit" onConfirm={confirmReceipt}
                  empty="No receipt uploaded on the application's fee page yet. If the family sends it on WhatsApp, use Fee received." />
              )}
              {appError && <p className="text-xs text-gray-600">The application could not be read ({appError}). You can still record the fee here.</p>}
              {canPay && mode === 'view' && (
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={btnPrimary} onClick={() => { setMode('paid'); setAmount(fee); }} disabled={dirty} data-testid="hc-visit-fee-paid">Fee received…</button>
                  <button type="button" className={btn} onClick={() => setMode('waive')} disabled={dirty} data-testid="hc-visit-fee-waive">Waive the fee…</button>
                </div>
              )}
              {canPay && dirty && mode === 'view' && <p className="text-xs text-gray-600">Save your changes first.</p>}
            </>
          )}
          {canPay && feeState !== 'awaiting' && a.visitFeeRecord && !done && mode === 'view' && (
            <button type="button" className="text-xs underline text-gray-600" onClick={() => setMode('clear')} disabled={dirty}>Recorded by mistake? Remove it</button>
          )}
          {mode !== 'view' && (
            <div className="rounded-lg border border-gray-300 p-2 space-y-2" data-testid="hc-visit-fee-form">
              {mode === 'paid' && <Num label="Amount received (₦)" value={amount} onChange={setAmount} testId="hc-visit-fee-amount" />}
              <Text label={mode === 'paid' ? 'How was it paid? (e.g. transfer, receipt on WhatsApp 15 Dec; or cash, receipt no. 123)' : mode === 'waive' ? 'Why is the fee waived?' : 'Why remove the record?'}
                value={note} onChange={setNote} testId="hc-visit-fee-note" />
              <div className="flex gap-2">
                <AsyncButton type="button" className={btnPrimary} busy={busy} onClick={() => void (mode === 'clear' ? clear() : saveFee())} workingLabel="Saving…" data-testid="hc-visit-fee-save">
                  {mode === 'paid' ? 'Record — visit confirmed' : mode === 'waive' ? 'Waive — visit confirmed' : 'Remove'}</AsyncButton>
                <button type="button" className={btn} onClick={reset}>Cancel</button>
              </div>
            </div>
          )}
        </div>

        {/* 4. Confirm the visit */}
        {confirmed && (
          <div className="space-y-2 border-t pt-2">
            <p className="text-sm font-medium">4. Confirm the visit to the family</p>
            <a className={`${visit.confirmedSentAt ? btn : btnPrimary} inline-flex items-center gap-1`} href={whatsAppUrl(visitConfirmedText({ ...msgFacts, feeState }), phone)} target="_blank" rel="noreferrer"
              onClick={() => { if (editable) void sent('confirmed'); }} data-testid="hc-visit-confirm-send">
              <MessageCircle size={16} /> {visit.confirmedSentAt ? 'Send the confirmation again' : 'Send the visit confirmation on WhatsApp'}</a>
            {visit.confirmedSentAt && <p className="text-xs text-gray-600" data-testid="hc-visit-confirm-sent">Sent {when(visit.confirmedSentAt)}.</p>}
            {!done && <p className="text-xs text-gray-600">At the visit: fill in the needs assessment below and mark it complete, then set the team and the fees.</p>}
          </div>
        )}
      </div>
    </Section>
  );
}
