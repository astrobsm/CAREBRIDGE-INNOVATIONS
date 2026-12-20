/**
 * A section of lines done on a schedule (investigations, nursing care, risk
 * assessment, monitoring, physiotherapy, nutrition monitoring): pick from the
 * catalogue (search, or browse by group) or type one in; each line then has
 * how often, from when, and a note. All editable.
 */
import { useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { PLAN_EVERY, type PlanEvery } from '../frequency';
import type { PlanOption } from '../catalogues';
import type { ScheduledLine } from '../types';
import { btnCls, Field, inputCls, Select } from './ui';

const EVERY_OPTIONS = PLAN_EVERY.map(e => ({ id: e.id, label: e.label }));

export function ScheduledList({ name, lines, options, onChange, newId, testId, defaultEvery = 'daily' }: {
  name: string;
  lines: ScheduledLine[];
  options: PlanOption[];
  onChange: (next: ScheduledLine[]) => void;
  newId: () => string;
  testId: string;
  defaultEvery?: PlanEvery;
}) {
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const groups = useMemo(() => [...new Set(options.map(o => o.group).filter(Boolean) as string[])], [options]);
  const have = new Set(lines.map(l => l.key));
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return options
      .filter(o => (!group || o.group === group) && words.every(w => o.label.toLowerCase().includes(w)))
      .slice(0, group || words.length ? 80 : 12);
  }, [options, q, group]);

  const add = (o: PlanOption) => {
    if (have.has(o.key)) return;
    onChange([...lines, { id: newId(), key: o.key, label: o.label, every: o.every }]);
  };
  const addTyped = () => {
    const label = q.trim();
    if (!label) return;
    onChange([...lines, { id: newId(), key: `free:${label.toLowerCase()}`, label, every: defaultEvery }]);
    setQ('');
  };
  const set = (id: string, patch: Partial<ScheduledLine>) => onChange(lines.map(l => (l.id === id ? { ...l, ...patch } : l)));

  return (
    <div className="space-y-2" data-testid={testId}>
      {lines.map(l => (
        <div key={l.id} className="rounded-lg border border-gray-200 p-2" data-testid={`${testId}-line`}>
          <div className="mb-1.5 flex items-start justify-between gap-2">
            <p className="text-sm font-medium text-gray-900">{l.label}</p>
            <button type="button" className={btnCls} aria-label={`Remove ${l.label}`} onClick={() => onChange(lines.filter(x => x.id !== l.id))}><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[12rem_10rem_1fr]">
            <Field label="How often">
              <Select label={`${l.label}: how often`} value={l.every} placeholder={null} options={EVERY_OPTIONS} onChange={v => set(l.id, { every: v as PlanEvery })} />
            </Field>
            <Field label="From">
              <input type="date" className={inputCls} aria-label={`${l.label}: from`} value={l.from ?? ''} onChange={e => set(l.id, { from: e.target.value || undefined })} />
            </Field>
            <Field label="Note">
              <input className={inputCls} aria-label={`${l.label}: note`} value={l.note ?? ''} maxLength={500} onChange={e => set(l.id, { note: e.target.value || undefined })} />
            </Field>
          </div>
        </div>
      ))}
      <div className="rounded-lg border border-dashed border-gray-300 p-2">
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_14rem]">
          <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder={`Search or type ${name.toLowerCase()}…`} aria-label={`Search ${name}`}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (shown.length === 1) add(shown[0]); else addTyped(); } }} data-testid={`${testId}-search`} />
          {groups.length > 1 && <Select label={`${name} group`} value={group} options={groups.map(g => ({ id: g, label: g }))} placeholder="All groups" onChange={setGroup} />}
        </div>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {shown.map(o => (
            <button key={o.key} type="button" disabled={have.has(o.key)} title={o.hint} onClick={() => add(o)} data-testid={`${testId}-option`}
              className="rounded-full border border-gray-300 bg-white px-2.5 py-1 text-xs text-gray-700 hover:border-primary-400 disabled:border-primary-200 disabled:bg-primary-50 disabled:text-primary-700">
              {have.has(o.key) ? '✓ ' : '+ '}{o.label}
            </button>
          ))}
          {q.trim() && (
            <button type="button" className={btnCls} onClick={addTyped} data-testid={`${testId}-typed`}><Plus className="h-3.5 w-3.5" /> Add "{q.trim()}"</button>
          )}
        </div>
      </div>
    </div>
  );
}
