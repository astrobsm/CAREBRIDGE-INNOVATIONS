/**
 * Medicines in the home care plan, from the patient's real prescriptions
 * (owner, 18 Dec 2026): the active lines grouped by category, each marked as
 * given by a team member, the family or the patient. A team member's medicine
 * goes on their visit checklist; the family's (and the patient's own) on the
 * family link. New medicines are prescribed with the shared PrescribeForm, so
 * the allergy, interaction and dose checks run.
 *
 * The plan keeps a copy of each line (careTasks, kind 'medicine'), so the plan
 * PDF and the links do not change under a signature when prescriptions do.
 */
import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pill, Plus, Trash2 } from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import { Sheet } from '../../../components/motion';
import { categoryLabel, categoryOfDrug } from '../../../data/prescribingCatalogue';
import { rxOf } from '../medicines';
import PrescribeForm from '../../medications/components/PrescribeForm';
import { canPrescribe } from '../../medications/prescribe';
import { lineText, patientLines, type RxLine } from '../../medications/lines';
import { FAMILY, SELF, isHivMedicine, newMedicineTask, taskLine, type CareTask } from '../careTasks';
import { activeMembers } from '../fees';
import { TEAM_ROLE_LABEL, type HomeCareEnrolment } from '../types';
import { OWNER_CONFIRMED } from '../careTaskProtocol';
import { Select, btn } from './ui';

const courseText = (l: RxLine) => {
  if (l.courseAssumed) return '';
  if (l.daysLeft === 0) return 'last day';
  return l.daysLeft != null ? `${l.daysLeft} day${l.daysLeft === 1 ? '' : 's'} left` : '';
};

export default function MedicinesEditor({ e, tasks, onChange }: { e: HomeCareEnrolment; tasks: CareTask[]; onChange: (t: CareTask[]) => void }) {
  const { user } = useAuth();
  const [prescribing, setPrescribing] = useState(false);
  const data = useLiveQuery(async () => ({
    rx: await db.prescriptions.where('patientId').equals(e.patientId).toArray(),
    patient: await db.patients.get(e.patientId),
  }), [e.patientId]);
  const lines = useMemo(() => patientLines(data?.rx ?? [], new Date()), [data]);
  const active = lines.active;
  const meds = tasks.filter(t => t.kind === 'medicine' && t.rx);
  const byKey = new Map(meds.map(t => [t.rx!.key, t]));
  const activeKeys = new Set(active.map(l => l.key));
  const ended = meds.filter(t => !activeKeys.has(t.rx!.key));
  const who = [
    { id: '', label: 'Not in the home plan' },
    ...activeMembers(e.team).map(m => ({ id: m.id, label: `${m.name || 'Team member'} (${TEAM_ROLE_LABEL[m.role] ?? m.role})` })),
    { id: FAMILY, label: 'Family' },
    { id: SELF, label: 'Patient (takes it themselves)' },
  ];
  const groups = useMemo(() => {
    const g = new Map<string, RxLine[]>();
    for (const l of active) { const c = l.med.category || categoryOfDrug(l.med.name) || 'others'; g.set(c, [...(g.get(c) ?? []), l]); }
    return [...g.entries()].map(([c, ls]) => ({ c, label: categoryLabel(c) || 'Other medicines', ls })).sort((a, b) => a.label.localeCompare(b.label));
  }, [active]);

  const setGiver = (l: RxLine, doneBy: string) => {
    const cur = byKey.get(l.key);
    if (!doneBy) { onChange(tasks.filter(t => t !== cur)); return; }
    if (cur) onChange(tasks.map(t => (t === cur ? { ...t, doneBy, rx: rxOf(l) } : t)));
    else onChange([...tasks, newMedicineTask(rxOf(l), doneBy)]);
  };

  return (
    <div className="space-y-2" data-testid="hc-medicines">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold">Medicines at home (from the prescriptions)</p>
        {canPrescribe(user) && (
          <button type="button" className={btn} onClick={() => setPrescribing(true)} disabled={!data?.patient} data-testid="hc-med-prescribe">
            <Plus size={16} className="inline" /> Prescribe
          </button>
        )}
      </div>
      <p className="text-xs text-gray-500">
        Choose who gives each medicine. A team member&apos;s medicines go on their visit checklist; the family&apos;s and the patient&apos;s own go on the family link to tick off.
        {!OWNER_CONFIRMED && <span className="text-amber-700"> The home steps for giving medicines are a draft, awaiting clinical sign-off.</span>}
      </p>
      {data && active.length === 0 && <p className="text-sm text-gray-600">No active prescriptions. Prescribe here, or on the patient&apos;s Medications tab.</p>}
      {groups.map(g => (
        <div key={g.c} className="space-y-1" data-testid={`hc-med-group-${g.c}`}>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{g.label}</p>
          {g.ls.map(l => {
            const t = byKey.get(l.key);
            const hivHome = t && isHivMedicine(t) && (t.doneBy === FAMILY || t.doneBy === SELF);
            return (
              <div key={l.key} className="rounded-lg border border-gray-200 p-2 grid grid-cols-1 sm:grid-cols-[1fr_16rem] gap-2 items-end" data-testid="hc-med-line">
                <div className="text-sm">
                  <p className="font-medium"><Pill size={14} className="inline mr-1 text-teal-700" />{lineText(l.med)}{l.med.duration ? `, for ${l.med.duration}` : ''}</p>
                  <p className="text-xs text-gray-500">{[courseText(l), l.med.instructions].filter(Boolean).join(' · ')}</p>
                  {hivHome && <p className="text-xs text-amber-800">Not shown on the family link (HIV privacy): agree how it is given with the patient.</p>}
                </div>
                <Select label="Given by" value={t?.doneBy ?? ''} options={who} onChange={v => setGiver(l, v)} />
              </div>
            );
          })}
        </div>
      ))}
      {ended.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-2 space-y-1" data-testid="hc-med-ended">
          <p className="text-sm font-medium text-amber-900">Stopped or course finished: remove from the home plan</p>
          {ended.map(t => (
            <div key={t.id} className="flex items-center justify-between gap-2 text-sm">
              <span>{taskLine(t).replace(/^Medicine: /, '')}</span>
              <button type="button" className={btn} aria-label={`Remove ${t.rx!.name}`} onClick={() => onChange(tasks.filter(x => x !== t))}><Trash2 size={16} /></button>
            </div>
          ))}
        </div>
      )}
      <Sheet open={prescribing} onClose={() => setPrescribing(false)} label="New prescription" size="3xl" scroll="content" closeOnBackdrop={false}>
        {() => (data?.patient && prescribing ? (
          <PrescribeForm patient={data.patient} active={active} note="Home care plan."
            onDone={() => setPrescribing(false)} onCancel={() => setPrescribing(false)} />
        ) : null)}
      </Sheet>
    </div>
  );
}
