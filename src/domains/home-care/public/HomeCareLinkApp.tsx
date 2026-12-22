/**
 * The public home-care link page, /home-care-link/<token>: no login.
 *
 *   status -> PIN -> open -> one of
 *     team member  the patient (minimum necessary), their duties and
 *                  schedule, the escalation plan, age- and condition-specific
 *                  precautions, the standards of practice -> accept (fee,
 *                  registration, confirmations) or decline -> send ONCE;
 *     patient      the plan in plain language, the team, the schedule, the
 *                  fees and payment instructions, the agreement -> who signs
 *                  (a child: a parent / legal guardian only), each key term
 *                  ticked, signature -> send ONCE.
 *                  Agreement v3: a patient of 16 or 17 signs too (or the
 *                  parent / guardian says why they cannot); a relative signing
 *                  for an adult who cannot decide picks their place in the
 *                  next-of-kin order and confirms no one higher is available.
 *   Once sent, the same link (with the PIN) shows a read-only copy, and the
 *   signer can download it as a PDF with its signing certificate
 *   (signedCopyPdf.ts, loaded on demand).
 *   The patient's link also lists the weekly updates the practice has sent
 *   (WeeklyUpdates.tsx); an update with HIV information is never shown there.
 *
 * The patient's page re-computes the SHA-256 of what it shows and refuses to
 * sign if it does not match the hash the link was made with. The form (never
 * the PIN or the signature) is kept in this tab's sessionStorage until sent.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Phone, ShieldAlert } from 'lucide-react';
import SignaturePad, { type SignatureValue } from '../../surgery/preop/components/SignaturePad';
import { hashOf } from '../../surgery/preop/sha256';
import { naira } from '../fees';
import { homeCareTokenFromPath } from '../route';
import {
  CHILD_ASSENT, NEXT_OF_KIN_ORDER, SIGNER_CAPACITY_LABEL, type ChildAssent, type MemberLinkDocument, type MemberSubmissionPayload,
  type LinkSnapshot, type NextOfKinRank, type PatientLinkDocument, type PatientSubmissionPayload, type SignerCapacity,
} from '../types';
import { LIMITS, memberPayloadProblem, patientPayloadProblem, patientRequirementsOf, problemInWords } from '../validate';
import { recordFromPayload, type CertificateInput } from '../certificate';
import { createLinkApi, envConfig, LinkApiError, signatureSrc, type LinkApi, type LinkMeta, type SentSubmission } from './api';
import WeeklyUpdates from './WeeklyUpdates';
import PlanPayments from './PlanPayments';
import LinkHeadshotPrompt, { type HeadshotLinkApi } from '../../headshots/LinkHeadshotPrompt';

export const PAGE_TITLE = 'AstroHEALTH — home care';
export const INVALID_MESSAGE = 'This home-care link is not available. It may have expired, been replaced by a newer link, or been withdrawn, or the address may be incomplete. Please ask the coordinator who sent it for a new link.';

type Screen =
  | { name: 'loading' }
  | { name: 'pin'; message?: string; lockedUntil?: string }
  | { name: 'invalid' }
  | { name: 'error'; message: string }
  | { name: 'open'; share: LinkMeta; document: MemberLinkDocument | PatientLinkDocument; submission: SentSubmission | null; hashOk: boolean; options?: PlanOptions }
  | { name: 'sent'; at: string; kind: 'member' | 'patient' };

type PlanOptions = NonNullable<LinkSnapshot['options']>;

/** The link's document and the plan options (each checked against its own hash). */
export function openedSnapshot(snapshot: LinkSnapshot, shareHash: string): { document: LinkSnapshot['document']; options?: PlanOptions; hashOk: boolean } {
  const opts = snapshot.options;
  if (!opts?.length) return { document: snapshot.document, hashOk: hashOf(snapshot.document) === shareHash };
  const hashOk = opts[0].contentHash === shareHash && opts.every(o => hashOf(o.document) === o.contentHash);
  return { document: snapshot.document, options: opts, hashOk };
}

/** The family chooses the 2-weekly or monthly plan: both paid up front, renewed before they end. */
export function PlanChooser({ options, chosen, onChoose }: { options: PlanOptions; chosen: string | null; onChoose: (id: string) => void }) {
  return (
    <div className="space-y-2" data-testid="hc-plan-chooser">
      <p className="text-lg font-bold text-gray-900">Choose your plan</p>
      <p className="text-sm text-gray-700">The care and the weekly rate are the same. Each plan is paid in full before it starts, and we remind you to renew 3 days before it ends.</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map(o => {
          const on = chosen === o.id;
          const renewal = Math.round(o.document.fees.perWeek * o.weeks);
          return (
            <button key={o.id} type="button" onClick={() => onChoose(o.id)} aria-pressed={on} data-testid={`hc-plan-choice-${o.id}`}
              className={`text-left rounded-xl border-2 p-3 min-h-[48px] ${on ? 'border-teal-700 bg-teal-50' : 'border-gray-300 bg-white'}`}>
              <span className="block font-semibold text-gray-900">{o.label} · {o.weeks} weeks</span>
              <span className="block text-2xl font-bold text-teal-900">{naira(o.total)}</span>
              <span className="block text-xs text-gray-700">paid before care starts{o.total !== renewal ? ` (includes one-off items); then ${naira(renewal)}` : '; then the same'} for each renewal of {o.weeks} weeks</span>
              {on && <span className="mt-1 inline-flex items-center gap-1 text-sm font-semibold text-teal-800"><CheckCircle2 size={16} /> Chosen</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const fmt = (v?: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
const day = (s?: string) => (s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(`${s}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : s || '');

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base';
const card = 'rounded-xl border border-gray-200 p-3 space-y-2';
const h2 = 'text-base font-semibold text-gray-900';

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-teal-900 text-white px-4 py-3 text-sm font-semibold">AstroHEALTH · Home care</header>
      <main className={`flex-1 flex ${wide ? '' : 'items-start sm:items-center'} justify-center p-3 sm:p-4`}>
        <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-sm'} rounded-2xl bg-white border border-gray-200 shadow-sm p-4 sm:p-5`}>{children}</div>
      </main>
      <footer className="p-4 text-center text-xs text-gray-500">Confidential health information. Do not forward this page or its PIN.</footer>
    </div>
  );
}

function PinScreen({ message, lockedUntil, busy, onSubmit }: { message?: string; lockedUntil?: string; busy: boolean; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, [message]);
  const locked = !!lockedUntil && new Date(lockedUntil).getTime() > Date.now();
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}$/.test(pin)) { onSubmit(pin); setPin(''); } };
  return (
    <Shell>
      <form onSubmit={submit} className="space-y-4" data-testid="hc-pin">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2.5 text-teal-800"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Enter the PIN</h1>
            <p className="text-sm text-gray-600">The coordinator sent you a 4-digit PIN separately from this link.</p>
          </div>
        </div>
        <input ref={ref} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={4} aria-label="4-digit PIN" placeholder="••••"
          className="w-full rounded-xl border border-gray-300 px-4 py-3 text-center font-mono text-3xl tracking-[0.5em]" disabled={busy || locked} />
        {message && <p role="alert" className={`rounded-lg p-2.5 text-sm ${locked ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>{message}</p>}
        <button type="submit" disabled={busy || locked || pin.length !== 4} className="w-full min-h-[48px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50">
          {busy ? 'Opening…' : 'Open'}
        </button>
        <p className="text-xs text-gray-500">Five wrong PINs lock the link for 15 minutes.</p>
      </form>
    </Shell>
  );
}

export function InvalidScreen() {
  return (
    <Shell>
      <div className="space-y-3 text-center" data-testid="hc-invalid">
        <span className="mx-auto inline-flex rounded-full bg-gray-100 p-3 text-gray-600"><ShieldAlert size={28} aria-hidden="true" /></span>
        <h1 className="text-lg font-bold text-gray-900">Link not available</h1>
        <p className="text-sm text-gray-600">{INVALID_MESSAGE}</p>
      </div>
    </Shell>
  );
}

function Bullets({ items }: { items: string[] }) {
  return <ul className="list-disc pl-5 text-sm text-gray-800 space-y-1">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
}

function Block({ title, children, tone }: { title: string; children: ReactNode; tone?: 'red' | 'amber' | 'teal' }) {
  const t = tone === 'red' ? 'border-red-200 bg-red-50' : tone === 'amber' ? 'border-amber-200 bg-amber-50' : tone === 'teal' ? 'border-teal-200 bg-teal-50' : 'border-gray-200';
  return <section className={`rounded-xl border p-3 space-y-2 ${t}`}><h2 className={h2}>{title}</h2>{children}</section>;
}

function Check({ checked, onChange, children, testId }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; testId?: string }) {
  return (
    <label className="flex items-start gap-3 rounded-lg border border-gray-200 p-2.5 cursor-pointer">
      <input type="checkbox" className="mt-0.5 h-5 w-5 flex-none" checked={checked} onChange={e => onChange(e.target.checked)} data-testid={testId} />
      <span className="text-sm text-gray-900">{children}</span>
    </label>
  );
}

const describeDevice = () => {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator.userAgent || '').slice(0, LIMITS.deviceMax) || undefined;
};

// ── Team member ────────────────────────────────────────────────────────────

interface MemberForm {
  decision: 'accept' | 'decline' | '';
  name: string; phone: string; registrationBody: string; registrationNumber: string;
  fee: string; availability: string; notes: string; declineReason: string; confirmations: string[];
}

export function memberFormToPayload(f: MemberForm, device?: string): MemberSubmissionPayload {
  const accept = f.decision === 'accept';
  const t = String(f.fee).replace(/[,\s₦]/g, '');
  // A blank fee is not a fee of zero: -1 fails validation with "enter your fee".
  const fee = t === '' ? -1 : Number(t);
  return {
    v: 1, kind: 'member', decision: accept ? 'accept' : 'decline',
    name: f.name.trim(), phone: f.phone.trim(),
    ...(f.registrationBody.trim() ? { registrationBody: f.registrationBody.trim() } : {}),
    ...(f.registrationNumber.trim() ? { registrationNumber: f.registrationNumber.trim() } : {}),
    ...(accept ? { feePerVisit: Number.isFinite(fee) ? fee : -1 } : {}),
    ...(f.availability.trim() ? { availability: f.availability.trim() } : {}),
    ...(f.notes.trim() ? { notes: f.notes.trim() } : {}),
    ...(!accept && f.declineReason.trim() ? { declineReason: f.declineReason.trim() } : {}),
    confirmations: accept ? [...f.confirmations] : [],
    ...(device ? { device } : {}),
  };
}

export function MemberBrief({ doc }: { doc: MemberLinkDocument }) {
  const p = doc.patient;
  const m = doc.member;
  return (
    <div className="space-y-3" data-testid="hc-member-brief">
      <div className="rounded-xl bg-teal-50 border border-teal-200 p-3">
        <p className="text-xs uppercase tracking-wide text-teal-800">{doc.practice.name} · your assignment</p>
        <p className="text-lg font-bold text-teal-950">{m.role}{m.isLead ? ' (team lead)' : ''}</p>
        <p className="text-sm text-teal-900">for {p.name}{p.age ? `, ${p.age}` : ''}{p.sex ? `, ${p.sex}` : ''}</p>
        {p.allergies.length > 0 && <p className="text-sm font-semibold text-red-700 mt-1">Allergies: {p.allergies.join(', ')}</p>}
      </div>
      {p.diagnosisSummary.length > 0 && <Block title="Diagnosis summary"><Bullets items={p.diagnosisSummary} /></Block>}
      <Block title="Where">
        <Bullets items={[p.address, p.landmark && `Landmark / directions: ${p.landmark}`, p.accessNotes && `Access: ${p.accessNotes}`, p.whoIsHome && `At home during visits: ${p.whoIsHome}`].filter(Boolean) as string[]} />
      </Block>
      <Block title="Your duties and schedule" tone="teal">
        {m.duties && <p className="text-sm whitespace-pre-line">{m.duties}</p>}
        {doc.interventions.length > 0 && <Bullets items={doc.interventions} />}
        <Bullets items={[
          m.visitsPerWeek ? `${m.visitsPerWeek} visit${m.visitsPerWeek === 1 ? '' : 's'} a week${m.weeks ? ` for ${m.weeks} week${m.weeks === 1 ? '' : 's'} from the start of care` : ''}${m.visitMinutes ? `, about ${m.visitMinutes} minutes each` : ''}` : '',
          m.visitPattern ? `When: ${m.visitPattern}` : '',
          doc.schedule.startDate ? `From ${day(doc.schedule.startDate)}${doc.schedule.endDate ? ` to ${day(doc.schedule.endDate)}` : ''}` : '',
          doc.schedule.reviewDate ? `Plan review: ${day(doc.schedule.reviewDate)}` : '',
          m.feePerVisit != null ? `Proposed fee: ${naira(m.feePerVisit)} per visit (you may propose your own below)` : '',
        ].filter(Boolean)} />
      </Block>
      {doc.agePrecautions.map((b, i) => <Block key={`a${i}`} title={b.title} tone="amber"><Bullets items={b.points} /></Block>)}
      {doc.conditions.map((b, i) => <Block key={`c${i}`} title={b.title} tone={/immediately|escalate/i.test(b.title) ? 'red' : 'amber'}><Bullets items={b.points} /></Block>)}
      {doc.escalation.length > 0 && (
        <Block title="Red flags — escalate at once" tone="red">
          <ul className="space-y-1.5 text-sm">{doc.escalation.map((r, i) => <li key={i}><span className="font-medium">{r.sign}</span> → {r.action || r.urgency}</li>)}</ul>
        </Block>
      )}
      <Block title="Coordinator">
        <p className="text-sm">{doc.coordinator.name || 'The coordinator'}{doc.coordinator.phone && <> · <a className="text-teal-800 underline inline-flex items-center gap-1" href={`tel:${doc.coordinator.phone}`}><Phone size={14} />{doc.coordinator.phone}</a></>}</p>
        {doc.nearestFacility && <p className="text-sm">Nearest hospital: {doc.nearestFacility}</p>}
        {doc.safeguarding?.lead && <p className="text-sm">Safeguarding lead: {doc.safeguarding.lead}{doc.safeguarding.phone ? ` (${doc.safeguarding.phone})` : ''}</p>}
      </Block>
      {doc.infectionPrevention.length > 0 && <Block title="Infection prevention for this patient"><Bullets items={doc.infectionPrevention} /></Block>}
      {doc.documentation.length > 0 && <Block title="Record after every visit"><Bullets items={doc.documentation} /></Block>}
      <details className={card}>
        <summary className="font-semibold text-gray-900 cursor-pointer">Standards we work to (please read)</summary>
        <div className="space-y-3 pt-2">{doc.standards.map((b, i) => <div key={i}><p className="text-sm font-medium">{b.title}</p><Bullets items={b.points} /></div>)}</div>
      </details>
    </div>
  );
}

function MemberForm({ doc, storeKey, store, busy, error, onSubmit }: { doc: MemberLinkDocument; storeKey: string; store: Storage | null; busy: boolean; error: string | null; onSubmit: (p: MemberSubmissionPayload) => void }) {
  const [f, setF] = useState<MemberForm>(() => {
    const base: MemberForm = {
      decision: '', name: doc.member.name || '', phone: '', registrationBody: doc.member.registrationBody || '',
      registrationNumber: doc.member.registrationNumber || '', fee: doc.member.feePerVisit != null ? String(doc.member.feePerVisit) : '',
      availability: '', notes: '', declineReason: '', confirmations: [],
    };
    try { const raw = store?.getItem(storeKey); return raw ? { ...base, ...JSON.parse(raw) } : base; } catch { return base; }
  });
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<MemberForm>) => setF(prev => {
    const next = { ...prev, ...patch };
    try { store?.setItem(storeKey, JSON.stringify(next)); } catch { /* storage full */ }
    return next;
  });
  const toggle = (id: string) => set({ confirmations: f.confirmations.includes(id) ? f.confirmations.filter(x => x !== id) : [...f.confirmations, id] });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.decision) { setProblem('Choose whether you accept or decline the assignment.'); return; }
    const payload = memberFormToPayload(f, describeDevice());
    const p = memberPayloadProblem(payload, doc.confirmations.map(c => c.id), doc.member.registrationRequired);
    if (p) { setProblem(problemInWords(p)); return; }
    setProblem(null);
    onSubmit(payload);
  };
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border-2 border-teal-200 p-3" data-testid="hc-member-form">
      <h2 className={h2}>Your answer</h2>
      <div className="grid grid-cols-2 gap-2">
        {(['accept', 'decline'] as const).map(d => (
          <button key={d} type="button" onClick={() => set({ decision: d })} aria-pressed={f.decision === d}
            className={`min-h-[48px] rounded-xl border font-semibold ${f.decision === d ? (d === 'accept' ? 'bg-teal-800 text-white border-teal-800' : 'bg-gray-800 text-white border-gray-800') : 'bg-white border-gray-300'}`}>
            {d === 'accept' ? 'I accept' : 'I decline'}
          </button>
        ))}
      </div>
      <label className="block"><span className="text-sm font-medium">Full name</span>
        <input className={field} value={f.name} onChange={e => set({ name: e.target.value })} maxLength={LIMITS.nameMax} autoComplete="name" /></label>
      <label className="block"><span className="text-sm font-medium">Phone</span>
        <input className={field} type="tel" inputMode="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} maxLength={24} autoComplete="tel" placeholder="0803 123 4567" /></label>
      {f.decision === 'accept' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <label className="block"><span className="text-sm font-medium">Registration body</span>
              <input className={field} value={f.registrationBody} onChange={e => set({ registrationBody: e.target.value })} maxLength={LIMITS.bodyMax} placeholder="NMCN / MDCN / MRTB" /></label>
            <label className="block"><span className="text-sm font-medium">Registration no.{doc.member.registrationRequired ? '' : ' (if any)'}</span>
              <input className={field} value={f.registrationNumber} onChange={e => set({ registrationNumber: e.target.value })} maxLength={LIMITS.regMax} /></label>
          </div>
          <label className="block"><span className="text-sm font-medium">Your fee per visit (₦)</span>
            <input className={field} inputMode="numeric" value={f.fee} onChange={e => set({ fee: e.target.value.replace(/[^\d.,]/g, '') })} placeholder="e.g. 15000" data-testid="hc-fee" /></label>
          <label className="block"><span className="text-sm font-medium">Availability (optional)</span>
            <input className={field} value={f.availability} onChange={e => set({ availability: e.target.value })} maxLength={LIMITS.availabilityMax} placeholder="e.g. Mon, Wed, Fri mornings" /></label>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">Please confirm</legend>
            {doc.confirmations.map(c => <Check key={c.id} checked={f.confirmations.includes(c.id)} onChange={() => toggle(c.id)} testId={`hc-confirm-${c.id}`}>{c.text}</Check>)}
          </fieldset>
        </>
      )}
      {f.decision === 'decline' && (
        <label className="block"><span className="text-sm font-medium">Reason (optional)</span>
          <input className={field} value={f.declineReason} onChange={e => set({ declineReason: e.target.value })} maxLength={LIMITS.reasonMax} /></label>
      )}
      <textarea rows={2} className={field} value={f.notes} onChange={e => set({ notes: e.target.value })} maxLength={LIMITS.textMax} placeholder="Notes for the coordinator (optional)" aria-label="Notes" />
      {(problem || error) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{problem || error}</p>}
      <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50" data-testid="hc-member-submit">
        {busy ? 'Sending…' : 'Send my answer'}
      </button>
      <p className="text-xs text-gray-500 text-center">One answer per link. The coordinator reviews it before it is added to the plan.</p>
    </form>
  );
}

// ── Patient ────────────────────────────────────────────────────────────────

export function PatientPlan({ doc }: { doc: PatientLinkDocument }) {
  const f = doc.fees;
  return (
    <div className="space-y-3" data-testid="hc-patient-plan">
      <div className="rounded-xl bg-teal-50 border border-teal-200 p-3">
        <p className="text-xs uppercase tracking-wide text-teal-800">{doc.practice.name}</p>
        <p className="text-lg font-bold text-teal-950">Home-care plan for {doc.patient.name}</p>
        {doc.patient.address && <p className="text-sm text-teal-900">{doc.patient.address}</p>}
        <p className="text-sm text-teal-900">
          {doc.schedule.startDate ? `Starts ${day(doc.schedule.startDate)}` : 'Start date to be agreed'} · {doc.schedule.weeks} week{doc.schedule.weeks === 1 ? '' : 's'} · {doc.schedule.visitsPerWeek} visit{doc.schedule.visitsPerWeek === 1 ? '' : 's'} a week
        </p>
      </div>
      <Block title="Your care team">
        <ul className="text-sm space-y-1">{doc.team.map((m, i) => <li key={i}><span className="font-medium">{m.role}</span>{m.name ? ` — ${m.name}` : ''}{m.isLead ? ' (lead)' : ''}{m.visitsPerWeek ? ` · ${m.visitsPerWeek}×/week` : ''}{m.weeks ? ` for ${m.weeks} week${m.weeks === 1 ? '' : 's'}` : ''}</li>)}</ul>
      </Block>
      {doc.plan.map((s, i) => <Block key={i} title={s.title} tone={/warning|immediately|tell the coordinator/i.test(s.title) ? 'red' : undefined}><Bullets items={s.lines} /></Block>)}
      <Block title="Fees" tone="teal">
        <table className="w-full text-sm"><tbody>
          {f.lines.map((l, i) => <tr key={i} className="border-b border-teal-100"><td className="py-1 pr-2">{l.label}<span className="block text-xs text-gray-600">{l.note}</span></td><td className="py-1 text-right whitespace-nowrap">{naira(l.amount)}</td></tr>)}
          <tr><td className="pt-2">Per week</td><td className="pt-2 text-right font-medium">{naira(f.perWeek)}</td></tr>
          <tr><td>Whole package ({f.weeks} week{f.weeks === 1 ? '' : 's'})</td><td className="text-right font-medium">{naira(f.packageTotal)}</td></tr>
          <tr><td className="font-semibold pt-1">To pay before care starts</td><td className="text-right font-bold pt-1" data-testid="hc-upfront">{naira(f.requiredUpfront)}</td></tr>
        </tbody></table>
        <p className="text-xs text-gray-700">{f.upfrontLabel}. Care starts only after the agreement is signed and this payment is received.</p>
        {f.excludedNotice && <p className="rounded-lg border-2 border-amber-400 bg-amber-50 p-2.5 text-sm font-medium text-amber-950" data-testid="hc-fees-excluded">{f.excludedNotice}</p>}
      </Block>
      {(doc.payment.accountNumber || doc.payment.note) && (
        <Block title="How to pay">
          <Bullets items={[
            doc.payment.bankName && `Bank: ${doc.payment.bankName}`,
            doc.payment.accountName && `Account name: ${doc.payment.accountName}`,
            doc.payment.accountNumber && `Account number: ${doc.payment.accountNumber}`,
            doc.payment.note,
            'Pay the practice only — never a team member directly — and keep your receipt.',
          ].filter(Boolean) as string[]} />
        </Block>
      )}
      <Block title="Contacts">
        <Bullets items={[doc.practice.phone && `Practice: ${doc.practice.phone}`, doc.practice.email, doc.safeguarding.lead && `Safeguarding lead: ${doc.safeguarding.lead}${doc.safeguarding.phone ? ` (${doc.safeguarding.phone})` : ''}`].filter(Boolean) as string[]} />
      </Block>
    </div>
  );
}

export function AgreementText({ doc }: { doc: PatientLinkDocument }) {
  const a = doc.agreement;
  return (
    <section className={card} data-testid="hc-agreement">
      <h2 className="text-lg font-bold text-gray-900">{a.title}</h2>
      <p className="text-xs text-gray-500">Version {a.version}</p>
      {a.sections.map(s => (
        <div key={s.id} className="space-y-1">
          <h3 className="text-sm font-semibold text-gray-900">{s.title}</h3>
          {s.paragraphs.map((p, i) => <p key={i} className="text-sm text-gray-800">{p}</p>)}
        </div>
      ))}
    </section>
  );
}

interface SignForm {
  name: string; capacity: SignerCapacity | ''; relationship: string; reason: string; phone: string;
  parentalResponsibility: boolean; childAssent: ChildAssent | ''; lacksCapacity: '' | 'yes' | 'no'; capacityConcern: string; clauses: string[];
  /** v3: a relative signing for an adult who cannot decide. */
  kinRank?: NextOfKinRank | ''; noHigherKin?: boolean;
  /** v3: the 16- or 17-year-old's own name, or that they cannot sign and why. */
  ypName?: string; ypUnable?: boolean; ypReason?: string;
}

const PNG_PREFIX = /^data:image\/png;base64,/;

/** v3: the relative is ranked in the next-of-kin order (an adult who cannot decide). */
const kinRanked = (f: Pick<SignForm, 'capacity' | 'lacksCapacity'>, doc: PatientLinkDocument) =>
  doc.signingRules?.nextOfKinOrder === true && doc.patient.ageGroup !== 'child' && f.capacity === 'relative' && f.lacksCapacity === 'yes';

export function signFormToPayload(f: SignForm, signaturePng: string, doc: PatientLinkDocument, contentHash: string, device?: string, youngSignaturePng?: string): PatientSubmissionPayload {
  const child = doc.patient.ageGroup === 'child';
  const notPatient = f.capacity !== 'patient';
  const ranked = kinRanked(f, doc);
  const kin = ranked ? NEXT_OF_KIN_ORDER.find(k => k.id === f.kinRank) : undefined;
  const teen = doc.signingRules?.youngPersonSigns === true;
  return {
    v: 1, kind: 'patient',
    signer: {
      name: f.name.trim(),
      capacity: (f.capacity || 'patient') as SignerCapacity,
      // A ranked relative's relationship is their place in the order.
      ...(notPatient ? { relationship: kin ? kin.label : f.relationship.trim(), reasonPatientNotSigning: f.reason.trim() } : {}),
      ...(f.phone.trim() ? { phone: f.phone.trim() } : {}),
      ...(child ? { parentalResponsibility: f.parentalResponsibility } : {}),
      ...(child && doc.patient.assentExpected && f.childAssent ? { childAssent: f.childAssent } : {}),
      ...(!child && notPatient ? { patientLacksCapacity: f.lacksCapacity === 'yes' } : {}),
      ...(!child && notPatient && f.lacksCapacity === 'yes' && f.capacityConcern.trim() ? { capacityConcern: f.capacityConcern.trim() } : {}),
      ...(ranked && kin ? { kinRank: kin.id } : {}),
      ...(ranked ? { noHigherKin: !!f.noHigherKin } : {}),
    },
    clauses: [...f.clauses],
    signature: { mime: 'image/png', data: signaturePng.replace(PNG_PREFIX, '') },
    agreementVersion: doc.agreement.version,
    contentHash,
    // A link with plan options: the plan this document is.
    ...(doc.planOption ? { planChoice: doc.planOption.id } : {}),
    ...(device ? { device } : {}),
    ...(teen ? {
      youngPerson: f.ypUnable
        ? { unable: true, unableReason: (f.ypReason ?? '').trim(), ...((f.ypName ?? '').trim() ? { name: (f.ypName ?? '').trim() } : {}) }
        : { name: (f.ypName ?? '').trim(), signature: { mime: 'image/png' as const, data: (youngSignaturePng ?? '').replace(PNG_PREFIX, '') } },
    } : {}),
  };
}

function SignFormView({ doc, contentHash, storeKey, store, busy, error, onSubmit }: { doc: PatientLinkDocument; contentHash: string; storeKey: string; store: Storage | null; busy: boolean; error: string | null; onSubmit: (p: PatientSubmissionPayload) => void }) {
  const child = doc.patient.ageGroup === 'child';
  const capacities: SignerCapacity[] = child ? ['parent_guardian'] : ['patient', 'relative', 'legal_representative'];
  const [f, setF] = useState<SignForm>(() => {
    const base: SignForm = {
      name: '', capacity: child ? 'parent_guardian' : '', relationship: '', reason: child ? 'The patient is a child (under 18).' : '', phone: '',
      parentalResponsibility: false, childAssent: '', lacksCapacity: '', capacityConcern: '', clauses: [],
      kinRank: '', noHigherKin: false, ypName: doc.signingRules?.youngPersonSigns ? doc.patient.name : '', ypUnable: false, ypReason: '',
    };
    try { const raw = store?.getItem(storeKey); return raw ? { ...base, ...JSON.parse(raw), ...(child ? { capacity: 'parent_guardian' } : {}) } : base; } catch { return base; }
  });
  const [sig, setSig] = useState<SignatureValue>({ method: 'signature' });
  // v3: the 16- or 17-year-old's own signature (never kept in storage either).
  const [ypSig, setYpSig] = useState<SignatureValue>({ method: 'signature' });
  const teen = doc.signingRules?.youngPersonSigns === true;
  const [problem, setProblem] = useState<string | null>(null);
  const set = (patch: Partial<SignForm>) => setF(prev => {
    const next = { ...prev, ...patch };
    try { store?.setItem(storeKey, JSON.stringify(next)); } catch { /* storage full */ }
    return next;
  });
  const toggle = (id: string) => set({ clauses: f.clauses.includes(id) ? f.clauses.filter(x => x !== id) : [...f.clauses, id] });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!f.capacity) { setProblem('Choose who is signing.'); return; }
    if (!sig.imageDataUrl) { setProblem(problemInWords('signature')); return; }
    if (!f.capacity || (!child && f.capacity !== 'patient' && !f.lacksCapacity)) { setProblem(problemInWords('capacity question')); return; }
    if (kinRanked(f, doc) && !f.kinRank) { setProblem(problemInWords('kin order')); return; }
    if (teen && !f.ypUnable && !ypSig.imageDataUrl) { setProblem(problemInWords('young person signature')); return; }
    const payload = signFormToPayload(f, sig.imageDataUrl, doc, contentHash, describeDevice(), ypSig.imageDataUrl);
    const p = patientPayloadProblem(payload, patientRequirementsOf(doc, contentHash));
    if (p) { setProblem(problemInWords(p)); return; }
    setProblem(null);
    onSubmit(payload);
  };
  const notPatient = f.capacity !== '' && f.capacity !== 'patient';
  return (
    <form onSubmit={submit} className="space-y-3 rounded-xl border-2 border-teal-200 p-3" data-testid="hc-sign-form">
      <h2 className={h2}>Sign the agreement</h2>
      {child && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-sm text-amber-900">{teen
        ? 'The patient is 16 or 17. A parent or legal guardian with parental responsibility signs and gives the legal consent; the patient signs as well, below.'
        : 'The patient is a child. A parent or legal guardian with parental responsibility must sign — not the child.'}</p>}
      <fieldset>
        <legend className="text-sm font-medium">Who is signing?</legend>
        <div className="flex flex-wrap gap-2 mt-1">
          {capacities.map(c => (
            <button key={c} type="button" onClick={() => set({ capacity: c })} aria-pressed={f.capacity === c}
              className={`min-h-[44px] px-3 rounded-full border text-sm ${f.capacity === c ? 'bg-teal-800 border-teal-800 text-white' : 'bg-white border-gray-300'}`}>
              {SIGNER_CAPACITY_LABEL[c]}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="block"><span className="text-sm font-medium">Your full name (first name and surname)</span>
        <input className={field} value={f.name} onChange={e => set({ name: e.target.value })} maxLength={LIMITS.nameMax} autoComplete="name" data-testid="hc-signer-name" /></label>
      {notPatient && (
        <>
          {!kinRanked(f, doc) && (
            <label className="block"><span className="text-sm font-medium">Relationship to the patient</span>
              <input className={field} value={f.relationship} onChange={e => set({ relationship: e.target.value })} maxLength={LIMITS.relationshipMax} placeholder={child ? 'e.g. Mother, Father, Legal guardian' : 'e.g. Son, Daughter, Wife'} /></label>
          )}
          <label className="block"><span className="text-sm font-medium">Why is the patient not signing?</span>
            <input className={field} value={f.reason} onChange={e => set({ reason: e.target.value })} maxLength={LIMITS.reasonMax} /></label>
        </>
      )}
      {child && (
        <>
          <Check checked={f.parentalResponsibility} onChange={v => set({ parentalResponsibility: v })} testId="hc-parental">I am the child&apos;s parent or legal guardian and I hold parental responsibility.</Check>
          {doc.patient.assentExpected && (
            <fieldset>
              <legend className="text-sm font-medium">The child&apos;s own agreement (assent), after the care was explained to them</legend>
              <div className="flex flex-wrap gap-2 mt-1">
                {CHILD_ASSENT.map(a => (
                  <button key={a} type="button" onClick={() => set({ childAssent: a })} aria-pressed={f.childAssent === a}
                    className={`min-h-[44px] px-3 rounded-full border text-sm ${f.childAssent === a ? 'bg-teal-800 border-teal-800 text-white' : 'bg-white border-gray-300'}`}>
                    {a === 'given' ? 'The child agrees' : a === 'declined' ? 'The child does not agree' : 'The child cannot say'}
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </>
      )}
      {!child && notPatient && (
        <fieldset>
          <legend className="text-sm font-medium">Is the patient unable to make this decision themselves?</legend>
          <div className="flex gap-2 mt-1">
            {(['yes', 'no'] as const).map(v => (
              <button key={v} type="button" onClick={() => set({ lacksCapacity: v })} aria-pressed={f.lacksCapacity === v}
                className={`min-h-[44px] px-4 rounded-full border text-sm ${f.lacksCapacity === v ? 'bg-teal-800 border-teal-800 text-white' : 'bg-white border-gray-300'}`}>
                {v === 'yes' ? 'Yes, unable' : 'No — able, but asked me to sign'}
              </button>
            ))}
          </div>
          {f.lacksCapacity === 'yes' && (
            <input className={`${field} mt-2`} value={f.capacityConcern} onChange={e => set({ capacityConcern: e.target.value })} maxLength={LIMITS.reasonMax}
              placeholder="What makes you think so? (e.g. dementia, confused since the stroke, unconscious)" aria-label="Capacity concern" />
          )}
          {kinRanked(f, doc) && (
            <div className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5" data-testid="hc-kin-order">
              <p className="text-sm text-amber-950">When no one is legally authorised to act for the patient, the next of kin signs in this order. Choose your relationship:</p>
              <div className="flex flex-col gap-1.5">
                {NEXT_OF_KIN_ORDER.map((k, i) => (
                  <button key={k.id} type="button" onClick={() => set({ kinRank: k.id })} aria-pressed={f.kinRank === k.id} data-testid={`hc-kin-${k.id}`}
                    className={`min-h-[44px] px-3 rounded-lg border text-left text-sm ${f.kinRank === k.id ? 'bg-teal-800 border-teal-800 text-white' : 'bg-white border-gray-300'}`}>
                    {i + 1}. {k.label}
                  </button>
                ))}
              </div>
              <Check checked={!!f.noHigherKin} onChange={v => set({ noHigherKin: v })} testId="hc-no-higher-kin">
                No person higher in this list is available and willing to sign. (A legally authorised representative should choose &quot;{SIGNER_CAPACITY_LABEL.legal_representative}&quot; above instead.)
              </Check>
            </div>
          )}
        </fieldset>
      )}
      {teen && (
        <fieldset className="space-y-2 rounded-lg border-2 border-teal-200 p-2.5" data-testid="hc-young-person">
          <legend className="text-sm font-medium px-1">The patient&apos;s own signature (16 or 17 years old)</legend>
          <p className="text-sm text-gray-700">You give the legal consent as parent or guardian. The patient signs here too, to show their own agreement after the care has been explained to them.</p>
          <Check checked={!!f.ypUnable} onChange={v => set({ ypUnable: v })} testId="hc-yp-unable">The young person is unable to sign</Check>
          {f.ypUnable ? (
            <label className="block"><span className="text-sm font-medium">Why are they unable to sign?</span>
              <input className={field} value={f.ypReason ?? ''} onChange={e => set({ ypReason: e.target.value })} maxLength={LIMITS.reasonMax} data-testid="hc-yp-reason" placeholder="e.g. too unwell after surgery; not at home today" /></label>
          ) : (
            <>
              <label className="block"><span className="text-sm font-medium">The young person&apos;s full name</span>
                <input className={field} value={f.ypName ?? ''} onChange={e => set({ ypName: e.target.value })} maxLength={LIMITS.nameMax} data-testid="hc-yp-name" /></label>
              <SignaturePad label="The young person's signature" value={ypSig} onChange={setYpSig} />
            </>
          )}
        </fieldset>
      )}
      <label className="block"><span className="text-sm font-medium">Phone (optional)</span>
        <input className={field} type="tel" inputMode="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} maxLength={24} /></label>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Tick each statement to confirm it</legend>
        {doc.agreement.clauses.map(c => <Check key={c.id} checked={f.clauses.includes(c.id)} onChange={() => toggle(c.id)} testId={`hc-clause-${c.id}`}>{c.text}</Check>)}
      </fieldset>
      <SignaturePad label="Signature" value={sig} onChange={setSig} />
      {(problem || error) && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{problem || error}</p>}
      <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50" data-testid="hc-sign-submit">
        {busy ? 'Sending…' : 'Sign and send'}
      </button>
      <p className="text-xs text-gray-500 text-center">Your name, the time, this device and a fingerprint (SHA-256) of the plan and agreement shown are recorded with your signature. After signing you can download a copy with a signing certificate.</p>
    </form>
  );
}

/** The signing certificate's input from what the link shows (the frozen snapshot and the submission). */
export function linkCertificateInput(doc: PatientLinkDocument, submission: SentSubmission, share: Pick<LinkMeta, 'shared_by'>, hashOk: boolean): CertificateInput {
  const p = submission.payload as PatientSubmissionPayload;
  return {
    document: doc, documentMatches: hashOk, record: recordFromPayload(p), signedAt: submission.submitted_at,
    device: p.device, ip: submission.ip ?? null, userAgent: submission.user_agent ?? null,
    linkReference: submission.share_id ?? null, submissionReference: submission.id ?? null, linkSentBy: share.shared_by,
    status: submission.status,
  };
}

function SignedCopy({ doc, submission, hash, share, hashOk }: { doc: PatientLinkDocument; submission: SentSubmission; hash: string; share: LinkMeta; hashOk: boolean }) {
  const p = submission.payload as PatientSubmissionPayload;
  const src = signatureSrc(p.signature?.data);
  const ypSrc = signatureSrc(p.youngPerson?.signature?.data);
  const [making, setMaking] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const download = async () => {
    setMaking(true); setPdfError(null);
    try {
      const { renderSignedCopyPdf, signedCopyFileName } = await import('../signedCopyPdf');
      const pdf = await renderSignedCopyPdf(linkCertificateInput(doc, submission, share, hashOk));
      pdf.save(signedCopyFileName(doc.patient.name, submission.submitted_at));
    } catch {
      setPdfError('The copy could not be made on this device. Ask the coordinator to send it to you.');
    } finally { setMaking(false); }
  };
  return (
    <Block title="Signed copy" tone="teal">
      <p className="text-sm">Signed by <strong>{p.signer.name}</strong> ({SIGNER_CAPACITY_LABEL[p.signer.capacity] ?? p.signer.capacity}{p.signer.relationship ? `, ${p.signer.relationship}` : ''}) on {fmt(submission.submitted_at)}.</p>
      {p.signer.reasonPatientNotSigning && <p className="text-sm">Why the patient did not sign: {p.signer.reasonPatientNotSigning}</p>}
      {src && <img src={src} alt="Signature" className="h-24 border rounded bg-white" />}
      {p.youngPerson && (p.youngPerson.unable
        ? <p className="text-sm">The patient (16 or 17) was unable to sign: {p.youngPerson.unableReason}</p>
        : <>
          <p className="text-sm">Also signed by the patient, <strong>{p.youngPerson.name}</strong>.</p>
          {ypSrc && <img src={ypSrc} alt="The young person's signature" className="h-24 border rounded bg-white" />}
        </>)}
      <button type="button" onClick={() => void download()} disabled={making} data-testid="hc-signed-copy-pdf"
        className="w-full min-h-[48px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50">
        {making ? 'Making the copy…' : 'Download the signed copy with its signing certificate (PDF)'}
      </button>
      {pdfError && <p role="alert" className="text-sm text-red-800">{pdfError}</p>}
      <p className="text-xs text-gray-600">Agreement version {p.agreementVersion} · SHA-256 {hash}</p>
      <p className="text-xs text-gray-600">{submission.status === 'accepted' ? 'Accepted by the practice.' : submission.status === 'rejected' ? 'The practice could not accept this signature; they will contact you.' : 'Received by the practice.'}</p>
      {doc.agreement.clauses.length > 0 && <Bullets items={doc.agreement.clauses.filter(c => p.clauses.includes(c.id)).map(c => `✓ ${c.text}`)} />}
    </Block>
  );
}

// ── The app ────────────────────────────────────────────────────────────────

export default function HomeCareLinkApp({ api: apiProp, pathname, storage }: { api?: LinkApi; pathname?: string; storage?: Storage | null }) {
  const api = useMemo(() => apiProp ?? createLinkApi(envConfig()), [apiProp]);
  const token = homeCareTokenFromPath(pathname ?? window.location.pathname);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.sessionStorage : null) : storage;
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [planChoice, setPlanChoice] = useState<string | null>(null);
  const storeKey = `homecare-link:${token ?? ''}`;
  // A team member's headshot, asked for once the PIN has opened the link (async: a refusal never breaks the page).
  const headshotApi = useMemo<HeadshotLinkApi | null>(() => (token && pin ? {
    status: async () => api.headshotStatus(token, pin),
    upload: async photo => api.addHeadshot(token, pin, photo),
  } : null), [api, token, pin]);

  const refusal = useCallback((r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'locked') setScreen({ name: 'pin', lockedUntil: r.locked_until, message: `Too many wrong PINs. The link is locked until ${fmt(r.locked_until)}. Check the PIN with the coordinator.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} ${r.attempts_left === 1 ? 'try' : 'tries'} left before the link locks for 15 minutes.` });
    else setScreen({ name: 'pin' });
  }, []);

  const open = useCallback(async (p: string) => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setBusy(true);
    try {
      const r = await api.open(token, p);
      if (r.ok) {
        setPin(p);
        setScreen({ name: 'open', share: r.share, submission: r.submission, ...openedSnapshot(r.snapshot, r.share.content_hash) });
      } else refusal(r);
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof LinkApiError ? e.message : 'Something went wrong. Please try again.' });
    } finally { setBusy(false); }
  }, [api, token, refusal]);

  const start = useCallback(async () => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setScreen({ name: 'loading' });
    try {
      const s = await api.status(token);
      setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof LinkApiError ? e.message : 'Something went wrong. Please try again.' });
    }
  }, [api, token]);

  useEffect(() => { void start(); }, [start]);
  useEffect(() => { document.title = PAGE_TITLE; }, []);

  const send = async (payload: MemberSubmissionPayload | PatientSubmissionPayload) => {
    if (!token || !pin) return;
    setBusy(true); setSubmitError(null);
    try {
      const r = await api.submit(token, pin, payload);
      if (r.ok) {
        try { store?.removeItem(storeKey); } catch { /* ignore */ }
        // Re-open to show the read-only copy.
        const again = await api.open(token, pin).catch(() => null);
        if (again && again.ok) setScreen({ name: 'open', share: again.share, submission: again.submission, ...openedSnapshot(again.snapshot, again.share.content_hash) });
        else setScreen({ name: 'sent', at: r.submitted_at, kind: payload.kind });
        return;
      }
      if (r.error === 'bad_payload') { setSubmitError(problemInWords(('detail' in r && r.detail) || '')); return; }
      if (r.error === 'submitted') { void open(pin); return; }
      refusal(r);
    } catch (e) {
      setSubmitError(e instanceof LinkApiError ? e.message : 'Sending failed. Your entries are kept — try again.');
    } finally { setBusy(false); }
  };

  if (screen.name === 'invalid') return <InvalidScreen />;
  if (screen.name === 'pin') return <PinScreen message={screen.message} lockedUntil={screen.lockedUntil} busy={busy} onSubmit={p => void open(p)} />;
  if (screen.name === 'error') {
    return (
      <Shell>
        <div className="space-y-3 text-center" data-testid="hc-error">
          <h1 className="text-lg font-bold text-gray-900">Could not open the link</h1>
          <p className="text-sm text-gray-600">{screen.message}</p>
          <button type="button" onClick={() => void start()} className="w-full min-h-[48px] rounded-xl bg-teal-800 font-semibold text-white">Try again</button>
        </div>
      </Shell>
    );
  }
  if (screen.name === 'sent') {
    return (
      <Shell>
        <div className="space-y-3 text-center" data-testid="hc-sent">
          <span className="mx-auto inline-flex rounded-full bg-emerald-50 p-3 text-emerald-700"><CheckCircle2 size={32} aria-hidden="true" /></span>
          <h1 className="text-lg font-bold text-gray-900">Sent — thank you</h1>
          <p className="text-sm text-gray-600">{screen.kind === 'patient' ? 'Your signed agreement was received' : 'Your answer was received'} at {fmt(screen.at)}. The coordinator will be in touch.</p>
        </div>
      </Shell>
    );
  }
  if (screen.name === 'open') {
    const sub = screen.submission;
    // Plan options: the plan signed, else the plan being chosen (nothing until one is chosen).
    const signedChoice = sub ? (sub.payload as PatientSubmissionPayload).planChoice ?? screen.options?.[0]?.id : undefined;
    const option = screen.options?.find(o => o.id === (signedChoice ?? planChoice));
    const doc = option ? option.document : screen.document;
    const docHash = option ? option.contentHash : screen.share.content_hash;
    const mustChoose = !!screen.options && !option;
    return (
      <Shell wide>
        <div className="space-y-4">
          {!screen.hashOk && (
            <p role="alert" className="flex gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle size={18} className="flex-none" /> This page does not match what the practice sent. Do not sign or answer; ask the coordinator for a new link.</p>
          )}
          {doc.kind === 'member' ? (
            <>
              {headshotApi && <LinkHeadshotPrompt api={headshotApi} />}
              <MemberBrief doc={doc} />
              {sub ? (
                <Block title="Your answer was sent" tone="teal">
                  <p className="text-sm">{(sub.payload as MemberSubmissionPayload).decision === 'accept'
                    ? `You accepted, at ${naira((sub.payload as MemberSubmissionPayload).feePerVisit ?? 0)} per visit,`
                    : 'You declined'} on {fmt(sub.submitted_at)}. {sub.status === 'accepted' ? 'The coordinator has added it to the plan.' : sub.status === 'rejected' ? 'The coordinator will contact you.' : 'The coordinator will review it.'}</p>
                </Block>
              ) : screen.hashOk && <MemberForm doc={doc} storeKey={storeKey} store={store} busy={busy} error={submitError} onSubmit={p => void send(p)} />}
            </>
          ) : (
            <>
              {pin && token && <WeeklyUpdates api={api} token={token} pin={pin} />}
              {screen.options && !sub && screen.hashOk && <PlanChooser options={screen.options} chosen={planChoice} onChoose={id => { setPlanChoice(id); setSubmitError(null); }} />}
              {mustChoose ? (
                <p className="rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-950" data-testid="hc-plan-choose-first">Choose a plan above to see its fees and the agreement to sign.</p>
              ) : doc.kind === 'patient' && (
                <>
                  <PatientPlan doc={doc} />
                  {pin && token && screen.hashOk && doc.fees.requiredUpfront > 0 && <PlanPayments api={api} token={token} pin={pin} upfront={doc.fees.requiredUpfront} signed={!!sub} practice={doc.practice} patient={doc.patient} />}
                  <AgreementText doc={doc} />
                  {sub ? <SignedCopy doc={doc} submission={sub} hash={docHash} share={screen.share} hashOk={screen.hashOk} />
                    : screen.hashOk && <SignFormView key={docHash} doc={doc} contentHash={docHash} storeKey={storeKey} store={store} busy={busy} error={submitError} onSubmit={p => void send(p)} />}
                </>
              )}
            </>
          )}
          <p className="text-xs text-gray-500 text-center">Sent by {screen.share.shared_by || 'the practice'} · link valid until {fmt(screen.share.expires_at)}</p>
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      <p className="text-center text-sm text-gray-600" role="status" data-testid="hc-loading">Opening…</p>
    </Shell>
  );
}
