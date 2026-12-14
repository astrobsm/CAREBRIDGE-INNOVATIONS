/**
 * /home-care-apply — the OPEN application form for home care (no login, no
 * PIN). One practice-wide link, shared on WhatsApp, flyers and the website.
 *
 * Who is applying → the patient → home address → the care needed → health
 * background → mobility and home → preferences → consents → signature →
 * send. The answer is a reference (HC-XXXXXX) and the fee page (FeePage.tsx):
 * the home assessment fee, the account, and the receipt upload. The
 * practice reviews every application before anything happens; nothing is
 * created in the medical record until a member of staff accepts it.
 *
 * Text only (no photos). HIV is not asked here. The form (never the
 * signature) is kept in this tab's sessionStorage until it is sent.
 */

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, MapPin } from 'lucide-react';
import SignaturePad, { type SignatureValue } from '../../surgery/preop/components/SignaturePad';
import {
  APPLICANT_ROLES, APPLY_CONDITIONS, APPLY_CONSENTS, APPLY_PRIVACY_NOTICE, APPLY_SIGNATURE_NOTICE, CARE_NEEDS, DAYS,
  EMERGENCY_NOTICE, EXISTING_PATIENT, FEES_EXCLUSION_NOTICE, HEARD_FROM, INTAKE_LIMITS, MOBILITY, TIMES, WHAT_HAPPENS_NEXT,
  applicationAge, applicationProblem, intakeProblemInWords, requiredApplyConsents,
} from '../intake';
import { applyFormToPayload, emptyApplyForm, restoreDraft, type ApplyForm } from './intakeForms';
import { createIntakeApi, intakeEnvConfig, IntakeApiError, type IntakeApi, type PublicInfo } from './intakeApi';
import { feePageFromHash, feePageUrl } from '../paymentProof';
import FeePage from './FeePage';
import {
  CallPractice, Card, Check, Chips, Choice, EmergencyNotice, Honeypot, Input, NextSteps, PrivacyNotice, Shell, TextArea,
  describeDevice, field, fitSignature, useDraft,
} from './intakeUi';

export const APPLY_TITLE = 'Apply for home care';
export const APPLY_DRAFT_KEY = 'homecare-apply:v1';

type Screen = { name: 'form' } | { name: 'sent'; reference: string | null; at: string } | { name: 'closed' }
  | { name: 'fee'; reference: string; token: string; justSent: boolean };

const origin = () => (typeof window !== 'undefined' ? window.location.origin : '');

/** The private fee page from the address, when the page was opened from its link. */
function initialScreen(): Screen {
  const page = typeof window !== 'undefined' ? feePageFromHash(window.location.hash) : null;
  return page ? { name: 'fee', ...page, justSent: false } : { name: 'form' };
}

const fmt = (v: string) => {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

function SentScreen({ info, reference, at }: { info: PublicInfo | null; reference: string | null; at: string }) {
  return (
    <Shell title={APPLY_TITLE} info={info}>
      <div className="space-y-4" data-testid="hc-apply-sent">
        <div className="text-center space-y-2">
          <span className="mx-auto inline-flex rounded-full bg-emerald-50 p-3 text-emerald-700"><CheckCircle2 size={32} aria-hidden="true" /></span>
          <h1 className="text-lg font-bold text-gray-900">Application received — thank you</h1>
          {reference && <p className="text-sm text-gray-700">Your reference is <strong className="font-mono text-lg tracking-wider" data-testid="hc-apply-ref">{reference}</strong>. Please write it down or take a screenshot.</p>}
          <p className="text-xs text-gray-500">Received {fmt(at)}</p>
        </div>
        <NextSteps steps={WHAT_HAPPENS_NEXT} exclusion={FEES_EXCLUSION_NOTICE} />
        <EmergencyNotice text={EMERGENCY_NOTICE} />
        <div className="text-center"><CallPractice info={info} /></div>
      </div>
    </Shell>
  );
}

export default function ApplyApp({ api: apiProp, storage }: { api?: IntakeApi; storage?: Storage | null }) {
  const api = useMemo(() => apiProp ?? createIntakeApi(intakeEnvConfig()), [apiProp]);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.sessionStorage : null) : storage;
  const [info, setInfo] = useState<PublicInfo | null>(null);
  const [screen, setScreen] = useState<Screen>(initialScreen);
  const [f, set, clearDraft] = useDraft<ApplyForm>(APPLY_DRAFT_KEY, store, () => restoreDraft(emptyApplyForm(), (() => { try { return store?.getItem(APPLY_DRAFT_KEY); } catch { return null; } })()));
  const [sig, setSig] = useState<SignatureValue>({ method: 'signature' });
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);

  useEffect(() => { document.title = APPLY_TITLE; }, []);
  // A fee-page link opened in a tab that already shows the form changes only the #fragment.
  useEffect(() => {
    const onHash = () => { const page = feePageFromHash(window.location.hash); if (page) setScreen({ name: 'fee', ...page, justSent: false }); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    let live = true;
    api.info().then(i => { if (!live) return; setInfo(i); if (i && i.applications_open === false) setScreen(s => (s.name === 'fee' ? s : { name: 'closed' })); }).catch(() => { /* offline: the form still works; sending will say so */ });
    return () => { live = false; };
  }, [api]);

  const age = applicationAge({ patient: { dateOfBirth: f.dobMode === 'dob' && f.dob ? f.dob : undefined, ageYears: f.dobMode === 'age' && /^\d{1,3}$/.test(f.ageYears.trim()) ? Number(f.ageYears) : undefined } as never });
  const child = age !== null && age < 18;
  const notPatient = f.role !== '' && f.role !== 'patient';
  const consents = APPLY_CONSENTS.filter(c => requiredApplyConsents(f.role).includes(c.id));

  // The signer is usually the person filling in the form: offer their name.
  useEffect(() => {
    if (f.signerName.trim()) return;
    const n = f.role === 'patient' ? f.fullName : f.applicantName;
    if (n.trim().includes(' ')) set({ signerName: n.trim() });
  }, [f.role]); // eslint-disable-line react-hooks/exhaustive-deps

  const locate = () => {
    if (!navigator.geolocation) { setProblem('This phone cannot share its location. Describe the landmark instead.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      pos => { setLocating(false); set({ gps: { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)), accuracyM: Math.round(pos.coords.accuracy) } }); },
      () => { setLocating(false); setProblem('Location not available. Allow location access and try again, or describe the landmark.'); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!f.role) { setProblem(intakeProblemInWords('applicant role')); return; }
    if (!sig.imageDataUrl) { setProblem(intakeProblemInWords('signature')); return; }
    const png = await fitSignature(sig.imageDataUrl, INTAKE_LIMITS.signatureMaxChars).catch(() => sig.imageDataUrl!);
    const payload = applyFormToPayload(f, png, new Date(), describeDevice());
    const p = applicationProblem(payload);
    if (p === 'spam') { clearDraft(); setScreen({ name: 'sent', reference: null, at: new Date().toISOString() }); return; }
    if (p) { setProblem(intakeProblemInWords(p)); return; }
    setProblem(null);
    setBusy(true);
    try {
      const r = await api.apply(payload);
      if (r.ok && r.fee_token) {
        clearDraft();
        // The address becomes the private fee page: a reload or a bookmark comes back here.
        try { window.history.replaceState(null, '', feePageUrl(origin(), r.reference, r.fee_token)); } catch { /* the page still shows */ }
        setScreen({ name: 'fee', reference: r.reference, token: r.fee_token, justSent: true });
        window.scrollTo?.(0, 0);
        return;
      }
      if (r.ok) { clearDraft(); setScreen({ name: 'sent', reference: r.reference, at: r.submitted_at }); window.scrollTo?.(0, 0); return; }
      if (r.error === 'bad_payload') setProblem(intakeProblemInWords(('detail' in r && r.detail) || ''));
      else if (r.error === 'rate_limited') setProblem('We have received several applications from this connection recently. Please try again later, or call the practice.');
      else if (r.error === 'closed') setScreen({ name: 'closed' });
      else setProblem('The service is busy. Please try again in a few minutes, or call the practice.');
    } catch (err) {
      setProblem(err instanceof IntakeApiError ? err.message : 'Sending failed. Your answers are kept — try again.');
    } finally { setBusy(false); }
  };

  if (screen.name === 'fee') return <FeePage api={api} info={info} title={APPLY_TITLE} reference={screen.reference} token={screen.token} justSent={screen.justSent} origin={origin()} />;
  if (screen.name === 'sent') return <SentScreen info={info} reference={screen.reference} at={screen.at} />;
  if (screen.name === 'closed') {
    return (
      <Shell title={APPLY_TITLE} info={info}>
        <div className="space-y-3 text-center" data-testid="hc-apply-closed">
          <h1 className="text-lg font-bold">Online applications are paused</h1>
          <p className="text-sm text-gray-700">Please call the practice to ask about home care.</p>
          <CallPractice info={info} />
        </div>
      </Shell>
    );
  }

  return (
    <Shell title={APPLY_TITLE} info={info}>
      <form onSubmit={e => void submit(e)} className="space-y-4" data-testid="hc-apply-form" noValidate>
        <div className="space-y-2">
          <h1 className="text-xl font-bold text-gray-900">{APPLY_TITLE}</h1>
          <p className="text-sm text-gray-700">Tell us about the patient and the care needed at home. It takes about 10 minutes. Fields marked <span className="text-red-700">*</span> are needed.</p>
          <EmergencyNotice text={EMERGENCY_NOTICE} />
          <NextSteps steps={WHAT_HAPPENS_NEXT} exclusion={FEES_EXCLUSION_NOTICE} />
        </div>
        <Honeypot value={f.website} onChange={v => set({ website: v })} />

        <Card title="1. Who is filling in this form?">
          <Choice label="I am" options={APPLICANT_ROLES} value={f.role} onChange={role => set({ role })} required />
          {notPatient && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Your full name" value={f.applicantName} onChange={v => set({ applicantName: v })} autoComplete="name" maxLength={INTAKE_LIMITS.nameMax} required />
              <Input label="Your phone (WhatsApp if possible)" type="tel" inputMode="tel" value={f.applicantPhone} onChange={v => set({ applicantPhone: v })} autoComplete="tel" maxLength={24} required />
              <Input label="Your relationship to the patient" value={f.relationship} onChange={v => set({ relationship: v })} placeholder={f.role === 'parent_guardian' ? 'e.g. Mother, Father, Legal guardian' : 'e.g. Son, Daughter, Wife, Carer'} maxLength={60} required />
              <Input label="Your email" type="email" inputMode="email" value={f.applicantEmail} onChange={v => set({ applicantEmail: v })} maxLength={INTAKE_LIMITS.emailMax} />
            </div>
          )}
        </Card>

        <Card title="2. The patient">
          <Input label="Patient's full name (first name and surname)" value={f.fullName} onChange={v => set({ fullName: v })} maxLength={INTAKE_LIMITS.nameMax} required testId="hc-apply-name" />
          <Choice label="Date of birth or age" options={[{ id: 'dob', label: 'Date of birth' }, { id: 'age', label: 'Age only' }] as const} value={f.dobMode} onChange={dobMode => set({ dobMode })} required />
          {f.dobMode === 'dob'
            ? <Input label="Date of birth" type="date" value={f.dob} onChange={v => set({ dob: v })} required />
            : <Input label="Age in years" inputMode="numeric" value={f.ageYears} onChange={v => set({ ageYears: v.replace(/\D/g, '').slice(0, 3) })} required />}
          {child && f.role !== 'parent_guardian' && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-sm text-amber-900">The patient is under 18. A parent or legal guardian must fill in this form — choose “I am the parent / legal guardian” above.</p>}
          <Choice label="Sex" options={[{ id: 'female', label: 'Female' }, { id: 'male', label: 'Male' }] as const} value={f.sex} onChange={sex => set({ sex })} required />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Patient's phone" type="tel" inputMode="tel" value={f.phone} onChange={v => set({ phone: v })} maxLength={24} required={f.role === 'patient'} />
            <Input label="Another phone number" type="tel" inputMode="tel" value={f.altPhone} onChange={v => set({ altPhone: v })} maxLength={24} />
            <Input label="Patient's email" type="email" inputMode="email" value={f.email} onChange={v => set({ email: v })} maxLength={INTAKE_LIMITS.emailMax} />
          </div>
          <Choice label="Has the patient been seen at our practice before?" options={EXISTING_PATIENT} value={f.existing} onChange={existing => set({ existing })} required />
          {f.existing === 'yes' && <Input label="Hospital / folder number, if you know it" value={f.hospitalNumber} onChange={v => set({ hospitalNumber: v })} maxLength={INTAKE_LIMITS.hospitalNumberMax} />}
        </Card>

        <Card title="3. Where the patient will be cared for">
          <TextArea label="House address" value={f.house} onChange={v => set({ house: v })} rows={2} maxLength={INTAKE_LIMITS.shortMax} required />
          <Input label="Landmark / directions" value={f.landmark} onChange={v => set({ landmark: v })} placeholder="e.g. Opposite the Total filling station, blue gate" maxLength={INTAKE_LIMITS.shortMax} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="LGA" value={f.lga} onChange={v => set({ lga: v })} placeholder="e.g. Enugu North" maxLength={80} required />
            <Input label="State" value={f.state} onChange={v => set({ state: v })} maxLength={80} required />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={locate} disabled={locating} className="inline-flex items-center gap-1 min-h-[44px] px-3 rounded-lg border border-gray-300 text-sm">
              <MapPin size={16} aria-hidden="true" /> {locating ? 'Finding…' : f.gps ? 'Update my location' : 'Use my location (if you are at the house)'}
            </button>
            {f.gps && <span className="text-xs text-gray-600">Location saved (±{f.gps.accuracyM ?? '?'} m). <button type="button" className="underline" onClick={() => set({ gps: null })}>Remove</button></span>}
          </div>
        </Card>

        <Card title="4. The care needed">
          <Chips label="What kind of care is needed? (choose all that apply)" options={CARE_NEEDS} value={f.needs} onChange={needs => set({ needs })} required />
          {f.needs.includes('other') && <Input label="Other care needed" value={f.otherNeed} onChange={v => set({ otherNeed: v })} maxLength={INTAKE_LIMITS.shortMax} required />}
          <TextArea label="Describe the problem in your own words" value={f.description} onChange={v => set({ description: v })} rows={4} maxLength={INTAKE_LIMITS.descriptionMax} required
            placeholder="e.g. Leg wound after a road accident, needs dressing every 2 days; cannot travel to the clinic." />
        </Card>

        <Card title="5. Health background">
          <Input label="Main diagnosis or condition, if known" value={f.diagnosis} onChange={v => set({ diagnosis: v })} maxLength={INTAKE_LIMITS.shortMax * 2} />
          <Input label="Recent operation or hospital stay (where and when)" value={f.recentSurgery} onChange={v => set({ recentSurgery: v })} placeholder="e.g. Skin graft at UNTH, 20 November" maxLength={INTAKE_LIMITS.shortMax * 2} />
          <Input label="Referring doctor or hospital" value={f.referrer} onChange={v => set({ referrer: v })} maxLength={INTAKE_LIMITS.shortMax * 2} />
          <TextArea label="Medicines the patient takes now" value={f.medicines} onChange={v => set({ medicines: v })} rows={2} maxLength={INTAKE_LIMITS.textMax} />
          <Input label="Allergies" value={f.allergies} onChange={v => set({ allergies: v })} placeholder="e.g. Penicillin; none known" maxLength={INTAKE_LIMITS.shortMax * 2} />
          <Chips label="Does the patient have any of these?" options={APPLY_CONDITIONS} value={f.conditions} onChange={conditions => set({ conditions })} help="Optional. Tick any that apply." />
          <Input label="Any other long-term condition" value={f.otherCondition} onChange={v => set({ otherCondition: v })} maxLength={INTAKE_LIMITS.shortMax * 2} />
        </Card>

        <Card title="6. At home">
          <Choice label="How well does the patient walk?" options={MOBILITY} value={f.mobility} onChange={mobility => set({ mobility })} required />
          <Input label="Who lives with the patient?" value={f.livesWith} onChange={v => set({ livesWith: v })} placeholder="e.g. Wife and two adult children; lives alone" maxLength={INTAKE_LIMITS.shortMax} />
          {age !== null && age >= 65 && <p className="text-xs text-gray-600">For an older person, please mention any falls, memory problems or difficulty eating in the description above.</p>}
        </Card>

        <Card title="7. Your preferences">
          <Input label="Preferred start date" type="date" value={f.startDate} onChange={v => set({ startDate: v })} />
          <Chips label="Preferred visit days" options={DAYS} value={f.days} onChange={days => set({ days })} />
          <Choice label="Preferred time" options={TIMES} value={f.times} onChange={times => set({ times })} />
          <TextArea label="Anything else we should know" value={f.notes} onChange={v => set({ notes: v })} rows={2} maxLength={INTAKE_LIMITS.textMax} />
          <label className="block"><span className="text-sm font-medium text-gray-800">How did you hear about us? <span className="text-gray-500 font-normal">(optional)</span></span>
            <select className={field} value={f.heardFrom} onChange={e => set({ heardFrom: e.target.value as ApplyForm['heardFrom'] })}>
              <option value="">—</option>
              {HEARD_FROM.map(h => <option key={h.id} value={h.id}>{h.label}</option>)}
            </select>
          </label>
        </Card>

        <Card title="8. Consent and signature" testId="hc-apply-consents">
          <PrivacyNotice items={APPLY_PRIVACY_NOTICE} />
          {!f.role && <p className="text-sm text-gray-600">Choose who is filling in the form (section 1) to see the statements to confirm.</p>}
          {consents.map(c => (
            <Check key={c.id} checked={f.consents.includes(c.id)} testId={`hc-apply-consent-${c.id}`}
              onChange={v => set({ consents: v ? [...f.consents.filter(x => x !== c.id), c.id] : f.consents.filter(x => x !== c.id) })}>
              {c.id === 'meds_lab_excluded' ? <strong>{c.text}</strong> : c.text}
            </Check>
          ))}
          <p className="rounded-lg bg-gray-50 border border-gray-200 p-2.5 text-sm text-gray-800">{APPLY_SIGNATURE_NOTICE}</p>
          <Input label="Your full name (as you sign)" value={f.signerName} onChange={v => set({ signerName: v })} autoComplete="name" maxLength={INTAKE_LIMITS.nameMax} required testId="hc-apply-signer" />
          <SignaturePad label="Signature" value={sig} onChange={setSig} />
          <p className="text-xs text-gray-500">Your name, the time, this device and a fingerprint (SHA-256) of the answers above are recorded with your signature.</p>
        </Card>

        {problem && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{problem}</p>}
        <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50" data-testid="hc-apply-submit">
          {busy ? 'Sending…' : 'Sign and send the application'}
        </button>
      </form>
    </Shell>
  );
}
