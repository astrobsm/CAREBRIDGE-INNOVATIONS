/**
 * Persistence for the fluid chart (Dexie fluidBalanceEntries, mirrored on the
 * existing sync path to fluid_balance_entries; audited by the Dexie audit
 * patch). Nothing is deleted: corrections are "entered in error".
 */
import { v4 as uuidv4 } from 'uuid';
import { db } from '../../database';
import { syncRecord } from '../../services/cloudSyncService';
import type { User } from '../../types';
import { canSign } from '../clinical/clerking/lifecycle';
import { buildEntry, buildInfusion, buildTarget, endInfusion, markEnteredInError, type FluidActor, type NewFluidEntry, type NewInfusion, type NewTarget } from './entries';
import type { FluidBalanceEntry } from './types';

const nowIso = () => new Date().toISOString();

export const fluidActorOf = (u: Pick<User, 'id' | 'role' | 'firstName' | 'lastName'>): FluidActor => ({
  id: u.id, role: u.role, name: `${u.firstName || ''} ${u.lastName || ''}`.trim() || undefined,
});

/** Doctors set the target (the same roles that sign a clerking). */
export const mayDecideFluids = (u?: Pick<User, 'id' | 'role'> | null) => canSign(u ? { id: u.id, role: u.role } : null);

async function put(e: FluidBalanceEntry): Promise<FluidBalanceEntry> {
  await db.fluidBalanceEntries.put(e);
  await syncRecord('fluidBalanceEntries', e as unknown as Record<string, unknown>);
  return e;
}

export const listFluidEntries = (patientId: string) => db.fluidBalanceEntries.where('patientId').equals(patientId).toArray();

export const recordFluidEntry = (n: NewFluidEntry, user: User) => put(buildEntry(n, fluidActorOf(user), uuidv4(), nowIso()));

export const startInfusion = (n: NewInfusion, user: User) => put(buildInfusion(n, fluidActorOf(user), uuidv4(), nowIso()));

export async function finishInfusion(id: string, how: 'completed' | 'stopped', volumeMl: number, endedAt: string, note?: string): Promise<FluidBalanceEntry> {
  const e = await db.fluidBalanceEntries.get(id);
  if (!e) throw new Error('Infusion not found');
  return put(endInfusion(e, how, volumeMl, endedAt, nowIso(), note));
}

export async function enteredInError(id: string, reason: string, user: User): Promise<FluidBalanceEntry> {
  const e = await db.fluidBalanceEntries.get(id);
  if (!e) throw new Error('Entry not found');
  return put(markEnteredInError(e, fluidActorOf(user), reason, nowIso()));
}

export const setFluidTarget = (n: NewTarget, user: User) => put(buildTarget(n, fluidActorOf(user), mayDecideFluids(user), uuidv4(), nowIso()));
