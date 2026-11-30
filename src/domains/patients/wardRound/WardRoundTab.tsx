/**
 * The Ward round tab: one screen for today's review of an admitted patient —
 * admission details (hospital, ward/bed, day of admission, post-op day),
 * today's vitals with a mini trend, each active problem with a quick status /
 * response and note, results since the last round (flags and inline trends),
 * today's photos, what is still pending, risk flags, and today's plan and
 * tasks. "Save ward round" writes it all in one transaction.
 */
import React, { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import toast from 'react-hot-toast';
import { Line, LineChart, ResponsiveContainer, YAxis } from 'recharts';
import { BedDouble, Camera, Plus, Trash2 } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, useActionStatus } from '../../../components/motion';
import type { Admission, Investigation, Patient, Surgery, VitalSigns } from '../../../types';
import { PROGRESS_RESPONSES, type ClinicalPlanItem, type ClinicalProblem, type ProblemProgressEntry, type ProblemStatus, type ProgressResponse } from '../../clinical/clerking/records';
import { PROGRESS_STATUSES, STATUS_FOR_RESPONSE } from '../../clinical/clerking/problemTracking';
import { AddPhotoSheet } from '../../photos/components/PhotoCapture';
import type { TimelinePhoto } from '../patientTimeline';
import { allSeries, buildSeries, resultsSince } from '../../results/series';
import { interpretSeries, WOUND_WORDS } from '../../results/interpret';
import { flagOfResult, type Sex } from '../../results/labPanels';
import { RecommendationList, TrendGrid } from '../../results/components/ResultsInsights';
import { admissionHeader, lastRoundAt, sameDay, type ProblemReviewInput } from './wardRoundPlan';
import { saveWardRound } from './wardRoundService';
import { ProblemTrends, useConditionHistory } from '../../clinical/components/clerking/ConditionTrends';
import { recentComplicationFlags } from '../../dashboard/todayAgenda';
import { dayKeyOf } from '../../appointments/timetable';
import WardRoundSubstancePanel from '../../substance-use/components/WardRoundSubstancePanel';
import WardRoundMdtPanel from '../../mdt/components/WardRoundMdtPanel';
import RiskTrendPanel from '../../riskScores/components/RiskTrendPanel';
import AdverseEventsPanel from '../../riskScores/components/AdverseEventsPanel';
import FluidWardRoundPanel from '../../fluids/components/FluidWardRoundPanel';
import WardSharePanel from '../../ward-share/components/WardSharePanel';
import ReactionBanner from '../../medications/components/ReactionBanner';

const words = (s?: string) => (s || '').replace(/_/g, ' ');
const fmtDT = (d: Date | string | number) => new Date(d).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

interface Props {
  patient: Patient;
  admissions: Admission[];
  surgeries: Surgery[];
  vitals: VitalSigns[];
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
  investigations: Investigation[];
  progress: ProblemProgressEntry[];
  photos: TimelinePhoto[];
}

const Spark: React.FC<{ label: string; data: { t: number; v: number }[]; unit: string; latest?: number }> = ({ label, data, unit, latest }) => (
  <div className="rounded-lg border border-gray-200 px-2 py-1.5">
    <p className="text-[10px] text-gray-500">{label}</p>
    <p className="text-sm font-semibold text-gray-900">{latest != null && Number.isFinite(latest) ? `${latest} ${unit}` : '—'}</p>
    {data.length > 1 && (
      <div className="h-8" aria-hidden="true">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
            <YAxis hide domain={['auto', 'auto']} />
            <Line type="monotone" dataKey="v" stroke="#475569" strokeWidth={1.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    )}
  </div>
);

export const WardRoundTab: React.FC<Props> = ({ patient, admissions, surgeries, vitals, problems, planItems, investigations, progress, photos }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const now = new Date();
  const sex: Sex = patient.gender === 'male' || patient.gender === 'female' ? patient.gender : 'unspecified';
  const admission = admissions.find(a => a.status === 'active')
    ?? [...admissions].sort((a, b) => new Date(b.admissionDate).getTime() - new Date(a.admissionDate).getTime())[0];
  const header = admission ? admissionHeader(admission, surgeries, now) : null;
  const hospitalId = admission?.hospitalId || patient.hospitalId || patient.registeredHospitalId;
  const hospital = useLiveQuery(() => (hospitalId ? db.hospitals.get(hospitalId) : undefined), [hospitalId]);

  const active = problems.filter(p => ['active', 'improving', 'worsening'].includes(p.status));
  const [reviews, setReviews] = useState<Record<string, ProblemReviewInput>>({});
  const [plan, setPlan] = useState('');
  const [tasks, setTasks] = useState<string[]>([]);
  const [task, setTask] = useState('');
  const [roundPhotoIds, setRoundPhotoIds] = useState<string[]>([]);
  const [addingPhoto, setAddingPhoto] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const setReview = (id: string, patch: Partial<ProblemReviewInput>) => setReviews(r => ({ ...r, [id]: { ...r[id], ...patch, problemId: id } }));

  // Vitals: newest first, the last ten for the mini trend.
  const vs = useMemo(() => [...vitals].sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime()), [vitals]);
  const latestV = vs[0];
  const spark = (f: (v: VitalSigns) => number | undefined) => vs.slice(0, 10).reverse()
    .map(v => ({ t: new Date(v.recordedAt).getTime(), v: Number(f(v)) })).filter(x => Number.isFinite(x.v) && x.v > 0);

  // Results since the last round (or the last 24 h when there was none).
  const last = lastRoundAt(progress);
  const since = last ?? now.getTime() - 24 * 3600_000;
  const fresh = useMemo(() => resultsSince(investigations, since), [investigations, since]);
  const series = useMemo(() => allSeries(buildSeries(investigations, { sex })), [investigations, sex]);
  const freshKeys = useMemo(() => {
    const ids = new Set(fresh.map(f => f.investigation.id));
    return new Set(series.filter(s => s.points.some(p => ids.has(p.investigationId))).map(s => s.key));
  }, [fresh, series]);
  const woundPatient = problems.some(p => WOUND_WORDS.test(p.label));
  const recs = useMemo(() => interpretSeries(series, { woundPatient }).recommendations.filter(r => r.keys.some(k => freshKeys.has(k)) || r.severity === 'critical'), [series, woundPatient, freshKeys]);

  const todaysPhotos = photos.filter(p => sameDay(new Date(p.takenAt), now));
  const pendingItems = planItems.filter(i => i.status === 'pending' || i.status === 'in_progress');
  const pendingInv = investigations.filter(i => ['requested', 'sample_collected', 'processing'].includes(i.status));

  const risks: string[] = [];
  for (const p of active.filter(p => p.dangerous)) risks.push(`Can't-miss: ${p.label}`);
  const allergies = (patient.allergies ?? []).filter(Boolean);
  if (allergies.length) risks.push(`Allergies: ${allergies.join(', ')}`);
  if (admission?.severity === 'severe' || admission?.severity === 'critical') risks.push(`Admitted as ${admission.severity}`);
  const ra = admission?.riskAssessments as Record<string, unknown> | undefined;
  const riskWord = (v: unknown) => {
    if (!v || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    const level = o.riskLevel ?? o.riskCategory ?? o.risk ?? o.category;
    const score = o.totalScore ?? o.score;
    return [level && String(level), score != null && `score ${score}`].filter(Boolean).join(', ') || 'assessed';
  };
  if (ra?.dvtCaprini) risks.push(`VTE (Caprini): ${riskWord(ra.dvtCaprini)}`);
  if (ra?.pressureSore) risks.push(`Pressure injury: ${riskWord(ra.pressureSore)}`);
  if (ra?.nutritional) risks.push(`Nutrition: ${riskWord(ra.nutritional)}`);
  // Anticipated-complication red flags from the last two days' follow-ups (with the template's action).
  for (const e of recentComplicationFlags(progress, problems, dayKeyOf(now)!)) risks.push(`${e.complication!.name}${e.complication!.action ? ` — ${e.complication!.action}` : ''}`);
  const conditionHistory = useConditionHistory(patient.id);

  const rounds = useMemo(() => {
    const m = new Map<string, ProblemProgressEntry[]>();
    for (const e of progress) if (e.roundId) m.set(e.roundId, [...(m.get(e.roundId) ?? []), e]);
    return [...m.values()].sort((a, b) => b[0].at.localeCompare(a[0].at)).slice(0, 3);
  }, [progress]);
  const problemLabel = new Map(problems.map(p => [p.id, p.label]));

  const save = async () => {
    if (!user) { toast.error('Sign in to save the ward round'); return; }
    setError(null);
    fx.start();
    try {
      const pending = task.trim() ? [...tasks, task.trim()] : tasks;
      const out = await saveWardRound({
        patientId: patient.id, hospitalId, at: new Date().toISOString(),
        problems: Object.values(reviews), plan, tasks: pending, photoIds: roundPhotoIds,
      }, {
        patient, wardName: admission?.wardName, bedNumber: admission?.bedNumber, admissionId: admission?.id, diagnosis: admission?.admissionDiagnosis,
      }, user);
      fx.done();
      toast.success(out.wardRound ? `Ward round saved, and added to today's ${out.wardRound.wardName || 'ward'} round` : 'Ward round saved');
      setReviews({}); setPlan(''); setTasks([]); setTask(''); setRoundPhotoIds([]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save');
      fx.error();
    }
  };

  const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
  const card = 'rounded-xl border border-gray-200 p-3 space-y-2';
  const h = 'text-sm font-semibold text-gray-900';

  return (
    <div className="p-3 sm:p-4 space-y-3" data-testid="ward-round-tab">
      <section className={`${card} bg-emerald-50 border-emerald-200`} aria-label="Admission">
        {header ? (
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-emerald-900 flex items-center gap-1.5"><BedDouble size={16} aria-hidden="true" />
                {hospital?.name || 'Hospital'} · {header.ward || 'ward'}{header.bed ? ` · Bed ${header.bed}` : ''}
              </p>
              {header.diagnosis && <p className="text-sm text-emerald-800">{header.diagnosis}</p>}
              {admission?.status !== 'active' && <p className="text-xs text-emerald-700">Not currently admitted (last admission shown)</p>}
            </div>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {header.dayOfAdmission != null && admission?.status === 'active' && <span className="px-2 py-0.5 rounded-full bg-white border border-emerald-300 text-emerald-900">Day {header.dayOfAdmission} of admission</span>}
              {header.postOpDay != null && <span className="px-2 py-0.5 rounded-full bg-white border border-purple-300 text-purple-900">POD {header.postOpDay}{header.procedure ? ` · ${header.procedure}` : ''}</span>}
            </div>
          </div>
        ) : <p className="text-sm text-emerald-900">No admission recorded. The review is saved on the patient's record.</p>}
      </section>

      {/* Shared ward round: share a link when the owner cannot see the patient; approve what comes back. */}
      <WardSharePanel patient={patient} admission={admission?.status === 'active' ? admission : null} problems={problems} />

      <section className={card} aria-label="Vitals">
        <h4 className={h}>Vitals {latestV && <span className="font-normal text-xs text-gray-500">· latest {fmtDT(latestV.recordedAt)}{sameDay(new Date(latestV.recordedAt), now) ? '' : ' (not today)'}</span>}</h4>
        {latestV ? (
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            <Spark label="Temp" unit="°C" latest={latestV.temperature} data={spark(v => v.temperature)} />
            <Spark label="Pulse" unit="/min" latest={latestV.pulse} data={spark(v => v.pulse)} />
            <Spark label="BP (systolic)" unit={latestV.bloodPressureDiastolic ? `/${latestV.bloodPressureDiastolic}` : 'mmHg'} latest={latestV.bloodPressureSystolic} data={spark(v => v.bloodPressureSystolic)} />
            <Spark label="Resp rate" unit="/min" latest={latestV.respiratoryRate} data={spark(v => v.respiratoryRate)} />
            <Spark label="SpO₂" unit="%" latest={latestV.oxygenSaturation} data={spark(v => v.oxygenSaturation)} />
          </div>
        ) : <p className="text-xs text-gray-500">No vitals recorded.</p>}
      </section>

      {/* Fluid balance: the last chart day, today so far, and whether the patient is getting enough. */}
      <FluidWardRoundPanel patientId={patient.id} />

      <WardRoundSubstancePanel patientId={patient.id} />

      <WardRoundMdtPanel patientId={patient.id} />

      {/* Caprini / Braden: last value, trend, what is due, quick re-score; side effects and reactions. */}
      <RiskTrendPanel patient={patient} mode="ward_round" />
      <AdverseEventsPanel patient={patient} mode="ward_round" />

      <section className={card} aria-label="Problems">
        <h4 className={h}>Active problems <span className="font-normal text-xs text-gray-500">· today's status and response</span></h4>
        {active.length === 0 && <p className="text-xs text-gray-500">No active tracked problems. Today's plan below is still saved.</p>}
        <ul className="divide-y divide-gray-100">
          {active.map(p => {
            const r = reviews[p.id] ?? { problemId: p.id };
            return (
              <li key={p.id} className="py-2 space-y-1.5">
                <p className="text-sm font-medium text-gray-900">{p.dangerous && <span className="text-red-600" title="Can't-miss diagnosis">⚠ </span>}{p.label} <span className="text-[11px] font-normal text-gray-500 capitalize">· {words(p.status)}</span></p>
                <div className="grid grid-cols-2 gap-2">
                  <select aria-label={`${p.label} response`} className={field} value={r.response ?? ''}
                    onChange={e => { const v = e.target.value as ProgressResponse | ''; setReview(p.id, { response: v, status: v && STATUS_FOR_RESPONSE[v] ? STATUS_FOR_RESPONSE[v] : r.status }); }}>
                    <option value="">Response today…</option>
                    {PROGRESS_RESPONSES.map(x => <option key={x} value={x}>{words(x)}</option>)}
                  </select>
                  <select aria-label={`${p.label} status`} className={field} value={r.status ?? ''} onChange={e => setReview(p.id, { status: e.target.value as ProblemStatus | '' })}>
                    <option value="">Status: no change</option>
                    {PROGRESS_STATUSES.map(x => <option key={x} value={x}>{words(x)}</option>)}
                  </select>
                </div>
                <input aria-label={`${p.label} note`} className={field} placeholder="Note for today" value={r.note ?? ''} onChange={e => setReview(p.id, { note: e.target.value })} />
                <ProblemTrends problem={p} history={conditionHistory} compact />
              </li>
            );
          })}
        </ul>
      </section>

      <section className={card} aria-label="New results">
        <h4 className={h}>New results <span className="font-normal text-xs text-gray-500">· since {last ? `the last round (${fmtDT(last)})` : 'the last 24 h'}</span></h4>
        {fresh.length === 0 ? <p className="text-xs text-gray-500">None.</p> : (
          <ul className="space-y-1 text-sm">
            {fresh.map(f => (
              <li key={f.investigation.id}>
                <span className="font-medium">{f.investigation.typeName || f.investigation.name || String(f.investigation.type)}</span>
                <span className="text-xs text-gray-500"> · {fmtDT(f.at)} · {f.count} result{f.count === 1 ? '' : 's'}</span>
                {f.abnormal.length > 0 && (
                  <span className="block text-xs">
                    {f.abnormal.map((r, i) => { const fl = flagOfResult(r); return (
                      <span key={i} className={`mr-2 ${fl?.startsWith('critical') ? 'text-red-700 font-semibold' : 'text-amber-800'}`}>{r.parameter || r.parameterName} {String(r.value)}{r.unit ? ` ${r.unit}` : ''} ({fl ? words(fl) : 'abnormal'})</span>
                    ); })}
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        {recs.length > 0 && <RecommendationList recs={recs} />}
        {freshKeys.size > 0 && <TrendGrid series={series.filter(s => freshKeys.has(s.key))} compact />}
      </section>

      <section className={card} aria-label="Photos today">
        <div className="flex items-center justify-between gap-2">
          <h4 className={h}>Photos today</h4>
          <button type="button" onClick={() => setAddingPhoto(true)} className="px-2.5 py-1 text-xs rounded border border-sky-600 text-sky-700 inline-flex items-center gap-1"><Camera size={14} /> Add photo</button>
        </div>
        {todaysPhotos.length === 0 ? <p className="text-xs text-gray-500">None taken today.</p> : (
          <div className="flex flex-wrap gap-2">
            {todaysPhotos.map(p => <img key={p.id} src={p.thumbDataUrl} alt={p.caption || 'Photo'} className="h-16 w-16 rounded-lg object-cover border" />)}
          </div>
        )}
      </section>

      {(pendingItems.length > 0 || pendingInv.length > 0) && (
        <section className={card} aria-label="Pending">
          <h4 className={h}>Pending</h4>
          <ul className="text-sm space-y-0.5">
            {pendingInv.map(i => <li key={i.id}><span className="text-[10px] uppercase text-gray-400 mr-1">Awaiting result</span>{i.typeName || i.name || String(i.type)} <span className="text-xs text-gray-500">· {words(i.status)}</span></li>)}
            {pendingItems.map(i => <li key={i.id}><span className="text-[10px] uppercase text-gray-400 mr-1">{i.kind === 'investigation' ? 'Inv' : 'Tx'}</span>{i.text}{i.problemId && problemLabel.get(i.problemId) ? <span className="text-xs text-gray-500"> · {problemLabel.get(i.problemId)}</span> : null}</li>)}
          </ul>
        </section>
      )}

      <ReactionBanner patient={patient} />

      {risks.length > 0 && (
        <section className={`${card} border-red-200 bg-red-50/50`} aria-label="Risk flags">
          <h4 className={h}>Risk flags</h4>
          <ul className="text-sm text-red-900 list-disc pl-5">{risks.map(r => <li key={r}>{r}</li>)}</ul>
        </section>
      )}

      <section className={card} aria-label="Today's plan">
        <h4 className={h}>Today's plan</h4>
        <textarea rows={3} className={field} value={plan} onChange={e => setPlan(e.target.value)} placeholder="e.g. Continue dressings; mobilise; review graft on day 5" aria-label="Today's plan" />
        <ul className="space-y-1">
          {tasks.map((t, i) => (
            <li key={i} className="flex items-center gap-2 text-sm">
              <span className="flex-1">• {t}</span>
              <button type="button" aria-label="Remove task" onClick={() => setTasks(ts => ts.filter((_, j) => j !== i))} className="p-1 text-gray-400 hover:text-red-600"><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
        <div className="flex gap-2">
          <input className={field} value={task} onChange={e => setTask(e.target.value)} placeholder="Add a task (e.g. Repeat E/U/Cr tomorrow)" aria-label="New task"
            onKeyDown={e => { if (e.key === 'Enter' && task.trim()) { e.preventDefault(); setTasks(ts => [...ts, task.trim()]); setTask(''); } }} />
          <button type="button" disabled={!task.trim()} onClick={() => { setTasks(ts => [...ts, task.trim()]); setTask(''); }} className="px-3 rounded-lg border text-sm disabled:opacity-40" aria-label="Add task"><Plus size={16} /></button>
        </div>
      </section>

      {error && <p className="text-xs text-red-700">{error}</p>}
      <div className="flex justify-end">
        <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={save} className="px-4 py-2 text-sm rounded-lg bg-sky-700 text-white">Save ward round</AsyncButton>
      </div>

      {rounds.length > 0 && (
        <section className={card} aria-label="Earlier ward rounds">
          <h4 className={h}>Earlier ward rounds</h4>
          <ul className="space-y-2 text-xs text-gray-700">
            {rounds.map(list => (
              <li key={list[0].roundId}>
                <p className="text-gray-500">{fmtDT(list[0].at)}{list[0].authorName ? ` · ${list[0].authorName}` : ''}</p>
                {list.map(e => (
                  <p key={e.id}>{e.problemId ? `${problemLabel.get(e.problemId) || 'Problem'}: ${[e.response && words(e.response), e.status && `→ ${words(e.status)}`, e.note].filter(Boolean).join(', ')}` : e.note}</p>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}

      {addingPhoto && (
        <AddPhotoSheet patientId={patient.id} hospitalId={hospitalId} problems={problems} onClose={() => setAddingPhoto(false)}
          onSaved={rows => setRoundPhotoIds(ids => [...ids, ...rows.map(r => r.id)])} />
      )}
    </div>
  );
};

export default WardRoundTab;
