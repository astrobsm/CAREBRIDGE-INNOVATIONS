/**
 * What a surgery link shows, built on the surgeon's device when the link is
 * made (the cloud copy may lag) and frozen in the link row. Only what the
 * person needs for this task: no address, no next of kin, no phone.
 */
import type { VitalSigns } from '../../types';
import { RESULT_KEYS, SURGERY_PAYLOAD_VERSION, type LinkVitals, type SurgeryShareKind, type SurgeryShareSnapshot } from './types';

export interface SnapshotInput {
  kind: SurgeryShareKind;
  patient: { name: string; dateOfBirth?: Date | string | null; gender?: string | null; hospitalNumber?: string | null; allergies?: string[] | null };
  surgery: { procedure: string; date?: Date | string | null; category?: string | null; anaesthesia?: string | null; surgeon?: string | null };
  conditions: string[];
  results: Record<string, string>;
  requested: string[];
  vitals: VitalSigns[];
  consumables: { id: string; name: string; quantity: number }[];
  currentReview?: SurgeryShareSnapshot['currentReview'];
  hospitalName?: string | null;
  sharedBy: string;
  now: Date;
}

export function ageYears(dob: Date | string | null | undefined, now: Date): number | null {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  let a = now.getFullYear() - d.getFullYear();
  const m = now.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < d.getDate())) a--;
  return a >= 0 && a < 130 ? a : null;
}

const pos = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined);

export function toLinkVitals(v: VitalSigns): LinkVitals {
  return {
    at: new Date(v.recordedAt).toISOString(),
    temperature: pos(v.temperature), pulse: pos(v.pulse ?? v.heartRate), systolic: pos(v.bloodPressureSystolic),
    diastolic: pos(v.bloodPressureDiastolic), respiratoryRate: pos(v.respiratoryRate), spo2: pos(v.oxygenSaturation),
    pain: typeof v.painScore === 'number' ? v.painScore : undefined,
  };
}

export function buildSurgerySnapshot(i: SnapshotInput): SurgeryShareSnapshot {
  const since = i.now.getTime() - 48 * 3_600_000;
  const byTime = [...i.vitals].sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  const weight = byTime.find(v => pos(v.weight))?.weight ?? null;
  const results = Object.fromEntries(RESULT_KEYS.map(k => [k, String(i.results[k] ?? '').trim()]).filter(([, v]) => v));
  const date = i.surgery.date ? new Date(i.surgery.date) : null;
  return {
    v: SURGERY_PAYLOAD_VERSION,
    kind: i.kind,
    patient: {
      name: i.patient.name,
      ageYears: ageYears(i.patient.dateOfBirth, i.now),
      sex: i.patient.gender ?? null,
      weightKg: weight,
      hospitalNumber: i.patient.hospitalNumber ?? null,
    },
    surgery: {
      procedure: i.surgery.procedure || 'Operation',
      date: date && !Number.isNaN(date.getTime()) ? date.toISOString() : null,
      category: i.surgery.category ?? null,
      anaesthesia: i.surgery.anaesthesia ?? null,
      surgeon: i.surgery.surgeon ?? null,
    },
    conditions: i.conditions.filter(Boolean).slice(0, 40),
    allergies: (i.patient.allergies ?? []).filter(Boolean).slice(0, 40),
    results,
    requested: i.requested.filter(Boolean).slice(0, 60),
    recentVitals: byTime.filter(v => new Date(v.recordedAt).getTime() >= since).slice(0, 30).map(toLinkVitals),
    consumables: i.kind === 'nurse' ? i.consumables.filter(c => c.id && c.name).slice(0, 300).map(c => ({ id: c.id, name: c.name, quantity: c.quantity })) : [],
    currentReview: i.kind === 'anaesthetist' ? (i.currentReview ?? null) : null,
    hospitalName: i.hospitalName ?? null,
    sharedBy: i.sharedBy,
  };
}
