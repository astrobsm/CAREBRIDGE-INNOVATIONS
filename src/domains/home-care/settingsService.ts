/**
 * The shared home-care settings on this device (Dexie homeCareSettings) and
 * in the cloud (home_care_settings), synced by the app's cloud sync like the
 * clinical tables. Pure rules in settings.ts.
 *
 *  useSharedSettings  the row for the user's hospital as it changes (a pull
 *                     from another device included), mirrored into the
 *                     localStorage cache that the synchronous loadSettings()
 *                     reads, so every caller sees it.
 *  saveSharedSettings writes the row (device first, then the cloud); the
 *                     server refuses anyone who may not manage home care.
 *  cloudSharedSettings asks the cloud directly whether a row exists, before a
 *                     device's own settings are offered for everyone.
 */

import { useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../database';
import { supabase } from '../../services/supabaseClient';
import { syncRecord } from '../../services/cloudSyncService';
import {
  asShared, buildShared, DEFAULT_SETTINGS, loadDeviceSettings, newerShared, readSharedCache, refreshSharedCache, sharedSettingsId,
} from './settings';
import type { HomeCareSettings, SharedHomeCareSettings } from './types';

export const SETTINGS_TABLE = 'home_care_settings';

export interface SharedSettingsState {
  /** The settings in force (shared row, else this device's own, else defaults). */
  settings: HomeCareSettings;
  /** The shared row, once known on this device. */
  shared: SharedHomeCareSettings | null;
  /** The row's id for this user. */
  id: string;
  /** This device's settings from before they were shared (null when it had none). */
  device: HomeCareSettings | null;
  /** Still reading the device database. */
  loading: boolean;
}

export function useSharedSettings(hospitalId?: string | null): SharedSettingsState {
  const id = sharedSettingsId(hospitalId);
  const row = useLiveQuery(async () => asShared(await db.homeCareSettings.get(id)) ?? null, [id]);
  const loading = row === undefined;
  useEffect(() => { if (!loading) refreshSharedCache(row, id); }, [row, id, loading]);
  return useMemo(() => {
    // Pure read here; the effect above writes the cache.
    const cached = readSharedCache();
    const mine = cached && cached.id === id ? cached : null;
    const shared = newerShared(mine, row && row.id === id ? row : null);
    return { settings: shared?.settings ?? loadDeviceSettings() ?? { ...DEFAULT_SETTINGS }, shared, id, device: loadDeviceSettings(), loading };
  }, [row, id, loading]);
}

/** Save the shared settings for the user's hospital (this device first, then the cloud). */
export async function saveSharedSettings(s: HomeCareSettings, o: { hospitalId?: string | null; actor: { id: string; name?: string }; prev?: SharedHomeCareSettings | null }): Promise<SharedHomeCareSettings> {
  const rec = buildShared(s, o);
  await db.homeCareSettings.put(rec);
  refreshSharedCache(rec, rec.id);
  await syncRecord('homeCareSettings', rec as unknown as Record<string, unknown>);
  return rec;
}

/**
 * The shared row in the cloud (null when there is none), stored on this
 * device when found. Throws when the cloud cannot be asked.
 */
export async function cloudSharedSettings(id: string): Promise<SharedHomeCareSettings | null> {
  if (!supabase) throw new Error('The cloud connection is not configured on this installation.');
  if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('No internet connection. Connect and try again.');
  const { data, error } = await supabase.from(SETTINGS_TABLE)
    .select('id, hospital_id, settings, updated_by, updated_by_name, created_at, updated_at').eq('id', id).maybeSingle();
  if (error) throw new Error(/does not exist|schema cache/i.test(error.message)
    ? 'Shared settings are not set up on the server yet. An administrator must run supabase/migrations/20261208100000_home_care_settings_photos_reports.sql.'
    : error.message);
  if (!data) return null;
  const d = data as Record<string, unknown>;
  const rec = asShared({
    id: d.id, hospitalId: d.hospital_id ?? undefined, settings: d.settings, updatedBy: d.updated_by,
    updatedByName: d.updated_by_name ?? undefined, createdAt: d.created_at, updatedAt: d.updated_at,
  });
  if (rec) {
    const local = asShared(await db.homeCareSettings.get(rec.id));
    if (!local || Date.parse(rec.updatedAt) > Date.parse(local.updatedAt)) await db.homeCareSettings.put(rec);
  }
  return rec;
}
