/**
 * The four charts of the nurse link, for one admitted patient: vital signs,
 * fluids in and out, medicines against today's chart (with the pre-dose
 * reaction questions), and wound dressings with photographs.
 *
 * Imports nothing of the EMR (a test walks the import graph).
 */

import { useMemo, useState } from 'react';
import { ANAPHYLAXIS_EMERGENCY, UNIVERSAL_SCREEN } from '../../medications/reactionTables';
import {
  doseLines, entryProblem, isAnaphylaxisSign, lagosHHMM, NURSE_PROBLEM_TEXT, screenOf, SLOT_LABEL, vitalOk, vitalsLine, type DoseLine, type DoseSlot,
} from '../wardNurseLogic';
import {
  NURSE_DOSE_LABEL, NURSE_DOSE_STATUSES, NURSE_EXUDATE, NURSE_EXUDATE_LABEL, NURSE_FLUID_IN, NURSE_FLUID_LABEL, NURSE_FLUID_OUT, NURSE_INFECTION_SIGNS,
  NURSE_LINK_LIMITS, NURSE_URINE_ROUTE_LABEL, NURSE_URINE_ROUTES, NURSE_VITAL_FIELDS, NURSE_VITAL_KEYS, NURSE_VITALS_REQUIRED,
  type NurseDose, type NurseDoseStatus, type NurseEntryPayload, type NurseExudate, type NurseFluid, type NurseFluidCategory, type NursePatient,
  type NurseUrineRoute, type NurseVitalKey, type NurseVitals, type NurseWound,
} from '../wardNurseTypes';
import type { PreparedPhoto } from './photos';
import { FluidTrend, VitalsTrends } from './TrendCharts';

export const big = 'w-full min-h-[52px] rounded-xl text-white text-lg font-semibold disabled:opacity-50';
export const chip = (on: boolean) => `min-h-[48px] px-3 rounded-xl border-2 text-base font-medium ${on ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-gray-300 bg-white text-gray-800'}`;
const input = 'w-full rounded-xl border-2 border-gray-300 p-3 text-base';
export const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
export const dayTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });

/** "When was it done": now, or so many minutes earlier. */
const EARLIER = [0, 15, 30, 60, 120, 240];

export type Draft = { kind: NurseEntryPayload['kind']; details: NurseVitals | NurseFluid | NurseDose | NurseWound; minutesAgo: number; note?: string };

function When({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <label className="block"><span className="font-medium">When was it done?</span>
      <select className={input} value={value} onChange={e => onChange(Number(e.target.value))} aria-label="When was it done?">
        {EARLIER.map(m => <option key={m} value={m}>{m === 0 ? 'Just now' : m < 60 ? `${m} minutes ago` : `${m / 60} hour${m === 60 ? '' : 's'} ago`}</option>)}
      </select>
    </label>
  );
}

function Note({ value, onChange }: { value: string; onChange: (s: string) => void }) {
  return (
    <label className="block"><span className="font-medium">Note (optional)</span>
      <textarea className={input} rows={2} value={value} maxLength={NURSE_LINK_LIMITS.noteMax} onChange={e => onChange(e.target.value)} aria-label="Note" />
    </label>
  );
}

/** Problem of a draft entry, checked with the server's rules before it is queued. */
export function draftProblem(patientId: string, d: Draft): string | null {
  const t = new Date().toISOString();
  const p = { v: 1, kind: d.kind, clientEntryId: 'check-entry', patientId, doneAt: t, deviceSubmittedAt: t, details: d.details, ...(d.note ? { note: d.note } : {}) };
  return entryProblem(p);
}

// ── Vital signs ─────────────────────────────────────────────────────────────

export function VitalsPanel({ patient, onSave }: { patient: NursePatient; onSave: (d: Draft) => void }) {
  const [raw, setRaw] = useState<Partial<Record<NurseVitalKey, string>>>({});
  // Readings that could not be taken: marked "Not available", never typed as a guess.
  const [na, setNa] = useState<NurseVitalKey[]>([]);
  const [minutesAgo, setMinutesAgo] = useState(0);
  const [note, setNote] = useState('');
  const vals: NurseVitals = {};
  const bad: NurseVitalKey[] = [];
  for (const k of NURSE_VITAL_KEYS) {
    const s = (raw[k] ?? '').trim();
    if (!s) continue;
    const n = Number(s);
    if (vitalOk(k, n)) vals[k] = n; else bad.push(k);
  }
  // A typed reading outranks an old mark.
  const marked = na.filter(k => vals[k] == null && !(raw[k] ?? '').trim());
  const missing = NURSE_VITALS_REQUIRED.filter(k => vals[k] == null && !marked.includes(k));
  const bpWrong = vals.sbp != null && vals.dbp != null && vals.sbp <= vals.dbp;
  const anyReading = NURSE_VITAL_KEYS.some(k => vals[k] != null);
  const ready = !bad.length && !missing.length && !bpWrong && anyReading;
  const details: NurseVitals = marked.length ? { ...vals, notAvailable: marked } : vals;
  return (
    <section className="space-y-3" data-testid="wnl-vitals">
      <div className="grid grid-cols-2 gap-2 items-end">
        {NURSE_VITAL_KEYS.map(k => {
          const f = NURSE_VITAL_FIELDS[k];
          const req = NURSE_VITALS_REQUIRED.includes(k);
          return (
            <label key={k} className="block">
              <span className="text-sm font-medium">{f.label}{req ? '' : ' (optional)'} <span className="text-gray-500">{f.unit}</span></span>
              <input className={`${input} ${bad.includes(k) ? 'border-red-500' : ''}`} inputMode="decimal" value={raw[k] ?? ''} aria-label={f.label} data-testid={`wnl-v-${k}`}
                disabled={marked.includes(k)}
                onChange={e => setRaw(r => ({ ...r, [k]: e.target.value.replace(/[^0-9.]/g, '').slice(0, 6) }))} />
              {!(raw[k] ?? '').trim() && (
                <button type="button" aria-pressed={marked.includes(k)} data-testid={`wnl-na-${k}`}
                  onClick={() => setNa(x => (x.includes(k) ? x.filter(y => y !== k) : [...x, k]))}
                  className={`mt-1 px-2 py-1 rounded border text-xs ${marked.includes(k) ? 'bg-gray-700 text-white border-gray-700' : 'bg-white text-gray-700 border-gray-300'}`}>
                  {marked.includes(k) ? '✓ Not available' : 'Not available'}
                </button>
              )}
            </label>
          );
        })}
      </div>
      {bad.length > 0 && <p className="text-red-800 text-sm">Out of range: {bad.map(k => `${NURSE_VITAL_FIELDS[k].label} (${NURSE_VITAL_FIELDS[k].min}–${NURSE_VITAL_FIELDS[k].max})`).join(', ')}.</p>}
      {bpWrong && <p className="text-red-800 text-sm">The top BP number must be above the bottom one.</p>}
      <When value={minutesAgo} onChange={setMinutesAgo} />
      <Note value={note} onChange={setNote} />
      <button type="button" className={`${big} bg-teal-800`} disabled={!ready} data-testid="wnl-save-vitals"
        onClick={() => { onSave({ kind: 'vitals', details, minutesAgo, note: note.trim() || undefined }); setRaw({}); setNa([]); setNote(''); setMinutesAgo(0); }}>
        {ready ? 'Save readings' : missing.length === NURSE_VITALS_REQUIRED.length ? 'Enter a full set of readings' : missing.length ? `Still needed: ${missing.map(k => NURSE_VITAL_FIELDS[k].label).join(', ')} (or mark Not available)` : !anyReading ? 'Enter at least one reading' : 'Check the readings'}
      </button>
      <div>
        <h3 className="font-semibold">Last readings</h3>
        {(patient.vitals ?? []).length === 0 ? <p className="text-gray-600 text-sm">None yet.</p> : (
          <ul className="text-sm space-y-1" data-testid="wnl-vitals-list">
            {(patient.vitals ?? []).slice(0, 8).map(v => <li key={v.at}><b>{dayTime(v.at)}</b>: {vitalsLine(v)}</li>)}
          </ul>
        )}
      </div>
      <VitalsTrends patient={patient} now={new Date()} />
    </section>
  );
}

// ── Fluids ──────────────────────────────────────────────────────────────────

export function FluidPanel({ patient, onSave }: { patient: NursePatient; onSave: (d: Draft) => void }) {
  const [io, setIo] = useState<'in' | 'out'>('out');
  const [cat, setCat] = useState<NurseFluidCategory>('urine');
  const [ml, setMl] = useState('');
  const [route, setRoute] = useState<NurseUrineRoute>('voided');
  const [site, setSite] = useState('');
  const [fluidType, setFluidType] = useState('');
  const [estimated, setEstimated] = useState(false);
  const [minutesAgo, setMinutesAgo] = useState(0);
  const [note, setNote] = useState('');
  const cats = io === 'in' ? NURSE_FLUID_IN : NURSE_FLUID_OUT;
  const n = Number(ml);
  const details: NurseFluid = {
    io, category: cat, ml: n,
    ...(cat === 'urine' ? { route } : {}),
    ...(cat === 'drain' ? { site: site.trim() } : {}),
    ...(io === 'in' && fluidType.trim() ? { fluidType: fluidType.trim() } : {}),
    ...(io === 'out' && estimated ? { estimated: true as const } : {}),
  };
  const ok = ml.trim() !== '' && !draftProblem(patient.patientId, { kind: 'fluid', details, minutesAgo });
  const f = patient.fluids;
  return (
    <section className="space-y-3" data-testid="wnl-fluids">
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className={chip(io === 'in')} aria-pressed={io === 'in'} onClick={() => { setIo('in'); setCat('iv_fluid'); }}>Intake (in)</button>
        <button type="button" className={chip(io === 'out')} aria-pressed={io === 'out'} onClick={() => { setIo('out'); setCat('urine'); }}>Output (out)</button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {cats.map(c => <button key={c} type="button" className={chip(cat === c)} aria-pressed={cat === c} data-testid={`wnl-f-${c}`} onClick={() => setCat(c)}>{NURSE_FLUID_LABEL[c]}</button>)}
      </div>
      {cat === 'urine' && (
        <div className="grid grid-cols-3 gap-2">{NURSE_URINE_ROUTES.map(r => <button key={r} type="button" className={chip(route === r)} aria-pressed={route === r} onClick={() => setRoute(r)}>{NURSE_URINE_ROUTE_LABEL[r]}</button>)}</div>
      )}
      {cat === 'drain' && (
        <label className="block"><span className="font-medium">Which drain?</span>
          <input className={input} value={site} maxLength={NURSE_LINK_LIMITS.siteMax} onChange={e => setSite(e.target.value)} placeholder="e.g. Right chest drain" aria-label="Which drain?" data-testid="wnl-f-site" />
        </label>
      )}
      {io === 'in' && (
        <label className="block"><span className="font-medium">What fluid (optional)</span>
          <input className={input} value={fluidType} maxLength={120} onChange={e => setFluidType(e.target.value)} placeholder="e.g. Normal saline, water, feed" aria-label="What fluid" />
        </label>
      )}
      <label className="block"><span className="font-medium">Amount (ml)</span>
        <input className={input} inputMode="numeric" value={ml} onChange={e => setMl(e.target.value.replace(/\D/g, '').slice(0, 4))} aria-label="Amount in ml" data-testid="wnl-f-ml" />
      </label>
      {io === 'out' && (
        <label className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-6 h-6" checked={estimated} onChange={e => setEstimated(e.target.checked)} /> The amount is estimated (not measured)</label>
      )}
      <When value={minutesAgo} onChange={setMinutesAgo} />
      <Note value={note} onChange={setNote} />
      <button type="button" className={`${big} bg-teal-800`} disabled={!ok} data-testid="wnl-save-fluid"
        onClick={() => { onSave({ kind: 'fluid', details, minutesAgo, note: note.trim() || undefined }); setMl(''); setNote(''); setEstimated(false); setMinutesAgo(0); }}>Add to the chart</button>
      <div data-testid="wnl-fluid-totals">
        <h3 className="font-semibold">Last 24 hours</h3>
        {!f ? <p className="text-sm text-gray-600">The fluid chart is not available.</p> : (
          <>
            <p className="text-sm">In <b>{f.inMl} ml</b> · Out <b>{f.outMl} ml</b> (urine {f.urineMl} ml) · Balance <b>{f.inMl - f.outMl > 0 ? '+' : ''}{f.inMl - f.outMl} ml</b></p>
            <ul className="text-sm mt-1 space-y-0.5">
              {f.entries.slice(0, 12).map((e, i) => <li key={`${e.at}${i}`}>{time(e.at)} · {e.direction === 'in' ? 'In' : 'Out'}: {NURSE_FLUID_LABEL[e.category] ?? e.category}{e.site ? ` (${e.site})` : ''} {e.ml} ml{e.estimated ? ' (est.)' : ''}{e.by ? ` · ${e.by}` : ''}</li>)}
            </ul>
            <FluidTrend patient={patient} now={new Date()} />
          </>
        )}
      </div>
    </section>
  );
}

// ── Medicines ───────────────────────────────────────────────────────────────

function DoseForm({ line, slot, onSave, onCancel }: { line: DoseLine; slot: DoseSlot | null; onSave: (d: NurseDose) => void; onCancel: () => void }) {
  const [status, setStatus] = useState<NurseDoseStatus>(line.held ? 'withheld' : 'given');
  const [positives, setPositives] = useState<string[]>([]);
  const [none, setNone] = useState(false);
  const [reason, setReason] = useState(line.held ? 'On hold: waiting for the doctor' : '');
  const screen = screenOf(positives, none);
  const anaphylaxis = positives.some(isAnaphylaxisSign);
  const reaction = positives.length > 0;
  const givenBlocked = line.held || reaction;
  const dose: NurseDose = {
    rowId: line.row.id,
    ...(slot ? { scheduledTime: slot.time } : {}),
    status,
    ...(status !== 'given' && reason.trim() ? { reason: reason.trim() } : {}),
    ...(screen ? { screen } : {}),
  };
  const ok = !(status === 'given' && (givenBlocked || !screen)) && (status === 'given' || reason.trim().length >= NURSE_LINK_LIMITS.reasonMin);
  const toggle = (s: string) => {
    setNone(false);
    const next = positives.includes(s) ? positives.filter(x => x !== s) : [...positives, s];
    setPositives(next);
    if (next.length) {
      setStatus('withheld');
      setReason(`Reaction signs before the dose: ${next.join(', ').toLowerCase()}. Held for the doctor.`);
    }
  };
  return (
    <div className="space-y-3 rounded-xl border-2 border-teal-200 bg-teal-50/40 p-3" data-testid="wnl-dose-form">
      <p className="font-semibold">{line.row.medicationName} {line.row.dosage ?? ''} {line.row.route ?? ''} · {slot ? `dose of ${slot.time}` : 'extra dose'}</p>
      <fieldset>
        <legend className="font-medium">Before the dose, ask the patient and look: since the last dose, any of these?</legend>
        <div className="space-y-1 mt-1">
          {UNIVERSAL_SCREEN.map(s => (
            <label key={s} className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-6 h-6" checked={positives.includes(s)} onChange={() => toggle(s)} /> {s}</label>
          ))}
          <label className="flex items-center gap-2 min-h-[44px] font-medium"><input type="checkbox" className="w-6 h-6" checked={none} data-testid="wnl-screen-none"
            onChange={e => { setNone(e.target.checked); if (e.target.checked) setPositives([]); }} /> None of these</label>
        </div>
      </fieldset>
      {anaphylaxis && (
        <div className="rounded-xl border-2 border-red-500 bg-red-50 p-3 text-red-900" data-testid="wnl-anaphylaxis">
          <p className="font-bold">Possible anaphylaxis: do not give. Call for help now.</p>
          <ol className="list-decimal pl-5 text-sm mt-1 space-y-0.5">{ANAPHYLAXIS_EMERGENCY.map(s => <li key={s}>{s}</li>)}</ol>
        </div>
      )}
      {reaction && !anaphylaxis && <p className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900 font-medium" data-testid="wnl-reaction">A reaction sign: do not give this dose on the link. Record it as held and tell the doctor now.</p>}
      {line.held && <p className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3 text-amber-900">This medicine is on hold. It cannot be given until a doctor resumes it.</p>}
      <div className="grid grid-cols-1 gap-2">
        {NURSE_DOSE_STATUSES.map(s => (
          <button key={s} type="button" className={chip(status === s)} aria-pressed={status === s} disabled={s === 'given' && givenBlocked} data-testid={`wnl-dose-${s}`} onClick={() => setStatus(s)}>{NURSE_DOSE_LABEL[s]}</button>
        ))}
      </div>
      {status !== 'given' && (
        <label className="block"><span className="font-medium">Why was it not given?</span>
          <textarea className={input} rows={2} value={reason} maxLength={NURSE_LINK_LIMITS.reasonMax} onChange={e => setReason(e.target.value)} aria-label="Why was it not given?" data-testid="wnl-dose-reason" />
        </label>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="min-h-[52px] rounded-xl border-2 border-gray-300 bg-white text-base" onClick={onCancel}>Cancel</button>
        <button type="button" className={`${big} bg-teal-800`} disabled={!ok} data-testid="wnl-save-dose" onClick={() => onSave(dose)}>Save</button>
      </div>
    </div>
  );
}

const slotStyle: Record<string, string> = {
  recorded: 'border-gray-300 bg-gray-100 text-gray-700', due: 'border-teal-700 bg-teal-50 text-teal-900', overdue: 'border-red-500 bg-red-50 text-red-900',
  later: 'border-gray-300 bg-white text-gray-800', held: 'border-amber-400 bg-amber-50 text-amber-900', stopped: 'border-gray-200 bg-gray-50 text-gray-400', waiting: 'border-amber-400 bg-white text-amber-900',
};

export function MedicinesPanel({ patient, waiting, now, onSave }: {
  patient: NursePatient; waiting: Array<{ rowId: string; time?: string }>; now: Date; onSave: (d: NurseDose) => void;
}) {
  const [open, setOpen] = useState<{ rowId: string; time: string | null } | null>(null);
  const chart = patient.chart;
  const lines = useMemo(() => (chart?.exists ? doseLines(chart.rows ?? [], chart.doses ?? [], now) : []), [chart, now]);
  if (!chart?.exists) {
    return <p className="rounded-xl bg-amber-50 border border-amber-300 p-3" data-testid="wnl-no-chart">Today&apos;s medicine chart is not open yet. Ask the ward to open this patient&apos;s medication chart for today, then reload this page.</p>;
  }
  if (!lines.length) return <p className="text-gray-600" data-testid="wnl-no-meds">No medicines on today&apos;s chart.</p>;
  return (
    <section className="space-y-3" data-testid="wnl-meds">
      <p className="text-sm text-gray-600">Today&apos;s chart. Now {lagosHHMM(now)}. Tap a dose time to record it.</p>
      {lines.map(line => (
        <div key={line.row.id} className={`rounded-xl border-2 p-3 space-y-2 ${line.stopped ? 'border-gray-200 opacity-70' : 'border-gray-200'}`} data-testid="wnl-med">
          <div>
            <p className="font-semibold">{line.row.medicationName} <span className="font-normal">{[line.row.dosage, line.row.route, line.row.frequency].filter(Boolean).join(' · ')}</span></p>
            {line.row.specialInstructions && <p className="text-sm text-gray-700">{line.row.specialInstructions}</p>}
            {line.held && <p className="text-sm text-amber-800 font-medium">On hold</p>}
            {line.stopped && <p className="text-sm text-gray-600 font-medium">Stopped</p>}
          </div>
          {line.slots.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {line.slots.map(s => {
                const wait = waiting.some(w => w.rowId === line.row.id && w.time === s.time);
                const state = wait ? 'waiting' : s.state;
                const can = !wait && s.state !== 'recorded' && s.state !== 'stopped';
                return (
                  <button key={s.time} type="button" disabled={!can} className={`min-h-[48px] px-3 rounded-xl border-2 text-sm font-medium ${slotStyle[state]}`} data-testid={`wnl-slot-${s.time}`}
                    onClick={() => setOpen({ rowId: line.row.id, time: s.time })}>
                    {s.time} · {wait ? 'Waiting to send' : s.record ? `${NURSE_DOSE_LABEL[s.record.status as NurseDoseStatus] ?? s.record.status}${s.record.administeredByName ? ` (${s.record.administeredByName})` : ''}` : SLOT_LABEL[s.state]}
                  </button>
                );
              })}
            </div>
          )}
          {line.extra.length > 0 && <p className="text-sm text-gray-700">Extra doses: {line.extra.map(d => `${d.actualTime ?? d.scheduledTime ?? ''} ${NURSE_DOSE_LABEL[d.status as NurseDoseStatus] ?? d.status}`).join(', ')}</p>}
          {line.prn && !line.stopped && <button type="button" className="min-h-[48px] px-3 rounded-xl border-2 border-teal-700 bg-white text-teal-900 font-medium" data-testid="wnl-prn" onClick={() => setOpen({ rowId: line.row.id, time: null })}>Record a dose (when needed)</button>}
          {open?.rowId === line.row.id && (
            <DoseForm line={line} slot={open.time ? line.slots.find(s => s.time === open.time) ?? null : null} onCancel={() => setOpen(null)}
              onSave={d => { onSave(d); setOpen(null); }} />
          )}
        </div>
      ))}
    </section>
  );
}

// ── Wounds ──────────────────────────────────────────────────────────────────

export interface WoundSave { wound?: NurseWound; photoOnly?: { site: string; kind: 'wound' | 'clinical' }; photos: PreparedPhoto[]; captions: string[]; note?: string; minutesAgo: number }

export function WoundPanel({ patient, online, busy, onSave, onPick }: {
  patient: NursePatient; online: boolean; busy: boolean; onSave: (w: WoundSave) => Promise<boolean>; onPick: (f: File) => Promise<PreparedPhoto>;
}) {
  const wounds = patient.wounds ?? [];
  const [woundId, setWoundId] = useState<string>(wounds[0]?.id ?? '');
  const [photoOnly, setPhotoOnly] = useState(wounds.length === 0);
  const [dressing, setDressing] = useState('');
  const [exudate, setExudate] = useState<NurseExudate | ''>('');
  const [signs, setSigns] = useState<string[]>([]);
  const [pain, setPain] = useState('');
  const [site, setSite] = useState('');
  const [kind, setKind] = useState<'wound' | 'clinical'>('wound');
  const [photos, setPhotos] = useState<PreparedPhoto[]>([]);
  const [captions, setCaptions] = useState<string[]>([]);
  const [consent, setConsent] = useState(false);
  const [minutesAgo, setMinutesAgo] = useState(0);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const wound: NurseWound = {
    woundId, dressing: dressing.trim(),
    ...(exudate ? { exudate } : {}), ...(signs.length ? { infectionSigns: signs } : {}), ...(pain !== '' ? { pain: Number(pain) } : {}),
  };
  const woundOk = !photoOnly && !!woundId && !draftProblem(patient.patientId, { kind: 'wound', details: wound, minutesAgo });
  const photoOnlyOk = photoOnly && photos.length > 0 && site.trim().length >= 2;
  const consentOk = photos.length === 0 || consent;
  const ready = (woundOk || photoOnlyOk) && consentOk && (photos.length === 0 || online) && !busy && !picking;
  const pick = async (files: FileList | null) => {
    if (!files) return;
    setErr(null); setPicking(true);
    try {
      for (const f of Array.from(files).slice(0, NURSE_LINK_LIMITS.photosPerDressing - photos.length)) {
        const p = await onPick(f);
        setPhotos(x => [...x, p]); setCaptions(c => [...c, '']);
      }
    } catch (e) { setErr(e instanceof Error ? e.message : 'The picture could not be prepared.'); } finally { setPicking(false); }
  };
  const reset = () => { setDressing(''); setExudate(''); setSigns([]); setPain(''); setSite(''); setPhotos([]); setCaptions([]); setConsent(false); setNote(''); setMinutesAgo(0); };
  return (
    <section className="space-y-3" data-testid="wnl-wounds">
      {wounds.length > 0 && (
        <div className="grid grid-cols-1 gap-2">
          {wounds.map(w => (
            <button key={w.id} type="button" className={chip(!photoOnly && woundId === w.id)} aria-pressed={!photoOnly && woundId === w.id} data-testid="wnl-wound"
              onClick={() => { setPhotoOnly(false); setWoundId(w.id); }}>
              {w.label || w.location || 'Wound'}{w.location && w.label ? ` · ${w.location}` : ''}{w.side ? ` (${w.side})` : ''}{w.stage ? ` · ${w.stage}` : ''}
            </button>
          ))}
          <button type="button" className={chip(photoOnly)} aria-pressed={photoOnly} data-testid="wnl-photo-only" onClick={() => setPhotoOnly(true)}>A photo only (another site)</button>
        </div>
      )}
      {wounds.length === 0 && <p className="text-sm text-gray-600">No wound is being monitored for this patient. You can still send photos; the ward adds the wound to the monitor.</p>}
      {!photoOnly ? (
        <>
          <label className="block"><span className="font-medium">Dressing done</span>
            <textarea className={input} rows={2} value={dressing} maxLength={NURSE_LINK_LIMITS.dressingMax} onChange={e => setDressing(e.target.value)}
              placeholder="e.g. Cleaned with saline, alginate and foam dressing" aria-label="Dressing done" data-testid="wnl-dressing" />
          </label>
          <fieldset><legend className="font-medium">Exudate</legend>
            <div className="grid grid-cols-4 gap-2 mt-1">{NURSE_EXUDATE.map(x => <button key={x} type="button" className={chip(exudate === x)} aria-pressed={exudate === x} onClick={() => setExudate(exudate === x ? '' : x)}>{NURSE_EXUDATE_LABEL[x]}</button>)}</div>
          </fieldset>
          <fieldset><legend className="font-medium">Signs of infection</legend>
            <div className="grid grid-cols-2 gap-1 mt-1">{NURSE_INFECTION_SIGNS.map(s => (
              <label key={s} className="flex items-center gap-2 min-h-[44px]"><input type="checkbox" className="w-6 h-6" checked={signs.includes(s)} onChange={() => setSigns(x => (x.includes(s) ? x.filter(y => y !== s) : [...x, s]))} /> {s}</label>
            ))}</div>
          </fieldset>
          <label className="block"><span className="font-medium">Pain at the dressing (0 to 10, optional)</span>
            <input className={input} inputMode="numeric" value={pain} onChange={e => setPain(e.target.value.replace(/\D/g, '').slice(0, 2))} aria-label="Pain at the dressing" />
          </label>
        </>
      ) : (
        <>
          <label className="block"><span className="font-medium">Where on the body?</span>
            <input className={input} value={site} maxLength={NURSE_LINK_LIMITS.photoSiteMax} onChange={e => setSite(e.target.value)} placeholder="e.g. Left heel" aria-label="Where on the body?" data-testid="wnl-photo-site" />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={chip(kind === 'wound')} aria-pressed={kind === 'wound'} onClick={() => setKind('wound')}>Wound</button>
            <button type="button" className={chip(kind === 'clinical')} aria-pressed={kind === 'clinical'} onClick={() => setKind('clinical')}>Other clinical</button>
          </div>
        </>
      )}
      <div className="space-y-2">
        <label className={`${big} bg-gray-700 flex items-center justify-center cursor-pointer ${photos.length >= NURSE_LINK_LIMITS.photosPerDressing ? 'opacity-50 pointer-events-none' : ''}`}>
          {picking ? 'Preparing…' : photos.length ? 'Add another photo' : 'Take a photo'}
          <input type="file" accept="image/*" capture="environment" multiple className="sr-only" data-testid="wnl-photo-input" onChange={e => { void pick(e.target.files); e.target.value = ''; }} />
        </label>
        {photos.length > 0 && (
          <ul className="grid grid-cols-3 gap-2" data-testid="wnl-photos">
            {photos.map((p, i) => (
              <li key={i} className="space-y-1">
                <img src={`data:image/jpeg;base64,${p.thumb}`} alt={`Photo ${i + 1}`} className="w-full aspect-square object-cover rounded-lg border" />
                <input className="w-full rounded border p-1 text-xs" placeholder="Caption" value={captions[i] ?? ''} maxLength={NURSE_LINK_LIMITS.captionMax} aria-label={`Caption ${i + 1}`}
                  onChange={e => setCaptions(c => c.map((x, j) => (j === i ? e.target.value : x)))} />
                <button type="button" className="text-xs underline" onClick={() => { setPhotos(x => x.filter((_, j) => j !== i)); setCaptions(c => c.filter((_, j) => j !== i)); }}>Remove</button>
              </li>
            ))}
          </ul>
        )}
        {photos.length > 0 && (
          <label className="flex items-start gap-2 min-h-[44px]"><input type="checkbox" className="w-6 h-6 mt-0.5" checked={consent} onChange={e => setConsent(e.target.checked)} data-testid="wnl-consent" />
            <span>The patient (or their carer) agreed to these photographs for their care.</span></label>
        )}
        {photos.length > 0 && !online && <p className="text-amber-900 text-sm">No signal: photos are sent straight away and need signal. Remove them to save the dressing now, or wait for signal.</p>}
        {err && <p className="text-red-800 text-sm">{err}</p>}
      </div>
      <When value={minutesAgo} onChange={setMinutesAgo} />
      <Note value={note} onChange={setNote} />
      <button type="button" className={`${big} bg-teal-800`} disabled={!ready} data-testid="wnl-save-wound"
        onClick={() => { void onSave({ ...(photoOnly ? { photoOnly: { site: site.trim(), kind } } : { wound }), photos, captions, note: note.trim() || undefined, minutesAgo }).then(ok => { if (ok) reset(); }); }}>
        {busy ? 'Sending…' : photoOnly ? 'Send the photos' : photos.length ? 'Save dressing and photos' : 'Save dressing'}
      </button>
      {!photoOnly && !dressing.trim() && <p className="text-sm text-gray-600">{NURSE_PROBLEM_TEXT.wound}</p>}
    </section>
  );
}
