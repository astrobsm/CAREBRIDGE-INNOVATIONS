/**
 * One row per wound at the sites chosen in "Site(s)": side, stage (the
 * complaint's scale: depth, NPIAP stage or Wagner grade) and clinical phase.
 * Two wounds at one site (both heels) are two rows: "Another wound here".
 * Stored as readable strings (clerking/woundSites.ts).
 */
import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Question } from '../../clerking/types';
import { ULCER_PHASES, ULCER_PHASE_HINT, WOUND_ROW_SIDES, woundRows, woundRowsValue, type WoundRow } from '../../clerking/woundSites';

const sel = 'w-full rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500';

export const WoundRowsField: React.FC<{
  q: Question;
  value: unknown;
  chosenSites: string[];
  offeredSites: string[];
  onChange: (v: string[] | undefined) => void;
}> = ({ q, value, chosenSites, offeredSites, onChange }) => {
  const { rows, unread } = woundRows(value, chosenSites, offeredSites);
  const stages = q.options ?? [];
  const save = (next: WoundRow[], keep = unread) => onChange(woundRowsValue(next, keep));
  const set = (i: number, patch: Partial<WoundRow>) => save(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const countAt = (site: string) => rows.filter(r => r.site === site).length;

  return (
    <div className="sm:col-span-2" data-testid="clerk-wound-rows">
      <span className="block text-xs font-medium mb-1 text-gray-600">{q.label}</span>
      <div className="space-y-2">
        {rows.map((r, i) => {
          const stageOpts = r.stage && !stages.includes(r.stage) ? [r.stage, ...stages] : stages;
          return (
            <div key={`${r.site}-${i}`} className="rounded-lg border border-gray-200 p-2" data-testid="clerk-wound-row">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="text-sm font-medium text-gray-800">{r.site}</span>
                <span className="flex gap-1">
                  <button type="button" className="inline-flex items-center gap-1 rounded-md border border-gray-300 px-2 py-0.5 text-xs text-gray-700 hover:border-green-500"
                    onClick={() => save([...rows.slice(0, i + 1), { site: r.site }, ...rows.slice(i + 1)])} data-testid="clerk-wound-another">
                    <Plus size={12} /> Another wound here
                  </button>
                  {countAt(r.site) > 1 && (
                    <button type="button" aria-label={`Remove this ${r.site} wound`} className="rounded-md border border-gray-300 px-1.5 py-0.5 text-gray-600 hover:border-red-400"
                      onClick={() => save(rows.filter((_, j) => j !== i))}>
                      <Trash2 size={12} />
                    </button>
                  )}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <label className="block">
                  <span className="block text-[11px] text-gray-500">Side</span>
                  <select className={sel} aria-label={`${r.site}: side`} value={r.side ?? ''} onChange={e => set(i, { side: e.target.value || undefined })}>
                    <option value="">— select —</option>
                    {WOUND_ROW_SIDES.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[11px] text-gray-500">Stage</span>
                  <select className={sel} aria-label={`${r.site}: stage`} value={r.stage ?? ''} onChange={e => set(i, { stage: e.target.value || undefined })}>
                    <option value="">— select —</option>
                    {stageOpts.map(s => <option key={s} value={s}>{s}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="block text-[11px] text-gray-500">Clinical phase</span>
                  <select className={sel} aria-label={`${r.site}: clinical phase`} value={r.phase ?? ''} onChange={e => set(i, { phase: e.target.value || undefined })}>
                    <option value="">— select —</option>
                    {ULCER_PHASES.map(p => <option key={p} value={p}>{p} — {ULCER_PHASE_HINT[p]}</option>)}
                  </select>
                </label>
              </div>
            </div>
          );
        })}
        {unread.map(t => (
          <div key={t} className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-sm">
            <span>{t}</span>
            <button type="button" aria-label={`Remove ${t}`} className="text-gray-600" onClick={() => save(rows, unread.filter(x => x !== t))}><Trash2 size={12} /></button>
          </div>
        ))}
      </div>
      {q.hint && <span className="block text-[11px] text-gray-400 mt-0.5">{q.hint}</span>}
    </div>
  );
};
