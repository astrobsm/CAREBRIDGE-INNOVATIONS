/**
 * The public surgery link, /surgery-link/<token>: no login.
 *
 * status -> PIN -> open (the snapshot) -> name and phone -> the form:
 *   anaesthetist  pre-anaesthetic review (ASA, Mallampati, airway, fitness,
 *                 planned anaesthesia, conditions to address, notes);
 *   nurse         investigation results, vital signs of the last 48 hours,
 *                 consumables ticked as prepared, ECG photos, a note.
 * -> submit -> "Sent". A link takes several submissions (up to 20), so a
 * nurse can send results as they come back.
 *
 * Nothing reaches the patient's record until the surgeon accepts it. The
 * draft is kept in this tab's sessionStorage until it is sent (never the PIN).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Camera, CheckCircle2, Lock, Plus, ShieldAlert, Trash2 } from 'lucide-react';
import { surgeryLinkTokenFromPath } from '../route';
import {
  ANAESTHESIA_PLANS, LIMITS, RESULT_FIELDS, VITAL_KEYS, VITAL_LABELS,
  type SurgeryShareKind, type SurgeryShareSnapshot,
} from '../types';
import { payloadProblem } from '../validate';
import { createSurgeryApi, envConfig, SurgeryApiError, type SurgeryApi, type SurgeryShareMeta } from './api';
import { fitPhoto, readFile } from '../../ward-share/public/compress';
import {
  badVitals, clearDraft, describeDevice, draftKey, draftToPayload, emptyDraft, emptyVitals, loadDraft, problemInWords, saveDraft,
  type SurgeryDraft,
} from './draft';

export const SURGERY_PAGE_TITLE = 'AstroHEALTH — surgery link';
export const INVALID_MESSAGE = 'This link is not available. It may have expired (links last until the day after the operation), been replaced by a newer link, or been withdrawn, or the address may be incomplete. Please ask the surgeon who sent it for a new link.';
export const SUGGESTION_NOTICE = 'What you send goes to the surgeon first. Nothing is added to the patient\'s record until the surgeon accepts it.';

const KIND_TITLE: Record<SurgeryShareKind, string> = { anaesthetist: 'Pre-anaesthetic review', nurse: 'Pre-operative preparation' };
const PLAN_LABEL: Record<string, string> = {
  general: 'General anaesthesia', spinal: 'Spinal', epidural: 'Epidural', regional_block: 'Regional block',
  local: 'Local anaesthesia', sedation: 'Sedation', combined: 'Combined',
};
const FITNESS_LABEL: Record<string, string> = { fit: 'Fit for surgery', optimize: 'Needs optimisation first', defer: 'Defer surgery' };
const RESULT_LABEL = new Map(RESULT_FIELDS.map(f => [f.key, f]));

type Screen =
  | { name: 'loading' }
  | { name: 'pin'; message?: string; lockedUntil?: string }
  | { name: 'invalid' }
  | { name: 'limit' }
  | { name: 'error'; message: string }
  | { name: 'form'; share: SurgeryShareMeta; snapshot: SurgeryShareSnapshot }
  | { name: 'sent'; at: string; share: SurgeryShareMeta; snapshot: SurgeryShareSnapshot };

const fmt = (v?: string | null, withTime = true) => {
  if (!v) return '';
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: withTime ? undefined : 'numeric', ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}) });
};

const field = 'w-full rounded-lg border border-gray-300 px-3 py-2 text-base sm:text-sm';
const card = 'rounded-xl border border-gray-200 p-3 space-y-2';
const h2 = 'text-base font-semibold text-gray-900';
const chip = (on: boolean) => `min-h-[44px] rounded-lg border px-3 text-sm font-medium ${on ? 'border-indigo-700 bg-indigo-700 text-white' : 'border-gray-300 bg-white text-gray-800'}`;

function Shell({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <header className="bg-indigo-900 text-white px-4 py-3 text-sm font-semibold">AstroHEALTH · Surgery link</header>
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
      <form onSubmit={submit} className="space-y-4" data-testid="sl-pin">
        <div className="flex items-center gap-3">
          <span className="rounded-xl bg-indigo-50 p-2.5 text-indigo-800"><Lock size={22} aria-hidden="true" /></span>
          <div>
            <h1 className="text-lg font-bold text-gray-900">Enter the PIN</h1>
            <p className="text-sm text-gray-600">The surgeon sent you a 4-digit PIN separately from this link.</p>
          </div>
        </div>
        <input ref={ref} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          inputMode="numeric" autoComplete="one-time-code" maxLength={4} aria-label="4-digit PIN" placeholder="••••"
          className="w-full rounded-xl border border-gray-300 px-4 py-3 text-center font-mono text-3xl tracking-[0.5em]" disabled={busy || locked} />
        {message && <p role="alert" className={`rounded-lg p-2.5 text-sm ${locked ? 'bg-amber-50 text-amber-900 border border-amber-200' : 'bg-red-50 text-red-800 border border-red-200'}`}>{message}</p>}
        <button type="submit" disabled={busy || locked || pin.length !== 4} className="w-full min-h-[48px] rounded-xl bg-indigo-800 font-semibold text-white disabled:opacity-50">
          {busy ? 'Opening…' : 'Open'}
        </button>
        <p className="text-xs text-gray-500">Five wrong PINs lock the link for 15 minutes.</p>
      </form>
    </Shell>
  );
}

function Notice({ icon, title, text, testId, children }: { icon: ReactNode; title: string; text: string; testId: string; children?: ReactNode }) {
  return (
    <Shell>
      <div className="space-y-3 text-center" data-testid={testId}>
        <span className="mx-auto inline-flex rounded-full bg-gray-100 p-3 text-gray-700">{icon}</span>
        <h1 className="text-lg font-bold text-gray-900">{title}</h1>
        <p className="text-sm text-gray-600">{text}</p>
        {children}
      </div>
    </Shell>
  );
}

function SnapshotPanel({ share, snapshot }: { share: SurgeryShareMeta; snapshot: SurgeryShareSnapshot }) {
  const p = snapshot.patient;
  const s = snapshot.surgery;
  const facts = [p.ageYears != null ? `${p.ageYears} y` : '', p.sex ?? '', p.weightKg ? `${p.weightKg} kg` : '', p.hospitalNumber ? `No. ${p.hospitalNumber}` : ''].filter(Boolean);
  const results = Object.entries(snapshot.results).filter(([k]) => !k.endsWith('Date') && !k.endsWith('Unit'));
  return (
    <section className="rounded-xl bg-indigo-50 border border-indigo-100 p-3 space-y-2 text-sm" data-testid="sl-snapshot">
      <p className="text-xs font-semibold uppercase tracking-wide text-indigo-800">{KIND_TITLE[snapshot.kind]}{snapshot.hospitalName ? ` · ${snapshot.hospitalName}` : ''}</p>
      <h1 className="text-lg font-bold text-gray-900">{p.name}</h1>
      {facts.length > 0 && <p className="text-gray-700">{facts.join(' · ')}</p>}
      <p className="text-gray-900"><strong>{s.procedure}</strong>{s.date ? ` — ${fmt(s.date, false)}` : ''}{s.anaesthesia ? ` · planned: ${s.anaesthesia}` : ''}{s.surgeon ? ` · ${s.surgeon}` : ''}</p>
      {snapshot.allergies.length > 0 && <p className="rounded-lg bg-red-50 border border-red-200 px-2 py-1 text-red-900"><strong>Allergies:</strong> {snapshot.allergies.join(', ')}</p>}
      {snapshot.conditions.length > 0 && <p className="text-gray-700"><strong>Conditions:</strong> {snapshot.conditions.join(', ')}</p>}
      {snapshot.requested.length > 0 && <p className="text-gray-700"><strong>Tests requested:</strong> {snapshot.requested.join(', ')}</p>}
      {results.length > 0 && (
        <details className="text-gray-700"><summary className="cursor-pointer font-medium">Results already recorded ({results.length})</summary>
          <ul className="mt-1 list-disc pl-5">{results.map(([k, v]) => <li key={k}>{RESULT_LABEL.get(k)?.group}: {RESULT_LABEL.get(k)?.label} — {v}</li>)}</ul>
        </details>
      )}
      {snapshot.recentVitals.length > 0 && (
        <details className="text-gray-700"><summary className="cursor-pointer font-medium">Vital signs in the last 48 h ({snapshot.recentVitals.length})</summary>
          <ul className="mt-1 list-disc pl-5">{snapshot.recentVitals.map((v, i) => (
            <li key={i}>{fmt(v.at)}: {VITAL_KEYS.filter(k => (v as unknown as Record<string, unknown>)[k] != null).map(k => `${VITAL_LABELS[k]} ${(v as unknown as Record<string, number>)[k]}`).join(', ')}</li>
          ))}</ul>
        </details>
      )}
      <p className="text-xs text-gray-600">Sent by {snapshot.sharedBy || share.shared_by || 'the surgeon'} · link open until {fmt(share.expires_at)}</p>
    </section>
  );
}

function IdentityStep({ draft, onChange, onStart }: { draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void; onStart: () => void }) {
  const r = draft.reviewer;
  const set = (x: Partial<SurgeryDraft['reviewer']>) => onChange({ ...draft, reviewer: { ...r, ...x } });
  const ok = r.name.trim().length >= 2 && r.phone.replace(/\D/g, '').length >= 7;
  return (
    <form className="space-y-3" onSubmit={e => { e.preventDefault(); if (ok) onStart(); }} data-testid="sl-identity">
      <h2 className={h2}>Who is filling this in?</h2>
      <label className="block text-sm">Full name
        <input className={field} value={r.name} onChange={e => set({ name: e.target.value })} maxLength={120} autoComplete="name" /></label>
      <label className="block text-sm">Phone
        <input className={field} type="tel" inputMode="tel" value={r.phone} onChange={e => set({ phone: e.target.value })} maxLength={24} autoComplete="tel" placeholder="0803 123 4567" /></label>
      <p className="text-xs text-gray-600">{SUGGESTION_NOTICE}</p>
      <button type="submit" disabled={!ok} className="w-full min-h-[48px] rounded-xl bg-indigo-800 font-semibold text-white disabled:opacity-50">Continue</button>
    </form>
  );
}

function Choice<T extends string>({ label, options, value, onPick, labels }: { label: string; options: readonly T[]; value: string; onPick: (v: T) => void; labels?: Record<string, string> }) {
  return (
    <fieldset className="space-y-1">
      <legend className="text-sm font-medium text-gray-800">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map(o => <button key={o} type="button" aria-pressed={value === o} className={chip(value === o)} onClick={() => onPick(o)}>{labels?.[o] ?? o}</button>)}
      </div>
    </fieldset>
  );
}

function AnaesthetistForm({ snapshot, draft, onChange }: { snapshot: SurgeryShareSnapshot; draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void }) {
  const r = draft.review;
  const set = (x: Partial<SurgeryDraft['review']>) => onChange({ ...draft, review: { ...r, ...x } });
  const cr = snapshot.currentReview;
  return (
    <div className="space-y-4" data-testid="sl-anaesthetist">
      {cr && (cr.notes || cr.airwayNotes) && (
        <p className="rounded-lg bg-gray-50 border border-gray-200 p-2 text-sm text-gray-700"><strong>The surgeon's notes so far:</strong> {[cr.airwayNotes, cr.notes].filter(Boolean).join(' — ')}</p>
      )}
      <section className={card}>
        <Choice label="ASA class" options={['1', '2', '3', '4', '5'] as const} value={r.asaClass} onPick={v => set({ asaClass: v })} labels={{ 1: 'ASA I', 2: 'ASA II', 3: 'ASA III', 4: 'ASA IV', 5: 'ASA V' }} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={r.asaEmergency} onChange={e => set({ asaEmergency: e.target.checked })} /> Emergency (E)</label>
      </section>
      <section className={card}>
        <Choice label="Mallampati" options={['1', '2', '3', '4'] as const} value={r.mallampati} onPick={v => set({ mallampati: v })} labels={{ 1: 'Class I', 2: 'Class II', 3: 'Class III', 4: 'Class IV' }} />
        <label className="block text-sm">Airway assessment
          <textarea className={field} rows={2} value={r.airwayNotes} onChange={e => set({ airwayNotes: e.target.value })} maxLength={LIMITS.text} placeholder="Mouth opening, thyromental distance, neck movement, dentition…" /></label>
      </section>
      <section className={card}>
        <Choice label="Fitness for anaesthesia" options={['fit', 'optimize', 'defer'] as const} value={r.fitness} onPick={v => set({ fitness: v })} labels={FITNESS_LABEL} />
        <label className="block text-sm">Conditions to address before surgery
          <textarea className={field} rows={2} value={r.conditions} onChange={e => set({ conditions: e.target.value })} maxLength={LIMITS.text} /></label>
      </section>
      <section className={card}>
        <Choice label="Planned anaesthesia" options={ANAESTHESIA_PLANS} value={r.plannedAnaesthesia} onPick={v => set({ plannedAnaesthesia: r.plannedAnaesthesia === v ? '' : v })} labels={PLAN_LABEL} />
        <label className="block text-sm">Plan details
          <textarea className={field} rows={2} value={r.planNotes} onChange={e => set({ planNotes: e.target.value })} maxLength={LIMITS.text} placeholder="Premedication, fasting, blood to cross-match, post-op analgesia…" /></label>
      </section>
      <label className="block text-sm">Other notes
        <textarea className={field} rows={3} value={r.notes} onChange={e => set({ notes: e.target.value })} maxLength={LIMITS.longText} /></label>
    </div>
  );
}

function ResultsSection({ snapshot, draft, onChange }: { snapshot: SurgeryShareSnapshot; draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void }) {
  const groups = useMemo(() => {
    const m = new Map<string, typeof RESULT_FIELDS>();
    for (const f of RESULT_FIELDS) m.set(f.group, [...(m.get(f.group) ?? []), f]);
    return [...m.entries()];
  }, []);
  const set = (k: string, v: string) => onChange({ ...draft, results: { ...draft.results, [k]: v } });
  return (
    <section className="space-y-2" data-testid="sl-results">
      <h2 className={h2}>Investigation results</h2>
      <p className="text-xs text-gray-600">Fill only what you have. Values already recorded are shown greyed; type over one only if the new result differs.</p>
      {groups.map(([group, fields]) => (
        <details key={group} className={card} open={fields.some(f => draft.results[f.key])}>
          <summary className="cursor-pointer text-sm font-semibold text-gray-900">{group}{fields.some(f => draft.results[f.key]) ? ' •' : ''}</summary>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {fields.map(f => (
              <label key={f.key} className={`block text-sm ${f.key === 'ecg' ? 'col-span-2' : ''}`}>{f.label}
                {f.options ? (
                  <select className={field} value={draft.results[f.key] ?? ''} onChange={e => set(f.key, e.target.value)}>
                    <option value="">{snapshot.results[f.key] ? `(recorded: ${snapshot.results[f.key]})` : '—'}</option>
                    {f.options.map(o => <option key={o} value={o}>{o}</option>)}
                  </select>
                ) : (
                  <input className={field} type={f.date ? 'date' : 'text'} inputMode={f.date || f.key === 'ecg' || f.group === 'Urinalysis' ? undefined : 'decimal'}
                    value={draft.results[f.key] ?? ''} onChange={e => set(f.key, e.target.value)} maxLength={LIMITS.resultValue}
                    placeholder={snapshot.results[f.key] ?? ''} />
                )}
              </label>
            ))}
          </div>
        </details>
      ))}
    </section>
  );
}

function VitalsSection({ draft, onChange }: { draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void }) {
  const setRow = (i: number, x: Partial<SurgeryDraft['vitals'][number]>) => onChange({ ...draft, vitals: draft.vitals.map((r, j) => (j === i ? { ...r, ...x } : r)) });
  return (
    <section className="space-y-2" data-testid="sl-vitals">
      <h2 className={h2}>Vital signs (last 48 hours)</h2>
      <p className="text-xs text-gray-600">One set per time the vitals were taken. Enter the time they were taken, not now.</p>
      {draft.vitals.map((row, i) => (
        <div key={i} className={card}>
          <div className="flex items-end gap-2">
            <label className="block flex-1 text-sm">Taken at
              <input className={field} type="datetime-local" value={row.at} onChange={e => setRow(i, { at: e.target.value })} /></label>
            <button type="button" aria-label={`Remove set ${i + 1}`} className="min-h-[44px] rounded-lg border border-gray-300 px-3 text-gray-700" onClick={() => onChange({ ...draft, vitals: draft.vitals.filter((_, j) => j !== i) })}><Trash2 size={18} aria-hidden="true" /></button>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {VITAL_KEYS.map(k => (
              <label key={k} className="block text-xs text-gray-700">{VITAL_LABELS[k]}
                <input className={field} inputMode="decimal" value={row.values[k] ?? ''} onChange={e => setRow(i, { values: { ...row.values, [k]: e.target.value } })} /></label>
            ))}
          </div>
          <input className={field} value={row.note} onChange={e => setRow(i, { note: e.target.value })} maxLength={500} placeholder="Note (optional)" aria-label={`Note for set ${i + 1}`} />
        </div>
      ))}
      {draft.vitals.length < LIMITS.vitalsRows && (
        <button type="button" className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-indigo-300 px-3 text-sm font-medium text-indigo-800" onClick={() => onChange({ ...draft, vitals: [...draft.vitals, emptyVitals(new Date())] })}>
          <Plus size={16} aria-hidden="true" /> Add a vital-signs set
        </button>
      )}
    </section>
  );
}

function ConsumablesSection({ snapshot, draft, onChange }: { snapshot: SurgeryShareSnapshot; draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void }) {
  if (!snapshot.consumables.length) {
    return <section className={card}><h2 className={h2}>Consumables to prepare</h2><p className="text-sm text-gray-600">The surgeon has not listed consumables for this operation yet.</p></section>;
  }
  const toggle = (id: string) => onChange({ ...draft, prepared: draft.prepared.includes(id) ? draft.prepared.filter(x => x !== id) : [...draft.prepared, id] });
  return (
    <section className="space-y-2" data-testid="sl-consumables">
      <h2 className={h2}>Consumables to prepare ({draft.prepared.length}/{snapshot.consumables.length} ready)</h2>
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
        {snapshot.consumables.map(c => (
          <li key={c.id}>
            <label className="flex min-h-[48px] items-center gap-3 px-3 py-2 text-sm">
              <input type="checkbox" className="h-5 w-5" checked={draft.prepared.includes(c.id)} onChange={() => toggle(c.id)} />
              <span className="flex-1">{c.name}</span>
              <span className="font-semibold text-gray-900">× {c.quantity}</span>
            </label>
          </li>
        ))}
      </ul>
      <label className="block text-sm">Anything missing or substituted?
        <textarea className={field} rows={2} value={draft.consumablesNote} onChange={e => onChange({ ...draft, consumablesNote: e.target.value })} maxLength={LIMITS.text} /></label>
    </section>
  );
}

function EcgSection({ draft, onChange }: { draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const add = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const out = await fitPhoto(await readFile(file));
      onChange({ ...draft, photos: [...draft.photos, { mime: 'image/jpeg', data: out.data, width: out.width, height: out.height }] });
    } catch (e) { setError(e instanceof Error ? e.message : 'The photo could not be used.'); } finally { setBusy(false); }
  };
  return (
    <section className="space-y-2" data-testid="sl-ecg">
      <h2 className={h2}>ECG tracing</h2>
      <p className="text-xs text-gray-600">Photograph the whole tracing flat, in good light, straight on. Fold or cover the patient's name if you can. The surgeon's app reads it.</p>
      <div className="flex flex-wrap gap-2">
        {draft.photos.map((p, i) => (
          <div key={i} className="relative">
            <img src={`data:image/jpeg;base64,${p.data}`} alt={`ECG photo ${i + 1}`} className="h-28 rounded-lg border border-gray-200 object-cover" />
            <button type="button" aria-label={`Remove ECG photo ${i + 1}`} className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-gray-800 shadow" onClick={() => onChange({ ...draft, photos: draft.photos.filter((_, j) => j !== i) })}><Trash2 size={16} aria-hidden="true" /></button>
          </div>
        ))}
      </div>
      {draft.photos.length < LIMITS.photos && (
        <label className={`inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-indigo-300 px-3 text-sm font-medium text-indigo-800 ${busy ? 'opacity-50' : ''}`}>
          <Camera size={18} aria-hidden="true" /> {busy ? 'Preparing photo…' : 'Take or choose a photo'}
          <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={busy} onChange={e => { void add(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      )}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </section>
  );
}

function NurseForm({ snapshot, draft, onChange }: { snapshot: SurgeryShareSnapshot; draft: SurgeryDraft; onChange: (d: SurgeryDraft) => void }) {
  return (
    <div className="space-y-5" data-testid="sl-nurse">
      <ConsumablesSection snapshot={snapshot} draft={draft} onChange={onChange} />
      <ResultsSection snapshot={snapshot} draft={draft} onChange={onChange} />
      <VitalsSection draft={draft} onChange={onChange} />
      <EcgSection draft={draft} onChange={onChange} />
      <label className="block text-sm">Note to the surgeon
        <textarea className={field} rows={3} value={draft.note} onChange={e => onChange({ ...draft, note: e.target.value })} maxLength={LIMITS.text} /></label>
    </div>
  );
}

export default function SurgeryLinkApp({ api: apiProp, pathname, storage }: { api?: SurgeryApi; pathname?: string; storage?: Storage | null }) {
  const api = useMemo(() => apiProp ?? createSurgeryApi(envConfig()), [apiProp]);
  const token = surgeryLinkTokenFromPath(pathname ?? window.location.pathname);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.sessionStorage : null) : storage;
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [pin, setPin] = useState<string | null>(null);
  const [draft, setDraft] = useState<SurgeryDraft | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const refusal = useCallback((r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'limit') setScreen({ name: 'limit' });
    else if (r.error === 'locked') setScreen({ name: 'pin', lockedUntil: r.locked_until, message: `Too many wrong PINs. The link is locked until ${fmt(r.locked_until)}. Check the PIN with the surgeon who sent it.` });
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
        setDraft(loadDraft(store, draftKey(token), r.snapshot));
        setScreen({ name: 'form', share: r.share, snapshot: r.snapshot });
      } else refusal(r);
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof SurgeryApiError ? e.message : 'Something went wrong. Please try again.' });
    } finally { setBusy(false); }
  }, [api, token, store, refusal]);

  const start = useCallback(async () => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    setScreen({ name: 'loading' });
    try {
      const s = await api.status(token);
      setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' });
    } catch (e) {
      setScreen({ name: 'error', message: e instanceof SurgeryApiError ? e.message : 'Something went wrong. Please try again.' });
    }
  }, [api, token]);

  useEffect(() => { void start(); }, [start]);

  const change = (d: SurgeryDraft) => {
    setDraft(d);
    if (token) saveDraft(store, draftKey(token), d);
  };

  const submit = async () => {
    if (!token || !pin || !draft || screen.name !== 'form') return;
    const kind = screen.snapshot.kind;
    if (kind === 'nurse') {
      const bad = badVitals(draft);
      if (bad.length) { setSubmitError(`Check the vital signs: ${bad.join('; ')}.`); return; }
    }
    const nav = typeof navigator !== 'undefined' ? navigator as Navigator & { userAgentData?: { platform?: string; mobile?: boolean } } : undefined;
    const payload = draftToPayload(kind, draft, describeDevice(nav));
    const problem = payloadProblem(kind, payload, screen.snapshot.consumables.map(c => c.id));
    if (problem) { setSubmitError(problemInWords(problem)); return; }
    setBusy(true); setSubmitError(null);
    try {
      const r = await api.submit(token, pin, payload);
      if (r.ok) {
        clearDraft(store, draftKey(token));
        // Keep who is filling in and what was ticked as prepared, for a follow-up submission.
        setDraft({ ...emptyDraft(screen.snapshot), reviewer: draft.reviewer, started: true, prepared: draft.prepared });
        setScreen({ name: 'sent', at: r.submitted_at, share: { ...screen.share, submissions_left: Math.max(0, screen.share.submissions_left - 1) }, snapshot: screen.snapshot });
        return;
      }
      if (r.error === 'bad_payload') { setSubmitError(problemInWords(('detail' in r && r.detail) || '')); return; }
      refusal(r);
    } catch (e) {
      setSubmitError(e instanceof SurgeryApiError ? e.message : 'Sending failed. Your entries are kept — try again.');
    } finally { setBusy(false); }
  };

  useEffect(() => { document.title = SURGERY_PAGE_TITLE; }, []);

  if (screen.name === 'invalid') return <Notice testId="sl-invalid" icon={<ShieldAlert size={28} aria-hidden="true" />} title="Link not available" text={INVALID_MESSAGE} />;
  if (screen.name === 'limit') return <Notice testId="sl-limit" icon={<ShieldAlert size={28} aria-hidden="true" />} title="This link is full" text="This link has taken as many submissions as it can. Ask the surgeon for a new link." />;
  if (screen.name === 'pin') return <PinScreen message={screen.message} lockedUntil={screen.lockedUntil} busy={busy} onSubmit={p => void open(p)} />;
  if (screen.name === 'error') {
    return (
      <Notice testId="sl-error" icon={<ShieldAlert size={28} aria-hidden="true" />} title="Could not open the link" text={screen.message}>
        <button type="button" onClick={() => void start()} className="w-full min-h-[48px] rounded-xl bg-indigo-800 font-semibold text-white">Try again</button>
      </Notice>
    );
  }
  if (screen.name === 'sent') {
    const more = screen.snapshot.kind === 'nurse' && screen.share.submissions_left > 0;
    return (
      <Notice testId="sl-sent" icon={<CheckCircle2 size={32} className="text-emerald-700" aria-hidden="true" />} title="Sent — thank you"
        text={`Sent at ${fmt(screen.at)}. The surgeon will look at it and accept it into the patient's record.`}>
        {more && <button type="button" onClick={() => setScreen({ name: 'form', share: screen.share, snapshot: screen.snapshot })} className="w-full min-h-[48px] rounded-xl border border-indigo-300 font-semibold text-indigo-800">Send more results or vitals</button>}
        <p className="text-xs text-gray-500">You can close this page.</p>
      </Notice>
    );
  }
  if (screen.name === 'form' && draft) {
    const kind = screen.snapshot.kind;
    return (
      <Shell wide>
        <div className="space-y-4">
          <SnapshotPanel share={screen.share} snapshot={screen.snapshot} />
          {!draft.started
            ? <IdentityStep draft={draft} onChange={change} onStart={() => change({ ...draft, started: true })} />
            : (
              <form className="space-y-4" onSubmit={e => { e.preventDefault(); void submit(); }}>
                <p className="text-sm text-gray-700">Filling in as <strong>{draft.reviewer.name}</strong> ({draft.reviewer.phone}) · <button type="button" className="underline text-indigo-800" onClick={() => change({ ...draft, started: false })}>change</button></p>
                {kind === 'anaesthetist'
                  ? <AnaesthetistForm snapshot={screen.snapshot} draft={draft} onChange={change} />
                  : <NurseForm snapshot={screen.snapshot} draft={draft} onChange={change} />}
                <p className="text-xs text-gray-600">{SUGGESTION_NOTICE}</p>
                {submitError && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-sm text-red-800">{submitError}</p>}
                <button type="submit" disabled={busy} className="w-full min-h-[52px] rounded-xl bg-indigo-800 text-base font-semibold text-white disabled:opacity-50" data-testid="sl-submit">
                  {busy ? 'Sending…' : kind === 'anaesthetist' ? 'Send the review' : 'Send to the surgeon'}
                </button>
              </form>
            )}
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      <p className="text-center text-sm text-gray-600" role="status" data-testid="sl-loading">Opening the link…</p>
    </Shell>
  );
}
