/**
 * Reading scans from the cloud for the patient's record: the scan_jobs rows
 * of every device (merged into this device's store by the never-backwards
 * rule), and a page image that has not been pulled to this device yet.
 * Read-only; writes go through the normal sync path.
 */
import { db } from '../../database';
import { supabase } from '../../services/supabaseClient';
import { hasCloudSession } from '../../services/cloudSession';
import { mergeScanJob, normaliseJob, type ScanJob } from './records';

const camel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

export function jobFromCloudRow(row: Record<string, unknown>): ScanJob {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row)) out[camel(k)] = v;
  return normaliseJob(out as unknown as ScanJob);
}

const canReachCloud = () => !!supabase && (typeof navigator === 'undefined' || navigator.onLine !== false) && hasCloudSession();

/**
 * The patient's scan jobs in the cloud, merged into Dexie. Resolves with the
 * ids the cloud holds, or null when the cloud could not be asked.
 */
export async function refreshPatientScanJobs(patientId: string): Promise<Set<string> | null> {
  if (!canReachCloud() || !supabase) return null;
  try {
    const { data, error } = await supabase.from('scan_jobs').select('*').eq('patient_id', patientId).order('created_at', { ascending: false }).limit(200);
    if (error || !data) return null;
    const ids = new Set<string>();
    for (const row of data as Record<string, unknown>[]) {
      const incoming = jobFromCloudRow(row);
      ids.add(incoming.id);
      await db.transaction('rw', db.scanJobs, async () => {
        const stored = await db.scanJobs.get(incoming.id);
        const merged = mergeScanJob(stored, incoming);
        if (!stored || JSON.stringify(merged) !== JSON.stringify(stored)) await db.scanJobs.put(merged);
      });
    }
    return ids;
  } catch {
    return null;
  }
}

/** A page image from patient_photos (when it has not reached this device yet). */
export async function fetchCloudPage(photoId: string): Promise<{ dataUrl: string; thumbDataUrl?: string } | null> {
  if (!canReachCloud() || !supabase) return null;
  try {
    const { data, error } = await supabase.from('patient_photos').select('data_url, thumb_data_url').eq('id', photoId).maybeSingle();
    if (error || !data) return null;
    const r = data as { data_url?: string; thumb_data_url?: string };
    return r.data_url ? { dataUrl: r.data_url, thumbDataUrl: r.thumb_data_url } : null;
  } catch {
    return null;
  }
}

/** Has this device's copy of the job been sent since it last changed? (The sync push watermark.) */
export function sentFromThisDevice(job: Pick<ScanJob, 'updatedAt'>): boolean {
  try {
    const last = localStorage.getItem('astro_last_push_scanJobs');
    if (!last) return false;
    return new Date(job.updatedAt).getTime() <= new Date(last).getTime();
  } catch {
    return false;
  }
}
