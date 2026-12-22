/**
 * The Today screen's "doses overdue" tasks: one per admitted patient with a
 * dose more than an hour late on today's chart ("3 doses overdue: Ceftriaxone
 * 08:00, Paracetamol 08:00 +1"), linking to the patient's Medications tab.
 * Pure: today's chart is reconciled in memory (nothing is written), so a
 * medicine prescribed since the chart was last opened counts too.
 */
import type { Admission, Prescription } from '../../types';
import type { DailyMedicationChart } from '../medication-chart/types';
import { patientLines } from './lines';
import { pickDayChart, reconcileChart } from './chart';
import { chartDoses, overdueSummary, type DoseSlot } from './doses';

export interface MedicationTask {
  key: string;
  source: 'medication_overdue';
  title: string;
  patientId: string;
  why: string;
  dueDay: string;
  href: string;
  overdue: true;
}

export interface OverdueInput {
  admissions: Pick<Admission, 'id' | 'patientId' | 'status' | 'wardName' | 'bedNumber' | 'hospitalId'>[];
  prescriptions: Prescription[];
  charts: DailyMedicationChart[];
  now: Date;
  /** The day key of `now` (yyyy-MM-dd). */
  today: string;
}

/** Today's overdue doses for one patient, from the reconciled chart. */
export function overdueDosesFor(patientId: string, prescriptions: Prescription[], charts: DailyMedicationChart[], now: Date, admission?: { id?: string; hospitalId?: string }): DoseSlot[] {
  const lines = patientLines(prescriptions.filter(p => p.patientId === patientId), now).all;
  const existing = pickDayChart(charts, patientId, now);
  const { chart } = reconcileChart(existing, lines, {
    patientId, hospitalId: admission?.hospitalId, admissionId: admission?.id, day: now, now, newId: (() => { let n = 0; return () => `tmp-${n++}`; })(),
  });
  return chartDoses(chart, now).overdue;
}

export function medicationOverdueTasks(i: OverdueInput): MedicationTask[] {
  const out: MedicationTask[] = [];
  const seen = new Set<string>();
  for (const a of i.admissions) {
    if (a.status !== 'active' || seen.has(a.patientId)) continue;
    seen.add(a.patientId);
    const overdue = overdueDosesFor(a.patientId, i.prescriptions, i.charts, i.now, a);
    if (!overdue.length) continue;
    const n = overdue.length;
    out.push({
      key: `med-overdue:${a.patientId}`, source: 'medication_overdue', patientId: a.patientId,
      title: `${n} dose${n === 1 ? '' : 's'} overdue: ${overdueSummary(overdue)}`,
      why: ['Medication chart', a.wardName, a.bedNumber && `Bed ${a.bedNumber}`].filter(Boolean).join(' · '),
      dueDay: i.today, href: `/patients/${encodeURIComponent(a.patientId)}?tab=medications`, overdue: true,
    });
  }
  return out;
}

// ── Held for senior review (doctors) ───────────────────────────────────────

export interface MedicationReviewTask {
  key: string;
  source: 'medication_review';
  title: string;
  patientId: string;
  why: string;
  dueDay: string;
  href: string;
  /** Urgent (a serious reaction, or a nurse's Stop now): shown with the overdue tasks. */
  overdue?: boolean;
}

const dayKey = (iso: string) => { const d = new Date(iso); const p = (n: number) => String(n).padStart(2, '0'); return Number.isNaN(d.getTime()) ? null : `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };

/** One task per medicine on hold after a reaction (not withdrawn, prescription still in force). */
export function medicationReviewTasks(prescriptions: Prescription[] = []): MedicationReviewTask[] {
  const out: MedicationReviewTask[] = [];
  for (const p of prescriptions) {
    if (p.status === 'cancelled' || p.supersededAt) continue;
    for (const m of p.medications ?? []) {
      if (!m.heldAt || m.withdrawnAt || m.completedAt) continue;
      // Withheld on purpose: no review task (a doctor resumes it when it is time).
      if (m.heldKind === 'withheld') continue;
      const day = dayKey(m.heldAt);
      if (!day) continue;
      const stop = m.heldKind === 'stop_requested';
      out.push({
        key: `med-review:${p.id}|${m.id || m.name}`, source: 'medication_review', patientId: p.patientId,
        title: `${m.heldUrgent ? 'URGENT: ' : ''}${stop ? 'Confirm stop and an alternative' : 'Senior review'}: ${m.name} ${m.dosage}`.trim(),
        why: [m.heldReason, m.heldByName && `by ${m.heldByName}`, m.heldAdvice && `Suggested: ${m.heldAdvice}`].filter(Boolean).join(' · ').slice(0, 300),
        dueDay: day, href: `/patients/${encodeURIComponent(p.patientId)}?tab=medications`,
        ...(m.heldUrgent ? { overdue: true } : {}),
      });
    }
  }
  return out;
}
