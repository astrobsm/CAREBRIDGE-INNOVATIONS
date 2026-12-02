/**
 * The prescribing safety gate, pure: what still stops a prescription (or a
 * medicine added to a treatment plan) from being saved, and the override
 * records written on each medicine line.
 *
 *   gateProblems     the check not done / not confirmed today, a
 *                    contraindication without a typed reason (MIN_REASON
 *                    characters, the prescribe form's rule), a caution not
 *                    acknowledged
 *   screenOverrides  the SafetyOverride records for one line (kind
 *                    'prescribing_safety'): the reason, who, when, and the
 *                    finding — kept on Medication.safetyOverrides like every
 *                    other override (prescribe.ts)
 */
import type { SafetyOverride } from '../../../types';
import { MIN_REASON, reasonOk } from '../prescribe';
import { screenFlagId, type MedScreen, type ScreenResult } from './drugRules';
import { ITEM_BY_ID } from './safetyItems';

export { MIN_REASON, reasonOk };

/** The id of a finding (the same id as its SafetyFlag), for reasons and ticks. */
export const findingId = (m: Pick<MedScreen, 'key'>, f: { itemId: Parameters<typeof screenFlagId>[1]; severity: Parameters<typeof screenFlagId>[2] }) => screenFlagId(m.key, f.itemId, f.severity);

export interface GateInput {
  result: ScreenResult;
  /** The prescriber ticked "confirmed with the patient / record today" in this session. */
  confirmed: boolean;
  /** Finding id → typed reason. */
  reasons: Record<string, string>;
  /** Finding ids of the cautions ticked. */
  acknowledged: Iterable<string>;
}

export function gateProblems(i: GateInput): string[] {
  const out: string[] = [];
  if (!i.result.profileComplete) out.push('Complete the prescribing safety check (allergies and conditions) first');
  else if (!i.confirmed) out.push('Tick that you have confirmed the prescribing safety answers with the patient / record today');
  const acks = new Set(i.acknowledged);
  for (const m of i.result.meds) for (const f of m.findings) {
    const id = findingId(m, f);
    if (f.severity === 'contraindicated' && !reasonOk(i.reasons[id])) out.push(`${m.label}: contraindicated (${ITEM_BY_ID[f.itemId].alert}) — type your reason to prescribe anyway (at least ${MIN_REASON} characters)`);
    else if (f.severity === 'caution' && !acks.has(id)) out.push(`${m.label}: tick to acknowledge the caution (${ITEM_BY_ID[f.itemId].alert})`);
  }
  return out;
}

export const gateReady = (i: GateInput) => gateProblems(i).length === 0;

/** The overrides to keep on one medicine line (contraindications prescribed through, with the reason). */
export function screenOverrides(medKey: string, result: ScreenResult, reasons: Record<string, string>, by: { id: string; name?: string; role?: string }, now: Date): SafetyOverride[] {
  const m = result.meds.find(x => x.key === medKey);
  if (!m) return [];
  return m.findings.filter(f => f.severity === 'contraindicated' && reasonOk(reasons[findingId(m, f)])).map(f => ({
    flagId: findingId(m, f), kind: 'prescribing_safety', severity: f.severity,
    message: `${m.label}: ${f.reason}`, reason: reasons[findingId(m, f)].trim(),
    byId: by.id, ...(by.name ? { byName: by.name } : {}), ...(by.role ? { byRole: String(by.role) } : {}), at: now.toISOString(),
  }));
}

export const confirmNote = (alerts: string[]) => `Prescribing safety check confirmed${alerts.length ? ` (alerts: ${alerts.join(', ')})` : ' (no alerts)'}.`;

/** A one-line audit note for a prescription's notes: the check confirmed, positives, overrides. */
export function screenNote(result: ScreenResult, alerts: string[], reasons: Record<string, string>): string {
  const overridden = result.meds.flatMap(m => m.findings.filter(f => f.severity === 'contraindicated').map(f => `${m.label} despite ${ITEM_BY_ID[f.itemId].alert}: "${(reasons[findingId(m, f)] || '').trim()}"`));
  return [
    confirmNote(alerts),
    overridden.length ? `Prescribed despite: ${overridden.join(' | ')}` : '',
  ].filter(Boolean).join(' ');
}
