/**
 * Recording a dose on the medication chart. Pure: builds the administration
 * and the chart with it; the service writes them, records any reaction in the
 * adverse events log and the staff earning.
 *
 * Shared by the MAR page (/medication-chart) and the patient's Medications tab.
 * Nurses and doctors record doses.
 */
import type { User } from '../../types';
import type { AdministrationStatus, DailyMedicationChart, MedicationAdministration, ScheduledMedication } from '../medication-chart/types';
import { canSign } from '../clinical/clerking/lifecycle';
import { isNurseRole } from '../clinical/clerking/nurseClerking';
import { effectsText } from '../riskScores/adverseEvents';
import type { AeAction, AeSeverity } from '../riskScores/records';
import { chartTotals } from './chart';
import { isGivenStatus } from './doses';
import { MIN_REASON, reasonOk } from './prescribe';

/** Doctors who do not sign clerkings still give and record doses. */
const OTHER_DOCTORS = ['doctor', 'medical_officer', 'house_officer', 'anaesthetist'];

/** Nurses and doctors record doses. */
export const canAdminister = (u?: Pick<User, 'role'> & { id?: string } | null) =>
  !!u?.role && (canSign({ id: u.id ?? '', role: u.role }) || isNurseRole(u.role) || OTHER_DOCTORS.includes(u.role));

export class AdministrationError extends Error {}

export interface ReactionInput {
  effects: string[];
  description: string;
  severity: AeSeverity;
  action: AeAction;
  treatment?: string;
  /** datetime-local value. */
  onsetLocal: string;
}

export interface DoseInput {
  row: ScheduledMedication;
  /** The chart time ("08:00"); empty for a dose given outside the schedule (PRN, clinic, extra). */
  scheduledTime?: string;
  /** "HH:mm". */
  actualTime: string;
  status: AdministrationStatus;
  reasonNotGiven?: string;
  notes?: string;
  /** A side effect or reaction seen with this dose. */
  reaction?: ReactionInput | null;
  /** The pre-dose screen's answer (required: None, or what was positive). */
  screen?: MedicationAdministration['reactionScreen'] | null;
}

/** What the form must have before it can be recorded (empty: fine). */
export function doseProblems(i: DoseInput): string[] {
  const out: string[] = [];
  if (!/^\d{2}:\d{2}$/.test(i.actualTime || '')) out.push('Enter the time');
  if (!isGivenStatus(i.status) && !(i.reasonNotGiven || '').trim()) out.push('Give the reason the dose was not given');
  if (i.reaction && !i.reaction.effects.length && !i.reaction.description.trim()) out.push('Describe the side effect or reaction, or untick it');
  if (i.screen === null || (i.screen && !i.screen.none && !i.screen.positives.length)) out.push('Ask the patient about side effects first: tick what they report, or None of these');
  if (i.screen?.decision === 'give' && (i.screen.classification === 'serious' || i.screen.classification === 'anaphylaxis') && !reasonOk(i.screen.overrideReason)) out.push(`Type the reason for giving it despite the reaction (at least ${MIN_REASON} characters)`);
  if (i.screen?.classification === 'anaphylaxis' && isGivenStatus(i.status)) out.push('Possible anaphylaxis: the dose cannot be recorded as given');
  return out;
}

export interface BuiltDose { administration: MedicationAdministration; chart: DailyMedicationChart }

/** The administration and the chart with it (totals recomputed). Throws AdministrationError on a refused input. */
export function buildDose(chart: DailyMedicationChart, i: DoseInput, by: { id: string; name: string; role?: string }, newId: () => string, now: Date): BuiltDose {
  const problems = doseProblems(i);
  if (problems.length) throw new AdministrationError(problems[0]);
  if (!(chart.scheduledMedications ?? []).some(r => r.id === i.row.id)) throw new AdministrationError('This medicine is not on the chart.');
  const unscheduled = !i.scheduledTime;
  const administration: MedicationAdministration = {
    id: newId(),
    chartId: chart.id,
    scheduledMedicationId: i.row.id,
    medicationName: i.row.medicationName,
    dosage: i.row.dosage,
    route: i.row.route,
    scheduledTime: i.scheduledTime || i.actualTime,
    actualTime: i.actualTime,
    status: i.status,
    reasonNotGiven: !isGivenStatus(i.status) ? (i.reasonNotGiven || '').trim() : undefined,
    administeredBy: by.id,
    administeredByName: by.name,
    notes: (i.notes || '').trim() || undefined,
    ...(unscheduled ? { unscheduled: true } : {}),
    ...(i.screen ? { reactionScreen: i.screen } : {}),
    // A doctor gave it despite a serious reaction at the screen: the same tracked override as a prescription's.
    ...(i.screen?.overrideReason && isGivenStatus(i.status) ? { safetyOverride: {
      flagId: `reaction_screen:${i.row.id}`, kind: 'reaction', severity: i.screen.classification, message: `Given despite a ${i.screen.classification || 'serious'} reaction at the screen: ${i.screen.positives.join(', ') || 'earlier reaction'}`,
      reason: i.screen.overrideReason, byId: by.id, byName: by.name, ...(by.role ? { byRole: by.role } : {}), at: now.toISOString(),
    } } : {}),
    ...(i.reaction ? {
      adverseReaction: true,
      adverseReactionDetails: `${effectsText({ effects: i.reaction.effects, description: i.reaction.description })} (${i.reaction.severity.replace('_', '-')})`,
    } : {}),
    createdAt: now,
  };
  const administrations = [...(chart.administrations ?? []), administration];
  const next: DailyMedicationChart = { ...chart, administrations, updatedAt: now };
  return { administration, chart: { ...next, ...chartTotals(next) } };
}

export const isSevere = (s?: AeSeverity) => s === 'severe' || s === 'life_threatening';
