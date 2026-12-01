/**
 * Consumable requests (Dexie consumableRequests, cloud consumable_requests,
 * supabase/migrations/20261201120000_consumable_requests.sql).
 *
 * One request = the consumables a doctor or nurse asks for, for one patient,
 * at one time: several lines (cannulas, giving sets, syringes, dressings...)
 * picked from the master catalogue (src/data/surgicalConsumables.ts). Every
 * request goes to the in-hospital pharmacy, which ticks each line dispensed.
 * A line a doctor marked "patient to buy outside" (from the purchase list) is
 * flagged there and not counted as to dispense. Never deleted: a request is
 * cancelled with a reason. Times are ISO strings.
 */

export type ConsumableSourcing = 'in_hospital' | 'outside';

export type ConsumableRequestStatus = 'pending' | 'partially_dispensed' | 'dispensed' | 'cancelled';

export interface ConsumableRequestLine {
  id: string;
  /** The catalogue id (surgicalConsumables), or 'other' for an item typed in. */
  itemId: string;
  name: string;
  /** The size / type chosen ("20G (pink)", "14 Fr"). */
  variant?: string;
  quantity: number;
  unit: string;
  note?: string;
  sourcing: ConsumableSourcing;
  sourcingMarkedAt?: string;
  sourcingMarkedBy?: string;
  sourcingMarkedByName?: string;
  dispensed?: boolean;
  dispensedAt?: string;
  dispensedBy?: string;
  dispensedByName?: string;
}

export interface ConsumableRequest {
  id: string;
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  lines: ConsumableRequestLine[];
  status: ConsumableRequestStatus;
  requestedBy: string;
  requestedByName?: string;
  requestedByRole?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  cancelledAt?: string;
  cancelledBy?: string;
  cancelledByName?: string;
  cancelledReason?: string;
}
