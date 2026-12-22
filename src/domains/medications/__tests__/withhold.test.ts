/**
 * Withhold several medicines at once with one reason (owner, 22 Dec 2026).
 * Fictional patient and staff.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeDb } from './fakeDb';
import { med, rx, NOW, daysAgo } from './fixtures';
import type { Prescription, User } from '../../../types';
import { WITHHOLD_REASONS, WithdrawalError, heldBadge, heldText, isHeld, resumeLine, withholdLines } from '../withdrawal';
import { medicationReviewTasks } from '../tasks';

const h = vi.hoisted(() => ({ db: null as unknown as ReturnType<typeof import('./fakeDb').fakeDb>, synced: [] as string[] }));
vi.mock('../../../database', () => ({ get db() { return h.db; } }));
vi.mock('../../../services/cloudSyncService', () => ({
  pushMedicationChart: vi.fn(async () => undefined), refreshRecordFromCloud: vi.fn(async () => null),
  syncRecord: vi.fn(async (_t: string, r: { id: string }) => { h.synced.push(r.id); }),
}));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));
vi.mock('../../../services/staffEarningsService', () => ({ recordMedicationEntryEarning: vi.fn(async () => undefined) }));
vi.mock('../../riskScores/service', () => ({ recordAdverseEvent: vi.fn(async () => undefined) }));
vi.mock('../../clinical/services/clerkingService', () => ({ actorOf: (u: User) => ({ id: u.id, name: `${u.firstName} ${u.lastName}`, role: u.role }) }));

import { withholdMedications } from '../service';

const DR = { id: 'dr1', role: 'consultant', name: 'Dr Test' };
const r1 = () => rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Lisinopril' }), med({ id: 'm2', name: 'Metformin' })]);
const r2 = () => rx('r2', daysAgo(1), [med({ id: 'm3', name: 'Enoxaparin' })]);
const line = (p: Prescription, id: string) => p.medications.find(m => m.id === id)!;

describe('withholdLines (pure)', () => {
  it('withholds the ticked lines across prescriptions, with one reason', () => {
    const { changed, names } = withholdLines([r1(), r2()], [{ prescriptionId: 'r1', lineRef: 'm1' }, { prescriptionId: 'r2', lineRef: 'm3' }], ' Nil by mouth (before surgery or a procedure) ', DR, NOW);
    expect(names).toEqual(['Lisinopril', 'Enoxaparin']);
    expect(changed.map(p => p.id)).toEqual(['r1', 'r2']);
    const m1 = line(changed[0], 'm1');
    expect(m1).toMatchObject({ heldKind: 'withheld', heldReason: 'Nil by mouth (before surgery or a procedure)', heldByName: 'Dr Test', heldAt: NOW.toISOString(), heldUrgent: false });
    expect(isHeld(line(changed[0], 'm2'))).toBe(false);
    expect(heldBadge(m1)).toBe('Withheld');
    expect(heldText(m1)).toMatch(/^Withheld \d+ \w+ \d\d:\d\d: Nil by mouth \(before surgery or a procedure\) \(Dr Test\)$/);
  });

  it('needs a reason and a tick; leaves a line already on hold as it was', () => {
    expect(() => withholdLines([r1()], [{ prescriptionId: 'r1', lineRef: 'm1' }], '  ', DR, NOW)).toThrow(WithdrawalError);
    expect(() => withholdLines([r1()], [], 'Blood pressure low', DR, NOW)).toThrow(WithdrawalError);
    const held = withholdLines([r1()], [{ prescriptionId: 'r1', lineRef: 'm1' }], 'Blood pressure low', DR, NOW).changed[0];
    const again = withholdLines([held], [{ prescriptionId: 'r1', lineRef: 'm1' }], 'Other', DR, new Date(NOW.getTime() + 60_000));
    expect(again).toEqual({ changed: [], names: [] });
  });

  it('no senior-review task for a medicine withheld on purpose; a doctor resumes it', () => {
    const p = withholdLines([r1()], [{ prescriptionId: 'r1', lineRef: 'm1' }], 'Blood sugar low', DR, NOW).changed[0];
    expect(medicationReviewTasks([p])).toEqual([]);
    const back = resumeLine({ prescription: p, lineRef: 'm1', by: DR, now: NOW });
    expect(isHeld(line(back, 'm1'))).toBe(false);
    expect(() => resumeLine({ prescription: p, lineRef: 'm1', by: { id: 'n1', role: 'nurse', name: 'Nurse' }, now: NOW })).toThrow(/Only a doctor/);
  });

  it('offers the common reasons', () => {
    expect(WITHHOLD_REASONS).toContain('Nil by mouth (before surgery or a procedure)');
    expect(WITHHOLD_REASONS.length).toBeGreaterThanOrEqual(6);
  });
});

describe('withholdMedications (device database)', () => {
  const nurse = { id: 'n1', firstName: 'Ada', lastName: 'Test', role: 'nurse', hospitalId: 'h1' } as unknown as User;
  const clerk = { id: 'c1', firstName: 'Front', lastName: 'Desk', role: 'receptionist', hospitalId: 'h1' } as unknown as User;
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    h.db = fakeDb(['prescriptions', 'medicationCharts', 'admissions', 'users']);
    h.synced = [];
    await h.db.admissions.put({ id: 'a1', patientId: 'p1', status: 'active', hospitalId: 'h1' });
    await h.db.prescriptions.put(r1() as never);
    await h.db.prescriptions.put(r2() as never);
  });

  it('saves, syncs and takes the doses off today\'s chart', async () => {
    const names = await withholdMedications('p1', [{ prescriptionId: 'r1', lineRef: 'm2' }], 'Vomiting / cannot take by mouth', nurse);
    expect(names).toEqual(['Metformin']);
    expect(h.synced).toEqual(['r1']);
    const saved = (await h.db.prescriptions.get('r1')) as unknown as Prescription;
    expect(line(saved, 'm2')).toMatchObject({ heldKind: 'withheld', heldByName: 'Ada Test' });
    const chart = [...h.db.medicationCharts.rows.values()][0] as unknown as { scheduledMedications: Array<{ medicationId?: string; heldAt?: string }> };
    expect(chart.scheduledMedications.find(r => r.medicationId === 'm2')?.heldAt).toBeTruthy();
    expect(chart.scheduledMedications.find(r => r.medicationId === 'm1')?.heldAt).toBeUndefined();
  });

  it('only nurses and doctors', async () => {
    await expect(withholdMedications('p1', [{ prescriptionId: 'r1', lineRef: 'm2' }], 'Patient declined', clerk)).rejects.toThrow(/nurses and doctors/);
  });

  it('never touches another patient\'s prescription', async () => {
    await h.db.prescriptions.put({ ...r2(), id: 'rx-other', patientId: 'p2' } as never);
    expect(await withholdMedications('p1', [{ prescriptionId: 'rx-other', lineRef: 'm3' }], 'Patient declined', nurse)).toEqual([]);
  });
});
