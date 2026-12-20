/**
 * Care tasks in the plan, chosen from drop-downs: wound care (formulary
 * products, site, how often), turning, mouth care, continence care and vital
 * signs; each assigned to a team member or the family, with the standard
 * steps shown (careTaskProtocol.ts, draft until the owner confirms).
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { WOUND_FORMULARY } from '../../../data/woundFormulary';
import { ADDABLE_TASK_KINDS, CARE_TASK_LABEL, FREQUENCIES_FOR, OWNER_CONFIRMED, type CareTaskKind } from '../careTaskProtocol';
import { FAMILY, frequencyLabel, itemsFor, newCareTask, taskLine, taskSteps, unassignedTasks, type CareTask } from '../careTasks';
import { activeMembers } from '../fees';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment } from '../types';
import { Select, Text, Toggle, btn } from './ui';

export default function CareTasksEditor({ e, tasks, onChange }: { e: HomeCareEnrolment; tasks: CareTask[]; onChange: (t: CareTask[]) => void }) {
  const [adding, setAdding] = useState<CareTaskKind | ''>('');
  const [open, setOpen] = useState<string | null>(null);
  const who = [
    ...activeMembers(e.team).map(m => ({ id: m.id, label: `${m.name || 'Team member'} (${TEAM_ROLE_LABEL[m.role] ?? m.role})` })),
    { id: FAMILY, label: 'Family' },
  ];
  const set = (id: string, patch: Partial<CareTask>) => onChange(tasks.map(t => (t.id === id ? { ...t, ...patch } : t)));
  const toggle = (list: string[] | undefined, id: string, on: boolean) => (on ? [...new Set([...(list ?? []), id])] : (list ?? []).filter(x => x !== id));
  const orphans = new Set(unassignedTasks({ plan: { careTasks: tasks }, team: e.team }).map(t => t.id));

  return (
    <div className="space-y-2" data-testid="hc-care-tasks">
      <div className="flex flex-wrap items-baseline gap-2">
        <p className="text-sm font-semibold">Care tasks: who does what, how often</p>
        {!OWNER_CONFIRMED && <span className="text-xs text-amber-700">Standard steps are a draft, awaiting clinical sign-off.</span>}
      </div>
      <p className="text-xs text-gray-500">A team member&apos;s tasks go on their visit checklist and are tracked visit by visit. Family tasks are listed in the plan the family receives.</p>
      {/* Medicines and exercises have their own editors but are kept in the same list. */}
      {tasks.filter(t => t.kind !== 'medicine' && t.kind !== 'exercise').map(t => (
        <div key={t.id} className={`rounded-lg border p-2 space-y-2 ${orphans.has(t.id) ? 'border-red-300' : 'border-gray-200'}`} data-testid={`hc-care-task-${t.kind}`}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-sm font-medium">{taskLine(t)}</p>
            <button type="button" className={btn} aria-label={`Remove ${CARE_TASK_LABEL[t.kind]}`} onClick={() => onChange(tasks.filter(x => x.id !== t.id))}><Trash2 size={16} /></button>
          </div>
          {orphans.has(t.id) && <p className="text-xs text-red-700">Not assigned: the team member is no longer on the team. Choose who does it.</p>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Select label="Done by" value={t.doneBy} options={who} onChange={v => set(t.id, { doneBy: v })} />
            <Select label="How often" value={t.frequency} options={FREQUENCIES_FOR[t.kind].map(id => ({ id, label: frequencyLabel(id) }))} onChange={v => set(t.id, { frequency: v })} />
            {t.kind === 'wound' && <Text label="Wound site" value={t.site} onChange={v => set(t.id, { site: v })} placeholder="e.g. sacrum, right heel" />}
          </div>
          {t.kind === 'wound' && (
            <fieldset className="text-sm"><legend className="font-medium">Dressing products (unit formulary)</legend>
              {WOUND_FORMULARY.map(p => (
                <Toggle key={p.id} checked={(t.products ?? []).includes(p.id)} onChange={on => set(t.id, { products: WOUND_FORMULARY.map(x => x.id).filter(id => (id === p.id ? on : (t.products ?? []).includes(id))) })}>
                  {p.name} <span className="text-xs text-gray-500">({p.use})</span>
                </Toggle>
              ))}
            </fieldset>
          )}
          {itemsFor(t.kind).length > 0 && (
            <fieldset className="text-sm"><legend className="font-medium">{t.kind === 'vitals' ? 'Record' : 'Materials'}</legend>
              <div className="grid grid-cols-1 sm:grid-cols-2">
                {itemsFor(t.kind).map(m => <Toggle key={m.id} checked={(t.items ?? []).includes(m.id)} onChange={on => set(t.id, { items: toggle(t.items, m.id, on) })}>{m.label}</Toggle>)}
              </div>
            </fieldset>
          )}
          <Text label="Note (optional)" value={t.note} onChange={v => set(t.id, { note: v })} />
          <button type="button" className="text-sm underline" onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Hide the steps' : 'Show the steps'}</button>
          {open === t.id && <ol className="list-decimal pl-5 text-sm space-y-0.5" data-testid="hc-care-task-steps">{taskSteps(t).map(s => <li key={s}>{s}</li>)}</ol>}
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem]"><Select label="Add a care task" value={adding} options={ADDABLE_TASK_KINDS.map(id => ({ id, label: CARE_TASK_LABEL[id] }))} onChange={v => setAdding(v)} /></div>
        <button type="button" className={btn} disabled={!adding} data-testid="hc-care-task-add"
          onClick={() => { if (!adding) return; const t = newCareTask(adding, adding === 'reposition' || adding === 'continence' || adding === 'feeding' || adding === 'fluids' ? FAMILY : who[0].id); onChange([...tasks, t]); setOpen(t.id); setAdding(''); }}>
          <Plus size={16} className="inline" /> Add
        </button>
      </div>
    </div>
  );
}
