/** Post-op monitoring charts: a missing reading is a gap, never 0. */
import { describe, expect, it } from 'vitest';
import { chartNumber } from '../chartValues';

describe('chartNumber', () => {
  it('keeps a recorded score, including 0 (no pain)', () => {
    expect(chartNumber(0)).toBe(0);
    expect(chartNumber(6)).toBe(6);
  });
  it('leaves a missing or unreadable score out (a gap in the chart)', () => {
    for (const v of [undefined, null, '', NaN, '4', Infinity]) expect(chartNumber(v)).toBeUndefined();
  });
});
