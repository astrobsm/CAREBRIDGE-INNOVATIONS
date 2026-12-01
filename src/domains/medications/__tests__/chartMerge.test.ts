/**
 * Two copies of a day's chart made into one: doses are a union, never replaced.
 */
import { describe, it, expect } from 'vitest';
import { chartContent, mergeChartCopies, mergeCharts } from '../chartMerge';
import { at, chart, row } from './fixtures';
import type { DailyMedicationChart, MedicationAdministration } from '../../medication-chart/types';

const dose = (id: string, rowId: string, time: string, createdAt: Date, extra: Partial<MedicationAdministration> = {}) => ({
  id, chartId: 'c', scheduledMedicationId: rowId, medicationName: 'X', dosage: '1g', route: 'oral', scheduledTime: time, actualTime: time,
  status: 'given', administeredBy: 'n1', administeredByName: 'N', createdAt, ...extra,
} as MedicationAdministration);
const r1 = row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Apixaban' });
const r2 = row({ id: 's2', prescriptionId: 'r2', medicationId: 'm2', medicationName: 'Paracetamol' });
const c = (extra: Partial<DailyMedicationChart>) => chart([r1], { id: 'mar-p1-2026-11-30', ...extra });

describe('mergeCharts', () => {
  it('keeps a dose the newer copy does not have (a stale copy written later)', () => {
    const local = c({ administrations: [dose('d1', 's1', '08:00', at(8, 5))], updatedAt: at(8, 5) });
    const remote = c({ administrations: [], updatedAt: at(9) });
    const m = mergeCharts(local, remote);
    expect(m.administrations.map(a => a.id)).toEqual(['d1']);
    expect(m.totalAdministered).toBe(1);
  });

  it('unions doses from both copies, in the order given', () => {
    const m = mergeCharts(c({ administrations: [dose('d2', 's1', '20:00', at(9))] }), c({ administrations: [dose('d1', 's1', '08:00', at(8))], updatedAt: at(9, 30) }));
    expect(m.administrations.map(a => a.id)).toEqual(['d1', 'd2']);
  });

  it('the same administration on both: the later version (its own timestamp) wins', () => {
    const old = dose('d1', 's1', '08:00', at(8));
    const voided = { ...old, status: 'held', updatedAt: at(9) } as unknown as MedicationAdministration;
    expect(mergeCharts(c({ administrations: [voided], updatedAt: at(7) }), c({ administrations: [old], updatedAt: at(10) })).administrations[0].status).toBe('held');
  });

  it('unions rows; an end on either copy stays', () => {
    const ended = { ...r1, endDate: at(9) };
    const m = mergeCharts(c({ scheduledMedications: [ended], updatedAt: at(9) }), c({ scheduledMedications: [r1, r2], updatedAt: at(10) }));
    expect(m.scheduledMedications.map(r => r.id)).toEqual(['s1', 's2']);
    expect(m.scheduledMedications[0].endDate).toEqual(at(9));
  });

  it('two rows for one prescription line (charts built on two devices): one row, the doses moved onto it', () => {
    const a = { ...r1, id: 'b-row' };
    const b = { ...r1, id: 'a-row' };
    const m = mergeCharts(
      c({ scheduledMedications: [a], administrations: [dose('d1', 'b-row', '08:00', at(8))] }),
      c({ scheduledMedications: [b], administrations: [dose('d2', 'a-row', '20:00', at(9))], updatedAt: at(9) }),
    );
    expect(m.scheduledMedications.map(r => r.id)).toEqual(['a-row']);
    expect(m.administrations.map(x => x.scheduledMedicationId)).toEqual(['a-row', 'a-row']);
    // The same result whichever device merges.
    const n = mergeCharts(
      c({ scheduledMedications: [b], administrations: [dose('d2', 'a-row', '20:00', at(9))], updatedAt: at(9) }),
      c({ scheduledMedications: [a], administrations: [dose('d1', 'b-row', '08:00', at(8))] }),
    );
    expect(chartContent(n)).toBe(chartContent(m));
  });

  it('a damaged copy (rows or doses not an array) loses nothing from the other', () => {
    const good = c({ administrations: [dose('d1', 's1', '08:00', at(8))] });
    const damaged = { ...c({ updatedAt: at(11) }), scheduledMedications: null, administrations: null } as unknown as DailyMedicationChart;
    const m = mergeCharts(good, damaged);
    expect(m.scheduledMedications).toHaveLength(1);
    expect(m.administrations).toHaveLength(1);
  });

  it('plain fields come from the newer copy', () => {
    expect(mergeCharts(c({ isCompleted: false, updatedAt: at(8) }), c({ isCompleted: true, updatedAt: at(9) })).isCompleted).toBe(true);
  });
});

describe('mergeChartCopies', () => {
  it('the cloud lacked a dose: marked to push, updatedAt moved past both copies', () => {
    const local = c({ administrations: [dose('d1', 's1', '08:00', at(8, 5))], updatedAt: at(8, 5) });
    const remote = c({ administrations: [], updatedAt: at(9) });
    const m = mergeChartCopies(local, remote, at(8, 30));
    expect(m.remoteMissing).toBe(true);
    expect(m.localMissing).toBe(false);
    expect(new Date(m.chart.updatedAt).getTime()).toBeGreaterThan(at(9).getTime());
  });

  it('an echo of the same content: nothing to push, the newer updatedAt kept', () => {
    const local = c({ administrations: [dose('d1', 's1', '08:00', at(8, 5))], updatedAt: at(8, 5) });
    const m = mergeChartCopies(local, { ...local, updatedAt: at(8, 6) }, at(10));
    expect(m.remoteMissing).toBe(false);
    expect(m.localMissing).toBe(false);
    expect(m.chart.updatedAt).toEqual(at(8, 6));
  });

  it('the device lacked a dose from another device: taken, nothing to push', () => {
    const local = c({ updatedAt: at(8) });
    const remote = c({ administrations: [dose('d9', 's1', '08:00', at(8, 1))], updatedAt: at(8, 2) });
    const m = mergeChartCopies(local, remote, at(10));
    expect(m.localMissing).toBe(true);
    expect(m.remoteMissing).toBe(false);
    expect(m.chart.administrations.map(a => a.id)).toEqual(['d9']);
  });
});
