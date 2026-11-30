import { describe, it, expect } from 'vitest';
import { buildSeries, allSeries } from '../series';
import { normaliseUnitToken } from '../../clinician-assistant/services/engine/units';
import type { Investigation } from '../../../types';

// ESR is defined in mm/hr; results written "mm/h" (the usual form) were dropped from every trend.
describe('ESR units', () => {
  it('mm/h, mm/hr, mm/hour and mm/1st hr are one unit', () => {
    const t = normaliseUnitToken('mm/hr');
    for (const u of ['mm/h', 'mm/hour', 'mm/1st hr', 'MM/HR']) expect(normaliseUnitToken(u)).toBe(t);
  });
  it('an ESR written in mm/h reaches the trend', () => {
    const inv = (id: string, d: string, v: number) => ({ id, patientId: 'p', status: 'completed', name: 'CRP and ESR', requestedAt: d, completedAt: d, createdAt: d, updatedAt: d,
      results: [{ parameter: 'esr', parameterName: 'ESR', value: v, unit: 'mm/h', referenceRange: '<20', resultDate: d }] }) as unknown as Investigation;
    const esr = allSeries(buildSeries([inv('a', '2026-11-01', 95), inv('b', '2026-11-20', 48)])).find(s => s.key === 'esr');
    expect(esr?.points.map(p => p.value)).toEqual([95, 48]);
  });
});
