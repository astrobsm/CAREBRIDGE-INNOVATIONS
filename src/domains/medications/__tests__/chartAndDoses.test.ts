/**
 * Chart reconciliation (chart.ts), dose slots (doses.ts), recording a dose
 * (administer.ts) and the Today tasks (tasks.ts).
 */
import { describe, it, expect } from 'vitest';
import { patientLines } from '../lines';
import { chartIdFor, pickDayChart, reconcileChart } from '../chart';
import { chartDoses, slotStatus } from '../doses';
import { buildDose, canAdminister, doseProblems } from '../administer';
import { medicationOverdueTasks, medicationReviewTasks } from '../tasks';
import { at, chart, daysAgo, ids, med, NOW, row, rx } from './fixtures';
import type { MedicationAdministration } from '../../medication-chart/types';

const ctx = (now = NOW) => ({ patientId: 'p1', hospitalId: 'h1', admissionId: 'a1', day: now, now, newId: ids() });

describe('reconcileChart', () => {
  it('makes a new chart with the deterministic id and every active line', () => {
    const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone', route: 'intravenous', frequency: '12 hourly' })]);
    const { chart: c, changed, added } = reconcileChart(null, patientLines([p], NOW).all, ctx());
    expect(changed).toBe(true);
    expect(c.id).toBe(chartIdFor('p1', NOW));
    expect(c.id).toBe('mar-p1-2026-11-30');
    expect(added).toHaveLength(1);
    expect(c.scheduledMedications[0]).toMatchObject({ prescriptionId: 'r1', medicationId: 'm1', route: 'iv', frequency: 'twice_daily', scheduledTimes: ['08:00', '20:00'] });
    expect(c.totalScheduled).toBe(2);
  });

  it('adds a medicine prescribed later in the day to the existing chart', () => {
    const early = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Paracetamol', frequency: 'tds' })]);
    const first = reconcileChart(null, patientLines([early], at(7)).all, ctx(at(7))).chart;
    const late = rx('r2', at(15), [med({ id: 'm1', name: 'Metronidazole', frequency: '8 hourly' })]);
    const { chart: c, added } = reconcileChart(first, patientLines([early, late], at(15, 5)).all, ctx(at(15, 5)));
    expect(added.map(r => r.medicationName)).toEqual(['Metronidazole']);
    expect(c.id).toBe(first.id);
    // Slots before it was prescribed are not slots.
    const d = chartDoses(c, at(15, 5));
    const metro = d.rows.find(r => r.row.medicationName === 'Metronidazole')!;
    expect(metro.slots.map(s => s.time)).toEqual(['20:00']);
  });

  it('ends (never deletes) the row of a withdrawn line and keeps its administrations', () => {
    const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone', withdrawnAt: at(9).toISOString(), withdrawnReason: 'Rash' })]);
    const admin = { id: 'ad1', chartId: 'c-old', scheduledMedicationId: 's1', medicationName: 'Ceftriaxone', dosage: '1g', route: 'iv', scheduledTime: '08:00', actualTime: '08:05', status: 'given', administeredBy: 'n1', administeredByName: 'N', createdAt: at(8, 5) } as MedicationAdministration;
    const old = chart([row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Ceftriaxone' })], { administrations: [admin] });
    const { chart: c, ended, changed } = reconcileChart(old, patientLines([p], NOW).all, ctx());
    expect(changed).toBe(true);
    expect(ended).toHaveLength(1);
    expect(c.scheduledMedications).toHaveLength(1);
    expect(new Date(c.scheduledMedications[0].endDate!).getTime()).toBe(at(9).getTime());
    expect(c.scheduledMedications[0].specialInstructions).toMatch(/withdrawn \(Rash\)/);
    expect(c.administrations).toHaveLength(1);
    // The 08:00 dose stays given; the 20:00 dose is no longer due.
    const d = chartDoses(c, NOW);
    expect(d.rows[0].slots.map(s => `${s.time}:${s.status}`)).toEqual(['08:00:given']);
    expect(c.totalAdministered).toBe(1);
  });

  it('matches a legacy row (no medicationId) by prescription and name, and gives it the id', () => {
    const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Paracetamol' })]);
    const old = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'Paracetamol' })]);
    const { chart: c, added } = reconcileChart(old, patientLines([p], NOW).all, ctx());
    expect(added).toHaveLength(0);
    expect(c.scheduledMedications).toHaveLength(1);
    expect(c.scheduledMedications[0].medicationId).toBe('m1');
  });

  it('leaves a row it does not own alone, and reports no change when nothing changed', () => {
    const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Paracetamol' })]);
    const first = reconcileChart(null, patientLines([p], NOW).all, ctx()).chart;
    const withForeign = { ...first, scheduledMedications: [...first.scheduledMedications, row({ id: 'x', prescriptionId: 'gone', medicationName: 'Enoxaparin', scheduledTimes: [] })] };
    const again = reconcileChart(withForeign, patientLines([p], NOW).all, ctx());
    expect(again.changed).toBe(false);
    expect(again.chart.scheduledMedications).toHaveLength(2);
  });

  it('moves a continued medicine onto the MDT harmonised prescription, keeping today\'s doses', () => {
    const oldRx = rx('r1', daysAgo(2), [med({ id: 'm1', name: 'Paracetamol', dosage: '1g', frequency: 'bd' })], { supersededAt: at(9).toISOString(), supersededBy: 'r2' });
    const newRx = rx('r2', at(9), [med({ id: 'n1', name: 'Paracetamol', dosage: '1g', frequency: 'bd' })]);
    const old = chart([row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Paracetamol' })]);
    const { chart: c, added, ended } = reconcileChart(old, patientLines([oldRx, newRx], NOW).all, ctx());
    expect(added).toHaveLength(0);
    expect(ended).toHaveLength(0);
    expect(c.scheduledMedications[0]).toMatchObject({ id: 's1', prescriptionId: 'r2', medicationId: 'n1' });
  });

  it('charts a stat dose only on its day and a weekly medicine only on its weekday', () => {
    const stat = rx('r1', at(9, 30), [med({ id: 'm1', name: 'Tetanus toxoid', frequency: 'stat', duration: '' })]);
    const c = reconcileChart(null, patientLines([stat], NOW).all, ctx()).chart;
    expect(c.scheduledMedications[0].scheduledTimes).toEqual(['09:30']);
    const weekly = rx('r2', daysAgo(3), [med({ id: 'm1', name: 'Methotrexate', frequency: 'weekly', duration: '4 weeks' })]);
    expect(reconcileChart(null, patientLines([weekly], NOW).all, ctx()).chart.scheduledMedications).toHaveLength(0);
    const weekly7 = rx('r3', daysAgo(7), [med({ id: 'm1', name: 'Methotrexate', frequency: 'weekly', duration: '4 weeks' })]);
    expect(reconcileChart(null, patientLines([weekly7], NOW).all, ctx()).chart.scheduledMedications).toHaveLength(1);
  });

  it('copies a hold onto the row, and clears it when resumed', () => {
    const held = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Amoxicillin', heldAt: at(8).toISOString() })]);
    const c = reconcileChart(null, patientLines([held], NOW).all, ctx()).chart;
    expect(c.scheduledMedications[0].heldAt).toBe(at(8).toISOString());
    const resumed = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Amoxicillin' })]);
    const r = reconcileChart(c, patientLines([resumed], NOW).all, ctx());
    expect(r.changed).toBe(true);
    expect(r.chart.scheduledMedications[0].heldAt).toBeUndefined();
  });

  it('picks the deterministic chart, else the one with most administrations', () => {
    const a = chart([], { id: 'x1' });
    const b = chart([], { id: 'x2', administrations: [{ id: 'q' } as MedicationAdministration] });
    expect(pickDayChart([a, b], 'p1', NOW)!.id).toBe('x2');
    expect(pickDayChart([a, b, chart([], { id: 'mar-p1-2026-11-30' })], 'p1', NOW)!.id).toBe('mar-p1-2026-11-30');
    expect(pickDayChart([a], 'p1', daysAgo(1))).toBeNull();
  });
});

describe('dose slots', () => {
  it('due from 30 minutes before to 60 after; overdue after; upcoming before', () => {
    expect(slotStatus(at(10), at(9, 29))).toBe('upcoming');
    expect(slotStatus(at(10), at(9, 30))).toBe('due');
    expect(slotStatus(at(10), at(11))).toBe('due');
    expect(slotStatus(at(10), at(11, 1))).toBe('overdue');
  });

  it('records: given (and self-administered) and not given', () => {
    const c = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'A', scheduledTimes: ['06:00', '08:00', '12:00', '00:00'] })], {
      administrations: [
        { id: 'a', scheduledMedicationId: 's1', scheduledTime: '06:00', status: 'self_administered', actualTime: '06:00', createdAt: at(6) },
        { id: 'b', scheduledMedicationId: 's1', scheduledTime: '08:00', status: 'refused', actualTime: '08:10', createdAt: at(8, 10) },
      ] as MedicationAdministration[],
    });
    const d = chartDoses(c, NOW);
    expect(d.rows[0].slots.map(s => `${s.time}:${s.status}`)).toEqual(['06:00:given', '08:00:not_given', '12:00:upcoming', '00:00:upcoming']);
    // 00:00 is midnight at the end of the day.
    expect(d.rows[0].slots[3].at.getDate()).toBe(1);
  });

  it('when needed (PRN): no slots, never overdue, last dose shown', () => {
    const c = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'Tramadol', frequency: 'as_needed', scheduledTimes: [] })], {
      administrations: [{ id: 'a', scheduledMedicationId: 's1', scheduledTime: '07:10', actualTime: '07:10', status: 'given', unscheduled: true, createdAt: at(7, 10) }] as MedicationAdministration[],
    });
    const d = chartDoses(c, NOW);
    expect(d.rows[0].prn).toBe(true);
    expect(d.rows[0].slots).toHaveLength(0);
    expect(d.rows[0].lastGiven?.actualTime).toBe('07:10');
    expect(d.overdue).toHaveLength(0);
  });

  it('a held row is never overdue', () => {
    const c = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'A', scheduledTimes: ['08:00', '14:00'], heldAt: at(7, 50).toISOString() })]);
    const d = chartDoses(c, at(16));
    expect(d.overdue).toHaveLength(0);
    expect(d.rows[0].slots.map(s => s.status)).toEqual(['held', 'held']);
  });
});

describe('recording a dose', () => {
  const c = chart([row({ id: 's1', prescriptionId: 'r1', medicationName: 'A' })]);
  const r = c.scheduledMedications[0];
  it('nurses and doctors record doses', () => {
    expect(canAdminister({ id: 'n', role: 'nurse' })).toBe(true);
    expect(canAdminister({ id: 'd', role: 'consultant' })).toBe(true);
    expect(canAdminister({ id: 'd', role: 'house_officer' })).toBe(true);
    expect(canAdminister({ id: 'a', role: 'accountant' })).toBe(false);
  });
  it('requires the screen answer, a reason when not given, and refuses "given" for anaphylaxis', () => {
    expect(doseProblems({ row: r, actualTime: '08:00', status: 'given', screen: null })).toContain('Ask the patient about side effects first: tick what they report, or None of these');
    expect(doseProblems({ row: r, actualTime: '08:00', status: 'withheld', reasonNotGiven: '' })[0]).toMatch(/reason/);
    expect(doseProblems({ row: r, actualTime: '08:00', status: 'given', screen: { askedAt: '', positives: ['Wheeze'], none: false, classification: 'anaphylaxis', decision: 'give' } }).join()).toMatch(/anaphylaxis/);
    expect(doseProblems({ row: r, actualTime: '08:00', status: 'given', screen: { askedAt: '', positives: ['Rash'], none: false, classification: 'serious', decision: 'give', overrideReason: 'short' } }).join()).toMatch(/at least 10/);
  });
  it('builds the administration with the screen, recomputes totals, and tracks a doctor\'s override', () => {
    const { chart: next, administration } = buildDose(c, {
      row: r, scheduledTime: '08:00', actualTime: '08:05', status: 'given',
      screen: { askedAt: 'x', positives: ['Rash'], none: false, classification: 'serious', decision: 'give', overrideReason: 'Benefit outweighs a mild rash, discussed' },
    }, { id: 'dr1', name: 'Dr Okafor', role: 'consultant' }, () => 'ad1', NOW);
    expect(administration.reactionScreen?.positives).toEqual(['Rash']);
    expect(administration.safetyOverride).toMatchObject({ kind: 'reaction', byId: 'dr1', byName: 'Dr Okafor', byRole: 'consultant', reason: 'Benefit outweighs a mild rash, discussed' });
    expect(next.totalAdministered).toBe(1);
    expect(next.totalScheduled).toBe(2);
    expect(next.complianceRate).toBe(50);
  });
});

describe('Today: medication tasks', () => {
  const admissions = [{ id: 'a1', patientId: 'p1', status: 'active', wardName: 'Ward A', bedNumber: '3', hospitalId: 'h1' }, { id: 'a2', patientId: 'p2', status: 'discharged', wardName: '', bedNumber: '', hospitalId: 'h1' }] as never[];
  it('one task per admitted patient with overdue doses, linking to the Medications tab', () => {
    const prescriptions = [
      rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone', frequency: 'bd' }), med({ id: 'm2', name: 'Paracetamol', frequency: 'tds' })]),
      { ...rx('r2', daysAgo(1), [med({ id: 'm1', name: 'Zinc', frequency: 'od' })]), patientId: 'p2' },
    ];
    const tasks = medicationOverdueTasks({ admissions, prescriptions, charts: [], now: NOW, today: '2026-11-30' });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ source: 'medication_overdue', patientId: 'p1', href: '/patients/p1?tab=medications', overdue: true });
    expect(tasks[0].title).toBe('2 doses overdue: Ceftriaxone 08:00, Paracetamol 08:00');
    expect(tasks[0].why).toBe('Medication chart · Ward A · Bed 3');
  });
  it('no task when the doses are recorded or the line is on hold', () => {
    const held = [rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone', frequency: 'bd', heldAt: at(7).toISOString() })])];
    expect(medicationOverdueTasks({ admissions, prescriptions: held, charts: [], now: NOW, today: '2026-11-30' })).toHaveLength(0);
  });
  it('review tasks for held lines (urgent ones overdue), none once withdrawn', () => {
    const p = [rx('r1', daysAgo(1), [
      med({ id: 'm1', name: 'Amoxicillin', heldAt: at(8).toISOString(), heldKind: 'stop_requested', heldUrgent: true, heldReason: 'Stopped for reaction: Rash', heldByName: 'Nurse Ada', heldAdvice: 'remedy Cetirizine 10mg' }),
      med({ id: 'm2', name: 'Ibuprofen', heldAt: at(8).toISOString(), withdrawnAt: at(9).toISOString() }),
    ])];
    const t = medicationReviewTasks(p);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ source: 'medication_review', overdue: true, href: '/patients/p1?tab=medications' });
    expect(t[0].title).toMatch(/^URGENT: Confirm stop and an alternative: Amoxicillin/);
    expect(t[0].why).toMatch(/Cetirizine/);
  });
});
