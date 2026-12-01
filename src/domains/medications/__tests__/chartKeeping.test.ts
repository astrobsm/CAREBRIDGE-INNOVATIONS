/**
 * Keeping admitted patients' charts: the slot "Give dose" records against,
 * the keeper's signature, damaged charts, and the realtime merge that stopped
 * an incomplete UPDATE event from emptying a chart on the device.
 */
import { describe, it, expect } from 'vitest';
import { chartDoses, slotToGive } from '../doses';
import { chartSignature, isDamagedChart } from '../chart';
import { mergeRealtimeUpdate } from '../../../services/realtimeMerge';
import { at, chart, daysAgo, med, NOW, row, rx } from './fixtures';
import type { MedicationAdministration } from '../../medication-chart/types';

const twice = () => chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'Apixaban', scheduledTimes: ['08:00', '20:00'] })]);

describe('Give dose: which slot', () => {
  it('the slot due now', () => {
    expect(slotToGive(chartDoses(twice(), at(7, 45)).rows[0])?.time).toBe('08:00');
  });

  it('the latest overdue slot when nothing is due (a late dose)', () => {
    expect(slotToGive(chartDoses(twice(), NOW).rows[0])?.time).toBe('08:00');
  });

  it('the next upcoming slot once the overdue one is recorded (given early)', () => {
    const c = twice();
    c.administrations = [{ id: 'a', scheduledMedicationId: 's1', scheduledTime: '08:00', status: 'given', actualTime: '08:05', createdAt: at(8, 5) }] as MedicationAdministration[];
    expect(slotToGive(chartDoses(c, NOW).rows[0])?.time).toBe('20:00');
  });

  it('nothing left today, PRN or on hold: an extra dose outside the schedule', () => {
    const c = twice();
    c.administrations = [
      { id: 'a', scheduledMedicationId: 's1', scheduledTime: '08:00', status: 'given', actualTime: '08:05', createdAt: at(8, 5) },
      { id: 'b', scheduledMedicationId: 's1', scheduledTime: '20:00', status: 'given', actualTime: '20:00', createdAt: at(20) },
    ] as MedicationAdministration[];
    expect(slotToGive(chartDoses(c, at(21)).rows[0])).toBeUndefined();
    const prn = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'Tramadol', frequency: 'as_needed', scheduledTimes: [] })]);
    expect(slotToGive(chartDoses(prn, NOW).rows[0])).toBeUndefined();
    const held = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'A', heldAt: at(7).toISOString() })]);
    expect(slotToGive(chartDoses(held, NOW).rows[0])).toBeUndefined();
  });
});

describe('the admitted-patients keeper', () => {
  const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Apixaban', frequency: '12 hourly' })]);

  it('changes when a prescription, a withdrawal or the chart rows change, and on a new day', () => {
    const base = chartSignature([p], [], 'p1', NOW);
    const withChart = chartSignature([p], [{ ...twice(), id: 'mar-p1-2026-11-30' }], 'p1', NOW);
    expect(withChart).not.toBe(base);
    const withdrawn = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Apixaban', frequency: '12 hourly', withdrawnAt: NOW.toISOString() })]);
    expect(chartSignature([withdrawn], [], 'p1', NOW)).not.toBe(base);
    const emptied = chartSignature([p], [{ ...twice(), id: 'mar-p1-2026-11-30', scheduledMedications: null as never }], 'p1', NOW);
    expect(emptied).not.toBe(withChart);
    expect(chartSignature([p], [], 'p1', at(9, 0, 1))).not.toBe(base);
    expect(chartSignature([p], [], 'p1', at(12))).toBe(base);
  });

  it('a chart without its rows or doses list is damaged', () => {
    expect(isDamagedChart(twice())).toBe(false);
    expect(isDamagedChart({ ...twice(), scheduledMedications: null as never })).toBe(true);
    expect(isDamagedChart({ ...twice(), administrations: undefined as never })).toBe(true);
  });
});

describe('realtime UPDATE merge (unchanged large JSON columns)', () => {
  it('keeps the device copy of a JSON column the event sends as null or leaves out', () => {
    const local = { id: 'c1', scheduledMedications: [{ id: 's1' }], administrations: [{ id: 'a1' }], supervisorReview: { ok: true }, totalScheduled: 2, notes: 'x' };
    const merged = mergeRealtimeUpdate(local, { id: 'c1', scheduledMedications: null, totalScheduled: 4, notes: null });
    expect(merged.scheduledMedications).toEqual([{ id: 's1' }]);
    expect(merged.administrations).toEqual([{ id: 'a1' }]);
    expect(merged.supervisorReview).toEqual({ ok: true });
    // Plain values come from the event, even when cleared.
    expect(merged.totalScheduled).toBe(4);
    expect(merged.notes).toBeNull();
  });

  it('takes the event value of a JSON column that did change', () => {
    const merged = mergeRealtimeUpdate({ id: 'c1', administrations: [{ id: 'a1' }] }, { id: 'c1', administrations: [{ id: 'a1' }, { id: 'a2' }] });
    expect(merged.administrations).toHaveLength(2);
  });

  it('does not keep a date the event cleared', () => {
    const merged = mergeRealtimeUpdate({ id: 'r', endDate: new Date() }, { id: 'r', endDate: null });
    expect(merged.endDate).toBeNull();
  });
});
