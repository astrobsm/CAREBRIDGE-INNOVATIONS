import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store, table, synced } = vi.hoisted(() => {
  const store = { clinicalProblems: new Map<string, any>(), clinicalPlanItems: new Map<string, any>(), problemProgress: new Map<string, any>() };
  const table = (m: Map<string, any>) => ({
    get: async (id: string) => m.get(id),
    put: async (r: any) => { m.set(r.id, structuredClone(r)); return r.id; },
    where: (key: string) => ({ equals: (v: string) => ({ toArray: async () => [...m.values()].filter(x => x[key] === v) }) }),
  });
  return { store, table, synced: [] as Array<[string, any]> };
});
vi.mock('../../../database', () => ({
  db: {
    clinicalProblems: table(store.clinicalProblems), clinicalPlanItems: table(store.clinicalPlanItems), problemProgress: table(store.problemProgress),
    transaction: async (_mode: string, ...rest: any[]) => (rest[rest.length - 1] as () => Promise<unknown>)(),
  },
}));
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn(async (t: string, r: any) => { synced.push([t, r]); }) }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));

import { addProgressEntry, assignPlanItem, listProgressForProblem } from '../services/problemProgressService';

const user = { id: 'u1', firstName: 'Kene', lastName: 'Eze', role: 'plastic_surgeon', hospitalId: 'h1' } as any;
const T0 = '2026-11-01T09:00:00.000Z';

beforeEach(() => {
  for (const m of Object.values(store)) m.clear();
  synced.length = 0;
  store.clinicalProblems.set('p1', { id: 'p1', patientId: 'P1', hospitalId: 'h1', encounterId: 'E1', suggestionId: 'dx', label: 'Burn wound', reasons: [], dangerous: false, status: 'active', lastReview: null, createdAt: T0, updatedAt: T0 });
  store.clinicalPlanItems.set('i1', { id: 'i1', patientId: 'P1', encounterId: 'E1', suggestionId: 'inv', kind: 'investigation', text: 'FBC', status: 'pending', createdAt: T0, updatedAt: T0 });
});

describe('problemProgressService', () => {
  it('an entry with a status moves the problem and becomes its last review; both sync', async () => {
    const { entry, problem } = await addProgressEntry({ patientId: 'P1', problemId: 'p1', at: '2026-11-20T08:00:00.000Z', kind: 'response', response: 'resolved', status: 'resolved', note: 'Healed' }, user);
    expect(entry).toMatchObject({ authorId: 'u1', authorName: 'Kene Eze', authorRole: 'plastic_surgeon', hospitalId: 'h1' });
    expect(problem).toMatchObject({ status: 'resolved', lastReview: { status: 'resolved', note: 'Healed', at: '2026-11-20T08:00:00.000Z' } });
    expect(store.clinicalProblems.get('p1').status).toBe('resolved');
    expect(synced.map(([t]) => t)).toEqual(['problemProgress', 'clinicalProblems']);
    expect(await listProgressForProblem('p1')).toHaveLength(1);
  });

  it('a general note needs no problem and changes nothing else', async () => {
    const { problem } = await addProgressEntry({ patientId: 'P1', at: T0, kind: 'note', note: 'Reviewed with family' }, user);
    expect(problem).toBeNull();
    expect(store.clinicalProblems.get('p1').status).toBe('active');
  });

  it('refuses an entry that records nothing, or a problem of another patient', async () => {
    await expect(addProgressEntry({ patientId: 'P1', at: T0, kind: 'note' }, user)).rejects.toThrow(/Write the note/);
    await expect(addProgressEntry({ patientId: 'P2', problemId: 'p1', at: T0, kind: 'note', note: 'x' }, user)).rejects.toThrow(/Problem not found/);
    expect(store.problemProgress.size).toBe(0);
  });

  it('re-assigns a plan item to a problem, or unlinks it', async () => {
    expect((await assignPlanItem('i1', 'p1', user)).problemId).toBe('p1');
    expect((await assignPlanItem('i1', null, user)).problemId).toBeNull();
  });
});
