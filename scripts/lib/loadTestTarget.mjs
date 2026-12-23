// Guards and small helpers for scripts/teleconsult-load-test.mjs.
//
// The load test creates a throwaway database, fills it with fictional
// bookings and hammers it. It must never be pointed at a real database, so the
// target is refused unless it is plainly on this machine.

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/**
 * Is this connection string a safe load-test target?
 * Returns { ok: true, url } or { ok: false, problem }.
 */
export function checkLoadTestTarget(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { ok: false, problem: 'No database given. Pass --db postgres://user:password@127.0.0.1:PORT/postgres' };
  }
  let url;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, problem: 'That is not a postgres:// connection string.' };
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    return { ok: false, problem: 'Only postgres:// connection strings are accepted.' };
  }
  const host = url.hostname.toLowerCase();
  if (!LOCAL_HOSTS.has(host)) {
    return { ok: false, problem: `Refusing ${host || 'an empty host'}: the load test only runs against a database on this machine (localhost or 127.0.0.1).` };
  }
  // Belt and braces: a local tunnel to a hosted database is still a hosted database.
  if (/supabase|pooler|amazonaws|azure|neon\.tech|render\.com/i.test(raw)) {
    return { ok: false, problem: 'Refusing a connection string that names a hosted service.' };
  }
  const sslmode = url.searchParams.get('sslmode');
  if (sslmode && sslmode !== 'disable') {
    return { ok: false, problem: 'Refusing sslmode: a local throwaway database does not need it (is this a tunnel?).' };
  }
  return { ok: true, url };
}

/** The p-th percentile (0-100) of a list of numbers, nearest-rank. */
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

/** A name for the throwaway database that cannot clash with a real one. */
export function throwawayDbName(now = Date.now()) {
  return `tc_load_${now.toString(36)}`;
}

/** 6-character booking reference from a number, in the app's alphabet (TC-XXXXXX). */
export function referenceFor(n) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  let x = n;
  for (let i = 0; i < 6; i++) { s = alphabet[x % 32] + s; x = Math.floor(x / 32); }
  return `TC-${s}`;
}
