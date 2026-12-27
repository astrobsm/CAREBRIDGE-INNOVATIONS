/**
 * A number for a trend chart, or undefined when it was not recorded.
 *
 * A missing value must leave a gap in the line, never plot as 0: a pain
 * score of 0 means "no pain", so a blank drawn as 0 reads as a good result
 * (owner rule: missing values are never shown as normal).
 */
export function chartNumber(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}
