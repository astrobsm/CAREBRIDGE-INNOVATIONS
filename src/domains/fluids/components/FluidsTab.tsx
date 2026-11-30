/**
 * The patient hub's Fluids tab: status, + Intake / + Output, running bags,
 * the 24-hour chart by hour and shift, a 7-day trend, and earlier days.
 */
import React, { useMemo, useState } from 'react';
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useAuth } from '../../../contexts/AuthContext';
import type { FluidBalanceEntry } from '../types';
import { isLive } from '../types';
import { buildChartDay, clock, cumulativeTotals, earlierChartDays, fmtMl, fmtNet, runningVolume, trend, type ChartDay } from '../chart';
import { characteristicsText, entryLabel, IV_FLUIDS, labelOf } from '../vocab';
import { postOpFluidContext } from '../summary';
import { useFluidPicture } from '../useFluidPicture';
import { mayDecideFluids } from '../service';
import FluidStatusCard from './FluidStatusCard';
import { EnteredInErrorSheet, FinishInfusionSheet, FluidEntrySheet, FluidTargetSheet } from './FluidSheets';

const ml0 = (v: number) => (v ? Math.round(v).toLocaleString('en-GB') : '');

const EntryLine: React.FC<{ e: FluidBalanceEntry; onError?: (e: FluidBalanceEntry) => void }> = ({ e, onError }) => {
  const err = !isLive(e);
  const vol = e.infusionStatus === 'running' ? `${e.bagVolumeMl} mL bag at ${e.rateMlPerHour} mL/h (running)` : e.volumeMl != null ? `${e.estimated ? '~' : ''}${fmtMl(e.volumeMl)}` : '';
  const span = e.infusionStatus && e.infusionStatus !== 'running' && e.startedAt ? `${clock(e.startedAt)}–${clock(e.at)} ${e.infusionStatus === 'stopped' ? '(stopped)' : ''}` : clock(e.infusionStatus ? (e.startedAt ?? e.at) : e.at);
  const ch = characteristicsText(e);
  return (
    <li className={`flex items-start justify-between gap-2 py-1 ${err ? 'opacity-60' : ''}`}>
      <span className={`min-w-0 text-xs ${err ? 'line-through' : ''}`}>
        <span className={e.direction === 'in' ? 'text-sky-800' : 'text-amber-800'}>{e.direction === 'in' ? '↓ In' : '↑ Out'}</span>{' '}
        {span} · {entryLabel(e)} · <strong>{vol}</strong>{ch ? ` · ${ch}` : ''}{e.recordedByName ? ` · ${e.recordedByName}` : ''}
        {err && <span className="no-underline"> — entered in error: {e.enteredInErrorReason}</span>}
      </span>
      {!err && onError && <button type="button" onClick={() => onError(e)} className="flex-none text-[11px] text-gray-500 underline">Error?</button>}
    </li>
  );
};

const ChartDayTable: React.FC<{ day: ChartDay; all: FluidBalanceEntry[]; onError: (e: FluidBalanceEntry) => void }> = ({ day, all, onError }) => {
  const [showEmpty, setShowEmpty] = useState(false);
  const errors = all.filter(e => !isLive(e) && e.direction !== 'target' && new Date(e.at) >= day.start && new Date(e.at) < day.end);
  const rows = day.hours.filter(h => showEmpty || h.inMl || h.outMl || h.entries.length);
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-xs text-gray-500 text-left"><th className="py-1 pr-2 font-medium">Shift</th><th className="py-1 px-2 font-medium text-right">In</th><th className="py-1 px-2 font-medium text-right">Out</th><th className="py-1 px-2 font-medium text-right">Urine</th><th className="py-1 pl-2 font-medium text-right">Net</th></tr></thead>
          <tbody>
            {day.shifts.map(s => (
              <tr key={s.shift} className="border-t border-gray-100">
                <td className="py-1.5 pr-2">{s.label}</td>
                <td className="py-1.5 px-2 text-right">{fmtMl(s.totals.inMl)}</td>
                <td className="py-1.5 px-2 text-right">{fmtMl(s.totals.outMl)}</td>
                <td className="py-1.5 px-2 text-right">{fmtMl(s.totals.urineMl)}</td>
                <td className="py-1.5 pl-2 text-right font-medium">{fmtNet(s.totals.netMl)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-gray-300 font-semibold">
              <td className="py-1.5 pr-2">24 h{day.current ? ' (so far)' : ''}</td>
              <td className="py-1.5 px-2 text-right">{fmtMl(day.totals.inMl)}</td>
              <td className="py-1.5 px-2 text-right">{fmtMl(day.totals.outMl)}</td>
              <td className="py-1.5 px-2 text-right">{fmtMl(day.totals.urineMl)}</td>
              <td className="py-1.5 pl-2 text-right">{fmtNet(day.totals.netMl)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-testid="fluid-hour-table">
          <thead><tr className="text-xs text-gray-500 text-left"><th className="py-1 pr-2 font-medium">Hour</th><th className="py-1 px-2 font-medium text-right">In</th><th className="py-1 px-2 font-medium text-right">Out</th><th className="py-1 pl-2 font-medium text-right">Running net</th></tr></thead>
          <tbody>
            {rows.map(h => (
              <React.Fragment key={h.from.toISOString()}>
                <tr className="border-t border-gray-100">
                  <td className="py-1 pr-2 whitespace-nowrap">{clock(h.from)}</td>
                  <td className="py-1 px-2 text-right text-sky-800">{ml0(h.inMl)}</td>
                  <td className="py-1 px-2 text-right text-amber-800">{ml0(h.outMl)}</td>
                  <td className="py-1 pl-2 text-right">{fmtNet(h.runningNetMl)}</td>
                </tr>
                {h.entries.length > 0 && (
                  <tr><td colSpan={4} className="pb-1"><ul className="pl-2">{h.entries.map(e => <EntryLine key={e.id} e={e} onError={onError} />)}</ul></td></tr>
                )}
              </React.Fragment>
            ))}
            {rows.length === 0 && <tr><td colSpan={4} className="py-3 text-center text-xs text-gray-500">Nothing charted.</td></tr>}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => setShowEmpty(v => !v)} className="text-xs text-sky-700">{showEmpty ? 'Hide empty hours' : 'Show all 24 hours'}</button>
      {errors.length > 0 && (
        <details className="text-xs"><summary className="cursor-pointer text-gray-500">{errors.length} entered in error</summary>
          <ul className="pl-2">{errors.map(e => <EntryLine key={e.id} e={e} />)}</ul></details>
      )}
    </div>
  );
};

export const FluidsTab: React.FC<{ patientId: string }> = ({ patientId }) => {
  const { user } = useAuth();
  const { picture, data, now, activeAdmission, patient } = useFluidPicture(patientId);
  const [entry, setEntry] = useState<'in' | 'out' | null>(null);
  const [finish, setFinish] = useState<{ e: FluidBalanceEntry; how: 'completed' | 'stopped' } | null>(null);
  const [errorOf, setErrorOf] = useState<FluidBalanceEntry | null>(null);
  const [targetOpen, setTargetOpen] = useState(false);
  const entries = useMemo(() => data?.entries ?? [], [data]);
  const ctx = { patientId, hospitalId: activeAdmission?.hospitalId || patient?.hospitalId || patient?.registeredHospitalId, admissionId: activeAdmission?.id };
  const doctor = mayDecideFluids(user);

  const week = useMemo(() => trend(entries, now, 7), [entries, now]);
  const earlier = useMemo(() => earlierChartDays(entries, now), [entries, now]);
  const cumulative = useMemo(() => (activeAdmission ? cumulativeTotals(entries, now, activeAdmission.admissionDate as unknown as string) : null), [entries, now, activeAdmission]);
  const drainNames = useMemo(() => [...new Set(entries.filter(e => e.category === 'drain' && e.site).map(e => e.site!))], [entries]);
  const postOp = useMemo(() => (picture ? postOpFluidContext(data?.postOp ?? [], picture.today.start, picture.today.end) : null), [data, picture]);

  if (!picture) return <p className="px-4 py-6 text-sm text-gray-500 text-center">Loading the fluid chart…</p>;

  return (
    <div className="p-3 sm:p-4 space-y-4" data-testid="fluids-tab">
      {!activeAdmission && <p className="text-xs text-gray-500">Not currently admitted. The chart is kept on the patient's record.</p>}

      <FluidStatusCard picture={picture} patientId={patientId} onSetTarget={doctor ? () => setTargetOpen(true) : undefined} />

      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setEntry('in')} className="btn btn-primary justify-center py-3.5 text-base" data-testid="fluid-add-in">+ Intake</button>
        <button type="button" onClick={() => setEntry('out')} className="btn justify-center py-3.5 text-base bg-amber-600 hover:bg-amber-700 text-white" data-testid="fluid-add-out">+ Output</button>
      </div>

      {picture.running.length > 0 && (
        <section className="rounded-xl border border-sky-200 bg-sky-50/50 p-3 space-y-2" aria-label="Running infusions">
          <h4 className="text-sm font-semibold text-sky-950">Running infusions</h4>
          {picture.running.map(e => {
            const given = runningVolume(e, now);
            const pct = e.bagVolumeMl ? Math.min(100, (given / e.bagVolumeMl) * 100) : 0;
            return (
              <div key={e.id} className="rounded-lg bg-white border border-sky-100 p-2 space-y-1.5">
                <p className="text-sm"><strong>{labelOf(IV_FLUIDS, e.fluidType)}</strong> · {e.bagVolumeMl} mL at {e.rateMlPerHour} mL/h · started {clock(e.startedAt ?? e.at)}</p>
                <div className="h-2 rounded-full bg-sky-100 overflow-hidden"><div className="h-full bg-sky-600" style={{ width: `${pct}%` }} /></div>
                <p className="text-xs text-gray-600">About {fmtMl(given)} in so far (counted by the rate){pct >= 100 ? ' — the bag should have finished' : ''}.</p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setFinish({ e, how: 'completed' })} className="btn btn-primary text-sm flex-1 justify-center">Finish</button>
                  <button type="button" onClick={() => setFinish({ e, how: 'stopped' })} className="btn btn-secondary text-sm flex-1 justify-center">Stop</button>
                </div>
              </div>
            );
          })}
        </section>
      )}

      <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Today's chart">
        <h4 className="text-sm font-semibold text-gray-900">Chart day {picture.today.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} 08:00 – 08:00</h4>
        <ChartDayTable day={picture.today} all={entries} onError={setErrorOf} />
        {cumulative && <p className="text-xs text-gray-600">This admission so far: in {fmtMl(cumulative.inMl)}, out {fmtMl(cumulative.outMl)}, net {fmtNet(cumulative.netMl)}.</p>}
        {postOp && postOp.count > 0 && (
          <p className="text-xs text-gray-600 bg-gray-50 rounded-lg px-2 py-1.5" data-testid="fluid-postop-context">
            Also written on {postOp.count} post-op observation{postOp.count === 1 ? '' : 's'} today (not added to this chart): oral {fmtMl(postOp.oralMl)}, IV {fmtMl(postOp.ivMl)}, urine {fmtMl(postOp.urineMl)}, drains {fmtMl(postOp.drainMl)}. Chart them here for the balance.
          </p>
        )}
      </section>

      <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Seven-day trend">
        <h4 className="text-sm font-semibold text-gray-900">Last 7 days <span className="font-normal text-xs text-gray-500">· per chart day; today so far</span></h4>
        <div className="h-48">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={week} margin={{ top: 4, right: 4, bottom: 0, left: -12 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="label" tick={{ fontSize: 10 }} />
              <YAxis tick={{ fontSize: 10 }} />
              <Tooltip formatter={(v: number, n: string) => [`${v.toLocaleString('en-GB')} mL`, n]} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="inMl" name="In" fill="#0284c7" isAnimationActive={false} />
              <Bar dataKey="outMl" name="Out" fill="#d97706" isAnimationActive={false} />
              <Line type="monotone" dataKey="urineMl" name="Urine" stroke="#ca8a04" strokeWidth={1.5} dot={{ r: 2 }} isAnimationActive={false} />
              <Line type="monotone" dataKey="netMl" name="Net" stroke="#111827" strokeWidth={1.5} dot={{ r: 2 }} isAnimationActive={false} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      {earlier.length > 0 && (
        <section className="rounded-xl border border-gray-200 p-3 space-y-2" aria-label="Earlier days">
          <h4 className="text-sm font-semibold text-gray-900">Earlier days</h4>
          {earlier.slice(0, 30).map(d => {
            const day = buildChartDay(entries, d, now);
            return (
              <details key={day.key} className="rounded-lg border border-gray-100 px-2 py-1.5">
                <summary className="cursor-pointer text-sm">
                  {day.start.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} · in {fmtMl(day.totals.inMl)} · out {fmtMl(day.totals.outMl)} · net {fmtNet(day.totals.netMl)}
                </summary>
                <div className="pt-2"><ChartDayTable day={day} all={entries} onError={setErrorOf} /></div>
              </details>
            );
          })}
        </section>
      )}

      <FluidEntrySheet open={entry !== null} direction={entry ?? 'in'} onClose={() => setEntry(null)} drainNames={drainNames} {...ctx} />
      <FinishInfusionSheet entry={finish?.e ?? null} how={finish?.how ?? 'completed'} now={now} onClose={() => setFinish(null)} />
      <EnteredInErrorSheet entry={errorOf} onClose={() => setErrorOf(null)} />
      {doctor && (
        <FluidTargetSheet open={targetOpen} onClose={() => setTargetOpen(false)} current={picture.target}
          calculatedMl={picture.requirement.basis === 'doctor' ? picture.requirement.calculatedMlPerDay ?? null : picture.requirement.targetMlPerDay} {...ctx} />
      )}
    </div>
  );
};

export default FluidsTab;
