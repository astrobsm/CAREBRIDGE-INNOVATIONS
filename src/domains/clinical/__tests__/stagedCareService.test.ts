/**
 * Staged care through the services: a nurse may record the treatment history
 * and PROPOSE a stage change in a follow-up, but nothing changes until a
 * doctor signs; a doctor's signature applies it (stage, progress entry); a
 * nurse cannot change a pathway from the patient page.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store } = vi.hoisted(() => {
  const names = ['clinicalEncounters', 'clinicalProblems', 'clinicalPlanItems', 'problemProgress', 'clerkingPlans', 'patientImplants'] as const;
  return { store: Object.fromEntries(names.map(n => [n, new Map<string, any>()])) as Record<typeof names[number], Map<string, any>> };
});

vi.mock('../../../database', () => {
  const table = (m: Map<string, any>) => ({
    get: async (id: string) => structuredClone(m.get(id)),
    put: async (r: any) => { m.set(r.id, structuredClone(r)); return r.id; },
    bulkPut: async (rows: any[]) => { for (const r of rows) m.set(r.id, structuredClone(r)); },
    where: (field: string) => ({
      equals: (v: string) => {
        const rows = () => [...m.values()].filter(x => x[field] === v).map(x => structuredClone(x));
        return { toArray: async () => rows(), first: async () => rows()[0] };
      },
    }),
    toArray: async () => [...m.values()],
  });
  return {
    db: {
      clinicalEncounters: table(store.clinicalEncounters), clinicalProblems: table(store.clinicalProblems), clinicalPlanItems: table(store.clinicalPlanItems),
      problemProgress: table(store.problemProgress), clerkingPlans: table(store.clerkingPlans), patientImplants: table(store.patientImplants),
      admissions: table(new Map()), calculatorResults: table(new Map()),
      patients: { get: async () => ({ id: 'p1', firstName: 'Maria', lastName: 'Nnadi', gender: 'female', dateOfBirth: '1959-03-01' }) },
      transaction: async (...args: any[]) => args[args.length - 1](),
    },
  };
});
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));

import { saveClerking, submitClerking } from '../services/clerkingService';
import { changeProblemPathway, saveImplantRecord } from '../services/stagedCareService';
import { emptyClerking, emptyFollowUp, ruleSuggestions, type FollowUpData } from '../clerking/engine';
import type { ClerkingData } from '../clerking/types';
import type { PriorTreatment } from '../stagedCare/priorTreatment';

const nurse = { id: 'n1', firstName: 'Grace', lastName: 'Eze', role: 'nurse', hospitalId: 'h1' } as any;
const doctor = { id: 'd1', firstName: 'Kene', lastName: 'Obi', role: 'consultant', hospitalId: 'h1' } as any;

const maria: PriorTreatment = {
  treated: 'elsewhere', condition: 'Periprosthetic distal femoral fracture', site: 'Knee', side: 'Left',
  interventions: [
    { uid: 'a', type: 'Operation', procedure: 'Total knee arthroplasty', date: { value: '2019', precision: 'year' }, implantsPlaced: ['Arthroplasty components — TKA'], outcome: ['Healed / united'] },
    { uid: 'b', type: 'Operation', procedure: 'ORIF', date: { value: '2026-06', precision: 'month' }, implantsPlaced: ['Plate and screws'], outcome: ['Failed fixation (loosening / breakage / loss of reduction)', 'Infection — fracture-related (FRI)'] },
    { uid: 'c', type: 'Operation', procedure: 'Debridement, implant removal and antibiotic cement spacer', date: { value: '2026-10-12', precision: 'day' }, implantsRemoved: ['Plate and screws', 'Arthroplasty components — TKA'], implantsPlaced: ['Antibiotic-loaded cement spacer'] },
  ],
  currentState: 'Awaiting infection control before definitive surgery',
  pathway: { templateId: 'fri_pji_two_stage', stageId: 'antibiotics', stageStartedAt: '2026-10-12T12:00:00.000Z' },
};

const data = (): ClerkingData => ({
  ...emptyClerking(), allergyStatus: 'nkda', medicationStatus: 'none',
  complaints: [{ uid: 'cm', complaintId: 'previous_surgery_complication', label: 'Complication after previous surgery', duration: { value: 5, unit: 'months' }, answers: {}, priorTreatment: maria }],
});

beforeEach(() => { for (const m of Object.values(store)) m.clear(); });

async function signedInitial(author: any) {
  const d = data();
  const suggestions = ruleSuggestions(d, { ageYears: 67, sex: 'Female' }).map(s => (s.id === 'rules:prior:cm' ? { ...s, decision: 'accepted' as const } : s));
  const enc = await saveClerking({ patientId: 'p1', hospitalId: 'h1', kind: 'initial', data: d, suggestions, summary: {}, narrative: 'INITIAL' }, author);
  return { enc, suggestions };
}

describe('initial clerking with a treatment history', () => {
  it('a nurse records it: nothing tracked; the doctor signs: problem titled from the history, pathway at infection control', async () => {
    const { enc } = await signedInitial(nurse);
    const sent = await submitClerking(enc.id, enc.clerking.version, nurse, false);
    expect(sent.clerking.status).toBe('pending_review');
    expect(store.clinicalProblems.size).toBe(0);

    await submitClerking(enc.id, sent.clerking.version, doctor, true);
    const problem = [...store.clinicalProblems.values()].find(p => p.suggestionId === 'rules:prior:cm');
    expect(problem.label).toBe('Infected failed fixation of a periprosthetic distal femoral fracture, left TKA — after implant removal and antibiotic cement spacer; awaiting infection control before definitive surgery');
    expect(problem.pathway.templateId).toBe('fri_pji_two_stage');
    expect(problem.pathway.stageId).toBe('antibiotics');
    expect(problem.pathway.history[0].byName).toBe('Kene Obi');
    const entries = [...store.problemProgress.values()].filter(e => e.problemId === problem.id);
    expect(entries.map(e => e.intervention)).toContain('Staged care started: Fracture-related / periprosthetic joint infection — two-stage — Infection control (antibiotics)');
  });
});

describe('follow-up: a nurse proposes, a doctor signs', () => {
  it('a nurse\'s proposed advance changes nothing until a doctor signs the follow-up', async () => {
    const { enc } = await signedInitial(doctor);
    await submitClerking(enc.id, enc.clerking.version, doctor, true);
    const problem = [...store.clinicalProblems.values()].find(p => p.suggestionId === 'rules:prior:cm');

    const fu: FollowUpData = {
      ...emptyFollowUp(),
      pathways: [{ problemId: problem.id, label: problem.label, templateId: 'fri_pji_two_stage', stageId: 'antibiotics',
        wound: { healed: 'Healed', sinus: 'No' }, ticks: { abx_course: true }, action: { kind: 'advance', note: '6 weeks done; CRP normalising' } }],
    };
    const f = await saveClerking({ patientId: 'p1', hospitalId: 'h1', kind: 'follow_up', parentEncounterId: enc.id, data: fu, suggestions: [], summary: {}, narrative: 'FOLLOW-UP' }, nurse);
    const sent = await submitClerking(f.id, f.clerking.version, nurse, false);
    expect(sent.clerking.status).toBe('pending_review');
    expect(store.clinicalProblems.get(problem.id).pathway.stageId).toBe('antibiotics');

    await submitClerking(f.id, sent.clerking.version, doctor, true);
    const after = store.clinicalProblems.get(problem.id);
    expect(after.pathway.stageId).toBe('holiday');
    expect(after.pathway.wound.healed).toBe(true);
    expect(after.pathway.history.some((e: any) => e.kind === 'tick' && e.gateId === 'abx_course' && e.byName === 'Kene Obi')).toBe(true);
    const entry = store.problemProgress.get(`${f.id}|pathway|${problem.id}|0`);
    expect(entry.intervention).toBe('Stage advanced: Infection control (antibiotics) → Antibiotic holiday and infection-control check');
    expect(entry.note).toBe('6 weeks done; CRP normalising');
  });
});

describe('patient page changes', () => {
  it('only a doctor changes a pathway; anyone may record the wound; stage changes write a progress entry', async () => {
    store.clinicalProblems.set('pr1', { id: 'pr1', patientId: 'p1', encounterId: 'e0', suggestionId: 's', label: 'Flexor tendon repair, zone II', reasons: [], dangerous: false, status: 'active', createdAt: '2026-11-01T00:00:00Z', updatedAt: '2026-11-01T00:00:00Z' });
    await expect(changeProblemPathway('pr1', { kind: 'start', input: { templateId: 'flexor_tendon_rehab', startedAt: '2026-11-01T12:00:00Z' } }, nurse)).rejects.toMatchObject({ code: 403 });
    const started = await changeProblemPathway('pr1', { kind: 'start', input: { templateId: 'flexor_tendon_rehab', startedAt: '2026-11-01T12:00:00Z' } }, doctor);
    expect(started.pathway?.stageId).toBe('w0_3');
    await expect(changeProblemPathway('pr1', { kind: 'advance' }, nurse)).rejects.toMatchObject({ code: 403 });
    const wound = await changeProblemPathway('pr1', { kind: 'wound', healed: true, sinus: false }, nurse);
    expect(wound.pathway?.wound?.healed).toBe(true);
    const back = await changeProblemPathway('pr1', { kind: 'setback', setbackId: 're_rupture', note: 'Snap at day 18' }, doctor);
    expect(back.pathway?.stageId).toBe('w0_3');
    const log = [...store.problemProgress.values()].filter(e => e.problemId === 'pr1').map(e => e.intervention);
    expect(log).toEqual(['Staged care started: Flexor tendon repair — early active motion rehabilitation — Weeks 0–3: protective splint and protected active motion', 'Setback: back to Weeks 0–3: protective splint and protected active motion']);
  });

  it('implant register rows are saved, never deleted (not present marks an error)', async () => {
    const r = await saveImplantRecord({ patientId: 'p1', type: 'Tissue expander', site: 'Head / scalp', status: 'in_situ' }, nurse);
    const u = await saveImplantRecord({ id: r.id, patientId: 'p1', type: 'Tissue expander', status: 'not_present' }, doctor);
    expect(u.id).toBe(r.id);
    expect(u.authorName).toBe('Grace Eze');
    expect(store.patientImplants.get(r.id).status).toBe('not_present');
    await expect(saveImplantRecord({ patientId: 'p1', type: ' ', status: 'in_situ' }, doctor)).rejects.toThrow(/implant/);
  });
});
