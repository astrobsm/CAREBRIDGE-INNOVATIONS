/**
 * The public shared ward-round page, /ward-review/<token>: no login.
 *
 * status -> PIN -> open (the snapshot) -> the reviewer's details (name, role,
 * phone) -> today's review -> submit ONCE -> "Submitted — thank you".
 *
 * Everything entered is a suggestion: it reaches the patient's record only
 * after the doctor who shared the link approves it. The draft is kept in this
 * tab's sessionStorage until it is sent (never the PIN), so a reload or a
 * dropped connection loses nothing.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { CheckCircle2, Lock, ShieldAlert, Trash2, Plus, Camera } from 'lucide-react';
import { wardReviewTokenFromPath } from '../route';
import { lagosClock } from '../lagosTime';
import {
  EXUDATE_AMOUNTS, LIMITS, PROBLEM_TREND_LABEL, PROBLEM_TRENDS, RESULT_FLAGS, REVIEWER_ROLE_LABEL, REVIEWER_ROLES,
  VITAL_LABEL, WOUND_BED_TISSUES, WOUND_INFECTION_SIGNS, type WardShareSnapshot,
} from '../types';
import { payloadProblem, problemInWords, reviewerProblem } from '../validate';
import { createWardApi, envConfig, photoSrc, WardApiError, type WardApi, type WardShareMeta } from './api';
import { fitPhoto, readFile } from './compress';
import {
  badNumbers, clearDraft, describeDevice, draftKey, draftToPayload, emptyResult, loadDraft, saveDraft, VITAL_KEYS,
  type DraftForm, type DraftWound,
} from './draft';

export const WARD_PAGE_TITLE = 'AstroHEALTH — shared ward round';
export const INVALID_MESSAGE = 'This ward-round link is not available. It may have expired (links last until midnight on the day they are sent) or been withdrawn, or the address may be incomplete. Please ask the doctor who sent it for a new link.';
export const SUGGESTION_NOTICE = 'Everything you enter is sent to the doctor as a suggestion. Nothing is added to the patient\'s record until the doctor approves it.';

type Screen =
  | { name: 'loading' }
  | { name: 'pin'; message?: string; lockedUntil?: string }
  | { name: 'invalid' }
  | { name: 'error'; message: string }
  | { name: 'already' }
  | { name: 'review'; share: WardShareMeta; snapshot: WardShareSnapshot }
  | { name: 'sent'; at: string };

const fmt = (v?: string | null) => {
  if (!v) return '';
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-teal-900 text-white px-4 py-3 text-sm font-semibold">AstroHEALTH · Shared ward round</header>
      <main className={`flex-1 flex ${wide ? '' : 'items-start sm:items-center'} justify-center p-3 sm:p-4`}>
        <div className={`w-full ${wide ? 'max-w-2xl' : 'max-w-sm'} rounded-2xl bg-white border border-gray-200 shadow-sm p-4 sm:p-5`}>{children}</div>
      </main>
      <footer className="p-4 text-center text-xs text-gray-500">Confidential patient information. Do not forward this page or its PIN.</footer>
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
      <form onSubmit={submit} className="space-y-4" data-testid="wr-pin">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-teal-50 p-2.5 text-teal-800"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Enter the PIN</h1>
            <p className="text-sm text-gray-600">The doctor sent you a 4-digit PIN separately from this link.</p>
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
      <div className="space-y-3 text-center" data-testid="wr-invalid">
        <span className="mx-auto inline-flex rounded-full bg-gray-100 p-3 text-gray-600"><ShieldAlert size={28} aria-hidden="true" /></span>
        <h1 className="text-lg font-bold text-gray-900">Link not available</h1>
        <p className="text-sm text-gray-600">{INVALID_MESSAGE}</p>
      </div>
    </Shell>
  );
}

export function SentScreen({ at, already }: { at?: string; already?: boolean }) {
  return (
    <Shell>
      <div className="space-y-3 text-center" data-testid="wr-sent">
        <span className="mx-auto inline-flex rounded-full bg-emerald-50 p-3 text-emerald-700"><CheckCircle2 size={32} aria-hidden="true" /></span>
        <h1 className="text-lg font-bold text-gray-900">{already ? 'Already submitted' : 'Submitted — thank you'}</h1>
        <p className="text-sm text-gray-600">
          {already
            ? 'A review has already been sent with this link. Each link takes one review.'
            : `Your ward-round review was sent${at ? ` at ${lagosClock(at)}` : ''}. The doctor will review and approve it.`}
        </p>
        <p className="text-xs text-gray-500">You can close this page.</p>
      </div>
    </Shell>
  );
}

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base sm:text-sm';
const card = 'rounded-xl border border-gray-200 p-3 space-y-2';
const h2 = 'text-base font-semibold text-gray-900';

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={`min-h-[40px] px-3 rounded-full border text-sm ${on ? 'bg-teal-800 border-teal-800 text-white' : 'bg-white border-gray-300 text-gray-700'}`}>
      {children}
    </button>
  );
}

const toggle = (xs: string[], x: string) => (xs.includes(x) ? xs.filter(y => y !== x) : [...xs, x]);

/** The frozen context, text only. */
export function SnapshotPanel({ share, snapshot }: { share: WardShareMeta; snapshot: WardShareSnapshot }) {
  const p = snapshot.patient;
  return (
    <div className="space-y-3" data-testid="wr-snapshot">
      <div className="rounded-xl bg-teal-50 border border-teal-200 p-3">
        <p className="text-lg font-bold text-teal-950">{p.name}</p>
        <p className="text-sm text-teal-900">{[p.age, p.sex, p.hospitalNumber && `No. ${p.hospitalNumber}`].filter(Boolean).join(' · ')}</p>
        <p className="text-sm text-teal-900">{[p.hospital, p.ward, p.bed && `Bed ${p.bed}`].filter(Boolean).join(' · ')}</p>
        <p className="text-sm text-teal-900">
          {[p.dayOfAdmission != null && `Day ${p.dayOfAdmission} of admission`, p.postOpDay != null && `POD ${p.postOpDay}${p.procedure ? ` (${p.procedure})` : ''}`].filter(Boolean).join(' · ')}
        </p>
        {p.diagnosis && <p className="text-sm font-medium text-teal-950 mt-1">{p.diagnosis}</p>}
        {snapshot.allergies.length > 0 && <p className="text-sm font-semibold text-red-700 mt-1">Allergies: {snapshot.allergies.join(', ')}</p>}
        <p className="text-xs text-teal-800 mt-2">Shared by {share.shared_by || 'the doctor'} · as of {fmt(snapshot.snapshotAt)} · valid until midnight today</p>
      </div>
      {snapshot.clerking && (
        <section className={card}>
          <h2 className={h2}>Initial clerking — key findings</h2>
          <ul className="text-sm text-gray-800 space-y-1">{snapshot.clerking.findings.map((f, i) => <li key={i}>{f}</li>)}</ul>
        </section>
      )}
      {snapshot.vitals.length > 0 && (
        <section className={card}>
          <h2 className={h2}>Recent vitals</h2>
          <div className="overflow-x-auto">
            <table className="text-xs w-full">
              <thead><tr className="text-left text-gray-500"><th className="pr-2">When</th><th className="pr-2">T °C</th><th className="pr-2">P</th><th className="pr-2">BP</th><th className="pr-2">RR</th><th className="pr-2">SpO₂</th><th>Pain</th></tr></thead>
              <tbody>
                {snapshot.vitals.map((v, i) => (
                  <tr key={i} className="border-t border-gray-100">
                    <td className="pr-2 whitespace-nowrap">{fmt(v.at)}</td><td className="pr-2">{v.temperature ?? ''}</td><td className="pr-2">{v.pulse ?? ''}</td>
                    <td className="pr-2">{v.systolic ? `${v.systolic}/${v.diastolic ?? ''}` : ''}</td><td className="pr-2">{v.respiratoryRate ?? ''}</td><td className="pr-2">{v.spo2 ?? ''}</td><td>{v.pain ?? ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      {(snapshot.fluids?.lines.length ?? 0) > 0 && (
        <section className={card} data-testid="ward-review-fluids">
          <h2 className={h2}>Fluid balance</h2>
          <ul className="text-sm text-gray-800 space-y-1">{snapshot.fluids!.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </section>
      )}
      {(snapshot.results.length > 0 || snapshot.pending.length > 0) && (
        <section className={card}>
          <h2 className={h2}>Investigations</h2>
          {snapshot.results.map((r, i) => (
            <div key={i} className="text-sm">
              <p className="font-medium">{r.name} <span className="text-xs text-gray-500">· {fmt(r.at)}</span>{r.flagged && <span className="ml-1 text-xs font-semibold text-red-700">flagged</span>}</p>
              <ul className="text-xs text-gray-700 pl-3">{r.lines.map((l, j) => <li key={j}>{l}</li>)}</ul>
            </div>
          ))}
          {snapshot.pending.length > 0 && <p className="text-sm"><span className="font-medium">Awaiting:</span> {snapshot.pending.map(x => `${x.name} (${x.status.toLowerCase()})`).join('; ')}</p>}
        </section>
      )}
      {(snapshot.plan.length > 0 || snapshot.lastRound) && (
        <section className={card}>
          <h2 className={h2}>Current plan</h2>
          <ul className="text-sm list-disc pl-5">{snapshot.plan.map((x, i) => <li key={i}>{x.text} <span className="text-xs text-gray-500">({x.status.toLowerCase()})</span></li>)}</ul>
          {snapshot.lastRound && (
            <div className="text-xs text-gray-700">
              <p className="text-gray-500">Last ward round {fmt(snapshot.lastRound.at)}{snapshot.lastRound.by ? ` · ${snapshot.lastRound.by}` : ''}</p>
              {snapshot.lastRound.lines.map((l, i) => <p key={i}>{l}</p>)}
            </div>
          )}
        </section>
      )}
      {snapshot.photos.length > 0 && (
        <section className={card}>
          <h2 className={h2}>Last photos</h2>
          <div className="flex flex-wrap gap-2">
            {snapshot.photos.map((ph, i) => {
              const src = photoSrc(ph);
              return src ? (
                <figure key={i} className="w-28">
                  <img src={src} alt={ph.caption || 'Patient photo'} className="h-28 w-28 rounded-lg object-cover border" />
                  <figcaption className="text-[11px] text-gray-500">{[ph.caption, fmt(ph.takenAt)].filter(Boolean).join(' · ')}</figcaption>
                </figure>
              ) : null;
            })}
          </div>
        </section>
      )}
      {snapshot.notes.length > 0 && <p className="text-xs text-gray-500">{snapshot.notes.join(' ')}</p>}
    </div>
  );
}

function IdentityStep({ draft, onChange, onStart }: { draft: DraftForm; onChange: (d: DraftForm) => void; onStart: () => void }) {
  const [error, setError] = useState<string | null>(null);
  const r = draft.reviewer;
  const set = (patch: Partial<DraftForm['reviewer']>) => onChange({ ...draft, reviewer: { ...r, ...patch } });
  const start = (e: FormEvent) => {
    e.preventDefault();
    const problem = reviewerProblem({ name: r.name, role: r.role || undefined, phone: r.phone });
    if (problem) { setError(problem); return; }
    setError(null);
    onStart();
  };
  return (
    <form onSubmit={start} className="space-y-3 rounded-xl border-2 border-teal-200 p-3" data-testid="wr-identity">
      <h2 className={h2}>Before you start: who is reviewing?</h2>
      <p className="text-sm text-gray-600">Your name, role and phone are recorded with the review, with the time and this device.</p>
      <label className="block"><span className="text-sm font-medium">Full name</span>
        <input className={field} value={r.name} onChange={e => set({ name: e.target.value })} maxLength={LIMITS.nameMax} autoComplete="name" placeholder="e.g. Dr Chidi Okeke" /></label>
      <fieldset>
        <legend className="text-sm font-medium">Role</legend>
        <div className="flex flex-wrap gap-2 mt-1">{REVIEWER_ROLES.map(x => <Chip key={x} on={r.role === x} onClick={() => set({ role: x })}>{REVIEWER_ROLE_LABEL[x]}</Chip>)}</div>
      </fieldset>
      <label className="block"><span className="text-sm font-medium">Phone</span>
        <input className={field} type="tel" inputMode="tel" value={r.phone} onChange={e => set({ phone: e.target.value })} maxLength={24} autoComplete="tel" placeholder="0803 123 4567" /></label>
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      <button type="submit" className="w-full min-h-[48px] rounded-xl bg-teal-800 font-semibold text-white">Start review</button>
    </form>
  );
}

function WoundEntry({ w, onChange }: { w: DraftWound; onChange: (w: DraftWound) => void }) {
  const set = (patch: Partial<DraftWound>) => onChange({ ...w, ...patch });
  return (
    <div className="space-y-2 border-t border-gray-100 pt-2">
      <p className="text-sm font-medium">{w.label}</p>
      <div className="grid grid-cols-3 gap-2">
        {(['lengthCm', 'widthCm', 'depthCm'] as const).map(k => (
          <label key={k} className="block"><span className="text-xs text-gray-600">{k === 'lengthCm' ? 'Length cm' : k === 'widthCm' ? 'Width cm' : 'Depth cm'}</span>
            <input className={field} inputMode="decimal" value={w[k]} onChange={e => set({ [k]: e.target.value } as Partial<DraftWound>)} /></label>
        ))}
      </div>
      <p className="text-xs text-gray-600">Wound bed</p>
      <div className="flex flex-wrap gap-2">{WOUND_BED_TISSUES.map(t => <Chip key={t} on={w.woundBed.includes(t)} onClick={() => set({ woundBed: toggle(w.woundBed, t) })}>{t}</Chip>)}</div>
      <p className="text-xs text-gray-600">Exudate</p>
      <div className="flex flex-wrap gap-2">{EXUDATE_AMOUNTS.map(t => <Chip key={t} on={w.exudateAmount === t} onClick={() => set({ exudateAmount: w.exudateAmount === t ? '' : t })}>{t}</Chip>)}</div>
      <p className="text-xs text-gray-600">Signs of infection</p>
      <div className="flex flex-wrap gap-2">{WOUND_INFECTION_SIGNS.map(t => <Chip key={t} on={w.infectionSigns.includes(t)} onClick={() => set({ infectionSigns: toggle(w.infectionSigns, t) })}>{t}</Chip>)}</div>
      <input className={field} value={w.note} onChange={e => set({ note: e.target.value })} maxLength={LIMITS.noteMax} placeholder="Wound note (dressing, odour, edges…)" aria-label={`${w.label} note`} />
    </div>
  );
}

function ReviewForm({ snapshot, draft, onChange, onSubmit, busy, error }: {
  snapshot: WardShareSnapshot; draft: DraftForm; onChange: (d: DraftForm) => void; onSubmit: () => void; busy: boolean; error: string | null;
}) {
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [plan, setPlan] = useState('');
  const set = (patch: Partial<DraftForm>) => onChange({ ...draft, ...patch });
  const snapWound = new Map(snapshot.wounds.map(w => [w.id, w]));

  const addPhotos = async (files: FileList | null) => {
    if (!files?.length) return;
    setPhotoError(null); setAdding(true);
    let photos = [...draft.photos];
    try {
      for (const f of Array.from(files)) {
        if (photos.length >= LIMITS.photos) { setPhotoError(`At most ${LIMITS.photos} photos.`); break; }
        if (!/^image\//.test(f.type)) { setPhotoError('Only photos can be added.'); continue; }
        const fitted = await fitPhoto(await readFile(f));
        const total = photos.reduce((s, p) => s + p.data.length, 0) + fitted.data.length;
        if (total > LIMITS.photoTotalChars) { setPhotoError('The photos together are too large. Remove one first.'); break; }
        photos = [...photos, { mime: 'image/jpeg', data: fitted.data, width: fitted.width, height: fitted.height, woundId: snapshot.wounds[0]?.id ?? null }];
      }
    } catch (e) {
      setPhotoError(e instanceof Error ? e.message : 'The photo could not be added.');
    } finally {
      set({ photos }); setAdding(false);
    }
  };

  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); onSubmit(); }} data-testid="wr-form">
      <p className="rounded-lg bg-amber-50 border border-amber-200 p-2.5 text-sm text-amber-900">{SUGGESTION_NOTICE}</p>

      <section className={card} aria-label="Today's vitals">
        <h2 className={h2}>Today's vital signs</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {VITAL_KEYS.map(k => (
            <label key={k} className="block"><span className="text-xs text-gray-600">{VITAL_LABEL[k]}</span>
              <input className={field} inputMode="decimal" value={draft.vitals[k]} onChange={e => set({ vitals: { ...draft.vitals, [k]: e.target.value } })} /></label>
          ))}
        </div>
        <input className={field} value={draft.vitalsNote} onChange={e => set({ vitalsNote: e.target.value })} maxLength={LIMITS.vitalsNoteMax} placeholder="Vitals note (optional)" aria-label="Vitals note" />
      </section>

      <section className={card} aria-label="Problems">
        <h2 className={h2}>Problems</h2>
        {snapshot.problems.length === 0 && <p className="text-sm text-gray-500">No active problems were listed.</p>}
        {snapshot.problems.map(p => {
          const r = draft.problems[p.id] ?? { status: '', note: '' };
          const setP = (patch: Partial<typeof r>) => set({ problems: { ...draft.problems, [p.id]: { ...r, ...patch } } });
          return (
            <div key={p.id} className="space-y-1.5 border-t border-gray-100 pt-2">
              <p className="text-sm font-medium">{p.dangerous && <span className="text-red-700">⚠ </span>}{p.label} <span className="text-xs font-normal text-gray-500">· {p.status.toLowerCase()}{p.lastNote ? ` · last: ${p.lastNote}` : ''}</span></p>
              <div className="flex flex-wrap gap-2">{PROBLEM_TRENDS.map(t => <Chip key={t} on={r.status === t} onClick={() => setP({ status: r.status === t ? '' : t })}>{PROBLEM_TREND_LABEL[t]}</Chip>)}</div>
              <input className={field} value={r.note} onChange={e => setP({ note: e.target.value })} maxLength={LIMITS.noteMax} placeholder="Note" aria-label={`${p.label} note`} />
            </div>
          );
        })}
      </section>

      <section className={card} aria-label="Wounds">
        <h2 className={h2}>Wound progress</h2>
        {draft.wounds.map((w, i) => {
          const last = w.woundId ? snapWound.get(w.woundId) : undefined;
          return (
            <div key={w.woundId ?? `new-${i}`}>
              {last && (last.lengthCm || last.areaCm2) ? <p className="text-xs text-gray-500">Last: {[last.lengthCm && last.widthCm ? `${last.lengthCm} × ${last.widthCm} cm` : '', last.areaCm2 ? `${last.areaCm2} cm²` : '', last.exudate, fmt(last.lastAt)].filter(Boolean).join(' · ')}</p> : null}
              <WoundEntry w={w} onChange={nw => set({ wounds: draft.wounds.map((x, j) => (j === i ? nw : x)) })} />
            </div>
          );
        })}
        <div className="space-y-2 border-t border-gray-100 pt-2">
          <p className="text-sm font-medium">Photos <span className="text-xs font-normal text-gray-500">(up to {LIMITS.photos})</span></p>
          <div className="flex flex-wrap gap-2">
            {draft.photos.map((ph, i) => {
              const src = photoSrc(ph);
              return (
                <div key={i} className="relative">
                  {src && <img src={src} alt={`Photo ${i + 1}`} className="h-20 w-20 rounded-lg object-cover border" />}
                  <button type="button" aria-label={`Remove photo ${i + 1}`} onClick={() => set({ photos: draft.photos.filter((_, j) => j !== i) })} className="absolute -top-2 -right-2 rounded-full bg-white border p-1"><Trash2 size={14} /></button>
                </div>
              );
            })}
          </div>
          {draft.photos.length < LIMITS.photos && (
            <label className="inline-flex items-center gap-2 min-h-[44px] px-3 rounded-lg border border-teal-700 text-teal-800 text-sm cursor-pointer">
              <Camera size={16} aria-hidden="true" /> {adding ? 'Adding…' : 'Add photo'}
              <input type="file" accept="image/*" capture="environment" multiple className="sr-only" disabled={adding} onChange={e => { void addPhotos(e.target.files); e.target.value = ''; }} />
            </label>
          )}
          {photoError && <p role="alert" className="text-sm text-red-700">{photoError}</p>}
          {draft.photos.length > 0 && (
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 h-5 w-5" checked={draft.photoConsent} onChange={e => set({ photoConsent: e.target.checked })} />
              <span>The patient agreed to these photographs being taken for their care.</span>
            </label>
          )}
        </div>
      </section>

      <section className={card} aria-label="New results">
        <h2 className={h2}>New results seen today</h2>
        {draft.results.map((r, i) => {
          const setR = (patch: Partial<typeof r>) => set({ results: draft.results.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
          return (
            <div key={i} className="grid grid-cols-2 sm:grid-cols-5 gap-2 border-t border-gray-100 pt-2">
              <input className={`${field} col-span-2`} value={r.name} onChange={e => setR({ name: e.target.value })} maxLength={LIMITS.resultNameMax} placeholder="Test (e.g. Hb)" aria-label="Test" />
              <input className={field} value={r.value} onChange={e => setR({ value: e.target.value })} maxLength={LIMITS.resultValueMax} placeholder="Value" aria-label="Value" />
              <input className={field} value={r.unit} onChange={e => setR({ unit: e.target.value })} maxLength={LIMITS.resultUnitMax} placeholder="Unit" aria-label="Unit" />
              <select className={field} value={r.flag} onChange={e => setR({ flag: e.target.value as typeof r.flag })} aria-label="Flag">
                <option value="">Flag…</option>{RESULT_FLAGS.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
              <div className="col-span-2 sm:col-span-5 flex gap-2">
                <input className={field} value={r.note} onChange={e => setR({ note: e.target.value })} maxLength={LIMITS.resultNoteMax} placeholder="Note (optional)" aria-label="Result note" />
                <button type="button" aria-label="Remove result" onClick={() => set({ results: draft.results.filter((_, j) => j !== i) })} className="px-2 text-gray-500"><Trash2 size={16} /></button>
              </div>
            </div>
          );
        })}
        {draft.results.length < LIMITS.results && (
          <button type="button" onClick={() => set({ results: [...draft.results, emptyResult()] })} className="inline-flex items-center gap-1 min-h-[40px] px-3 rounded-lg border text-sm"><Plus size={16} /> Add result</button>
        )}
      </section>

      <section className={card} aria-label="Suggested plan">
        <h2 className={h2}>Suggested plan changes</h2>
        <p className="text-xs text-gray-500">The doctor accepts or declines each one.</p>
        <ul className="space-y-1">{draft.plans.map((t, i) => (
          <li key={i} className="flex items-center gap-2 text-sm"><span className="flex-1">• {t}</span>
            <button type="button" aria-label="Remove suggestion" onClick={() => set({ plans: draft.plans.filter((_, j) => j !== i) })} className="p-1 text-gray-500"><Trash2 size={14} /></button></li>
        ))}</ul>
        {draft.plans.length < LIMITS.planSuggestions && (
          <div className="flex gap-2">
            <input className={field} value={plan} onChange={e => setPlan(e.target.value)} maxLength={LIMITS.planMax} placeholder="e.g. Change dressing to Wound-care honey gauze" aria-label="New suggestion"
              onKeyDown={e => { if (e.key === 'Enter' && plan.trim()) { e.preventDefault(); set({ plans: [...draft.plans, plan.trim()] }); setPlan(''); } }} />
            <button type="button" disabled={!plan.trim()} onClick={() => { set({ plans: [...draft.plans, plan.trim()] }); setPlan(''); }} className="px-3 rounded-lg border disabled:opacity-40" aria-label="Add suggestion"><Plus size={16} /></button>
          </div>
        )}
        <textarea rows={3} className={field} value={draft.generalNote} onChange={e => set({ generalNote: e.target.value })} maxLength={LIMITS.generalNoteMax} placeholder="General note for the doctor (optional)" aria-label="General note" />
      </section>

      {error && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      <button type="submit" disabled={busy || plan.trim().length > 0} className="w-full min-h-[52px] rounded-xl bg-teal-800 font-semibold text-white disabled:opacity-50" data-testid="wr-submit">
        {busy ? 'Sending…' : 'Send review to the doctor'}
      </button>
      {plan.trim() && <p className="text-xs text-amber-800">Add or clear the suggestion you are typing before sending.</p>}
      <p className="text-xs text-gray-500 text-center">One review per link. Check your entries before sending.</p>
    </form>
  );
}

export default function WardReviewApp({ api: apiProp, pathname, storage }: { api?: WardApi; pathname?: string; storage?: Storage | null }) {
  const api = useMemo(() => apiProp ?? createWardApi(envConfig()), [apiProp]);
  const token = wardReviewTokenFromPath(pathname ?? window.location.pathname);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.sessionStorage : null) : storage;
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftForm | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const refusal = useCallback((r: { error: string; attempts_left?: number; locked_until?: string; submitted_at?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'submitted') { if (token) clearDraft(store, draftKey(token)); setScreen({ name: 'already' }); }
    else if (r.error === 'locked') setScreen({ name: 'pin', lockedUntil: r.locked_until, message: `Too many wrong PINs. The link is locked until ${fmt(r.locked_until)}. Check the PIN with the doctor who sent it.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} ${r.attempts_left === 1 ? 'try' : 'tries'} left before the link locks for 15 minutes.` });
    else setScreen({ name: 'pin' });
  }, [store, token]);

  const open = useCallback(async (p: string) => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setBusy(true);
    try {
      const r = await api.open(token, p);
      if (r.ok) {
        setPin(p);
        setDraft(loadDraft(store, draftKey(token), r.snapshot));
        setScreen({ name: 'review', share: r.share, snapshot: r.snapshot });
      } else refusal(r);
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof WardApiError ? e.message : 'Something went wrong. Please try again.' });
    } finally { setBusy(false); }
  }, [api, token, store, refusal]);

  const start = useCallback(async () => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setScreen({ name: 'loading' });
    try {
      const s = await api.status(token);
      setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof WardApiError ? e.message : 'Something went wrong. Please try again.' });
    }
  }, [api, token]);

  useEffect(() => { void start(); }, [start]);

  const change = (d: DraftForm) => {
    setDraft(d);
    if (token) saveDraft(store, draftKey(token), d);
  };

  const submit = async () => {
    if (!token || !pin || !draft) return;
    const bad = badNumbers(draft);
    if (bad.length) { setSubmitError(`Check the vital signs: ${bad.map(k => VITAL_LABEL[k]).join(', ')} must be numbers.`); return; }
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } } : undefined;
    const payload = draftToPayload(draft, describeDevice(nav, typeof window !== 'undefined' ? window.screen : undefined), new Date());
    const problem = payloadProblem(payload);
    if (problem) { setSubmitError(problemInWords(problem)); return; }
    setBusy(true); setSubmitError(null);
    try {
      const r = await api.submit(token, pin, payload);
      if (r.ok) { clearDraft(store, draftKey(token)); setScreen({ name: 'sent', at: r.submitted_at }); return; }
      if (r.error === 'bad_payload') { setSubmitError(problemInWords(('detail' in r && r.detail) || '')); return; }
      refusal(r);
    } catch (e) {
      setSubmitError(e instanceof WardApiError ? e.message : 'Sending failed. Your entries are kept — try again.');
    } finally { setBusy(false); }
  };

  useEffect(() => { document.title = WARD_PAGE_TITLE; }, []);

  if (screen.name === 'invalid') return <InvalidScreen />;
  if (screen.name === 'sent') return <SentScreen at={screen.at} />;
  if (screen.name === 'already') return <SentScreen already />;
  if (screen.name === 'pin') return <PinScreen message={screen.message} lockedUntil={screen.lockedUntil} busy={busy} onSubmit={p => void open(p)} />;
  if (screen.name === 'error') {
    return (
      <Shell>
        <div className="space-y-3 text-center" data-testid="wr-error">
          <h1 className="text-lg font-bold text-gray-900">Could not open the ward round</h1>
          <p className="text-sm text-gray-600">{screen.message}</p>
          <button type="button" onClick={() => void start()} className="w-full min-h-[48px] rounded-xl bg-teal-800 font-semibold text-white">Try again</button>
        </div>
      </Shell>
    );
  }
  if (screen.name === 'review' && draft) {
    return (
      <Shell wide>
        <div className="space-y-4">
          <SnapshotPanel share={screen.share} snapshot={screen.snapshot} />
          {!draft.started
            ? <IdentityStep draft={draft} onChange={change} onStart={() => change({ ...draft, started: true })} />
            : (
              <>
                <p className="text-sm text-gray-700">Reviewing as <strong>{draft.reviewer.name}</strong> ({REVIEWER_ROLE_LABEL[draft.reviewer.role as keyof typeof REVIEWER_ROLE_LABEL] ?? 'clinician'}, {draft.reviewer.phone}) · <button type="button" className="underline text-teal-800" onClick={() => change({ ...draft, started: false })}>change</button></p>
                <ReviewForm snapshot={screen.snapshot} draft={draft} onChange={change} onSubmit={() => void submit()} busy={busy} error={submitError} />
              </>
            )}
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      <p className="text-center text-sm text-gray-600" role="status" data-testid="wr-loading">Opening the ward round…</p>
    </Shell>
  );
}
