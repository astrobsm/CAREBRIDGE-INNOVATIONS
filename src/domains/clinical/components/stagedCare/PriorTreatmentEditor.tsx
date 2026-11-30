/**
 * "Treatment so far" inside a presenting complaint: was it treated already
 * (here / elsewhere / both / no), the original problem, each previous
 * intervention (type, procedure from the catalogue or typed, approximate date,
 * where and by whom, implants placed and removed, outcome, complications, the
 * operation note photographed), where things stand now, the problem title it
 * implies and the staged pathway it suggests. A nurse may record all of it;
 * the pathway only starts when a doctor signs the clerking.
 */
import React, { useMemo, useState } from 'react';
import type { Question } from '../../clerking/types';
import { QuestionField } from '../clerking/fields';
import {
  ALL_IMPLANTS, CURRENT_STATES, IMPLANT_LABELS, INTERVENTION_TYPES, OPERATIVE_TYPES, OP_NOTE_OPTIONS, OUTCOMES, SIDES, SITES, TREATED_OPTIONS, WHERE_OPTIONS,
  normaliseApprox, type ApproxDate, type DatePrecision,
} from '../../stagedCare/vocabulary';
import { priorProcedureOptions } from '../../stagedCare/procedureOptions';
import {
  chronological, emptyPriorTreatment, hasPriorTreatment, implantsInSitu, inSituText, problemLabel,
  type PriorIntervention, type PriorTreatment,
} from '../../stagedCare/priorTreatment';
import { PATHWAYS, PATHWAY_BY_ID } from '../../stagedCare/pathways';
import { suggestPathway } from '../../stagedCare/pathwayEngine';
import { AddPhotoSheet } from '../../../photos/components/PhotoCapture';

const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm';
const q = (id: string, label: string, type: Question['type'], options?: readonly string[]): Question => ({ id, label, type, options: options ? [...options] : undefined });

/** Complaints whose whole point is previous treatment: the section opens by itself. */
const OPEN_FOR = new Set(['previous_surgery_complication', 'referred_continuing_care', 'postop_review', 'flap_problem', 'graft_problem', 'wound_dehiscence']);

export const ApproxDateInput: React.FC<{ value?: ApproxDate; onChange: (d?: ApproxDate) => void; label: string }> = ({ value, onChange, label }) => {
  const [precision, setPrecision] = useState<DatePrecision>(value?.precision ?? 'month');
  const raw = value?.value ?? '';
  return (
    <label className="block">
      <span className="block text-xs font-medium text-gray-600 mb-1">{label}</span>
      <span className="flex gap-1.5">
        <select aria-label={`${label}: how exact`} className="rounded-lg border border-gray-300 px-1.5 py-2 text-sm" value={precision}
          onChange={e => { const p = e.target.value as DatePrecision; setPrecision(p); onChange(raw ? normaliseApprox(raw, p) : undefined); }}>
          <option value="day">Exact date</option><option value="month">Month</option><option value="year">Year only</option>
        </select>
        {precision === 'year'
          ? <input type="number" inputMode="numeric" min={1950} max={2100} placeholder="YYYY" className={field} value={raw.slice(0, 4)} onChange={e => onChange(e.target.value ? normaliseApprox(e.target.value, 'year') : undefined)} />
          : <input type={precision === 'day' ? 'date' : 'month'} className={field} value={precision === 'day' ? (raw.length === 10 ? raw : '') : raw.slice(0, 7)}
            placeholder={precision === 'month' ? 'YYYY-MM' : undefined} onChange={e => onChange(e.target.value ? normaliseApprox(e.target.value, precision) : undefined)} />}
      </span>
    </label>
  );
};

const InterventionCard: React.FC<{
  x: PriorIntervention; index: number; inSituBefore: string[]; procedures: string[];
  onChange: (x: PriorIntervention) => void; onRemove: () => void; onAttach?: () => void;
}> = ({ x, index, inSituBefore, procedures, onChange, onRemove, onAttach }) => {
  const set = (patch: Partial<PriorIntervention>) => onChange({ ...x, ...patch });
  const operative = OPERATIVE_TYPES.includes(x.type);
  const removable = [...new Set([...inSituBefore, ...(x.implantsRemoved ?? []).filter(r => r !== ALL_IMPLANTS)])];
  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 space-y-2.5" data-testid="prior-intervention">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-gray-700">Previous intervention {index + 1}</span>
        <button type="button" onClick={onRemove} className="px-2 py-0.5 text-xs border rounded text-red-600" aria-label={`Remove intervention ${index + 1}`}>✕</button>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <QuestionField q={q('type', 'Type', 'select', INTERVENTION_TYPES)} value={x.type} onChange={v => set({ type: v || 'Other' })} />
        <label className="block">
          <span className="block text-xs font-medium text-gray-600 mb-1">Procedure / treatment</span>
          <input list={`procedures-${x.uid}`} className={field} value={x.procedure ?? ''} placeholder="Choose from the list or type"
            onChange={e => set({ procedure: e.target.value || undefined })} />
          <datalist id={`procedures-${x.uid}`}>{procedures.map(p => <option key={p} value={p} />)}</datalist>
        </label>
        <ApproxDateInput label="When" value={x.date} onChange={date => set({ date })} />
        <QuestionField q={q('where', 'Where', 'select', WHERE_OPTIONS)} value={x.where} onChange={v => set({ where: v })} />
        {x.where !== 'This practice' && (
          <label className="block"><span className="block text-xs font-medium text-gray-600 mb-1">Hospital / clinic (name)</span>
            <input className={field} value={x.facility ?? ''} onChange={e => set({ facility: e.target.value || undefined })} /></label>
        )}
        <label className="block"><span className="block text-xs font-medium text-gray-600 mb-1">By whom (surgeon / bone-setter)</span>
          <input className={field} value={x.by ?? ''} onChange={e => set({ by: e.target.value || undefined })} /></label>
      </div>
      {operative && (
        <>
          <QuestionField q={q('placed', 'Implants placed', 'multiselect', IMPLANT_LABELS)} value={x.implantsPlaced} onChange={v => set({ implantsPlaced: v })} />
          {(removable.length > 0 || (x.implantsRemoved ?? []).length > 0) && (
            <QuestionField q={q('removed', 'Implants removed', 'multiselect', [...removable, ALL_IMPLANTS])} value={x.implantsRemoved} onChange={v => set({ implantsRemoved: v })} />
          )}
        </>
      )}
      <QuestionField q={q('outcome', 'Outcome', 'multiselect', OUTCOMES)} value={x.outcome} onChange={v => set({ outcome: v })} />
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block"><span className="block text-xs font-medium text-gray-600 mb-1">Complications</span>
          <input className={field} value={x.complications ?? ''} placeholder="e.g. pin-site infection, foot drop" onChange={e => set({ complications: e.target.value || undefined })} /></label>
        <label className="block"><span className="block text-xs font-medium text-gray-600 mb-1">Details (drug and duration, splint, protocol…)</span>
          <input className={field} value={x.details ?? ''} onChange={e => set({ details: e.target.value || undefined })} /></label>
      </div>
      {operative && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="flex-1 min-w-[12rem]"><QuestionField q={q('opnote', 'Operation note', 'select', OP_NOTE_OPTIONS)} value={x.opNote} onChange={v => set({ opNote: v })} /></div>
          {onAttach && <button type="button" onClick={onAttach} className="px-3 py-2 text-xs rounded-lg border border-sky-600 text-sky-700">📎 Photograph the operation note</button>}
          {!!x.opNotePhotoIds?.length && <span className="text-xs text-green-700">{x.opNotePhotoIds.length} page{x.opNotePhotoIds.length === 1 ? '' : 's'} attached</span>}
        </div>
      )}
    </div>
  );
};

export const PriorTreatmentEditor: React.FC<{
  value?: PriorTreatment;
  onChange: (next: PriorTreatment | undefined) => void;
  complaintId: string;
  complaintLabel: string;
  /** For attaching the operation note (patient photos, kind 'document'). */
  patient?: { id: string; hospitalId?: string };
}> = ({ value, onChange, complaintId, complaintLabel, patient }) => {
  const pt = value ?? emptyPriorTreatment();
  const [open, setOpen] = useState(() => OPEN_FOR.has(complaintId) || hasPriorTreatment(value));
  const [attachFor, setAttachFor] = useState<string | null>(null);
  const procedures = useMemo(() => priorProcedureOptions(), []);
  const set = (patch: Partial<PriorTreatment>) => onChange({ ...pt, ...patch });
  const treated = pt.treated === 'here' || pt.treated === 'elsewhere' || pt.treated === 'both';
  const ordered = chronological(pt.interventions);
  const inSituBefore = (x: PriorIntervention) => implantsInSitu({ ...pt, interventions: ordered.slice(0, ordered.indexOf(x)) }).map(i => i.label);
  const suggestion = useMemo(() => (treated ? suggestPathway(pt, complaintId, new Date()) : null), [pt, complaintId, treated]);
  const chosen = pt.pathway?.templateId ? PATHWAY_BY_ID[pt.pathway.templateId] : undefined;
  const label = treated && pt.interventions.length ? problemLabel(pt, complaintLabel) : null;
  const badge = !pt.treated ? 'Not asked' : TREATED_OPTIONS.find(o => o.id === pt.treated)?.label.replace(/^Yes — /, '') ?? '';

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50/40" data-testid="prior-treatment">
      <button type="button" onClick={() => setOpen(o => !o)} className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left">
        <span className="text-xs font-semibold uppercase tracking-wide text-indigo-800">Treatment so far</span>
        <span className="flex items-center gap-2"><span className="text-[11px] px-2 py-0.5 rounded-full bg-white border border-indigo-200 text-indigo-700">{badge}{pt.interventions.length ? ` · ${pt.interventions.length}` : ''}</span><span className={`text-gray-400 ${open ? 'rotate-180' : ''}`}>▾</span></span>
      </button>
      {open && (
        <div className="border-t border-indigo-100 p-3 space-y-3">
          <div>
            <span className="block text-xs font-medium text-gray-600 mb-1">Has this already been treated?</span>
            <div className="flex flex-wrap gap-1.5">
              {TREATED_OPTIONS.map(o => (
                <button key={o.id} type="button" aria-pressed={pt.treated === o.id} onClick={() => set({ treated: pt.treated === o.id ? undefined : o.id })}
                  className={`px-2.5 py-1 rounded-full text-xs border ${pt.treated === o.id ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-gray-700 border-gray-300'}`}>{o.label}</button>
              ))}
            </div>
          </div>
          {treated && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="block sm:col-span-2"><span className="block text-xs font-medium text-gray-600 mb-1">Original problem (injury / diagnosis)</span>
                  <input className={field} value={pt.condition ?? ''} placeholder="e.g. Periprosthetic distal femoral fracture; flexor tendon laceration, zone II"
                    onChange={e => set({ condition: e.target.value || undefined })} /></label>
                <QuestionField q={q('site', 'Site', 'select', SITES)} value={pt.site} onChange={v => set({ site: v })} />
                <QuestionField q={q('side', 'Side', 'select', SIDES)} value={pt.side} onChange={v => set({ side: v })} />
                <ApproxDateInput label="Started / injured" value={pt.onset} onChange={onset => set({ onset })} />
              </div>

              <div className="space-y-2">
                {pt.interventions.map((x, i) => (
                  <InterventionCard key={x.uid} x={x} index={i} inSituBefore={inSituBefore(x)} procedures={procedures}
                    onChange={nx => set({ interventions: pt.interventions.map(y => (y.uid === x.uid ? nx : y)) })}
                    onRemove={() => { if (window.confirm('Remove this intervention?')) set({ interventions: pt.interventions.filter(y => y.uid !== x.uid) }); }}
                    onAttach={patient ? () => setAttachFor(x.uid) : undefined} />
                ))}
                <button type="button" onClick={() => set({ interventions: [...pt.interventions, { uid: uid(), type: 'Operation', where: pt.treated === 'here' ? 'This practice' : undefined }] })}
                  className="px-3 py-2 text-xs rounded-lg border border-indigo-600 text-indigo-700 bg-white">+ Add previous intervention</button>
              </div>

              <QuestionField q={q('state', 'Where things stand now', 'select', CURRENT_STATES)} value={pt.currentState} onChange={v => set({ currentState: v })} />

              {inSituText(pt).length > 0 && <p className="text-xs text-gray-700"><strong>Implants now in situ:</strong> {inSituText(pt).join('; ')}</p>}
              {label && (
                <div className="rounded-lg bg-white border border-gray-200 p-2 text-xs">
                  <span className="block font-semibold text-gray-700">Problem title (offered in the assessment step)</span>
                  <span className="text-gray-900">{label}</span>
                </div>
              )}

              <div className="rounded-lg bg-white border border-gray-200 p-2 space-y-2">
                <span className="block text-xs font-semibold text-gray-700">Staged pathway</span>
                {suggestion && suggestion.templateId !== pt.pathway?.templateId && (
                  <p className="text-xs text-gray-700">
                    Suggested: <strong>{PATHWAY_BY_ID[suggestion.templateId]?.label}</strong> at <strong>{PATHWAY_BY_ID[suggestion.templateId]?.stages.find(s => s.id === suggestion.stageId)?.label}</strong> — {suggestion.reason}.{' '}
                    <button type="button" className="underline text-indigo-700" onClick={() => set({ pathway: { templateId: suggestion.templateId, stageId: suggestion.stageId, stageStartedAt: suggestion.stageStartedAt } })}>Use this</button>
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select aria-label="Pathway" className={field} value={pt.pathway?.templateId ?? ''}
                    onChange={e => set({ pathway: e.target.value ? { templateId: e.target.value, stageId: PATHWAY_BY_ID[e.target.value].stages[0].id } : undefined })}>
                    <option value="">No staged pathway</option>
                    {PATHWAYS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                  {chosen && (
                    <select aria-label="Current stage" className={field} value={pt.pathway!.stageId} onChange={e => set({ pathway: { ...pt.pathway!, stageId: e.target.value } })}>
                      {chosen.stages.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                    </select>
                  )}
                </div>
                {chosen && (
                  <label className="block text-xs text-gray-600">Current stage began
                    <input type="date" className={field} value={pt.pathway?.stageStartedAt?.slice(0, 10) ?? ''}
                      onChange={e => set({ pathway: { ...pt.pathway!, stageStartedAt: e.target.value ? new Date(`${e.target.value}T12:00:00`).toISOString() : undefined } })} />
                  </label>
                )}
                {chosen && <p className="text-[11px] text-gray-500">The pathway starts on the problem when a doctor signs this clerking (accept the problem title above). Sources: {chosen.sources.slice(0, 2).join('; ')}.</p>}
              </div>
            </>
          )}
        </div>
      )}
      {attachFor && patient && (
        <AddPhotoSheet patientId={patient.id} hospitalId={patient.hospitalId} defaultKind="document" onClose={() => setAttachFor(null)}
          onSaved={rows => {
            const ids = rows.map(r => r.id);
            set({ interventions: pt.interventions.map(y => (y.uid === attachFor ? { ...y, opNote: OP_NOTE_OPTIONS[0], opNotePhotoIds: [...(y.opNotePhotoIds ?? []), ...ids] } : y)) });
            setAttachFor(null);
          }} />
      )}
    </div>
  );
};

export default PriorTreatmentEditor;
