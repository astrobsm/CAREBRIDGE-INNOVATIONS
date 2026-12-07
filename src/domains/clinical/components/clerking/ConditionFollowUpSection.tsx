/**
 * The condition part of a follow-up encounter: for each active condition
 * (clerking/conditionFollowUp.ts) its follow-up items to record this visit,
 * with the last value and the change; the complication screen (each
 * anticipated complication's watch-for signs, yes / no; any "yes" becomes a
 * complication entry when the follow-up is signed); new complications not
 * listed; the discharge criteria; and the next review date from the
 * conditions' review intervals.
 */
import React from 'react';
import type { ClinicalProblem, ComplicationSeverity } from '../../clerking/records';
import { COMPLICATION_SEVERITIES } from '../../clerking/records';
import {
  describeChange, positiveComplications, shortLabel, withUnit,
  type ConditionPanel, type ConditionReview, type ItemValue, type NextReview, type SignAnswer,
} from '../../clerking/conditionFollowUp';
import type { FollowUpItem } from '../../clerkingPlan/conditions';
import { Section } from './fields';
import { analyteForQuestion } from '../../clerking/questionUnits';
import { ClerkingUnitInput } from './ClerkingUnitInput';

const SEV_TONE: Record<string, string> = { routine: 'bg-gray-100 text-gray-700', urgent: 'bg-amber-100 text-amber-900', emergency: 'bg-red-100 text-red-800' };
const fmtDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const chip = (on: boolean, tone = 'bg-green-600') => `px-2 py-1 text-xs rounded border ${on ? `${tone} text-white border-transparent` : 'bg-white text-gray-700 border-gray-300'}`;

const ItemField: React.FC<{ item: FollowUpItem; value: ItemValue | undefined; last?: { value: ItemValue; at: string }; at: string; onChange: (v: ItemValue | undefined) => void }> = ({ item, value, last, at, onChange }) => {
  const numeric = item.kind === 'measure' || item.kind === 'score';
  const options = item.options ?? (numeric ? undefined : ['Yes', 'No']);
  const change = last && value !== undefined && value !== '' ? describeChange(item, last, value, at) : null;
  // A measure in a unit of a shared analyte (creatinine, bilirubin, weight...) can be typed in any of its units; stored as before.
  const analyte = item.kind === 'measure' ? analyteForQuestion(item.label, item.unit) : undefined;
  return (
    <div className="py-1.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm text-gray-800">{item.label}</span>
        {numeric && analyte ? (
          <span className="inline-flex items-center gap-1">
            <ClerkingUnitInput analyte={analyte} storedUnit={item.unit!} value={value} placeholderStored={last?.value} ariaLabel={item.label}
              className="w-24 rounded border border-gray-300 px-2 py-1 text-sm" onChange={onChange} />
          </span>
        ) : numeric ? (
          <span className="inline-flex items-center gap-1">
            <input type="number" inputMode="decimal" aria-label={item.label} className="w-24 rounded border border-gray-300 px-2 py-1 text-sm"
              placeholder={last ? String(last.value) : ''} value={value === undefined ? '' : String(value)}
              onChange={e => { const n = parseFloat(e.target.value); onChange(e.target.value === '' || !Number.isFinite(n) ? undefined : n); }} />
            {item.unit && <span className="text-xs text-gray-500">{item.unit}</span>}
          </span>
        ) : (
          <span className="inline-flex flex-wrap gap-1">
            {options!.map(o => <button key={o} type="button" onClick={() => onChange(value === o ? undefined : o)} className={chip(value === o, 'bg-sky-700')}>{o}</button>)}
          </span>
        )}
      </div>
      {(last || change) && (
        <p className="text-[11px] text-gray-500">
          {last && <>Last: {withUnit(last.value, item.unit)} on {fmtDay(last.at)}</>}
          {last && !change && numeric && <button type="button" className="ml-2 underline" onClick={() => onChange(last.value)}>same as last</button>}
          {change && <span className={`ml-2 font-medium ${change.direction === 'same' ? 'text-gray-600' : 'text-sky-800'}`}>{change.line}</span>}
        </p>
      )}
    </div>
  );
};

interface Props {
  reviews: ConditionReview[];
  panels: ConditionPanel[];
  /** Open tracked problems, for the link. */
  problems: ClinicalProblem[];
  /** When the visit was opened (ISO). */
  at: string;
  onChange: (reviews: ConditionReview[]) => void;
  nextReview?: NextReview;
  suggested: NextReview | null;
  onNextReview: (n: NextReview | undefined) => void;
  /** Adds the next review to the treatment plan as a follow-up line (booked with the plan). Absent: no plan open. */
  onAddToPlan?: () => void;
  readOnly?: boolean;
}

export const ConditionFollowUpSection: React.FC<Props> = ({ reviews, panels, problems, at, onChange, nextReview, suggested, onNextReview, onAddToPlan, readOnly }) => {
  const set = (i: number, patch: Partial<ConditionReview>) => onChange(reviews.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  if (!reviews.length) return null;
  return (
    <Section title="Condition review" subtitle="What each condition needs recorded today, the complications to screen for, and when to see the patient again"
      badge={<span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100">{reviews.length}</span>}>
      {reviews.map((r, i) => {
        const panel = panels.find(p => p.conditionId === r.conditionId);
        if (!panel) return null;
        const positives = positiveComplications(r);
        const setValue = (id: string, v: ItemValue | undefined) => {
          const values = { ...r.values };
          if (v === undefined) delete values[id]; else values[id] = v;
          set(i, { values });
        };
        const setSign = (cid: string, sign: string, a: SignAnswer | undefined) => {
          const cur = { ...(r.screen[cid] || {}) };
          if (a) cur[sign] = a; else delete cur[sign];
          set(i, { screen: { ...r.screen, [cid]: cur } });
        };
        const allClear = () => set(i, { screen: Object.fromEntries(panel.complications.map(c => [c.id, Object.fromEntries(c.watchFor.map(s => [s, (r.screen[c.id]?.[s] === 'yes' ? 'yes' : 'no') as SignAnswer]))])) });
        const fresh = r.newComplications || [];
        return (
          <div key={r.conditionId} className="rounded-lg border border-gray-200 bg-white p-3 space-y-3" data-testid={`condition-review-${r.conditionId}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-gray-900">{r.label}{panel.reviewIntervalDays ? <span className="ml-1 text-[11px] font-normal text-gray-500">· review every {panel.reviewIntervalDays} days</span> : null}</h4>
              {r.conditionId !== 'paediatric' && (
                <select aria-label={`${r.label}: problem`} className="text-xs rounded border border-gray-300 px-1 py-0.5 max-w-[14rem]" value={r.problemId || ''}
                  onChange={e => set(i, { problemId: e.target.value || undefined })}>
                  <option value="">Not linked to a problem (general log)</option>
                  {problems.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                </select>
              )}
            </div>

            {panel.items.length > 0 && (
              <div className="divide-y divide-gray-50">
                {panel.items.map(item => <ItemField key={item.id} item={item} value={r.values[item.id]} last={r.previous?.[item.id]} at={at} onChange={v => setValue(item.id, v)} />)}
              </div>
            )}

            {panel.complications.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-2 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-amber-900">Complication screen <span className="font-normal">· any “yes” is recorded as a complication when the follow-up is signed</span></p>
                  {!readOnly && <button type="button" onClick={allClear} className="text-xs underline text-amber-900">None of these signs present</button>}
                </div>
                {panel.complications.map(c => {
                  const hit = positives.find(p => p.complication.id === c.id);
                  return (
                    <div key={c.id} className={`rounded border p-2 ${hit ? (hit.redFlag ? 'border-red-300 bg-red-50' : 'border-amber-300 bg-amber-50') : 'border-gray-200 bg-white'}`}>
                      <p className="text-xs font-medium text-gray-900">
                        {c.name} <span className={`ml-1 px-1.5 py-0.5 rounded-full text-[10px] ${SEV_TONE[c.severity]}`}>{c.severity}</span>
                        {c.when && <span className="ml-1 text-[11px] font-normal text-gray-500">· {c.when}</span>}
                      </p>
                      <ul className="mt-1 space-y-1">
                        {c.watchFor.map(s => {
                          const a = r.screen[c.id]?.[s];
                          return (
                            <li key={s} className="flex flex-wrap items-center justify-between gap-2 text-xs text-gray-700">
                              <span>{s}</span>
                              <span className="inline-flex gap-1">
                                <button type="button" onClick={() => setSign(c.id, s, a === 'yes' ? undefined : 'yes')} className={chip(a === 'yes', 'bg-red-600')}>Yes</button>
                                <button type="button" onClick={() => setSign(c.id, s, a === 'no' ? undefined : 'no')} className={chip(a === 'no', 'bg-green-600')}>No</button>
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                      {hit && <p className={`mt-1 text-xs ${hit.redFlag ? 'text-red-800 font-semibold' : 'text-amber-900'}`}>{hit.redFlag ? '⚠ ' : ''}Action: {c.action}</p>}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="space-y-1">
              <p className="text-xs font-semibold text-gray-700">New complication not listed</p>
              {fresh.map((n, k) => (
                <div key={k} className="flex flex-wrap gap-1 items-center">
                  <input className="flex-1 min-w-[10rem] rounded border border-gray-300 px-2 py-1 text-sm" placeholder="e.g. Contact dermatitis from the dressing" value={n.name}
                    aria-label="New complication" onChange={e => set(i, { newComplications: fresh.map((x, j) => (j === k ? { ...x, name: e.target.value } : x)) })} />
                  <select aria-label="Severity" className="rounded border border-gray-300 px-1 py-1 text-xs" value={n.severity}
                    onChange={e => set(i, { newComplications: fresh.map((x, j) => (j === k ? { ...x, severity: e.target.value as ComplicationSeverity } : x)) })}>
                    {COMPLICATION_SEVERITIES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                  <button type="button" className="text-xs text-red-600 px-1" aria-label="Remove" onClick={() => set(i, { newComplications: fresh.filter((_, j) => j !== k) })}>✕</button>
                </div>
              ))}
              {!readOnly && <button type="button" className="text-xs underline text-gray-700" onClick={() => set(i, { newComplications: [...fresh, { name: '', severity: 'mild' }] })}>+ Add a complication</button>}
            </div>

            {panel.dischargeCriteria.length > 0 && (
              <div className="space-y-1">
                <p className="text-xs font-semibold text-gray-700">Discharge criteria</p>
                {panel.dischargeCriteria.map(d => (
                  <label key={d} className="flex items-start gap-2 text-xs text-gray-700">
                    <input type="checkbox" checked={!!r.discharge?.[d]} onChange={e => set(i, { discharge: { ...(r.discharge || {}), [d]: e.target.checked } })} />
                    <span>{d}</span>
                  </label>
                ))}
                {panel.dischargeCriteria.every(d => r.discharge?.[d]) && <p className="text-xs text-emerald-700 font-medium">All criteria met: consider discharge from follow-up for {shortLabel(r.label)}.</p>}
              </div>
            )}
          </div>
        );
      })}

      <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 space-y-2" data-testid="next-review">
        <p className="text-sm font-semibold text-sky-900">Next review</p>
        {suggested && <p className="text-xs text-sky-900">Suggested: in {suggested.days} days ({fmtDay(suggested.date)}) — {suggested.basis} review interval (the shortest of the conditions).</p>}
        <div className="flex flex-wrap items-center gap-2">
          <input type="date" aria-label="Next review date" className="rounded border border-gray-300 px-2 py-1 text-sm" value={nextReview?.date || ''}
            onChange={e => {
              if (!e.target.value) { onNextReview(undefined); return; }
              const [y, m, d] = e.target.value.split('-').map(Number);
              const days = Math.max(0, Math.round((new Date(y, m - 1, d).getTime() - new Date(new Date(at).toDateString()).getTime()) / 86_400_000));
              onNextReview({ days, date: e.target.value, basis: nextReview?.basis || suggested?.basis || 'Clinician', edited: e.target.value !== suggested?.date });
            }} />
          {suggested && nextReview?.date !== suggested.date && <button type="button" className="text-xs underline" onClick={() => onNextReview(suggested)}>Use the suggestion</button>}
          {onAddToPlan && nextReview && <button type="button" onClick={onAddToPlan} className="px-2.5 py-1 text-xs rounded border border-sky-700 text-sky-800">Add to the treatment plan (books with the plan)</button>}
        </div>
        {!onAddToPlan && nextReview && <p className="text-[11px] text-gray-500">To book it, open the treatment plan below; the date is also shown on Today until an appointment is made.</p>}
      </div>
    </Section>
  );
};

export default ConditionFollowUpSection;
