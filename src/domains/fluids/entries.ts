/**
 * Building fluid chart rows. Pure: the service stamps ids and times.
 */
import type { FluidBalanceEntry, FluidCharacteristics, FluidCategory, TargetKind } from './types';
import { INTAKE_IDS, OUTPUT_IDS } from './vocab';

export interface FluidActor { id: string; name?: string; role?: string }

export interface NewFluidEntry {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  direction: 'in' | 'out';
  category: FluidCategory;
  route?: string;
  site?: string;
  fluidType?: string;
  volumeMl: number;
  estimated?: boolean;
  at: string;
  characteristics?: FluidCharacteristics;
  note?: string;
}

export interface NewInfusion {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  fluidType: string;
  bagVolumeMl: number;
  rateMlPerHour: number;
  startedAt: string;
  note?: string;
}

export class FluidEntryError extends Error {}

const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '' && v !== null)) as T;

function cleanCharacteristics(c?: FluidCharacteristics): FluidCharacteristics | undefined {
  if (!c) return undefined;
  const out = clean({ ...c, notes: c.notes?.trim() || undefined, clots: c.clots || undefined });
  return Object.keys(out).length ? out : undefined;
}

const okTime = (s?: string) => !!s && !Number.isNaN(new Date(s).getTime());

export function validateEntry(n: NewFluidEntry): string[] {
  const p: string[] = [];
  if (!n.patientId) p.push('No patient.');
  const ids: string[] = n.direction === 'in' ? INTAKE_IDS : OUTPUT_IDS;
  if (!ids.includes(n.category)) p.push('Choose what it was.');
  if (!Number.isFinite(n.volumeMl) || n.volumeMl < 0 || n.volumeMl > 20000) p.push('Enter a volume between 0 and 20,000 mL.');
  if (!okTime(n.at)) p.push('Enter the time.');
  return p;
}

export function buildEntry(n: NewFluidEntry, by: FluidActor, id: string, nowIso: string): FluidBalanceEntry {
  const problems = validateEntry(n);
  if (problems.length) throw new FluidEntryError(problems.join(' '));
  return clean({
    id, patientId: n.patientId, hospitalId: n.hospitalId, admissionId: n.admissionId,
    direction: n.direction, category: n.category, route: n.route, site: n.site?.trim() || undefined,
    fluidType: n.fluidType?.trim() || undefined, volumeMl: Math.round(n.volumeMl), estimated: n.estimated || undefined,
    at: new Date(n.at).toISOString(), characteristics: cleanCharacteristics(n.characteristics), note: n.note?.trim() || undefined,
    recordedBy: by.id, recordedByName: by.name, recordedByRole: by.role, createdAt: nowIso, updatedAt: nowIso,
  }) as FluidBalanceEntry;
}

export function buildInfusion(n: NewInfusion, by: FluidActor, id: string, nowIso: string): FluidBalanceEntry {
  const p: string[] = [];
  if (!n.fluidType) p.push('Choose the fluid.');
  if (!(n.bagVolumeMl > 0 && n.bagVolumeMl <= 5000)) p.push('Enter the bag volume (up to 5,000 mL).');
  if (!(n.rateMlPerHour > 0 && n.rateMlPerHour <= 2000)) p.push('Enter the rate in mL/h (up to 2,000).');
  if (!okTime(n.startedAt)) p.push('Enter the start time.');
  if (p.length) throw new FluidEntryError(p.join(' '));
  const started = new Date(n.startedAt).toISOString();
  return clean({
    id, patientId: n.patientId, hospitalId: n.hospitalId, admissionId: n.admissionId,
    direction: 'in', category: 'iv_fluid', fluidType: n.fluidType, at: started, startedAt: started,
    rateMlPerHour: n.rateMlPerHour, bagVolumeMl: Math.round(n.bagVolumeMl), infusionStatus: 'running', note: n.note?.trim() || undefined,
    recordedBy: by.id, recordedByName: by.name, recordedByRole: by.role, createdAt: nowIso, updatedAt: nowIso,
  }) as FluidBalanceEntry;
}

/** Finish (the bag ran through) or stop an infusion, with the volume actually given. */
export function endInfusion(e: FluidBalanceEntry, how: 'completed' | 'stopped', volumeMl: number, endedAt: string, nowIso: string, note?: string): FluidBalanceEntry {
  if (e.infusionStatus !== 'running') throw new FluidEntryError('This infusion is not running.');
  if (!Number.isFinite(volumeMl) || volumeMl < 0 || volumeMl > 20000) throw new FluidEntryError('Enter the volume given.');
  if (!okTime(endedAt)) throw new FluidEntryError('Enter the time it ended.');
  const end = new Date(endedAt).getTime();
  const start = new Date(e.startedAt ?? e.at).getTime();
  if (end < start) throw new FluidEntryError('It cannot end before it started.');
  return { ...e, infusionStatus: how, volumeMl: Math.round(volumeMl), at: new Date(end).toISOString(), note: [e.note, note?.trim()].filter(Boolean).join(' · ') || undefined, updatedAt: nowIso };
}

export function markEnteredInError(e: FluidBalanceEntry, by: FluidActor, reason: string, nowIso: string): FluidBalanceEntry {
  if (e.enteredInErrorAt) throw new FluidEntryError('Already marked entered in error.');
  if (!reason.trim()) throw new FluidEntryError('Give the reason.');
  return { ...e, enteredInErrorAt: nowIso, enteredInErrorBy: by.id, enteredInErrorReason: reason.trim(), updatedAt: nowIso };
}

export interface NewTarget {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  kind: TargetKind;
  mlPerDay?: number;
  reason: string;
}

/** A doctor's daily target / restriction (or 'cleared' to go back to the calculation). */
export function buildTarget(n: NewTarget, by: FluidActor, mayDecide: boolean, id: string, nowIso: string): FluidBalanceEntry {
  if (!mayDecide) throw new FluidEntryError('Only a doctor can set the fluid target.');
  if (n.kind !== 'cleared' && !(Number(n.mlPerDay) > 0 && Number(n.mlPerDay) <= 10000)) throw new FluidEntryError('Enter the daily volume (up to 10,000 mL).');
  if (n.kind !== 'cleared' && !n.reason.trim()) throw new FluidEntryError('Give the reason.');
  return clean({
    id, patientId: n.patientId, hospitalId: n.hospitalId, admissionId: n.admissionId,
    direction: 'target', category: 'target', at: nowIso, targetKind: n.kind,
    targetMlPerDay: n.kind === 'cleared' ? undefined : Math.round(Number(n.mlPerDay)), note: n.reason.trim() || undefined,
    recordedBy: by.id, recordedByName: by.name, recordedByRole: by.role, createdAt: nowIso, updatedAt: nowIso,
  }) as FluidBalanceEntry;
}
