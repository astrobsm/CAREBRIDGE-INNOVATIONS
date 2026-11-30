/**
 * "Is the patient getting enough?" — the requirement with its working,
 * intake against what was due by now, urine output per kg per hour, the net
 * balance and the verdicts. Used on the Fluids tab and (compact) on the ward
 * round.
 */
import React from 'react';
import { Link } from 'react-router-dom';
import type { FluidPicture } from '../summary';
import { clock, fmtMl, fmtNet } from '../chart';
import type { Tone } from '../status';

const TONE: Record<Tone, string> = {
  ok: 'bg-green-50 text-green-800 border-green-200',
  info: 'bg-gray-50 text-gray-700 border-gray-200',
  warn: 'bg-amber-50 text-amber-900 border-amber-300',
  alert: 'bg-red-50 text-red-800 border-red-300',
};

const BASIS: Record<string, string> = {
  adult: 'Adult maintenance (NICE CG174)',
  adult_restricted: 'Adult maintenance, lower range (NICE CG174)',
  child: 'Child maintenance (Holliday–Segar, NICE NG29)',
  burns: 'Burns resuscitation, first 24 h (ATLS)',
  doctor: "Doctor's figure",
};

export const FluidStatusCard: React.FC<{
  picture: FluidPicture;
  patientId: string;
  compact?: boolean;
  onSetTarget?: () => void;
}> = ({ picture, patientId, compact, onSetTarget }) => {
  const { requirement: r, status: s } = picture;
  const pct = s.fractionOfExpected != null ? Math.round(s.fractionOfExpected * 100) : null;
  const whole = r.burn ? r.burn.total24hMl : r.targetMlPerDay;
  const bar = s.expectedMl != null && whole ? Math.min(100, (s.intakeForTargetMl / whole) * 100) : null;
  const due = s.expectedMl != null && whole ? Math.min(100, (s.expectedMl / whole) * 100) : null;

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-3" aria-label="Fluid status" data-testid="fluid-status">
      <div className="flex flex-wrap gap-1.5" aria-live="polite">
        {s.verdicts.map(v => (
          <span key={v.code} className={`px-2.5 py-1 rounded-full border text-sm font-medium ${TONE[v.tone]}`} data-testid={`fluid-verdict-${v.code}`}>{v.text}</span>
        ))}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
        <div className="rounded-lg bg-sky-50 p-2">
          <p className="text-xs text-sky-800">{r.burn ? 'Target, first 24 h' : 'Daily target'}</p>
          <p className="text-lg font-semibold text-sky-950">{r.targetMlPerDay != null ? fmtMl(r.targetMlPerDay) : '—'}</p>
          {r.range && r.range.low !== r.range.high && r.basis !== 'doctor' && <p className="text-[11px] text-sky-800">range {fmtMl(r.range.low)}–{fmtMl(r.range.high)}</p>}
        </div>
        <div className="rounded-lg bg-gray-50 p-2">
          <p className="text-xs text-gray-600">{r.burn ? 'In since the burn' : 'In since 08:00'}</p>
          <p className="text-lg font-semibold text-gray-900">{fmtMl(s.intakeForTargetMl)}</p>
          {s.expectedMl != null && <p className="text-[11px] text-gray-600">due by now {fmtMl(s.expectedMl)}{pct != null ? ` · ${pct}%` : ''}</p>}
        </div>
        <div className="rounded-lg bg-gray-50 p-2">
          <p className="text-xs text-gray-600">Urine, last {Math.max(0, Math.round(s.urine.hours))} h</p>
          <p className="text-lg font-semibold text-gray-900">{s.urine.mlPerKgPerHour != null ? `${s.urine.mlPerKgPerHour.toFixed(1)}` : '—'} <span className="text-xs font-normal">mL/kg/h</span></p>
          <p className="text-[11px] text-gray-600">{fmtMl(s.urine.ml)} · target ≥ {s.urine.target}</p>
        </div>
        <div className="rounded-lg bg-gray-50 p-2">
          <p className="text-xs text-gray-600">Net since 08:00</p>
          <p className={`text-lg font-semibold ${s.netMl > 0 ? 'text-sky-900' : 'text-gray-900'}`}>{fmtNet(s.netMl)}</p>
          <p className="text-[11px] text-gray-600">in {fmtMl(s.intakeMl)} · out {fmtMl(s.outputMl)}</p>
        </div>
      </div>

      {bar != null && due != null && (
        <div>
          <div className="relative h-3 rounded-full bg-gray-100 overflow-hidden" role="img" aria-label={`Intake ${Math.round(bar)}% of the target; ${Math.round(due)}% was due by now`}>
            <div className={`absolute inset-y-0 left-0 ${pct != null && pct < 80 ? 'bg-amber-500' : pct != null && pct > 120 ? 'bg-orange-500' : 'bg-sky-600'}`} style={{ width: `${bar}%` }} />
            <div className="absolute inset-y-0 w-0.5 bg-gray-800" style={{ left: `${due}%` }} />
          </div>
          <p className="mt-1 text-[11px] text-gray-500">Bar: intake so far of the {r.burn ? '24-hour' : 'daily'} target. Line: what was due by {clock(new Date())}{s.remainingMl != null && s.remainingBy ? ` · ${fmtMl(s.remainingMl)} still to give by ${r.burn ? clock(s.remainingBy) : '08:00'}` : ''}.</p>
        </div>
      )}

      {r.status === 'no_weight' && r.basis !== 'doctor' && (
        <p className="text-sm text-amber-900 bg-amber-50 rounded-lg px-3 py-2">
          Record a weight to calculate the requirement. <Link className="font-medium underline" to={`/patients/${encodeURIComponent(patientId)}/vitals`}>Record vitals</Link>
        </p>
      )}

      {!compact && (r.working.length > 0 || r.notes.length > 0) && (
        <details className="text-sm" open={r.basis === 'burns'}>
          <summary className="cursor-pointer text-gray-700 font-medium">How the target was worked out{r.basis ? ` · ${BASIS[r.basis]}` : ''}</summary>
          <ul className="mt-1 space-y-0.5 text-gray-700 list-disc pl-5">
            {r.working.map((w, i) => <li key={i}>{w}</li>)}
          </ul>
          {picture.facts.weightKg != null && <p className="mt-1 text-xs text-gray-500">Weight {picture.facts.weightKg} kg{picture.facts.weightAt ? ` (recorded ${new Date(picture.facts.weightAt).toLocaleDateString('en-GB')})` : ''}{picture.facts.ageYears != null ? ` · age ${picture.facts.ageYears}` : ''}.</p>}
          {r.notes.length > 0 && <ul className="mt-1 space-y-0.5 text-xs text-amber-900">{r.notes.map((n, i) => <li key={i}>• {n}</li>)}</ul>}
        </details>
      )}
      {!compact && onSetTarget && (
        <button type="button" onClick={onSetTarget} className="text-sm text-sky-700 font-medium" data-testid="fluid-set-target">
          {r.basis === 'doctor' ? 'Change the doctor’s target' : 'Set a target or restriction (doctor)'}
        </button>
      )}
    </section>
  );
};

export default FluidStatusCard;
