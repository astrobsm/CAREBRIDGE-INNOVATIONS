/**
 * The patient's transfusion records for the trend chart markers (keyTrends.ts):
 * the blood transfusion records and the transfusion orders on this device.
 * A store that cannot be read leaves its markers out; the charts still show.
 */
import { db } from '../../database';
import type { TransfusionSources } from './keyTrends';

export async function loadTransfusionSources(patientId: string): Promise<TransfusionSources> {
  const [transfusions, orders] = await Promise.all([
    db.bloodTransfusions.where('patientId').equals(patientId).toArray().catch(() => []),
    db.transfusionOrders.where('patientId').equals(patientId).toArray().catch(() => []),
  ]);
  return { transfusions, orders };
}
