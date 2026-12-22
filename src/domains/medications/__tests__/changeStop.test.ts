/**
 * Change a medicine: a new dose typed freely or another medicine (the old line
 * stops only when the new prescription saves), stop, or mark the course
 * completed (owner, 22 Dec 2026). Fictional patient and staff.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fakeDb } from './fakeDb';
import { med, rx, NOW, daysAgo } from './fixtures';
import type { Prescription, User } from '../../../types';
import { WithdrawalError, completeLine, completedText, lineRefOfMed, withholdLines } from '../withdrawal';
import { patientLines } from '../lines';
import { MEDICINE_CHANGED, replacedReason, type DraftLine } from '../prescribe';
import { DOSE_CHANGED } from '../withdrawal';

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

import { completeMedication, savePrescription, syncDayChart } from '../service';

const DR = { id: 'dr1', role: 'consultant', name: 'Dr Test' };
const NURSE = { id: 'n1', role: 'nurse', name: 'Nurse Test' };
const r1 = () => rx('r1', daysAgo(1), [med({ id: 'm1', name: 'Amoxicillin', dosage: '500 mg', frequency: '8 hourly', duration: '7 days' }), med({ id: 'm2', name: 'Paracetamol', duration: '7 days' })]);
const line = (p: Prescription, id: string) => p.medications.find(m => m.id === id)!;

describe('completeLine (pure)', () => {
  it('a doctor marks the course completed: it leaves the current list for the history', () => {
    const p = completeLine({ prescription: r1(), lineRef: 'm1', note: ' infection settled ', by: DR, now: NOW });
    expect(line(p, 'm1')).toMatchObject({ completedAt: NOW.toISOString(), completedByName: 'Dr Test', completedNote: 'infection settled' });
    expect(line(p, 'm2').completedAt).toBeUndefined();
    const lines = patientLines([p], NOW);
    expect(lines.active.map(l => l.med.id)).toEqual(['m2']);
    expect(lines.completed.map(l => l.med.id)).toEqual(['m1']);
    expect(completedText(line(p, 'm1'))).toMatch(/^Course completed 30 Nov 2026 \(marked by Dr Test\): infection settled$/);
  });

  it('doctors only; not twice; not a withdrawn line; a completed line is not withheld', () => {
    expect(() => completeLine({ prescription: r1(), lineRef: 'm1', by: NURSE, now: NOW })).toThrow(/Only a doctor/);
    const p = completeLine({ prescription: r1(), lineRef: 'm1', by: DR, now: NOW });
    expect(() => completeLine({ prescription: p, lineRef: 'm1', by: DR, now: NOW })).toThrow(WithdrawalError);
    const w = { ...r1(), medications: r1().medications.map(m => (m.id === 'm1' ? { ...m, withdrawnAt: NOW.toISOString() } : m)) };
    expect(() => completeLine({ prescription: w, lineRef: 'm1', by: DR, now: NOW })).toThrow(/already withdrawn/);
    expect(withholdLines([p], [{ prescriptionId: 'r1', lineRef: 'm1' }], 'Blood pressure low', DR, NOW).changed).toEqual([]);
  });

  it('the reason written on a replaced line', () => {
    expect(replacedReason({ kind: 'dose' }, [{ name: 'Amoxicillin', dosage: '1 g', frequency: '12 hourly' }])).toBe(`${DOSE_CHANGED}: now Amoxicillin 1 g 12 hourly`);
    expect(replacedReason({ kind: 'switch' }, [{ name: 'Ceftriaxone', dosage: '1 g', frequency: 'daily' }])).toBe(`${MEDICINE_CHANGED}: Ceftriaxone 1 g daily`);
    expect(lineRefOfMed({ id: '', name: ' Zinc ' })).toBe('name:zinc');
  });
});

describe('change dose / medicine and complete (device database)', () => {
  const doctor = { id: 'dr1', firstName: 'Dr', lastName: 'Test', role: 'consultant', hospitalId: 'h1' } as unknown as User;
  const draft = (over: Partial<DraftLine>): DraftLine => ({ id: 'new1', category: '', name: 'Amoxicillin', dosage: '1 g', frequency: '12 hourly', route: 'oral', duration: '5 days', quantity: 10, instructions: '', ...over } as DraftLine);
  const base = { patientId: 'p1', hospitalId: 'h1', flags: [], reasons: {} };
  afterEach(() => { vi.useRealTimers(); });
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
    h.db = fakeDb(['prescriptions', 'medicationCharts', 'admissions', 'users']);
    h.synced = [];
    await h.db.admissions.put({ id: 'a1', patientId: 'p1', status: 'active', hospitalId: 'h1' });
    await h.db.prescriptions.put(r1() as never);
  });

  it('a free-typed new dose: the new prescription saves and the old line stops with it', async () => {
    const saved = await savePrescription({ ...base, drafts: [draft({})], replaces: { name: 'Amoxicillin', text: 'Amoxicillin 500 mg 8 hourly', kind: 'dose', prescriptionId: 'r1', lineRef: 'm1' } }, doctor);
    expect(saved.notes).toContain(`${DOSE_CHANGED}: replaces Amoxicillin 500 mg 8 hourly.`);
    const old = (await h.db.prescriptions.get('r1')) as unknown as Prescription;
    expect(line(old, 'm1')).toMatchObject({ withdrawnReason: `${DOSE_CHANGED}: now Amoxicillin 1 g 12 hourly`, withdrawnByName: 'Dr Test' });
    expect(line(old, 'm2').withdrawnAt).toBeUndefined();
    expect(h.synced).toEqual([saved.id, 'r1']);
    const lines = patientLines([old, saved], NOW);
    expect(lines.active.map(l => `${l.med.name} ${l.med.dosage}`).sort()).toEqual(['Amoxicillin 1 g', 'Paracetamol 1g']);
  });

  it('another medicine: the old line stops "changed to"', async () => {
    await savePrescription({ ...base, drafts: [draft({ name: 'Ceftriaxone', frequency: 'daily', route: 'iv' as never })], replaces: { name: 'Amoxicillin', text: 'Amoxicillin 500 mg', kind: 'switch', prescriptionId: 'r1', lineRef: 'm1' } }, doctor);
    const old = (await h.db.prescriptions.get('r1')) as unknown as Prescription;
    expect(line(old, 'm1').withdrawnReason).toBe(`${MEDICINE_CHANGED}: Ceftriaxone 1 g daily`);
  });

  it('a line that can no longer be changed stops the save: nothing is written', async () => {
    const w = { ...r1(), medications: r1().medications.map(m => (m.id === 'm1' ? { ...m, withdrawnAt: daysAgo(0.5).toISOString() } : m)) };
    await h.db.prescriptions.put(w as never);
    await expect(savePrescription({ ...base, drafts: [draft({})], replaces: { name: 'Amoxicillin', text: 'x', kind: 'dose', prescriptionId: 'r1', lineRef: 'm1' } }, doctor)).rejects.toThrow(/already withdrawn/);
    expect([...h.db.prescriptions.rows.keys()]).toEqual(['r1']);
    expect(h.synced).toEqual([]);
  });

  it('never changes another patient\'s medicine', async () => {
    await h.db.prescriptions.put({ ...r1(), id: 'rx-other', patientId: 'p2' } as never);
    await expect(savePrescription({ ...base, drafts: [draft({})], replaces: { name: 'Amoxicillin', text: 'x', kind: 'dose', prescriptionId: 'rx-other', lineRef: 'm1' } }, doctor)).rejects.toThrow(/another patient/);
  });

  it('mark completed: saved, synced, and off today\'s chart', async () => {
    await syncDayChart('p1', doctor, { now: NOW });
    await completeMedication('r1', 'm1', 'infection settled', doctor);
    expect(h.synced).toEqual(['r1']);
    const p = (await h.db.prescriptions.get('r1')) as unknown as Prescription;
    expect(line(p, 'm1').completedNote).toBe('infection settled');
    const chart = [...h.db.medicationCharts.rows.values()][0] as unknown as { scheduledMedications: Array<{ medicationId?: string; endDate?: unknown; specialInstructions?: string }> };
    const row = chart.scheduledMedications.find(r => r.medicationId === 'm1');
    expect(row?.endDate).toBeTruthy();
    expect(row?.specialInstructions ?? '').toMatch(/course completed/);
    expect(chart.scheduledMedications.find(r => r.medicationId === 'm2')?.endDate).toBeFalsy();
  });
});
