/**
 * A transfusion as one saved record (the bloodTransfusions table, synced to
 * the cloud's blood_transfusions).
 *
 * The request is saved the moment it is made, and the same row is updated
 * when the transfusion starts, as vitals are recorded, and when it completes
 * or is stopped for a reaction. Each step writes only what was entered or
 * measured: the unit number, the donor group, the expiry, the volume, the
 * crossmatch result and consent stay empty until someone records them, an
 * unrecorded patient blood group is not "O+", and a box left empty in a set
 * of vitals stays empty.
 */
import type {
  BloodProductType,
  BloodTransfusion,
  BloodTransfusionProduct,
  TransfusionReactionType,
  TransfusionVitals,
} from '../../types';
import type { BaselineVitals, BaselineVitalsDraft } from './transfusionBaselineVitals';
import { recordedBloodGroup } from './transfusionOrderFacts';

export interface TransfusionRequestInput {
  id: string;
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  requestedBy: string;
  urgency: BloodTransfusion['urgency'];
  indication: string;
  hemoglobinLevel?: number;
  plateletCount?: number;
  inr?: number;
  products: BloodTransfusionProduct[];
  crossmatchType?: BloodTransfusion['crossmatchType'];
  specialRequirements?: string[];
  /** The blood group recorded on the patient, as stored (may be empty or invalid). */
  patientRecordedBloodGroup?: string | null;
}

function measuredNumber(n: unknown): number | undefined {
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined;
}

/** The saved row for a new request. */
export function requestToRecord(input: TransfusionRequestInput, now: Date): BloodTransfusion {
  const group = recordedBloodGroup(input.patientRecordedBloodGroup);
  const products = input.products.filter(p => p.units > 0).map(p => ({ productType: p.productType, units: p.units }));
  const row: BloodTransfusion = {
    id: input.id,
    patientId: input.patientId,
    requestDate: now,
    requestedBy: input.requestedBy,
    indication: input.indication,
    urgency: input.urgency,
    products,
    productType: products[0]?.productType as BloodProductType,
    specialRequirements: input.specialRequirements ?? [],
    status: 'requested',
    createdAt: now,
    updatedAt: now,
  };
  if (input.hospitalId) row.hospitalId = input.hospitalId;
  if (input.admissionId) row.admissionId = input.admissionId;
  const hb = measuredNumber(input.hemoglobinLevel);
  if (hb !== undefined) row.hemoglobinLevel = hb;
  const plt = measuredNumber(input.plateletCount);
  if (plt !== undefined) row.plateletCount = plt;
  const inr = measuredNumber(input.inr);
  if (inr !== undefined) row.inr = inr;
  if (input.crossmatchType) row.crossmatchType = input.crossmatchType;
  if (group) {
    row.patientBloodGroup = group;
    row.patientRhFactor = group.endsWith('+') ? 'positive' : 'negative';
  }
  return row;
}

/** The products on a row: the list when saved, else the single older productType. */
export function recordProducts(row: Pick<BloodTransfusion, 'products' | 'productType'>): { productType: BloodProductType; units?: number }[] {
  if (row.products && row.products.length > 0) return row.products;
  return row.productType ? [{ productType: row.productType }] : [];
}

export interface StartTransfusionInput {
  baseline: BaselineVitals;
  administeredBy: string;
  witnessedBy: string;
  unitNumber?: string;
}

/** What changes when the transfusion is started (all five baseline vitals are required by the caller). */
export function startTransfusionChanges(input: StartTransfusionInput, now: Date): Partial<BloodTransfusion> {
  const b = input.baseline;
  const changes: Partial<BloodTransfusion> = {
    status: 'in_progress',
    transfusionStart: now,
    preVitals: {
      time: now,
      temperature: b.temperature,
      pulse: b.pulse,
      bloodPressureSystolic: b.bloodPressure.systolic,
      bloodPressureDiastolic: b.bloodPressure.diastolic,
      respiratoryRate: b.respiratoryRate,
      oxygenSaturation: b.oxygenSaturation,
    },
    administeredBy: input.administeredBy.trim(),
    witnessedBy: input.witnessedBy.trim(),
    updatedAt: now,
  };
  const unit = input.unitNumber?.trim();
  if (unit) changes.unitNumber = unit;
  return changes;
}

/** A reading of only the boxes that were filled; null when nothing was entered. */
export function vitalsReading(draft: BaselineVitalsDraft, now: Date): TransfusionVitals | null {
  const reading: TransfusionVitals = { time: now };
  const put = (key: keyof Omit<TransfusionVitals, 'time' | 'notes'>, v: number | undefined) => {
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) reading[key] = v;
  };
  put('temperature', draft.temperature);
  put('pulse', draft.pulse);
  put('bloodPressureSystolic', draft.bloodPressure?.systolic);
  put('bloodPressureDiastolic', draft.bloodPressure?.diastolic);
  put('respiratoryRate', draft.respiratoryRate);
  put('oxygenSaturation', draft.oxygenSaturation);
  return Object.keys(reading).length > 1 ? reading : null;
}

/** Monitoring vitals with one more reading appended; null when nothing was entered. */
export function addMonitoringVitals(
  row: Pick<BloodTransfusion, 'monitoringVitals'>,
  draft: BaselineVitalsDraft,
  now: Date,
): Partial<BloodTransfusion> | null {
  const reading = vitalsReading(draft, now);
  if (!reading) return null;
  return { monitoringVitals: [...(row.monitoringVitals ?? []), reading], updatedAt: now };
}

/** What changes when the transfusion is completed. */
export function completeTransfusionChanges(now: Date, postDraft?: BaselineVitalsDraft): Partial<BloodTransfusion> {
  const changes: Partial<BloodTransfusion> = {
    status: 'completed',
    transfusionEnd: now,
    outcome: 'completed',
    updatedAt: now,
  };
  const post = postDraft ? vitalsReading(postDraft, now) : null;
  if (post) changes.postVitals = post;
  return changes;
}

/**
 * What changes when a reaction is reported: the transfusion is stopped.
 * Severity and management are written only when someone entered them.
 */
/** Reaction severities, as stored (BloodTransfusion.reactionSeverity). */
export const REACTION_SEVERITIES: { value: NonNullable<BloodTransfusion['reactionSeverity']>; label: string }[] = [
  { value: 'mild', label: 'Mild' },
  { value: 'moderate', label: 'Moderate' },
  { value: 'severe', label: 'Severe' },
  { value: 'life_threatening', label: 'Life-threatening' },
];

/** What still has to be entered before a reaction can be reported. */
export function reactionProblems(r: { type?: string | null; severity?: string | null }): string[] {
  const out: string[] = [];
  if (!r.type) out.push('Choose the type of reaction.');
  if (!r.severity) out.push('Choose how severe it is.');
  return out;
}

/** What still has to be entered before a transfusion can be started (besides vitals and the two checkers). */
export function startProblems(unitNumber: string): string[] {
  return unitNumber.trim() ? [] : ['Enter the unit number from the blood bag label.'];
}

export function reactionChanges(
  reaction: { type: TransfusionReactionType; severity?: BloodTransfusion['reactionSeverity']; management?: string },
  now: Date,
): Partial<BloodTransfusion> {
  const changes: Partial<BloodTransfusion> = {
    status: 'stopped',
    transfusionEnd: now,
    reactionOccurred: true,
    reactionType: reaction.type,
    reactionTime: now,
    outcome: 'reaction',
    updatedAt: now,
  };
  if (reaction.severity) changes.reactionSeverity = reaction.severity;
  const management = reaction.management?.trim();
  if (management) changes.reactionManagement = management;
  return changes;
}

/** True when the date falls on the same calendar day as `now` (device time). */
export function isSameDay(d: Date | string | undefined, now: Date): boolean {
  if (!d) return false;
  const x = new Date(d);
  return x.getFullYear() === now.getFullYear() && x.getMonth() === now.getMonth() && x.getDate() === now.getDate();
}
