/**
 * Monitoring tab: withdrawal monitoring episodes, their serial observations,
 * doses given, red flags, next-due times and trend charts.
 *
 * Decision support only: the protocol threshold is shown, the dose is never
 * chosen by the app. Offline: everything is read from and written to Dexie.
 */
import { useEffect, useMemo, useState, type ReactElement } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Activity, AlertTriangle, ClipboardList, Pill, Plus, Square, Stethoscope } from 'lucide-react';
import {
  CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { db } from '../../../database';
import type { DetoxMonitoringRecord, SubstanceUseAssessment, User } from '../../../types';
import { OUTCOME_LABEL, PROTOCOL_LABEL, SETTING_LABEL, type DetoxEpisode } from '../episodeTypes';
import { interpretScale, SCALE_MAX, type ScaleType } from '../services/withdrawalScales';
import {
  detectRedFlags, episodeRecords, findingsOf, isDose, isObservation, nextObservationDue, recordScore, standingReminders, toTime,
} from '../services/monitoringRules';
import { NO_AUTONOMOUS_PRESCRIBING, cumulativeDose24h, protocolPrompt } from '../services/dosing';
import { diastolicOf, systolicOf } from '../services/detoxMonitoring';
import { episodeSummaryText } from '../services/snapshot';
import { CloseEpisodeSheet, DoseSheet, ObservationSheet, StartEpisodeSheet } from './EpisodeSheets';
import { DueBadge, RedFlagList, fmtTime, severityChip } from './monitoringUi';

const SERIES_1 = '#2a78d6';
const SERIES_2 = '#eb6834';
const GRID = '#e5e7eb';

export interface MonitoringPermissions { canManage: boolean; canObserve: boolean; canDose: boolean }

/** Thresholds drawn on the score chart. */
const THRESHOLDS: Record<ScaleType, Array<{ y: number; label: string }>> = {
  'CIWA-Ar': [{ y: 10, label: '10 hourly / consider dose' }, { y: 16, label: '16 severe' }],
  COWS: [{ y: 13, label: '13 moderate' }, { y: 25, label: '25 mod-severe' }],
  'CIWA-B': [{ y: 21, label: '21 moderate' }, { y: 41, label: '41 severe' }],
};

export default function MonitoringTab({ assessments, patientName, user, perms, filterPatientId, focusEpisodeId, startForAssessmentId, onStartHandled }: {
  assessments: SubstanceUseAssessment[];
  patientName: (id: string) => string;
  user: User;
  perms: MonitoringPermissions;
  filterPatientId?: string;
  focusEpisodeId?: string;
  /** Open the start sheet for this assessment (from the Assessments list). */
  startForAssessmentId?: string;
  onStartHandled?: () => void;
}) {
  const assessmentIds = useMemo(() => assessments.map(a => a.id), [assessments]);
  const data = useLiveQuery(async () => {
    if (!assessmentIds.length) return { episodes: [] as DetoxEpisode[], records: [] as DetoxMonitoringRecord[] };
    const episodes = await db.detoxEpisodes.where('assessmentId').anyOf(assessmentIds).toArray();
    const records = episodes.length ? await db.detoxMonitoringRecords.where('episodeId').anyOf(episodes.map(e => e.id)).toArray() : [];
    return { episodes, records };
  }, [assessmentIds.join(',')]);

  // Re-evaluate due times every minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  const [selected, setSelected] = useState<string | undefined>(focusEpisodeId);
  const [sheet, setSheet] = useState<null | 'start' | 'obs' | 'dose' | 'close'>(startForAssessmentId ? 'start' : null);
  const [showClosed, setShowClosed] = useState(false);
  useEffect(() => { if (focusEpisodeId) setSelected(focusEpisodeId); }, [focusEpisodeId]);
  useEffect(() => { if (startForAssessmentId) setSheet('start'); }, [startForAssessmentId]);

  const episodes = (data?.episodes ?? []).filter(e => !filterPatientId || e.patientId === filterPatientId);
  const records = data?.records ?? [];
  const active = episodes.filter(e => e.status === 'active')
    .map(e => ({ e, due: nextObservationDue(e, records, now)! }))
    .sort((a, b) => (a.due.status === 'overdue' ? 0 : 1) - (b.due.status === 'overdue' ? 0 : 1) || a.due.dueAt.getTime() - b.due.dueAt.getTime());
  const closed = episodes.filter(e => e.status === 'closed').sort((a, b) => toTime(b.closedAt) - toTime(a.closedAt));
  const current = episodes.find(e => e.id === selected);
  const startable = assessments.filter(a => (!filterPatientId || a.patientId === filterPatientId)
    && !(data?.episodes ?? []).some(e => e.assessmentId === a.id && e.status === 'active'));

  if (!data) return <div className="py-12 text-center text-gray-500">Loading monitoring…</div>;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Withdrawal monitoring</h2>
          <p className="text-sm text-gray-500">{active.length} active episode(s){filterPatientId ? ` for ${patientName(filterPatientId)}` : ''}</p>
        </div>
        {perms.canManage && (
          <button type="button" onClick={() => setSheet('start')} className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 flex items-center gap-2">
            <Plus size={18} /> Start monitoring
          </button>
        )}
      </div>

      {!active.length && !closed.length && (
        <div className="text-center py-12 text-gray-500 border rounded-xl">
          <Activity className="mx-auto mb-3 text-gray-300" size={44} />
          <p className="font-medium">No monitoring episodes yet</p>
          <p className="text-sm mt-1">Start one from a completed assessment to record CIWA-Ar / COWS observations, vitals and doses given.</p>
        </div>
      )}

      {active.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {active.map(({ e, due }) => {
            const obs = episodeRecords(e.id, records).filter(isObservation);
            const last = obs[obs.length - 1];
            const s = last ? recordScore(last) : {};
            const flags = last ? detectRedFlags(findingsOf(last), e.substanceCategory) : [];
            const band = s.scale && typeof s.total === 'number' ? interpretScale(s.scale, s.total) : null;
            return (
              <button key={e.id} type="button" onClick={() => setSelected(e.id)}
                className={`text-left rounded-xl border p-3 hover:shadow-sm ${selected === e.id ? 'border-purple-500 ring-2 ring-purple-200' : flags.some(f => f.severity === 'critical') ? 'border-red-400' : 'border-gray-200'}`}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-gray-900 truncate">{patientName(e.patientId)}</div>
                    <div className="text-xs text-gray-500">{e.substanceName} · {e.scale === 'none' ? 'vitals' : e.scale} · since {fmtTime(e.startedAt)}</div>
                  </div>
                  <DueBadge status={due.status} minutesLate={due.minutesLate} dueAt={due.dueAt} />
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  {band ? <span className={`px-2 py-0.5 rounded-full text-xs ${severityChip(band.severity)}`}>{s.scale} {s.total}: {band.band}</span>
                    : <span className="text-xs text-gray-500">{last ? 'Not scored' : 'No observation yet'}</span>}
                  {flags.length > 0 && <span className="px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-800 flex items-center gap-1"><AlertTriangle size={12} />{flags.length} red flag(s)</span>}
                </div>
                <div className="text-xs text-gray-500 mt-1">{due.basis}</div>
              </button>
            );
          })}
        </div>
      )}

      {current && (
        <EpisodeDetail episode={current} records={records} now={now} patientName={patientName} perms={perms}
          onObserve={() => setSheet('obs')} onDose={() => setSheet('dose')} onCloseEpisode={() => setSheet('close')} />
      )}

      {closed.length > 0 && (
        <div className="border rounded-xl">
          <button type="button" onClick={() => setShowClosed(x => !x)} className="w-full px-4 py-3 text-left text-sm font-medium text-gray-700 flex justify-between">
            <span>Closed episodes ({closed.length})</span><span>{showClosed ? 'Hide' : 'Show'}</span>
          </button>
          {showClosed && (
            <ul className="divide-y">
              {closed.map(e => (
                <li key={e.id}>
                  <button type="button" onClick={() => setSelected(e.id)} className="w-full text-left px-4 py-2 hover:bg-gray-50 text-sm">
                    <span className="font-medium">{patientName(e.patientId)}</span> · {e.substanceName} · {fmtTime(e.startedAt)} – {fmtTime(e.closedAt)}
                    <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-gray-100">{e.outcome ? OUTCOME_LABEL[e.outcome] : 'closed'}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {sheet === 'start' && (
        <StartEpisodeSheet assessments={startable} patientName={patientName} user={user} initialAssessmentId={startForAssessmentId}
          onClose={() => { setSheet(null); onStartHandled?.(); }}
          onStarted={e => { setSheet(null); setSelected(e.id); onStartHandled?.(); }} />
      )}
      {sheet === 'obs' && current && <ObservationSheet episode={current} user={user} onClose={() => setSheet(null)} />}
      {sheet === 'dose' && current && (
        <DoseSheet episode={current} user={user} records={episodeRecords(current.id, records)} onClose={() => setSheet(null)}
          suggestedIndication={(() => {
            const last = episodeRecords(current.id, records).filter(isObservation).pop();
            const s = last ? recordScore(last) : {};
            return s.scale && typeof s.total === 'number' ? `Symptom-triggered, ${s.scale} ${s.total}` : '';
          })()} />
      )}
      {sheet === 'close' && current && (
        <CloseEpisodeSheet episode={current} user={user} defaultSummary={episodeSummaryText(current, records, now)} onClose={() => setSheet(null)} />
      )}
    </div>
  );
}

function EpisodeDetail({ episode, records, now, patientName, perms, onObserve, onDose, onCloseEpisode }: {
  episode: DetoxEpisode; records: DetoxMonitoringRecord[]; now: Date; patientName: (id: string) => string; perms: MonitoringPermissions;
  onObserve: () => void; onDose: () => void; onCloseEpisode: () => void;
}) {
  const mine = episodeRecords(episode.id, records);
  const obs = mine.filter(isObservation);
  const doses = mine.filter(isDose);
  const last = obs[obs.length - 1];
  const lastFindings = last ? findingsOf(last) : null;
  const flags = lastFindings ? detectRedFlags(lastFindings, episode.substanceCategory) : [];
  const due = nextObservationDue(episode, records, now);
  const prompt = protocolPrompt({ scale: episode.scale, total: last?.scaleNotDoneReason ? null : lastFindings?.scaleTotal, rass: last?.rass, respiratoryRate: last?.respiratoryRate, oxygenSaturation: last?.oxygenSaturation });
  const totals = cumulativeDose24h(mine, now);
  const reminders = standingReminders(episode.substanceCategory);
  const active = episode.status === 'active';

  const chart = obs.map(r => {
    const s = recordScore(r);
    return {
      t: toTime(r.recordedAt), score: s.total ?? null, hr: r.pulse ?? null, sys: systolicOf(r.bloodPressure) ?? null, dia: diastolicOf(r.bloodPressure) ?? null,
      temp: r.temperature ?? null, spo2: r.oxygenSaturation ?? null, rr: r.respiratoryRate ?? null,
    };
  });
  const scale = episode.scale !== 'none' ? (episode.scale as ScaleType) : null;
  const tick = (t: number) => new Date(t).toLocaleString(undefined, { day: '2-digit', hour: '2-digit', minute: '2-digit' });

  return (
    <div className="rounded-xl border bg-white">
      <div className="p-4 border-b flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-semibold text-gray-900">{patientName(episode.patientId)} · {episode.substanceName}</h3>
          <p className="text-sm text-gray-600">
            {episode.scale === 'none' ? 'Vital signs only' : episode.scale} · {PROTOCOL_LABEL[episode.protocol]} · {SETTING_LABEL[episode.setting]} · started {fmtTime(episode.startedAt)}{episode.startedByName ? ` by ${episode.startedByName}` : ''}
          </p>
          {episode.status === 'closed' && (
            <p className="text-sm text-gray-700 mt-1">Closed {fmtTime(episode.closedAt)}: <strong>{episode.outcome ? OUTCOME_LABEL[episode.outcome] : ''}</strong>{episode.referredTo ? ` (${episode.referredTo})` : ''}. {episode.summary}</p>
          )}
        </div>
        {active && (
          <div className="flex flex-wrap gap-2">
            {perms.canObserve && <button type="button" onClick={onObserve} className="px-3 py-2 rounded-lg bg-purple-600 text-white text-sm flex items-center gap-1.5"><Stethoscope size={16} />Record observation</button>}
            {perms.canDose && <button type="button" onClick={onDose} className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1.5"><Pill size={16} />Record dose given</button>}
            {perms.canManage && <button type="button" onClick={onCloseEpisode} className="px-3 py-2 rounded-lg border text-sm flex items-center gap-1.5"><Square size={16} />Close episode</button>}
          </div>
        )}
      </div>

      <div className="p-4 space-y-4">
        {active && due && (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <DueBadge status={due.status} minutesLate={due.minutesLate} dueAt={due.dueAt} />
            <span className="text-gray-600">{due.basis}</span>
          </div>
        )}
        {reminders.length > 0 && (
          <ul className="rounded-lg bg-indigo-50 border border-indigo-200 p-3 text-sm text-indigo-900 list-disc pl-6">{reminders.map(r => <li key={r}>{r}</li>)}</ul>
        )}
        {active && <RedFlagList flags={flags} />}
        {active && (
          <div className={`rounded-lg border p-3 text-sm ${prompt.level === 'hold' ? 'border-red-300 bg-red-50 text-red-900' : prompt.level === 'consider_urgent' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-900'}`}>
            <div className="font-medium">Protocol threshold (latest observation)</div>
            <div>{prompt.text}</div>
            <div className="text-xs mt-1 opacity-80">{NO_AUTONOMOUS_PRESCRIBING}</div>
          </div>
        )}

        {obs.length === 0 ? (
          <p className="text-sm text-gray-500">No observations yet. The baseline observation is due now.</p>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {scale && (
              <ChartCard title={`${scale} score`}>
                <LineChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                  <CartesianGrid stroke={GRID} vertical={false} />
                  <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11 }} />
                  <YAxis domain={[0, Math.min(SCALE_MAX[scale], Math.max(20, ...chart.map(c => c.score ?? 0)) + 5)]} tick={{ fontSize: 11 }} />
                  <Tooltip labelFormatter={v => tick(Number(v))} />
                  {THRESHOLDS[scale].map(th => <ReferenceLine key={th.y} y={th.y} stroke="#9ca3af" strokeDasharray="4 4" label={{ value: th.label, fontSize: 10, position: 'insideTopRight', fill: '#6b7280' }} />)}
                  <Line type="monotone" dataKey="score" name={scale} stroke={SERIES_1} strokeWidth={2} dot={{ r: 4 }} connectNulls />
                </LineChart>
              </ChartCard>
            )}
            <ChartCard title="Heart rate (/min)">
              <LineChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11 }} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                <Tooltip labelFormatter={v => tick(Number(v))} />
                <ReferenceLine y={120} stroke="#9ca3af" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="hr" name="HR" stroke={SERIES_1} strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ChartCard>
            <ChartCard title="Blood pressure (mmHg)">
              <LineChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11 }} />
                <YAxis domain={['auto', 'auto']} tick={{ fontSize: 11 }} />
                <Tooltip labelFormatter={v => tick(Number(v))} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Line type="monotone" dataKey="sys" name="Systolic" stroke={SERIES_1} strokeWidth={2} dot={{ r: 4 }} connectNulls />
                <Line type="monotone" dataKey="dia" name="Diastolic" stroke={SERIES_2} strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ChartCard>
            <ChartCard title="Temperature (°C)">
              <LineChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11 }} />
                <YAxis domain={[35, 41]} tick={{ fontSize: 11 }} />
                <Tooltip labelFormatter={v => tick(Number(v))} />
                <ReferenceLine y={38.5} stroke="#9ca3af" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="temp" name="Temp" stroke={SERIES_1} strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ChartCard>
            <ChartCard title="SpO₂ (%)">
              <LineChart data={chart} margin={{ top: 8, right: 16, bottom: 0, left: -16 }}>
                <CartesianGrid stroke={GRID} vertical={false} />
                <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tickFormatter={tick} tick={{ fontSize: 11 }} />
                <YAxis domain={[80, 100]} tick={{ fontSize: 11 }} />
                <Tooltip labelFormatter={v => tick(Number(v))} />
                <ReferenceLine y={92} stroke="#9ca3af" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="spo2" name="SpO₂" stroke={SERIES_1} strokeWidth={2} dot={{ r: 4 }} connectNulls />
              </LineChart>
            </ChartCard>
          </div>
        )}

        <section>
          <h4 className="font-semibold text-gray-900 mb-2 flex items-center gap-2"><Pill size={16} />Doses given (last 24 h)</h4>
          {totals.length === 0 ? <p className="text-sm text-gray-500">No doses recorded in the last 24 h.</p> : (
            <ul className="text-sm space-y-1">
              {totals.map(t => <li key={`${t.medication}|${t.unit}`}><strong>{t.medication}</strong>: {t.total ?? '?'} {t.unit} in {t.doses} dose(s), last {fmtTime(t.lastAt)}</li>)}
            </ul>
          )}
        </section>

        <section>
          <h4 className="font-semibold text-gray-900 mb-2 flex items-center gap-2"><ClipboardList size={16} />Record ({mine.length})</h4>
          {mine.length === 0 ? <p className="text-sm text-gray-500">Nothing recorded yet.</p> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 text-xs text-gray-500 uppercase">
                  <tr>
                    <th className="px-2 py-2 text-left">Time</th><th className="px-2 py-2 text-left">Entry</th>
                    <th className="px-2 py-2 text-left">HR</th><th className="px-2 py-2 text-left">BP</th><th className="px-2 py-2 text-left">T</th>
                    <th className="px-2 py-2 text-left">RR</th><th className="px-2 py-2 text-left">SpO₂</th><th className="px-2 py-2 text-left">RASS</th>
                    <th className="px-2 py-2 text-left">Flags</th><th className="px-2 py-2 text-left">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {[...mine].reverse().map(r => {
                    const s = recordScore(r);
                    const entry = isDose(r)
                      ? (r.medicationsGiven ?? []).map(m => `${m.medication} ${m.dose} ${m.route}`).join(', ') + (r.adverseEffects?.length ? ` · adverse: ${r.adverseEffects.join(', ').replace(/_/g, ' ')}` : '')
                      : s.scale && typeof s.total === 'number' ? `${s.scale} ${s.total} (${interpretScale(s.scale, s.total).band})` : r.scaleNotDoneReason ? `Not scored: ${r.scaleNotDoneReason}` : 'Vitals';
                    return (
                      <tr key={r.id} className={r.requiresEscalation ? 'bg-red-50' : ''}>
                        <td className="px-2 py-1.5 whitespace-nowrap">{fmtTime(r.recordedAt)}</td>
                        <td className="px-2 py-1.5">{isDose(r) ? <span className="text-pink-700">Dose: </span> : null}{entry}</td>
                        <td className="px-2 py-1.5">{r.pulse ?? ''}</td><td className="px-2 py-1.5">{r.bloodPressure ?? ''}</td>
                        <td className="px-2 py-1.5">{r.temperature ?? ''}</td><td className="px-2 py-1.5">{r.respiratoryRate ?? ''}</td>
                        <td className="px-2 py-1.5">{r.oxygenSaturation ?? ''}</td><td className="px-2 py-1.5">{r.rass ?? ''}</td>
                        <td className="px-2 py-1.5 text-red-700 text-xs">{(r.alertsTriggered ?? []).filter(a => !/^(CIWA|COWS)/.test(a)).join('; ')}</td>
                        <td className="px-2 py-1.5 text-xs text-gray-500">{r.recordedByName ?? ''}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function ChartCard({ title, children }: { title: string; children: ReactElement }) {
  return (
    <div className="rounded-lg border p-3">
      <div className="text-sm font-medium text-gray-700 mb-1">{title}</div>
      <div className="h-48">
        <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>
      </div>
    </div>
  );
}
