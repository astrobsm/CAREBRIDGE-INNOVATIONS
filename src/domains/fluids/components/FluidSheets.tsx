/**
 * The fluid chart's forms, each in a Sheet (a bottom sheet on the phone):
 * add intake / output, start a bag, finish or stop it, a doctor's target,
 * and "entered in error".
 */
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { X } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { useAuth } from '../../../contexts/AuthContext';
import type { FluidBalanceEntry, FluidCategory, FluidCharacteristics, TargetKind } from '../types';
import {
  BAG_VOLUMES, INTAKE_CATEGORIES, IV_FLUIDS, OUTPUT_CATEGORIES, QUICK_VOLUMES, categoryDef, entryLabel, labelOf, type Option,
} from '../vocab';
import { clock, fmtMl, runningVolume } from '../chart';
import { enteredInError, finishInfusion, recordFluidEntry, setFluidTarget, startInfusion } from '../service';

const field = 'mt-1 w-full rounded-lg border border-gray-300 px-3 py-2.5 text-base sm:text-sm';
const lbl = 'block text-sm font-medium text-gray-700';
const pad = (n: number) => String(n).padStart(2, '0');
/** "2026-11-30T14:05" for a datetime-local input, in local time. */
export const toLocalInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fromLocalInput = (s: string) => new Date(s).toISOString();

interface Ctx { patientId: string; hospitalId?: string; admissionId?: string }

const Header: React.FC<{ id: string; title: string; sub?: string; onClose: () => void }> = ({ id, title, sub, onClose }) => (
  <div className="flex items-start justify-between gap-3 px-4 pt-2 sm:pt-4 pb-2">
    <div className="min-w-0">
      <h2 id={id} className="text-lg font-semibold text-gray-900">{title}</h2>
      {sub && <p className="text-sm text-gray-500">{sub}</p>}
    </div>
    <button type="button" onClick={onClose} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
  </div>
);

const Select: React.FC<{ label: string; value: string; options: Option[]; onChange: (v: string) => void; blank?: string; testId?: string }> = ({ label, value, options, onChange, blank = '—', testId }) => (
  <label className={lbl}>{label}
    <select className={field} value={value} onChange={e => onChange(e.target.value)} data-testid={testId}>
      <option value="">{blank}</option>
      {options.map(o => <option key={o.id} value={o.id}>{o.label}</option>)}
    </select>
  </label>
);

const VolumePicker: React.FC<{ value: string; onChange: (v: string) => void; quick?: readonly number[]; label?: string }> = ({ value, onChange, quick = QUICK_VOLUMES, label = 'Volume (mL)' }) => (
  <div>
    <span className={lbl}>{label}</span>
    <div className="mt-1 grid grid-cols-3 sm:grid-cols-6 gap-1.5">
      {quick.map(v => (
        <button key={v} type="button" onClick={() => onChange(String(v))}
          className={`py-2.5 rounded-lg border text-sm font-medium ${value === String(v) ? 'bg-sky-600 border-sky-600 text-white' : 'border-gray-300 text-gray-800 hover:bg-gray-50'}`}>{v}</button>
      ))}
    </div>
    <input type="number" inputMode="numeric" min={0} max={20000} className={field} placeholder="Or type the volume" value={value} onChange={e => onChange(e.target.value)} aria-label={label} />
  </div>
);

// ── Intake / output ────────────────────────────────────────────────────────

export const FluidEntrySheet: React.FC<Ctx & { open: boolean; direction: 'in' | 'out'; onClose: () => void; drainNames?: string[] }> = ({ open, direction, onClose, drainNames = [], ...ctx }) => {
  const { user } = useAuth();
  const cats = direction === 'in' ? INTAKE_CATEGORIES : OUTPUT_CATEGORIES;
  const [category, setCategory] = useState<FluidCategory>(cats[0].id);
  const [fluidType, setFluidType] = useState('');
  const [other, setOther] = useState('');
  const [route, setRoute] = useState('');
  const [site, setSite] = useState('');
  const [volume, setVolume] = useState('');
  const [at, setAt] = useState(toLocalInput(new Date()));
  const [ch, setCh] = useState<FluidCharacteristics>({});
  const [asBag, setAsBag] = useState(false);
  const [bag, setBag] = useState('500');
  const [rate, setRate] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCategory(cats[0].id); setFluidType(''); setOther(''); setRoute(''); setSite(''); setVolume('');
    setAt(toLocalInput(new Date())); setCh({}); setAsBag(direction === 'in'); setBag('500'); setRate('');
  }, [open, direction]); // eslint-disable-line react-hooks/exhaustive-deps

  const def = categoryDef(category)!;
  const bagMode = direction === 'in' && category === 'iv_fluid' && asBag;
  const typeValue = fluidType === 'other' ? other.trim() || 'other' : fluidType;

  const save = async () => {
    if (!user) { toast.error('Sign in first'); return; }
    setBusy(true);
    try {
      if (bagMode) {
        await startInfusion({ ...ctx, fluidType: typeValue, bagVolumeMl: Number(bag), rateMlPerHour: Number(rate), startedAt: fromLocalInput(at) }, user);
        toast.success('Infusion started');
      } else {
        const v = Number(volume);
        if (volume.trim() === '' || !Number.isFinite(v)) throw new Error('Enter the volume.');
        await recordFluidEntry({
          ...ctx, direction, category, fluidType: typeValue || undefined, route: route || undefined, site: site || undefined,
          volumeMl: v, estimated: def.estimated || undefined, at: fromLocalInput(at), characteristics: ch,
        }, user);
        toast.success(`${direction === 'in' ? 'Intake' : 'Output'} saved: ${fmtMl(v)}`);
      }
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save');
    } finally { setBusy(false); }
  };

  const f = def.characteristics;
  return (
    <Sheet open={open} onClose={onClose} labelledBy="fluid-entry-title" className="sm:max-w-lg">
      <Header id="fluid-entry-title" title={direction === 'in' ? 'Add intake' : 'Add output'} onClose={onClose} />
      <div className="px-4 pb-4 space-y-3 overflow-y-auto">
        <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="What">
          {cats.map(c => (
            <button key={c.id} type="button" role="radio" aria-checked={category === c.id}
              onClick={() => { setCategory(c.id); setFluidType(''); setRoute(''); setSite(''); setCh({}); }}
              className={`px-3 py-2 rounded-full border text-sm ${category === c.id ? 'bg-sky-600 border-sky-600 text-white' : 'border-gray-300 text-gray-700'}`}>{c.label}</button>
          ))}
        </div>

        {def.types && <Select label={def.typesLabel ?? 'Type'} value={fluidType} options={def.types} onChange={setFluidType} testId="fluid-type" />}
        {fluidType === 'other' && <label className={lbl}>Which?<input className={field} value={other} onChange={e => setOther(e.target.value)} maxLength={80} /></label>}
        {def.routes && <Select label="How" value={route} options={def.routes} onChange={setRoute} />}
        {def.named && (
          <label className={lbl}>{category === 'drain' ? 'Which drain' : 'Site'}
            <input className={field} list="fluid-drain-names" value={site} onChange={e => setSite(e.target.value)} maxLength={80} placeholder={category === 'drain' ? 'e.g. Right thigh drain' : 'e.g. Left leg burn'} />
            <datalist id="fluid-drain-names">{drainNames.map(n => <option key={n} value={n} />)}</datalist>
          </label>
        )}

        {direction === 'in' && category === 'iv_fluid' && (
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <input type="checkbox" checked={asBag} onChange={e => setAsBag(e.target.checked)} className="h-5 w-5" />
            Start a bag (counts as it runs; finish or stop it later)
          </label>
        )}

        {bagMode ? (
          <>
            <VolumePicker label="Bag volume (mL)" value={bag} onChange={setBag} quick={BAG_VOLUMES} />
            <label className={lbl}>Rate (mL/h)
              <input type="number" inputMode="decimal" min={1} max={2000} className={field} value={rate} onChange={e => setRate(e.target.value)} />
            </label>
            {Number(bag) > 0 && Number(rate) > 0 && <p className="text-xs text-gray-500">Runs about {(Number(bag) / Number(rate)).toFixed(1)} h.</p>}
          </>
        ) : (
          <VolumePicker value={volume} onChange={setVolume} label={def.estimated ? 'Volume (mL, estimated)' : 'Volume (mL)'} />
        )}

        <label className={lbl}>{bagMode ? 'Started at' : 'Time'}
          <input type="datetime-local" className={field} value={at} onChange={e => setAt(e.target.value)} max={toLocalInput(new Date(Date.now() + 5 * 60_000))} />
        </label>

        {f && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {f.colour && <Select label="Colour" value={ch.colour ?? ''} options={f.colour} onChange={v => setCh(c => ({ ...c, colour: v || undefined }))} testId="fluid-colour" />}
            {f.character && <Select label={category === 'urine' ? 'Seen in it' : 'Character'} value={ch.character ?? ''} options={f.character} onChange={v => setCh(c => ({ ...c, character: v || undefined }))} />}
            {f.odour && <Select label="Odour" value={ch.odour ?? ''} options={f.odour} onChange={v => setCh(c => ({ ...c, odour: v || undefined }))} />}
            {f.clots && (
              <label className="flex items-center gap-2 text-sm text-gray-700 sm:pt-6">
                <input type="checkbox" checked={!!ch.clots} onChange={e => setCh(c => ({ ...c, clots: e.target.checked }))} className="h-5 w-5" /> Clots
              </label>
            )}
          </div>
        )}
        {direction === 'out' && (
          <label className={lbl}>Notes<input className={field} value={ch.notes ?? ''} onChange={e => setCh(c => ({ ...c, notes: e.target.value }))} maxLength={200} /></label>
        )}

        <button type="button" disabled={busy} onClick={save} className="btn btn-primary w-full justify-center py-3 text-base" data-testid="fluid-save">
          {busy ? 'Saving…' : bagMode ? 'Start the bag' : 'Save'}
        </button>
      </div>
    </Sheet>
  );
};

// ── Finish / stop a running bag ────────────────────────────────────────────

export const FinishInfusionSheet: React.FC<{ entry: FluidBalanceEntry | null; how: 'completed' | 'stopped'; now: Date; onClose: () => void }> = ({ entry, how, now, onClose }) => {
  const [volume, setVolume] = useState('');
  const [at, setAt] = useState(toLocalInput(now));
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!entry) return;
    const sofar = Math.round(runningVolume(entry, new Date()));
    setVolume(String(how === 'completed' ? entry.bagVolumeMl ?? sofar : sofar));
    setAt(toLocalInput(new Date())); setNote('');
  }, [entry, how]);
  if (!entry) return null;
  const save = async () => {
    setBusy(true);
    try {
      await finishInfusion(entry.id, how, Number(volume), fromLocalInput(at), note);
      toast.success(how === 'completed' ? 'Infusion finished' : 'Infusion stopped');
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} labelledBy="fluid-finish-title" className="sm:max-w-md">
      <Header id="fluid-finish-title" title={how === 'completed' ? 'Finish the bag' : 'Stop the infusion'}
        sub={`${labelOf(IV_FLUIDS, entry.fluidType)} · ${entry.bagVolumeMl ?? '?'} mL at ${entry.rateMlPerHour} mL/h · started ${clock(entry.startedAt ?? entry.at)}`} onClose={onClose} />
      <div className="px-4 pb-4 space-y-3">
        <p className="text-sm text-gray-600">By the rate, about {fmtMl(runningVolume(entry, now))} has run in. Enter what was actually given.</p>
        <VolumePicker label="Volume given (mL)" value={volume} onChange={setVolume} quick={BAG_VOLUMES} />
        <label className={lbl}>Ended at<input type="datetime-local" className={field} value={at} onChange={e => setAt(e.target.value)} /></label>
        {how === 'stopped' && <label className={lbl}>Why stopped<input className={field} value={note} onChange={e => setNote(e.target.value)} maxLength={200} placeholder="e.g. tissued, doctor's order" /></label>}
        <button type="button" disabled={busy} onClick={save} className="btn btn-primary w-full justify-center py-3 text-base">{busy ? 'Saving…' : 'Save'}</button>
      </div>
    </Sheet>
  );
};

// ── A doctor's daily target ────────────────────────────────────────────────

export const FluidTargetSheet: React.FC<Ctx & { open: boolean; onClose: () => void; current: FluidBalanceEntry | null; calculatedMl: number | null }> = ({ open, onClose, current, calculatedMl, ...ctx }) => {
  const { user } = useAuth();
  const [kind, setKind] = useState<TargetKind>('target');
  const [ml, setMl] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setKind(current?.targetKind === 'restriction' ? 'restriction' : 'target');
    setMl(current?.targetMlPerDay ? String(current.targetMlPerDay) : calculatedMl ? String(calculatedMl) : '');
    setReason('');
  }, [open, current, calculatedMl]);
  const save = async (k: TargetKind) => {
    if (!user) return;
    setBusy(true);
    try {
      await setFluidTarget({ ...ctx, kind: k, mlPerDay: Number(ml), reason }, user);
      toast.success(k === 'cleared' ? 'Back to the calculated requirement' : 'Target saved');
      onClose();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Sheet open={open} onClose={onClose} labelledBy="fluid-target-title" className="sm:max-w-md">
      <Header id="fluid-target-title" title="Set the daily fluid target" sub={calculatedMl ? `Calculated: ${fmtMl(calculatedMl)}/day` : undefined} onClose={onClose} />
      <div className="px-4 pb-4 space-y-3">
        <div className="grid grid-cols-2 gap-2">
          {(['target', 'restriction'] as const).map(k => (
            <button key={k} type="button" onClick={() => setKind(k)} className={`py-2.5 rounded-lg border text-sm font-medium ${kind === k ? 'bg-sky-600 border-sky-600 text-white' : 'border-gray-300'}`}>
              {k === 'target' ? 'Daily target' : 'Fluid restriction'}
            </button>
          ))}
        </div>
        <label className={lbl}>mL per day<input type="number" inputMode="numeric" min={1} max={10000} className={field} value={ml} onChange={e => setMl(e.target.value)} /></label>
        <label className={lbl}>Reason<input className={field} value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="e.g. heart failure, SIADH, renal team advice" /></label>
        <button type="button" disabled={busy} onClick={() => save(kind)} className="btn btn-primary w-full justify-center py-3 text-base">{busy ? 'Saving…' : 'Save'}</button>
        {current && <button type="button" disabled={busy} onClick={() => save('cleared')} className="btn btn-secondary w-full justify-center">Remove — use the calculated requirement</button>}
      </div>
    </Sheet>
  );
};

// ── Entered in error ───────────────────────────────────────────────────────

export const EnteredInErrorSheet: React.FC<{ entry: FluidBalanceEntry | null; onClose: () => void }> = ({ entry, onClose }) => {
  const { user } = useAuth();
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => setReason(''), [entry]);
  const label = useMemo(() => (entry ? `${entryLabel(entry)} · ${entry.volumeMl != null ? fmtMl(entry.volumeMl) : 'running'} · ${clock(entry.at)}` : ''), [entry]);
  if (!entry) return null;
  const save = async () => {
    if (!user) return;
    setBusy(true);
    try { await enteredInError(entry.id, reason, user); toast.success('Marked entered in error'); onClose(); }
    catch (e) { toast.error(e instanceof Error ? e.message : 'Could not save'); } finally { setBusy(false); }
  };
  return (
    <Sheet open onClose={onClose} labelledBy="fluid-error-title" className="sm:max-w-md">
      <Header id="fluid-error-title" title="Entered in error" sub={label} onClose={onClose} />
      <div className="px-4 pb-4 space-y-3">
        <p className="text-sm text-gray-600">The entry stays on the record, crossed out, and is left out of every total.</p>
        <label className={lbl}>Reason<input className={field} value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="e.g. wrong patient, wrong volume" /></label>
        <button type="button" disabled={busy || !reason.trim()} onClick={save} className="btn btn-primary w-full justify-center py-3 text-base">{busy ? 'Saving…' : 'Mark entered in error'}</button>
      </div>
    </Sheet>
  );
};
