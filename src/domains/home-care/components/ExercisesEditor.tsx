/**
 * Physiotherapy exercises in the plan, chosen from the library
 * (physioProtocol.ts, draft until the owner confirms): how much, which side,
 * how often, and who does it with the patient (the physiotherapist, another
 * team member, or the family). Kept in plan.careTasks (kind 'exercise'), so a
 * team member's exercises go on their visit checklist and the family's on the
 * family link, tracked like every care task.
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { FAMILY, frequencyLabel, newExerciseTask, taskLine, taskSteps, unassignedTasks, type CareTask, type TaskExercise } from '../careTasks';
import { FREQUENCIES_FOR } from '../careTaskProtocol';
import { activeMembers } from '../fees';
import { EXERCISE_GROUPS, EXERCISE_SIDES, EXERCISES, OWNER_CONFIRMED, exerciseOf } from '../physioProtocol';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment } from '../types';
import { Num, Select, Text, btn } from './ui';

export default function ExercisesEditor({ e, tasks, onChange }: { e: HomeCareEnrolment; tasks: CareTask[]; onChange: (t: CareTask[]) => void }) {
  const [adding, setAdding] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const mine = tasks.filter(t => t.kind === 'exercise' && t.exercise);
  const who = [
    ...activeMembers(e.team).map(m => ({ id: m.id, label: `${m.name || 'Team member'} (${TEAM_ROLE_LABEL[m.role] ?? m.role})` })),
    { id: FAMILY, label: 'Family' },
  ];
  const physio = activeMembers(e.team).find(m => m.role === 'physiotherapist');
  const orphans = new Set(unassignedTasks({ plan: { careTasks: mine }, team: e.team }).map(t => t.id));
  const set = (id: string, patch: Partial<CareTask>) => onChange(tasks.map(t => (t.id === id ? { ...t, ...patch } : t)));
  const setX = (t: CareTask, patch: Partial<TaskExercise>) => set(t.id, { exercise: { ...t.exercise!, ...patch } });
  // A cleared box keeps the old value until a number is typed.
  const num = (t: CareTask, key: 'sets' | 'reps' | 'holdSeconds', max: number) => (v: number | undefined) => {
    if (v == null || !Number.isFinite(v)) return;
    setX(t, { [key]: Math.max(1, Math.min(max, Math.round(v))) });
  };
  const options = EXERCISE_GROUPS.flatMap(g => EXERCISES.filter(x => x.group === g.id).map(x => ({ id: x.id, label: `${g.label}: ${x.label}` })));

  return (
    <div className="space-y-2" data-testid="hc-exercises">
      <div className="flex flex-wrap items-baseline gap-2">
        <p className="text-sm font-semibold">Physiotherapy exercises</p>
        {!OWNER_CONFIRMED && <span className="text-xs text-amber-700">The exercises and their steps are a draft, awaiting clinical sign-off.</span>}
      </div>
      <p className="text-xs text-gray-500">Each exercise goes on the visit checklist of the team member who does it, or on the family link. The steps and safety rules travel with it.</p>
      {mine.map(t => {
        const x = exerciseOf(t.exercise!.id);
        return (
          <div key={t.id} className={`rounded-lg border p-2 space-y-2 ${orphans.has(t.id) ? 'border-red-300' : 'border-gray-200'}`} data-testid={`hc-exercise-${t.exercise!.id}`}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium">{taskLine(t)}</p>
              <button type="button" className={btn} aria-label={`Remove ${x?.label ?? 'exercise'}`} onClick={() => onChange(tasks.filter(y => y.id !== t.id))}><Trash2 size={16} /></button>
            </div>
            {orphans.has(t.id) && <p className="text-xs text-red-700">Not assigned: the team member is no longer on the team. Choose who does it.</p>}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="col-span-2"><Select label="Done with the patient by" value={t.doneBy} options={who} onChange={v => set(t.id, { doneBy: v })} /></div>
              <div className="col-span-2"><Select label="How often" value={t.frequency} options={FREQUENCIES_FOR.exercise.map(id => ({ id, label: frequencyLabel(id) }))} onChange={v => set(t.id, { frequency: v })} /></div>
              <Num label="Sets" value={t.exercise!.sets} onChange={num(t, 'sets', 10)} />
              {x?.reps != null && <Num label="Times in a set" value={t.exercise!.reps} onChange={num(t, 'reps', 100)} />}
              {x?.holdSeconds != null && <Num label="Hold (seconds)" value={t.exercise!.holdSeconds} onChange={num(t, 'holdSeconds', 60)} />}
              {x?.sided && <Select label="Side" value={t.exercise!.side ?? 'both'} options={EXERCISE_SIDES.map(s => ({ id: s.id, label: s.label }))} onChange={v => setX(t, { side: v })} />}
            </div>
            <Text label="Note (optional)" value={t.note} onChange={v => set(t.id, { note: v })} placeholder="e.g. walk to the gate and back" />
            <button type="button" className="text-sm underline" onClick={() => setOpen(open === t.id ? null : t.id)}>{open === t.id ? 'Hide the steps' : 'Show the steps'}</button>
            {open === t.id && <ol className="list-decimal pl-5 text-sm space-y-0.5">{taskSteps(t).map(s => <li key={s}>{s}</li>)}</ol>}
          </div>
        );
      })}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[16rem]"><Select label="Add an exercise" value={adding} options={options} onChange={v => setAdding(v)} /></div>
        <button type="button" className={btn} disabled={!adding} data-testid="hc-exercise-add"
          onClick={() => { if (!adding) return; const t = newExerciseTask(adding, physio?.id ?? FAMILY); onChange([...tasks, t]); setOpen(t.id); setAdding(''); }}>
          <Plus size={16} className="inline" /> Add
        </button>
      </div>
    </div>
  );
}
