/**
 * /home-care-visit/lab/<token>: a lab team member's page for one home-care
 * patient. After the PIN: where the patient is, the samples due (the plan's
 * home-care lab requests), "Sample collected" (the time and the phone's GPS)
 * and the results of each test, which go straight to the Laboratory page and
 * the trend charts. A result the practice entered is never changed here.
 *
 * Entries are kept on the phone (localStorage, never the PIN) until the
 * server has them, and sent again when there is signal; re-sending is
 * harmless (each carries its own id).
 *
 * Imports nothing of the EMR (a test walks the import graph).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { homeCareLabTokenFromPath } from '../../visits/route';
import { mapUrl } from '../../visits/geo';
import { getFix } from '../../visits/public/VisitLogApp';
import { LAB_LIMITS, type LabEntry, type LabEntryPayload, type LabLinkDocument, type LabLinkRequest, type LabLocation } from '../labLinkTypes';
import { labCanEnter, labDueDay, labEntryProblem, LAB_PROBLEM_TEXT, labStep } from '../labLinkLogic';
import { createLabApi, labEnvConfig, loadLabName, loadLabQueue, saveLabName, saveLabQueue, type LabApi, type QueueStore } from './api';

export const LAB_PAGE_TITLE = 'AstroHEALTH — home-care samples';

const big = 'w-full min-h-[52px] rounded-xl text-white text-lg font-semibold disabled:opacity-50';
const input = 'w-full rounded-xl border-2 border-gray-300 p-3 text-base';
const time = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const day = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Lagos' });
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
const EARLIER = [0, 15, 30, 60, 120, 240];

function PinScreen({ message, busy, onSubmit }: { message?: string; busy: boolean; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}$/.test(pin)) { onSubmit(pin); setPin(''); } };
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="hcl-pin">
      <h1 className="text-xl font-bold">{LAB_PAGE_TITLE}</h1>
      <p>Enter the 4-digit PIN the coordinator sent you.</p>
      {message && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2">{message}</p>}
      <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code"
        aria-label="PIN" className="w-full text-center text-3xl tracking-[0.5em] rounded-xl border-2 border-gray-300 py-3" />
      <button type="submit" disabled={busy || pin.length !== 4} className={`${big} bg-teal-800`}>{busy ? 'Opening…' : 'Open'}</button>
    </form>
  );
}

type ResultDraft = Record<string, { result: string; isAbnormal: boolean; notes: string }>;

function RequestCard({ r, pending, onCollected, onResults }: {
  r: LabLinkRequest; pending: LabEntryPayload[];
  onCollected: (r: LabLinkRequest, minutesAgo: number) => void; onResults: (r: LabLinkRequest, d: ResultDraft) => void;
}) {
  const step = labStep(r);
  const waitingCollect = pending.some(p => p.action === 'collected');
  const [minutesAgo, setMinutesAgo] = useState(0);
  const [draft, setDraft] = useState<ResultDraft>({});
  const [entering, setEntering] = useState(false);
  const due = labDueDay(r.id);
  const open = r.tests.filter(labCanEnter);
  const filled = Object.entries(draft).filter(([, v]) => v.result.trim());
  // A result already entered on a lab link starts from what was entered (corrected here, never one the practice entered).
  const set = (t: LabLinkRequest['tests'][number], p: Partial<ResultDraft[string]>) =>
    setDraft(d => ({ ...d, [t.id]: { ...(d[t.id] ?? { result: t.result ?? '', isAbnormal: !!t.isAbnormal, notes: '' }), ...p } }));
  return (
    <section className={`rounded-2xl border-2 p-3 space-y-2 ${step === 'done' ? 'border-gray-200' : 'border-teal-300'}`} data-testid="hcl-request">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{r.tests.map(t => t.name).join(', ') || 'Lab request'}</h2>
          <p className="text-sm text-gray-600">{due ? `Due ${day(due)}` : ''}{r.tests[0]?.specimen ? ` · ${[...new Set(r.tests.map(t => t.specimen).filter(Boolean))].join(', ')}` : ''}</p>
        </div>
        <span className={`rounded-full px-2 py-1 text-sm font-semibold ${step === 'done' ? 'bg-teal-100 text-teal-900' : step === 'results' ? 'bg-amber-100 text-amber-900' : 'bg-gray-100 text-gray-800'}`} data-testid="hcl-step">
          {step === 'done' ? 'Results in' : step === 'results' ? 'Results to enter' : 'Sample to collect'}
        </span>
      </div>
      {r.collected_at && <p className="text-sm">Sample collected {time(r.collected_at)}.</p>}
      {r.tests.filter(t => t.result?.trim()).length > 0 && (
        <ul className="text-sm">{r.tests.filter(t => t.result?.trim()).map(t => (
          <li key={t.id}><b>{t.name}</b>: {t.result} {t.unit ?? ''}{t.isAbnormal ? ' (abnormal)' : ''}{t.enteredOnLabLink ? <span className="text-gray-500"> · {t.uploadedByName}</span> : <span className="text-gray-500"> · entered by the practice</span>}</li>
        ))}</ul>
      )}
      {pending.length > 0 && <p className="text-sm text-amber-800">{pending.length} entr{pending.length === 1 ? 'y' : 'ies'} waiting to be sent.</p>}

      {step === 'collect' && !waitingCollect && (
        <div className="space-y-2">
          <label className="block"><span className="font-medium">When was the sample taken?</span>
            <select className={input} value={minutesAgo} onChange={e => setMinutesAgo(Number(e.target.value))} aria-label="When was the sample taken?">
              {EARLIER.map(m => <option key={m} value={m}>{m === 0 ? 'Just now' : m < 60 ? `${m} minutes ago` : `${m / 60} hour${m === 60 ? '' : 's'} ago`}</option>)}
            </select>
          </label>
          <button type="button" className={`${big} bg-teal-800`} onClick={() => onCollected(r, minutesAgo)} data-testid="hcl-collected">Sample collected</button>
          <p className="text-xs text-gray-600">Records the time and where you are (the phone's location).</p>
        </div>
      )}

      {step !== 'done' && open.length > 0 && (step === 'results' || waitingCollect) && (
        entering ? (
          <div className="space-y-3 rounded-xl border-2 border-teal-200 bg-teal-50/40 p-3" data-testid="hcl-results">
            {open.map(t => (
              <div key={t.id} className="space-y-1">
                <label className="block"><span className="font-medium">{t.name}{t.unit ? ` (${t.unit})` : ''}</span>
                  {t.referenceRange && <span className="block text-xs text-gray-600">Reference: {t.referenceRange}</span>}
                  <input className={input} value={draft[t.id]?.result ?? t.result ?? ''} maxLength={LAB_LIMITS.resultMax} onChange={e => set(t, { result: e.target.value })} aria-label={`Result ${t.name}`} data-testid="hcl-result-input" />
                </label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5" checked={draft[t.id]?.isAbnormal ?? !!t.isAbnormal} onChange={e => set(t, { isAbnormal: e.target.checked })} />Abnormal</label>
                {t.notes && <p className="text-xs text-gray-600">{t.notes}</p>}
              </div>
            ))}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className="min-h-[52px] rounded-xl border-2 border-gray-300 bg-white text-base" onClick={() => { setEntering(false); setDraft({}); }}>Cancel</button>
              <button type="button" className={`${big} bg-teal-800`} disabled={!filled.length} onClick={() => { onResults(r, draft); setEntering(false); setDraft({}); }} data-testid="hcl-send-results">Send {filled.length || ''} result{filled.length === 1 ? '' : 's'}</button>
            </div>
          </div>
        ) : (
          <button type="button" className={`${big} bg-teal-800`} onClick={() => setEntering(true)} data-testid="hcl-enter">Enter results</button>
        )
      )}
    </section>
  );
}

type Screen = { name: 'loading' } | { name: 'pin'; message?: string } | { name: 'invalid' } | { name: 'error'; message: string } | { name: 'requests' };

export default function LabLinkApp({ api: apiIn, storage, pathname, clock, locate = () => getFix() }: {
  api?: LabApi; storage?: QueueStore | null; pathname?: string; clock?: () => Date; locate?: () => Promise<LabLocation>;
} = {}) {
  const api = useMemo(() => apiIn ?? createLabApi(labEnvConfig()), [apiIn]);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.localStorage : null) : storage;
  const now = useCallback(() => (clock ? clock() : new Date()), [clock]);
  const token = homeCareLabTokenFromPath(pathname ?? (typeof window !== 'undefined' ? window.location.pathname : ''));
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<LabLinkDocument | null>(null);
  const [requests, setRequests] = useState<LabLinkRequest[]>([]);
  const [entries, setEntries] = useState<LabEntry[]>([]);
  const [queue, setQueue] = useState<LabEntryPayload[]>(() => (token ? loadLabQueue(store, token) : []));
  const [name, setName] = useState(() => loadLabName(store));
  const [note, setNote] = useState<string | null>(null);
  const [showDone, setShowDone] = useState(false);
  const pinRef = useRef<string | null>(null);
  const sending = useRef(false);

  const refusal = (r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'locked') setScreen({ name: 'pin', message: `Too many wrong PINs. Locked until ${r.locked_until ? time(r.locked_until) : 'later'}.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} tries left.` });
    else setScreen({ name: 'pin' });
  };

  const reload = useCallback(async () => {
    if (!token || !pinRef.current) return;
    const again = await api.open(token, pinRef.current).catch(() => null);
    if (again?.ok) { setRequests(again.requests); setEntries(again.entries); }
  }, [api, token]);

  /** Send what is waiting on the phone, oldest first. */
  const flush = useCallback(async (q: LabEntryPayload[]) => {
    if (!token || !pinRef.current || sending.current || !q.length) return;
    sending.current = true;
    let left = [...q];
    try {
      for (const p of q) {
        let r;
        try { r = await api.entry(token, pinRef.current, p); } catch { setNote('No connection: entries are kept on this phone and sent when you have signal.'); break; }
        if (r.ok) { left = left.filter(x => x.clientEntryId !== p.clientEntryId); continue; }
        if (r.error === 'bad_payload') { left = left.filter(x => x.clientEntryId !== p.clientEntryId); setNote(LAB_PROBLEM_TEXT[r.detail ?? ''] ?? 'An entry could not be saved.'); continue; }
        if (r.error === 'limit') { setNote(LAB_PROBLEM_TEXT.limit); break; }
        refusal(r); break;
      }
    } finally {
      sending.current = false;
      setQueue(left); saveLabQueue(store, token, left);
    }
    if (left.length < q.length) await reload();
  }, [api, store, token, reload]);

  useEffect(() => {
    const on = () => void flush(queue);
    window.addEventListener('online', on);
    return () => window.removeEventListener('online', on);
  }, [flush, queue]);

  useEffect(() => {
    if (!token) { setScreen({ name: 'invalid' }); return; }
    api.status(token).then(s => setScreen(s.expired_or_invalid ? { name: 'invalid' } : { name: 'pin' }))
      .catch(e => setScreen({ name: 'error', message: e instanceof Error ? e.message : 'Could not reach the server.' }));
  }, [api, token]);

  const openLink = async (pin: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const r = await api.open(token, pin);
      if (!r.ok) { refusal(r); return; }
      pinRef.current = pin;
      setDoc(r.snapshot.document); setRequests(r.requests); setEntries(r.entries); setScreen({ name: 'requests' });
      if (!name.trim() && r.link.lab_name) setName(r.link.lab_name);
      void flush(loadLabQueue(store, token));
    } catch (e) { setScreen({ name: 'pin', message: e instanceof Error ? e.message : 'Could not open.' }); } finally { setBusy(false); }
  };

  const enqueue = (p: LabEntryPayload, r: LabLinkRequest) => {
    if (!token) return;
    const problem = labEntryProblem(p, r);
    if (problem) { setNote(LAB_PROBLEM_TEXT[problem] ?? 'Check the entry.'); return; }
    saveLabName(store, p.doneBy);
    const q = [...queue, p];
    setQueue(q); saveLabQueue(store, token, q); setNote(null);
    void flush(q);
  };

  const collected = async (r: LabLinkRequest, minutesAgo: number) => {
    if (!name.trim()) { setNote(LAB_PROBLEM_TEXT.doneBy); return; }
    setBusy(true);
    const location = await locate().catch((): LabLocation => ({ error: 'unavailable' }));
    setBusy(false);
    const t = now();
    enqueue({ v: 1, kind: 'lab_entry', clientEntryId: newId(), requestId: r.id, action: 'collected', doneAt: new Date(t.getTime() - minutesAgo * 60_000).toISOString(), deviceSubmittedAt: t.toISOString(), doneBy: name.trim(), location }, r);
  };

  const results = (r: LabLinkRequest, d: ResultDraft) => {
    if (!name.trim()) { setNote(LAB_PROBLEM_TEXT.doneBy); return; }
    const t = now();
    const rs = Object.entries(d).filter(([, v]) => v.result.trim()).map(([testId, v]) => ({ testId, result: v.result.trim(), isAbnormal: v.isAbnormal, ...(v.notes.trim() ? { notes: v.notes.trim() } : {}) }));
    enqueue({ v: 1, kind: 'lab_entry', clientEntryId: newId(), requestId: r.id, action: 'results', doneAt: t.toISOString(), deviceSubmittedAt: t.toISOString(), doneBy: name.trim(), results: rs }, r);
  };

  if (screen.name === 'loading') return <main className="p-4 max-w-lg mx-auto"><p>Loading…</p></main>;
  if (screen.name === 'invalid') return (
    <main className="p-4 max-w-lg mx-auto space-y-2" data-testid="hcl-invalid"><h1 className="text-xl font-bold">{LAB_PAGE_TITLE}</h1>
      <p>This link is no longer valid. Ask the home-care coordinator for a new one.</p></main>
  );
  if (screen.name === 'error') return <main className="p-4 max-w-lg mx-auto"><h1 className="text-xl font-bold">{LAB_PAGE_TITLE}</h1><p className="mt-2">{screen.message}</p></main>;
  if (screen.name === 'pin' || !doc) return <main className="p-4 max-w-lg mx-auto"><PinScreen message={screen.name === 'pin' ? screen.message : undefined} busy={busy} onSubmit={pin => void openLink(pin)} /></main>;

  const todo = requests.filter(r => labStep(r) !== 'done');
  const done = requests.filter(r => labStep(r) === 'done');
  const pendingFor = (id: string) => queue.filter(p => p.requestId === id);
  const p = doc.patient;
  return (
    <main className="p-4 max-w-lg mx-auto space-y-4 pb-16" data-testid="hcl-requests">
      <header className="space-y-1">
        <h1 className="text-xl font-bold">Samples for {p.name}</h1>
        <p className="text-sm text-gray-600">{doc.practice.name}: home-care laboratory.</p>
        {p.address && <p className="text-sm"><b>Home:</b> {p.address}{p.landmark ? `. ${p.landmark}` : ''}</p>}
        {p.accessNotes && <p className="text-sm"><b>Access:</b> {p.accessNotes}</p>}
        {p.whoIsHome && <p className="text-sm"><b>At home:</b> {p.whoIsHome}</p>}
        {p.home && <a className="text-sm underline text-teal-800" href={mapUrl(p.home.lat, p.home.lng)} target="_blank" rel="noreferrer">Open the map</a>}
      </header>
      <label className="block"><span className="font-medium">Your name</span>
        <input className={input} value={name} maxLength={LAB_LIMITS.nameMax} onChange={e => setName(e.target.value)} aria-label="Your name" data-testid="hcl-name" />
      </label>
      {queue.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex items-center justify-between gap-2" data-testid="hcl-queue">
          <span>{queue.length} entr{queue.length === 1 ? 'y' : 'ies'} not sent yet (kept on this phone).</span>
          <button type="button" className="min-h-[44px] px-3 rounded-xl border-2 border-amber-400 bg-white" onClick={() => void flush(queue)}>Send now</button>
        </div>
      )}
      {note && <p className="rounded-xl bg-amber-50 border border-amber-300 p-3" data-testid="hcl-note">{note}</p>}
      {busy && <p className="text-sm text-gray-600">Getting your location…</p>}

      {todo.length === 0 && <p className="rounded-xl border-2 border-gray-200 p-3" data-testid="hcl-none">No samples are due now. Requests appear here the day before each test is due.</p>}
      {todo.map(r => <RequestCard key={r.id} r={r} pending={pendingFor(r.id)} onCollected={(x, m) => void collected(x, m)} onResults={results} />)}

      {done.length > 0 && (
        <section className="space-y-2">
          <button type="button" className="underline text-sm" onClick={() => setShowDone(s => !s)}>{showDone ? 'Hide' : 'Show'} the {done.length} request{done.length === 1 ? '' : 's'} with results</button>
          {showDone && done.map(r => <RequestCard key={r.id} r={r} pending={pendingFor(r.id)} onCollected={(x, m) => void collected(x, m)} onResults={results} />)}
        </section>
      )}

      {doc.schedule.length > 0 && (
        <section className="rounded-2xl border-2 border-gray-200 p-3 space-y-1">
          <h2 className="text-lg font-semibold">The plan's lab tests</h2>
          <ul className="list-disc pl-5 text-sm">{doc.schedule.map(s => <li key={s}>{s}</li>)}</ul>
        </section>
      )}
      {entries.length > 0 && (
        <section className="rounded-2xl border-2 border-gray-200 p-3 space-y-1" data-testid="hcl-entries">
          <h2 className="text-lg font-semibold">Entered on the lab links (14 days)</h2>
          <ul className="text-sm">{entries.slice(0, 20).map(e => <li key={e.id}>{time(e.done_at)} · {e.action === 'collected' ? 'sample collected' : 'results'} · {e.done_by_name}</li>)}</ul>
        </section>
      )}
      <section className="grid grid-cols-1 gap-2">
        {doc.coordinator.phone && <a className={`${big} bg-teal-800 flex items-center justify-center`} href={`tel:${doc.coordinator.phone}`}>Call {doc.coordinator.name || 'the coordinator'}</a>}
        <a className={`${big} bg-red-700 flex items-center justify-center`} href={`tel:${doc.emergencyNumber}`}>Emergency: {doc.emergencyNumber}</a>
      </section>
    </main>
  );
}
