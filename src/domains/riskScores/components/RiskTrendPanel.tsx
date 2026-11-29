/**
 * Caprini and Braden for one patient: the last value, the change, a small
 * trend chart, what is due (inpatients), and — on the ward round — a quick
 * re-score saved as a 'ward_round' assessment. The patient page shows it
 * without the re-score (Results tab).
 */
import React, { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Line, LineChart, ResponsiveContainer, Tooltip, YAxis } from 'recharts';
import type { Patient } from '../../../types';
import { useAuth } from '../../../contexts/AuthContext';
import { patientContext } from '../../clinical/services/clerkingService';
import { useRiskContext } from './useRiskContext';
import { changeOf, dayKeyOfDate, reassessmentDue, seriesOf, type RiskPoint } from '../riskAssessments';
import {
  BRADEN_KEYS, BRADEN_LABEL, BRADEN_MAX, BRADEN_OPTION_LABELS, bandLabel, CAPRINI_ITEMS, scoreBradenScores, scoreCapriniTicks,
  type BradenScores, type CapriniTicks,
} from '../scoring';
import { pressurePlanLines, vtePlanLines } from '../planLines';
import { saveRiskAssessment } from '../service';
import { RISK_CONTEXT_LABEL, RISK_SHORT, type RiskScoreType } from '../records';
import { contraindicationsOf } from '../clerkingRisk';

const fmt = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

const Trend: React.FC<{ type: RiskScoreType; series: RiskPoint[] }> = ({ type, series }) => {
  const last = series[series.length - 1];
  const change = changeOf(series);
  return (
    <div className="rounded-lg border border-gray-200 px-2 py-1.5 min-w-0" data-testid={`risk-trend-${type}`}>
      <p className="text-[10px] text-gray-500">{type === 'caprini' ? 'Caprini VTE risk' : 'Braden pressure injury'}</p>
      {last ? (
        <>
          <p className="text-sm font-semibold text-gray-900">{last.score} <span className="font-normal text-xs">{bandLabel(type, last.band)}</span></p>
          <p className="text-[10px] text-gray-500">{fmt(last.at)}{last.context ? ` · ${(RISK_CONTEXT_LABEL as Record<string, string>)[last.context] ?? last.context}` : ''}</p>
          {change && <p className={`text-[10px] ${change.direction === 'worse' ? 'text-red-700' : change.direction === 'better' ? 'text-green-700' : 'text-gray-500'}`}>{change.text}</p>}
        </>
      ) : <p className="text-xs text-gray-500">Not assessed</p>}
      {series.length > 1 && (
        <div className="h-10" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={series.map(p => ({ t: fmt(p.at), v: p.score }))} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
              <YAxis hide domain={type === 'braden' ? [6, 23] : [0, 'auto']} />
              <Tooltip formatter={(v: number) => [v, RISK_SHORT[type]]} labelFormatter={l => String(l)} />
              <Line type="monotone" dataKey="v" stroke={type === 'braden' ? '#0f766e' : '#7c3aed'} strokeWidth={1.5} dot={{ r: 2 }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

interface Props { patient: Patient; mode: 'ward_round' | 'patient' }

export const RiskTrendPanel: React.FC<Props> = ({ patient, mode }) => {
  const { user } = useAuth();
  const risk = useRiskContext(patient.id);
  const ctx = useMemo(() => patientContext(patient), [patient]);
  const caprini = useMemo(() => seriesOf(risk.records, 'caprini'), [risk.records]);
  const braden = useMemo(() => seriesOf(risk.records, 'braden'), [risk.records]);
  const today = dayKeyOfDate(new Date());
  const due = useMemo(() => reassessmentDue({ records: risk.records, admission: risk.activeAdmission, surgeries: risk.surgeries, today, ageYears: ctx.ageYears })
    .filter(d => d.dueDay <= today), [risk.records, risk.activeAdmission, risk.surgeries, today, ctx.ageYears]);

  const [open, setOpen] = useState<RiskScoreType | null>(null);
  const [ticks, setTicks] = useState<CapriniTicks>({});
  const [scores, setScores] = useState<BradenScores>({});
  const [busy, setBusy] = useState(false);
  const start = (type: RiskScoreType) => {
    const last = type === 'caprini' ? caprini[caprini.length - 1] : braden[braden.length - 1];
    if (type === 'caprini') setTicks(Object.fromEntries(Object.entries(last?.inputs ?? {}).filter(([, v]) => v === true)) as CapriniTicks);
    else setScores(Object.fromEntries(BRADEN_KEYS.map(k => [k, Number(last?.inputs?.[k]) || undefined])) as BradenScores);
    setOpen(type);
  };
  const capScore = open === 'caprini' ? scoreCapriniTicks(ctx.ageYears, ticks) : null;
  const brScore = open === 'braden' ? scoreBradenScores(scores) : null;

  const save = async () => {
    if (!open) return;
    const plan = open === 'caprini'
      ? capScore && vtePlanLines({ score: capScore.score, band: capScore.band, ageYears: ctx.ageYears, c: contraindicationsOf({ rs: { caprini: { ticks } }, ageYears: ctx.ageYears, allergies: patient.allergies, reactions: risk.reactions }) })
      : brScore && pressurePlanLines({ score: brScore.score, band: brScore.band, scores, ageYears: ctx.ageYears });
    const score = open === 'caprini' ? capScore : brScore;
    if (!score || !plan) { toast.error(open === 'caprini' ? 'Age is needed for the Caprini score' : 'Score all six Braden subscales'); return; }
    setBusy(true);
    const row = await saveRiskAssessment({
      type: open, score: score.score, patientId: patient.id, hospitalId: risk.activeAdmission?.hospitalId || patient.hospitalId,
      context: 'ward_round', admissionId: risk.activeAdmission?.id, at: new Date().toISOString(),
      inputs: open === 'caprini' ? { ...Object.fromEntries(Object.entries(ticks).filter(([, v]) => v)), ...(ctx.ageYears != null ? { ageYears: ctx.ageYears } : {}) } as Record<string, number | boolean> : scores as Record<string, number>,
      recommendations: plan.map(l => l.text),
    }, user);
    setBusy(false);
    if (row) { toast.success(`${RISK_SHORT[open]} ${row.score} saved`); setOpen(null); } else toast.error('Could not save');
  };

  return (
    <section className="rounded-xl border border-gray-200 bg-white p-3 space-y-2" aria-label="Risk assessments">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-gray-800">Risk assessments <span className="font-normal text-xs text-gray-500">· Caprini and Braden over time</span></h4>
        {mode === 'ward_round' && (
          <div className="flex gap-1.5">
            <button type="button" onClick={() => start('braden')} className="px-2 py-1 text-xs rounded-lg border border-teal-600 text-teal-700">Re-score Braden</button>
            <button type="button" onClick={() => start('caprini')} className="px-2 py-1 text-xs rounded-lg border border-violet-600 text-violet-700">Re-score Caprini</button>
          </div>
        )}
      </div>
      {due.length > 0 && (
        <ul className="text-xs text-amber-900 bg-amber-50 rounded-lg px-2 py-1.5 space-y-0.5">
          {due.map(d => <li key={`${d.type}:${d.reason}:${d.surgeryId ?? ''}`}>⏰ <strong>{d.title}</strong>{d.dueDay < today ? ' (overdue)' : ''} — {d.why}</li>)}
        </ul>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Trend type="caprini" series={caprini} />
        <Trend type="braden" series={braden} />
      </div>
      {open === 'braden' && (
        <div className="rounded-lg border border-teal-200 p-2 space-y-2">
          <div className="grid sm:grid-cols-3 gap-2">
            {BRADEN_KEYS.map(k => (
              <label key={k} className="text-xs text-gray-700">{BRADEN_LABEL[k]}
                <select className="mt-0.5 w-full rounded border border-gray-300 px-1.5 py-1 text-xs" value={scores[k] ?? ''}
                  onChange={e => setScores(s => ({ ...s, [k]: e.target.value ? Number(e.target.value) : undefined }))}>
                  <option value="">—</option>
                  {Array.from({ length: BRADEN_MAX[k] }, (_, i) => i + 1).map(v => <option key={v} value={v}>{v} · {BRADEN_OPTION_LABELS[k][v - 1]}</option>)}
                </select>
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>{brScore ? <strong>Braden {brScore.score} — {bandLabel('braden', brScore.band)}</strong> : 'Score all six'}</span>
            <span className="flex gap-2"><button type="button" onClick={() => setOpen(null)} className="px-2 py-1 rounded border">Cancel</button>
              <button type="button" disabled={busy || !brScore} onClick={save} className="px-3 py-1 rounded bg-teal-700 text-white disabled:opacity-50">Save Braden</button></span>
          </div>
        </div>
      )}
      {open === 'caprini' && (
        <div className="rounded-lg border border-violet-200 p-2 space-y-2">
          <div className="grid sm:grid-cols-2 gap-x-3 gap-y-0.5 max-h-48 overflow-auto">
            {CAPRINI_ITEMS.map(it => (
              <label key={it.key} className="flex items-start gap-1.5 text-xs text-gray-700">
                <input type="checkbox" checked={!!ticks[it.key]} onChange={e => setTicks(t => ({ ...t, [it.key]: e.target.checked }))} />
                <span>{it.label} <span className="text-gray-400">+{it.points}</span></span>
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between text-xs">
            <span>{capScore ? <strong>Caprini {capScore.score} — {bandLabel('caprini', capScore.band)}</strong> : 'Age needed'} <span className="text-gray-500">(age {ctx.ageYears ?? '?'} counted)</span></span>
            <span className="flex gap-2"><button type="button" onClick={() => setOpen(null)} className="px-2 py-1 rounded border">Cancel</button>
              <button type="button" disabled={busy || !capScore} onClick={save} className="px-3 py-1 rounded bg-violet-700 text-white disabled:opacity-50">Save Caprini</button></span>
          </div>
        </div>
      )}
    </section>
  );
};

export default RiskTrendPanel;
