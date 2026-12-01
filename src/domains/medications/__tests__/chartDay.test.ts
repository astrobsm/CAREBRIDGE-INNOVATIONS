/**
 * The chart's day comes from its id. A cloud DATE column stores local midnight
 * (1 Dec 00:00 in Lagos = 30 Nov 23:00 UTC) as 30 Nov, and the server merge
 * returned that row to the device: today's chart then looked like yesterday's,
 * the tab rebuilt it, the server sent it back a day early again, and the page
 * flickered in a loop ("Preparing today's medication chart…").
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chartIdFor, dayFromChartId, pickDayChart } from '../chart';
import type { DailyMedicationChart } from '../../medication-chart/types';

const today = new Date(2026, 11, 1, 10, 30);
const chart = (over: Partial<DailyMedicationChart> = {}): DailyMedicationChart => ({
  id: chartIdFor('p1', today), patientId: 'p1', hospitalId: 'h1', admissionId: 'a1',
  chartDate: new Date(2026, 11, 1), scheduledMedications: [], administrations: [],
  totalScheduled: 0, totalAdministered: 0, complianceRate: 0, isCompleted: false,
  createdAt: today, updatedAt: today,
  ...over,
} as unknown as DailyMedicationChart);

describe("a chart's day", () => {
  it('reads the local day from the id', () => {
    const d = dayFromChartId('mar-abc-def-2026-12-01')!;
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 11, 1, 0]);
    expect(dayFromChartId('3f2a-random-uuid')).toBeNull();
    expect(dayFromChartId(undefined)).toBeNull();
  });

  it("finds today's chart even when the cloud returned its date a day early, and corrects it", () => {
    const early = chart({ chartDate: '2026-11-30' as unknown as Date });
    const got = pickDayChart([early], 'p1', today)!;
    expect(got.id).toBe(early.id);
    expect((got.chartDate as Date).getDate()).toBe(1);
    // Yesterday's lookup does not take today's chart.
    expect(pickDayChart([early], 'p1', new Date(2026, 10, 30, 12))).toBeNull();
  });

  it('an older random-id chart is still found by its stored date', () => {
    const old = chart({ id: 'uuid-1', chartDate: new Date(2026, 11, 1) });
    expect(pickDayChart([old], 'p1', today)?.id).toBe('uuid-1');
  });

  it('a chart from the cloud takes its day from its id, and the tab and keeper cannot loop', () => {
    const root = resolve(__dirname, '../../../..');
    const sync = readFileSync(resolve(root, 'src/services/cloudSyncService.ts'), 'utf8');
    expect(sync).toMatch(/const idDay = dayFromChartId\(remote\.id/);
    const tab = readFileSync(resolve(root, 'src/domains/medications/components/MedicationsTab.tsx'), 'utf8');
    expect(tab).toContain('syncRuns.current.length >= 4');
    const keeper = readFileSync(resolve(root, 'src/domains/medications/components/AdmittedChartKeeper.tsx'), 'utf8');
    expect(keeper).toContain('recent.length >= 4');
  });
});
