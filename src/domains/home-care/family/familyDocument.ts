/**
 * What the family link shows, built on the coordinator's device and frozen
 * with the link: the family's care tasks with their steps, the warning signs,
 * who to call. Minimum necessary: the patient's first name only, never HIV.
 * Pure.
 */

import { hashOf } from '../../surgery/preop/sha256';
import { ageProfile } from '../ageProfile';
import { familyLinkTasks, frequencyLabel, taskSteps, taskTitle } from '../careTasks';
import { VITALS_DEFAULT } from '../careTaskProtocol';
import { mentionsHiv } from '../conditions';
import { coordinatorOf, type PatientBasics } from '../documents';
import type { HomeCareEnrolment, HomeCareSettings } from '../types';
import { EVERY_HOURS, type FamilyLinkDocument, type FamilyLinkSnapshot } from './familyTypes';

export function familyDocument(e: HomeCareEnrolment, p: PatientBasics, s: HomeCareSettings, now: Date): FamilyLinkDocument {
  // HIV medicines are never on the family link (minimum necessary).
  const tasks = familyLinkTasks(e).map(t => ({
    id: t.id,
    kind: t.kind,
    title: taskTitle(t),
    frequencyLabel: frequencyLabel(t.frequency),
    everyHours: EVERY_HOURS[t.frequency] ?? null,
    steps: taskSteps(t).filter(x => !mentionsHiv(x)),
    // Vital signs: the readings the plan asks for (the family page shows a box for each).
    ...(t.kind === 'vitals' ? { items: [...(t.items?.length ? t.items : VITALS_DEFAULT)] } : {}),
  }));
  const warningSigns = (e.plan?.escalation ?? [])
    .filter(r => r.sign?.trim() && !mentionsHiv(`${r.sign} ${r.action ?? ''}`))
    .slice(0, 40)
    .map(r => ({ sign: r.sign.trim(), action: (r.action ?? '').trim() }));
  return {
    kind: 'family_tasks',
    practice: { name: s.practiceName, phone: s.practicePhone || undefined },
    patient: { firstName: (p.firstName ?? '').trim() || 'the patient', ageGroup: ageProfile(p.dateOfBirth, now).group },
    tasks,
    warningSigns,
    coordinator: coordinatorOf(e),
    emergencyNumber: s.emergencyNumber || '112',
  };
}

const plain = <T,>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

export function familySnapshotOf(doc: FamilyLinkDocument, now: Date): FamilyLinkSnapshot {
  const d = plain(doc);
  return { v: 1, kind: 'family_tasks', snapshotAt: now.toISOString(), contentHash: hashOf(d), document: d };
}
