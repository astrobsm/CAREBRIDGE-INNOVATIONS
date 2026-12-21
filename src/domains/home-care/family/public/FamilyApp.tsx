/**
 * /home-care-visit/family/<token>: the family's care tasks. After the PIN:
 * each task the plan gives the family, when it was last done and when it is
 * next due, a big "Done" button (with the side turned to, the skin, the
 * diaper), the steps, the turning chart of the last 24 hours, the readings
 * (vital signs) and the intake and output chart with the 24-hour balance,
 * the warning signs and who to call.
 *
 * Entries are kept on the phone (localStorage, never the PIN) until the
 * server has them, and sent again when there is signal; re-sending is
 * harmless (each carries its own id).
 *
 * Imports nothing of the EMR (a test walks the import graph).
 */

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { homeCareFamilyTokenFromPath } from '../../visits/route';
import { dueState, familyTickProblem, FAMILY_PROBLEM_TEXT, medicineChart, nextSide, redSkin, turningChart } from '../familyLogic';
import {
  DIAPER_OUTPUT_LABEL, DIAPER_OUTPUTS, FAMILY_LIMITS, MED_OUTCOME_LABEL, MED_OUTCOMES, TURN_SIDE_LABEL, TURN_SIDES,
  type DiaperOutput, type MedOutcome, type FamilyLinkDocument, type FamilyTaskDoc, type FamilyTick, type FamilyTickDetails, type FamilyTickPayload, type SkinCheck, type TurnSide,
} from '../familyTypes';
import { FeedingChart, FeedingFields, feedingDetails, newFeedingForm, type FeedingForm } from './FeedingParts';
import { drainNames, FluidFields, fluidDetails, IoChart, newFluidForm, VitalsChart, VitalsFields, vitalsDetails, type FluidForm, type VitalsForm } from './ChartParts';
import { createFamilyApi, familyEnvConfig, loadName, loadQueue, saveName, saveQueue, type FamilyApi, type QueueStore } from './api';
import { LinkBriefingButton } from '../../../briefing/link/LinkBriefingButton';

export const FAMILY_PAGE_TITLE = 'AstroHEALTH — care at home';

const big = 'w-full min-h-[52px] rounded-xl text-white text-lg font-semibold disabled:opacity-50';
const chip = (on: boolean) => `min-h-[48px] px-3 rounded-xl border-2 text-base font-medium ${on ? 'border-teal-700 bg-teal-50 text-teal-900' : 'border-gray-300 bg-white text-gray-800'}`;
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const dayTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Lagos' });
const ago = (iso: string, now: Date) => {
  const m = Math.max(0, Math.round((now.getTime() - Date.parse(iso)) / 60_000));
  return m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ${m % 60} min ago`;
};
const newId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

/** What the task's button opens: the fields to fill in. */
const DONE_LABEL: Partial<Record<FamilyTaskDoc['kind'], string>> = {
  vitals: 'Enter readings', fluids: 'Add to the chart', medicine: 'Record this dose',
  feeding: 'Record a meal or feed', reposition: 'Record a turn', continence: 'Record a nappy change',
};

/** "When was it done": now, or so many minutes earlier. */
const EARLIER = [0, 15, 30, 60, 120, 240];

function PinScreen({ message, busy, onSubmit }: { message?: string; busy: boolean; onSubmit: (pin: string) => void }) {
  const [pin, setPin] = useState('');
  const submit = (e: FormEvent) => { e.preventDefault(); if (/^\d{4}$/.test(pin)) { onSubmit(pin); setPin(''); } };
  return (
    <form onSubmit={submit} className="space-y-4" data-testid="hcf-pin">
      <h1 className="text-xl font-bold">{FAMILY_PAGE_TITLE}</h1>
      <p>Enter the 4-digit PIN the nurse or coordinator sent you.</p>
      {message && <p className="rounded-lg bg-amber-50 border border-amber-200 p-2">{message}</p>}
      <input value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code"
        aria-label="PIN" className="w-full text-center text-3xl tracking-[0.5em] rounded-xl border-2 border-gray-300 py-3" />
      <button type="submit" disabled={busy || pin.length !== 4} className={`${big} bg-teal-800`}>{busy ? 'Opening…' : 'Open'}</button>
    </form>
  );
}

type TickFormValue = { minutesAgo: number; name: string; position?: TurnSide; skin?: SkinCheck; output?: DiaperOutput; med?: MedOutcome; feeding?: FamilyTickDetails; note: string };

/** The prescription line a medicine task carries (its first step, "Give: ..."). */
const giveLine = (task: FamilyTaskDoc) => task.steps.find(s => s.startsWith('Give:'))?.replace(/^Give:\s*/, '').replace(/\.$/, '') ?? task.title.replace(/^Medicine: /, '');
type AgeGroup = FamilyLinkDocument['patient']['ageGroup'];

function TickForm({ task, ticks, onSave, onCancel, defaultName, ageGroup }: {
  task: FamilyTaskDoc; ticks: FamilyTick[]; defaultName: string; onCancel: () => void; ageGroup: AgeGroup;
  onSave: (p: TickFormValue) => void;
}) {
  const [feed, setFeed] = useState<FeedingForm>(newFeedingForm);
  const [vit, setVit] = useState<VitalsForm>({});
  const [fl, setFl] = useState<FluidForm>(newFluidForm);
  const [minutesAgo, setMinutesAgo] = useState(0);
  const [name, setName] = useState(defaultName);
  const [position, setPosition] = useState<TurnSide>(nextSide(ticks, task.id));
  const [skin, setSkin] = useState<SkinCheck>('ok');
  const [output, setOutput] = useState<DiaperOutput>('urine');
  const [med, setMed] = useState<MedOutcome>('given');
  const [note, setNote] = useState('');
  const turning = task.kind === 'reposition';
  const diaper = task.kind === 'continence';
  const feeding = task.kind === 'feeding';
  const vitals = task.kind === 'vitals';
  const fluids = task.kind === 'fluids';
  const medicine = task.kind === 'medicine';
  const extra = feeding ? feedingDetails(feed) : vitals ? vitalsDetails(task, vit) : fluids ? fluidDetails(fl) : undefined;
  const feedOk = !(feeding || vitals || fluids) || !!extra;
  return (
    <div className="space-y-3 rounded-xl border-2 border-teal-200 bg-teal-50/40 p-3" data-testid="hcf-form">
      {feeding && <FeedingFields value={feed} onChange={setFeed} />}
      {vitals && <VitalsFields task={task} value={vit} onChange={setVit} ageGroup={ageGroup} />}
      {fluids && <FluidFields value={fl} onChange={setFl} drains={drainNames(ticks)} />}
      {medicine && (
        <fieldset data-testid="hcf-med"><legend className="font-medium">This dose</legend>
          <p className="rounded-xl bg-white border-2 border-gray-200 p-3 text-base" data-testid="hcf-med-rx">{giveLine(task)}</p>
          <div className="grid grid-cols-1 gap-2 mt-2">{MED_OUTCOMES.map(o => <button key={o} type="button" className={chip(med === o)} aria-pressed={med === o} data-testid={`hcf-med-${o}`} onClick={() => setMed(o)}>{MED_OUTCOME_LABEL[o]}</button>)}</div>
          {med !== 'given' && <p className="mt-1 text-red-800 font-medium" data-testid="hcf-med-tell">Write why in the note below, and tell the nurse or coordinator today.</p>}
        </fieldset>
      )}
      {turning && (
        <fieldset><legend className="font-medium">Turned to</legend>
          <div className="grid grid-cols-3 gap-2 mt-1">{TURN_SIDES.map(s => <button key={s} type="button" className={chip(position === s)} aria-pressed={position === s} onClick={() => setPosition(s)}>{TURN_SIDE_LABEL[s]}</button>)}</div>
        </fieldset>
      )}
      {diaper && (
        <fieldset><legend className="font-medium">The diaper was</legend>
          <div className="grid grid-cols-2 gap-2 mt-1">{DIAPER_OUTPUTS.map(o => <button key={o} type="button" className={chip(output === o)} aria-pressed={output === o} onClick={() => setOutput(o)}>{DIAPER_OUTPUT_LABEL[o]}</button>)}</div>
        </fieldset>
      )}
      {(turning || diaper) && (
        <fieldset><legend className="font-medium">The skin</legend>
          <div className="grid grid-cols-2 gap-2 mt-1">
            <button type="button" className={chip(skin === 'ok')} aria-pressed={skin === 'ok'} onClick={() => setSkin('ok')}>Looks normal</button>
            <button type="button" className={chip(skin === 'red')} aria-pressed={skin === 'red'} onClick={() => setSkin('red')}>Red or broken</button>
          </div>
          {skin === 'red' && <p className="mt-1 text-red-800 font-medium">Tell the nurse or coordinator today, and keep the patient off that area.</p>}
        </fieldset>
      )}
      <label className="block"><span className="font-medium">When was it done?</span>
        <select className="w-full rounded-xl border-2 border-gray-300 p-3 text-base" value={minutesAgo} onChange={e => setMinutesAgo(Number(e.target.value))} aria-label="When was it done?">
          {EARLIER.map(m => <option key={m} value={m}>{m === 0 ? 'Just now' : m < 60 ? `${m} minutes ago` : `${m / 60} hour${m === 60 ? '' : 's'} ago`}</option>)}
        </select>
      </label>
      <label className="block"><span className="font-medium">Your name</span>
        <input className="w-full rounded-xl border-2 border-gray-300 p-3 text-base" value={name} maxLength={FAMILY_LIMITS.nameMax} onChange={e => setName(e.target.value)} aria-label="Your name" />
      </label>
      <label className="block"><span className="font-medium">Note (optional)</span>
        <textarea className="w-full rounded-xl border-2 border-gray-300 p-3 text-base" rows={2} value={note} maxLength={FAMILY_LIMITS.noteMax} onChange={e => setNote(e.target.value)} aria-label="Note" />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" className="min-h-[52px] rounded-xl border-2 border-gray-300 bg-white text-base" onClick={onCancel}>Cancel</button>
        <button type="button" className={`${big} bg-teal-800`} disabled={!name.trim() || !feedOk} data-testid="hcf-save"
          onClick={() => onSave({ minutesAgo, name: name.trim(), position: turning ? position : undefined, skin: turning || diaper ? skin : undefined, output: diaper ? output : undefined, med: medicine ? med : undefined, feeding: extra ?? undefined, note: note.trim() })}>Save</button>
      </div>
    </div>
  );
}

type Screen = { name: 'loading' } | { name: 'pin'; message?: string } | { name: 'invalid' } | { name: 'error'; message: string } | { name: 'tasks' };

export default function FamilyApp({ api: apiIn, storage, pathname, clock }: { api?: FamilyApi; storage?: QueueStore | null; pathname?: string; clock?: () => Date } = {}) {
  const api = useMemo(() => apiIn ?? createFamilyApi(familyEnvConfig()), [apiIn]);
  const store = storage === undefined ? (typeof window !== 'undefined' ? window.localStorage : null) : storage;
  const now = useCallback(() => (clock ? clock() : new Date()), [clock]);
  const token = homeCareFamilyTokenFromPath(pathname ?? (typeof window !== 'undefined' ? window.location.pathname : ''));
  const [screen, setScreen] = useState<Screen>({ name: 'loading' });
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<FamilyLinkDocument | null>(null);
  const [ticks, setTicks] = useState<FamilyTick[]>([]);
  const [queue, setQueue] = useState<FamilyTickPayload[]>(() => (token ? loadQueue(store, token) : []));
  const [form, setForm] = useState<string | null>(null);
  const [steps, setSteps] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [, setTick] = useState(0);
  const pinRef = useRef<string | null>(null);
  const sending = useRef(false);
  const defaultName = loadName(store);

  // Refresh "x min ago" and "overdue" every minute.
  useEffect(() => { const t = setInterval(() => setTick(x => x + 1), 60_000); return () => clearInterval(t); }, []);

  const refusal = (r: { error: string; attempts_left?: number; locked_until?: string }) => {
    if (r.error === 'invalid') setScreen({ name: 'invalid' });
    else if (r.error === 'locked') setScreen({ name: 'pin', message: `Too many wrong PINs. Locked until ${r.locked_until ? time(r.locked_until) : 'later'}.` });
    else if (r.error === 'wrong_pin') setScreen({ name: 'pin', message: `That PIN is not right. ${r.attempts_left ?? 0} tries left.` });
    else setScreen({ name: 'pin' });
  };

  /** Send what is waiting on the phone, oldest first. */
  const flush = useCallback(async (q: FamilyTickPayload[]) => {
    if (!token || !pinRef.current || sending.current || !q.length) return;
    sending.current = true;
    let left = [...q];
    try {
      for (const p of q) {
        let r;
        try { r = await api.tick(token, pinRef.current, p); } catch { setNote('No connection: entries are kept on this phone and sent when you have signal.'); break; }
        if (r.ok) { left = left.filter(x => x.clientTickId !== p.clientTickId); continue; }
        if (r.error === 'bad_payload') { left = left.filter(x => x.clientTickId !== p.clientTickId); setNote(FAMILY_PROBLEM_TEXT[r.detail ?? ''] ?? 'An entry could not be saved.'); continue; }
        if (r.error === 'limit') { setNote('Too many entries today. Tell the coordinator.'); break; }
        refusal(r); break;
      }
    } finally {
      sending.current = false;
      setQueue(left); saveQueue(store, token, left);
    }
    if (left.length < q.length) {
      const again = await api.open(token, pinRef.current ?? '').catch(() => null);
      if (again?.ok) setTicks(again.ticks);
    }
  }, [api, store, token]);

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

  const open = async (pin: string) => {
    if (!token) return;
    setBusy(true);
    try {
      const r = await api.open(token, pin);
      if (!r.ok) { refusal(r); return; }
      pinRef.current = pin;
      setDoc(r.snapshot.document); setTicks(r.ticks); setScreen({ name: 'tasks' });
      void flush(loadQueue(store, token));
    } catch (e) { setScreen({ name: 'pin', message: e instanceof Error ? e.message : 'Could not open.' }); } finally { setBusy(false); }
  };

  const save = (task: FamilyTaskDoc, f: TickFormValue) => {
    if (!token || !doc) return;
    const t = now();
    const details: FamilyTickDetails = { ...(f.position ? { position: f.position } : {}), ...(f.skin ? { skin: f.skin } : {}), ...(f.output ? { output: f.output } : {}), ...(f.med ? { med: f.med } : {}), ...(f.feeding ?? {}) };
    const p: FamilyTickPayload = {
      v: 1, kind: 'family_tick', clientTickId: newId(), taskId: task.id,
      doneAt: new Date(t.getTime() - f.minutesAgo * 60_000).toISOString(), deviceSubmittedAt: t.toISOString(), doneBy: f.name,
      ...(Object.keys(details).length ? { details } : {}), ...(f.note ? { note: f.note } : {}),
    };
    const problem = familyTickProblem(p, doc);
    if (problem) { setNote(FAMILY_PROBLEM_TEXT[problem] ?? 'Check the entry.'); return; }
    saveName(store, f.name);
    // Shown at once; the server copy replaces it after sending.
    setTicks(ts => [{ id: p.clientTickId, client_tick_id: p.clientTickId, task_id: task.id, task_kind: task.kind, done_at: p.doneAt, done_by_name: f.name, details, note: f.note || null }, ...ts]);
    const q = [...queue, p];
    setQueue(q); saveQueue(store, token, q); setForm(null); setNote(null);
    void flush(q);
  };

  if (screen.name === 'loading') return <main className="p-4 max-w-lg mx-auto"><p>Loading…</p></main>;
  if (screen.name === 'invalid') return (
    <main className="p-4 max-w-lg mx-auto space-y-2" data-testid="hcf-invalid"><h1 className="text-xl font-bold">{FAMILY_PAGE_TITLE}</h1>
      <p>This link is no longer valid. Ask the home-care coordinator for a new one.</p></main>
  );
  if (screen.name === 'error') return <main className="p-4 max-w-lg mx-auto"><h1 className="text-xl font-bold">{FAMILY_PAGE_TITLE}</h1><p className="mt-2">{screen.message}</p></main>;
  if (screen.name === 'pin' || !doc) return <main className="p-4 max-w-lg mx-auto"><PinScreen message={screen.name === 'pin' ? screen.message : undefined} busy={busy} onSubmit={pin => void open(pin)} /></main>;

  const n = now();
  const red = redSkin(ticks, n);
  const turnTask = doc.tasks.find(t => t.kind === 'reposition');
  const chart = turnTask ? turningChart(turnTask, ticks, n) : [];
  const feedTask = doc.tasks.find(t => t.kind === 'feeding');
  const meds = doc.tasks.some(t => t.kind === 'medicine') ? medicineChart(ticks, n, id => doc.tasks.find(t => t.id === id)?.title) : null;
  return (
    <main className="p-4 max-w-lg mx-auto space-y-4 pb-16" data-testid="hcf-tasks">
      <header>
        <h1 className="text-xl font-bold">Care for {doc.patient.firstName}</h1>
        <p className="text-sm text-gray-600">{doc.practice.name}. Tick each task when it is done.</p>
      </header>
      <LinkBriefingButton kind="family" token={token ?? ''} pin={() => pinRef.current ?? ''} />
      {queue.length > 0 && (
        <div className="rounded-xl bg-amber-50 border border-amber-300 p-3 flex items-center justify-between gap-2" data-testid="hcf-queue">
          <span>{queue.length} entr{queue.length === 1 ? 'y' : 'ies'} not sent yet (kept on this phone).</span>
          <button type="button" className="min-h-[44px] px-3 rounded-xl border-2 border-amber-400 bg-white" onClick={() => void flush(queue)}>Send now</button>
        </div>
      )}
      {note && <p className="rounded-xl bg-amber-50 border border-amber-300 p-3" data-testid="hcf-note">{note}</p>}
      {red.length > 0 && <p className="rounded-xl bg-red-50 border-2 border-red-300 p-3 text-red-900 font-medium" data-testid="hcf-red">Red or broken skin was recorded today. Tell the nurse or coordinator if you have not already.</p>}

      {doc.tasks.map(task => {
        const st = dueState(task, ticks, n);
        return (
          <section key={task.id} className={`rounded-2xl border-2 p-3 space-y-2 ${st.overdue ? 'border-red-300' : 'border-gray-200'}`} data-testid={`hcf-task-${task.kind}`}>
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{task.title}</h2>
                <p className="text-sm text-gray-600">{task.frequencyLabel}</p>
              </div>
              {st.overdue && <span className="rounded-full bg-red-100 text-red-800 px-2 py-1 text-sm font-semibold" data-testid="hcf-overdue">Overdue</span>}
            </div>
            <p className="text-sm" data-testid="hcf-last">
              {st.lastAt ? <>Last done {dayTime(st.lastAt)} ({ago(st.lastAt, n)}).</> : 'Not done yet on this link.'}
              {st.dueAt && st.lastAt && <> Next due {time(st.dueAt)}{st.overdue ? ` (${Math.floor(st.lateMinutes / 60)} h ${st.lateMinutes % 60} min late)` : ''}.</>}
              {task.kind === 'reposition' && <> Next side: <b>{TURN_SIDE_LABEL[nextSide(ticks, task.id)]}</b>.</>}
            </p>
            {form === task.id
              ? <TickForm task={task} ticks={ticks} defaultName={defaultName} ageGroup={doc.patient.ageGroup} onCancel={() => setForm(null)} onSave={f => save(task, f)} />
              : <button type="button" className={`${big} bg-teal-800`} data-testid="hcf-done" onClick={() => setForm(task.id)}>{DONE_LABEL[task.kind] ?? 'Done'}</button>}
            <button type="button" className="underline text-sm" onClick={() => setSteps(steps === task.id ? null : task.id)}>{steps === task.id ? 'Hide how to do it' : 'How to do it'}</button>
            {steps === task.id && <ol className="list-decimal pl-5 space-y-1">{task.steps.map(s => <li key={s}>{s}</li>)}</ol>}
          </section>
        );
      })}

      {turnTask && (
        <section className="rounded-2xl border-2 border-gray-200 p-3" data-testid="hcf-chart">
          <h2 className="text-lg font-semibold">Turning chart: last 24 hours</h2>
          {chart.length === 0 ? <p className="text-gray-600">No turns recorded yet.</p> : (
            <table className="w-full text-sm mt-1">
              <thead><tr className="text-left text-gray-600"><th>Time</th><th>Side</th><th>Skin</th><th>By</th></tr></thead>
              <tbody>{chart.map(r => (
                <tr key={r.at + r.by} className={r.longGap ? 'bg-red-50' : ''}>
                  <td>{time(r.at)}{r.longGap ? <span className="block text-xs text-red-800">{r.gapHours} h since the last turn</span> : null}</td>
                  <td>{r.position ? TURN_SIDE_LABEL[r.position] : '—'}</td>
                  <td className={r.skin === 'red' ? 'text-red-800 font-medium' : ''}>{r.skin === 'red' ? 'Red' : r.skin === 'ok' ? 'Normal' : '—'}</td>
                  <td>{r.by}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>
      )}

      {feedTask && <FeedingChart task={feedTask} ticks={ticks} now={n} />}
      {doc.tasks.some(t => t.kind === 'vitals') && <VitalsChart ticks={ticks} now={n} ageGroup={doc.patient.ageGroup} />}
      {doc.tasks.some(t => t.kind === 'fluids') && <IoChart ticks={ticks} now={n} />}
      {meds && (
        <section className="rounded-2xl border-2 border-gray-200 p-3" data-testid="hcf-med-chart">
          <h2 className="text-lg font-semibold">Medicines: last 24 hours</h2>
          {meds.length === 0 ? <p className="text-gray-600">No doses recorded yet.</p> : (
            <table className="w-full text-sm mt-1">
              <thead><tr className="text-left text-gray-600"><th>Time</th><th>Medicine</th><th>Dose</th><th>By</th></tr></thead>
              <tbody>{meds.map(r => (
                <tr key={r.at + r.taskId + r.by} className={r.outcome !== 'given' ? 'bg-red-50' : ''}>
                  <td>{time(r.at)}</td>
                  <td>{r.title}{r.note ? <span className="block text-xs text-gray-600">{r.note}</span> : null}</td>
                  <td className={r.outcome !== 'given' ? 'text-red-800 font-medium' : ''}>{MED_OUTCOME_LABEL[r.outcome]}</td>
                  <td>{r.by}</td>
                </tr>
              ))}</tbody>
            </table>
          )}
        </section>
      )}

      {doc.warningSigns.length > 0 && (
        <section className="rounded-2xl border-2 border-red-200 p-3 space-y-1">
          <h2 className="text-lg font-semibold">Warning signs: what to do</h2>
          <ul className="list-disc pl-5">{doc.warningSigns.map(w => <li key={w.sign}><b>{w.sign}</b>{w.action ? `: ${w.action}` : ''}</li>)}</ul>
        </section>
      )}
      <section className="grid grid-cols-1 gap-2">
        {doc.coordinator.phone && <a className={`${big} bg-teal-800 flex items-center justify-center`} href={`tel:${doc.coordinator.phone}`}>Call {doc.coordinator.name || 'the coordinator'}</a>}
        <a className={`${big} bg-red-700 flex items-center justify-center`} href={`tel:${doc.emergencyNumber}`}>Emergency: {doc.emergencyNumber}</a>
      </section>
    </main>
  );
}
