/**
 * /nurse-link/<token>: a nurse's charting page for the admitted patients
 * staff assigned to the link. After the PIN: the patients (ward, bed,
 * allergies, doses due), and for each one the four charts. Every entry goes
 * straight into the patient's record, signed "<name> (nurse link)".
 *
 * Entries (not photos) are kept on the phone (localStorage, never the PIN)
 * until the server has them, and sent again when there is signal; re-sending
 * is harmless (each carries its own id). Photos are sent straight away.
 *
 * Imports nothing of the EMR (a test walks the import graph).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { nurseLinkTokenFromPath } from '../route';
import { allergyText, doseLines, entryProblem, isFinalRefusal, newEntryId, NURSE_PROBLEM_TEXT, patientLabel, problemText, vitalsLine } from '../wardNurseLogic';
import type { NurseDose, NurseEntryPayload, NurseLinkMeta, NursePatient, NursePhotoPayload } from '../wardNurseTypes';
import { createNurseApi, loadQueue, nurseEnvConfig, saveQueue, type NurseApi, type QueueStore } from './api';
import { big, chip, dayTime, FluidPanel, MedicinesPanel, time, VitalsPanel, WoundPanel, type Draft, type WoundSave } from './NursePanels';
import { preparePhoto, type PreparedPhoto } from './photos';
import { LinkBriefingButton } from '../../briefing/link/LinkBriefingButton';

export const NURSE_PAGE_TITLE = 'AstroHEALTH — nurse charting';

type Screen = { name: 'loading' } | { name: 'pin'; message?: string } | { name: 'invalid' } | { name: 'error'; message: string } | { name: 'ward' };
type Tab = 'vitals' | 'fluids' | 'meds' | 'wounds';
const TAB_LABEL: Record<Tab, string> = { vitals: 'Vital signs', fluids: 'Fluids', meds: 'Medicines', wounds: 'Wounds' };

function PinScreen({ message, busy, onSubmit }: { message?: string; busy: boolean; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}$/.test(pin)) { onSubmit(pin); setPin(''); } };
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="wnl-pin">
      <h1 className="text-xl font-bold">{NURSE_PAGE_TITLE}</h1>
      <p>Enter the 4-digit PIN you were given with this link.</p>
      {message && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2">{message}</p>}
      <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code"
        aria-label="PIN" className="w-full text-center text-3xl tracking-[0.5em] rounded-xl border-2 border-gray-300 py-3" />
      <button type="submit" disabled={busy || pin.length !== 4} className={`${big} bg-teal-800`}>{busy ? 'Opening…' : 'Open'}</button>
    </form>
  );
}

const summaryOf = (p: NurseEntryPayload): string => {
  if (p.kind === 'vitals') return vitalsLine(p.details);
  if (p.kind === 'fluid') return `${p.details.io === 'in' ? 'In' : 'Out'}: ${p.details.category.replace(/_/g, ' ')} ${p.details.ml} ml`;
  if (p.kind === 'dose') return `Dose ${p.details.scheduledTime ?? '(extra)'}: ${p.details.status.replace(/_/g, ' ')}`;
  return `Dressing: ${p.details.dressing}`;
};

export default function NurseApp({ api: apiIn, storage, pathname, clock, prepare }: {
  api?: NurseApi; storage?: QueueStore | null; pathname?: string; clock?: () => Date; prepare?: (f: File) => Promise<PreparedPhoto>;
} = {}) {
  const api = useMemo(() => apiIn ?? createNurseApi(nurseEnvConfig()), [apiIn]);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.localStorage : null) : storage;
  const now = useCallback(() => (clock ? clock() : new Date()), [clock]);
  const token = nurseLinkTokenFromPath(pathname ?? (typeof window !== 'undefined' ? window.location.pathname : ''));
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState<NurseLinkMeta | null>(null);
  const [patients, setPatients] = useState<NursePatient[]>([]);
  const [queue, setQueue] = useState<NurseEntryPayload[]>(() => (token ? loadQueue(store, token) : []));
  const [current, setCurrent] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('vitals');
  const [note, setNote] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  const [, setTick] = useState(0);
  const pinRef = useRef<string | null>(null);
  const sending = useRef(false);

  // Refresh "due" and "overdue" every minute.
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60_000); return () => clearInterval(t); }, []);

  const refusal = useCallback((r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'locked') setScreen({ name: 'pin', message: `Too many wrong PINs. Locked until ${r.locked_until ? time(r.locked_until) : 'later'}.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} tries left.` });
    else setScreen({ name: 'pin' });
  }, []);

  const reload = useCallback(async () => {
    if (!token || !pinRef.current) return;
    const r = await api.open(token, pinRef.current).catch(() => null);
    if (r?.ok) { setLink(r.link); setPatients(r.patients); } else if (r && !r.ok) refusal(r);
  }, [api, refusal, token]);

  /** Send what is waiting on the phone, oldest first. */
  const flush = useCallback(async (q: NurseEntryPayload[]) => {
    if (!token || !pinRef.current || sending.current || !q.length) return;
    sending.current = true;
    let left = [...q];
    let sent = 0;
    try {
      for (const p of q) {
        let r;
        try { r = await api.entry(token, pinRef.current, p); } catch { setNote('No connection: entries are kept on this phone and sent when you have signal.'); break; }
        if (r.ok) { left = left.filter(x => x.clientEntryId !== p.clientEntryId); sent++; continue; }
        if (isFinalRefusal(r.error)) {
          left = left.filter(x => x.clientEntryId !== p.clientEntryId);
          const who = patients.find(x => x.patientId === p.patientId);
          const why = r.error === 'not_assigned' ? 'the patient is no longer on your list (discharged or removed)'
            : r.error === 'no_chart' ? 'today\'s medicine chart is not open' : problemText('detail' in r ? r.detail : null);
          setNote(`Not saved (${who ? patientLabel(who) : 'patient'}, ${summaryOf(p)}): ${why}`);
          continue;
        }
        if (r.error === 'limit') { setNote('Too many entries today on this link. Tell the ward.'); break; }
        refusal(r); break;
      }
    } finally {
      sending.current = false;
      setQueue(left); saveQueue(store, token, left);
    }
    if (sent) await reload();
  }, [api, patients, refusal, reload, store, token]);

  useEffect(() => {
    const on = () => { setOnline(true); void flush(queue); };
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, [flush, queue]);

  useEffect(() => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    api.status(token).then(s => setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' }))
      .catch(e => setScreen({ name: 'error', message: e instanceof Error ? e.message : 'Could not reach the server.' }));
  }, [api, token]);

  const open = async (pin: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const r = await api.open(token, pin);
      if (!r.ok) { refusal(r); return; }
      pinRef.current = pin;
      setLink(r.link); setPatients(r.patients); setScreen({ name: 'ward' });
      void flush(loadQueue(store, token));
    } catch (e) { setScreen({ name: 'pin', message: e instanceof Error ? e.message : 'Could not open.' }); } finally { setBusy(false); }
  };

  const build = (patientId: string, d: Draft): NurseEntryPayload => {
    const t = now();
    return {
      v: 1, kind: d.kind, clientEntryId: newEntryId(), patientId,
      doneAt: new Date(t.getTime() - d.minutesAgo * 60_000).toISOString(), deviceSubmittedAt: t.toISOString(),
      details: d.details, ...(d.note ? { note: d.note } : {}),
    } as NurseEntryPayload;
  };

  const queueEntry = (p: NurseEntryPayload) => {
    if (!token) return;
    const problem = entryProblem(p);
    if (problem) { setNote(NURSE_PROBLEM_TEXT[problem] ?? 'Check the entry.'); return; }
    const q = [...queue, p];
    setQueue(q); saveQueue(store, token, q); setNote(null);
    setSaved(`Saved: ${summaryOf(p)}${online ? '' : ' (kept on this phone until there is signal)'}`);
    void flush(q);
  };

  /** A dressing (and its photos) or photos on their own: needs signal for the photos. */
  const saveWound = async (patientId: string, w: WoundSave): Promise<boolean> => {
    if (!token || !pinRef.current) return false;
    setNote(null);
    let entryClientId: string | undefined;
    if (w.wound) {
      const p = build(patientId, { kind: 'wound', details: w.wound, minutesAgo: w.minutesAgo, note: w.note });
      if (!w.photos.length) { queueEntry(p); return true; }
      setBusy(true);
      try {
        const r = await api.entry(token, pinRef.current, p);
        if (!r.ok) { setNote(r.error === 'bad_payload' ? problemText(r.detail) : r.error === 'not_assigned' ? 'This patient is no longer on your list.' : 'The dressing was not saved. Try again.'); if (!isFinalRefusal(r.error)) refusal(r); return false; }
        entryClientId = p.clientEntryId;
      } catch (e) { setNote(e instanceof Error ? e.message : 'No connection.'); return false; } finally { setBusy(false); }
    }
    setBusy(true);
    let failed = 0;
    try {
      for (const [i, ph] of w.photos.entries()) {
        const payload: NursePhotoPayload = {
          v: 1, clientPhotoId: newEntryId(), data: ph.data, thumb: ph.thumb, width: ph.width, height: ph.height, takenAt: now().toISOString(), consent: true,
          ...(w.captions[i]?.trim() ? { caption: w.captions[i].trim() } : {}),
          ...(entryClientId ? { entryClientId } : { patientId, kind: w.photoOnly?.kind ?? 'wound', site: w.photoOnly?.site ?? '' }),
        };
        const r = await api.photo(token, pinRef.current, payload).catch(() => null);
        if (!r?.ok) failed++;
      }
    } finally { setBusy(false); }
    await reload();
    if (failed) {
      setNote(entryClientId
        ? `The dressing was saved, but ${failed} photo${failed === 1 ? '' : 's'} did not send. Add ${failed === 1 ? 'it' : 'them'} again with "A photo only".`
        : `${failed} photo${failed === 1 ? '' : 's'} did not send. Try again.`);
      return !!entryClientId;
    }
    setSaved(entryClientId ? `Dressing and ${w.photos.length} photo${w.photos.length === 1 ? '' : 's'} saved.` : `${w.photos.length} photo${w.photos.length === 1 ? '' : 's'} saved.`);
    return true;
  };

  if (screen.name === 'loading') return <main className="p-4 max-w-lg mx-auto"><p>Loading…</p></main>;
  if (screen.name === 'invalid') return (
    <main className="p-4 max-w-lg mx-auto space-y-2" data-testid="wnl-invalid"><h1 className="text-xl font-bold">{NURSE_PAGE_TITLE}</h1>
      <p>This link is no longer valid. Ask the ward for a new one.</p></main>
  );
  if (screen.name === 'error') return <main className="p-4 max-w-lg mx-auto"><h1 className="text-xl font-bold">{NURSE_PAGE_TITLE}</h1><p className="mt-2">{screen.message}</p></main>;
  if (screen.name === 'pin' || !link) return <main className="p-4 max-w-lg mx-auto"><PinScreen message={screen.name === 'pin' ? screen.message : undefined} busy={busy} onSubmit={pin => void open(pin)} /></main>;

  const n = now();
  const patient = patients.find(p => p.patientId === current) ?? null;
  const banner = (
    <>
      {queue.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex items-center justify-between gap-2" data-testid="wnl-queue">
          <span>{queue.length} entr{queue.length === 1 ? 'y' : 'ies'} not sent yet (kept on this phone).</span>
          <button type="button" className="min-h-[44px] px-3 rounded-xl border-2 border-amber-400 bg-white" onClick={() => void flush(queue)}>Send now</button>
        </div>
      )}
      {note && <p className="rounded-xl bg-amber-50 border border-amber-300 p-3" data-testid="wnl-note">{note}</p>}
      {saved && !note && <p className="rounded-xl bg-teal-50 border border-teal-300 p-3" data-testid="wnl-saved">{saved}</p>}
    </>
  );

  if (!patient) {
    return (
      <main className="p-4 max-w-lg mx-auto space-y-4 pb-16" data-testid="wnl-ward">
        <header>
          <h1 className="text-xl font-bold">{link.nurse_name}: your patients</h1>
          <p className="text-sm text-gray-600">Everything you save goes straight into the patient&apos;s record as charted by {link.nurse_name} on the nurse link. Link open until {dayTime(link.expires_at)}.</p>
        </header>
        {banner}
        {patients.length === 0 && <p className="rounded-xl bg-gray-50 border p-3">No patient is on your list. Ask the ward to add the patients you are caring for.</p>}
        {link.discharged > 0 && <p className="text-sm text-gray-600">{link.discharged} patient{link.discharged === 1 ? ' was' : 's were'} discharged and left the list.</p>}
        <ul className="space-y-2">
          {patients.map(p => {
            if (p.error) return <li key={p.patientId} className="rounded-2xl border-2 border-gray-200 p-3 text-gray-600">A patient&apos;s record could not be read. Tell the ward.</li>;
            const lines = p.chart?.exists ? doseLines(p.chart.rows ?? [], p.chart.doses ?? [], n) : [];
            const due = lines.flatMap(l => l.slots).filter(s => s.state === 'due').length;
            const overdue = lines.flatMap(l => l.slots).filter(s => s.state === 'overdue').length;
            const allergies = allergyText(p.allergies);
            const last = p.vitals?.[0];
            return (
              <li key={p.patientId}>
                <button type="button" className="w-full text-left rounded-2xl border-2 border-gray-200 p-3 space-y-1 min-h-[52px]" data-testid="wnl-patient"
                  onClick={() => { setCurrent(p.patientId); setTab('vitals'); setNote(null); setSaved(null); }}>
                  <span className="block text-lg font-semibold">{patientLabel(p)}</span>
                  <span className="block text-sm text-gray-700">{[p.ward, p.bed ? `bed ${p.bed}` : ''].filter(Boolean).join(', ')}</span>
                  {allergies && <span className="block text-sm text-red-800 font-medium">Allergies: {allergies}</span>}
                  <span className="block text-sm">
                    {overdue > 0 && <b className="text-red-800">{overdue} dose{overdue === 1 ? '' : 's'} overdue. </b>}
                    {due > 0 && <b className="text-teal-900">{due} due now. </b>}
                    {!p.chart?.exists && <span className="text-amber-900">Medicine chart not open today. </span>}
                    {last ? <>Last readings {time(last.at)}.</> : 'No readings yet.'}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <button type="button" className="underline text-sm" onClick={() => void reload()}>Refresh</button>
      </main>
    );
  }

  const allergies = allergyText(patient.allergies);
  const waiting = queue.filter(q => q.patientId === patient.patientId && q.kind === 'dose').map(q => ({ rowId: (q.details as NurseDose).rowId, time: (q.details as NurseDose).scheduledTime }));
  return (
    <main className="p-4 max-w-lg mx-auto space-y-4 pb-16" data-testid="wnl-patient-view">
      <button type="button" className="min-h-[44px] underline" data-testid="wnl-back" onClick={() => { setCurrent(null); setNote(null); setSaved(null); }}>← All my patients</button>
      <header>
        <h1 className="text-xl font-bold">{patientLabel(patient)}</h1>
        <p className="text-sm text-gray-700">{[patient.ward, patient.bed ? `bed ${patient.bed}` : '', patient.admissionNumber].filter(Boolean).join(', ')}</p>
        {allergies ? <p className="mt-1 rounded-lg bg-red-50 border-2 border-red-300 p-2 text-red-900 font-semibold" data-testid="wnl-allergies">Allergies: {allergies}</p>
          : <p className="text-sm text-gray-600">No allergy recorded.</p>}
      </header>
      {banner}
      <LinkBriefingButton kind="ward_nurse" token={token ?? ''} pin={() => pinRef.current ?? ''} patientId={patient.patientId} />
      <nav className="grid grid-cols-4 gap-1" aria-label="Charts">
        {(Object.keys(TAB_LABEL) as Tab[]).map(t => <button key={t} type="button" className={`${chip(tab === t)} text-sm px-1`} aria-pressed={tab === t} data-testid={`wnl-tab-${t}`} onClick={() => { setTab(t); setSaved(null); }}>{TAB_LABEL[t]}</button>)}
      </nav>
      {tab === 'vitals' && <VitalsPanel patient={patient} onSave={d => queueEntry(build(patient.patientId, d))} />}
      {tab === 'fluids' && <FluidPanel patient={patient} onSave={d => queueEntry(build(patient.patientId, d))} />}
      {tab === 'meds' && <MedicinesPanel patient={patient} waiting={waiting} now={n} onSave={d => queueEntry(build(patient.patientId, { kind: 'dose', details: d, minutesAgo: 0 }))} />}
      {tab === 'wounds' && <WoundPanel key={patient.patientId} patient={patient} online={online} busy={busy} onSave={w => saveWound(patient.patientId, w)} onPick={prepare ?? preparePhoto} />}
      {(patient.recent ?? []).length > 0 && (
        <section className="rounded-2xl border-2 border-gray-200 p-3" data-testid="wnl-recent">
          <h2 className="font-semibold">Charted on nurse links, last 24 hours</h2>
          <ul className="text-sm space-y-0.5 mt-1">{(patient.recent ?? []).map((r, i) => <li key={`${r.at}${i}`}>{time(r.at)} · {r.summary ?? r.kind} · {r.by}</li>)}</ul>
        </section>
      )}
    </main>
  );
}
