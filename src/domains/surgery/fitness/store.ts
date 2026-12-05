/**
 * Save and load fitness assessments (calculatorResults rows; see record.ts).
 * Saved on the device first and pushed by the cloud sync, so it works offline.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../../database';
import { syncRecord } from '../../../services/cloudSyncService';
import type { CalculatorResult } from '../../../types';
import { buildFitnessRecord, FITNESS_CALCULATOR_TYPE, type FitnessSaveInput } from './record';

export async function saveFitnessAssessment(s: FitnessSaveInput): Promise<CalculatorResult> {
  const row = buildFitnessRecord(s, uuidv4);
  const existing = s.id ? await db.calculatorResults.get(s.id) : undefined;
  const kept = existing?.createdAt ? { ...row, createdAt: existing.createdAt } : row;
  await db.calculatorResults.put(kept);
  await syncRecord('calculatorResults', kept as unknown as Record<string, unknown>);
  return kept;
}

/** This patient's saved fitness assessments, newest first (optionally for one surgery). */
export async function listFitnessAssessments(patientId: string, surgeryId?: string | null): Promise<CalculatorResult[]> {
  const rows = await db.calculatorResults.where('patientId').equals(patientId).toArray();
  return rows
    .filter(r => r.calculatorType === FITNESS_CALCULATOR_TYPE && (!surgeryId || r.surgeryId === surgeryId))
    .sort((a, b) => (b.calculatedAt || '').localeCompare(a.calculatedAt || ''));
}
