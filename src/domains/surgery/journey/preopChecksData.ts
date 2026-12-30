/**
 * The pre-op readiness card's records, read from the device (preopChecks.ts
 * is pure). One query per table for any number of operations.
 */
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import type { Surgery } from '../../../types';
import { preopChecks, type PreopChecks } from './preopChecks';

const BLEEDING_RE = /active(ly)? bleed|ongoing (bleed|haemorrhage|hemorrhage)|bleeding now|currently bleeding/i;

/** The card for several operations, keyed by surgery id. */
export async function loadPreopChecksMap(surgeries: Surgery[], now: Date = new Date()): Promise<Map<string, PreopChecks>> {
  const out = new Map<string, PreopChecks>();
  if (!surgeries.length) return out;
  const ids = [...new Set(surgeries.map(s => s.patientId))];
  const [patients, investigations, prescriptions, calculatorResults, documents, bloodTransfusions, transfusionOrders, requestBundles, vitals] = await Promise.all([
    db.patients.where('id').anyOf(ids).toArray(),
    db.investigations.where('patientId').anyOf(ids).toArray(),
    db.prescriptions.where('patientId').anyOf(ids).toArray(),
    db.calculatorResults.where('patientId').anyOf(ids).toArray(),
    db.scannedDocuments.where('encounterId').anyOf(surgeries.map(s => s.id)).toArray(),
    db.bloodTransfusions.where('patientId').anyOf(ids).toArray(),
    db.transfusionOrders.where('patientId').anyOf(ids).toArray(),
    db.investigationRequestBundles.where('patientId').anyOf(ids).toArray(),
    db.vitalSigns.where('patientId').anyOf(ids).toArray(),
  ]);
  for (const surgery of surgeries) {
    const pid = surgery.patientId;
    const patient = patients.find(p => p.id === pid) ?? null;
    const height = vitals
      .filter(v => v.patientId === pid && typeof v.height === 'number' && v.height > 0)
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())[0]?.height ?? null;
    const bleeding = BLEEDING_RE.test([surgery.preOperativeAssessment?.specialInstructions, ...(surgery.preOperativeAssessment?.riskFactors ?? []), surgery.redFlagReview?.note].filter(Boolean).join(' ')) ? true : null;
    out.set(surgery.id, preopChecks({
      surgery, patient,
      investigations: investigations.filter(i => i.patientId === pid),
      prescriptions: prescriptions.filter(p => p.patientId === pid),
      calculatorResults: calculatorResults.filter(r => r.patientId === pid),
      documents: documents.filter(d => d.encounterId === surgery.id),
      bloodTransfusions: bloodTransfusions.filter(b => b.patientId === pid),
      transfusionOrders: transfusionOrders.filter(o => o.patientId === pid),
      requestBundles: requestBundles.filter(b => b.patientId === pid),
      heightCm: height,
      activeBleeding: bleeding,
      now,
    }));
  }
  return out;
}

/** Live cards for many operations, keyed by surgery id. */
export function usePreopChecksMap(surgeries: Surgery[] | undefined): Map<string, PreopChecks> | undefined {
  const key = (surgeries ?? []).map(s => `${s.id}:${new Date(s.updatedAt).getTime()}`).join(',');
  return useLiveQuery(async () => loadPreopChecksMap(surgeries ?? []), [key]);
}
