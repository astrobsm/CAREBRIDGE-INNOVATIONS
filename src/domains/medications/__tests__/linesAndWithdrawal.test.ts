/**
 * Active-line rules (lines.ts), withdrawal and hold (withdrawal.ts), and the
 * MDT current medicines ignoring withdrawn lines (mdt/currentMeds.ts).
 */
import { describe, it, expect } from 'vitest';
import { patientLines, lineOf } from '../lines';
import { holdLine, isHeld, resumeLine, statusFromLines, withdrawLine, WithdrawalError, dispensableLines } from '../withdrawal';
import { gatherCurrentMedications, prescriptionIsCurrent } from '../../mdt/currentMeds';
import { chart, daysAgo, DOCTOR, med, NOW, NURSE, row, rx } from './fixtures';

describe('active lines', () => {
  it('a line is active while its course runs, then completed', () => {
    const p = rx('r1', daysAgo(2), [med({ id: 'm1', name: 'Ceftriaxone', duration: '5 days' }), med({ id: 'm2', name: 'Metronidazole', duration: '1 day' })]);
    const l = patientLines([p], NOW);
    expect(l.active.map(x => x.med.name)).toEqual(['Ceftriaxone']);
    expect(l.active[0].daysLeft).toBe(3);
    expect(l.completed.map(x => x.med.name)).toEqual(['Metronidazole']);
  });

  it('an unreadable duration keeps the line active for 30 days; a stat dose for one day', () => {
    const p = rx('r1', daysAgo(20), [med({ id: 'm1', name: 'Zinc', duration: 'as directed' })]);
    expect(lineOf(p, p.medications[0], NOW).state).toBe('active');
    expect(lineOf(p, p.medications[0], NOW).courseAssumed).toBe(true);
    const old = rx('r2', daysAgo(31), [med({ id: 'm1', name: 'Zinc', duration: '' })]);
    expect(lineOf(old, old.medications[0], NOW).state).toBe('completed');
    const stat = rx('r3', daysAgo(1.5), [med({ id: 'm1', name: 'Tetanus toxoid', frequency: 'stat', duration: '' })]);
    expect(lineOf(stat, stat.medications[0], NOW).state).toBe('completed');
  });

  it('withdrawn, superseded and cancelled lines are not active', () => {
    const l = patientLines([
      rx('r1', daysAgo(1), [med({ id: 'm1', name: 'A', withdrawnAt: daysAgo(0.5).toISOString() })]),
      rx('r2', daysAgo(1), [med({ id: 'm1', name: 'B' })], { supersededAt: daysAgo(0.2).toISOString(), supersededBy: 'r9' }),
      rx('r3', daysAgo(1), [med({ id: 'm1', name: 'C' })], { status: 'cancelled' }),
    ], NOW);
    expect(l.active).toHaveLength(0);
    expect(l.withdrawn.map(x => x.med.name)).toEqual(['A']);
    expect(l.stopped.map(x => x.med.name).sort()).toEqual(['B', 'C']);
  });

  it('a held line is still active (until a doctor withdraws it) and marked held', () => {
    const l = patientLines([rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Amoxicillin', heldAt: NOW.toISOString() })])], NOW);
    expect(l.active).toHaveLength(1);
    expect(l.active[0].held).toBe(true);
  });
});

describe('withdrawal', () => {
  const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone' }), med({ id: 'm2', name: 'Paracetamol' })]);

  it('only a doctor withdraws, and always with a reason', () => {
    expect(() => withdrawLine({ prescription: p, lineRef: 'm1', reason: 'rash', by: NURSE, now: NOW })).toThrow(WithdrawalError);
    expect(() => withdrawLine({ prescription: p, lineRef: 'm1', reason: '  ', by: DOCTOR, now: NOW })).toThrow(/reason/);
  });

  it('keeps the line with who, when and why; the prescription stays pending while a line is left', () => {
    const next = withdrawLine({ prescription: p, lineRef: 'm1', reason: 'Rash', by: DOCTOR, now: NOW });
    const m = next.medications.find(x => x.id === 'm1')!;
    expect(m.withdrawnAt).toBe(NOW.toISOString());
    expect(m.withdrawnBy).toBe('dr1');
    expect(m.withdrawnByName).toBe('Dr Okafor');
    expect(m.withdrawnReason).toBe('Rash');
    expect(next.status).toBe('pending');
    expect(dispensableLines(next).map(x => x.id)).toEqual(['m2']);
    expect(() => withdrawLine({ prescription: next, lineRef: 'm1', reason: 'again', by: DOCTOR, now: NOW })).toThrow(/already/);
  });

  it('cancels the prescription when every line is withdrawn and none was dispensed', () => {
    const a = withdrawLine({ prescription: p, lineRef: 'm1', reason: 'x', by: DOCTOR, now: NOW });
    const b = withdrawLine({ prescription: a, lineRef: 'm2', reason: 'y', by: DOCTOR, now: NOW });
    expect(b.status).toBe('cancelled');
  });

  it('a dispensed prescription stays dispensed; an undispensed line withdrawn no longer holds it partial', () => {
    const d = rx('r2', daysAgo(1), [med({ id: 'm1', name: 'A', isDispensed: true }), med({ id: 'm2', name: 'B' })], { status: 'partially_dispensed' });
    const next = withdrawLine({ prescription: d, lineRef: 'm2', reason: 'not needed', by: DOCTOR, now: NOW });
    expect(next.status).toBe('dispensed');
    const all = withdrawLine({ prescription: next, lineRef: 'm1', reason: 'stop', by: DOCTOR, now: NOW });
    expect(all.status).toBe('dispensed');
    expect(statusFromLines({ ...d, medications: [] })).toBe('pending');
  });

  it('refuses a superseded or cancelled prescription', () => {
    expect(() => withdrawLine({ prescription: { ...p, supersededAt: NOW.toISOString() }, lineRef: 'm1', reason: 'x', by: DOCTOR, now: NOW })).toThrow(/MDT/);
    expect(() => withdrawLine({ prescription: { ...p, status: 'cancelled' }, lineRef: 'm1', reason: 'x', by: DOCTOR, now: NOW })).toThrow(/cancelled/);
  });

  it('a nurse may hold a line; only a doctor resumes it', () => {
    const held = holdLine({ prescription: p, lineRef: 'm1', kind: 'stop_requested', reason: 'Stopped for reaction: rash', urgent: true, advice: 'cetirizine', by: NURSE, now: NOW });
    const m = held.medications[0];
    expect(isHeld(m)).toBe(true);
    expect(m.heldKind).toBe('stop_requested');
    expect(m.heldUrgent).toBe(true);
    expect(m.heldByName).toBe('Nurse Ada');
    expect(() => resumeLine({ prescription: held, lineRef: 'm1', by: NURSE, now: NOW })).toThrow(/doctor/);
    const resumed = resumeLine({ prescription: held, lineRef: 'm1', by: DOCTOR, now: NOW });
    expect(isHeld(resumed.medications[0])).toBe(false);
    expect(resumed.medications[0].resumedByName).toBe('Dr Okafor');
  });
});

describe('MDT current medicines ignore withdrawn lines', () => {
  it('a withdrawn line is not current, from the prescription or from an unreconciled chart row', () => {
    const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Ceftriaxone', withdrawnAt: daysAgo(0.1).toISOString() }), med({ id: 'm2', name: 'Paracetamol' })]);
    const c = chart([row({ id: 's1', prescriptionId: 'r1', medicationId: 'm1', medicationName: 'Ceftriaxone' }), row({ id: 's2', prescriptionId: 'r1', medicationName: 'Ceftriaxone' })]);
    const cur = gatherCurrentMedications({ prescriptions: [p], charts: [c], now: NOW });
    expect(cur.map(m => m.drug)).toEqual(['Paracetamol']);
  });

  it('a prescription whose every line is withdrawn is not current', () => {
    const p = rx('r1', daysAgo(1), [med({ id: 'm1', name: 'A', withdrawnAt: NOW.toISOString() })]);
    expect(prescriptionIsCurrent(p, NOW)).toBe(false);
  });
});
