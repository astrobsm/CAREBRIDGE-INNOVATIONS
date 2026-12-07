/**
 * /home-care-join — the OPEN "Join our home care team" form (no login, no
 * PIN). A professional or carer offers to join the practice's home-care team:
 * profession and registration, experience and skills, contacts and the areas
 * they cover, availability, usual fee, referees, consents and a signature.
 *
 * Nothing happens on submit except that the profile is stored as PENDING for
 * the practice to review (verify the registration, call referees). No bank
 * details or ID documents are collected here.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2 } from 'lucide-react';
import SignaturePad, { type SignatureValue } from '../../surgery/preop/components/SignaturePad';
import {
  COMPETENCIES, DAYS, INTAKE_LIMITS, JOIN_CONSENTS, JOIN_PRIVACY_NOTICE, JOIN_ROLE_OPTIONS, NOT_COLLECTED_ON_JOIN, TIMES,
  intakeProblemInWords, joinRegistrationRequired, teamProfileProblem,
} from '../intake';
import { TEAM_STANDARDS } from '../standards';
import { DEFAULT_REGISTRATION_BODY, REGISTRATION_BODIES, type TeamRole } from '../types';
import { emptyJoinForm, joinFormToPayload, restoreDraft, type JoinForm } from './intakeForms';
import { createIntakeApi, intakeEnvConfig, IntakeApiError, type IntakeApi, type PublicInfo } from './intakeApi';
import HeadshotCapture from '../../headshots/HeadshotCapture';
import type { HeadshotPayload } from '../../headshots/headshotRules';
import { CallPractice, Card, Check, Chips, Choice, Honeypot, Input, PrivacyNotice, Shell, TextArea, describeDevice, field, fitSignature, useDraft } from './intakeUi';

export const JOIN_TITLE = 'Join our home care team';
export const JOIN_DRAFT_KEY = 'homecare-join:v1';
export const JOIN_PHOTO_NOTE = 'The practice uses this photo to identify you on your team profile and on your ID card. It is seen only by the practice.';
export const JOIN_SIGNATURE_NOTICE = 'Your signature confirms this profile, your declaration and the consents above. It is not a contract of engagement: the practice will contact you after checking your details.';

type Screen = { name: 'form' } | { name: 'sent'; reference: string | null } | { name: 'closed' };

export default function JoinApp({ api: apiProp, storage }: { api?: IntakeApi; storage?: Storage | null }) {
  const api = useMemo(() => apiProp ?? createIntakeApi(intakeEnvConfig()), [apiProp]);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.sessionStorage : null) : storage;
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [screen, setScreen] = useState<Screen>({ name: 'form' });
  const [f, set, clearDraft] = useDraft<JoinForm>(JOIN_DRAFT_KEY, store, () => restoreDraft(emptyJoinForm(), (() => { try { return store?.getItem(JOIN_DRAFT_KEY); } catch { return null; } })()));
  const [sig, setSig] = useState<SignatureValue>({ method: 'signature' });
  // The headshot: required on this page (kept in memory only, not in the saved draft).
  const [photo, setPhoto] = useState<HeadshotPayload | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { document.title = JOIN_TITLE; }, []);
  useEffect(() => {
    let live = true;
    api.info().then(i => { if (!live) return; setInfo(i); if (i && i.team_signup_open === false) setScreen({ name: 'closed' }); }).catch(() => { /* offline */ });
    return () => { live = false; };
  }, [api]);

  const regNeeded = joinRegistrationRequired(f.role);

  const chooseRole = (role: TeamRole) => set({ role, regBody: f.regBody || DEFAULT_REGISTRATION_BODY[role] || '' });

  const setReferee = (i: number, patch: Partial<JoinForm['referees'][number]>) =>
    set({ referees: f.referees.map((r, j) => (j === i ? { ...r, ...patch } : r)) });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!photo) { setProblem(intakeProblemInWords('photo')); return; }
    if (!sig.imageDataUrl) { setProblem(intakeProblemInWords('signature')); return; }
    const png = await fitSignature(sig.imageDataUrl, INTAKE_LIMITS.signatureMaxChars).catch(() => sig.imageDataUrl!);
    const payload = joinFormToPayload(f, png, new Date(), describeDevice(), photo);
    const p = teamProfileProblem(payload);
    if (p === 'spam') { clearDraft(); setScreen({ name: 'sent', reference: null }); return; }
    if (p) { setProblem(intakeProblemInWords(p)); return; }
    setProblem(null);
    setBusy(true);
    try {
      const r = await api.join(payload);
      if (r.ok) { clearDraft(); setScreen({ name: 'sent', reference: r.reference }); window.scrollTo?.(0, 0); return; }
      if (r.error === 'bad_payload') setProblem(intakeProblemInWords(('detail' in r && r.detail) || ''));
      else if (r.error === 'rate_limited') setProblem('We have received several profiles from this connection recently. Please try again later, or call the practice.');
      else if (r.error === 'closed') setScreen({ name: 'closed' });
      else setProblem('The service is busy. Please try again in a few minutes.');
    } catch (err) {
      setProblem(err instanceof IntakeApiError ? err.message : 'Sending failed. Your answers are kept — try again.');
    } finally { setBusy(false); }
  };

  if (screen.name === 'sent') {
    return (
      <Shell title={JOIN_TITLE} info={info}>
        <div className="space-y-3 text-center" data-testid="hc-join-sent">
          <span className="mx-auto inline-flex rounded-full bg-emerald-50 p-3 text-emerald-700"><CheckCircle2 size={32} aria-hidden="true" /></span>
          <h1 className="text-lg font-bold text-gray-900">Thank you — your profile was received</h1>
          {screen.reference && <p className="text-sm text-gray-700">Your reference is <strong className="font-mono text-lg tracking-wider" data-testid="hc-join-ref">{screen.reference}</strong>.</p>}
          <p className="text-sm text-gray-700">The practice will check your registration and references and contact you. Being in our team directory does not guarantee assignments; each assignment is offered separately, with its own fee.</p>
          <CallPractice info={info} />
        </div>
      </Shell>
    );
  }
  if (screen.name === 'closed') {
    return (
      <Shell title={JOIN_TITLE} info={info}>
        <div className="space-y-3 text-center" data-testid="hc-join-closed">
          <h1 className="text-lg font-bold">We are not taking new team profiles online right now</h1>
          <CallPractice info={info} />
        </div>
      </Shell>
    );
  }

  return (
    <Shell title={JOIN_TITLE} info={info}>
      <form onSubmit={e => void submit(e)} className="space-y-4" data-testid="hc-join-form" noValidate>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-gray-900">{JOIN_TITLE}</h1>
          <p className="text-sm text-gray-700">Nurses, doctors, physiotherapists, dietitians, carers and other professionals who would like to give home care with our practice in and around Enugu: tell us about yourself. Fields marked <span className="text-red-700">*</span> are needed.</p>
          <p className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-sm text-amber-900">{NOT_COLLECTED_ON_JOIN}</p>
        </div>
        <Honeypot value={f.website} onChange={v => set({ website: v })} />

        <Card title="1. About you">
          <Input label="Full name (first name and surname)" value={f.name} onChange={v => set({ name: v })} autoComplete="name" maxLength={INTAKE_LIMITS.nameMax} required testId="hc-join-name" />
          <Choice label="Profession / role" options={JOIN_ROLE_OPTIONS} value={f.role} onChange={chooseRole} required />
          {(f.role === 'other') && <Input label="Describe your role" value={f.roleDetail} onChange={v => set({ roleDetail: v })} maxLength={80} required />}
          <HeadshotCapture value={photo} onChange={setPhoto} required label="Your photo (headshot)" testId="hc-join-photo" />
          <p className="text-xs text-gray-600">{JOIN_PHOTO_NOTE}</p>
        </Card>

        <Card title="2. Registration and experience">
          {f.role && !regNeeded && <p className="text-xs text-gray-600">Registration is optional for care assistants / caregivers. Add it if you have one.</p>}
          <label className="block"><span className="text-sm font-medium text-gray-800">Registration body{regNeeded ? <span className="text-red-700"> *</span> : <span className="text-gray-500 font-normal"> (optional)</span>}</span>
            <select className={field} value={f.regBody} onChange={e => set({ regBody: e.target.value })}>
              <option value="">—</option>
              {REGISTRATION_BODIES.map(b => <option key={b.id} value={b.id}>{b.label}</option>)}
              <option value="Other">Other</option>
            </select>
          </label>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Registration / licence number" value={f.regNumber} onChange={v => set({ regNumber: v })} maxLength={60} required={regNeeded} />
            <Input label="Licence valid until" type="date" value={f.regExpires} onChange={v => set({ regExpires: v })} help="The expiry date on your current licence." />
          </div>
          <TextArea label="Qualifications" value={f.qualifications} onChange={v => set({ qualifications: v })} rows={2} maxLength={INTAKE_LIMITS.textMax} placeholder="e.g. RN, RM; BNSc (UNN); post-basic perioperative nursing" />
          <Input label="Years of experience" inputMode="numeric" value={f.years} onChange={v => set({ years: v.replace(/\D/g, '').slice(0, 2) })} />
          <Chips label="Skills and experience (choose all that apply)" options={COMPETENCIES} value={f.competencies} onChange={competencies => set({ competencies })} />
          <Input label="Other skills" value={f.otherCompetency} onChange={v => set({ otherCompetency: v })} maxLength={INTAKE_LIMITS.shortMax} />
        </Card>

        <Card title="3. Contact and coverage">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Phone (WhatsApp)" type="tel" inputMode="tel" value={f.phone} onChange={v => set({ phone: v })} autoComplete="tel" maxLength={24} required />
            <Input label="Email" type="email" inputMode="email" value={f.email} onChange={v => set({ email: v })} maxLength={INTAKE_LIMITS.emailMax} />
            <Input label="Where you live (area / LGA)" value={f.homeArea} onChange={v => set({ homeArea: v })} maxLength={120} required />
            <Input label="Areas you can cover" value={f.coverAreas} onChange={v => set({ coverAreas: v })} placeholder="e.g. Enugu North, Independence Layout, Trans-Ekulu" maxLength={INTAKE_LIMITS.shortMax * 2} />
          </div>
          <Chips label="Days you are usually available" options={DAYS} value={f.days} onChange={days => set({ days })} required />
          <Choice label="Usual times" options={TIMES} value={f.times} onChange={times => set({ times })} />
          <Input label="Availability notes" value={f.availabilityNotes} onChange={v => set({ availabilityNotes: v })} placeholder="e.g. Weekends only; nights possible" maxLength={INTAKE_LIMITS.shortMax * 2} />
          <Input label="Your usual fee per visit (₦)" inputMode="numeric" value={f.fee} onChange={v => set({ fee: v })} help="Optional. Each assignment is offered with its own fee, which you confirm on the assignment link." />
        </Card>

        <Card title="4. Referees (optional)">
          <p className="text-xs text-gray-600">Up to two people who know your work (a supervisor, matron or consultant), not relatives.</p>
          {f.referees.map((r, i) => (
            <div key={i} className="grid gap-2 sm:grid-cols-3">
              <Input label={`Referee ${i + 1} name`} value={r.name} onChange={v => setReferee(i, { name: v })} maxLength={INTAKE_LIMITS.nameMax} />
              <Input label="Phone" type="tel" inputMode="tel" value={r.phone} onChange={v => setReferee(i, { phone: v })} maxLength={24} />
              <Input label="How they know you" value={r.relationship} onChange={v => setReferee(i, { relationship: v })} placeholder="e.g. Ward manager, UNTH" maxLength={80} />
            </div>
          ))}
        </Card>

        <Card title="5. Our standards, consent and signature" testId="hc-join-consents">
          <details className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">
            <summary className="cursor-pointer font-medium">Our home-care standards (summary)</summary>
            <ul className="mt-2 space-y-1.5 list-disc pl-5">
              {TEAM_STANDARDS.map(s => <li key={s.title}><strong>{s.title}:</strong> {s.points[0]}</li>)}
            </ul>
          </details>
          <PrivacyNotice items={JOIN_PRIVACY_NOTICE} />
          {JOIN_CONSENTS.map(c => (
            <Check key={c.id} checked={f.consents.includes(c.id)} testId={`hc-join-consent-${c.id}`}
              onChange={v => set({ consents: v ? [...f.consents.filter(x => x !== c.id), c.id] : f.consents.filter(x => x !== c.id) })}>{c.text}</Check>
          ))}
          <p className="rounded-lg bg-gray-50 border border-gray-200 p-2.5 text-sm text-gray-800">{JOIN_SIGNATURE_NOTICE}</p>
          <Input label="Your full name (as you sign)" value={f.signerName} onChange={v => set({ signerName: v })} autoComplete="name" maxLength={INTAKE_LIMITS.nameMax} required />
          <SignaturePad label="Signature" value={sig} onChange={setSig} />
          <p className="text-xs text-gray-500">Your name, the time, this device and a fingerprint (SHA-256) of the answers above are recorded with your signature.</p>
        </Card>

        {problem && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{problem}</p>}
        <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50" data-testid="hc-join-submit">
          {busy ? 'Sending…' : 'Sign and send my profile'}
        </button>
      </form>
    </Shell>
  );
}
