/** Briefing: vital signs marked "Not available" say so; readings never taken stay out. */
import { describe, expect, it } from 'vitest';
import { orNotAvailable } from '../extraSlides';
import type { VitalSigns } from '../../../types';

const set = (over: Partial<VitalSigns>): Partial<VitalSigns> => ({ id: 'v9', patientId: 'p1', recordedAt: new Date('2026-12-20T06:00:00Z'), ...over });

describe('orNotAvailable', () => {
  it('keeps a recorded reading', () => {
    expect(orNotAvailable(set({ pulse: 88 }), 'pulse', '88 /min')).toBe('88 /min');
  });
  it('shows "Not available" for a reading marked not available', () => {
    const v = set({ fieldStatus: { pulse: 'not_available', bloodPressureDiastolic: 'not_available' } } as Partial<VitalSigns>);
    expect(orNotAvailable(v, 'pulse', '')).toBe('Not available');
    expect(orNotAvailable(v, 'bloodPressureSystolic', '')).toBe('Not available');
  });
  it('leaves a reading that was simply not taken blank', () => {
    expect(orNotAvailable(set({}), 'temperature', '')).toBe('');
  });
});
