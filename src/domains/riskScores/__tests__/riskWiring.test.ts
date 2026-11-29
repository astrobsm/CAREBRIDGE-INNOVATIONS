/**
 * Stage D wiring: the clerking plan builder and the MDT harmonisation read
 * confirmed reactions; Today and the timeline show risk and reactions; the
 * nurse rule holds (a nurse's clerking writes no risk rows until a doctor
 * signs); the migration follows the conventions.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const { store } = vi.hoisted(() => {
  const names = ['clinicalEncounters', 'clinicalProblems', 'clinicalPlanItems', 'problemProgress', 'calculatorResults', 'admissions', 'clerkingPlans'] as const;
  return { store: Object.fromEntries(names.map(n => [n, new Map<string, any>()])) as Record<typeof names[number], Map<string, any>> };
});

vi.mock('../../../database', () => {
  const table = (m: Map<string, any>) => ({
    get: async (id: string) => structuredClone(m.get(id)),
    put: async (r: any) => { m.set(r.id, structuredClone(r)); return r.id; },
    bulkPut: async (rows: any[]) => { for (const r of rows) m.set(r.id, structuredClone(r)); },
    bulkGet: async (ids: string[]) => ids.map(id => structuredClone(m.get(id))),
    where: (field: string) => ({ equals: (v: string) => ({ toArray: async () => [...m.values()].filter(x => x[field] === v).map(x => structuredClone(x)) }) }),
    toArray: async () => [...m.values()],
  });
  return {
    db: {
      clinicalEncounters: table(store.clinicalEncounters), clinicalProblems: table(store.clinicalProblems), clinicalPlanItems: table(store.clinicalPlanItems),
      problemProgress: table(store.problemProgress), calculatorResults: table(store.calculatorResults), admissions: table(store.admissions), clerkingPlans: table(store.clerkingPlans),
      patients: { get: async () => ({ id: 'p1', firstName: 'Ada', lastName: 'Okafor', gender: 'female', dateOfBirth: '1964-01-01' }) },
      transaction: async (...args: any[]) => args[args.length - 1](),
    },
  };
});
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn() }));

import { saveClerking, submitClerking } from '../../clinical/services/clerkingService';
import { buildRulesPlan } from '../../clinical/clerkingPlan/rulesPlan';
import { clerking, complaint } from '../../clinical/clerkingPlan/__tests__/fixtures';
import { checkSafety } from '../../mdt/reconcile';
import { gatherTasks } from '../../dashboard/todayAgenda';
import { buildPatientTimeline } from '../../patients/patientTimeline';
import { confirmedReactions, newAdverseEvent, reviewAdverseEvent } from '../adverseEvents';
import { buildRiskRecord } from '../riskAssessments';
import { summariseClerking } from '../../clinical/clerking/summary';
import type { ClerkingRiskScores } from '../clerkingRisk';

const NOW = '2026-11-29T09:00:00.000Z';
let n = 0;
const uuid = () => `w${++n}`;
const doctorActor = { id: 'd1', name: 'Dr Obi', role: 'plastic_surgeon' };
const nurse = { id: 'n1', firstName: 'Grace', lastName: 'Eze', role: 'nurse', hospitalId: 'h1' } as any;
const doctor = { id: 'd1', firstName: 'Kene', lastName: 'Obi', role: 'plastic_surgeon', hospitalId: 'h1' } as any;

const confirmed = (drug: string, severity: 'moderate' | 'severe' | 'life_threatening') => confirmedReactions([reviewAdverseEvent(newAdverseEvent({
  patientId: 'p1', kind: 'medication', drug, effects: ['Angioedema'], severity, action: 'stopped', onsetAt: NOW,
}, doctorActor, uuid, NOW), { confirmed: true }, doctorActor, true, NOW).event]);

const rs: ClerkingRiskScores = {
  ageYears: 62, caprini: { ticks: { majorSurgery: true, previousDVT: true } },
  braden: { scores: { sensoryPerception: 4, moisture: 2, activity: 2, mobility: 2, nutrition: 2, frictionShear: 2 } },
};
const wound = () => clerking({ complaints: [complaint('chronic_ulcer', 'Non-healing wound / chronic ulcer')], vitals: { weight: 70 } });

beforeEach(() => { for (const m of Object.values(store)) m.clear(); });

describe('clerking plan builder', () => {
  it('adds the VTE prophylaxis and pressure-injury lines from the risk block (no dose), and nothing without it', () => {
    const plain = buildRulesPlan({ data: wound(), ctx: { ageYears: 62, sex: 'Male' } });
    expect(plain.lines.some(l => l.id.startsWith('risk:'))).toBe(false);
    const p = buildRulesPlan({ data: { ...wound(), riskScores: rs }, ctx: { ageYears: 62, sex: 'Male' } });
    const vte = p.lines.find(l => l.id === 'risk:vte:pharmacological');
    expect(vte).toMatchObject({ section: 'medications', source: { kind: 'guideline', label: 'Caprini risk assessment (NICE NG89)' } });
    expect(vte?.medication).toBeUndefined();
    expect(vte?.text).not.toMatch(/\d+\s*mg/);
    expect(p.lines.find(l => l.id === 'risk:pi:reposition')?.text).toMatch(/every 2 hours/);
  });

  it('a confirmed severe reaction withholds the matching medicine line and adds a hard rule; a moderate one cautions', () => {
    const severe = buildRulesPlan({ data: { ...wound(), adverseReactions: confirmed('Brufen', 'severe') }, ctx: { ageYears: 50, sex: 'Male' } });
    expect(severe.lines.find(l => l.id === 'med:ibuprofen')?.withheld).toMatch(/Confirmed severe reaction to Brufen/);
    expect(severe.hardRules.some(r => /Confirmed severe reaction to Brufen/.test(r))).toBe(true);
    const moderate = buildRulesPlan({ data: { ...wound(), adverseReactions: confirmed('Paracetamol', 'moderate') }, ctx: { ageYears: 50, sex: 'Male' } });
    const para = moderate.lines.find(l => l.id === 'med:paracetamol');
    expect(para?.withheld).toBeUndefined();
    expect(para?.medication?.cautions.some(c => /use with caution/.test(c))).toBe(true);
  });

  it('the summary names the scores', () => {
    expect(summariseClerking({ ctx: { ageYears: 62, sex: 'Male' }, data: { ...wound(), riskScores: rs } })).toMatch(/Risk assessments: Caprini 7 \(high VTE risk\); Braden 14 \(moderate risk\)\./);
  });
});

describe('MDT harmonisation', () => {
  it('flags a medicine with a confirmed reaction: severe → contraindicated, moderate → caution', () => {
    const basis = (sev: 'severe' | 'moderate') => ({ allergies: [], adverseReactions: confirmed('Clexane', sev).map(r => ({ ...r, severity: r.severity as string })) });
    const lines = [{ id: 'l1', action: 'start' as const, drug: 'Enoxaparin 40mg SC', dose: '40 mg', route: 'SC', frequency: 'daily' }];
    const f = checkSafety(lines, basis('severe')).find(x => x.kind === 'adverse_reaction');
    expect(f).toMatchObject({ severity: 'contraindicated', lineIds: ['l1'] });
    expect(checkSafety(lines, basis('moderate')).find(x => x.kind === 'adverse_reaction')?.severity).toBe('caution');
    expect(checkSafety(lines, { allergies: [] }).some(x => x.kind === 'adverse_reaction')).toBe(false);
  });
});

describe('Today and the timeline', () => {
  it('risk reassessments due for admitted patients and severe reactions awaiting a doctor', () => {
    const severe = newAdverseEvent({ patientId: 'p1', kind: 'intervention', interventionType: 'contrast', effects: ['Bronchospasm'], severity: 'life_threatening', action: 'treated', onsetAt: '2026-11-29T08:00:00' }, doctorActor, uuid, NOW);
    const tasks = gatherTasks({
      today: '2026-11-29', riskAdmissions: [{ id: 'a1', patientId: 'p1', admissionDate: '2026-11-28T10:00:00', status: 'active' }], riskAssessments: [], adverseEvents: [severe],
    });
    expect(tasks.map(t => t.title)).toEqual(expect.arrayContaining(['Braden due', 'Caprini due — on admission', '⚠ Life-threatening reaction to Contrast medium — confirm or refute']));
  });

  it('timeline: band changes and reactions', () => {
    const r1 = buildRiskRecord({ type: 'braden', score: 19, patientId: 'p1', context: 'admission', at: '2026-11-25T09:00:00Z', by: doctorActor }, uuid, NOW);
    const r2 = buildRiskRecord({ type: 'braden', score: 12, patientId: 'p1', context: 'ward_round', at: '2026-11-27T09:00:00Z', by: doctorActor }, uuid, NOW);
    const ev = newAdverseEvent({ patientId: 'p1', kind: 'intervention', interventionType: 'graft_donor_site', effects: ['Infection'], severity: 'moderate', action: 'treated', onsetAt: NOW }, doctorActor, uuid, NOW);
    const items = buildPatientTimeline({ patientId: 'p1', riskAssessments: [r1, r2], adverseEvents: [ev] }, new Date(NOW));
    expect(items.filter(i => i.kind === 'risk').map(i => i.title)).toEqual(['Braden worse: no risk → high risk (12)', 'Braden 19 — no risk']);
    expect(items.find(i => i.kind === 'adverse_event')?.title).toBe('Moderate reaction to Graft donor site');
  });
});

describe('nurse rule: risk rows only when a doctor signs', () => {
  it("a nurse's submission writes no calculatorResults row; the doctor's signature writes them once, with stable ids", async () => {
    const enc = await saveClerking({ patientId: 'p1', hospitalId: 'h1', kind: 'initial', data: { ...wound(), riskScores: rs }, suggestions: [], summary: {}, narrative: 'X' }, nurse);
    const sent = await submitClerking(enc.id, enc.clerking.version, nurse, false);
    expect(sent.clerking.status).toBe('pending_review');
    expect(store.calculatorResults.size).toBe(0);
    store.admissions.set('a1', { id: 'a1', patientId: 'p1', status: 'active' });
    const signed = await submitClerking(sent.id, sent.clerking.version, doctor, true);
    expect(signed.clerking.status).toBe('signed');
    const rows = [...store.calculatorResults.values()];
    expect(rows.map(r => r.id).sort()).toEqual([`risk-braden-clerking-${enc.id}`, `risk-caprini-clerking-${enc.id}`]);
    expect(rows.every(r => r.admissionId === 'a1' && r.context === 'clerking' && r.calculatedBy === 'd1')).toBe(true);
  });
});

describe('migration', () => {
  const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261130150000_risk_scores_adverse_events.sql'), 'utf8').replace(/\r\n/g, '\n');
  const scoping = readFileSync(resolve(__dirname, '../../../../supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8').replace(/\r\n/g, '\n');
  it('creates adverse_events, extends calculator_results, never opens access, and forbids client deletes', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.adverse_events/);
    for (const c of ['context', 'admission_id', 'surgery_id', 'score', 'band']) expect(sql).toMatch(new RegExp(`ALTER TABLE public\\.calculator_results ADD COLUMN IF NOT EXISTS ${c} `));
    expect(sql).toMatch(/DROP POLICY IF EXISTS "public_access" ON public\.calculator_results/);
    expect(sql).toMatch(/app_adverse_events_no_delete ON public\.adverse_events AS RESTRICTIVE FOR DELETE/);
    expect(sql).toMatch(/app_calculator_results_no_delete ON public\.calculator_results AS RESTRICTIVE FOR DELETE/);
    expect(sql).not.toMatch(/USING \(true\)/);
    expect(scoping).toMatch(/\('adverse_events',\s+'patient',\s+'patient_id', 'hospital_id'/);
  });
});
