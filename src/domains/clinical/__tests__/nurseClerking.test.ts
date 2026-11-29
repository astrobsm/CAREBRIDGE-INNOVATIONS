/**
 * Nurse's clerking (owner decision 2026-11-29): a nurse writes the whole
 * clerking and drafts the plan; nothing is actioned until a doctor approves.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { store, audit, created, shared } = vi.hoisted(() => {
  const names = ['clinicalEncounters', 'clinicalProblems', 'clinicalPlanItems', 'problemProgress', 'clerkingPlans', 'investigations', 'appointments'] as const;
  const store = Object.fromEntries(names.map(n => [n, new Map<string, any>()])) as Record<typeof names[number], Map<string, any>>;
  return { store, audit: [] as any[][], created: [] as any[], shared: [] as any[] };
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
      patients: { get: async () => ({ id: 'p1', firstName: 'Ada', lastName: 'Okafor', hospitalNumber: 'H1', phone: '08030000000', gender: 'male', dateOfBirth: '1976-01-01' }) },
      hospitals: { get: async () => ({ name: 'Test Clinic' }) },
      transaction: async (...args: any[]) => args[args.length - 1](),
    },
  };
});
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
vi.mock('../../../services/auditService', () => ({ logAuditEvent: vi.fn(async (...a: any[]) => { audit.push(a); }) }));
vi.mock('../../../services/appointmentService', () => ({
  createAppointment: vi.fn(async (i: any) => { const a = { ...i, id: `a${created.length + 1}` }; created.push(a); return a; }),
}));
vi.mock('../../../utils/whatsappShareUtils', () => ({ sharePDFOnWhatsApp: vi.fn(async (...a: any[]) => { shared.push(a); }) }));

import { returnClerking, saveClerking, submitClerking } from '../services/clerkingService';
import { approveClerkingAndPlan, submitForApproval } from '../services/nurseClerkingService';
import { approvePlan, bookPlanAppointments, finalLinesOf, savePlanDraft, saveResultsToInvestigations, shareWithPatient, updatePlan } from '../clerkingPlan/service';
import { buildClinicianPlanDocument, buildPatientPlanDocument } from '../clerkingPlan/pdf';
import { enterValue } from '../clerkingPlan/results';
import { clerking, complaint } from '../clerkingPlan/__tests__/fixtures';
import { editedParts, partFingerprints, planChanges, provenanceLine, stableStringify, withProvenance } from '../clerking/nurseClerking';
import { emptyFollowUp, type FollowUpData } from '../clerking/engine';
import type { Suggestion } from '../clerking/types';
import { gatherTasks } from '../../dashboard/todayAgenda';
import { dayKeyOf } from '../../appointments/timetable';
import { buildPatientTimeline } from '../../patients/patientTimeline';

const nurse = { id: 'n1', firstName: 'Grace', lastName: 'Eze', role: 'nurse', hospitalId: 'h1' } as any;
const doctor = { id: 'd1', firstName: 'Kene', lastName: 'Obi', role: 'plastic_surgeon', hospitalId: 'h1' } as any;
const ctx = { ageYears: 50, sex: 'Male' };
const wound = clerking({ complaints: [complaint('chronic_ulcer', 'Non-healing wound / chronic ulcer')], vitals: { weight: 70 } });
const sug = (id: string, kind: Suggestion['kind'], text: string): Suggestion => ({ id, kind, text, reasons: ['documented'], source: 'rules', decision: 'accepted' });
const suggestions = [sug('dx1', 'differential', 'Venous leg ulcer (I83.0)'), sug('inv1', 'investigation', 'Wound swab for culture'), sug('tx1', 'treatment', 'Compression bandaging')];
const NARRATIVE = 'INITIAL PATIENT ENCOUNTER — STRUCTURED CLERKING\nAda Okafor\n\nCLINICAL IMPRESSION\nVenous ulcer';

async function nurseClerkingWithPlan() {
  const enc = await saveClerking({ patientId: 'p1', hospitalId: 'h1', kind: 'initial', data: wound, suggestions, summary: {}, narrative: NARRATIVE,
    proseSummary: { text: 'A 50-year-old man with a chronic leg ulcer.', source: 'app', edited: false, at: new Date().toISOString() } }, nurse);
  let plan = await savePlanDraft({ patientId: 'p1', hospitalId: 'h1', encounterId: enc.id, source: 'initial', clerking: wound, ctx }, nurse);
  plan = await updatePlan(plan.id, { results: [enterValue('zinc', 'zinc', 50, 'mcg/dL')] });
  return { enc, plan };
}

beforeEach(() => {
  for (const m of Object.values(store)) m.clear();
  audit.length = 0; created.length = 0; shared.length = 0;
});

describe('nurse submits: nothing is actioned', () => {
  it('labels the record, goes to pending_review, and writes no problem, plan item, progress, booking, investigation or patient copy', async () => {
    const { enc, plan } = await nurseClerkingWithPlan();
    expect(enc.clerking.createdByRole).toBe('nurse');
    expect(enc.clerking.narrative.split('\n')[0]).toBe("Nurse's clerking by Grace Eze · DRAFT — not yet approved by a doctor");
    expect(enc.notes?.split('\n')[0]).toMatch(/^Nurse's clerking by Grace Eze · DRAFT/);
    expect(enc.clerking.proseSummary?.text).toMatch(/^Nurse's clerking by Grace Eze · DRAFT[^\n]*\n\nA 50-year-old man/);

    // The nurse's results stay on the plan: no investigation row from a draft plan.
    await saveResultsToInvestigations(plan, nurse);
    expect(store.investigations.size).toBe(0);

    const sent = await submitForApproval(enc.id, enc.clerking.version, nurse, plan.id);
    expect(sent.clerking.status).toBe('pending_review');
    expect(sent.status).toBe('in-progress');
    expect(sent.clerking.review?.submitted?.planId).toBe(plan.id);
    expect(sent.clerking.review?.submitted?.planLines?.length).toBe(finalLinesOf(plan).length);
    expect(store.clinicalProblems.size).toBe(0);
    expect(store.clinicalPlanItems.size).toBe(0);
    expect(store.problemProgress.size).toBe(0);

    await expect(approvePlan(plan.id, nurse)).rejects.toMatchObject({ code: 403 });
    await expect(shareWithPatient(plan.id, 'whatsapp', nurse)).rejects.toThrow(/Approve the plan first/);
    await expect(bookPlanAppointments(plan.id, [], { id: 'p1' } as any, nurse)).rejects.toThrow(/Approve the plan first/);
    expect(created).toHaveLength(0);
    expect(shared).toHaveLength(0);
    // A nurse cannot sign, approve or return.
    await expect(submitClerking(enc.id, sent.clerking.version, nurse, true)).rejects.toMatchObject({ code: 403 });
    await expect(approveClerkingAndPlan(enc.id, sent.clerking.version, nurse)).rejects.toMatchObject({ code: 403 });
    await expect(returnClerking(enc.id, sent.clerking.version, nurse, 'please fix')).rejects.toMatchObject({ code: 403 });
  });
});

describe('doctor approves', () => {
  it('creates the problems and plan items exactly as a signature would, with provenance and the doctor\'s edits', async () => {
    const { enc, plan } = await nurseClerkingWithPlan();
    const sent = await submitForApproval(enc.id, enc.clerking.version, nurse, plan.id);

    // The doctor edits a diagnosis and a plan line, and adds their own line.
    const edited = suggestions.map(s => (s.id === 'dx1' ? { ...s, edited: 'Venous leg ulcer, left (I83.0)' } : s));
    const saved = await saveClerking({ id: enc.id, version: sent.clerking.version, patientId: 'p1', kind: 'initial', data: wound, suggestions: edited, summary: {}, narrative: NARRATIVE }, doctor);
    expect(saved.clerking.createdByRole).toBe('nurse'); // the author does not change
    const zinc = plan.rulesPlan.lines.find(l => l.section === 'medications' && /zinc/i.test(l.text) && !l.withheld)!;
    expect(zinc).toBeTruthy();
    const zincText = 'Zinc 25 mg once daily with food for 4 weeks';
    await updatePlan(plan.id, {
      decisions: [{ lineId: zinc.id, decision: 'accepted', editedText: zincText, by: doctor.id, at: new Date().toISOString() }],
      manualLines: [{ id: 'manual:counselling:1', section: 'counselling', text: 'Leg elevation above the heart when resting', source: { kind: 'clinician', label: 'Added by the clinician' } }],
    });

    await expect(approveClerkingAndPlan(enc.id, saved.clerking.version, doctor, { planId: plan.id, sections: { History: 'rejected' } })).rejects.toMatchObject({ code: 400 });
    expect(store.clinicalProblems.size).toBe(0);

    const { encounter, plan: approvedPlan } = await approveClerkingAndPlan(enc.id, saved.clerking.version, doctor, { planId: plan.id, sections: { History: 'accepted' } });
    expect(encounter.clerking.status).toBe('signed');
    expect(encounter.clerking.signedBy).toBe('d1');
    expect(encounter.clerking.review).toMatchObject({ approvedBy: 'd1', approvedByName: 'Kene Obi', sections: { History: 'accepted' }, editedParts: ['Diagnoses'] });
    expect(encounter.clerking.review?.planChanges?.edited).toEqual([zinc.id]);
    expect(encounter.clerking.review?.planChanges?.added).toEqual(['manual:counselling:1']);
    const head = encounter.clerking.narrative.split('\n')[0];
    expect(head).toMatch(/^Nurse's clerking by Grace Eze · approved by Dr Kene Obi on \d{1,2} \w{3} \d{4} · edited by the doctor \(Diagnoses; plan\)$/);
    expect(encounter.notes?.split('\n')[0]).toBe(head);
    expect(encounter.clerking.proseSummary?.text.split('\n')[0]).toBe(head);

    // Now tracked, as if the doctor had signed it: the edited diagnosis, the investigation and the treatment.
    const problems = [...store.clinicalProblems.values()];
    expect(problems.map(p => [p.label, p.status])).toEqual([['Venous leg ulcer, left (I83.0)', 'active']]);
    expect([...store.clinicalPlanItems.values()].map(i => i.text).sort()).toEqual(['Compression bandaging', 'Wound swab for culture']);

    // The plan: approved by the doctor, drafted by the nurse, the edit carried into both copies.
    const approval = approvedPlan!.approvals[0];
    expect(approval).toMatchObject({ by: 'd1', byRole: 'plastic_surgeon', draftedBy: 'n1', draftedByName: 'Grace Eze', draftedByRole: 'nurse' });
    expect(approval.lines.find(l => l.id === zinc.id)?.text).toBe(zincText);
    const input = { record: approvedPlan!, approval, patient: { name: 'Ada Okafor', hospitalNumber: 'H1' }, date: new Date(2026, 10, 29) };
    const text = (d: ReturnType<typeof buildPatientPlanDocument>) => d.sections.flatMap(s => [s.body ?? '', ...(s.bullets ?? [])]).join('\n');
    expect(text(buildPatientPlanDocument(input))).toContain(zincText);
    const clinician = text(buildClinicianPlanDocument(input));
    expect(clinician).toContain(zincText);
    expect(clinician).toContain("Drafted in a nurse's clerking by Grace Eze; edited by the approving doctor (1 changed, 1 added, 0 left out)");
    // The nurse's results are filed once the plan is approved.
    expect(store.investigations.size).toBe(1);

    // Audited.
    expect(audit.map(a => a[1])).toEqual(expect.arrayContaining(['submit', 'approve', 'approve_clerking_and_plan']));
    expect(audit.find(a => a[1] === 'approve' && a[2] === 'clinical_encounters')?.[4].newValue).toMatchObject({ authoredBy: 'n1', authorRole: 'nurse', editedParts: ['Diagnoses'] });
  });
});

describe('doctor returns it to the nurse', () => {
  it('back to draft with the comment, nothing tracked; sent again it closes the return', async () => {
    const { enc, plan } = await nurseClerkingWithPlan();
    const sent = await submitForApproval(enc.id, enc.clerking.version, nurse, plan.id);
    await expect(returnClerking(enc.id, sent.clerking.version, doctor, ' ')).rejects.toMatchObject({ code: 400 });
    const back = await returnClerking(enc.id, sent.clerking.version, doctor, 'Document the ulcer size and the ABPI');
    expect(back.clerking.status).toBe('draft');
    expect(back.clerking.review?.returnOpen).toBe(true);
    expect(back.clerking.review?.returns?.[0]).toMatchObject({ by: 'd1', byName: 'Kene Obi', comment: 'Document the ulcer size and the ABPI' });
    expect(store.clinicalProblems.size).toBe(0);
    expect(audit.some(a => a[1] === 'return_for_changes')).toBe(true);

    // On the nurse's Today: returned with the comment.
    const [task] = gatherTasks({ today: dayKeyOf(new Date())!, encounters: [back] });
    expect(task).toMatchObject({ source: 'clerking_returned', title: "Returned to you: Nurse's clerking (initial clerking)" });
    expect(task.why).toContain('Kene Obi: Document the ulcer size and the ABPI');

    const again = await submitForApproval(enc.id, back.clerking.version, nurse, plan.id);
    expect(again.clerking.status).toBe('pending_review');
    expect(again.clerking.review?.returnOpen).toBe(false);
    expect(again.clerking.review?.returns).toHaveLength(1);
  });
});

describe('nurse follow-up', () => {
  it('problem reviews wait for the doctor, then update the problem and its progress log', async () => {
    // A doctor's own initial clerking: signed and tracked at once (unchanged flow).
    const init = await saveClerking({ patientId: 'p1', kind: 'initial', data: wound, suggestions, summary: {}, narrative: NARRATIVE }, doctor);
    expect(init.clerking.narrative).toBe(NARRATIVE); // no nurse label on a doctor's clerking
    const signed = await submitClerking(init.id, init.clerking.version, doctor, true);
    expect(signed.clerking.status).toBe('signed');
    expect(signed.clerking.review).toBeUndefined();
    const problem = [...store.clinicalProblems.values()][0];
    expect(problem.status).toBe('active');

    const fu: FollowUpData = { ...emptyFollowUp(), problems: [{ problemId: problem.id, label: problem.label, status: 'improved', note: 'smaller' }] };
    const draft = await saveClerking({ patientId: 'p1', kind: 'follow_up', parentEncounterId: init.id, data: fu, suggestions: [], summary: {}, narrative: 'FOLLOW-UP ENCOUNTER' }, nurse);
    expect(draft.historyOfPresentIllness?.split('\n')[0]).toMatch(/^Nurse's clerking by Grace Eze · DRAFT/);
    const sent = await submitForApproval(draft.id, draft.clerking.version, nurse);
    expect(store.clinicalProblems.get(problem.id).status).toBe('active');
    expect(store.problemProgress.size).toBe(0);

    const { encounter } = await approveClerkingAndPlan(draft.id, sent.clerking.version, doctor);
    expect(encounter.clerking.status).toBe('signed');
    expect(store.clinicalProblems.get(problem.id).status).toBe('improving');
    expect([...store.problemProgress.values()].map(e => [e.kind, e.status, e.note])).toEqual([['review', 'improving', 'smaller']]);
  });
});

describe('doctors\' own flow and plan approval unchanged', () => {
  it('a doctor approves their own plan; a nurse cannot', async () => {
    const r = await savePlanDraft({ patientId: 'p1', source: 'initial', clerking: wound, ctx }, doctor);
    await expect(approvePlan(r.id, nurse)).rejects.toThrow(/Only a doctor can approve the plan/);
    const a = await approvePlan(r.id, doctor);
    expect(a.approvals[0]).toMatchObject({ by: 'd1', version: 1 });
    expect(a.approvals[0].draftedBy).toBeUndefined();
    expect(audit.some(x => x[1] === 'approve' && x[2] === 'clerking_plans')).toBe(true);
  });
});

describe('labels, Today and the timeline', () => {
  const base = { kind: 'initial' as const, createdByRole: 'nurse', createdByName: 'Grace Eze' };

  it('provenance lines', () => {
    expect(provenanceLine({ ...base, status: 'pending_review' })).toBe("Nurse's clerking by Grace Eze · DRAFT — not yet approved by a doctor");
    expect(provenanceLine({ ...base, status: 'signed', review: { approvedByName: 'Dr Kene Obi', approvedAt: '2026-11-29T10:00:00Z' } }))
      .toBe("Nurse's clerking by Grace Eze · approved by Dr Kene Obi on 29 Nov 2026");
    expect(provenanceLine({ ...base, createdByRole: 'surgeon', status: 'signed' })).toBeNull();
    const once = withProvenance('BODY', 'Nurse\'s clerking by A · DRAFT');
    expect(withProvenance(once, "Nurse's clerking by A · approved by Dr B")).toBe("Nurse's clerking by A · approved by Dr B\n\nBODY");
    expect(withProvenance(once, null)).toBe('BODY');
  });

  it('fingerprints ignore key order (the cloud reorders JSONB keys) and name what changed', () => {
    expect(stableStringify({ b: 1, a: { d: 2, c: 3 } })).toBe(stableStringify({ a: { c: 3, d: 2 }, b: 1 }));
    const c = { data: wound, suggestions, proseSummary: undefined };
    const reordered = { ...c, data: Object.fromEntries(Object.entries(structuredClone(wound)).reverse()) as typeof wound };
    expect(editedParts(partFingerprints(c), partFingerprints(reordered))).toEqual([]);
    expect(editedParts(partFingerprints(c), partFingerprints({ ...c, data: { ...wound, impression: 'changed' } }))).toEqual(['Clinical impression']);
    expect(planChanges([{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }], [{ id: 'a', text: 'x2' }, { id: 'c', text: 'z' }])).toEqual({ edited: ['a'], added: ['c'], removed: ['b'] });
  });

  it("Today tells a doctor it is a nurse's clerking to approve", () => {
    const tasks = gatherTasks({
      today: '2026-11-29' as any,
      encounters: [
        { id: 'e1', patientId: 'p2', clerking: { status: 'pending_review', kind: 'initial', submittedAt: '2026-11-29T08:00:00', createdByName: 'Grace Eze', createdByRole: 'nurse' } },
        { id: 'e2', patientId: 'p3', clerking: { status: 'pending_review', kind: 'follow_up', submittedAt: '2026-11-29T08:00:00', createdByName: 'Dr House' } },
      ],
    });
    expect(tasks.map(t => t.title)).toEqual(["Approve nurse's clerking (initial clerking) and plan", 'Review & sign follow-up']);
    expect(tasks[0].why).toMatch(/^Nurse's clerking by Grace Eze · sent for approval .* nothing is actioned until you approve$/);
  });

  it('the timeline shows a nurse\'s clerking and its state', () => {
    const items = buildPatientTimeline({
      patientId: 'p1',
      encounters: [{ id: 'e1', patientId: 'p1', createdAt: '2026-11-29T08:00:00Z', chiefComplaint: 'Leg ulcer', clerking: { ...base, status: 'pending_review' } } as any],
    });
    expect(items[0]).toMatchObject({ kind: 'clerking', title: "Nurse's clerking (initial)", detail: "awaiting a doctor's approval · Leg ulcer", status: 'pending_review' });
  });
});
