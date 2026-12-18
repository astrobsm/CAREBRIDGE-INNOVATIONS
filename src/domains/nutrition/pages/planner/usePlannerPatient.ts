/**
 * Everything the planner needs about one patient, read live from this
 * device's database, and the prefill built from it (mealPlan/patientPrefill).
 */

import { useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../../database';
import { buildPlannerPrefill, type PlannerPrefill } from '../../mealPlan/patientPrefill';
import type { NutritionAssessmentRecord, NutritionPlan } from '../../types';
import type { VitalsLike } from '../../services/measurementService';
import type { Patient } from '../../../../types';
import { resolvePatientLabs, type RecordLabs } from '../../../patient-record/labs';

export interface PlannerPatientData {
  patient: Patient;
  hospitalName: string;
  hospitalPhone?: string;
  prefill: PlannerPrefill;
  assessments: NutritionAssessmentRecord[];
  plans: NutritionPlan[];
  /** Latest value of every result, however old (patient-record resolver over Results and the Laboratory page). */
  labs: RecordLabs;
}

export function usePlannerPatient(patientId: string): PlannerPatientData | null | undefined {
  const data = useLiveQuery(async () => {
    if (!patientId) return null;
    const patient = await db.patients.get(patientId);
    if (!patient) return null;
    const [vitals, measurements, problems, burns, wounds, assessments, plans, hospital, investigations, labRequests] = await Promise.all([
      db.vitalSigns.where('patientId').equals(patientId).toArray(),
      db.nutritionMeasurements.where('patientId').equals(patientId).toArray(),
      db.clinicalProblems.where('patientId').equals(patientId).toArray(),
      db.burnAssessments.where('patientId').equals(patientId).toArray(),
      db.monitoredWounds.where('patientId').equals(patientId).toArray(),
      db.nutritionAssessments.where('patientId').equals(patientId).toArray(),
      db.nutritionPlans.where('patientId').equals(patientId).toArray(),
      patient.registeredHospitalId ? db.hospitals.get(patient.registeredHospitalId) : Promise.resolve(undefined),
      db.investigations.where('patientId').equals(patientId).toArray(),
      db.labRequests.where('patientId').equals(patientId).toArray(),
    ]);
    return { patient, vitals, measurements, problems, burns, wounds, assessments, plans, hospital, investigations, labRequests };
  }, [patientId]);

  return useMemo(() => {
    if (data === undefined) return undefined;
    if (data === null) return null;
    const assessments = data.assessments as unknown as NutritionAssessmentRecord[];
    const labs = resolvePatientLabs(data.investigations, data.labRequests, { sex: data.patient.gender ?? null, anyAge: true });
    const prefill = buildPlannerPrefill({
      patient: data.patient, labs,
      vitals: data.vitals as unknown as VitalsLike[],
      measurements: data.measurements,
      problems: data.problems,
      burns: data.burns,
      wounds: data.wounds,
      assessments: assessments as unknown as Parameters<typeof buildPlannerPrefill>[0]['assessments'],
    });
    const byNewest = <T,>(xs: T[], at: (x: T) => unknown) => [...xs].sort((a, b) => String(at(b) ?? '').localeCompare(String(at(a) ?? '')));
    return {
      patient: data.patient,
      hospitalName: data.hospital?.name ?? 'AstroHEALTH clinic',
      hospitalPhone: data.hospital?.phone,
      prefill,
      assessments: byNewest(assessments, a => a.assessedAt),
      plans: byNewest(data.plans as NutritionPlan[], p => (p.createdAt instanceof Date ? p.createdAt.toISOString() : p.createdAt)),
      labs,
    };
  }, [data]);
}
