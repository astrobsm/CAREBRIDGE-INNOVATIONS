/**
 * Stage C part 2: condition-aware follow-up and tracking.
 *   active conditions, prefill and change, complication screen → progress
 *   entries, nurse deferral, narrative and summary lines, the child add-on by
 *   age, the next-review suggestion, and the Today tasks.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store } = vi.hoisted(() => {
  const names = ['clinicalEncounters', 'clinicalProblems', 'clinicalPlanItems', 'problemProgress', 'clerkingPlans', 'investigations', 'appointments'] as const;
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
      problemProgress: table(store.problemProgress), clerkingPlans: table(store.clerkingPlans), investigations: table(store.investigations), appointments: table(store.appointments),
      patients: { get: async () => ({ id: 'p1', firstName: 'Ada', lastName: 'Okafor', gender: 'male', dateOfBirth: '1976-01-01' }) },
      hospitals: { get: async () => ({ name: 'Test Clinic' }) },
      transaction: async (...args: any[]) => args[args.length - 1](),
    },
  };
});
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async () => undefined) }));

import {
  activeConditions, baselineValues, complicationFlags, conditionPanels, conditionProgressEntries, describeChange, isPaediatricCtx, lastValues,
  positiveComplications, problemTrends, suggestNextReview, trendLine, valueHistory, type ConditionReview,
} from '../clerking/conditionFollowUp';
import { childHistoryQuestions, completeness, emptyFollowUp, examSectionsFor, generateFollowUpNarrative, generateNarrative, redFlags, type FollowUpData } from '../clerking/engine';
import { followUpReviews } from '../clerking/problemTracking';
import { summariseClerking, summariseFollowUp } from '../clerking/summary';
import { buildRulesPlan } from '../clerkingPlan/rulesPlan';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { saveClerking } from '../services/clerkingService';
import { approveClerkingAndPlan, submitForApproval } from '../services/nurseClerkingService';
import { gatherTasks } from '../../dashboard/todayAgenda';
import type { ClinicalProblem } from '../clerking/records';

const nurse = { id: 'n1', firstName: 'Grace', lastName: 'Eze', role: 'nurse', hospitalId: 'h1' } as any;
const doctor = { id: 'd1', firstName: 'Kene', lastName: 'Obi', role: 'plastic_surgeon', hospitalId: 'h1' } as any;
const problem = (id: string, label: string, status: ClinicalProblem['status'] = 'active', patientId = 'p1'): ClinicalProblem => ({
  id, patientId, hospitalId: 'h1', encounterId: 'e0', suggestionId: `s-${id}`, label, reasons: [], dangerous: false, status, createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z',
});
const review = (p: Partial<ConditionReview> & Pick<ConditionReview, 'conditionId'>): ConditionReview => ({ label: p.conditionId, values: {}, screen: {}, ...p });

beforeEach(() => { for (const m of Object.values(store)) m.clear(); });

describe('active conditions', () => {
  const initial = clerking({ complaints: [complaint('chronic_ulcer', 'Non-healing wound / chronic ulcer'), complaint('foot_ulcer', 'Foot ulcer')] });

  it('come from the clerking, the plan and the problems, each linked to the problem that names it', () => {
    const active = activeConditions({ initial, planConditionIds: ['cellulitis_abscess'], problems: [problem('pr1', 'Diabetic foot ulcer (E11.5)')], ctx: { ageYears: 60 } });
    expect(active.map(a => a.id)).toEqual(['chronic_wound', 'diabetic_foot', 'cellulitis_abscess']);
    expect(active.find(a => a.id === 'diabetic_foot')).toMatchObject({ problemId: 'pr1', from: ['clerking', 'problem'] });
    // The only open problem names another condition: no guess.
    expect(active.find(a => a.id === 'chronic_wound')!.problemId).toBeUndefined();
  });

  it('link the single open problem when it names no condition, and drop a condition whose problems are all resolved', () => {
    expect(activeConditions({ initial, problems: [problem('pr2', 'Ulcer, left leg, cause to be found')] })[0].problemId).toBe('pr2');
    const after = activeConditions({ initial, problems: [problem('pr1', 'Diabetic foot ulcer', 'resolved')] });
    expect(after.map(a => a.id)).toEqual(['chronic_wound']);
  });

  it('add the child add-on under 16 (by years, or by months for an infant), not at 16', () => {
    const ids = (ctx: any) => activeConditions({ initial, ctx }).map(a => a.id);
    expect(ids({ ageYears: 15 })).toContain('paediatric');
    expect(ids({ ageYears: 16 })).not.toContain('paediatric');
    expect(ids({ ageYears: 0, ageMonths: 8 })).toContain('paediatric');
    expect(ids({ ageYears: null, ageMonths: 8 })).toContain('paediatric');
    expect(isPaediatricCtx({})).toBe(false);
  });

  it('show a shared item or complication once, under the first condition', () => {
    const [cw, df] = conditionPanels(['chronic_wound', 'diabetic_foot']);
    expect(cw.items.some(i => i.id === 'wound_area')).toBe(true);
    expect(df.items.some(i => i.id === 'wound_area')).toBe(false);
    expect(df.items.some(i => i.id === 'hba1c')).toBe(true);
    expect(df.reviewIntervalDays).toBe(7);
  });
});

describe('prefill and change', () => {
  const initial = clerking({ complaints: [complaint('chronic_ulcer', 'Chronic ulcer')], exam: { cond_chronic_wound_exam: { cw_ex_length: 4, cw_ex_width: 3.1, cw_ex_abpi: 0.9 } }, vitals: { weight: 70 } });
  const fu = (at: string, values: Record<string, number | string>): { at: string; data: FollowUpData } => ({ at, data: { ...emptyFollowUp(), visitAt: at, conditions: [review({ conditionId: 'chronic_wound', values })] } });

  it('reads the baseline from the initial clerking and the last value from the newest follow-up', () => {
    expect(baselineValues(initial)).toMatchObject({ wound_area: 12.4, abpi: 0.9, weight: 70 });
    const history = valueHistory([fu('2026-11-20T10:00:00.000Z', { wound_area: 11, pain_score: 6 }), fu('2026-11-10T10:00:00.000Z', { wound_area: 11.8 })], { at: '2026-11-01T10:00:00.000Z', data: initial });
    expect(history.wound_area.map(v => v.value)).toEqual([12.4, 11.8, 11]);
    expect(lastValues(history)).toMatchObject({ wound_area: { value: 11, at: '2026-11-20T10:00:00.000Z' }, pain_score: { value: 6 } });
  });

  it('phrases the change: measures in %, percentages in points, scores and checks as they are', () => {
    const at = '2026-11-15T10:00:00.000Z', prev = (value: number | string) => ({ value, at: '2026-11-01T10:00:00.000Z' });
    expect(describeChange({ label: 'Wound area (length × width)', kind: 'measure', unit: 'cm²' }, prev(12.4), 9.8, at).line).toBe('Wound area 12.4 → 9.8 cm² (−21% in 14 days)');
    expect(describeChange({ label: 'Granulation tissue in the wound bed', kind: 'measure', unit: '%' }, prev(40), 70, at).line).toBe('Granulation tissue in the wound bed 40 → 70% (+30 points in 14 days)');
    expect(describeChange({ label: 'Pain score (0–10)', kind: 'score', unit: '/10' }, prev(6), 3, at).line).toBe('Pain score 6 → 3/10 (−3 in 14 days)');
    expect(describeChange({ label: 'Exudate', kind: 'check' }, prev('Heavy'), 'Moderate', at).line).toBe('Exudate: Heavy → Moderate');
    expect(describeChange({ label: 'ABPI', kind: 'measure' }, prev(0.9), 0.9, at).line).toBe('ABPI 0.9 → 0.9 (unchanged over 14 days)');
  });

  it('builds a per-problem trend from the baseline and the follow-ups', () => {
    const p = problem('pr1', 'Chronic ulcer of the leg');
    const series = problemTrends(p, [fu('2026-11-15T10:00:00.000Z', { wound_area: 9.8 })], { at: '2026-11-01T10:00:00.000Z', data: initial });
    const area = series.find(s => s.itemId === 'wound_area')!;
    expect(area.points.map(x => x.value)).toEqual([12.4, 9.8]);
    expect(trendLine(area)).toBe('Wound area 12.4 → 9.8 cm² (−21% in 14 days)');
  });
});

describe('complication screen', () => {
  const data = (): FollowUpData => ({
    ...emptyFollowUp(), visitAt: '2026-11-15T10:00:00.000Z',
    conditions: [review({
      conditionId: 'chronic_wound', label: 'Chronic wound / leg ulcer', problemId: 'pr1',
      values: { wound_area: 9.8 }, previous: { wound_area: { value: 12.4, at: '2026-11-01T10:00:00.000Z' } },
      screen: { wound_infection: { 'Pus or offensive discharge': 'yes', Fever: 'no' }, stalled_wound: { 'No new granulation or epithelium': 'no' }, hypertrophic_scar: {} },
      newComplications: [{ name: 'Contact dermatitis from the dressing', severity: 'severe' }],
    })],
    nextReview: { days: 14, date: '2026-11-29', basis: 'Chronic wound / leg ulcer' },
  });

  it('a "yes" makes an anticipated complication with its severity, red flag and action, on the problem', () => {
    const [pos] = positiveComplications(data().conditions![0]);
    expect(pos).toMatchObject({ complication: { id: 'wound_infection', severity: 'urgent' }, signs: ['Pus or offensive discharge'], severity: 'moderate', redFlag: true });
    const entries = conditionProgressEntries({ id: 'e9', patientId: 'p1', data: data() }, [problem('pr1', 'Venous leg ulcer')], { id: 'd1', name: 'Kene Obi' }, '2026-11-15T10:00:00.000Z');
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({
      id: 'e9|complication|chronic_wound|wound_infection', kind: 'complication', problemId: 'pr1', encounterId: 'e9',
      complication: { name: 'Wound / surgical site infection', anticipated: true, severity: 'moderate', redFlag: true, templateId: 'wound_infection' },
    });
    expect(entries[0].note).toMatch(/^Signs: Pus or offensive discharge\. Action: Open and drain/);
    expect(entries[1].complication).toMatchObject({ name: 'Contact dermatitis from the dressing', anticipated: false, severity: 'severe', redFlag: true });
    expect(complicationFlags(data()).map(f => f.text)).toEqual(['Wound / surgical site infection (urgent): Pus or offensive discharge', 'Contact dermatitis from the dressing (severe, new)']);
  });

  it('never links to another patient\'s problem', () => {
    const entries = conditionProgressEntries({ id: 'e9', patientId: 'p1', data: data() }, [problem('pr1', 'x', 'active', 'p2')], { id: 'd1' }, '2026-11-15T10:00:00.000Z');
    expect(entries.every(e => e.problemId === undefined)).toBe(true);
  });

  it('signing writes the measurements into the problem review and adds the complications', () => {
    const fu = data();
    fu.problems = [{ problemId: 'pr1', label: 'Venous leg ulcer', status: 'improved', note: 'Granulating' }];
    const rows = followUpReviews({ id: 'e9', patientId: 'p1', data: fu }, [problem('pr1', 'Venous leg ulcer')], { id: 'd1' }, '2026-11-15T10:00:00.000Z');
    expect(rows.find(r => r.kind === 'review')!.note).toBe('Granulating · Wound area 12.4 → 9.8 cm² (−21% in 14 days)');
    expect(rows.filter(r => r.kind === 'complication')).toHaveLength(2);
  });

  it('writes the note and the summary lines', () => {
    const note = generateFollowUpNarrative(data(), 'Dr K', '2026-11-15T10:00:00.000Z');
    expect(note).toContain('CONDITION REVIEW');
    expect(note).toContain('  • Wound area 12.4 → 9.8 cm² (−21% in 14 days)');
    expect(note).toMatch(/⚠ Complication \(anticipated, urgent\): Wound \/ surgical site infection — Pus or offensive discharge\. Action:/);
    expect(note).toMatch(/NEXT REVIEW: in 14 days \(29 Nov 2026\) — Chronic wound \/ leg ulcer review interval/);
    const prose = summariseFollowUp({ data: data() });
    expect(prose).toContain('Chronic wound / leg ulcer: Wound area 12.4 → 9.8 cm² (−21% in 14 days).');
    expect(prose).toContain('Next review in 14 days (2026-11-29).');
  });
});

describe('a nurse\'s follow-up creates nothing active until a doctor approves it', () => {
  it('no progress entries on sending; the complications appear on approval', async () => {
    store.clinicalProblems.set('pr1', problem('pr1', 'Venous leg ulcer'));
    const data: FollowUpData = {
      ...emptyFollowUp(), visitAt: new Date().toISOString(),
      problems: [{ problemId: 'pr1', label: 'Venous leg ulcer', status: 'worse' }],
      conditions: [review({ conditionId: 'chronic_wound', label: 'Chronic wound', problemId: 'pr1', values: { wound_area: 15 }, screen: { wound_infection: { Fever: 'yes' } } })],
    };
    const enc = await saveClerking({ patientId: 'p1', hospitalId: 'h1', kind: 'follow_up', data, suggestions: [], summary: {}, narrative: 'FOLLOW-UP' }, nurse);
    const sent = await submitForApproval(enc.id, enc.clerking.version, nurse);
    expect(sent.clerking.status).toBe('pending_review');
    expect(store.problemProgress.size).toBe(0);
    expect(store.clinicalProblems.get('pr1').status).toBe('active');

    await approveClerkingAndPlan(enc.id, sent.clerking.version, doctor);
    const rows = [...store.problemProgress.values()];
    expect(rows.find(r => r.kind === 'complication')).toMatchObject({ problemId: 'pr1', complication: { anticipated: true, redFlag: true, templateId: 'wound_infection' } });
    expect(rows.find(r => r.kind === 'review')).toMatchObject({ status: 'worsening', note: 'Wound area: 15 cm²' });
  });
});

describe('child add-on in the initial clerking', () => {
  const child = (ageYears: number | null, ageMonths?: number) => ({ ageYears, ageMonths: ageMonths ?? (ageYears != null ? ageYears * 12 : null), sex: 'Female' });
  const data = () => {
    const d = clerking({ complaints: [complaint('burn', 'Burn')] });
    d.history.paediatric = { paed_imm_status: 'Never immunised', paed_weight: 18, paed_milestones: 'Appropriate for age' };
    return d;
  };

  it('adds the history and examination under 16 only', () => {
    expect(childHistoryQuestions(child(15)).length).toBeGreaterThan(10);
    expect(childHistoryQuestions(child(16))).toEqual([]);
    expect(examSectionsFor(data(), child(15))).toContain('addon_paediatric_exam');
    expect(examSectionsFor(data(), child(16))).not.toContain('addon_paediatric_exam');
    expect(examSectionsFor(data(), child(null, 8))).toContain('addon_paediatric_exam');
  });

  it('flags, prompts, notes and summarises it', () => {
    expect(redFlags(data(), child(5)).map(f => f.text)).toContain('Immunisation status (Nigerian NPI): Never immunised');
    expect(redFlags(data(), child(30)).map(f => f.text)).not.toContain('Immunisation status (Nigerian NPI): Never immunised');
    expect(completeness(clerking({ complaints: [complaint('burn', 'Burn')] }), child(5)).some(g => g.section === 'Child history' && /Immunisation/.test(g.missing))).toBe(true);
    const note = generateNarrative({ ctx: child(5), data: data() });
    expect(note).toContain('CHILD: BIRTH, IMMUNISATION, GROWTH AND DEVELOPMENT');
    expect(note).toContain('Weight today: 18 kg');
    expect(generateNarrative({ ctx: child(30), data: data() })).not.toContain('CHILD: BIRTH');
    expect(summariseClerking({ ctx: child(5), data: data() })).toMatch(/Child history — informant|Child history — immunisation status/);
  });

  it('adds its plan lines and hard rule', () => {
    const plan = buildRulesPlan({ data: data(), ctx: child(5) });
    expect(plan.lines.some(l => l.id === 'mon:paed_growth')).toBe(true);
    expect(plan.lines.find(l => l.id === 'ref:paed_catchup')?.source.label).toBe('Paediatric add-on (under 16)');
    expect(plan.hardRules).toContain('Child: every dose by weight (weigh today), never above the adult dose.');
    expect(buildRulesPlan({ data: data(), ctx: child(16) }).lines.some(l => l.id === 'mon:paed_growth')).toBe(false);
  });

  it('brings the child follow-up items (growth, immunisation catch-up)', () => {
    const panels = conditionPanels(activeConditions({ initial: data(), ctx: child(5) }).map(a => a.id));
    const paed = panels.find(p => p.conditionId === 'paediatric')!;
    expect(paed.items.map(i => i.id)).toEqual(expect.arrayContaining(['height', 'immunisation_catchup', 'weight_centile']));
  });
});

describe('next review', () => {
  it('is the shortest interval of the conditions, from the visit', () => {
    expect(suggestNextReview(['chronic_wound', 'diabetic_foot'], new Date(2026, 10, 29))).toEqual({ days: 7, date: '2026-12-06', basis: 'Diabetic foot ulcer / infection' });
    expect(suggestNextReview(['paediatric'], new Date(2026, 10, 29))).toMatchObject({ days: 14, date: '2026-12-13' });
    expect(suggestNextReview([], new Date())).toBeNull();
  });
});

describe('Today tasks', () => {
  const today = '2026-11-29';
  const comp = (id: string, at: string, redFlag: boolean) => ({ id, patientId: 'p1', problemId: 'pr1', at, kind: 'complication' as const, complication: { name: 'Sepsis', anticipated: true, severity: 'severe' as const, redFlag, action: 'Sepsis pathway' } });
  const fu = { id: 'f1', patientId: 'p1', clerking: { kind: 'follow_up', status: 'signed', signedAt: '2026-11-15T10:00:00.000Z', data: { nextReview: { date: '2026-11-29', days: 14, basis: 'Chronic wound' } } } };

  it('surface red-flag complications recorded today or yesterday, not older or on closed problems', () => {
    const tasks = gatherTasks({ today, complications: [comp('c1', '2026-11-29T08:00:00', true), comp('c2', '2026-11-20T08:00:00', true)], problems: [{ id: 'pr1', status: 'active', label: 'Ulcer' }] });
    expect(tasks.map(t => t.key)).toEqual(['complication:c1']);
    expect(tasks[0]).toMatchObject({ source: 'complication_flag', title: '⚠ Sepsis', dueDay: today });
    expect(gatherTasks({ today, complications: [comp('c1', '2026-11-29T08:00:00', true)], problems: [{ id: 'pr1', status: 'resolved', label: 'Ulcer' }] })).toHaveLength(0);
  });

  it('show the next follow-up due when no appointment was booked since', () => {
    const [t] = gatherTasks({ today, followUps: [fu] });
    expect(t).toMatchObject({ source: 'follow_up_due', dueDay: '2026-11-29', patientId: 'p1' });
    const booked = gatherTasks({ today, followUps: [fu], appointments: [{ id: 'a1', patientId: 'p1', appointmentDate: '2026-12-01', appointmentTime: '09:00', status: 'scheduled' } as any] });
    expect(booked).toHaveLength(0);
  });
});
