// ---------------------------------------------------------------------------
// Pure helpers for the push engine (cloudSyncService.pushTable) that make sure
// a row saved on this device is never silently left out of the cloud.
//
//  * Columns dropped from an upload. When the cloud has no column yet (the
//    owner has not run the SQL that adds it, PGRST204), the engine sends the
//    row without it so the rest of the record is not held back. The column
//    is remembered here, persisted, with the time it was first dropped. Once
//    the column exists, every local row with a value in it is sent again, and
//    until then a pull must not overwrite the device's value with the cloud's
//    empty one.
//  * The push watermark. Taken when a push STARTS (less a safety margin), not
//    when it ends: a row saved while the push was running is newer than the
//    watermark and goes up with the next push.
//  * Request size. Batches are kept small in bytes as well as in rows, and a
//    row the server refuses as too large (HTTP 413) is reported, not retried
//    every 30 seconds for ever.
//
// No I/O here except through the Storage passed in.
// ---------------------------------------------------------------------------

/** localStorage key for the dropped-column registry. */
export const EXCLUDED_COLUMNS_KEY = 'astro_sync_excluded_columns_v1';
/** localStorage key for rows the server refused as too large. */
export const OVERSIZED_ROWS_KEY = 'astro_sync_oversized_rows_v1';

/** A dropped column is checked again at most this often per table. */
export const COLUMN_RECHECK_MS = 24 * 60 * 60 * 1000;
/** After a check that could not tell (network, RLS) or a re-send that failed. */
export const COLUMN_RETRY_MS = 60 * 60 * 1000;

/**
 * How far before the push started the watermark is set. A save can compute
 * its updatedAt and commit a moment later (after other awaits); a margin keeps
 * such a row above the watermark. The cost is that a row saved in the last few
 * seconds before a push is sent once more by the next one (upserts by id, so
 * that is harmless).
 */
export const WATERMARK_SAFETY_MS = 10_000;

/** Upsert batches: at most this many rows ... */
export const MAX_BATCH_ROWS = 100;
/** ... and about this many bytes of JSON (a single larger row goes alone). */
export const MAX_BATCH_BYTES = 2 * 1024 * 1024;

export interface ExcludedTableEntry {
  /** column (cloud, snake_case) -> ISO time it was first dropped on this device. */
  columns: Record<string, string>;
  /** Last time the cloud was asked whether the columns exist yet. */
  checkedAt?: string;
  /** Do not ask again before this time (set after an inconclusive check or a failed re-send). */
  retryAt?: string;
}

/** cloud table -> its dropped columns. */
export type ExcludedRegistry = Record<string, ExcludedTableEntry>;

type Store = Pick<Storage, 'getItem' | 'setItem'> | null | undefined;

export function loadExcludedRegistry(storage: Store): ExcludedRegistry {
  try {
    const raw = storage?.getItem(EXCLUDED_COLUMNS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: ExcludedRegistry = {};
    for (const [table, entry] of Object.entries(parsed as Record<string, unknown>)) {
      const e = entry as Partial<ExcludedTableEntry> | null;
      if (!e || typeof e !== 'object' || !e.columns || typeof e.columns !== 'object') continue;
      const columns: Record<string, string> = {};
      for (const [c, since] of Object.entries(e.columns)) if (typeof since === 'string') columns[c] = since;
      if (!Object.keys(columns).length) continue;
      out[table] = { columns };
      if (typeof e.checkedAt === 'string') out[table].checkedAt = e.checkedAt;
      if (typeof e.retryAt === 'string') out[table].retryAt = e.retryAt;
    }
    return out;
  } catch {
    return {};
  }
}

export function saveExcludedRegistry(storage: Store, registry: ExcludedRegistry): void {
  try {
    storage?.setItem(EXCLUDED_COLUMNS_KEY, JSON.stringify(registry));
  } catch { /* storage full or unavailable: the in-memory copy still works this session */ }
}

/** Record a dropped column (keeps the earliest time it was dropped). Returns true if it was new. */
export function recordExcludedColumn(registry: ExcludedRegistry, table: string, column: string, nowIso: string): boolean {
  const entry = registry[table] ?? (registry[table] = { columns: {} });
  if (entry.columns[column]) return false;
  entry.columns[column] = nowIso;
  return true;
}

/** Forget columns that now exist in the cloud and whose rows have been sent again. */
export function clearExcludedColumns(registry: ExcludedRegistry, table: string, columns: readonly string[]): void {
  const entry = registry[table];
  if (!entry) return;
  for (const c of columns) delete entry.columns[c];
  if (!Object.keys(entry.columns).length) delete registry[table];
}

/** Whether a table's dropped columns are due to be checked again. */
export function isDueForCheck(entry: ExcludedTableEntry | undefined, nowMs: number, force = false): boolean {
  if (!entry || !Object.keys(entry.columns).length) return false;
  if (force) return true;
  const retryAt = entry.retryAt ? new Date(entry.retryAt).getTime() : NaN;
  if (Number.isFinite(retryAt)) return nowMs >= retryAt;
  // Never checked: the first check is a day after the column was first dropped
  // (there is no point asking within minutes of the server saying it is missing).
  const since = Math.min(...Object.values(entry.columns).map(s => new Date(s).getTime()).filter(Number.isFinite));
  const last = entry.checkedAt ? new Date(entry.checkedAt).getTime() : since;
  if (!Number.isFinite(last)) return true;
  return nowMs - last >= COLUMN_RECHECK_MS;
}

/** What a select of the column with limit 0 says. */
export type ColumnProbe = 'missing' | 'present' | 'unknown';

export function classifyColumnProbe(error: { code?: string; message?: string } | null | undefined): ColumnProbe {
  if (!error) return 'present';
  if (error.code === '42703' || error.code === 'PGRST204') return 'missing';
  if (/column .* does not exist|Could not find the '.*' column/i.test(error.message || '')) return 'missing';
  return 'unknown';
}

/** A value worth re-sending (null / undefined / empty string are what the cloud already holds). */
export function hasValue(v: unknown): boolean {
  return v !== undefined && v !== null && v !== '';
}

/**
 * A row arriving from the cloud (pull, realtime, refresh), local field names.
 * For a column this device had to drop, the cloud's copy is empty because it
 * never received the value, not because someone cleared it: the device's
 * value is kept (and sent up once the column exists).
 */
export function keepAwaitingColumns(
  local: Record<string, unknown> | null | undefined,
  incoming: Record<string, unknown>,
  awaitingLocalKeys: readonly string[],
): Record<string, unknown> {
  if (!local || !awaitingLocalKeys.length) return incoming;
  let out: Record<string, unknown> | null = null;
  for (const key of awaitingLocalKeys) {
    if (!hasValue(incoming[key]) && hasValue(local[key])) {
      out ??= { ...incoming };
      out[key] = local[key];
    }
  }
  return out ?? incoming;
}

/** The push watermark for a push that started at `startMs`. */
export function watermarkFor(startMs: number): string {
  return new Date(startMs - WATERMARK_SAFETY_MS).toISOString();
}

/** Milliseconds of an ISO watermark (the epoch for anything unreadable). */
export function watermarkMs(iso: string): number {
  const t = new Date(iso).getTime();
  return Number.isFinite(t) ? t : 0;
}

/** HTTP 413 or a message that says the body was too large. */
export function isPayloadTooLarge(error: { code?: string; message?: string } | null | undefined, status?: number | null): boolean {
  if (status === 413) return true;
  if (!error) return false;
  if (error.code === '413') return true;
  return /payload too large|request entity too large|body.*too large|exceeded.*(size|limit)/i.test(error.message || '');
}

/** Approximate JSON size of a row (what goes over the wire). */
export function jsonBytes(row: unknown): number {
  try {
    return JSON.stringify(row)?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Split rows into batches of at most `maxRows` rows and about `maxBytes` bytes. */
export function batchBySize<T>(rows: readonly T[], maxRows = MAX_BATCH_ROWS, maxBytes = MAX_BATCH_BYTES, size: (r: T) => number = jsonBytes): T[][] {
  const out: T[][] = [];
  let cur: T[] = [];
  let bytes = 0;
  for (const r of rows) {
    const b = size(r);
    if (cur.length && (cur.length >= maxRows || bytes + b > maxBytes)) {
      out.push(cur);
      cur = [];
      bytes = 0;
    }
    cur.push(r);
    bytes += b;
  }
  if (cur.length) out.push(cur);
  return out;
}

export interface OversizedRow {
  table: string;
  id: string;
  bytes: number;
  at: string;
}

export function loadOversizedRows(storage: Store): OversizedRow[] {
  try {
    const raw = storage?.getItem(OVERSIZED_ROWS_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as OversizedRow[]).filter(r => r && typeof r.id === 'string' && typeof r.table === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember a row the server refused as too large (one entry per table+id, newest wins; at most 200 kept). */
export function recordOversizedRow(storage: Store, row: OversizedRow): void {
  const list = loadOversizedRows(storage).filter(r => !(r.table === row.table && r.id === row.id));
  list.push(row);
  try {
    storage?.setItem(OVERSIZED_ROWS_KEY, JSON.stringify(list.slice(-200)));
  } catch { /* ignore */ }
}

/** A row that went up after all (a re-send, or it was made smaller). */
export function forgetOversizedRows(storage: Store, table: string, ids: ReadonlySet<string>): void {
  if (!ids.size) return;
  const list = loadOversizedRows(storage);
  const kept = list.filter(r => !(r.table === table && ids.has(r.id)));
  if (kept.length === list.length) return;
  try {
    storage?.setItem(OVERSIZED_ROWS_KEY, JSON.stringify(kept));
  } catch { /* ignore */ }
}
