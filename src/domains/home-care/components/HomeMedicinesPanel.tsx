/**
 * On the enrolment page: the plan's medicines by category, who gives each,
 * and where each course stands (day n of N). Flags an antibiotic course that
 * ends within a day or has ended, and a medicine whose prescription has
 * stopped, for review. How often doses were given is in the duties panel
 * (staff) and the family tasks panel (family and patient).
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { patientLines } from '../../medications/lines';
import { courseState, doneByName, medicineTasksByCategory, taskLine } from '../careTasks';
import { MED_FLAG_TEXT, medicineFlag } from '../medicines';
import type { HomeCareEnrolment } from '../types';

export default function HomeMedicinesPanel({ e }: { e: HomeCareEnrolment }) {
  const rx = useLiveQuery(() => db.prescriptions.where('patientId').equals(e.patientId).toArray(), [e.patientId]);
  const groups = medicineTasksByCategory(e);
  if (!groups.length) return null;
  const now = new Date();
  const activeKeys = rx ? new Set(patientLines(rx, now).active.map(l => l.key)) : null;
  return (
    <div className="rounded-xl border border-gray-200 p-2 space-y-2" data-testid="hc-medicines-panel">
      <p className="font-semibold text-sm">Medicines in the plan</p>
      {groups.map(g => (
        <div key={g.category}>
          <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{g.label}</p>
          <ul className="text-sm divide-y">
            {g.tasks.map(t => {
              const c = courseState(t, now);
              const flag = medicineFlag(t, activeKeys, now);
              return (
                <li key={t.id} className="py-1 flex flex-wrap justify-between gap-2" data-testid="hc-med-row">
                  <span>{taskLine(t).replace(/^Medicine: /, '')} <span className="text-gray-500">· {doneByName(e, t.doneBy)}</span></span>
                  <span className={flag ? 'text-red-700 font-medium' : 'text-gray-600'}>
                    {c && !c.ended ? `day ${c.day} of ${c.of}` : ''}{flag ? `${c && !c.ended ? ' · ' : ''}${MED_FLAG_TEXT[flag]}` : ''}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </div>
  );
}
