/**
 * The public visit-log page, /home-care-visit/<token>: no login.
 *
 *   status -> PIN -> open -> the member's duties, the patient's home (map
 *   link), precautions and red flags, their past visits, and "Record a visit":
 *     Arrive  GPS + the phone's time (sent at once when there is signal, so
 *             the server stamps its own arrival time; otherwise later);
 *     Visit   services ticked, vitals (age-appropriate pain tool), wound,
 *             medicines given with times, every red flag asked (a "yes" shows
 *             what to do at once and marks the visit urgent), notes and SBAR
 *             handover, the patient's / family's name and signature;
 *     Leave   GPS + time, then send.
 *   The visit is kept on the phone (localStorage, never the PIN) until the
 *   server has it, so no signal loses nothing: "Send now" when back online.
 *   Photos (optional, up to 4 a visit) are shrunk on the phone, kept in
 *   IndexedDB until the visit has reached the server, then sent one by one.
 *
 * Talks to the server only through ./api.ts (four anonymous RPCs).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AlertTriangle, Camera, CheckCircle2, Lock, MapPin, Phone, ShieldAlert, WifiOff } from 'lucide-react';
import SignaturePad, { type SignatureValue } from '../../../surgery/preop/components/SignaturePad';
import { hashOf } from '../../../surgery/preop/sha256';
import { checkPoint, distanceText, mapUrl } from '../geo';
import { homeCareVisitTokenFromPath } from '../route';
import { visitPayloadProblem, visitProblemInWords } from '../visitValidate';
import {
  EXUDATE_LEVELS, VISIT_FLAG_LABEL, WOUND_INFECTION_SIGNS, hasFix,
  type OwnVisitSummary, type VisitLinkDocument, type VisitLocation, type VisitStamp,
} from '../visitTypes';
import { createVisitApi, visitEnvConfig, VisitApiError, type VisitApi, type VisitLinkMeta } from './api';
import {
  arrivePayload, clearVisitDraft, completePayload, emptyVisitDraft, loadVisitDraft, raisedFlags, saveVisitDraft,
  visitDraftKey, type VisitDraft, type VitalField,
} from './draft';
import { photoProblemInWords } from '../photoRules';
import { compressPhoto, type CompressedPhoto } from './compress';
import { newClientPhotoId, photoKey, photoOutcome, photoPayloadOf, photoScope, photosToSend, type PendingPhoto, type PhotoAddResult, type PhotoStore } from './photoQueue';
import { createIdbPhotoStore } from './photoStore';
import { LinkBriefingButton } from '../../../briefing/link/LinkBriefingButton';
import VisitPhotos from './VisitPhotos';
import { DoseList, WoundProducts } from './VisitDoses';
import LinkHeadshotPrompt, { type HeadshotLinkApi } from '../../../headshots/LinkHeadshotPrompt';
import { LocalUnitNumberField } from '../../../../components/common/UnitNumberInput';
import type { AnalyteId } from '../../../../utils/units';

export const VISIT_PAGE_TITLE = 'AstroHEALTH — home-care visits';
const INVALID = 'This visit link is not available. It may have expired, been replaced by a newer link, or been withdrawn. Please ask the coordinator for a new link.';

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base';
const h2 = 'text-base font-semibold text-gray-900';
const big = 'w-full min-h-[52px] rounded-xl font-semibold text-white disabled:opacity-50';

const fmt = (v?: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
};
const hhmm = (d: Date) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
const device = () => (typeof navigator !== 'undefined' ? (navigator.userAgent || '').slice(0, 300) || undefined : undefined);

/** One GPS fix, or why there is none (never blocks the visit). */
export function getFix(geo: Geolocation | undefined = typeof navigator !== 'undefined' ? navigator.geolocation : undefined): Promise<VisitLocation> {
  if (!geo) return Promise.resolve({ error: 'unsupported' });
  return new Promise(resolve => {
    geo.getCurrentPosition(
      p => resolve({ lat: Number(p.coords.latitude.toFixed(6)), lng: Number(p.coords.longitude.toFixed(6)), accuracyM: Math.round(p.coords.accuracy) }),
      e => resolve({ error: e.code === 1 ? 'denied' : e.code === 3 ? 'timeout' : 'unavailable' }),
      { enableHighAccuracy: true, timeout: 20_000, maximumAge: 30_000 },
    );
  });
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-teal-900 text-white px-4 py-3 text-sm font-semibold">AstroHEALTH · Home-care visits</header>
      <main className="flex-1 flex justify-center p-3 sm:p-4">
        <div className="w-full max-w-xl rounded-2xl bg-white border border-gray-200 shadow-sm p-4 space-y-4">{children}</div>
      </main>
      <footer className="p-4 text-center text-xs text-gray-500">Confidential health information. Do not forward this page or its PIN.</footer>
    </div>
  );
}

function Block({ title, children, tone, open }: { title: string; children: ReactNode; tone?: 'red' | 'amber' | 'teal'; open?: boolean }) {
  const t = tone === 'red' ? 'border-red-200 bg-red-50' : tone === 'amber' ? 'border-amber-200 bg-amber-50' : tone === 'teal' ? 'border-teal-200 bg-teal-50' : 'border-gray-200';
  return (
    <details open={open} className={`rounded-xl border p-3 ${t}`}>
      <summary className={`${h2} cursor-pointer`}>{title}</summary>
      <div className="pt-2 space-y-2 text-sm text-gray-800">{children}</div>
    </details>
  );
}

const Bullets = ({ items }: { items: string[] }) => <ul className="list-disc pl-5 space-y-1">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;

function PinScreen({ message, busy, onSubmit }: { message?: string; busy: boolean; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}$/.test(pin)) { onSubmit(pin); setPin(''); } };
  return (
    <Shell>
      <form onSubmit={submit} className="space-y-4" data-testid="hcv-pin">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2.5 text-teal-800"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <h1 className="text-lg font-bold">Enter the PIN</h1>
            <p className="text-sm text-gray-600">The 4-digit PIN the coordinator sent you separately.</p>
          </div>
        </div>
        <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code"
          maxLength={4} aria-label="4-digit PIN" placeholder="••••" className="w-full rounded-xl border border-gray-300 px-4 py-3 text-center font-mono text-3xl tracking-[0.5em]" disabled={busy} />
        {message && <p role="alert" className="rounded-lg p-2.5 text-sm bg-red-50 text-red-800 border border-red-200">{message}</p>}
        <button type="submit" disabled={busy || pin.length !== 4} className={`${big} bg-teal-800`}>{busy ? 'Opening…' : 'Open'}</button>
        <p className="text-xs text-gray-500">Five wrong PINs lock the link for 15 minutes. A visit you started is kept on this phone.</p>
      </form>
    </Shell>
  );
}

function Brief({ doc }: { doc: VisitLinkDocument }) {
  const p = doc.patient;
  const m = doc.member;
  return (
    <div className="space-y-2" data-testid="hcv-brief">
      <div className="rounded-xl bg-teal-50 border border-teal-200 p-3">
        <p className="text-xs uppercase tracking-wide text-teal-800">{doc.practice.name} · your visits</p>
        <p className="text-lg font-bold text-teal-950">{m.role}{m.name ? ` · ${m.name}` : ''}</p>
        <p className="text-sm text-teal-900">for {p.name}{p.age ? `, ${p.age}` : ''}{p.sex ? `, ${p.sex}` : ''}</p>
        {p.allergies.length > 0 && <p className="text-sm font-semibold text-red-700 mt-1">Allergies: {p.allergies.join(', ')}</p>}
      </div>
      <Block title="Where" open>
        <Bullets items={[p.address, p.landmark && `Landmark / directions: ${p.landmark}`, p.accessNotes && `Access: ${p.accessNotes}`, p.whoIsHome && `At home: ${p.whoIsHome}`].filter(Boolean) as string[]} />
        {p.home
          ? <a className="inline-flex items-center gap-1 text-teal-800 underline" href={mapUrl(p.home.lat, p.home.lng)} target="_blank" rel="noreferrer"><MapPin size={16} />Open the home on the map</a>
          : <p className="text-xs text-gray-600">The home's GPS is not recorded, so your location is not checked against it.</p>}
      </Block>
      <Block title="Your duties and schedule" tone="teal">
        {m.duties && <p className="whitespace-pre-line">{m.duties}</p>}
        <Bullets items={[
          ...doc.services.map(s => s.text),
          doc.schedule.whenText ? `When: ${doc.schedule.whenText}${m.visitMinutes ? `, about ${m.visitMinutes} minutes each` : ''}` : '',
          doc.schedule.startDate ? `From ${doc.schedule.startDate}${doc.schedule.endDate ? ` to ${doc.schedule.endDate}` : ''}` : '',
        ].filter(Boolean)} />
      </Block>
      {doc.precautions.map((b, i) => <Block key={i} title={b.title} tone="amber"><Bullets items={b.points} /></Block>)}
      {doc.redFlags.length > 0 && (
        <Block title="Red flags — act at once" tone="red">
          <ul className="space-y-1.5">{doc.redFlags.map(r => <li key={r.id}><span className="font-medium">{r.sign}</span> → {r.action || r.urgency}</li>)}</ul>
        </Block>
      )}
      <Block title="Coordinator">
        <p>{doc.coordinator.name || 'The coordinator'}{doc.coordinator.phone && <> · <a className="text-teal-800 underline" href={`tel:${doc.coordinator.phone}`}>{doc.coordinator.phone}</a></>}</p>
        {doc.nearestFacility && <p>Nearest hospital: {doc.nearestFacility}</p>}
        <p>Emergency: {doc.emergencyNumber}</p>
      </Block>
    </div>
  );
}

function Stamp({ label, stamp, home }: { label: string; stamp?: VisitStamp; home?: VisitLinkDocument['patient']['home'] }) {
  if (!stamp) return null;
  const c = checkPoint(stamp.location, home);
  const loc = stamp.location;
  return (
    <p className="text-sm" data-testid={`hcv-stamp-${label.toLowerCase()}`}>
      <strong>{label}</strong> {fmt(stamp.deviceAt)}
      {hasFix(loc) ? <> · ±{loc.accuracyM} m{c.kind !== 'no_location' && 'distanceM' in c && c.distanceM != null ? ` · ${distanceText(c.distanceM)} from home` : ''}</> : ' · no location'}
      {c.kind === 'away' && <span className="block text-amber-800">Recorded away from the patient's home — the coordinator will see this.</span>}
      {c.kind === 'no_location' && <span className="block text-amber-800">No location: allow location for this page if you can. The visit is still recorded.</span>}
    </p>
  );
}

function VisitForm({ doc, draft, setDraft, sig, setSig, busy, error, onArrive, onLeave, onSend, onDiscard, photos }: {
  doc: VisitLinkDocument; draft: VisitDraft; setDraft: (f: (d: VisitDraft) => VisitDraft) => void; photos?: ReactNode;
  sig: SignatureValue; setSig: (s: SignatureValue) => void; busy: boolean; error: string | null;
  onArrive: () => void; onLeave: () => void; onSend: () => void; onDiscard: () => void;
}) {
  const set = (patch: Partial<VisitDraft>) => setDraft(d => ({ ...d, ...patch }));
  const raised = raisedFlags(draft, doc);
  // "Not available" under an empty vital: a reading the nurse could not take.
  const naButton = (k: VitalField) => {
    if ((draft.vitals[k] ?? '').trim()) return null;
    const on = (draft.vitalsNa ?? []).includes(k);
    return (
      <button type="button" aria-pressed={on} data-testid={`hcv-na-${k}`}
        onClick={() => set({ vitalsNa: on ? (draft.vitalsNa ?? []).filter(x => x !== k) : [...(draft.vitalsNa ?? []), k] })}
        className={`mt-1 px-2 py-1 rounded border text-xs ${on ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-700 border-gray-300'}`}>
        {on ? '✓ Not available' : 'Not available'}
      </button>
    );
  };
  const vital = (k: VitalField, label: string, ph: string) => (
    <label className="block"><span className="text-xs font-medium">{label}</span>
      <input className={field} inputMode="decimal" value={draft.vitals[k]} placeholder={ph} onChange={e => set({ vitals: { ...draft.vitals, [k]: e.target.value } })} />{naButton(k)}</label>
  );
  // With a unit selector: still kept (and sent) in `stored` (°C, mmol/L), exactly as typed in that unit.
  // The storage-free box: this page writes storage only through its draft helper, so the unit is not remembered here.
  const vitalUnit = (k: VitalField, label: string, ph: string, analyte: AnalyteId, stored: string) => (
    <label className="block"><span className="text-xs font-medium">{label}</span>
      <LocalUnitNumberField textInput analyte={analyte} storedUnit={stored} className={field} value={draft.vitals[k]} placeholder={ph}
        selectClassName="shrink-0 border border-gray-300 rounded-md bg-white px-1 py-2 text-xs text-gray-700"
        onChange={t => set({ vitals: { ...draft.vitals, [k]: t } })} />{naButton(k)}</label>
  );
  if (!draft.arrive) {
    return (
      <div className="space-y-2" data-testid="hcv-start">
        <button type="button" className={`${big} bg-teal-800`} disabled={busy} onClick={onArrive} data-testid="hcv-arrive">{busy ? 'Getting your location…' : 'I have arrived — record arrival'}</button>
        <p className="text-xs text-gray-600">Records where and when you arrived. Do this at the patient's home.</p>
      </div>
    );
  }
  return (
    <div className="space-y-4 rounded-xl border-2 border-teal-200 p-3" data-testid="hcv-form">
      <Stamp label="Arrived" stamp={draft.arrive} home={doc.patient.home} />
      <fieldset className="space-y-1">
        <legend className={h2}>Services given</legend>
        {doc.services.map(s => (
          <label key={s.id} className="flex items-start gap-3 rounded-lg border border-gray-200 p-2.5">
            <input type="checkbox" className="mt-0.5 h-5 w-5" checked={draft.done.includes(s.id)}
              onChange={e => set({ done: e.target.checked ? [...draft.done, s.id] : draft.done.filter(x => x !== s.id) })} data-testid={`hcv-service-${s.id}`} />
            <span className="text-sm">{s.text}</span>
          </label>
        ))}
        <input className={field} value={draft.other} maxLength={500} placeholder="Other (describe)" onChange={e => set({ other: e.target.value })} aria-label="Other service" />
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={h2}>Vital signs</legend>
        <div className="grid grid-cols-3 gap-2">
          {vital('sbp', 'BP systolic', '120')}{vital('dbp', 'BP diastolic', '80')}{vital('hr', 'Pulse /min', '80')}
          {vitalUnit('temp', 'Temp', '36.8', 'temperature', '°C')}{vital('spo2', 'SpO₂ %', '98')}{vital('rr', 'Resp /min', '16')}
          {vitalUnit('glucose', 'Glucose', '5.5', 'glucose', 'mmol/L')}{vital('pain', `Pain 0–10 (${doc.painTool})`, '0')}
        </div>
      </fieldset>
      {doc.woundCare && (
        <fieldset className="space-y-2">
          <legend className={h2}>Wound</legend>
          {doc.woundCareText && <p className="text-xs text-gray-600">Plan: {doc.woundCareText}</p>}
          <div className="grid grid-cols-3 gap-2">
            {(['lengthCm', 'widthCm', 'depthCm'] as const).map(k => (
              <label key={k} className="block"><span className="text-xs font-medium">{k.replace('Cm', '')} cm</span>
                <input className={field} inputMode="decimal" value={draft.wound[k]} onChange={e => set({ wound: { ...draft.wound, [k]: e.target.value } })} /></label>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {EXUDATE_LEVELS.map(x => (
              <button key={x} type="button" aria-pressed={draft.wound.exudate === x} onClick={() => set({ wound: { ...draft.wound, exudate: draft.wound.exudate === x ? '' : x } })}
                className={`min-h-[40px] px-3 rounded-full border text-sm ${draft.wound.exudate === x ? 'bg-teal-800 text-white border-teal-800' : 'bg-white border-gray-300'}`}>Exudate: {x}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {WOUND_INFECTION_SIGNS.map(x => {
              const on = draft.wound.infectionSigns.includes(x);
              return <button key={x} type="button" aria-pressed={on} onClick={() => set({ wound: { ...draft.wound, infectionSigns: on ? draft.wound.infectionSigns.filter(y => y !== x) : [...draft.wound.infectionSigns, x] } })}
                className={`min-h-[40px] px-3 rounded-full border text-sm ${on ? 'bg-red-700 text-white border-red-700' : 'bg-white border-gray-300'}`}>{x}</button>;
            })}
          </div>
          {doc.woundProducts?.length ? <WoundProducts products={doc.woundProducts} wound={draft.wound} onChange={wound => set({ wound })} /> : null}
          <input className={field} value={draft.wound.dressing} maxLength={200} placeholder={doc.woundProducts?.length ? 'Anything else used (optional)' : 'Dressing applied'} onChange={e => set({ wound: { ...draft.wound, dressing: e.target.value } })} aria-label="Dressing" />
          <input className={field} value={draft.wound.note} maxLength={500} placeholder="Wound note" onChange={e => set({ wound: { ...draft.wound, note: e.target.value } })} aria-label="Wound note" />
        </fieldset>
      )}
      <fieldset className="space-y-2">
        <legend className={h2}>Medicines: each dose</legend>
        <p className="text-xs text-gray-600">Tap Given, Refused or Held for each dose due at this visit. Refused or held: write why.</p>
        <DoseList medicines={doc.medicines} meds={draft.meds} onChange={meds => set({ meds })} now={() => hhmm(new Date())} />
      </fieldset>
      <fieldset className="space-y-2" data-testid="hcv-redflags">
        <legend className={h2}>Red flags — answer each</legend>
        {doc.redFlags.map(r => (
          <div key={r.id} className={`rounded-lg border p-2 ${draft.redFlags[r.id] ? 'border-red-300 bg-red-50' : 'border-gray-200'}`}>
            <p className="text-sm">{r.sign}</p>
            <div className="flex gap-2 mt-1">
              {[true, false].map(v => (
                <button key={String(v)} type="button" aria-pressed={draft.redFlags[r.id] === v} onClick={() => set({ redFlags: { ...draft.redFlags, [r.id]: v } })}
                  className={`min-h-[40px] px-4 rounded-full border text-sm ${draft.redFlags[r.id] === v ? (v ? 'bg-red-700 text-white border-red-700' : 'bg-teal-800 text-white border-teal-800') : 'bg-white border-gray-300'}`}
                  data-testid={`hcv-flag-${r.id}-${v ? 'yes' : 'no'}`}>{v ? 'Yes' : 'No'}</button>
              ))}
            </div>
            {draft.redFlags[r.id] && <p role="alert" className="mt-1 text-sm font-semibold text-red-800">Do this now: {r.action || r.urgency}</p>}
          </div>
        ))}
        {raised.length > 0 && (
          <p className="rounded-lg bg-red-700 text-white p-3 text-sm flex gap-2"><AlertTriangle size={18} className="flex-none" />
            This visit will be marked URGENT for the coordinator. {doc.coordinator.phone && <a className="underline font-semibold" href={`tel:${doc.coordinator.phone}`}>Call {doc.coordinator.phone}</a>}</p>
        )}
      </fieldset>
      <fieldset className="space-y-2">
        <legend className={h2}>Notes and handover (SBAR) for the next visitor</legend>
        <textarea className={field} rows={3} maxLength={2000} value={draft.notes} placeholder="What you did and found" onChange={e => set({ notes: e.target.value })} aria-label="Notes" />
        {(['s', 'b', 'a', 'r'] as const).map(k => (
          <input key={k} className={field} maxLength={600} value={draft.handover[k]} aria-label={`SBAR ${k}`}
            placeholder={{ s: 'Situation', b: 'Background', a: 'Assessment', r: 'Recommendation' }[k]}
            onChange={e => set({ handover: { ...draft.handover, [k]: e.target.value } })} />
        ))}
      </fieldset>
      {photos}
      <fieldset className="space-y-2">
        <legend className={h2}>Confirmed by the patient or family</legend>
        <div className="grid grid-cols-2 gap-2">
          <input className={field} value={draft.confirmName} maxLength={120} placeholder="Full name" onChange={e => set({ confirmName: e.target.value })} aria-label="Confirming name" data-testid="hcv-confirm-name" />
          <input className={field} value={draft.confirmRelationship} maxLength={60} placeholder="Patient / relationship" onChange={e => set({ confirmRelationship: e.target.value })} aria-label="Relationship" />
        </div>
        <SignaturePad label="Signature (optional)" value={sig} onChange={setSig} />
      </fieldset>
      {draft.leave
        ? <Stamp label="Left" stamp={draft.leave} home={doc.patient.home} />
        : <button type="button" className={`${big} bg-gray-800`} disabled={busy} onClick={onLeave} data-testid="hcv-leave">{busy ? 'Getting your location…' : 'I am leaving — record leaving'}</button>}
      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 flex gap-2"><WifiOff size={18} className="flex-none" />{error}</p>}
      {draft.leave && <button type="button" className={`${big} bg-teal-800`} disabled={busy} onClick={onSend} data-testid="hcv-send">{busy ? 'Sending…' : 'Send the visit'}</button>}
      <button type="button" className="w-full min-h-[44px] text-sm text-gray-600 underline" onClick={onDiscard}>Discard this visit</button>
    </div>
  );
}

function History({ visits }: { visits: OwnVisitSummary[] }) {
  if (!visits.length) return <p className="text-sm text-gray-600">No visits recorded yet.</p>;
  return (
    <ul className="space-y-2" data-testid="hcv-history">
      {visits.map(v => (
        <li key={v.id} className={`rounded-lg border p-2 text-sm ${v.status === 'queried' ? 'border-amber-300 bg-amber-50' : 'border-gray-200'}`}>
          <p><strong>{fmt(v.arrived_at)}</strong>{v.duration_minutes != null ? ` · ${v.duration_minutes} min` : ''} · {v.status === 'in_progress' ? 'not completed' : v.status}{v.urgent ? ' · URGENT' : ''}</p>
          {v.services_done.length > 0 && <p className="text-gray-700">{v.services_done.join('; ')}</p>}
          {v.flags.filter(f => f !== 'red_flag' && f !== 'no_home_gps').map(f => <p key={f} className="text-xs text-amber-800">{VISIT_FLAG_LABEL[f] ?? f}</p>)}
          {v.review_note && <p className="text-amber-900">Coordinator's query: {v.review_note}</p>}
        </li>
      ))}
    </ul>
  );
}

type Screen =
  | { name: 'loading' } | { name: 'pin'; message?: string } | { name: 'invalid' } | { name: 'error'; message: string }
  | { name: 'open'; link: VisitLinkMeta; doc: VisitLinkDocument; visits: OwnVisitSummary[]; hashOk: boolean };

export default function VisitLogApp({ api: apiProp, pathname, storage, geolocation, photoStore, compress = compressPhoto }: {
  api?: VisitApi; pathname?: string; storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null; geolocation?: Geolocation;
  photoStore?: PhotoStore; compress?: (file: Blob) => Promise<CompressedPhoto>;
}) {
  const api = useMemo(() => apiProp ?? createVisitApi(visitEnvConfig()), [apiProp]);
  const token = homeCareVisitTokenFromPath(pathname ?? window.location.pathname);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.localStorage : null) : storage;
  const key = visitDraftKey(token ?? '');
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const pinRef = useRef<string | null>(null);
  // The PIN that opened the link, for the headshot question (asked once the link is open).
  const [openedPin, setOpenedPin] = useState<string | null>(null);
  const headshotApi = useMemo<HeadshotLinkApi | null>(() => (token && openedPin ? {
    status: async () => api.headshotStatus(token, openedPin),
    upload: async photo => api.addHeadshot(token, openedPin, photo),
  } : null), [api, token, openedPin]);
  const [draft, setDraftState] = useState<VisitDraft | null>(() => loadVisitDraft(store, key));
  const [sig, setSig] = useState<SignatureValue>({ method: 'signature' });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ at: string; flags: string[]; urgent?: boolean } | null>(null);
  const photosDb = useMemo(() => photoStore ?? createIdbPhotoStore(), [photoStore]);
  const scope = photoScope(token ?? '');
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [photoNote, setPhotoNote] = useState<string | null>(null);
  const [sendingPhotos, setSendingPhotos] = useState(false);
  const reloadPhotos = useCallback(async () => { try { setPhotos(await photosDb.list(scope)); } catch { /* nothing kept */ } }, [photosDb, scope]);
  useEffect(() => { void reloadPhotos(); }, [reloadPhotos]);

  /** Send the photos of visits the server already has (never the one being recorded). */
  const sendPhotos = useCallback(async (currentVisitId?: string | null) => {
    if (!token || !pinRef.current) return;
    const queue = photosToSend(await photosDb.list(scope).catch(() => []), currentVisitId);
    if (!queue.length) return;
    setSendingPhotos(true);
    let sent = 0;
    try {
      for (const p of queue) {
        let r: PhotoAddResult;
        try { r = await api.addPhoto(token, pinRef.current ?? '', photoPayloadOf(p)); } catch { setPhotoNote('No connection: the photos are kept on this phone. Send them when you have signal.'); break; }
        const what = photoOutcome(r);
        if (what === 'sent') { await photosDb.remove(p.key); sent++; continue; }
        if (what === 'stop') { setPhotoNote('The photos could not be sent now (the link refused). They are kept on this phone.'); break; }
        if (what === 'failed' && !r.ok) await photosDb.put({ ...p, error: photoProblemInWords(r.error === 'bad_payload' ? (r.detail ?? '') : r.error) });
        if (what === 'retry' && !r.ok && r.error === 'limit') { setPhotoNote(photoProblemInWords('limit')); break; }
      }
      if (sent) setPhotoNote(`${sent} photo${sent === 1 ? '' : 's'} sent.`);
    } finally { setSendingPhotos(false); await reloadPhotos(); }
  }, [api, token, photosDb, scope, reloadPhotos]);

  const setDraft = useCallback((f: (d: VisitDraft) => VisitDraft) => {
    setDraftState(prev => {
      const next = f(prev ?? emptyVisitDraft());
      saveVisitDraft(store, key, next);
      return next;
    });
  }, [store, key]);

  const refusal = useCallback((r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'locked') setScreen({ name: 'pin', message: `Too many wrong PINs. Locked until ${fmt(r.locked_until)}.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} tries left.` });
    else setScreen({ name: 'pin' });
  }, []);

  const open = useCallback(async (p: string) => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setBusy(true);
    try {
      const r = await api.open(token, p);
      if (r.ok) {
        pinRef.current = p;
        setOpenedPin(p);
        setScreen({ name: 'open', link: r.link, doc: r.snapshot.document, visits: r.visits ?? [], hashOk: hashOf(r.snapshot.document) === r.link.content_hash });
        // Photos of visits sent earlier that did not get through: try again now.
        void sendPhotos(loadVisitDraft(store, key)?.clientVisitId);
      } else refusal(r);
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof VisitApiError ? e.message : 'Something went wrong. Please try again.' });
    } finally { setBusy(false); }
  }, [api, token, refusal, sendPhotos, store, key]);

  const start = useCallback(async () => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setScreen({ name: 'loading' });
    try {
      const s = await api.status(token);
      setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof VisitApiError ? e.message : 'Something went wrong. Please try again.' });
    }
  }, [api, token]);

  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => { void startRef.current(); }, []);
  useEffect(() => { document.title = VISIT_PAGE_TITLE; }, []);

  const doc = screen.name === 'open' ? screen.doc : null;

  const arrive = async () => {
    if (!doc || !token) return;
    setBusy(true); setError(null); setDone(null);
    const location = await getFix(geolocation);
    const fresh = { ...(draft ?? emptyVisitDraft()), arrive: { deviceAt: new Date().toISOString(), location } };
    setDraft(() => fresh);
    // Tell the server now when there is signal (it stamps its own arrival time); never required.
    try {
      const r = await api.submit(token, pinRef.current ?? '', arrivePayload(fresh, new Date(), device()));
      if (r.ok) setDraft(d => ({ ...d, arriveSent: true }));
    } catch { /* offline: sent with the visit */ }
    setBusy(false);
  };

  const leave = async () => {
    setBusy(true); setError(null);
    const location = await getFix(geolocation);
    setDraft(d => ({ ...d, leave: { deviceAt: new Date().toISOString(), location } }));
    setBusy(false);
  };

  const send = async () => {
    if (!doc || !draft || !token) return;
    const payload = completePayload(draft, doc, new Date(), sig.method === 'signature' && sig.imageDataUrl ? sig.imageDataUrl.replace(/^data:image\/png;base64,/, '') : null, device());
    const problem = visitPayloadProblem(payload, doc);
    if (problem) { setError(visitProblemInWords(problem)); return; }
    setBusy(true); setError(null);
    try {
      const r = await api.submit(token, pinRef.current ?? '', payload);
      if (r.ok) {
        clearVisitDraft(store, key);
        setDraftState(null);
        setSig({ method: 'signature' });
        setDone({ at: r.server_at, flags: r.flags ?? [], urgent: r.urgent });
        void sendPhotos(null);
        const again = await api.open(token, pinRef.current ?? '').catch(() => null);
        if (again && again.ok) setScreen(s => (s.name === 'open' ? { ...s, visits: again.visits ?? [], link: again.link } : s));
      } else if (r.error === 'bad_payload') setError(visitProblemInWords(('detail' in r && r.detail) || ''));
      else if (r.error === 'limit') setError(visitProblemInWords('limit'));
      else refusal(r);
    } catch (e) {
      setError(e instanceof VisitApiError ? e.message : 'Sending failed. The visit is kept on this phone — try again.');
    } finally { setBusy(false); }
  };

  const discard = () => {
    if (!window.confirm('Discard this visit? What you entered will be lost.')) return;
    const id = draft?.clientVisitId;
    if (id) void Promise.all(photos.filter(p => p.clientVisitId === id).map(p => photosDb.remove(p.key))).then(reloadPhotos);
    clearVisitDraft(store, key);
    setDraftState(null);
    setError(null);
  };

  const currentId = draft?.clientVisitId ?? null;
  const draftPhotos = photos.filter(p => p.clientVisitId === currentId);
  const waiting = photos.filter(p => p.clientVisitId !== currentId);
  const addPhoto = async (file: File) => {
    const c = await compress(file);
    // The visit's id is fixed now, so the photo stays with this visit.
    const d = draft ?? emptyVisitDraft();
    if (!draft) setDraft(() => d);
    const id = newClientPhotoId();
    await photosDb.put({ key: photoKey(scope, id), scope, clientVisitId: d.clientVisitId, clientPhotoId: id, kind: 'wound', caption: '', mime: c.mime, data: c.data, width: c.width, height: c.height, takenAt: new Date().toISOString() });
    await reloadPhotos();
  };
  const changePhoto = (p: PendingPhoto) => { setPhotos(xs => xs.map(x => (x.key === p.key ? p : x))); void photosDb.put(p); };
  const removePhoto = (p: PendingPhoto) => { void photosDb.remove(p.key).then(reloadPhotos); };

  if (screen.name === 'invalid') {
    return <Shell><div className="text-center space-y-3" data-testid="hcv-invalid"><ShieldAlert className="mx-auto text-gray-500" size={32} /><h1 className="text-lg font-bold">Link not available</h1><p className="text-sm text-gray-600">{INVALID}</p></div></Shell>;
  }
  if (screen.name === 'pin') return <PinScreen message={screen.message} busy={busy} onSubmit={p => void open(p)} />;
  if (screen.name === 'error') {
    return (
      <Shell>
        <div className="space-y-3 text-center"><h1 className="text-lg font-bold">Could not open the link</h1><p className="text-sm text-gray-600">{screen.message}</p>
          {draft?.arrive && <p className="text-sm text-teal-800">Your visit in progress is kept on this phone.</p>}
          <button type="button" onClick={() => void start()} className={`${big} bg-teal-800`}>Try again</button></div>
      </Shell>
    );
  }
  if (screen.name === 'open' && doc) {
    return (
      <Shell>
        {!screen.hashOk && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">This page does not match what the practice sent. Ask the coordinator for a new link.</p>}
        {headshotApi && <LinkHeadshotPrompt api={headshotApi} />}
        <Brief doc={doc} />
        <LinkBriefingButton kind="home_visit" token={token ?? ''} pin={() => pinRef.current ?? ''} />
        {done && (
          <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm" data-testid="hcv-sent">
            <p className="font-semibold flex items-center gap-2"><CheckCircle2 size={18} />Visit sent at {fmt(done.at)} — thank you.</p>
            {done.urgent && <p className="text-red-800 font-semibold">Marked urgent: make sure the coordinator knows now.</p>}
            {done.flags.filter(f => f !== 'red_flag' && f !== 'no_home_gps').map(f => <p key={f} className="text-amber-800">{VISIT_FLAG_LABEL[f as keyof typeof VISIT_FLAG_LABEL] ?? f}</p>)}
          </div>
        )}
        {screen.hashOk && (
          <section className="space-y-2">
            <h2 className={h2}>{draft?.arrive ? 'Visit in progress' : 'Record a visit'}</h2>
            <VisitForm doc={doc} draft={draft ?? emptyVisitDraft()} setDraft={setDraft} sig={sig} setSig={setSig} busy={busy} error={error}
              onArrive={() => void arrive()} onLeave={() => void leave()} onSend={() => void send()} onDiscard={discard}
              photos={<VisitPhotos photos={draftPhotos} onAdd={addPhoto} onChange={changePhoto} onRemove={removePhoto} busy={busy} />} />
            <p className="text-xs text-gray-500">{screen.link.today_count} of {screen.link.daily_limit} visits recorded today on this link.</p>
          </section>
        )}
        {(waiting.length > 0 || photoNote) && (
          <section className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2 text-sm" data-testid="hcv-photos-waiting">
            {waiting.length > 0 && <p className="flex items-center gap-2"><Camera size={16} />{waiting.length} photo{waiting.length === 1 ? '' : 's'} of an earlier visit waiting on this phone.</p>}
            {waiting.filter(p => p.error).map(p => (
              <p key={p.key} className="text-red-800">{p.error} <button type="button" className="underline" onClick={() => removePhoto(p)}>Remove it</button></p>
            ))}
            {photoNote && <p className="text-gray-700">{photoNote}</p>}
            {waiting.some(p => !p.error) && <button type="button" className={`${big} bg-teal-800`} disabled={sendingPhotos} onClick={() => void sendPhotos(currentId)}>{sendingPhotos ? 'Sending photos…' : 'Send photos now'}</button>}
          </section>
        )}
        <section className="space-y-2">
          <h2 className={h2}>Your past visits</h2>
          <History visits={screen.visits} />
        </section>
        <p className="text-xs text-gray-500 text-center flex items-center justify-center gap-1"><Phone size={12} />Sent by {screen.link.shared_by || 'the practice'} · valid until {fmt(screen.link.expires_at)}</p>
      </Shell>
    );
  }
  return <Shell><p className="text-center text-sm text-gray-600" role="status">Opening…</p></Shell>;
}
