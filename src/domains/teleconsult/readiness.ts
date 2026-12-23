/**
 * "Ready to open?": what is still missing before a hospital opens online
 * video booking. Pure: the panel gathers the facts, this decides the list.
 *
 * Each item is ok (true), missing (false) or unknown (null: the server could
 * not be asked). Nothing here blocks opening; the panel asks for a second tap
 * while anything is not ok.
 */

import type { TeleconsultAvailability, TeleconsultClinician, TeleconsultSettings } from './types';

export const READINESS_ENDPOINT = '/api/teleconsult-readiness';
export const READINESS_MIGRATION_FILE = 'supabase/migrations/20270114100000_teleconsult_readiness.sql';

/** From app_teleconsult_readiness (null when that SQL has not been run or could not be reached). */
export interface ServerReadiness { lockdown: boolean | null; payment_checkers: number }
/** From /api/teleconsult-readiness: yes/no only (null when it could not be asked). */
export interface KeyReadiness { video: boolean; callHistory: boolean; transcription: boolean }

export interface ReadinessFacts {
  settings: TeleconsultSettings | null;
  clinicians: TeleconsultClinician[];
  /** Active availability rows per clinician user_id (missing key = not loaded). */
  availability: Record<string, TeleconsultAvailability[]>;
  server: ServerReadiness | null;
  keys: KeyReadiness | null;
  pushConfigured: boolean;
  /** Today in Nigeria, YYYY-MM-DD. */
  today: string;
}

export type ReadinessId = 'bank' | 'clinician' | 'fee' | 'mdcn' | 'availability' | 'checkers' | 'video' | 'transcription' | 'call_history' | 'push' | 'lockdown';

export interface ReadinessItem {
  id: ReadinessId;
  ok: boolean | null;
  label: string;
  /** What to do, in plain words (shown when not ok). */
  fix: string;
  /** false = calls still work without it, but something is lost. */
  required: boolean;
}

const names = (cs: TeleconsultClinician[]) => cs.map(c => c.display_name).join(', ');

/** Today in Nigeria as YYYY-MM-DD (WAT is UTC+1 all year, no summer time). */
export function lagosToday(now: number = Date.now()): string {
  return new Date(now + 3_600_000).toISOString().slice(0, 10);
}

/** Does this clinician have any time patients can book? A weekly time, or an extra opening today or later. */
export function hasBookableTime(rows: TeleconsultAvailability[] | undefined, today: string): boolean {
  return (rows ?? []).some(r => r.active !== false && (
    r.kind === 'weekly' ||
    (r.kind === 'opening' && (r.until_date ?? r.on_date ?? '') >= today)
  ));
}

export function bankComplete(s: TeleconsultSettings | null): boolean {
  return !!s && (s.bank_name ?? '').trim().length >= 2 && (s.account_name ?? '').trim().length >= 2
    && /^\d{10}$/.test((s.account_number ?? '').replace(/\s/g, ''));
}

export function readinessItems(f: ReadinessFacts): ReadinessItem[] {
  const active = f.clinicians.filter(c => c.active);
  const noFee = active.filter(c => c.fee_new == null && c.fee_follow_up == null);
  const noMdcn = active.filter(c => !(c.mdcn_number ?? '').trim());
  const loaded = active.every(c => c.user_id in f.availability);
  const noTime = active.filter(c => c.user_id in f.availability && !hasBookableTime(f.availability[c.user_id], f.today));
  const serverMissing = `Run ${READINESS_MIGRATION_FILE} in Supabase, then come back here.`;
  const keysMissing = 'Could not ask the server. Check the internet connection and refresh.';
  const redeploy = 'An administrator adds it in Vercel (Project → Settings → Environment Variables), typed by hand, then redeploys. The runbook lists the names.';

  return [
    {
      id: 'bank', required: true, ok: bankComplete(f.settings),
      label: 'Bank account patients pay into',
      fix: 'Fill in the bank, account name and 10-digit account number above, then Save.',
    },
    {
      id: 'clinician', required: true, ok: active.length > 0,
      label: 'At least one clinician taking bookings',
      fix: 'Under Clinicians, add a clinician and tick "Taking bookings".',
    },
    {
      id: 'fee', required: true, ok: active.length > 0 && noFee.length === 0,
      label: 'A fee for each clinician',
      fix: active.length === 0 ? 'Add a clinician first.' : `No fee yet for ${names(noFee)}. Edit them under Clinicians and enter the new or follow-up fee.`,
    },
    {
      id: 'mdcn', required: false, ok: active.length > 0 && noMdcn.length === 0,
      label: "Each clinician's MDCN registration number",
      fix: active.length === 0 ? 'Add a clinician first.' : `Missing for ${names(noMdcn)}. Patients should see it. Edit them under Clinicians.`,
    },
    {
      id: 'availability', required: true,
      ok: active.length === 0 ? false : !loaded && noTime.length === 0 ? null : noTime.length === 0,
      label: 'Available times for each clinician',
      fix: active.length === 0 ? 'Add a clinician first.'
        : noTime.length > 0 ? `No times patients can book for ${names(noTime)}. Add weekly times or an opening on the Availability tab.`
        : 'Could not read the available times. Refresh and try again.',
    },
    {
      id: 'checkers', required: true,
      ok: f.server ? f.server.payment_checkers > 0 : null,
      label: 'Someone who can check receipts',
      fix: f.server ? 'No active hospital admin, accountant, surgeon, plastic surgeon or consultant in this hospital. Add one under Users, and plan who covers evenings and weekends.' : serverMissing,
    },
    {
      id: 'lockdown', required: true,
      ok: f.server ? f.server.lockdown : null,
      label: 'Hospital data locked down on the server',
      fix: !f.server ? serverMissing
        : f.server.lockdown === null ? 'The lockdown has never been applied on this server. Do not open booking: see the runbook.'
        : 'The lockdown is switched off. Do not open booking: see the runbook.',
    },
    {
      id: 'video', required: true, ok: f.keys ? f.keys.video : null,
      label: 'Video service key',
      fix: f.keys ? `Not set, so calls fall back to a phone call. ${redeploy}` : keysMissing,
    },
    {
      id: 'transcription', required: false, ok: f.keys ? f.keys.transcription : null,
      label: 'Transcription service key',
      fix: f.keys ? `Not set, so the doctor types the whole note. ${redeploy}` : keysMissing,
    },
    {
      id: 'call_history', required: false, ok: f.keys ? f.keys.callHistory : null,
      label: 'Server key for the call history',
      fix: f.keys ? `Not set, so join and leave times are missing from the history. ${redeploy}` : keysMissing,
    },
    {
      id: 'push', required: false, ok: f.pushConfigured,
      label: 'Phone notifications for staff',
      fix: 'Phone notifications are not set up on this installation. Staff still see alerts in the bell while the app is open.',
    },
  ];
}

/** The items that should make an admin think twice before opening booking. */
export function notReady(items: ReadinessItem[]): ReadinessItem[] {
  return items.filter(i => i.ok !== true);
}

/** Ask the server which keys are set. Null when it could not be asked (never throws). */
export async function fetchKeyReadiness(bearer: string | null, fetchImpl: typeof fetch = (...a) => fetch(...a)): Promise<KeyReadiness | null> {
  if (!bearer) return null;
  try {
    const r = await fetchImpl(READINESS_ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' }, body: '{}' });
    if (!r.ok) return null;
    const j = await r.json() as { ok?: boolean; keys?: Partial<KeyReadiness> };
    if (!j?.ok || !j.keys) return null;
    return { video: j.keys.video === true, callHistory: j.keys.callHistory === true, transcription: j.keys.transcription === true };
  } catch {
    return null;
  }
}
