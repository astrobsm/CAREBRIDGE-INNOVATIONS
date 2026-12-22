/**
 * The staff side of teleconsultations: online only, straight from Supabase.
 * These tables are NOT in the device database or sync: a payment must never
 * be confirmed from an out-of-date offline copy. Every change goes through a
 * server function that checks the role, the hospital and the state.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import { supabase as defaultSupabase } from '../../services/supabaseClient';
import type { TeleconsultAvailability, TeleconsultBooking, TeleconsultClinician, TeleconsultSettings } from './types';

export const TELECONSULT_MIGRATION_FILE = 'supabase/migrations/20270107100000_teleconsult_booking.sql';
export const OFFLINE_MESSAGE = 'Teleconsultations need an internet connection. Connect and try again. Nothing was changed.';

type Sb = SupabaseClient;

export class TeleconsultError extends Error {
  constructor(message: string, readonly kind: 'offline' | 'not_configured' | 'not_signed_in' | 'not_installed' | 'forbidden' | 'server') {
    super(message);
    this.name = 'TeleconsultError';
  }
}

export interface Deps {
  supabase: Sb | null;
  online: () => boolean;
}

export const defaultDeps = (): Deps => ({
  supabase: defaultSupabase as Sb | null,
  online: () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
});

/** An error in words. The server's own messages (role, hospital, state) are shown as they are. */
export function explainTeleconsultError(e: unknown): TeleconsultError {
  if (e instanceof TeleconsultError) return e;
  const err = (e ?? {}) as { code?: string; message?: string };
  const msg = String(err.message ?? e ?? '');
  if (err.code === 'PGRST205' || err.code === '42P01' || err.code === 'PGRST202' || /does not exist|schema cache/i.test(msg)) {
    return new TeleconsultError(`Teleconsultations are not set up on the server yet. An administrator must run ${TELECONSULT_MIGRATION_FILE} in Supabase.`, 'not_installed');
  }
  if (err.code === '42501' && msg && !/permission denied/i.test(msg)) return new TeleconsultError(msg, 'forbidden');
  if (err.code === '42501' || /permission denied|row-level security|JWT|not authorized|401|403/i.test(msg)) {
    return new TeleconsultError('Your session is not signed in to the cloud. Sign out and sign in again while online, then retry.', 'not_signed_in');
  }
  if (/Failed to fetch|NetworkError|network|timeout|ECONN/i.test(msg)) return new TeleconsultError(OFFLINE_MESSAGE, 'offline');
  return new TeleconsultError(msg || 'The server refused the change.', 'server');
}

function ready(d: Deps): Sb {
  if (!d.online()) throw new TeleconsultError(OFFLINE_MESSAGE, 'offline');
  if (!d.supabase) throw new TeleconsultError('Teleconsultations need the cloud connection, which is not configured on this installation.', 'not_configured');
  return d.supabase;
}

async function check<T>(p: PromiseLike<{ data: T; error: unknown }>): Promise<T> {
  let res: { data: T; error: unknown };
  try { res = await p; } catch (e) { throw explainTeleconsultError(e); }
  if (res.error) throw explainTeleconsultError(res.error);
  return res.data;
}

export const BOOKING_COLUMNS = 'id, reference, hospital_id, clinician_id, clinician_name, patient_id, appointment_id, visit_kind, patient_name, date_of_birth, sex, phone, email, hospital_number, guardian_name, guardian_relationship, guardian_phone, reason, starts_at, ends_at, fee_quoted, hold_expires_at, booking_status, payment_status, call_status, cancel_reason, revoked_at, locked_until, created_at, updated_at';

export async function listBookings(q: { hospitalId: string; fromIso: string; toIso: string }, deps: Partial<Deps> = {}): Promise<TeleconsultBooking[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_bookings').select(BOOKING_COLUMNS)
    .eq('hospital_id', q.hospitalId).gte('starts_at', q.fromIso).lte('starts_at', q.toIso)
    .order('starts_at', { ascending: true }).limit(500));
  return (rows ?? []) as unknown as TeleconsultBooking[];
}

export async function getSettings(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleconsultSettings | null> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_settings').select('*').eq('hospital_id', hospitalId).limit(1));
  return ((rows ?? []) as unknown as TeleconsultSettings[])[0] ?? null;
}

export async function listClinicians(hospitalId: string, deps: Partial<Deps> = {}): Promise<TeleconsultClinician[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_clinicians').select('*').eq('hospital_id', hospitalId).order('display_name'));
  return (rows ?? []) as unknown as TeleconsultClinician[];
}

export async function listAvailability(hospitalId: string, clinicianId: string, deps: Partial<Deps> = {}): Promise<TeleconsultAvailability[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_availability').select('*')
    .eq('hospital_id', hospitalId).eq('clinician_id', clinicianId).eq('active', true)
    .order('kind').order('weekday').order('on_date').order('start_time'));
  return (rows ?? []) as unknown as TeleconsultAvailability[];
}

export interface TeleconsultEvent { id: number; at: string; actor_kind: string; actor_name: string | null; event: string; detail: Record<string, unknown> | null }

export async function listEvents(bookingId: string, deps: Partial<Deps> = {}): Promise<TeleconsultEvent[]> {
  const sb = ready({ ...defaultDeps(), ...deps });
  const rows = await check(sb.from('teleconsult_events').select('id, at, actor_kind, actor_name, event, detail').eq('booking_id', bookingId).order('id'));
  return (rows ?? []) as unknown as TeleconsultEvent[];
}

async function rpc<T>(fn: string, args: Record<string, unknown>, deps: Partial<Deps>): Promise<T> {
  const sb = ready({ ...defaultDeps(), ...deps });
  return check(sb.rpc(fn, args)) as Promise<T>;
}

export interface SettingsInput {
  hospitalId: string; enabled?: boolean; bankName?: string; accountName?: string; accountNumber?: string;
  slotMinutes?: number; gapMinutes?: number; minLeadHours?: number; maxDaysAhead?: number; payWindowMinutes?: number;
  reviewTargetMinutes?: number; joinBeforeMinutes?: number; joinAfterMinutes?: number; noShowMinutes?: number;
  freeChangeHours?: number; maxReschedules?: number; emergencyNumber?: string;
}

export const saveSettings = (p: SettingsInput, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; ready: boolean; enabled: boolean }>('app_teleconsult_save_settings', { p }, deps);

export interface ClinicianInput {
  hospitalId: string; userId: string; displayName: string; title?: string; mdcnNumber?: string;
  feeNew?: string; feeFollowUp?: string; followsWeeklySessions?: boolean; active?: boolean;
}

export const saveClinician = (p: ClinicianInput, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; ready: boolean }>('app_teleconsult_save_clinician', { p }, deps);

export interface AvailabilityInput {
  id?: string; hospitalId: string; clinicianId: string; kind: 'weekly' | 'opening' | 'block';
  weekday?: number | null; onDate?: string | null; untilDate?: string | null; startTime?: string | null; endTime?: string | null;
  note?: string; remove?: boolean;
}

export const saveAvailability = (p: AvailabilityInput, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true; id: string; removed?: boolean }>('app_teleconsult_save_availability', { p }, deps);

export const linkPatient = (bookingId: string, patientId: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true }>('app_teleconsult_link_patient', { p_booking: bookingId, p_patient: patientId }, deps);

export const cancelBooking = (bookingId: string, reason: string, deps: Partial<Deps> = {}) =>
  rpc<{ ok: true }>('app_teleconsult_staff_cancel', { p_booking: bookingId, p_reason: reason }, deps);
