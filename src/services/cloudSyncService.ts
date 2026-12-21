// Enhanced Cloud Sync Service for AstroHEALTH
// Real-time bidirectional sync between local IndexedDB and Supabase
// Version 2.0 - Fixed React imports

import { useState, useEffect } from 'react';
import { db, suppressAudit, resumeAudit } from '../database/db';
import { supabase, isSupabaseConfigured, TABLES, LOCAL_TO_CLOUD_TABLE } from './supabaseClient';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { getCloudSession, hasCloudSession, setCloudSession, type CloudSession } from './cloudSession';
import { canPushUserRow, mayPushHomeCareSettings, mayPushSignoffAnswer, prepareUserRowsForPush, stripSecretColumns } from './userSyncRules';
import { mergeRealtimeUpdate } from './realtimeMerge';
import { mergeScanJob, type ScanJob } from '../domains/scan-queue/records';
import { mergeChartCopies } from '../domains/medications/chartMerge';
import { dayFromChartId } from '../domains/medications/chart';
import type { DailyMedicationChart } from '../domains/medication-chart/types';
import {
  EPOCH_ISO, recordTimestamp, planScopePurge, parseAccessPolicy, purgeKey, shouldReconcile,
  keptUnsyncedMessage, type PurgeMark, type CachedAccessPolicy,
} from './scopePurge';
import {
  loadExcludedRegistry, saveExcludedRegistry, recordExcludedColumn, clearExcludedColumns, isDueForCheck,
  classifyColumnProbe, hasValue, keepAwaitingColumns, watermarkFor, watermarkMs, isPayloadTooLarge,
  batchBySize, jsonBytes, recordOversizedRow, forgetOversizedRows, loadOversizedRows,
  COLUMN_RETRY_MS, type ExcludedRegistry, type OversizedRow,
} from './syncRepair';

// Sync state management
export interface CloudSyncState {
  isOnline: boolean;
  isSyncing: boolean;
  lastSyncAt: Date | null;
  pendingChanges: number;
  error: string | null;
}

let syncState: CloudSyncState = {
  isOnline: navigator.onLine,
  isSyncing: false,
  lastSyncAt: null,
  pendingChanges: 0,
  error: null,
};

const syncListeners: Set<(state: CloudSyncState) => void> = new Set();
let realtimeChannels: RealtimeChannel[] = [];
let syncInterval: ReturnType<typeof setTimeout> | null = null;

// ===== Incremental sync tracking =====
// Only pull/push records changed since the last successful sync
const PULL_TIMESTAMP_KEY = 'astrohealth_last_pull_at';
const PUSH_TIMESTAMP_KEY = 'astrohealth_last_push_at';
let lastSuccessfulPullAt: string | null = null;
let lastSuccessfulPushAt: string | null = null;
try {
  lastSuccessfulPullAt = localStorage.getItem(PULL_TIMESTAMP_KEY);
  lastSuccessfulPushAt = localStorage.getItem(PUSH_TIMESTAMP_KEY);
} catch { /* ignore in SSR/no-storage environments */ }

// ===== Exponential backoff for sync failures =====
const BASE_SYNC_INTERVAL_MS = 30_000;   // 30 seconds base interval
const MAX_SYNC_INTERVAL_MS = 300_000;   // 5 minutes max backoff
const SUPABASE_PAYMENT_PAUSE_MS = 10 * 60 * 1000; // 10 minutes
let supabasePaymentPausedUntil = 0;

function getSupabasePaymentPauseRemainingMs(): number {
  return Math.max(0, supabasePaymentPausedUntil - Date.now());
}

function isSupabasePaymentPaused(): boolean {
  return getSupabasePaymentPauseRemainingMs() > 0;
}

function isSupabasePaymentError(error: unknown, status?: number | null): boolean {
  const err = error as { code?: unknown; message?: unknown; status?: unknown } | null | undefined;
  return status === 402 ||
    err?.status === 402 ||
    err?.code === '402' ||
    String(err?.message || '').toLowerCase().includes('payment required');
}

function pauseSupabaseForPayment(error: unknown, tableName?: string): void {
  supabasePaymentPausedUntil = Date.now() + SUPABASE_PAYMENT_PAUSE_MS;
  const minutes = Math.ceil(SUPABASE_PAYMENT_PAUSE_MS / 60000);
  const tableSuffix = tableName ? ` while syncing ${tableName}` : '';
  const message = `Supabase returned HTTP 402${tableSuffix}. Cloud sync paused for ${minutes} minutes; local offline writes are preserved.`;
  console.error(`[CloudSync] ${message}`, error);
  updateSyncState({ isSyncing: false, error: message });
  currentSyncIntervalMs = Math.max(currentSyncIntervalMs, SUPABASE_PAYMENT_PAUSE_MS);
  rescheduleSync();
}

// ===== Network availability guard =====
function isNetworkAvailable(): boolean {
  return navigator.onLine && isSupabaseConfigured() && !!supabase && !isSupabasePaymentPaused();
}

// ── Unified backoff helpers (use the constants above) ──
let consecutiveFailures = 0;
let currentSyncIntervalMs = BASE_SYNC_INTERVAL_MS;

function nextBackoffInterval(): number {
  consecutiveFailures++;
  currentSyncIntervalMs = Math.min(
    BASE_SYNC_INTERVAL_MS * Math.pow(2, consecutiveFailures),
    MAX_SYNC_INTERVAL_MS,
  );
  return currentSyncIntervalMs;
}

function resetBackoff(): void {
  consecutiveFailures = 0;
  currentSyncIntervalMs = BASE_SYNC_INTERVAL_MS;
}

/** Restart the periodic sync timer with the current (possibly backed-off) interval. */
function rescheduleSync(): void {
  if (syncInterval) clearInterval(syncInterval);
  syncInterval = setInterval(() => {
    if (navigator.onLine && isSupabaseConfigured() && !isSupabasePaymentPaused()) {
      fullSync();
    } else if (isSupabasePaymentPaused()) {
      const seconds = Math.ceil(getSupabasePaymentPauseRemainingMs() / 1000);
      console.warn(`[CloudSync] Supabase sync paused after HTTP 402; retry in ~${seconds}s`);
    }
  }, currentSyncIntervalMs);
}

// ── Per-table last-pushed timestamp (dirty-record tracking) ──
const LAST_PUSH_PREFIX = 'astro_last_push_';

function getLastPushTime(tableName: string): string {
  return localStorage.getItem(`${LAST_PUSH_PREFIX}${tableName}`) || EPOCH_ISO;
}

// recordTimestamp (a record's effective "modified" time) lives in scopePurge.ts:
// the push engine and the out-of-scope purge must agree on what "synced" means.

function setLastPushTime(tableName: string, iso: string): void {
  localStorage.setItem(`${LAST_PUSH_PREFIX}${tableName}`, iso);
}

// ── Realtime debounce map (recordId → timer) ──
const realtimeDebounce = new Map<string, ReturnType<typeof setTimeout>>();
const REALTIME_DEBOUNCE_MS = 500; // collapse rapid successive changes

// Echo-back prevention: track recently synced record IDs to skip real-time echo
const recentlySyncedIds = new Map<string, number>(); // id -> timestamp
const ECHO_BACK_TTL_MS = 10000; // 10 seconds TTL

function markRecentlySynced(id: string): void {
  recentlySyncedIds.set(id, Date.now());
  // Cleanup old entries
  const now = Date.now();
  for (const [key, ts] of recentlySyncedIds) {
    if (now - ts > ECHO_BACK_TTL_MS) {
      recentlySyncedIds.delete(key);
    }
  }
}

function isRecentlySynced(id: string): boolean {
  const ts = recentlySyncedIds.get(id);
  if (!ts) return false;
  if (Date.now() - ts > ECHO_BACK_TTL_MS) {
    recentlySyncedIds.delete(id);
    return false;
  }
  return true;
}

// Retry tracking for real-time subscriptions
const subscriptionRetryCount = new Map<string, number>();
const MAX_RETRY_COUNT = 5;
const BASE_RETRY_DELAY_MS = 2000;

// Track columns that Supabase doesn't recognize per table (PGRST204 errors)
// This prevents repeated 400 errors for missing columns until the migration is applied
const excludedColumnsPerTable = new Map<string, Set<string>>();

// Never sync the raw per-page images for scanned documents — they are large and
// already embedded in the generated PDF. The PDF, OCR text and extracted fields
// still sync, so the document survives device loss without bloating the payload.
excludedColumnsPerTable.set('scanned_documents', new Set(['pages']));
// Exclusions by design (as set just above): never persisted, re-checked or re-sent.
const PERMANENT_EXCLUSIONS: Record<string, ReadonlySet<string>> = {
  scanned_documents: new Set(['pages']),
};

// Columns dropped because the cloud did not have them yet, persisted with the
// time they were first dropped (syncRepair.ts). Kept across restarts so that,
// once the owner runs the SQL that adds a column, every row that went up
// without it is sent again (recheckExcludedColumns), and so that a pull does
// not overwrite the device's value with the cloud's empty one meanwhile.
let excludedRegistry: ExcludedRegistry = {};
function safeStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}
function hydrateExcludedColumns(): void {
  excludedRegistry = loadExcludedRegistry(safeStorage());
  for (const [table, entry] of Object.entries(excludedRegistry)) {
    let set = excludedColumnsPerTable.get(table);
    if (!set) { set = new Set(); excludedColumnsPerTable.set(table, set); }
    for (const c of Object.keys(entry.columns)) set.add(c);
  }
}
hydrateExcludedColumns();

/** Local (camelCase) field name of a cloud column, as convertFromSupabase names it. */
function cloudKeyToLocal(key: string): string {
  return REVERSE_FIELD_MAPPINGS[key] || key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
}

/** Local field names of the columns this device dropped for a table and has not re-sent yet. */
function awaitingLocalKeys(localTableName: string): string[] {
  const cloud = getCloudTableName(localTableName);
  const entry = cloud ? excludedRegistry[cloud] : undefined;
  return entry ? Object.keys(entry.columns).map(cloudKeyToLocal) : [];
}

/** A row from the cloud, with this device's values kept for columns the cloud never received. */
function withAwaitingColumns(localTableName: string, local: Record<string, unknown> | null | undefined, incoming: Record<string, unknown>): Record<string, unknown> {
  return keepAwaitingColumns(local, incoming, awaitingLocalKeys(localTableName));
}

/**
 * Strip columns that have been flagged as missing from Supabase schema.
 * Returns a cleaned record and the list of stripped columns (if any).
 */
function stripExcludedColumns(cloudTableName: string, record: Record<string, unknown>): Record<string, unknown> {
  const excluded = excludedColumnsPerTable.get(cloudTableName);
  if (!excluded || excluded.size === 0) return record;
  const cleaned: Record<string, unknown> = {};
  for (const key in record) {
    if (!excluded.has(key)) {
      cleaned[key] = record[key];
    }
  }
  return cleaned;
}

/**
 * Parse PGRST204 error messages to extract the offending column name.
 * Example message: "Could not find the 'implementation_logs' column of 'treatment_plans' in the schema cache"
 */
function extractMissingColumn(errorMessage: string): string | null {
  const match = errorMessage.match(/Could not find the '([^']+)' column/);
  return match ? match[1] : null;
}

// PostgREST names one unknown column per error. A release that adds several
// columns to a table (burn_assessments: weight_kg, weight_source, weight_at)
// before the owner has run its SQL needs a retry per column, plus room for
// one already missing; with 3 the row could be left unsent.
const MAX_MISSING_COLUMN_RETRIES = 6;

/**
 * Record a column as excluded for a given table, so future upserts skip it.
 */
function markColumnExcluded(cloudTableName: string, column: string): void {
  let excluded = excludedColumnsPerTable.get(cloudTableName);
  if (!excluded) {
    excluded = new Set();
    excludedColumnsPerTable.set(cloudTableName, excluded);
  }
  if (!excluded.has(column)) {
    excluded.add(column);
    console.warn(`[CloudSync] Column "${column}" excluded from "${cloudTableName}" syncs (not in Supabase schema). Run the latest SQL migration to add it.`);
  }
  // Remembered (with when) so the rows sent without it go up again once it exists.
  if (!PERMANENT_EXCLUSIONS[cloudTableName]?.has(column)) {
    if (recordExcludedColumn(excludedRegistry, cloudTableName, column, new Date().toISOString())) {
      saveExcludedRegistry(safeStorage(), excludedRegistry);
    }
  }
}

/**
 * Ask the cloud whether the columns this device had to drop exist yet (a
 * select of the column with limit 0: 42703 / PGRST204 means still missing),
 * at most once a day per table unless `force`. For a column that now exists:
 * it is no longer stripped, and every local row with a value in it is sent
 * again through the push engine (same filters, same chart merge path). It is
 * forgotten only once those rows went up without error; until then a pull
 * keeps the device's value. Never throws.
 */
export async function recheckExcludedColumns(opts: { force?: boolean } = {}): Promise<{
  restored: Array<{ table: string; columns: string[]; resent: number; failed: number }>;
  stillMissing: Array<{ table: string; columns: string[] }>;
}> {
  const restored: Array<{ table: string; columns: string[]; resent: number; failed: number }> = [];
  const stillMissing: Array<{ table: string; columns: string[] }> = [];
  if (!supabase || !isNetworkAvailable() || !hasCloudSession()) return { restored, stillMissing };
  const now = Date.now();
  for (const cloudTable of Object.keys(excludedRegistry)) {
    const entry = excludedRegistry[cloudTable];
    if (!isDueForCheck(entry, now, opts.force)) continue;
    try {
      const present: string[] = [];
      const missing: string[] = [];
      let unknown = false;
      for (const column of Object.keys(entry.columns)) {
        const { error, status } = await supabase.from(cloudTable).select(column).limit(0);
        if (error && isSupabasePaymentError(error, status)) { pauseSupabaseForPayment(error, cloudTable); return { restored, stillMissing }; }
        const verdict = classifyColumnProbe(error);
        if (verdict === 'present') present.push(column);
        else if (verdict === 'missing') missing.push(column);
        else unknown = true;
      }
      if (missing.length) stillMissing.push({ table: cloudTable, columns: missing });

      let retrySoon = unknown;
      if (present.length) {
        const excluded = excludedColumnsPerTable.get(cloudTable);
        for (const c of present) excluded?.delete(c);
        console.log(`[CloudSync] Column(s) ${present.join(', ')} now exist in "${cloudTable}": re-sending the rows that went up without them.`);
        let resent = 0;
        let failed = 0;
        let incomplete = false;
        const locals = Object.keys(LOCAL_TO_CLOUD_TABLE).filter(l => LOCAL_TO_CLOUD_TABLE[l] === cloudTable);
        for (const local of locals) {
          const outcome = await pushTable(local, cloudTable, {
            selection: 'rows',
            filter: (row) => {
              const cloudRow = convertToSupabase(row);
              return present.some(c => hasValue(cloudRow[c]));
            },
          });
          resent += outcome.pushed;
          failed += outcome.failed;
          if (outcome.failed > 0 || outcome.paused || outcome.error) incomplete = true;
        }
        // Dropped again on the re-send (the cloud's schema cache not reloaded yet): keep it.
        const settled = present.filter(c => !excludedColumnsPerTable.get(cloudTable)?.has(c));
        if (!incomplete && settled.length) clearExcludedColumns(excludedRegistry, cloudTable, settled);
        if (incomplete || settled.length < present.length) retrySoon = true;
        restored.push({ table: cloudTable, columns: present, resent, failed });
      }
      const still = excludedRegistry[cloudTable];
      if (still) {
        still.checkedAt = new Date(now).toISOString();
        if (retrySoon) still.retryAt = new Date(now + COLUMN_RETRY_MS).toISOString();
        else delete still.retryAt;
      }
      saveExcludedRegistry(safeStorage(), excludedRegistry);
    } catch (err) {
      console.warn(`[CloudSync] Could not re-check dropped columns of ${cloudTable}:`, err);
    }
  }
  return { restored, stillMissing };
}

// ===== Settings -> Re-send all records on this device =====

export interface ResendProgress {
  phase: 'counting' | 'pull' | 'columns' | 'push' | 'done';
  tablesDone: number;
  tablesTotal: number;
  table?: string;
  recordsTotal: number;
  pushed: number;
  failed: number;
  tooLarge: number;
}

export interface ResendSummary {
  ok: boolean;
  message: string;
  tables: number;
  selected: number;
  pushed: number;
  failed: number;
  tooLarge: number;
  failedTables: string[];
}

let resendRunning = false;

const refusedResend = (message: string): ResendSummary => ({
  ok: false, message, tables: 0, selected: 0, pushed: 0, failed: 0, tooLarge: 0, failedTables: [],
});

/**
 * Re-send every local row of every synced table to the cloud: the repair for a
 * device that missed rows. Administrators only (super_admin, hospital_admin).
 * Brings the device up to date from the cloud first (so a stale copy is not
 * sent over a newer one), re-checks dropped columns, then sends every row
 * through the same push engine as the normal sync: the same per-table rules
 * (users, sign-off answers, home-care settings, medication charts merged on
 * the server), batched, upserts by id (idempotent). Never deletes anything,
 * here or in the cloud, and never moves the watermarks.
 */
export async function resendAllRecords(onProgress?: (p: ResendProgress) => void): Promise<ResendSummary> {
  const session = getCloudSession();
  if (!session) return refusedResend('Sign in online first: this device has no cloud session.');
  if (!session.isAdmin) return refusedResend('Only an administrator can re-send all records.');
  if (!isSupabaseConfigured() || !supabase) return refusedResend('Cloud sync is not configured on this device.');
  if (!navigator.onLine) return refusedResend('This device is offline. Connect to the internet and try again.');
  if (isSupabasePaymentPaused()) return refusedResend('Cloud sync is paused (Supabase returned HTTP 402). Try again later.');
  if (resendRunning) return refusedResend('A re-send is already running on this device.');

  resendRunning = true;
  let claimed = false;
  try {
    // Let a running sync finish (it would otherwise race this one).
    const deadline = Date.now() + 120_000;
    while (syncState.isSyncing && Date.now() < deadline) await new Promise(r => setTimeout(r, 500));
    if (syncState.isSyncing) return refusedResend('A sync is still running. Try again in a minute.');
    // While this runs the periodic sync sees "in progress" and waits.
    updateSyncState({ isSyncing: true, error: null });
    claimed = true;

    const p: ResendProgress = { phase: 'counting', tablesDone: 0, tablesTotal: 0, recordsTotal: 0, pushed: 0, failed: 0, tooLarge: 0 };
    const report = () => { try { onProgress?.({ ...p }); } catch { /* the screen's problem */ } };
    report();
    await pushAllToCloud({ selection: 'all', dryRun: true, onTable: (_t, o) => { p.tablesTotal++; p.recordsTotal += o.selected; } });

    p.phase = 'pull'; report();
    await pullAllFromCloud();

    p.phase = 'columns'; report();
    await recheckExcludedColumns({ force: true });

    p.phase = 'push'; report();
    const failedTables: string[] = [];
    let selected = 0;
    await pushAllToCloud({
      selection: 'all',
      onTable: (table, o) => {
        p.tablesDone++;
        p.table = table;
        p.pushed += o.pushed;
        p.failed += o.failed;
        p.tooLarge += o.tooLarge;
        selected += o.selected;
        if (o.failed > 0 || o.error || o.paused) failedTables.push(table);
        report();
      },
    });

    p.phase = 'done'; report();
    const ok = p.failed === 0 && failedTables.length === 0;
    const parts = [`${p.pushed} of ${selected} records sent`];
    if (p.failed) parts.push(`${p.failed} failed`);
    if (p.tooLarge) parts.push(`${p.tooLarge} too large to upload`);
    const message = ok
      ? `Done: ${parts.join(', ')}.`
      : `Finished with problems: ${parts.join(', ')}${failedTables.length ? ` (${failedTables.join(', ')})` : ''}. Nothing was deleted; run it again later.`;
    console.log(`[CloudSync] Re-send all records: ${message}`);
    return { ok, message, tables: p.tablesDone, selected, pushed: p.pushed, failed: p.failed, tooLarge: p.tooLarge, failedTables };
  } catch (err) {
    console.error('[CloudSync] Re-send all records failed:', err);
    return refusedResend(`Re-send stopped: ${err instanceof Error ? err.message : String(err)}. Nothing was deleted.`);
  } finally {
    resendRunning = false;
    if (claimed) updateSyncState({ isSyncing: false });
  }
}

/** Test hook: forget the dropped-column state and reload it from storage. */
export function reloadExcludedColumnsForTests(): void {
  excludedColumnsPerTable.clear();
  for (const [t, cols] of Object.entries(PERMANENT_EXCLUSIONS)) excludedColumnsPerTable.set(t, new Set(cols));
  hydrateExcludedColumns();
}

/** The columns this device is waiting to re-send, per cloud table (for the Settings screen). */
export function getAwaitingColumns(): Array<{ table: string; columns: string[]; since: string }> {
  return Object.entries(excludedRegistry).map(([table, e]) => ({
    table,
    columns: Object.keys(e.columns),
    since: Object.values(e.columns).sort()[0],
  }));
}

/** Rows the server refused as too large to upload (for the Settings screen). */
export function getOversizedRows(): OversizedRow[] {
  return loadOversizedRows(safeStorage());
}

// Subscribe to sync state changes
export function subscribeSyncState(callback: (state: CloudSyncState) => void): () => void {
  syncListeners.add(callback);
  callback(syncState);
  return () => syncListeners.delete(callback);
}

function notifySyncListeners(): void {
  syncListeners.forEach((cb) => {
    try {
      if (typeof cb === 'function') {
        cb(syncState);
      } else {
        console.error('[CloudSync] Invalid listener (not a function):', typeof cb);
        syncListeners.delete(cb);
      }
    } catch (err) {
      console.error('[CloudSync] Error in sync listener:', err);
    }
  });
}

function updateSyncState(updates: Partial<CloudSyncState>) {
  syncState = { ...syncState, ...updates };
  notifySyncListeners();
}

// Migration key to track if we've sanitized the database
const SANITIZE_MIGRATION_KEY = 'astrohealth_db_sanitized_v2';

/**
 * Sanitizes a single value, converting Date objects and other problematic types to strings.
 * This is a simpler version for migrating existing data.
 */
function sanitizeExistingValue(value: unknown): unknown {
  if (value === null || value === undefined) return value;
  
  // Date objects -> ISO strings
  if (value instanceof Date) {
    return isNaN(value.getTime()) ? null : value.toISOString();
  }
  
  // Map -> plain object
  if (value instanceof Map) {
    const obj: Record<string, unknown> = {};
    value.forEach((v, k) => {
      obj[String(k)] = sanitizeExistingValue(v);
    });
    return obj;
  }
  
  // Set -> array
  if (value instanceof Set) {
    return Array.from(value).map(sanitizeExistingValue);
  }
  
  // Arrays
  if (Array.isArray(value)) {
    return value.map(sanitizeExistingValue);
  }
  
  // Objects
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    
    // Check for Firestore timestamps
    if (keys.includes('seconds') && typeof (obj as any).seconds === 'number') {
      return new Date((obj as any).seconds * 1000).toISOString();
    }
    
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      result[key] = sanitizeExistingValue(obj[key]);
    }
    return result;
  }
  
  return value;
}

/**
 * One-time migration to sanitize existing IndexedDB data.
 * Converts all Date objects to ISO strings to prevent React #310 errors.
 */
async function sanitizeExistingData(): Promise<void> {
  // Check if we've already run this migration
  if (localStorage.getItem(SANITIZE_MIGRATION_KEY)) {
    console.log('[CloudSync] Database already sanitized, skipping migration');
    return;
  }
  
  console.log('[CloudSync] Starting database sanitization migration...');
  
  // Tables that are most likely to have Date objects
  const tablesToSanitize = [
    'patients',
    'admissions', 
    'appointments',
    'prescriptions',
    'chatMessages',
    'chatRooms',
    'medicationCharts',
    'clinicalEncounters',
    'vitalSigns',
    'surgeries',
    'wounds',
    'labRequests',
    'investigations',
    'invoices',
    'treatmentPlans',
    'wardRounds',
  ];
  
  let totalSanitized = 0;
  
  for (const tableName of tablesToSanitize) {
    try {
      const table = (db as any)[tableName];
      if (!table) continue;
      
      const records = await table.toArray();
      let sanitizedCount = 0;
      
      for (const record of records) {
        let needsUpdate = false;
        const sanitizedRecord: Record<string, unknown> = {};
        
        for (const key in record) {
          const originalValue = record[key];
          const sanitizedValue = sanitizeExistingValue(originalValue);
          
          // Check if value changed (Date was converted)
          if (originalValue instanceof Date || 
              (originalValue instanceof Map) || 
              (originalValue instanceof Set) ||
              JSON.stringify(originalValue) !== JSON.stringify(sanitizedValue)) {
            needsUpdate = true;
          }
          
          sanitizedRecord[key] = sanitizedValue;
        }
        
        if (needsUpdate) {
          await table.put(sanitizedRecord);
          sanitizedCount++;
        }
      }
      
      if (sanitizedCount > 0) {
        console.log(`[CloudSync] Sanitized ${sanitizedCount} records in ${tableName}`);
        totalSanitized += sanitizedCount;
      }
    } catch (err) {
      console.warn(`[CloudSync] Failed to sanitize ${tableName}:`, err);
    }
  }
  
  console.log(`[CloudSync] Database sanitization complete. Total records sanitized: ${totalSanitized}`);
  localStorage.setItem(SANITIZE_MIGRATION_KEY, new Date().toISOString());
}

// Guard to prevent multiple initializations
let isCloudSyncInitialized = false;

// Initialize cloud sync with real-time subscriptions
export function initCloudSync() {
  if (isCloudSyncInitialized) {
    console.log('[CloudSync] Already initialized, skipping');
    return;
  }
  isCloudSyncInitialized = true;
  
  console.log('[CloudSync] Initializing cloud sync...');
  console.log('[CloudSync] Supabase configured:', isSupabaseConfigured());
  console.log('[CloudSync] Online:', navigator.onLine);
  
  // Run database sanitization migration FIRST to fix any existing Date objects
  // This prevents React #310 errors from data stored before the fix
  sanitizeExistingData().then(() => {
    console.log('[CloudSync] Database sanitization check complete');
  }).catch(err => {
    console.warn('[CloudSync] Database sanitization failed:', err);
  });
  
  // Expose test function to browser console for debugging
  (window as any).testSupabaseConnection = testSupabaseConnection;
  (window as any).triggerSync = fullSync;
  
  // Monitor online/offline status
  window.addEventListener('online', () => {
    console.log('[CloudSync] Device online');
    updateSyncState({ isOnline: true });
    resetBackoff();
    // Only with a real session: before sign-in, after sign-out and while
    // signed in offline there is nothing this device may send or fetch.
    if (isSupabaseConfigured() && hasCloudSession()) {
      fullSync();
      rescheduleSync(); // restart timer at base interval
    }
  });

  window.addEventListener('offline', () => {
    console.log('[CloudSync] Device offline');
    updateSyncState({ isOnline: false });
  });

  // Nothing is synced from here: syncing starts when AuthContext has a real
  // Supabase session for an active user and calls startCloudSync().
  if (hasCloudSession()) beginSessionSync();
}

/** First sync, realtime and the periodic loop for the current session. */
function beginSessionSync(): void {
  if (!navigator.onLine || !isSupabaseConfigured() || !hasCloudSession()) {
    console.log('[CloudSync] Skipping sync - offline, not configured, or no session');
    return;
  }
  console.log('[CloudSync] Starting initial sync...');
  // Pull data first, then set up real-time
  fullSync().then(() => {
    if (!hasCloudSession()) return; // signed out meanwhile
    console.log('[CloudSync] Initial sync complete, setting up real-time...');
    setupRealtimeSubscriptions();
  }).catch(err => {
    console.error('[CloudSync] Initial sync failed:', err);
  });

  // Single periodic sync loop (backs off on failures). fullSync already pulls
  // every table — including the critical clinical ones — so there is no
  // separate critical-data poller; realtime subscriptions handle immediacy.
  rescheduleSync();
}

/**
 * Start cloud sync and realtime for a signed-in user with a real Supabase
 * session. Called by AuthContext after an online sign-in or a session
 * restore — never for an offline (verifier-only) sign-in.
 */
export function startCloudSync(session: CloudSession): void {
  const previous = getCloudSession();
  setCloudSession(session);
  if (!isCloudSyncInitialized) {
    initCloudSync(); // registers listeners, then begins the session sync
  } else if (!previous || previous.appUserId !== session.appUserId) {
    beginSessionSync();
  }
}

/** Stop syncing and drop realtime channels. Called on sign-out. */
export function stopCloudSync(): void {
  setCloudSession(null);
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
  realtimeDebounce.forEach(timer => clearTimeout(timer));
  realtimeDebounce.clear();
  recentlySyncedIds.clear();
  subscriptionRetryCount.clear();
  resetBackoff();
  if (supabase) {
    realtimeChannels.forEach(channel => {
      try { supabase?.removeChannel(channel); } catch (_e) { /* ignore */ }
    });
  }
  realtimeChannels = [];
  isSettingUpSubscriptions = false;
}

// Test Supabase connection and verify tables exist
export async function testSupabaseConnection(): Promise<{ success: boolean; message: string; details?: any }> {
  console.log('[CloudSync] Testing Supabase connection...');
  
  if (!isSupabaseConfigured() || !supabase) {
    return { success: false, message: 'Supabase not configured. Check VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY environment variables.' };
  }

  try {
    // Try to query the patients table
    const { data, error, status } = await supabase
      .from('patients')
      .select('id')
      .limit(1);

    if (error) {
      if (isSupabasePaymentError(error, status)) {
        pauseSupabaseForPayment(error, 'patients');
      }
      console.error('[CloudSync] Supabase test failed:', error);
      return { 
        success: false, 
        message: `Database error: ${error.message}. Code: ${error.code}`,
        details: { error, status }
      };
    }

    console.log('[CloudSync] Supabase connection successful!');
    return { 
      success: true, 
      message: 'Connected to Supabase successfully!',
      details: { recordCount: data?.length || 0, status }
    };
  } catch (err) {
    console.error('[CloudSync] Connection test error:', err);
    return { 
      success: false, 
      message: err instanceof Error ? err.message : 'Unknown error',
      details: err
    };
  }
}

// Debug function to diagnose sync issues
export async function debugUserSync(): Promise<{
  local: { count: number; users: any[] };
  cloud: { count: number; users: any[]; error?: string };
  diagnosis: string[];
}> {
  const diagnosis: string[] = [];
  
  // Get local users
  let localUsers: any[] = [];
  try {
    localUsers = await db.users.toArray();
    console.log('[CloudSync Debug] Local users:', localUsers.length, localUsers);
  } catch (err) {
    diagnosis.push(`Error reading local users: ${err}`);
  }
  
  // Get cloud users
  let cloudUsers: any[] = [];
  let cloudError: string | undefined;
  
  if (!isSupabaseConfigured() || !supabase) {
    cloudError = 'Supabase not configured';
    diagnosis.push('Supabase is not configured - check environment variables');
  } else {
    try {
      const { data, error } = await supabase
        .from(TABLES.users)
        .select('*');
      
      if (error) {
        cloudError = `${error.message} (code: ${error.code}, details: ${error.details})`;
        diagnosis.push(`Cloud query error: ${cloudError}`);
        
        if (error.code === '42P01') {
          diagnosis.push('CRITICAL: The "users" table does not exist in Supabase! Run the supabase-users-sync-fix.sql migration.');
        }
      } else {
        cloudUsers = data || [];
        console.log('[CloudSync Debug] Cloud users:', cloudUsers.length, cloudUsers);
      }
    } catch (err) {
      cloudError = `Exception: ${err}`;
      diagnosis.push(`Cloud exception: ${err}`);
    }
  }
  
  // Compare and diagnose
  if (localUsers.length > cloudUsers.length) {
    diagnosis.push(`Local has ${localUsers.length} users but cloud only has ${cloudUsers.length}. Users need to be pushed to cloud.`);
    
    // Find missing users
    const cloudIds = new Set(cloudUsers.map(u => u.id));
    const missingInCloud = localUsers.filter(u => !cloudIds.has(u.id));
    diagnosis.push(`Missing in cloud: ${missingInCloud.map(u => u.username || u.email).join(', ')}`);
  } else if (cloudUsers.length > localUsers.length) {
    diagnosis.push(`Cloud has ${cloudUsers.length} users but local only has ${localUsers.length}. Users need to be pulled from cloud.`);
    
    // Find missing users
    const localIds = new Set(localUsers.map(u => u.id));
    const missingLocally = cloudUsers.filter((u: any) => !localIds.has(u.id));
    diagnosis.push(`Missing locally: ${missingLocally.map((u: any) => u.username || u.email).join(', ')}`);
  } else if (localUsers.length === cloudUsers.length && localUsers.length > 0) {
    diagnosis.push(`Both have ${localUsers.length} users - sync appears to be working.`);
  }
  
  if (localUsers.length === 0 && cloudUsers.length === 0) {
    diagnosis.push('No users in either local or cloud storage.');
  }
  
  return {
    local: { count: localUsers.length, users: localUsers },
    cloud: { count: cloudUsers.length, users: cloudUsers, error: cloudError },
    diagnosis,
  };
}

// Expose debug function to window for browser console access
(window as any).debugUserSync = debugUserSync;

// Force push users to cloud (for debugging)
export async function forcePushUsers(): Promise<{ success: boolean; message: string; details?: any }> {
  if (!isSupabaseConfigured() || !supabase) {
    return { success: false, message: 'Supabase not configured' };
  }
  if (!hasCloudSession()) {
    return { success: false, message: 'Not signed in' };
  }

  try {
    const localUsers = prepareUserRowsForPush(
      getCloudSession(),
      (await db.users.toArray()) as unknown as Record<string, unknown>[],
    );
    console.log('[CloudSync] Force pushing', localUsers.length, 'users to cloud...');
    
    if (localUsers.length === 0) {
      return { success: true, message: 'No local users to push' };
    }
    
    // Convert to Supabase format (cast to any to handle User type)
    const preparedUsers = localUsers.map((user: any) =>
      stripSecretColumns(TABLES.users, convertToSupabase(user as Record<string, unknown>))
    );
    console.log('[CloudSync] Prepared users for upload:', preparedUsers);
    
    const { error, data } = await supabase
      .from(TABLES.users)
      .upsert(preparedUsers, { onConflict: 'id', ignoreDuplicates: false });
    
    if (error) {
      console.error('[CloudSync] Force push failed:', error);
      return { 
        success: false, 
        message: `Push failed: ${error.message}`,
        details: { code: error.code, details: error.details, hint: error.hint }
      };
    }
    
    console.log('[CloudSync] Force push successful!');
    return { success: true, message: `Pushed ${localUsers.length} users to cloud`, details: data };
  } catch (err) {
    console.error('[CloudSync] Force push exception:', err);
    return { success: false, message: `Exception: ${err}` };
  }
}

// Force pull users from cloud (for debugging)
export async function forcePullUsers(): Promise<{ success: boolean; message: string; details?: any }> {
  if (!isSupabaseConfigured() || !supabase) {
    return { success: false, message: 'Supabase not configured' };
  }
  
  try {
    const { data, error } = await supabase
      .from(TABLES.users)
      .select('*');
    
    if (error) {
      return { 
        success: false, 
        message: `Pull failed: ${error.message}`,
        details: { code: error.code, details: error.details }
      };
    }
    
    if (!data || data.length === 0) {
      return { success: true, message: 'No users in cloud to pull' };
    }
    
    console.log('[CloudSync] Pulled', data.length, 'users from cloud:', data);
    
    // Convert and save locally
    let added = 0;
    let updated = 0;
    
    for (const cloudRecord of data) {
      const record = userFromCloudRow(cloudRecord) as any;
      try {
        const existing = await db.users.get(record.id as string);
        if (existing) {
          await db.users.put(record);
          updated++;
        } else {
          await db.users.add(record);
          added++;
        }
      } catch (err) {
        try {
          await db.users.put(record);
          updated++;
        } catch {
          console.error('[CloudSync] Failed to save user:', record.id, err);
        }
      }
    }
    
    return { 
      success: true, 
      message: `Pulled ${data.length} users: ${added} added, ${updated} updated`,
      details: { total: data.length, added, updated }
    };
  } catch (err) {
    return { success: false, message: `Exception: ${err}` };
  }
}

// Expose force sync functions to window for debugging
(window as any).forcePushUsers = forcePushUsers;
(window as any).forcePullUsers = forcePullUsers;

// Full bidirectional sync
export async function fullSync(): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) {
    console.log('[CloudSync] Supabase not configured, skipping sync');
    return;
  }

  if (!hasCloudSession()) {
    console.log('[CloudSync] No signed-in session, skipping sync');
    return;
  }

  if (isSupabasePaymentPaused()) {
    const seconds = Math.ceil(getSupabasePaymentPauseRemainingMs() / 1000);
    console.warn(`[CloudSync] Supabase sync paused after HTTP 402; retry in ~${seconds}s`);
    updateSyncState({ isSyncing: false, error: `Supabase returned HTTP 402. Cloud sync paused; retry in ~${seconds}s.` });
    return;
  }

  if (syncState.isSyncing) {
    console.log('[CloudSync] Sync already in progress');
    return;
  }

  try {
    updateSyncState({ isSyncing: true, error: null });
    console.log('[CloudSync] Starting full sync...');

    // First pull from cloud (to get changes from other devices)
    await pullAllFromCloud();
    
    // Then push local changes to cloud
    await pushAllToCloud();

    // Hospital scoping: drop synced rows this user can no longer see (a
    // previous user's patients on a shared device). Never throws.
    await reconcileLocalScope();

    // Columns dropped because the cloud lacked them: once a day per table, ask
    // whether they exist yet and, if so, re-send the rows that went up without
    // them. Never throws.
    await recheckExcludedColumns();

    resetBackoff();
    rescheduleSync();
    updateSyncState({
      isSyncing: false,
      lastSyncAt: new Date(),
      pendingChanges: 0,
    });
    console.log('[CloudSync] Full sync completed successfully');
  } catch (error) {
    console.error('[CloudSync] Full sync failed:', error);
    const delay = nextBackoffInterval();
    console.warn(`[CloudSync] Next sync in ${Math.round(delay / 1000)}s (failure #${consecutiveFailures})`);
    rescheduleSync();
    updateSyncState({
      isSyncing: false,
      error: error instanceof Error ? error.message : 'Sync failed',
    });
  }
}

// ===== Hospital scoping: out-of-scope local rows =====
// See scopePurge.ts for the rule. Runs after a full sync (pull, then push),
// once per user / hospital set / switch-on of scoping, and again at most every
// PURGE_RETRY_MS while something had to be kept.
const SCOPE_PURGE_KEY = 'astrohealth.scopePurge';
const SCOPE_PAGE = 1000;
/** Stores the purge never touches: the sync engine's own bookkeeping. */
const SCOPE_SKIP_STORES = new Set(['syncStatus']);

const ACCESS_POLICY_KEY = 'astrohealth.accessPolicy';

/** The hospitals this user belonged to at the last sync, if scoping is on (null: unknown). */
export function getCachedAccessPolicy(userId: string | null | undefined): CachedAccessPolicy | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(ACCESS_POLICY_KEY);
    const cached = raw ? (JSON.parse(raw) as CachedAccessPolicy) : null;
    return cached && cached.userId === String(userId) ? cached : null;
  } catch { return null; }
}

function readPurgeMark(): PurgeMark | null {
  try {
    const raw = localStorage.getItem(SCOPE_PURGE_KEY);
    return raw ? (JSON.parse(raw) as PurgeMark) : null;
  } catch { return null; }
}

/** Every id of `cloudTable` the signed-in user can see, or null if that could not be established. */
async function fetchVisibleIds(cloudTable: string): Promise<Set<string> | null> {
  if (!supabase) return null;
  const ids = new Set<string>();
  // Page until an EMPTY page: the server may cap a page below SCOPE_PAGE, and
  // stopping at a short page would mistake visible rows for invisible ones.
  for (let from = 0; ; from += SCOPE_PAGE) {
    const { data, error } = await supabase
      .from(cloudTable)
      .select('id')
      .order('id', { ascending: true })
      .range(from, from + SCOPE_PAGE - 1);
    if (error) return null;
    if (!data || data.length === 0) return ids;
    for (const row of data as Array<{ id?: unknown }>) if (row.id !== undefined && row.id !== null) ids.add(String(row.id));
    if (from > 5_000_000) return null; // runaway guard
  }
}

export async function reconcileLocalScope(): Promise<{ purged: number; keptUnsynced: number } | null> {
  const session = getCloudSession();
  if (!supabase || !session?.appUserId || !navigator.onLine) return null;
  try {
    const { data, error } = await supabase.rpc('app_access_policy');
    if (error) return null; // scoping not installed on this database: nothing to do
    const policy = parseAccessPolicy(data);
    if (policy) {
      try {
        localStorage.setItem(ACCESS_POLICY_KEY, JSON.stringify({
          userId: String(session.appUserId), fetchedAt: Date.now(), policy,
        } satisfies CachedAccessPolicy));
      } catch { /* ignore */ }
    }
    const last = readPurgeMark();
    if (!shouldReconcile(session.appUserId, policy, last)) return null;

    let purged = 0;
    let keptUnsynced = 0;
    let complete = true;
    const protectAlways = new Set([String(session.appUserId)]);

    for (const [local, cloud] of Object.entries(LOCAL_TO_CLOUD_TABLE)) {
      if (SCOPE_SKIP_STORES.has(local)) continue;
      const table = (db as any)[local];
      if (!table || typeof table.toArray !== 'function') continue;
      const rows = await table.toArray();
      if (rows.length === 0) continue;
      const visible = await fetchVisibleIds(cloud);
      if (!visible) { complete = false; continue; } // could not ask: leave this table alone
      // Until this table's first complete push after the Date-key fix, rows the
      // old engine skipped may look synced by their time: keep everything.
      // A scan with no patient is never sent (it stays on the device that
      // scanned it), so "not in the cloud" says nothing about its scope.
      const protect = local === 'scanJobs'
        ? new Set([...protectAlways, ...rows.filter((r: any) => !r?.patientId).map((r: any) => String(r.id))])
        : protectAlways;
      const plan = planScopePurge(rows, visible, catchUpDone(local) ? getLastPushTime(local) : EPOCH_ISO, protect);
      if (plan.purge.length) {
        suppressAudit();
        try { await table.bulkDelete(plan.purge); } finally { resumeAudit(); }
        purged += plan.purge.length;
      }
      if (plan.keptUnsynced.length) {
        keptUnsynced += plan.keptUnsynced.length;
        complete = false;
        console.warn(`[CloudSync] Kept ${plan.keptUnsynced.length} unsynced out-of-scope record(s) in ${local}`);
      }
    }

    try {
      localStorage.setItem(SCOPE_PURGE_KEY, JSON.stringify({
        key: purgeKey(session.appUserId, policy!), at: Date.now(), complete,
      } satisfies PurgeMark));
    } catch { /* storage full: it simply runs again next time */ }

    if (purged) console.log(`[CloudSync] Removed ${purged} record(s) outside your hospitals from this device`);
    if (keptUnsynced) updateSyncState({ error: keptUnsyncedMessage(keptUnsynced) });
    return { purged, keptUnsynced };
  } catch (err) {
    console.warn('[CloudSync] Hospital-scope reconciliation skipped:', err);
    return null;
  }
}

/**
 * Sign-out: try to upload this person's unsynced work while their session
 * still exists, so a different user signing in next is not left holding it.
 * Bounded; never throws.
 */
export async function flushPendingChanges(timeoutMs = 8000): Promise<void> {
  if (!supabase || !navigator.onLine || isSupabasePaymentPaused()) return;
  try {
    await Promise.race([
      pushAllToCloud(),
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch (err) {
    console.warn('[CloudSync] Final upload before sign-out failed:', err);
  }
}

// Pull all data from cloud
async function pullAllFromCloud(): Promise<void> {
  console.log('[CloudSync] Pulling data from cloud...');
  
  // Suppress audit logging during sync pulls to avoid noise
  suppressAudit();
  
  try {
  
  // Core tables - USERS FIRST for authentication
  await pullTable(TABLES.users, 'users');
  await pullTable(TABLES.hospitals, 'hospitals');
  await pullTable(TABLES.patients, 'patients');
  
  // Clinical tables
  await pullTable(TABLES.vitalSigns, 'vitalSigns');
  await pullTable(TABLES.clinicalEncounters, 'clinicalEncounters');
  await pullTable(TABLES.surgeries, 'surgeries');
  await pullTable(TABLES.wounds, 'wounds');
  await pullTable(TABLES.burnAssessments, 'burnAssessments');
  
  // Lab & Pharmacy
  await pullTable(TABLES.labRequests, 'labRequests');
  await pullTable(TABLES.prescriptions, 'prescriptions');
  
  // Nutrition
  await pullTable(TABLES.nutritionAssessments, 'nutritionAssessments');
  await pullTable(TABLES.nutritionPlans, 'nutritionPlans');
  // Adult clinical nutrition (stage 2): reference data, then patient data
  await pullTable(TABLES.foods, 'foods');
  await pullTable(TABLES.recipes, 'recipes');
  await pullTable(TABLES.householdMeasures, 'householdMeasures');
  await pullTable(TABLES.nutritionMeasurements, 'nutritionMeasurements');
  await pullTable(TABLES.nutritionIntake, 'nutritionIntake');
  await pullTable(TABLES.nutritionApprovals, 'nutritionApprovals');
  
  // Billing
  await pullTable(TABLES.invoices, 'invoices');
  
  // Admission & Ward
  await pullTable(TABLES.admissions, 'admissions');
  await pullTable(TABLES.admissionNotes, 'admissionNotes');
  await pullTable(TABLES.bedAssignments, 'bedAssignments');
  
  // Treatment
  await pullTable(TABLES.treatmentPlans, 'treatmentPlans');
  await pullTable(TABLES.treatmentProgress, 'treatmentProgress');
  await pullTable(TABLES.treatmentSessions, 'treatmentSessions');
  await pullTable(TABLES.treatmentReminders, 'treatmentReminders');
  await pullTable(TABLES.treatmentVoiceNotes, 'treatmentVoiceNotes');
  
  // Ward Rounds & Assignments
  await pullTable(TABLES.wardRounds, 'wardRounds');
  await pullTable(TABLES.doctorAssignments, 'doctorAssignments');
  await pullTable(TABLES.nurseAssignments, 'nurseAssignments');
  
  // Investigations
  await pullTable(TABLES.investigations, 'investigations');
  
  // Communication
  await pullTable(TABLES.chatRooms, 'chatRooms');
  await pullTable(TABLES.chatMessages, 'chatMessages');
  await pullTable(TABLES.videoConferences, 'videoConferences');
  await pullTable(TABLES.enhancedVideoConferences, 'enhancedVideoConferences');
  
  // Discharge & Documentation
  await pullTable(TABLES.dischargeSummaries, 'dischargeSummaries');
  await pullTable(TABLES.consumableBOMs, 'consumableBOMs');
  await pullTable(TABLES.histopathologyRequests, 'histopathologyRequests');
  
  // Blood Transfusion & MDT
  await pullTable(TABLES.bloodTransfusions, 'bloodTransfusions');
  await pullTable(TABLES.mdtMeetings, 'mdtMeetings');
  
  // Limb Salvage
  await pullTable(TABLES.limbSalvageAssessments, 'limbSalvageAssessments');
  
  // Burn Care Monitoring
  await pullTable(TABLES.burnMonitoringRecords, 'burnMonitoringRecords');
  await pullTable(TABLES.escharotomyRecords, 'escharotomyRecords');
  await pullTable(TABLES.skinGraftRecords, 'skinGraftRecords');
  await pullTable(TABLES.burnCarePlans, 'burnCarePlans');
  
  // Appointments
  await pullTable(TABLES.appointments, 'appointments');
  await pullTable(TABLES.appointmentReminders, 'appointmentReminders');
  await pullTable(TABLES.appointmentSlots, 'appointmentSlots');
  await pullTable(TABLES.clinicSessions, 'clinicSessions');
  
  // NPWT
  await pullTable(TABLES.npwtSessions, 'npwtSessions');
  await pullTable(TABLES.npwtNotifications, 'npwtNotifications');
  
  // Medication Charts
  await pullTable(TABLES.medicationCharts, 'medicationCharts');
  await pullTable(TABLES.nursePatientAssignments, 'nursePatientAssignments');
  
  // Transfusion Orders
  await pullTable(TABLES.transfusionOrders, 'transfusionOrders');
  await pullTable(TABLES.transfusionMonitoringCharts, 'transfusionMonitoringCharts');
  
  // Staff Assignments & Billing
  await pullTable(TABLES.staffPatientAssignments, 'staffPatientAssignments');
  await pullTable(TABLES.activityBillingRecords, 'activityBillingRecords');
  
  // Payroll
  await pullTable(TABLES.payrollPeriods, 'payrollPeriods');
  await pullTable(TABLES.staffPayrollRecords, 'staffPayrollRecords');
  await pullTable(TABLES.payslips, 'payslips');
  
  // Post-Operative Notes
  await pullTable(TABLES.postOperativeNotes, 'postOperativeNotes');
  await pullTable(TABLES.postOpCarePlans, 'postOpCarePlans');
  await pullTable(TABLES.postOpObservations, 'postOpObservations');
  await pullTable(TABLES.surgicalOutcomes, 'surgicalOutcomes');
  await pullTable(TABLES.clerkingPlans, 'clerkingPlans');
  await pullTable(TABLES.problemProgress, 'problemProgress');
  await pullTable(TABLES.patientPhotos, 'patientPhotos');
  
  // Preoperative Assessments
  await pullTable(TABLES.preoperativeAssessments, 'preoperativeAssessments');
  
  // External Reviews (Admin only)
  await pullTable(TABLES.externalReviews, 'externalReviews');
  
  // Referrals
  await pullTable(TABLES.referrals, 'referrals');
  
  // Patient Education Records
  await pullTable(TABLES.patientEducationRecords, 'patientEducationRecords');
  
  // Calculator Results
  await pullTable(TABLES.calculatorResults, 'calculatorResults');
  
  // User & Hospital Settings
  await pullTable(TABLES.userSettings, 'userSettings');
  await pullTable(TABLES.hospitalSettings, 'hospitalSettings');
  
  // Meeting Minutes
  await pullTable(TABLES.meetingMinutes, 'meetingMinutes');
  
  // Substance Use Disorder Assessment & Detoxification (CSUD-DSM)
  await pullTable(TABLES.substanceUseAssessments, 'substanceUseAssessments');
  await pullTable(TABLES.detoxMonitoringRecords, 'detoxMonitoringRecords');
  await pullTable(TABLES.detoxFollowUps, 'detoxFollowUps');
  await pullTable(TABLES.substanceUseConsents, 'substanceUseConsents');
  await pullTable(TABLES.substanceUseClinicalSummaries, 'substanceUseClinicalSummaries');
  await pullTable(TABLES.detoxEpisodes, 'detoxEpisodes');
  await pullTable(TABLES.mdtEntries, 'mdtEntries');
  await pullTable(TABLES.adverseEvents, 'adverseEvents');
  await pullTable(TABLES.fluidBalanceEntries, 'fluidBalanceEntries');
  await pullTable(TABLES.patientImplants, 'patientImplants');
  await pullTable(TABLES.consumableRequests, 'consumableRequests');
  await pullTable(TABLES.ownerSignoffAnswers, 'ownerSignoffAnswers');
  await pullTable(TABLES.homeCareEnrolments, 'homeCareEnrolments');
  
  // Home-care duty chases / commendations and weekly reports
  await pullTable(TABLES.homeCareDutyEvents, 'homeCareDutyEvents');
  await pullTable(TABLES.homeCareReports, 'homeCareReports');
  await pullTable(TABLES.homeCareSettings, 'homeCareSettings');

  // Saved shopping checklists
  await pullTable(TABLES.shoppingChecklists, 'shoppingChecklists');

  // Scan jobs (offline-first scanning); merged by status order, never backwards
  await pullTable(TABLES.scanJobs, 'scanJobs');

  // Assisted reviews of wound photographs (draft, edited, approved)
  await pullTable(TABLES.woundReviews, 'woundReviews');

  // Saved clerking templates (shared by the practice)
  await pullTable(TABLES.clerkingTemplates, 'clerkingTemplates');

  // Clinical Comments (Post-Submission Notes)
  await pullTable(TABLES.clinicalComments, 'clinicalComments');
  
  // Investigation Approval Logs - uses 'created_at' column instead of 'updated_at'
  await pullTable(TABLES.investigationApprovalLogs, 'investigationApprovalLogs', 'created_at');
  
  // Keloid Care Planning
  await pullTable(TABLES.keloidCarePlans, 'keloidCarePlans');
  
  // Public Clinic Bookings
  await pullTable(TABLES.publicClinicBookings, 'publicClinicBookings');
  
  // Scanned Documents (OCR) - page images kept local; metadata/PDF/text sync
  await pullTable(TABLES.scannedDocuments, 'scannedDocuments');

  // WoundProgress Monitor (longitudinal wound identity + serial assessments)
  await pullTable(TABLES.monitoredWounds, 'monitoredWounds');
  await pullTable(TABLES.woundAssessments, 'woundAssessments');

  // Tumour Board (oncology cases + append-only staging timeline and artefacts)
  await pullTable(TABLES.tumourBoardCases, 'tumourBoardCases');
  await pullTable(TABLES.tumourBoardAssessments, 'tumourBoardAssessments');
  await pullTable(TABLES.tumourBoardPlans, 'tumourBoardPlans');
  await pullTable(TABLES.tumourBoardReferrals, 'tumourBoardReferrals');
  await pullTable(TABLES.tumourBoardSurveillance, 'tumourBoardSurveillance');

  // Clinician Assistant (saved diagnostic engine analyses)
  await pullTable(TABLES.clinicianAnalyses, 'clinicianAnalyses');

  // Soft Tissue Infection (STI)
  await pullTable(TABLES.stiAssessments, 'stiAssessments');
  await pullTable(TABLES.stiDebridementRecords, 'stiDebridementRecords');

  // Lymphedema
  await pullTable(TABLES.lymphedemaAssessments, 'lymphedemaAssessments');
  await pullTable(TABLES.lymphedemaMonitoringRecords, 'lymphedemaMonitoringRecords');
  await pullTable(TABLES.postOpLymphedemaMonitoring, 'postOpLymphedemaMonitoring');

  // Wound measurements (capture records behind the WoundProgress trend)
  await pullTable(TABLES.woundMeasurements, 'woundMeasurements');

  // Investigation request bundles
  await pullTable(TABLES.investigationRequestBundles, 'investigationRequestBundles');

  // Photographic skin graft monitoring
  await pullTable(TABLES.skinGraftEpisodes, 'skinGraftEpisodes');
  await pullTable(TABLES.graftSites, 'graftSites');
  await pullTable(TABLES.graftPhotoAssessments, 'graftPhotoAssessments');
  await pullTable(TABLES.scarCases, 'scarCases');
  await pullTable(TABLES.scarAssessments, 'scarAssessments');
  await pullTable(TABLES.scarTreatments, 'scarTreatments');
  await pullTable(TABLES.scarAlerts, 'scarAlerts');
  await pullTable(TABLES.padAssessments, 'padAssessments');
  await pullTable(TABLES.vascularInterventions, 'vascularInterventions');
  await pullTable(TABLES.clinicalProblems, 'clinicalProblems');
  await pullTable(TABLES.clinicalPlanItems, 'clinicalPlanItems');
  await pullTable(TABLES.scribeTreatmentPlans, 'scribeTreatmentPlans');
  await pullTable(TABLES.scribePlanActions, 'scribePlanActions');
  await pullTable(TABLES.scribePlanAttachments, 'scribePlanAttachments');

  // Finance
  await pullTable(TABLES.financeBuckets, 'financeBuckets');
  await pullTable(TABLES.financeIncome, 'financeIncome');
  await pullTable(TABLES.financeTransactions, 'financeTransactions');
  await pullTable(TABLES.financeExpenses, 'financeExpenses');
  await pullTable(TABLES.financeProjects, 'financeProjects');
  await pullTable(TABLES.financeInvestments, 'financeInvestments');
  await pullTable(TABLES.financeAuditLogs, 'financeAuditLogs');

  // Audit Logs (for accountability across devices) - uses 'timestamp' column instead of 'updated_at'
  await pullTable(TABLES.auditLogs, 'auditLogs', 'timestamp');
  
  } finally {
    // Always re-enable audit logging after sync
    resumeAudit();
  }
}

// Push all local data to cloud
/** One table through the push engine (pushAllToCloud's list calls it through a local pushTable). */
function pushOneTable(localTableName: string, cloudTableName: string, run: PushRun): Promise<PushOutcome> {
  return pushTable(localTableName, cloudTableName, run);
}

async function pushAllToCloud(run: PushRun = DIRTY_PUSH): Promise<void> {
  // Every table below goes through the same run (dirty: the normal sync;
  // all: Settings -> Re-send all records). Shadows the module pushTable so the
  // list stays one plain line per table.
  const pushTable = (localTableName: string, cloudTableName: string) => pushOneTable(localTableName, cloudTableName, run);
  console.log('[CloudSync] Pushing data to cloud...');
  
  // Core tables - USERS FIRST for authentication
  await pushTable('users', TABLES.users);
  await pushTable('hospitals', TABLES.hospitals);
  await pushTable('patients', TABLES.patients);
  
  // Clinical tables
  await pushTable('vitalSigns', TABLES.vitalSigns);
  await pushTable('clinicalEncounters', TABLES.clinicalEncounters);
  await pushTable('surgeries', TABLES.surgeries);
  await pushTable('wounds', TABLES.wounds);
  await pushTable('burnAssessments', TABLES.burnAssessments);
  
  // Lab & Pharmacy
  await pushTable('labRequests', TABLES.labRequests);
  await pushTable('prescriptions', TABLES.prescriptions);
  
  // Nutrition
  await pushTable('nutritionAssessments', TABLES.nutritionAssessments);
  await pushTable('nutritionPlans', TABLES.nutritionPlans);
  // Adult clinical nutrition (stage 2). Reference rows a dietitian edited
  // (seeded rows have no updatedAt and are never pushed); approvals after
  // the plans they sign off.
  await pushTable('foods', TABLES.foods);
  await pushTable('recipes', TABLES.recipes);
  await pushTable('householdMeasures', TABLES.householdMeasures);
  await pushTable('nutritionMeasurements', TABLES.nutritionMeasurements);
  await pushTable('nutritionIntake', TABLES.nutritionIntake);
  await pushTable('nutritionApprovals', TABLES.nutritionApprovals);
  
  // Billing
  await pushTable('invoices', TABLES.invoices);
  
  // Admission & Ward
  await pushTable('admissions', TABLES.admissions);
  await pushTable('admissionNotes', TABLES.admissionNotes);
  await pushTable('bedAssignments', TABLES.bedAssignments);
  
  // Treatment
  await pushTable('treatmentPlans', TABLES.treatmentPlans);
  await pushTable('treatmentProgress', TABLES.treatmentProgress);
  await pushTable('treatmentSessions', TABLES.treatmentSessions);
  await pushTable('treatmentReminders', TABLES.treatmentReminders);
  await pushTable('treatmentVoiceNotes', TABLES.treatmentVoiceNotes);
  
  // Ward Rounds & Assignments
  await pushTable('wardRounds', TABLES.wardRounds);
  await pushTable('doctorAssignments', TABLES.doctorAssignments);
  await pushTable('nurseAssignments', TABLES.nurseAssignments);
  
  // Investigations
  await pushTable('investigations', TABLES.investigations);
  
  // Communication
  await pushTable('chatRooms', TABLES.chatRooms);
  await pushTable('chatMessages', TABLES.chatMessages);
  await pushTable('videoConferences', TABLES.videoConferences);
  await pushTable('enhancedVideoConferences', TABLES.enhancedVideoConferences);
  
  // Discharge & Documentation
  await pushTable('dischargeSummaries', TABLES.dischargeSummaries);
  await pushTable('consumableBOMs', TABLES.consumableBOMs);
  await pushTable('histopathologyRequests', TABLES.histopathologyRequests);
  
  // Blood Transfusion & MDT
  await pushTable('bloodTransfusions', TABLES.bloodTransfusions);
  await pushTable('mdtMeetings', TABLES.mdtMeetings);
  
  // Limb Salvage
  await pushTable('limbSalvageAssessments', TABLES.limbSalvageAssessments);
  
  // Burn Care Monitoring
  await pushTable('burnMonitoringRecords', TABLES.burnMonitoringRecords);
  await pushTable('escharotomyRecords', TABLES.escharotomyRecords);
  await pushTable('skinGraftRecords', TABLES.skinGraftRecords);
  await pushTable('burnCarePlans', TABLES.burnCarePlans);
  
  // Appointments
  await pushTable('appointments', TABLES.appointments);
  await pushTable('appointmentReminders', TABLES.appointmentReminders);
  await pushTable('appointmentSlots', TABLES.appointmentSlots);
  await pushTable('clinicSessions', TABLES.clinicSessions);
  
  // NPWT
  await pushTable('npwtSessions', TABLES.npwtSessions);
  await pushTable('npwtNotifications', TABLES.npwtNotifications);
  
  // Medication Charts
  await pushTable('medicationCharts', TABLES.medicationCharts);
  await pushTable('nursePatientAssignments', TABLES.nursePatientAssignments);
  
  // Transfusion Orders
  await pushTable('transfusionOrders', TABLES.transfusionOrders);
  await pushTable('transfusionMonitoringCharts', TABLES.transfusionMonitoringCharts);
  
  // Staff Assignments & Billing
  await pushTable('staffPatientAssignments', TABLES.staffPatientAssignments);
  await pushTable('activityBillingRecords', TABLES.activityBillingRecords);
  
  // Payroll
  await pushTable('payrollPeriods', TABLES.payrollPeriods);
  await pushTable('staffPayrollRecords', TABLES.staffPayrollRecords);
  await pushTable('payslips', TABLES.payslips);
  
  // Post-Operative Notes
  await pushTable('postOperativeNotes', TABLES.postOperativeNotes);
  await pushTable('postOpCarePlans', TABLES.postOpCarePlans);
  await pushTable('postOpObservations', TABLES.postOpObservations);
  await pushTable('surgicalOutcomes', TABLES.surgicalOutcomes);
  await pushTable('clerkingPlans', TABLES.clerkingPlans);
  await pushTable('problemProgress', TABLES.problemProgress);
  await pushTable('patientPhotos', TABLES.patientPhotos);
  
  // Preoperative Assessments
  await pushTable('preoperativeAssessments', TABLES.preoperativeAssessments);
  
  // External Reviews (Admin only)
  await pushTable('externalReviews', TABLES.externalReviews);
  
  // Referrals
  await pushTable('referrals', TABLES.referrals);
  
  // Patient Education Records
  await pushTable('patientEducationRecords', TABLES.patientEducationRecords);
  
  // Calculator Results
  await pushTable('calculatorResults', TABLES.calculatorResults);
  
  // User & Hospital Settings
  await pushTable('userSettings', TABLES.userSettings);
  await pushTable('hospitalSettings', TABLES.hospitalSettings);
  
  // Meeting Minutes
  await pushTable('meetingMinutes', TABLES.meetingMinutes);
  
  // Substance Use Disorder Assessment & Detoxification (CSUD-DSM)
  await pushTable('substanceUseAssessments', TABLES.substanceUseAssessments);
  await pushTable('detoxMonitoringRecords', TABLES.detoxMonitoringRecords);
  await pushTable('detoxFollowUps', TABLES.detoxFollowUps);
  await pushTable('substanceUseConsents', TABLES.substanceUseConsents);
  await pushTable('substanceUseClinicalSummaries', TABLES.substanceUseClinicalSummaries);
  await pushTable('detoxEpisodes', TABLES.detoxEpisodes);
  await pushTable('mdtEntries', TABLES.mdtEntries);
  await pushTable('adverseEvents', TABLES.adverseEvents);
  await pushTable('fluidBalanceEntries', TABLES.fluidBalanceEntries);
  await pushTable('patientImplants', TABLES.patientImplants);
  await pushTable('consumableRequests', TABLES.consumableRequests);
  await pushTable('ownerSignoffAnswers', TABLES.ownerSignoffAnswers);
  await pushTable('homeCareEnrolments', TABLES.homeCareEnrolments);
  
  // Home-care duty chases / commendations and weekly reports
  await pushTable('homeCareDutyEvents', TABLES.homeCareDutyEvents);
  await pushTable('homeCareReports', TABLES.homeCareReports);
  await pushTable('homeCareSettings', TABLES.homeCareSettings);

  // Saved shopping checklists
  await pushTable('shoppingChecklists', TABLES.shoppingChecklists);

  // Scan jobs (offline-first scanning)
  await pushTable('scanJobs', TABLES.scanJobs);

  // Assisted reviews of wound photographs
  await pushTable('woundReviews', TABLES.woundReviews);

  // Saved clerking templates
  await pushTable('clerkingTemplates', TABLES.clerkingTemplates);

  // Clinical Comments (Post-Submission Notes)
  await pushTable('clinicalComments', TABLES.clinicalComments);
  
  // Investigation Approval Logs
  await pushTable('investigationApprovalLogs', TABLES.investigationApprovalLogs);
  
  // Keloid Care Planning
  await pushTable('keloidCarePlans', TABLES.keloidCarePlans);
  
  // Public Clinic Bookings
  await pushTable('publicClinicBookings', TABLES.publicClinicBookings);
  
  // Scanned Documents (OCR)
  await pushTable('scannedDocuments', TABLES.scannedDocuments);

  // WoundProgress Monitor (longitudinal wound identity + serial assessments)
  await pushTable('monitoredWounds', TABLES.monitoredWounds);
  await pushTable('woundAssessments', TABLES.woundAssessments);

  // Tumour Board (oncology cases + append-only staging timeline and artefacts)
  await pushTable('tumourBoardCases', TABLES.tumourBoardCases);
  await pushTable('tumourBoardAssessments', TABLES.tumourBoardAssessments);
  await pushTable('tumourBoardPlans', TABLES.tumourBoardPlans);
  await pushTable('tumourBoardReferrals', TABLES.tumourBoardReferrals);
  await pushTable('tumourBoardSurveillance', TABLES.tumourBoardSurveillance);

  // Clinician Assistant (saved diagnostic engine analyses)
  await pushTable('clinicianAnalyses', TABLES.clinicianAnalyses);

  // Soft Tissue Infection (STI)
  await pushTable('stiAssessments', TABLES.stiAssessments);
  await pushTable('stiDebridementRecords', TABLES.stiDebridementRecords);

  // Lymphedema
  await pushTable('lymphedemaAssessments', TABLES.lymphedemaAssessments);
  await pushTable('lymphedemaMonitoringRecords', TABLES.lymphedemaMonitoringRecords);
  await pushTable('postOpLymphedemaMonitoring', TABLES.postOpLymphedemaMonitoring);

  // Wound measurements (capture records behind the WoundProgress trend)
  await pushTable('woundMeasurements', TABLES.woundMeasurements);

  // Investigation request bundles
  await pushTable('investigationRequestBundles', TABLES.investigationRequestBundles);

  // Photographic skin graft monitoring
  await pushTable('skinGraftEpisodes', TABLES.skinGraftEpisodes);
  await pushTable('graftSites', TABLES.graftSites);
  await pushTable('graftPhotoAssessments', TABLES.graftPhotoAssessments);
  await pushTable('scarCases', TABLES.scarCases);
  await pushTable('scarAssessments', TABLES.scarAssessments);
  await pushTable('scarTreatments', TABLES.scarTreatments);
  await pushTable('scarAlerts', TABLES.scarAlerts);
  await pushTable('padAssessments', TABLES.padAssessments);
  await pushTable('vascularInterventions', TABLES.vascularInterventions);
  await pushTable('clinicalProblems', TABLES.clinicalProblems);
  await pushTable('clinicalPlanItems', TABLES.clinicalPlanItems);
  // Plans before their log: the database refuses a log entry for a plan it has not seen approved.
  await pushTable('scribeTreatmentPlans', TABLES.scribeTreatmentPlans);
  await pushTable('scribePlanActions', TABLES.scribePlanActions);
  await pushTable('scribePlanAttachments', TABLES.scribePlanAttachments);

  // Finance
  await pushTable('financeBuckets', TABLES.financeBuckets);
  await pushTable('financeIncome', TABLES.financeIncome);
  await pushTable('financeTransactions', TABLES.financeTransactions);
  await pushTable('financeExpenses', TABLES.financeExpenses);
  await pushTable('financeProjects', TABLES.financeProjects);
  await pushTable('financeInvestments', TABLES.financeInvestments);
  await pushTable('financeAuditLogs', TABLES.financeAuditLogs);

  // Audit Logs (for accountability across devices)
  await pushTable('auditLogs', TABLES.auditLogs);
}

// Fields that legitimately differ on every cloud round-trip and must be ignored
// when deciding whether a pulled record is a genuine remote change or a mere echo
// of our own push (the cloud bumps these via triggers/defaults on every upsert).
const ECHO_IGNORED_FIELDS = new Set([
  'updatedAt', 'createdAt', 'lastSyncedAt', 'syncedAt', 'lastModified',
]);

function normalizeForCompare(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    try { return JSON.stringify(value); } catch { return String(value); }
  }
  return String(value);
}

// Returns true when the cloud record differs from the local record only in
// volatile/timestamp fields — i.e. it is an echo of a record this device
// previously pushed, not a real remote edit. Only the fields present on the
// cloud record are compared (columns stripped on push are local-only and ignored).
function isEchoOnly(local: Record<string, unknown>, cloud: Record<string, unknown>): boolean {
  for (const key in cloud) {
    if (ECHO_IGNORED_FIELDS.has(key)) continue;
    if (normalizeForCompare(cloud[key]) !== normalizeForCompare(local[key])) {
      return false; // a meaningful field differs -> genuine remote change
    }
  }
  return true; // only timestamp/volatile fields differ -> echo, skip
}

/**
 * Read one record from the cloud and store it on the device (a copy damaged
 * by an incomplete realtime event). Returns the stored record, or null when
 * the cloud cannot be asked or has no such row.
 */
export async function refreshRecordFromCloud(localTableName: string, id: string): Promise<Record<string, unknown> | null> {
  if (!isSupabaseConfigured() || !supabase || !navigator.onLine || isSupabasePaymentPaused() || !hasCloudSession()) return null;
  const cloudTableName = getCloudTableName(localTableName);
  if (!cloudTableName) return null;
  try {
    const { data, error } = await supabase.from(cloudTableName).select('*').eq('id', id).maybeSingle();
    if (error || !data) return null;
    let record = convertFromSupabase(data as Record<string, unknown>);
    // A medication chart is merged with the device's copy (doses never replaced).
    if (localTableName === 'medicationCharts') return (await applyRemoteChart(record)).stored;
    if (awaitingLocalKeys(localTableName).length) {
      const existing = await (db as any)[localTableName].get(id);
      if (existing) record = withAwaitingColumns(localTableName, existing, record);
    }
    suppressAudit();
    try { await (db as any)[localTableName].put(record); } finally { resumeAudit(); }
    return record;
  } catch {
    return null;
  }
}

/**
 * A medication chart from elsewhere (pull, realtime event, refresh) stored as
 * the MERGE of it and the device's copy (domains/medications/chartMerge.ts):
 * a dose recorded on either copy is never lost to a whole-row overwrite. Read
 * and written in one Dexie transaction, so a dose recorded on this device in
 * the meantime is part of the merge. When the remote copy lacked something
 * the device has (a dose not yet uploaded, or overwritten in the cloud by a
 * stale copy from another device), the merged chart is pushed so the cloud
 * heals (awaited when `awaitPush`).
 *
 * `fromServerMerge`: the remote copy is what merge_medication_chart returned
 * for this device's own upload. It differs from the device's copy only in
 * the server's updated_at stamp (and key order) unless something was added
 * elsewhere, so a copy that differs only in timestamps is left alone (as the
 * pull does): storing the server stamp would mark the chart changed again.
 */
async function applyRemoteChart(remote: Record<string, unknown>, awaitPush = false, fromServerMerge = false): Promise<{ stored: Record<string, unknown>; pushed: boolean }> {
  // The chart's day comes from its id: a cloud DATE column returns local midnight
  // as the day before (UTC), which made today's chart look like yesterday's.
  const idDay = dayFromChartId(remote.id as string | undefined);
  if (idDay) remote = { ...remote, chartDate: idDay };
  let stored: Record<string, unknown> = remote;
  let toPush: Record<string, unknown> | null = null;
  suppressAudit();
  try {
    await db.transaction('rw', db.medicationCharts, async () => {
      const local = remote.id ? await db.medicationCharts.get(String(remote.id)) : undefined;
      if (!local) { await db.medicationCharts.put(remote as unknown as DailyMedicationChart); return; }
      if (fromServerMerge && isEchoOnly(local as unknown as Record<string, unknown>, remote)) { stored = local as unknown as Record<string, unknown>; return; }
      const m = mergeChartCopies(local, remote as unknown as DailyMedicationChart, new Date());
      stored = m.chart as unknown as Record<string, unknown>;
      // Nothing new either way and the device copy is the newer: left as it is (no rewrite every pull).
      const remoteNewer = new Date(String(remote.updatedAt ?? 0)).getTime() > new Date(String(local.updatedAt ?? 0)).getTime();
      if (!m.localMissing && !m.remoteMissing && !remoteNewer) { stored = local as unknown as Record<string, unknown>; return; }
      await db.medicationCharts.put(m.chart);
      if (m.remoteMissing) toPush = stored;
    });
  } finally { resumeAudit(); }
  if (toPush) {
    const push = syncRecord('medicationCharts', toPush);
    if (awaitPush) await push; else void push;
  }
  return { stored, pushed: !!toPush };
}

/** The server-side merge: supabase/migrations/20261201160000_medication_chart_merge_rpc.sql. */
const CHART_MERGE_RPC = 'merge_medication_chart';
/** After the function was found missing, the old path is used for this long before asking again. */
const CHART_MERGE_RPC_RECHECK_MS = 5 * 60_000;
let chartMergeRpcMissingUntil = 0;

/** PostgREST has no such function (PGRST202), or Postgres has none (42883): the SQL has not been run yet. */
export function isMissingFunctionError(error: { code?: string } | null | undefined): boolean {
  return error?.code === 'PGRST202' || error?.code === '42883';
}

/** Test hook: forget that the function was found missing. */
export function resetChartMergeRpcState(): void {
  chartMergeRpcMissingUntil = 0;
}

/**
 * Upload one medication chart through merge_medication_chart: the server
 * locks the cloud row, merges this copy into it (the same rules as
 * mergeCharts) and returns the stored row, so a write landing between a read
 * and an upsert can no longer be overwritten. The returned row is stored
 * through applyRemoteChart, so the device converges on it.
 *
 *  - 'merged':  uploaded and merged;
 *  - 'missing': the function does not exist yet (the owner has not run the
 *               SQL): the caller uses the old read-merge-upsert / upsert;
 *  - 'failed':  any other error (RLS, network, payment pause): not uploaded;
 *               the push engine retries it.
 */
async function mergeChartInCloud(record: Record<string, unknown>): Promise<'merged' | 'missing' | 'failed'> {
  if (!supabase) return 'failed';
  if (Date.now() < chartMergeRpcMissingUntil) return 'missing';
  const id = record.id ? String(record.id) : '';
  if (!id) return 'failed';
  const cloudTableName = TABLES.medicationCharts;
  const p_row = stripExcludedColumns(cloudTableName, stripSecretColumns(cloudTableName, convertToSupabase(record)));
  // Our own write comes back as a realtime UPDATE: do not re-apply it (see handleRealtimePayload).
  markRecentlySynced(id);
  try {
    const { data, error, status } = await supabase.rpc(CHART_MERGE_RPC, { p_row });
    if (error) {
      if (isSupabasePaymentError(error, status)) { pauseSupabaseForPayment(error, cloudTableName); return 'failed'; }
      if (isMissingFunctionError(error)) {
        chartMergeRpcMissingUntil = Date.now() + CHART_MERGE_RPC_RECHECK_MS;
        console.warn(`[CloudSync] ${CHART_MERGE_RPC} is not in the database yet; medication charts use the read-merge-upsert path.`);
        return 'missing';
      }
      console.error(`[CloudSync] ${CHART_MERGE_RPC} failed for ${id}:`, error.message, error.code, error.details, error.hint);
      return 'failed';
    }
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      await applyRemoteChart(convertFromSupabase(data as Record<string, unknown>), false, true);
    }
    return 'merged';
  } catch (err) {
    console.error(`[CloudSync] ${CHART_MERGE_RPC} failed for ${id}:`, err);
    return 'failed';
  }
}

/**
 * Upload the device's copy of a medication chart without overwriting doses
 * recorded elsewhere: through merge_medication_chart (mergeChartInCloud).
 * Until that function exists, the cloud row is read and merged in first (and
 * the merged chart pushed); with no cloud row, or the cloud not reachable for
 * the read, the device's copy is pushed as it is (syncRecord: nothing when
 * offline; the push engine retries it).
 */
export async function pushMedicationChart(id: string): Promise<void> {
  let merged = false;
  if (isSupabaseConfigured() && supabase && navigator.onLine && !isSupabasePaymentPaused() && hasCloudSession()) {
    const local = await db.medicationCharts.get(id);
    if (local && (await mergeChartInCloud(local as unknown as Record<string, unknown>)) !== 'missing') return;
    try {
      const { data, error } = await supabase.from(TABLES.medicationCharts).select('*').eq('id', id).maybeSingle();
      if (!error && data) {
        await applyRemoteChart(convertFromSupabase(data as Record<string, unknown>), true);
        merged = true;
      }
    } catch {
      // Not reachable for the read: push the device's copy (below).
    }
  }
  if (merged) return;
  const local = await db.medicationCharts.get(id);
  if (local) await syncRecord('medicationCharts', local as unknown as Record<string, unknown>);
}

// Pull a single table from cloud
async function pullTable(cloudTableName: string, localTableName: string, orderColumn: string = 'updated_at'): Promise<void> {
  if (!supabase) return;
  if (isSupabasePaymentPaused()) return;

  try {
    const { data, error, status } = await supabase
      .from(cloudTableName)
      .select('*')
      .order(orderColumn, { ascending: false });

    if (error) {
      if (isSupabasePaymentError(error, status)) {
        pauseSupabaseForPayment(error, cloudTableName);
        return;
      }
      console.warn(`[CloudSync] Error pulling ${cloudTableName}:`, error.message, error.code, error.details);
      // For users table, provide more detailed diagnostics
      if (cloudTableName === 'users') {
        console.error(`[CloudSync] USERS TABLE PULL FAILED! Error code: ${error.code}`);
        if (error.code === '42P01') {
          console.error('[CloudSync] The "users" table does not exist in Supabase! Run supabase-users-sync-fix.sql');
        }
      }
      // Surface missing-table / RLS errors loudly for clinical tables so silent data-loss can't recur
      if (error.code === '42P01') {
        console.error(`[CloudSync] ❌ Cloud table "${cloudTableName}" DOES NOT EXIST in Supabase. Local-only writes for "${localTableName}" will NOT be backed up. Run the corresponding supabase-*-migration.sql.`);
      } else if (error.code === '42501' || error.message?.toLowerCase().includes('rls') || error.message?.toLowerCase().includes('policy')) {
        console.error(`[CloudSync] ❌ RLS blocked pull on "${cloudTableName}". Local-only writes for "${localTableName}" cannot be verified against cloud. Check Supabase RLS policies.`);
      }
      return;
    }
    // Always log the pull result for visibility (so missing tables are obvious in production logs)
    if (typeof data !== 'undefined') {
      console.log(`[CloudSync] pull ${cloudTableName} -> ${data?.length || 0} rows`);
    }

    // Log even when no data for users table
    if (cloudTableName === 'users') {
      console.log(`[CloudSync] Users table pull result: ${data?.length || 0} records from cloud`);
    }

    if (data && data.length > 0) {
      // Convert snake_case to camelCase and parse dates. A users row may still
      // carry a legacy plaintext password: it is never stored on the device.
      const records = data.map((record: Record<string, unknown>) =>
        cloudTableName === TABLES.users ? userFromCloudRow(record) : convertFromSupabase(record)
      );

      // Merge with local data (cloud wins for conflicts based on updated_at)
      let added = 0, updated = 0, skipped = 0;
      
      for (const pulled of records) {
        let record = pulled;
        try {
          const localRecord = await (db as any)[localTableName].get(record.id);
          // A column this device had to drop is empty in the cloud only because
          // the cloud never received it: keep the device's value (re-sent once
          // the column exists), never overwrite it with the empty one.
          if (localRecord) record = withAwaitingColumns(localTableName, localRecord, record);

          // A medication chart is never replaced by the cloud's copy, whichever
          // is newer: the two are merged (doses on either kept), and a merge the
          // cloud lacked is pushed back.
          if (localRecord && localTableName === 'medicationCharts') {
            if (isEchoOnly(localRecord, record as Record<string, unknown>)) { skipped++; continue; }
            await applyRemoteChart(record as Record<string, unknown>);
            updated++;
            continue;
          }

          // A scan job never moves backwards (a late copy of a queued job must
          // not undo a read or an apply), whatever the clocks say: merged by
          // status order, the same rule as the scan_jobs trigger.
          if (localRecord && localTableName === 'scanJobs') {
            const merged = mergeScanJob(localRecord as ScanJob, record as unknown as ScanJob);
            if (merged === localRecord || isEchoOnly(localRecord, merged as unknown as Record<string, unknown>)) { skipped++; continue; }
            await db.scanJobs.put(merged);
            updated++;
            continue;
          }
          
          if (!localRecord) {
            // Record doesn't exist locally, add it. A pulled patient is a
            // mirror of the server, not a registration, so it is not run
            // through registerPatient's duplicate check: if two registrations
            // share a number in the cloud, both must be visible here to be
            // merged (Patients -> Duplicate Patients).
            await (db as any)[localTableName].add(record);
            added++;
          } else {
            // Compare updated_at timestamps
            const localUpdated = new Date(String(localRecord.updatedAt || '1970-01-01')).getTime();
            const cloudUpdated = new Date(String((record as any).updatedAt || '1970-01-01')).getTime();
            
            if (cloudUpdated > localUpdated) {
              // Cloud reports a newer timestamp — but the cloud bumps updated_at on
              // every upsert, so this is frequently just an echo of our own push.
              // Only overwrite local when actual content changed; otherwise the
              // record would be re-flagged dirty and re-pushed forever (echo loop).
              if (isEchoOnly(localRecord, record as Record<string, unknown>)) {
                skipped++;
              } else {
                await (db as any)[localTableName].put(record);
                updated++;
              }
            } else {
              skipped++;
            }
          }
        } catch (err) {
          // If add fails (duplicate), try put
          try {
            await (db as any)[localTableName].put(record);
            updated++;
          } catch {
            // Ignore errors for individual records
            if (cloudTableName === 'users') {
              console.error(`[CloudSync] Failed to save user record:`, record, err);
            }
          }
        }
      }
      
      console.log(`[CloudSync] Pulled ${records.length} records from ${cloudTableName} (added: ${added}, updated: ${updated}, skipped: ${skipped})`);
    }
  } catch (error) {
    // Gracefully handle network/CORS errors without flooding console
    const err = error as Error;
    if (err.message?.includes('Failed to fetch') || err.message?.includes('NetworkError') || err.message?.includes('CORS')) {
      // Network/CORS errors - log once quietly, don't spam console
      if (cloudTableName === 'users') {
        console.warn(`[CloudSync] Network issue pulling ${cloudTableName} - will retry on next sync. Check Supabase RLS policies.`);
      }
    } else {
      console.warn(`[CloudSync] Failed to pull ${cloudTableName}:`, err.message || error);
    }
  }
}

// The server refused a patient because another registration at the same
// hospital already holds its hospital number (trigger / unique index from
// 20261018120400_patient_hospital_number_unique.sql). Retrying cannot succeed:
// the two registrations are both on this device after the next pull, and an
// administrator folds them together from Patients -> Duplicate Patients.
function isDuplicateHospitalNumberRejection(cloudTableName: string, error: { code?: string; message?: string } | null | undefined): boolean {
  if (cloudTableName !== 'patients' || !error) return false;
  return error.code === '23505' && /hospital[_ ]number|DUPLICATE_HOSPITAL_NUMBER/i.test(error.message || '');
}

function reportDuplicateHospitalNumber(recordId: unknown, error: { message?: string }): void {
  console.error(
    `[CloudSync] Patient ${String(recordId)} was not uploaded: ${error.message}. ` +
    'Another registration at the same hospital already holds this hospital number. ' +
    'Merge the two from Patients -> Duplicate Patients (administrators).',
  );
}

/**
 * Which local rows a push sends:
 *  - 'dirty': changed since the table's watermark (the normal push, every sync);
 *  - 'all':   every row (Settings -> Re-send all records on this device);
 *  - 'rows':  every row the filter accepts (re-sending rows after a dropped
 *             column appeared in the cloud).
 * Only 'dirty' reads or moves the watermark. The same per-table rules apply
 * to all three (users / sign-off answers / home-care settings filters, the
 * medication chart merge, secrets and dropped columns stripped).
 */
export type PushRun = (
  | { selection: 'dirty' }
  | { selection: 'all' }
  | { selection: 'rows'; filter: (row: Record<string, unknown>) => boolean }
) & {
  /** Count what would be sent, send nothing. */
  dryRun?: boolean;
  /** Called once per table when its push is over. */
  onTable?: (localTableName: string, outcome: PushOutcome) => void;
};

export interface PushOutcome {
  /** Rows selected after the per-table filters. */
  selected: number;
  /** Rows the cloud accepted. */
  pushed: number;
  /** Rows that failed (retried by the next push). */
  failed: number;
  /** Rows the server refused as too large (reported, not retried until changed or re-sent). */
  tooLarge: number;
  /** Stopped by the Supabase payment pause. */
  paused: boolean;
  /** The push stopped on an unexpected error. */
  error?: string;
}

const DIRTY_PUSH: PushRun = { selection: 'dirty' };

/** Test hook: the push engine for one table. */
export const pushTableForTests = (localTableName: string, cloudTableName: string, run?: PushRun) => pushTable(localTableName, cloudTableName, run);

// Per table, once: the first push after this fix also sends every row whose
// updatedAt is a Date or a number, whatever its time (see readDirtyRows).
const DATE_KEY_CATCHUP_PREFIX = 'astro_sync_datekey_catchup_v1_';
const IDB_MAX_DATE = new Date(8.64e15);
const IDB_MIN_DATE = new Date(-8.64e15);

function catchUpDone(localTableName: string): boolean {
  try { return !!localStorage.getItem(DATE_KEY_CATCHUP_PREFIX + localTableName); } catch { return true; }
}
function markCatchUpDone(localTableName: string): void {
  try { localStorage.setItem(DATE_KEY_CATCHUP_PREFIX + localTableName, new Date().toISOString()); } catch { /* ignore */ }
}

/**
 * The rows changed since the watermark.
 *
 * IndexedDB orders keys by type before value (number < Date < string), so a
 * range over ISO strings never contains a Date or a number. Most of the app
 * stores updatedAt as a Date (`new Date()`), and on a table with an updatedAt
 * index `.where('updatedAt').above(watermark)` therefore never returned those
 * rows: they went up only if the screen that saved them called syncRecord
 * while online. One range per key type, each compared at full precision
 * (milliseconds); the first push per table after this fix also takes every
 * Date / number keyed row once, whatever its time, to send what was missed.
 */
async function readDirtyRows(localTableName: string, lastPush: string): Promise<{ rows: any[]; catchUp: boolean }> {
  const table = (db as any)[localTableName];
  try {
    const lastMs = watermarkMs(lastPush);
    const catchUp = !catchUpDone(localTableName);
    const [asStrings, asDates, asNumbers] = await Promise.all([
      table.where('updatedAt').above(lastPush).toArray(),
      table.where('updatedAt').between(catchUp ? IDB_MIN_DATE : new Date(lastMs), IDB_MAX_DATE, catchUp, true).toArray(),
      table.where('updatedAt').between(catchUp ? -Infinity : lastMs, Infinity, catchUp, true).toArray(),
    ]);
    const byId = new Map<unknown, any>();
    for (const r of [...asStrings, ...asDates, ...asNumbers]) byId.set(r?.id ?? Symbol('no-id'), r);
    return { rows: [...byId.values()], catchUp };
  } catch {
    // Table lacks an updatedAt index — fall back to a full scan, comparing the
    // record's effective timestamp against the watermark. Records with NO
    // comparable timestamp are pushed only on the very first sync (epoch
    // watermark), then treated as synced; otherwise they would be re-pushed on
    // every cycle forever (this was hammering auditLogs/vitalSigns/labRequests
    // and burning the Supabase quota).
    const all = await table.toArray();
    const rows = all.filter((r: any) => {
      const ts = recordTimestamp(r);
      if (!ts) return lastPush === EPOCH_ISO;
      return ts > lastPush;
    });
    // A full scan compares Dates correctly: nothing to catch up, but the first
    // successful push still marks the table done (the purge waits for it).
    return { rows, catchUp: !catchUpDone(localTableName) };
  }
}

function reportOversized(cloudTableName: string, record: Record<string, unknown>): void {
  const id = String(record.id ?? '');
  const bytes = jsonBytes(record);
  console.error(
    `[CloudSync] ${cloudTableName} ${id} was NOT uploaded: the server refused it as too large ` +
    `(~${Math.round(bytes / 1024)} KB). It stays on this device and is not retried until it changes ` +
    'or an administrator uses Settings -> Offline & Sync -> Re-send all records.',
  );
  recordOversizedRow(safeStorage(), { table: cloudTableName, id, bytes, at: new Date().toISOString() });
}

// Push a single table to cloud (only dirty / recently-modified records, unless run says otherwise)
async function pushTable(localTableName: string, cloudTableName: string, run: PushRun = DIRTY_PUSH): Promise<PushOutcome> {
  const outcome: PushOutcome = { selected: 0, pushed: 0, failed: 0, tooLarge: 0, paused: false };
  const done = (): PushOutcome => { run.onTable?.(localTableName, outcome); return outcome; };
  if (!supabase) { outcome.error = 'Cloud sync is not configured'; return done(); }
  if (isSupabasePaymentPaused()) { outcome.paused = true; return done(); }

  try {
    // ── Dirty-record tracking: only push records modified since last successful push ──
    // The watermark this push may advance to is taken NOW, before any row is
    // read: a row saved while the push is running is newer than it and goes
    // up next time. (It was taken at the end, which skipped such rows for good.)
    const pushStartedAt = Date.now();
    let catchUp = false;
    let localRecords: any[];

    if (run.selection === 'dirty') {
      const read = await readDirtyRows(localTableName, getLastPushTime(localTableName));
      localRecords = read.rows;
      catchUp = read.catchUp;
    } else {
      const table = (db as any)[localTableName];
      localRecords = await table.toArray();
      // On a table pushed by its updatedAt index, a row without updatedAt is one
      // the normal push never sends (nutrition reference data seeded with the
      // app): not sent here either.
      if (table?.schema?.indexes?.some?.((i: { name?: string }) => i?.name === 'updatedAt')) {
        localRecords = localRecords.filter((r: any) => r && r.updatedAt != null);
      }
      if (run.selection === 'rows') {
        const keep = run.filter;
        localRecords = localRecords.filter((r: any) => r && keep(r));
      }
    }
    /** Only after a push in which nothing failed. */
    const advanceWatermark = () => {
      if (run.selection !== 'dirty') return;
      setLastPushTime(localTableName, watermarkFor(pushStartedAt));
      if (catchUp) markCatchUpDone(localTableName);
    };

    // Only an administrator's device pushes other people's accounts.
    if (localTableName === 'users') {
      localRecords = localRecords.filter((u: any) => canPushUserRow(getCloudSession(), u));
    }
    // Sign-off answers: only the device whose user wrote them pushes them (the
    // cloud lets only the super administrator write; another user's device
    // has them only from a pull).
    if (localTableName === 'ownerSignoffAnswers') {
      localRecords = localRecords.filter((r: any) => mayPushSignoffAnswer(getCloudSession(), r));
    }
    // Shared home-care settings: only the device whose user changed them pushes
    // them (a pulled copy is not re-sent; the server lets only members who may
    // manage home care write, and keeps the newer copy).
    // A scan with no patient (a field scanned on a page that is not a
    // patient's) stays on the device that scanned it: only patients' scans go
    // to scan_jobs (hospital-scoped by patient).
    if (localTableName === 'scanJobs') {
      localRecords = localRecords.filter((r: any) => !!r?.patientId);
    }
    if (localTableName === 'homeCareSettings') {
      localRecords = localRecords.filter((r: any) => mayPushHomeCareSettings(getCloudSession(), r));
    }

    outcome.selected = localRecords.length;
    if (localRecords.length === 0) {
      if (localTableName === 'users') {
        console.log('[CloudSync] No dirty users to push');
      }
      if (catchUp) markCatchUpDone(localTableName);
      return done();
    }
    if (run.dryRun) return done();

    // Enhanced logging for users table
    if (localTableName === 'users') {
      console.log(`[CloudSync] Pushing ${localRecords.length} dirty users to cloud:`, localRecords.map((u: any) => u.username || u.email || u.id));
    }

    // Medication charts: one merge_medication_chart call per chart (merged
    // under the row lock, never a whole-row overwrite). Only while the
    // function does not exist yet do the rest go through the upsert below.
    if (localTableName === 'medicationCharts') {
      let failed = 0;
      let i = 0;
      for (; i < localRecords.length; i++) {
        const result = await mergeChartInCloud(localRecords[i] as Record<string, unknown>);
        if (result === 'missing') break;
        if (result === 'failed') failed++; else outcome.pushed++;
        if (isSupabasePaymentPaused()) { outcome.paused = true; outcome.failed = failed; return done(); }
      }
      if (i === localRecords.length) {
        outcome.failed = failed;
        if (failed > 0) {
          console.warn(`[CloudSync] Merged ${localRecords.length - failed}/${localRecords.length} medication charts (${failed} failed)`);
        } else {
          advanceWatermark();
          console.log(`[CloudSync] Merged ${localRecords.length} dirty medication charts`);
        }
        return done();
      }
      outcome.failed = failed;
      localRecords = localRecords.slice(i);
      // Re-sending (not a dirty push): every chart, not only changed ones, so
      // each is read from the cloud and merged first (pushMedicationChart),
      // never put whole over doses recorded elsewhere.
      if (run.selection !== 'dirty') {
        for (const chart of localRecords) {
          try { await pushMedicationChart(String(chart.id)); outcome.pushed++; } catch { outcome.failed++; }
        }
        return done();
      }
    }

    // Our own push comes back as a realtime UPDATE: do not re-apply it (see handleRealtimePayload).
    for (const r of localRecords) if (r && (r as any).id) markRecentlySynced(String((r as any).id));

    // Convert to Supabase format and strip any previously-excluded columns
    const preparedRecords = localRecords.map((record: Record<string, unknown>) =>
      stripExcludedColumns(cloudTableName, stripSecretColumns(cloudTableName, convertToSupabase(record)))
    );

    // Debug log for users
    if (localTableName === 'users') {
      console.log('[CloudSync] Prepared users for upload:', preparedRecords);
    }

    // Upsert in batches of at most 100 rows and ~2 MB (a larger row goes alone)
    let successCount = 0;
    let errorCount = outcome.failed;
    const sentIds = new Set<string>();
    const sent = (rows: Record<string, unknown>[]) => { for (const r of rows) if (r.id != null) sentIds.add(String(r.id)); };

    for (let batch of batchBySize(preparedRecords)) {
      const { error, status } = await supabase
        .from(cloudTableName)
        .upsert(batch, {
          onConflict: 'id',
          ignoreDuplicates: false,
        });

      if (error) {
        if (isSupabasePaymentError(error, status)) {
          pauseSupabaseForPayment(error, cloudTableName);
          outcome.paused = true;
          outcome.pushed += successCount;
          outcome.failed = errorCount;
          return done();
        }
        // Auto-learn missing columns from PGRST204 errors and retry the batch
        if (error.code === 'PGRST204') {
          const missingCol = extractMissingColumn(error.message);
          if (missingCol) {
            markColumnExcluded(cloudTableName, missingCol);
            // Retry the batch with the column stripped
            batch = batch.map(r => stripExcludedColumns(cloudTableName, r));
            const { error: retryError } = await supabase
              .from(cloudTableName)
              .upsert(batch, { onConflict: 'id', ignoreDuplicates: false });

            if (!retryError) {
              successCount += batch.length;
              sent(batch);
              continue; // batch succeeded on retry
            }
            // If still failing, there may be more missing columns - fall through to per-record retry
          }
        }

        // One row the server will not take at this size: retrying cannot help.
        if (batch.length === 1 && isPayloadTooLarge(error, status)) {
          reportOversized(cloudTableName, batch[0]);
          outcome.tooLarge++;
          continue;
        }

        console.error(`[CloudSync] Error pushing to ${cloudTableName}:`, error.message, error.code, error.details, error.hint);

        // Specific diagnostic for users table
        if (cloudTableName === 'users') {
          console.error('[CloudSync] USERS PUSH FAILED!');
          if (error.code === '42P01') {
            console.error('[CloudSync] The "users" table does not exist in Supabase! Run supabase-users-sync-fix.sql');
          } else if (error.code === '23505') {
            console.error('[CloudSync] Duplicate key error - some users already exist with conflicting IDs');
          } else if (error.code === '23502') {
            console.error('[CloudSync] NOT NULL constraint violation - some required fields are missing');
          } else if (error.code === '42501') {
            console.error('[CloudSync] Permission denied - check RLS policies on users table');
          }
        }

        errorCount += batch.length;

        // Try individual records if batch fails (to identify problematic records)
        if (batch.length > 1) {
          for (const record of batch) {
            try {
              let cleanedRecord = stripExcludedColumns(cloudTableName, record);
              let { error: singleError, status: singleStatus } = await supabase
                .from(cloudTableName)
                .upsert(cleanedRecord, { onConflict: 'id' });

              // Auto-learn from per-record PGRST204 errors (one retry per missing column)
              let retries = 0;
              while (singleError && singleError.code === 'PGRST204' && retries < MAX_MISSING_COLUMN_RETRIES) {
                const col = extractMissingColumn(singleError.message);
                if (!col) break;
                markColumnExcluded(cloudTableName, col);
                cleanedRecord = stripExcludedColumns(cloudTableName, cleanedRecord);
                const retryResult = await supabase
                  .from(cloudTableName)
                  .upsert(cleanedRecord, { onConflict: 'id' });
                singleError = retryResult.error;
                singleStatus = retryResult.status;
                retries++;
              }

              if (singleError && isPayloadTooLarge(singleError, singleStatus)) {
                reportOversized(cloudTableName, record);
                outcome.tooLarge++;
                errorCount--;
              } else if (singleError && isDuplicateHospitalNumberRejection(cloudTableName, singleError)) {
                reportDuplicateHospitalNumber((record as any).id, singleError);
              } else if (singleError) {
                console.error(`[CloudSync] Failed record in ${cloudTableName}:`, (record as any).id, singleError.message, singleError.code);
              } else {
                successCount++;
                errorCount--;
                sent([cleanedRecord]);
              }
            } catch {
              // Individual record failed
            }
          }
        }
      } else {
        successCount += batch.length;
        sent(batch);
        // Log success for users
        if (cloudTableName === 'users') {
          console.log(`[CloudSync] Successfully pushed batch of ${batch.length} users to cloud`);
        }
      }
    }

    outcome.pushed += successCount;
    outcome.failed = errorCount;
    forgetOversizedRows(safeStorage(), cloudTableName, sentIds);

    if (errorCount > 0) {
      console.warn(`[CloudSync] Pushed ${successCount}/${localRecords.length} dirty records to ${cloudTableName} (${errorCount} failed)`);
    } else {
      // Nothing failed — advance the watermark to when this push STARTED
      advanceWatermark();
      console.log(`[CloudSync] Pushed ${successCount}/${localRecords.length} records to ${cloudTableName}` + (outcome.tooLarge ? ` (${outcome.tooLarge} too large, reported)` : ''));
    }
  } catch (error) {
    console.error(`[CloudSync] Failed to push ${localTableName}:`, error);
    outcome.error = error instanceof Error ? error.message : String(error);
  }
  return done();
}

// Guard to prevent re-entrant calls to setupRealtimeSubscriptions
let isSettingUpSubscriptions = false;

// Handle a realtime change payload for a given local table
function handleRealtimePayload(local: string, payload: any): void {
  if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
    const incomingId = (payload.new as any)?.id;

    // Skip echo-back: if we just pushed this record, don't re-apply it
    if (incomingId && isRecentlySynced(incomingId)) {
      return;
    }

    // Debounce: if the same record arrives multiple times in rapid succession,
    // only apply the latest version after a short delay.
    const debounceKey = `${local}:${incomingId}`;
    const existingTimer = realtimeDebounce.get(debounceKey);
    if (existingTimer) clearTimeout(existingTimer);

    realtimeDebounce.set(
      debounceKey,
      setTimeout(async () => {
        realtimeDebounce.delete(debounceKey);
        let record = convertFromSupabase(payload.new as Record<string, unknown>);
        try {
          suppressAudit();
          // An unchanged large JSON column can arrive null or missing: keep the device's copy (mergeRealtimeUpdate).
          if (payload.eventType === 'UPDATE' && incomingId) {
            const existing = await (db as any)[local].get(incomingId);
            if (existing) record = withAwaitingColumns(local, existing, mergeRealtimeUpdate(existing, record as Record<string, unknown>));
          }
          // A medication chart: merged with the device's copy, never put over it (a
          // stale copy from another device must not remove a dose recorded here).
          if (local === 'medicationCharts') await applyRemoteChart(record as Record<string, unknown>);
          else await (db as any)[local].put(record);
          resumeAudit();
        } catch (err) {
          resumeAudit();
          console.warn(`[CloudSync] Failed to apply change to ${local}:`, err);
        }
      }, REALTIME_DEBOUNCE_MS),
    );
  } else if (payload.eventType === 'DELETE' && payload.old) {
    // SAFETY: Do NOT mirror remote DELETE events into local IndexedDB.
    // Clinical data must only be removed via an explicit user action in the
    // app (which calls deleteRecordFromCloud locally). Mirroring remote
    // deletes caused records to silently disappear when rows were removed
    // server-side by migrations, RLS changes, or other clients.
    // We log the event for audit/diagnostics and leave the local copy intact.
    const deletedId = (payload.old as { id?: string }).id;
    console.warn(
      `[CloudSync] Ignoring remote DELETE for ${local} id=${deletedId}. ` +
      `Local copy preserved. Use in-app delete to remove clinical records.`,
    );
  }
}

// Subscribe a batch of tables on a single Supabase Realtime channel
function subscribeBatch(
  sb: NonNullable<typeof supabase>,
  batchIndex: number,
  tables: Array<{ cloud: string; local: string }>,
): void {
  const channelName = `carebridge-batch-${batchIndex}`;
  let channel = sb.channel(channelName, {
    config: { broadcast: { self: false }, presence: { key: '' } },
  });

  // Build a lookup from cloud table name → local table name
  const cloudToLocal = new Map<string, string>();
  for (const { cloud, local } of tables) {
    cloudToLocal.set(cloud, local);
    channel = channel.on(
      'postgres_changes',
      { event: '*', schema: 'public', table: cloud },
      (payload) => {
        const localTable = cloudToLocal.get((payload as any).table ?? cloud);
        if (localTable) handleRealtimePayload(localTable, payload);
      },
    );
  }

  const tableNames = tables.map((t) => t.cloud);

  channel.subscribe((status) => {
    if (status === 'SUBSCRIBED') {
      tableNames.forEach((t) => {
        console.log(`[CloudSync] ✓ Subscribed to ${t}`);
        subscriptionRetryCount.delete(t);
      });
    } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
      console.warn(`[CloudSync] ✗ Batch ${batchIndex} ${status} for [${tableNames.join(', ')}]`);

      const retryKey = `batch-${batchIndex}`;
      const retries = subscriptionRetryCount.get(retryKey) || 0;
      if (retries < MAX_RETRY_COUNT) {
        subscriptionRetryCount.set(retryKey, retries + 1);
        const delay = Math.min(BASE_RETRY_DELAY_MS * Math.pow(2, retries), 30000);
        console.log(
          `[CloudSync] Retrying batch ${batchIndex} in ${delay}ms (attempt ${retries + 1}/${MAX_RETRY_COUNT})`,
        );

        setTimeout(() => {
          try {
            sb.removeChannel(channel);
            const idx = realtimeChannels.indexOf(channel);
            if (idx !== -1) realtimeChannels.splice(idx, 1);
          } catch (_e) {
            /* ignore cleanup errors */
          }
          subscribeBatch(sb, batchIndex, tables);
        }, delay);
      } else {
        console.warn(`[CloudSync] Max retries reached for batch ${batchIndex}, relying on polling`);
        try {
          sb.removeChannel(channel);
          const idx = realtimeChannels.indexOf(channel);
          if (idx !== -1) realtimeChannels.splice(idx, 1);
        } catch (_e) {
          /* ignore */
        }
      }
    }
  });

  realtimeChannels.push(channel);
}

// Set up real-time subscriptions for live updates
function setupRealtimeSubscriptions() {
  if (!supabase || !hasCloudSession()) return;
  
  // Prevent re-entrant/concurrent calls
  if (isSettingUpSubscriptions) {
    console.log('[CloudSync] Subscription setup already in progress, skipping');
    return;
  }
  isSettingUpSubscriptions = true;
  
  // Store reference to avoid null checks in callbacks
  const sb = supabase;
  
  console.log('[CloudSync] Setting up real-time subscriptions...');
  
  // Clean up existing channels
  realtimeChannels.forEach(channel => {
    try { sb.removeChannel(channel); } catch (_e) { /* ignore */ }
  });
  realtimeChannels = [];
  subscriptionRetryCount.clear();

  // Subscribe to essential tables only, batched into a few channels
  // to stay within Supabase Realtime connection limits
  const essentialTables = [
    { cloud: TABLES.patients, local: 'patients' },
    { cloud: TABLES.admissions, local: 'admissions' },
    { cloud: TABLES.prescriptions, local: 'prescriptions' },
    { cloud: TABLES.appointments, local: 'appointments' },
    { cloud: TABLES.chatMessages, local: 'chatMessages' },
    { cloud: TABLES.medicationCharts, local: 'medicationCharts' },
    { cloud: TABLES.vitalSigns, local: 'vitalSigns' },
    { cloud: TABLES.clinicalEncounters, local: 'clinicalEncounters' },
    { cloud: TABLES.wardRounds, local: 'wardRounds' },
    { cloud: TABLES.surgeries, local: 'surgeries' },
    { cloud: TABLES.wounds, local: 'wounds' },
    { cloud: TABLES.burnAssessments, local: 'burnAssessments' },
    { cloud: TABLES.labRequests, local: 'labRequests' },
    { cloud: TABLES.investigations, local: 'investigations' },
    { cloud: TABLES.treatmentPlans, local: 'treatmentPlans' },
    { cloud: TABLES.treatmentProgress, local: 'treatmentProgress' },
    { cloud: TABLES.treatmentSessions, local: 'treatmentSessions' },
    { cloud: TABLES.treatmentReminders, local: 'treatmentReminders' },
    { cloud: TABLES.treatmentVoiceNotes, local: 'treatmentVoiceNotes' },
    { cloud: TABLES.dischargeSummaries, local: 'dischargeSummaries' },
    { cloud: TABLES.bloodTransfusions, local: 'bloodTransfusions' },
    { cloud: TABLES.postOperativeNotes, local: 'postOperativeNotes' },
    { cloud: TABLES.preoperativeAssessments, local: 'preoperativeAssessments' },
    { cloud: TABLES.nursePatientAssignments, local: 'nursePatientAssignments' },
    { cloud: TABLES.admissionNotes, local: 'admissionNotes' },
    { cloud: TABLES.bedAssignments, local: 'bedAssignments' },
    { cloud: TABLES.nutritionAssessments, local: 'nutritionAssessments' },
    { cloud: TABLES.npwtSessions, local: 'npwtSessions' },
    { cloud: TABLES.burnMonitoringRecords, local: 'burnMonitoringRecords' },
    { cloud: TABLES.clinicalComments, local: 'clinicalComments' },
    { cloud: TABLES.referrals, local: 'referrals' },
    { cloud: TABLES.keloidCarePlans, local: 'keloidCarePlans' },
    { cloud: TABLES.publicClinicBookings, local: 'publicClinicBookings' },
    { cloud: TABLES.chatRooms, local: 'chatRooms' },
    { cloud: TABLES.doctorAssignments, local: 'doctorAssignments' },
    { cloud: TABLES.mdtMeetings, local: 'mdtMeetings' },
  ];

  // Split into batches of ~9 tables per channel (4 channels total)
  // This avoids opening 33 separate WebSocket channels
  const BATCH_SIZE = 9;
  const batches: Array<Array<{ cloud: string; local: string }>> = [];
  for (let i = 0; i < essentialTables.length; i += BATCH_SIZE) {
    batches.push(essentialTables.slice(i, i + BATCH_SIZE));
  }

  console.log(
    `[CloudSync] Subscribing to ${essentialTables.length} tables in ${batches.length} batched channels...`,
  );

  // Stagger batch subscriptions with 1.5s delay between batches
  batches.forEach((batch, index) => {
    setTimeout(() => {
      subscribeBatch(sb, index, batch);
    }, index * 1500);
  });

  // Release the guard after all batches have been queued
  const totalSetupTime = batches.length * 1500 + 3000;
  setTimeout(() => {
    isSettingUpSubscriptions = false;
  }, totalSetupTime);
}

// Sync a single record immediately (call this when creating/updating data)
export async function syncRecord(localTableName: string, record: Record<string, any>): Promise<void> {
  if (!isSupabaseConfigured() || !supabase || !navigator.onLine || isSupabasePaymentPaused() || !hasCloudSession()) {
    console.log('[CloudSync] Offline, paused, not configured or not signed in; record will sync later');
    return;
  }

  const cloudTableName = getCloudTableName(localTableName);
  if (!cloudTableName) return;
  if (cloudTableName === TABLES.users && !canPushUserRow(getCloudSession(), record)) return;
  if (localTableName === 'ownerSignoffAnswers' && !mayPushSignoffAnswer(getCloudSession(), record)) return;
  if (localTableName === 'homeCareSettings' && !mayPushHomeCareSettings(getCloudSession(), record)) return;
  if (localTableName === 'scanJobs' && !record?.patientId) return; // a scan with no patient stays on this device
  // A medication chart is merged on the server, never upserted whole (the
  // upsert below only until merge_medication_chart exists).
  if (localTableName === 'medicationCharts' && (await mergeChartInCloud(record)) !== 'missing') return;

  try {
    let preparedRecord = stripExcludedColumns(
      cloudTableName,
      stripSecretColumns(cloudTableName, convertToSupabase(record)),
    );
    
    const recordId = (record as any).id as string;
    console.log(`[CloudSync] Syncing record to ${cloudTableName}:`, recordId);
    
    // Mark this record to prevent echo-back from real-time subscription
    if (recordId) {
      markRecentlySynced(recordId);
    }
    
    let { error, status } = await supabase
      .from(cloudTableName)
      .upsert(preparedRecord, {
        onConflict: 'id',
        ignoreDuplicates: false,
      });

    if (isSupabasePaymentError(error, status)) {
      pauseSupabaseForPayment(error, cloudTableName);
      return;
    }

    // Auto-learn missing columns from PGRST204 and retry (one retry per missing column)
    let retries = 0;
    while (error && error.code === 'PGRST204' && retries < MAX_MISSING_COLUMN_RETRIES) {
      const col = extractMissingColumn(error.message);
      if (!col) break;
      markColumnExcluded(cloudTableName, col);
      preparedRecord = stripExcludedColumns(cloudTableName, preparedRecord);
      const retryResult = await supabase
        .from(cloudTableName)
        .upsert(preparedRecord, { onConflict: 'id', ignoreDuplicates: false });
      error = retryResult.error;
      retries++;
    }

    if (error && isDuplicateHospitalNumberRejection(cloudTableName, error)) {
      reportDuplicateHospitalNumber(recordId, error);
    } else if (error) {
      console.error(`[CloudSync] Error syncing record to ${cloudTableName}:`, error.message, error.details, error.hint);
      // Log the problematic fields for debugging
      console.error(`[CloudSync] Record keys:`, Object.keys(preparedRecord));
    } else {
      console.log(`[CloudSync] Record synced successfully to ${cloudTableName}:`, recordId);
    }
  } catch (error) {
    console.error(`[CloudSync] Failed to sync record:`, error);
  }
}

/**
 * Insert a record only if no cloud row has its id (INSERT … ON CONFLICT DO
 * NOTHING), for records with a fixed id that several devices may make at the
 * same moment (a home-care plan's lab request). Never overwrites: a row the
 * lab already collected or cancelled stays as it is. 'offline' when it could
 * not be tried; the caller keeps nothing locally then.
 */
export async function insertRecordIfAbsent(localTableName: string, record: Record<string, any>): Promise<'inserted' | 'exists' | 'offline' | 'error'> {
  if (!isSupabaseConfigured() || !supabase || !navigator.onLine || isSupabasePaymentPaused() || !hasCloudSession()) return 'offline';
  const cloudTableName = getCloudTableName(localTableName);
  if (!cloudTableName) return 'error';
  try {
    let prepared = stripExcludedColumns(cloudTableName, stripSecretColumns(cloudTableName, convertToSupabase(record)));
    if (record?.id) markRecentlySynced(record.id as string);
    const insert = () => supabase!.from(cloudTableName).upsert(prepared, { onConflict: 'id', ignoreDuplicates: true }).select('id');
    let { data, error, status } = await insert();
    if (isSupabasePaymentError(error, status)) { pauseSupabaseForPayment(error, cloudTableName); return 'offline'; }
    let retries = 0;
    while (error && error.code === 'PGRST204' && retries < MAX_MISSING_COLUMN_RETRIES) {
      const col = extractMissingColumn(error.message);
      if (!col) break;
      markColumnExcluded(cloudTableName, col);
      prepared = stripExcludedColumns(cloudTableName, prepared);
      ({ data, error, status } = await insert());
      retries++;
    }
    if (error) { console.error(`[CloudSync] Insert-if-absent failed on ${cloudTableName}:`, error.message); return 'error'; }
    return Array.isArray(data) && data.length > 0 ? 'inserted' : 'exists';
  } catch (error) {
    console.error('[CloudSync] Insert-if-absent failed:', error);
    return 'error';
  }
}

// Delete a record from cloud
export async function deleteRecordFromCloud(localTableName: string, recordId: string): Promise<void> {
  if (!isSupabaseConfigured() || !supabase || !navigator.onLine || !hasCloudSession()) {
    return;
  }

  const cloudTableName = getCloudTableName(localTableName);
  if (!cloudTableName) return;

  try {
    const { error } = await supabase
      .from(cloudTableName)
      .delete()
      .eq('id', recordId);

    if (error) {
      console.warn(`[CloudSync] Error deleting from ${cloudTableName}:`, error.message);
    }
  } catch (error) {
    console.warn(`[CloudSync] Failed to delete record:`, error);
  }
}

// Get cloud table name from local table name.
//
// Derived from LOCAL_TO_CLOUD_TABLE rather than restating it. This was a
// hand-maintained second copy of the same mapping, and it had already drifted:
// treatmentSessions, treatmentReminders and treatmentVoiceNotes were synced by
// pullAllFromCloud/pushAllToCloud but were missing from LOCAL_TO_CLOUD_TABLE, so
// single-record syncRecord() calls for them resolved to null and never reached
// the cloud. One source of truth means the two can no longer disagree.
function getCloudTableName(localTableName: string): string | null {
  return LOCAL_TO_CLOUD_TABLE[localTableName] || null;
}

// Convert record from Supabase format (snake_case) to local format (camelCase)
/**
 * Recursively sanitizes any value from Supabase to ensure it's safe for React rendering.
 * Converts Date objects, Firestore timestamps, and other problematic types to strings.
 * Recursively processes nested objects and arrays.
 */
function sanitizeValue(value: unknown, path: string = ''): unknown {
  // Null/undefined pass through
  if (value === null || value === undefined) {
    return value;
  }
  
  // Date objects -> ISO strings
  if (value instanceof Date) {
    console.warn(`[CloudSync] Converting Date object to string at ${path}`);
    return value.toISOString();
  }
  
  // Map objects -> plain objects
  if (value instanceof Map) {
    console.warn(`[CloudSync] Converting Map to object at ${path}`);
    return sanitizeValue(Object.fromEntries(value), path);
  }
  
  // Set objects -> arrays
  if (value instanceof Set) {
    console.warn(`[CloudSync] Converting Set to array at ${path}`);
    return sanitizeValue(Array.from(value), path);
  }
  
  // Arrays - recursively sanitize each element
  if (Array.isArray(value)) {
    return value.map((item, index) => sanitizeValue(item, `${path}[${index}]`));
  }
  
  // Objects - recursively sanitize each property
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    
    // Check for Firestore-style timestamp objects {seconds, nanoseconds}
    if (keys.includes('seconds') || keys.includes('nanoseconds')) {
      const ts = obj as { seconds?: number; nanoseconds?: number };
      if (typeof ts.seconds === 'number') {
        console.warn(`[CloudSync] Converting Firestore timestamp to string at ${path}`);
        return new Date(ts.seconds * 1000).toISOString();
      }
    }
    
    // Recursively sanitize each property
    const result: Record<string, unknown> = {};
    for (const key of keys) {
      result[key] = sanitizeValue(obj[key], `${path}.${key}`);
    }
    return result;
  }
  
  // Primitives pass through (string, number, boolean)
  return value;
}

/**
 * Convert record from Supabase format (snake_case) to local format (camelCase).
 * Also recursively sanitizes all values to ensure they're safe for React rendering.
 */
function convertFromSupabase(record: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  
  for (const key in record) {
    // Check for special case reverse mappings first
    let camelKey = REVERSE_FIELD_MAPPINGS[key];
    
    if (!camelKey) {
      // Convert snake_case to camelCase using regex
      camelKey = key.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase());
    }
    
    // Recursively sanitize the value to ensure it's safe for React
    const value = sanitizeValue(record[key], camelKey);
    
    result[camelKey] = value;
  }
  
  return result;
}

/**
 * A cloud users row as the local User record: camelCase, and without any
 * legacy password column — passwords live in Supabase Auth only.
 */
export function userFromCloudRow(record: Record<string, unknown>): Record<string, unknown> {
  return stripSecretColumns(TABLES.users, convertFromSupabase(stripSecretColumns(TABLES.users, record)));
}

// Special case mappings for fields that don't follow simple camelCase to snake_case conversion
const SPECIAL_FIELD_MAPPINGS: Record<string, string> = {
  // WhatsApp should be whatsapp (lowercase, no underscore)
  patientWhatsApp: 'patient_whatsapp',
  whatsAppNumber: 'whatsapp_number',
  whatsApp: 'whatsapp',
  // The naive converter turns this into whats_app_message_id, which matches no
  // column and is inconsistent with the whatsapp_* names above.
  whatsAppMessageId: 'whatsapp_message_id',
  // is24Hours should be is_24_hours (with underscore before number)
  is24Hours: 'is_24_hours',
};

// Fields that live only on the local record and must never be sent to Postgres.
// A Blob has no meaningful JSON form - it serialises to {} and would otherwise be
// re-sent on every upsert until the PGRST204 handler happened to strip it.
const LOCAL_ONLY_FIELDS = new Set<string>([
  'audioBlob', // TreatmentVoiceNote: the audio itself stays in IndexedDB
]);

// Reverse mappings for converting from Supabase to local
const REVERSE_FIELD_MAPPINGS: Record<string, string> = Object.fromEntries(
  Object.entries(SPECIAL_FIELD_MAPPINGS).map(([k, v]) => [v, k])
);

// Convert record from local format (camelCase) to Supabase format (snake_case)
function convertToSupabase(record: Record<string, unknown>): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  
  for (const key in record) {
    if (LOCAL_ONLY_FIELDS.has(key)) continue;

    // Check for special case mappings first
    let snakeKey = SPECIAL_FIELD_MAPPINGS[key];

    if (!snakeKey) {
      // Convert camelCase to snake_case using regex
      snakeKey = key.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`);
    }
    
    let value = record[key];
    
    // Convert Date objects to ISO strings
    if (value instanceof Date) {
      value = value.toISOString();
    }
    
    result[snakeKey] = value;
  }
  
  return result;
}



// Export sync state getter
export function getSyncState(): CloudSyncState {
  return { ...syncState };
}

// Manual trigger for full sync
export async function triggerSync(): Promise<void> {
  await fullSync();
}

// Cleanup function
export function cleanupCloudSync() {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
  // Clear echo-back tracking
  recentlySyncedIds.clear();
  subscriptionRetryCount.clear();

  // Clear realtime debounce timers
  realtimeDebounce.forEach(timer => clearTimeout(timer));
  realtimeDebounce.clear();

  // Reset backoff state
  resetBackoff();
  
  if (supabase) {
    realtimeChannels.forEach(channel => {
      try { supabase?.removeChannel(channel); } catch (_e) { /* ignore */ }
    });
    realtimeChannels = [];
  }
  
  // Reset guards so sync can be re-initialized if needed
  isCloudSyncInitialized = false;
  isSettingUpSubscriptions = false;
}

// =====================================
// Compatibility layer for SyncIndicator
// =====================================

// SyncState interface for compatibility with SyncIndicator
export interface SyncState {
  status: 'idle' | 'syncing' | 'error' | 'offline' | 'success';
  lastSyncAt: Date | null;
  pendingChanges: number;
  error: string | null;
  isOnline: boolean;
}

// Convert CloudSyncState to SyncState for compatibility
function toSyncState(cloudState: CloudSyncState): SyncState {
  let status: SyncState['status'] = 'idle';
  
  if (!cloudState.isOnline) {
    status = 'offline';
  } else if (cloudState.isSyncing) {
    status = 'syncing';
  } else if (cloudState.error) {
    status = 'error';
  } else if (cloudState.lastSyncAt) {
    status = 'success';
  }
  
  return {
    status,
    lastSyncAt: cloudState.lastSyncAt,
    pendingChanges: cloudState.pendingChanges,
    error: cloudState.error,
    isOnline: cloudState.isOnline,
  };
}

// React hook for sync state - compatible with SyncIndicator
export function useSyncState(): SyncState {
  // Use React useState with lazy initialization
  const [state, setState] = useState<SyncState>(() => toSyncState(syncState));

  useEffect(() => {
    // Subscribe to sync state changes
    const unsubscribe = subscribeSyncState((cloudState: CloudSyncState) => {
      setState(toSyncState(cloudState));
    });
    return () => {
      unsubscribe();
    };
  }, []);

  return state;
}

// syncService object for compatibility with SyncIndicator
export const syncService = {
  getState(): SyncState {
    return toSyncState(syncState);
  },
  
  subscribe(callback: (state: SyncState) => void): () => void {
    if (typeof callback !== 'function') {
      console.error('[CloudSync] subscribe called with non-function:', typeof callback);
      return () => {}; // Return no-op unsubscribe
    }
    
    const wrappedCallback = (cloudState: CloudSyncState): void => {
      try {
        callback(toSyncState(cloudState));
      } catch (err) {
        console.error('[CloudSync] Error in subscribe callback:', err);
      }
    };
    
    return subscribeSyncState(wrappedCallback);
  },
  
  async forceSync(): Promise<void> {
    await fullSync();
  },
  
  async start(): Promise<void> {
    initCloudSync();
  },
  
  stop(): void {
    cleanupCloudSync();
  },
};
