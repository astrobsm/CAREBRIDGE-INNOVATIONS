import type { Medication, Prescription } from '../../../types';
import type { DailyMedicationChart, ScheduledMedication } from '../../medication-chart/types';
import type { AdverseEvent } from '../../riskScores/records';

/** 30 Nov 2026 10:00 local. */
export const NOW = new Date(2026, 10, 30, 10, 0);
export const at = (h: number, m = 0, dayOffset = 0) => new Date(2026, 10, 30 + dayOffset, h, m);
export const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

export const med = (m: Partial<Medication> & { id: string; name: string }): Medication => ({
  dosage: '1g', frequency: 'bd', route: 'oral', duration: '5 days', quantity: 10, isDispensed: false, ...m,
});

export const rx = (id: string, prescribedAt: Date, meds: Medication[], extra: Partial<Prescription> = {}): Prescription => ({
  id, patientId: 'p1', hospitalId: 'h1', status: 'pending', prescribedBy: 'dr1', prescribedAt, medications: meds, ...extra,
});

export const DOCTOR = { id: 'dr1', role: 'consultant', name: 'Dr Okafor' };
export const NURSE = { id: 'n1', role: 'nurse', name: 'Nurse Ada' };

export const row = (r: Partial<ScheduledMedication> & { id: string; prescriptionId: string; medicationName: string }): ScheduledMedication => ({
  dosage: '1g', route: 'oral', frequency: 'twice_daily', scheduledTimes: ['08:00', '20:00'], startDate: daysAgo(1), prescribedBy: 'dr1', prescribedByName: '', ...r,
});

export const chart = (rows: ScheduledMedication[], extra: Partial<DailyMedicationChart> = {}): DailyMedicationChart => ({
  id: 'c-old', patientId: 'p1', hospitalId: 'h1', admissionId: 'a1', chartDate: new Date(2026, 10, 30), shiftType: 'morning',
  assignedNurseId: 'n1', assignedNurseName: 'Nurse', scheduledMedications: rows, administrations: [], totalScheduled: 0, totalAdministered: 0,
  complianceRate: 0, isCompleted: false, createdAt: daysAgo(0.1), updatedAt: daysAgo(0.1), syncStatus: 'synced', ...extra,
});

let n = 0;
export const ids = () => () => `id-${++n}`;

export const ae = (e: Partial<AdverseEvent> & { id: string }): AdverseEvent => ({
  patientId: 'p1', kind: 'medication', drug: 'Amoxicillin', effects: ['Urticaria'], severity: 'moderate', action: 'stopped',
  onsetAt: '2026-11-12T10:00:00.000Z', status: 'confirmed', reportedBy: 'n1', createdAt: '2026-11-12T10:00:00.000Z', updatedAt: '2026-11-12T10:00:00.000Z',
  ...e,
} as AdverseEvent);
