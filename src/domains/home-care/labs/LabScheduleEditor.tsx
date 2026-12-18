/**
 * Lab tests and swabs in the plan: which test, how often, from which day, and
 * who takes the sample. Each makes a lab request on the Laboratory page the
 * day before it is due (labRequestService.ts).
 */
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { activeMembers } from '../fees';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment } from '../types';
import { Select, Text, btn } from '../components/ui';
import { HOME_LAB_TESTS, LAB_EVERY, LEAD_DAYS, OWNER_CONFIRMED, labTestOf, type LabScheduleItem } from './labProtocol';
import { labLine, newLabItem, nextDue, todayInLagos, unassignedLabs } from './labSchedule';
import { dayLabel } from '../visits/schedule';

export default function LabScheduleEditor({ e, items, onChange }: { e: HomeCareEnrolment; items: LabScheduleItem[]; onChange: (x: LabScheduleItem[]) => void }) {
  const [adding, setAdding] = useState('');
  const today = todayInLagos();
  const who = [
    { id: '', label: 'The lab (or the patient goes to the lab)' },
    ...activeMembers(e.team).map(m => ({ id: m.id, label: `${m.name || 'Team member'} (${TEAM_ROLE_LABEL[m.role] ?? m.role})` })),
  ];
  const set = (id: string, patch: Partial<LabScheduleItem>) => onChange(items.map(x => (x.id === id ? { ...x, ...patch } : x)));
  const orphans = new Set(unassignedLabs({ plan: { labSchedule: items }, team: e.team }).map(i => i.id));
  const collector = (e.team ?? []).find(m => m.role === 'phlebotomist' || m.role === 'nurse');

  return (
    <div className="space-y-2" data-testid="hc-lab-schedule">
      <div className="flex flex-wrap items-baseline gap-2">
        <p className="text-sm font-semibold">Lab tests and swabs</p>
        {!OWNER_CONFIRMED && <span className="text-xs text-amber-700">The list of tests is a draft, awaiting clinical sign-off.</span>}
      </div>
      <p className="text-xs text-gray-500">Each test makes a lab request on the Laboratory page {LEAD_DAYS === 1 ? 'the day' : `${LEAD_DAYS} days`} before it is due, while care is active. Results show as trend charts on this page.</p>
      {items.map(x => {
        const t = labTestOf(x.test);
        const next = nextDue(x, today);
        return (
          <div key={x.id} className={`rounded-lg border p-2 space-y-2 ${orphans.has(x.id) ? 'border-red-300' : 'border-gray-200'}`} data-testid={`hc-lab-${x.test}`}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium">{labLine(e, x)}</p>
              <button type="button" className={btn} aria-label={`Remove ${t?.label ?? x.test}`} onClick={() => onChange(items.filter(y => y.id !== x.id))}><Trash2 size={16} /></button>
            </div>
            {orphans.has(x.id) && <p className="text-xs text-red-700">The team member taking the sample is no longer on the team. Choose who takes it.</p>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <Select label="How often" value={x.every} options={LAB_EVERY.map(f => ({ id: f.id, label: f.label }))} onChange={v => set(x.id, { every: v })} />
              <Text label={x.every === 'once' ? 'Due on' : 'First due on'} type="date" value={x.firstDue} onChange={v => set(x.id, { firstDue: v })} />
              <Select label="Sample taken by" value={x.collectedBy ?? ''} options={who} onChange={v => set(x.id, { collectedBy: v || undefined })} />
              {t?.needsSite && <Text label="Wound site" value={x.site} onChange={v => set(x.id, { site: v })} placeholder="e.g. sacrum, right heel" />}
            </div>
            <Text label="Note for the lab (optional)" value={x.note} onChange={v => set(x.id, { note: v })} />
            <p className="text-xs text-gray-500">{next ? `Next due ${dayLabel(next)}.` : 'No more due dates.'}</p>
          </div>
        );
      })}
      <div className="flex flex-wrap items-end gap-2">
        <div className="min-w-[14rem]"><Select label="Add a lab test" value={adding} options={HOME_LAB_TESTS.map(t => ({ id: t.id, label: t.label }))} onChange={v => setAdding(v)} /></div>
        <button type="button" className={btn} disabled={!adding} data-testid="hc-lab-add"
          onClick={() => { if (!adding) return; const x = newLabItem(adding, today); if (collector) x.collectedBy = collector.id; onChange([...items, x]); setAdding(''); }}>
          <Plus size={16} className="inline" /> Add
        </button>
      </div>
    </div>
  );
}
