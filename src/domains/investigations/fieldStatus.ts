/**
 * "Not available" and "Request" beside a value field, kept in the answers.
 *
 * A review's or clerking's answers are a plain map saved and synced as JSON.
 * The status of a field sits beside its value under its own key,
 * `__fs:<field id>`, so no table or column changes, and a value box stays
 * empty (never 0) when the value is not available:
 *
 *   'na'            the value is not available (recorded as not provided)
 *   'req:<codes>'   the test is to be requested; <codes> are investigation
 *                   catalogue codes, comma-joined, fixed when the button was
 *                   pressed, so the end-of-review panel can collect requests
 *                   without looking the field up again.
 *
 * Pure: no database, so the engines and the narrative can read it.
 */

export const STATUS_PREFIX = '__fs:';

export type FieldStatus = { kind: 'na' } | { kind: 'req'; codes: string[] };

export const statusKey = (fieldId: string) => `${STATUS_PREFIX}${fieldId}`;
export const isStatusKey = (key: string) => key.startsWith(STATUS_PREFIX);

export function encodeStatus(s: FieldStatus | null): string | null {
  if (!s) return null;
  return s.kind === 'na' ? 'na' : `req:${s.codes.join(',')}`;
}

export function parseStatus(raw: unknown): FieldStatus | null {
  if (raw === 'na') return { kind: 'na' };
  if (typeof raw === 'string' && raw.startsWith('req:')) {
    const codes = raw.slice(4).split(',').map(c => c.trim()).filter(Boolean);
    return codes.length ? { kind: 'req', codes } : null;
  }
  return null;
}

/** The status recorded for a field in these answers, or null. */
export function readStatus(answers: Record<string, unknown> | null | undefined, fieldId: string): FieldStatus | null {
  return parseStatus(answers?.[statusKey(fieldId)]);
}

const isEmptyValue = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);

/**
 * The answers after the status of one field changes. "Not available" clears
 * the value, so nothing downstream reads a stale number; "Request" keeps a
 * value already there (a repeat test). Null removes the status.
 */
export function withStatus<T extends Record<string, unknown>>(answers: T, fieldId: string, status: FieldStatus | null): T {
  const next: Record<string, unknown> = { ...answers };
  const key = statusKey(fieldId);
  if (!status) delete next[key];
  else next[key] = encodeStatus(status);
  if (status?.kind === 'na') delete next[fieldId];
  return next as T;
}

/** A value typed into a field marked "not available" lifts that mark; a request stays. */
export function withValue<T extends Record<string, unknown>>(answers: T, fieldId: string, value: unknown): T {
  const next: Record<string, unknown> = { ...answers, [fieldId]: value };
  if (!isEmptyValue(value) && parseStatus(next[statusKey(fieldId)])?.kind === 'na') delete next[statusKey(fieldId)];
  return next as T;
}

/** How the note says it, for a field with no value. */
export function statusPhrase(s: FieldStatus | null): string | null {
  if (!s) return null;
  return s.kind === 'na' ? 'not available' : 'requested';
}

export interface RequestedTest {
  code: string;
  /** The answer keys (field ids) that asked for it, for the panel's "from" line. */
  fieldIds: string[];
}

/**
 * Every test requested anywhere in a record: walks nested answer maps (a
 * clerking keeps answers per complaint, per history section and for the
 * examination), so one call collects the whole review. In first-seen order,
 * each code once.
 */
export function collectRequested(root: unknown): RequestedTest[] {
  const out = new Map<string, RequestedTest>();
  const seen = new Set<unknown>();
  const walk = (node: unknown, depth: number) => {
    if (!node || typeof node !== 'object' || seen.has(node) || depth > 12) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(n => walk(n, depth + 1)); return; }
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      if (isStatusKey(k)) {
        const s = parseStatus(v);
        if (s?.kind !== 'req') continue;
        const fieldId = k.slice(STATUS_PREFIX.length);
        for (const code of s.codes) {
          const t = out.get(code) ?? { code, fieldIds: [] };
          if (!t.fieldIds.includes(fieldId)) t.fieldIds.push(fieldId);
          out.set(code, t);
        }
      } else if (v && typeof v === 'object') walk(v, depth + 1);
    }
  };
  walk(root, 0);
  return [...out.values()];
}
