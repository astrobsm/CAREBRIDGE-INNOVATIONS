/**
 * A realtime UPDATE applied over the device's copy. Pure.
 *
 * Postgres logical replication does not resend an unchanged TOASTed (large)
 * value, and Supabase Realtime then delivers that column as null or leaves it
 * out: a medication chart's scheduledMedications / administrations, a
 * prescription's medications. Applied as it came, such an event emptied the
 * chart on the device. A column that is an array or object on the device and
 * null or missing in the event keeps the device's value; everything else
 * (plain values, dates, a JSON column that did change) comes from the event.
 */
export function mergeRealtimeUpdate(local: Record<string, unknown>, incoming: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...incoming };
  for (const [key, value] of Object.entries(local)) {
    const keep = value !== null && typeof value === 'object' && !(value instanceof Date);
    if (keep && (out[key] === null || out[key] === undefined)) out[key] = value;
  }
  return out;
}
