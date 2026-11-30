/**
 * Pieces shared by the patient-page pathway panel and the follow-up's staged
 * care section: the stage strip, the gate checklist (auto-checked gates show
 * their evidence: "CRP 86 → 41 → 18 mg/L — falling"), and the fields to start
 * a pathway (template, stage, when it began, or custom stages).
 */
import React from 'react';
import type { GateResult, ProblemPathway } from '../../stagedCare/pathwayEngine';
import { daysInStage, nextStageOf, readiness, stageOf, templateOf } from '../../stagedCare/pathwayEngine';
import { CUSTOM_PATHWAY_ID, PATHWAYS, PATHWAY_BY_ID } from '../../stagedCare/pathways';
import { tendonStageFor } from '../../stagedCare/tendonRehab';

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm';

export const StageStrip: React.FC<{ pw: ProblemPathway }> = ({ pw }) => {
  const t = templateOf(pw);
  if (!t) return null;
  const i = t.stages.findIndex(s => s.id === pw.stageId);
  return (
    <ol className="flex flex-wrap gap-1" aria-label="Stages">
      {t.stages.map((s, k) => (
        <li key={s.id} title={s.goal}
          className={`text-[10px] px-1.5 py-0.5 rounded border ${k < i || pw.status === 'completed' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : k === i ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-200 text-gray-500'}`}>
          {k < i || pw.status === 'completed' ? '✓ ' : ''}{s.label.replace(/^Stage \d+: /, '')}
        </li>
      ))}
    </ol>
  );
};

/** "Day 49 of Infection control (antibiotics) — typically 42–84 days" and, for tendons, the rehab week. */
export const StageHeader: React.FC<{ pw: ProblemPathway; now?: Date }> = ({ pw, now = new Date() }) => {
  const s = stageOf(pw);
  if (!s) return null;
  if (pw.status === 'completed') return <p className="text-xs text-emerald-700 font-medium">Pathway completed.</p>;
  const d = daysInStage(pw, now);
  const typical = s.typicalDays ? (s.typicalDays[0] === s.typicalDays[1] ? `${s.typicalDays[0]} days` : `${s.typicalDays[0]}–${s.typicalDays[1]} days`) : null;
  const tendon = pw.templateId === 'flexor_tendon_rehab' || pw.templateId === 'extensor_tendon_rehab'
    ? tendonStageFor(pw.templateId === 'flexor_tendon_rehab' ? 'flexor' : 'extensor', pw.startedAt, now) : null;
  return (
    <div className="space-y-0.5">
      <p className="text-sm font-medium text-gray-900">{s.label}</p>
      <p className="text-[11px] text-gray-600">Day {d} of this stage{typical ? ` · typically ${typical}` : ''}{s.reviewEveryDays ? ` · review every ${s.reviewEveryDays} days` : ''}</p>
      {tendon && <p className="text-[11px] text-indigo-800">Week {tendon.weekOf} since repair (day {tendon.day}) — {tendon.therapy}{tendon.tenolysisWindow ? ' Tenolysis may now be considered if adhesions limit active motion.' : ''}</p>}
      <details className="text-[11px] text-gray-600"><summary className="cursor-pointer">Goal of this stage</summary>{s.goal}</details>
    </div>
  );
};

const ICON = (r: GateResult) => (r.met === true ? '✓' : r.met === false ? '✗' : '?');
const TONE = (r: GateResult) => (r.met === true ? 'text-emerald-700' : r.met === false ? 'text-red-700' : 'text-gray-500');

export const GateChecklist: React.FC<{
  results: GateResult[];
  /** Ticks proposed at this visit (follow-up), shown over the stored ones. */
  proposed?: Record<string, boolean>;
  /** Present when the user may tick (a doctor; or anyone in a follow-up, as a proposal). */
  onTick?: (gateId: string, on: boolean) => void;
  tickLabel?: string;
}> = ({ results, proposed, onTick, tickLabel = 'Confirm' }) => {
  const r = readiness(results);
  return (
    <div className="space-y-1">
      <p className={`text-[11px] font-semibold ${r.ready ? 'text-emerald-700' : 'text-gray-700'}`}>
        Gates to move on: {r.requiredMet}/{r.required} required met{r.ready ? ' — ready' : ''}
      </p>
      <ul className="space-y-1">
        {results.map(x => {
          const ticked = proposed?.[x.gate.id] ?? !!x.ticked;
          return (
            <li key={x.gate.id} className="flex items-start gap-2 text-xs">
              <span className={`w-4 shrink-0 font-bold ${TONE(x)}`} aria-label={x.met === true ? 'met' : x.met === false ? 'not met' : 'not known'}>{ICON(x)}</span>
              <span className="flex-1 min-w-0">
                <span className="text-gray-900">{x.gate.label}</span>
                {x.optional && <span className="text-gray-400"> (optional)</span>}
                {x.auto && <span className="ml-1 text-[10px] px-1 rounded bg-sky-50 text-sky-700 border border-sky-200">auto</span>}
                {x.overridden && <span className="ml-1 text-[10px] px-1 rounded bg-amber-50 text-amber-800 border border-amber-200">confirmed over the check</span>}
                {x.evidence && <span className="block text-[11px] text-gray-500">{x.evidence}</span>}
                {x.gate.hint && <span className="block text-[11px] text-gray-400">{x.gate.hint}</span>}
              </span>
              {onTick && (
                <label className="shrink-0 inline-flex items-center gap-1 text-[11px] text-gray-600">
                  <input type="checkbox" checked={ticked} onChange={e => onTick(x.gate.id, e.target.checked)} /> {tickLabel}
                </label>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
};

export interface StartFields {
  templateId: string;
  stageId: string;
  startedAt?: string;
  stageStartedAt?: string;
  customLabel?: string;
  customStages?: Array<{ id: string; label: string; days?: number }>;
}

/** Choose a pathway and the stage the patient is at now (or name custom stages). */
export const PathwayStartFields: React.FC<{ value: StartFields; onChange: (v: StartFields) => void }> = ({ value, onChange }) => {
  const t = value.templateId === CUSTOM_PATHWAY_ID ? undefined : PATHWAY_BY_ID[value.templateId];
  const customText = (value.customStages ?? []).map(s => (s.days ? `${s.label} | ${s.days}` : s.label)).join('\n');
  return (
    <div className="space-y-2">
      <label className="block text-xs font-medium text-gray-600">Pathway
        <select className={field} value={value.templateId} onChange={e => {
          const id = e.target.value;
          onChange({ ...value, templateId: id, stageId: id === CUSTOM_PATHWAY_ID ? 'c1' : PATHWAY_BY_ID[id]?.stages[0].id ?? '' });
        }}>
          <option value="">— choose —</option>
          {PATHWAYS.map(p => <option key={p.id} value={p.id}>{p.label} ({p.specialty})</option>)}
          <option value={CUSTOM_PATHWAY_ID}>Custom stages…</option>
        </select>
      </label>
      {t && <p className="text-[11px] text-gray-500">{t.summary}</p>}
      {t && (
        <label className="block text-xs font-medium text-gray-600">Stage the patient is at now
          <select className={field} value={value.stageId} onChange={e => onChange({ ...value, stageId: e.target.value })}>
            {t.stages.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
          </select>
        </label>
      )}
      {value.templateId === CUSTOM_PATHWAY_ID && (
        <>
          <label className="block text-xs font-medium text-gray-600">Name of the plan
            <input className={field} value={value.customLabel ?? ''} placeholder="e.g. Serial casting for clubfoot" onChange={e => onChange({ ...value, customLabel: e.target.value })} />
          </label>
          <label className="block text-xs font-medium text-gray-600">Stages, one per line (optionally "| days")
            <textarea rows={4} className={field} defaultValue={customText} placeholder={'Debridement | 7\nDressings and NPWT | 14\nSkin graft\nScar care'}
              onChange={e => {
                const stages = e.target.value.split('\n').map(l => l.trim()).filter(Boolean).map((l, i) => {
                  const [label, days] = l.split('|').map(x => x.trim());
                  const n = Number(days);
                  return { id: `c${i + 1}`, label, days: Number.isFinite(n) && n > 0 ? n : undefined };
                });
                onChange({ ...value, customStages: stages, stageId: stages[0]?.id ?? 'c1' });
              }} />
          </label>
        </>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block text-xs font-medium text-gray-600">Pathway began (index operation / repair)
          <input type="date" className={field} value={value.startedAt?.slice(0, 10) ?? ''} onChange={e => onChange({ ...value, startedAt: e.target.value ? new Date(`${e.target.value}T12:00:00`).toISOString() : undefined })} />
        </label>
        <label className="block text-xs font-medium text-gray-600">Current stage began
          <input type="date" className={field} value={value.stageStartedAt?.slice(0, 10) ?? ''} onChange={e => onChange({ ...value, stageStartedAt: e.target.value ? new Date(`${e.target.value}T12:00:00`).toISOString() : undefined })} />
        </label>
      </div>
    </div>
  );
};

export const nextLabel = (pw: ProblemPathway) => nextStageOf(pw)?.label;
