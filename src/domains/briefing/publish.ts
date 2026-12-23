/**
 * Sends the briefing to the server so the team links can show it read-only
 * (patient_briefings, supabase/migrations/20270101100000_patient_briefings.sql).
 * Staff devices publish whenever what the slides say changes; nothing is sent
 * when it has not. Ward: one copy (nurses see HIV, as on their link). Home
 * care: a full copy, and one without HIV for the members HIV is not shared
 * with and for caregivers; the server picks which one each link gets.
 */
import { buildBriefing, type BriefingData } from './buildBriefing';
import { contentHash, fitToSize, MAX_STORED_BYTES, toStored, withoutPhotos } from './stored';

export const BRIEFINGS_TABLE = 'patient_briefings';
export type BriefingVariant = 'full' | 'no_hiv';

export interface BriefingRow {
  id: string;
  patient_id: string;
  hospital_id: string | null;
  setting: 'ward' | 'home_care';
  scope_id: string;
  variant: BriefingVariant;
  deck: ReturnType<typeof toStored>;
  content_hash: string;
  built_at: string;
}

/** The rows to publish for one patient (pure). */
export function briefingRows(data: BriefingData, now: Date = new Date()): BriefingRow[] {
  const scope = data.setting === 'ward' ? data.admission?.id : data.enrolment?.id;
  if (!scope) return [];
  const hospital = (data.setting === 'ward' ? data.admission?.hospitalId : data.enrolment?.hospitalId) ?? data.patient.registeredHospitalId ?? null;
  const variants: BriefingVariant[] = data.setting === 'ward' ? ['full'] : ['full', 'no_hiv'];
  return variants.map(variant => {
    // Photos are staff only: the stored copy and its hash leave them out.
    // Cut to the server's limit (the full record can be long): older record slides go first.
    const b = fitToSize(withoutPhotos(buildBriefing({ ...data, hiv: variant === 'full' }, now)));
    return {
      id: `${data.setting}:${scope}:${variant}`, patient_id: data.patient.id, hospital_id: hospital,
      setting: data.setting, scope_id: scope, variant, deck: toStored(b), content_hash: contentHash(b), built_at: now.toISOString(),
    };
  }).filter(r => new TextEncoder().encode(JSON.stringify(r.deck)).length <= MAX_STORED_BYTES);
}

/** What was last sent from this device, by row id (so an unchanged deck is not sent again, even after a reload). */
export const SENT_KEY = 'astrohealth.briefing.sent';
const MAX_REMEMBERED = 300;
const sent = new Map<string, string>();
let loaded = false;
let missingTable = false;

function remembered(): Map<string, string> {
  if (!loaded) {
    loaded = true;
    try {
      const o = JSON.parse(globalThis.localStorage?.getItem(SENT_KEY) ?? '{}') as Record<string, unknown>;
      for (const [k, v] of Object.entries(o)) if (typeof v === 'string') sent.set(k, v);
    } catch { /* nothing remembered */ }
  }
  return sent;
}

function remember(id: string, hash: string) {
  sent.delete(id);
  sent.set(id, hash);
  while (sent.size > MAX_REMEMBERED) sent.delete(sent.keys().next().value as string);
  try { globalThis.localStorage?.setItem(SENT_KEY, JSON.stringify(Object.fromEntries(sent))); } catch { /* storage full: only this session remembers */ }
}

/** Publishes what changed. Quiet when offline, signed out, or before the SQL is run; tries again on the next change. */
export async function publishBriefings(data: BriefingData, now: Date = new Date()): Promise<{ sent: number; skipped: number; error?: string }> {
  if (missingTable) return { sent: 0, skipped: 0, error: 'table missing' };
  const rows = briefingRows(data, now).filter(r => remembered().get(r.id) !== r.content_hash);
  if (!rows.length) return { sent: 0, skipped: 1 };
  const { supabase } = await import('../../services/supabaseClient');
  if (!supabase || (typeof navigator !== 'undefined' && navigator.onLine === false)) return { sent: 0, skipped: rows.length, error: 'offline' };
  const { error } = await supabase.from(BRIEFINGS_TABLE).upsert(rows, { onConflict: 'id' });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === 'PGRST205' || code === '42P01') missingTable = true;
    return { sent: 0, skipped: rows.length, error: code || error.message };
  }
  for (const r of rows) remember(r.id, r.content_hash);
  return { sent: rows.length, skipped: 0 };
}

/** Tests only. */
export function resetPublishState() { sent.clear(); loaded = false; missingTable = false; try { globalThis.localStorage?.removeItem(SENT_KEY); } catch { /* */ } }
