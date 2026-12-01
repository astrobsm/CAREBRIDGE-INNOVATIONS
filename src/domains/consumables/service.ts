/**
 * Persistence for consumable requests (Dexie consumableRequests, mirrored on
 * the existing sync path to consumable_requests; audited by the Dexie audit
 * patch), and marking the purchase list's items "patient to buy outside"
 * (consumable lines here, medicine lines on their prescriptions). Nothing is
 * deleted.
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import type { User } from '../../types';
import { actorOf } from '../clinical/services/clerkingService';
import { setMedicineSourcing } from '../medications/sourcing';
import { buildRequest, cancelRequest, setLineDispensed, setLinesSourcing, type NewRequest } from './requests';
import type { ConsumableRequest, ConsumableSourcing } from './types';

const nowIso = () => new Date().toISOString();

async function put(r: ConsumableRequest): Promise<ConsumableRequest> {
  await db.consumableRequests.put(r);
  await syncRecord('consumableRequests', r as unknown as Record<string, unknown>);
  return r;
}

async function load(id: string): Promise<ConsumableRequest> {
  const r = await db.consumableRequests.get(id);
  if (!r) throw new Error('Request not found');
  return r;
}

export const listPatientRequests = (patientId: string) => db.consumableRequests.where('patientId').equals(patientId).toArray();

export const saveConsumableRequest = (n: NewRequest, user: User) => put(buildRequest(n, actorOf(user), uuidv4, nowIso()));

export const dispenseConsumableLine = async (requestId: string, lineId: string, dispensed: boolean, user: User) =>
  put(setLineDispensed(await load(requestId), lineId, dispensed, actorOf(user), nowIso()));

export const cancelConsumableRequest = async (requestId: string, reason: string, user: User) =>
  put(cancelRequest(await load(requestId), reason, actorOf(user), nowIso()));

/**
 * Mark the purchase list's ticked items as bought outside (a doctor):
 * consumable lines by request, medicine lines by prescription. Returns how
 * many records changed.
 */
export async function markBoughtOutside(
  consumables: Map<string, string[]>, medicines: Map<string, string[]>, user: User, sourcing: ConsumableSourcing = 'outside',
): Promise<number> {
  const by = actorOf(user);
  const now = new Date();
  let changed = 0;
  for (const [requestId, lineIds] of consumables) {
    const r = await load(requestId);
    const next = setLinesSourcing(r, lineIds, sourcing, by, now.toISOString());
    if (next !== r) { await put(next); changed++; }
  }
  for (const [prescriptionId, lineRefs] of medicines) {
    const p = await db.prescriptions.get(prescriptionId);
    if (!p) continue;
    const next = setMedicineSourcing(p, lineRefs, sourcing, by, now);
    if (next !== p) {
      await db.prescriptions.put(next);
      await syncRecord('prescriptions', next as unknown as Record<string, unknown>);
      changed++;
    }
  }
  return changed;
}
