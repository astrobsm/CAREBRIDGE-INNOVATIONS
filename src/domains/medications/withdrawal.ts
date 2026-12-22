/**
 * Withdrawing (stopping) one medicine of a prescription. Pure.
 *
 * Rules (owner decisions 2026-11-30):
 *   - only a doctor (canSign) withdraws, and always with a reason;
 *   - the line is kept with who / when / why (never deleted) and is never
 *     dispensed afterwards;
 *   - when every line is withdrawn and none was dispensed, the prescription is
 *     cancelled; otherwise its dispensing status is recomputed over the lines
 *     still to be given (a withdrawn undispensed line no longer holds it at
 *     "partially dispensed");
 *   - "Change dose" is a withdrawal with the reason "Dose changed" followed by
 *     a new prescription (the prescribe sheet opens prefilled).
 */
import { format } from 'date-fns';
import type { Medication, Prescription } from '../../types';
import { canSign, type Actor } from '../clinical/clerking/lifecycle';

export const DOSE_CHANGED = 'Dose changed';

export class WithdrawalError extends Error {}

export const isWithdrawn = (m?: Pick<Medication, 'withdrawnAt'> | null) => !!m?.withdrawnAt;

/** Only doctors withdraw a medicine. */
export const canWithdraw = (u?: Actor | null) => canSign(u);

/** "Withdrawn 30 Nov 2026: rash" (empty for a line not withdrawn). */
export function withdrawnText(m: Pick<Medication, 'withdrawnAt' | 'withdrawnReason' | 'withdrawnByName'>): string {
  if (!m.withdrawnAt) return '';
  const d = new Date(m.withdrawnAt);
  const when = Number.isNaN(d.getTime()) ? '' : ` ${format(d, 'd MMM yyyy')}`;
  return `Withdrawn${when}${m.withdrawnReason ? `: ${m.withdrawnReason}` : ''}${m.withdrawnByName ? ` (${m.withdrawnByName})` : ''}`;
}

/** The lines the pharmacy may still dispense / count: not withdrawn. */
export const dispensableLines = (p: Pick<Prescription, 'medications'>) => (p.medications ?? []).filter(m => !isWithdrawn(m));

/** The prescription's status from its lines (cancelled stays cancelled). */
export function statusFromLines(p: Prescription): Prescription['status'] {
  if (p.status === 'cancelled') return 'cancelled';
  const meds = p.medications ?? [];
  const live = meds.filter(m => !isWithdrawn(m));
  if (meds.length && !live.length) return meds.some(m => m.isDispensed) ? 'dispensed' : 'cancelled';
  const given = live.filter(m => m.isDispensed).length;
  return given === 0 ? 'pending' : given === live.length ? 'dispensed' : 'partially_dispensed';
}

/** Find a line by its id, or (for lines without one) by name. */
/** A line's reference: Medication.id, or "name:<name>" for a line without an id. */
export const lineRefOfMed = (m: Pick<Medication, 'id' | 'name'>) => m.id || `name:${(m.name || '').trim().toLowerCase()}`;

export function findLine(p: Prescription, lineRef: string): Medication | undefined {
  const meds = p.medications ?? [];
  return meds.find(m => m.id && m.id === lineRef) ?? meds.find(m => !m.id && `name:${(m.name || '').trim().toLowerCase()}` === lineRef);
}

export interface WithdrawInput {
  prescription: Prescription;
  /** Medication.id (or "name:<name>" for a line without an id). */
  lineRef: string;
  reason: string;
  by: Actor;
  now: Date;
}

/** The prescription with the line withdrawn. Throws WithdrawalError when a rule refuses. */
export function withdrawLine(i: WithdrawInput): Prescription {
  if (!canWithdraw(i.by)) throw new WithdrawalError('Only a doctor can withdraw a medicine.');
  const reason = (i.reason || '').trim();
  if (!reason) throw new WithdrawalError('Give the reason for withdrawing the medicine.');
  const p = i.prescription;
  if (p.supersededAt) throw new WithdrawalError('This prescription was replaced by the MDT harmonised prescription: withdraw the medicine there.');
  if (p.status === 'cancelled') throw new WithdrawalError('This prescription is cancelled.');
  const line = findLine(p, i.lineRef);
  if (!line) throw new WithdrawalError('Medicine not found on the prescription.');
  if (isWithdrawn(line)) throw new WithdrawalError(`${line.name} is already withdrawn.`);
  const at = i.now.toISOString();
  const medications = (p.medications ?? []).map(m => (m === line
    ? { ...m, withdrawnAt: at, withdrawnBy: i.by.id, withdrawnByName: i.by.name || undefined, withdrawnReason: reason }
    : m));
  const next: Prescription = { ...p, medications };
  return { ...next, status: statusFromLines(next) };
}

// ── Completed (a doctor ends the course now) ───────────────────────────────

/** The prescription with the line's course marked completed now. Doctors only. */
export function completeLine(i: { prescription: Prescription; lineRef: string; note?: string; by: Actor; now: Date }): Prescription {
  if (!canWithdraw(i.by)) throw new WithdrawalError('Only a doctor can mark a course completed.');
  const p = i.prescription;
  if (p.supersededAt) throw new WithdrawalError('This prescription was replaced by the MDT harmonised prescription: change the medicine there.');
  if (p.status === 'cancelled') throw new WithdrawalError('This prescription is cancelled.');
  const line = findLine(p, i.lineRef);
  if (!line) throw new WithdrawalError('Medicine not found on the prescription.');
  if (isWithdrawn(line)) throw new WithdrawalError(`${line.name} is already withdrawn.`);
  if (line.completedAt) throw new WithdrawalError(`${line.name} is already marked completed.`);
  const note = (i.note || '').trim();
  return {
    ...p,
    medications: (p.medications ?? []).map(m => (m === line
      ? { ...m, completedAt: i.now.toISOString(), completedBy: i.by.id, completedByName: i.by.name || undefined, ...(note ? { completedNote: note } : {}) }
      : m)),
  };
}

/** "Course completed 22 Dec 2026 (Dr Test): note". */
export function completedText(m: Pick<Medication, 'completedAt' | 'completedByName' | 'completedNote'>, fallbackAt?: Date): string {
  const d = m.completedAt ? new Date(m.completedAt) : fallbackAt;
  const when = d && !Number.isNaN(d.getTime()) ? ` ${format(d, 'd MMM yyyy')}` : '';
  return `Course completed${when}${m.completedAt && m.completedByName ? ` (marked by ${m.completedByName})` : ''}${m.completedNote ? `: ${m.completedNote}` : ''}`;
}

// ── On hold (after a reaction at the pre-dose screen) ──────────────────────

/** On hold and not withdrawn. */
export const isHeld = (m?: Pick<Medication, 'heldAt' | 'withdrawnAt'> | null) => !!m?.heldAt && !m.withdrawnAt;

export interface HoldInput {
  prescription: Prescription;
  lineRef: string;
  kind: 'review' | 'stop_requested' | 'withheld';
  reason: string;
  urgent: boolean;
  advice?: string;
  by: Actor;
  now: Date;
}

/** Put a line on hold: no further doses are due until a doctor resumes or withdraws it. Anyone who records doses may hold. */
export function holdLine(i: HoldInput): Prescription {
  const reason = (i.reason || '').trim();
  if (!reason) throw new WithdrawalError('Give the reason for holding the medicine.');
  const line = findLine(i.prescription, i.lineRef);
  if (!line) throw new WithdrawalError('Medicine not found on the prescription.');
  if (isWithdrawn(line)) throw new WithdrawalError(`${line.name} is already withdrawn.`);
  const at = i.now.toISOString();
  return {
    ...i.prescription,
    medications: (i.prescription.medications ?? []).map(m => (m === line ? {
      ...m, heldAt: m.heldAt && isHeld(m) ? m.heldAt : at, heldBy: i.by.id, heldByName: i.by.name || undefined, heldReason: reason,
      heldKind: m.heldKind === 'stop_requested' ? 'stop_requested' : i.kind, heldUrgent: !!(i.urgent || (isHeld(m) && m.heldUrgent)),
      heldAdvice: (i.advice || '').trim() || undefined,
    } : m)),
  };
}

/** A doctor lifts the hold: doses are due again from now. */
export function resumeLine(i: { prescription: Prescription; lineRef: string; by: Actor; now: Date }): Prescription {
  if (!canWithdraw(i.by)) throw new WithdrawalError('Only a doctor can resume a held medicine.');
  const line = findLine(i.prescription, i.lineRef);
  if (!line) throw new WithdrawalError('Medicine not found on the prescription.');
  if (!isHeld(line)) throw new WithdrawalError(`${line.name} is not on hold.`);
  return {
    ...i.prescription,
    medications: (i.prescription.medications ?? []).map(m => {
      if (m !== line) return m;
      const { heldAt: _a, heldBy: _b, heldByName: _c, heldReason: _d, heldKind: _e, heldUrgent: _f, heldAdvice: _g, ...rest } = m;
      return { ...rest, resumedAt: i.now.toISOString(), resumedByName: i.by.name || undefined };
    }),
  };
}

/** "Held 30 Nov 08:10 for senior review: rash (Nurse Ada)". */
export function heldText(m: Pick<Medication, 'heldAt' | 'heldReason' | 'heldByName' | 'heldKind'>): string {
  if (!m.heldAt) return '';
  const d = new Date(m.heldAt);
  const when = Number.isNaN(d.getTime()) ? '' : ` ${format(d, 'd MMM HH:mm')}`;
  return `${m.heldKind === 'stop_requested' ? 'Stopped by the nurse, awaiting the doctor' : m.heldKind === 'withheld' ? 'Withheld' : 'Held — awaiting senior review'}${when}${m.heldReason ? `: ${m.heldReason}` : ''}${m.heldByName ? ` (${m.heldByName})` : ''}`;
}

/** The badge on a held medicine. */
export const heldBadge = (m: Pick<Medication, 'heldKind'>) =>
  m.heldKind === 'stop_requested' ? 'Stopped by nurse — awaiting doctor' : m.heldKind === 'withheld' ? 'Withheld' : 'Held — awaiting senior review';

// ── Withhold on purpose (several medicines at once) ────────────────────────

/** Common reasons, offered as one tap (any other reason can be typed). */
export const WITHHOLD_REASONS = [
  'Nil by mouth (before surgery or a procedure)',
  'Blood pressure low',
  'Blood sugar low',
  'Kidney or liver results abnormal',
  'Vomiting / cannot take by mouth',
  'Bleeding, or bleeding risk',
  'Patient declined',
  "Doctor's instruction",
] as const;

export interface WithholdPick { prescriptionId: string; lineRef: string }

/**
 * Withhold several medicines with one reason: each prescription with the
 * lines picked on hold ('withheld'). A line already on hold or withdrawn is
 * left as it is. Returns only the prescriptions that changed, and the names
 * withheld.
 */
export function withholdLines(prescriptions: Prescription[], picks: WithholdPick[], reason: string, by: Actor, now: Date): { changed: Prescription[]; names: string[] } {
  const why = (reason || '').trim();
  if (!why) throw new WithdrawalError('Give the reason for withholding.');
  if (!picks.length) throw new WithdrawalError('Tick at least one medicine to withhold.');
  const changed: Prescription[] = [];
  const names: string[] = [];
  for (const p of prescriptions) {
    const mine = picks.filter(x => x.prescriptionId === p.id);
    if (!mine.length) continue;
    let next = p;
    for (const pick of mine) {
      const line = findLine(next, pick.lineRef);
      if (!line || isWithdrawn(line) || isHeld(line) || line.completedAt) continue;
      next = holdLine({ prescription: next, lineRef: pick.lineRef, kind: 'withheld', reason: why, urgent: false, by, now });
      names.push(line.name);
    }
    if (next !== p) changed.push(next);
  }
  return { changed, names };
}
