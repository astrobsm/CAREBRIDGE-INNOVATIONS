import { describe, it, expect } from 'vitest';
import type { ClerkingData, ComplaintEntry } from '../clerking/types';
import type { ClinicalProblem } from '../clerking/records';
import { emptyClerking, generateNarrative, rankDifferentials, ruleSuggestions, generateFollowUpNarrative, emptyFollowUp, aiPayload } from '../clerking/engine';
import { COMPLAINT_BY_ID, searchComplaints } from '../clerking/complaints';
import { implantsInSitu, priorTreatmentLines, problemLabel, priorKeyValues, type PriorTreatment } from '../stagedCare/priorTreatment';
import { deriveImplantRegister, implantText, implantTypesFromText, implantsSummary } from '../stagedCare/implants';
import {
  advanceStage, applyPathwayReviews, canChangeStage, evaluateGates, initialPathways, readiness, recordSetback, recordWound,
  stagedCarePlanLines, stagedCareTodayTasks, startPathway, suggestPathway, tickGate, pathwayLine, nextStageOf,
  type GateInput, type ProblemPathway,
} from '../stagedCare/pathwayEngine';
import { PATHWAYS, PATHWAY_BY_ID, customTemplate } from '../stagedCare/pathways';
import { tendonStageFor } from '../stagedCare/tendonRehab';
import { culturesFrom, gateInputFrom } from '../stagedCare/gateInputs';
import { buildRulesPlan } from '../clerkingPlan/rulesPlan';
import { formatApprox, normaliseApprox, procedureKinds } from '../stagedCare/vocabulary';
import type { Investigation } from '../../../types';

const doctor = { id: 'd1', role: 'consultant', name: 'Dr Okafor' };
const nurse = { id: 'n1', role: 'nurse', name: 'Nurse Eze' };

/** Maria Nnadi: closed fracture near a TKA; fixed; fixation failed and infected; all implants out, cement spacer in; awaiting infection control. */
const maria = (): PriorTreatment => ({
  treated: 'elsewhere', condition: 'Periprosthetic distal femoral fracture', site: 'Knee', side: 'Left', onset: { value: '2026-06', precision: 'month' },
  interventions: [
    { uid: 'a', type: 'Operation', procedure: 'Total knee arthroplasty', date: { value: '2019', precision: 'year' }, where: 'Another hospital', implantsPlaced: ['Arthroplasty components — TKA'], outcome: ['Healed / united'] },
    {
      uid: 'b', type: 'Operation', procedure: 'Open reduction and internal fixation (plate and screws)', date: { value: '2026-06', precision: 'month' }, where: 'Another hospital',
      facility: 'General Hospital Awka', by: 'Dr A. Obi', implantsPlaced: ['Plate and screws'], opNote: 'Not available',
      outcome: ['Failed fixation (loosening / breakage / loss of reduction)', 'Infection — fracture-related (FRI)'],
    },
    {
      uid: 'c', type: 'Operation', procedure: 'Debridement, implant removal and antibiotic cement spacer', date: { value: '2026-10-12', precision: 'day' }, where: 'Another hospital',
      implantsRemoved: ['Plate and screws', 'Arthroplasty components — TKA'], implantsPlaced: ['Antibiotic-loaded cement spacer'], outcome: ['Improving'],
    },
  ],
  currentState: 'Awaiting infection control before definitive surgery',
});

const MARIA_LABEL = 'Infected failed fixation of a periprosthetic distal femoral fracture, left TKA — after implant removal and antibiotic cement spacer; awaiting infection control before definitive surgery';

const complaint = (id: string, label: string, pt?: PriorTreatment, answers: ComplaintEntry['answers'] = {}): ComplaintEntry =>
  ({ uid: `u_${id}`, complaintId: id, label, duration: { value: 5, unit: 'months' }, answers, priorTreatment: pt });

const clerking = (complaints: ComplaintEntry[], extra: Partial<ClerkingData> = {}): ClerkingData => ({ ...emptyClerking(), complaints, ...extra });

describe('treatment so far: narrative and problem label', () => {
  it("titles Maria Nnadi's problem as a consultant would", () => {
    expect(problemLabel(maria(), 'Complication after previous surgery')).toBe(MARIA_LABEL);
  });

  it('other histories get the right head and "after" clause', () => {
    const tendon: PriorTreatment = {
      treated: 'elsewhere', condition: 'Flexor tendon injury, zone II', site: 'Finger(s) / thumb', side: 'Right',
      interventions: [{ uid: 'x', type: 'Operation', procedure: 'Flexor tendon repair', date: { value: '2026-10', precision: 'month' }, outcome: ['Re-rupture'] }],
    };
    // The failed operation is the head; it is not repeated as "after".
    expect(problemLabel(tendon)).toBe('Re-rupture after repair of a flexor tendon injury, zone II, right finger(s) / thumb');
    const healed: PriorTreatment = { treated: 'here', condition: 'Burn of the left hand', interventions: [{ uid: 'y', type: 'Operation', procedure: 'Split-thickness skin graft', outcome: ['Improving'] }] };
    expect(problemLabel(healed)).toBe('Burn of the left hand — after split-thickness skin graft');
    const nonunion: PriorTreatment = { treated: 'elsewhere', condition: 'Tibial shaft fracture', side: 'Right', site: 'Leg / tibia', interventions: [{ uid: 'z', type: 'Traditional bone-setter treatment', outcome: ['Nonunion'] }] };
    expect(problemLabel(nonunion)).toMatch(/^Nonunion of a tibial shaft fracture, right leg \/ tibia/);
  });

  it('narrative lines start "Previous treatment:", list each step, the implants now in situ and the position', () => {
    const lines = priorTreatmentLines(maria());
    expect(lines[0]).toBe('Previous treatment: treated elsewhere — Total knee arthroplasty 2019; Open reduction and internal fixation (plate and screws) Jun 2026; Debridement, implant removal and antibiotic cement spacer 12 Oct 2026');
    expect(lines).toContain('Original problem: Periprosthetic distal femoral fracture, left knee (from Jun 2026)');
    expect(lines.some(l => l.startsWith('2. Jun 2026 — Operation: Open reduction') && l.includes('General Hospital Awka') && l.includes('by Dr A. Obi') && l.includes('outcome: failed fixation'))).toBe(true);
    expect(lines).toContain('Implants now in situ: antibiotic cement spacer, left knee, since 12 Oct 2026');
    expect(lines).toContain('Current position: awaiting infection control before definitive surgery');
    // The surgeon's name never goes to the AI.
    expect(priorTreatmentLines(maria(), { withBy: false }).join(' ')).not.toContain('Obi');
  });

  it('feeds the clerking note, the PSH, the suggestion list and the AI payload', () => {
    const data = clerking([complaint('previous_surgery_complication', 'Complication after previous surgery', maria())]);
    const note = generateNarrative({ ctx: { ageYears: 67, sex: 'Female' }, data });
    expect(note).toContain('• Previous treatment: treated elsewhere');
    expect(note).toContain('Implants in situ (from the treatment history): antibiotic cement spacer, left knee, since 12 Oct 2026');
    const s = ruleSuggestions(data, { ageYears: 67, sex: 'Female' });
    const prior = s.find(x => x.id === 'rules:prior:u_previous_surgery_complication');
    expect(prior?.text).toBe(MARIA_LABEL);
    expect(prior?.kind).toBe('differential');
    const ai = aiPayload(data, { ageYears: 67, sex: 'Female' });
    expect(JSON.stringify(ai)).toContain('previous_treatment');
    expect(JSON.stringify(ai)).not.toContain('Obi');
  });

  it('implants in situ = placed minus removed, in date order', () => {
    expect(implantsInSitu(maria()).map(i => i.label)).toEqual(['Antibiotic-loaded cement spacer']);
    const unordered = maria();
    unordered.interventions.reverse();
    expect(implantsInSitu(unordered).map(i => i.label)).toEqual(['Antibiotic-loaded cement spacer']);
    expect(priorKeyValues([maria()], 'implant_ever')).toEqual(expect.arrayContaining(['Plate and screws', 'Arthroplasty components — TKA', 'Antibiotic-loaded cement spacer']));
  });

  it('approximate dates and procedure kinds', () => {
    expect(formatApprox({ value: '2026-10-12', precision: 'day' })).toBe('12 Oct 2026');
    expect(formatApprox({ value: '2026-10', precision: 'month' })).toBe('Oct 2026');
    expect(normaliseApprox('2026-10-12', 'month')).toEqual({ value: '2026-10', precision: 'month' });
    expect(procedureKinds('Hunter rod insertion (stage 1 flexor reconstruction)')).toContain('Staged tendon reconstruction');
    expect(procedureKinds('Hunter rod insertion (stage 1 flexor reconstruction)')).not.toContain('Tendon repair');
    expect(procedureKinds('ORIF left distal radius')).toContain('Fracture fixation');
  });

  it('new complaints are searchable', () => {
    expect(COMPLAINT_BY_ID.previous_surgery_complication).toBeTruthy();
    expect(searchComplaints('failed fixation')[0].complaint.id).toBe('previous_surgery_complication');
    expect(searchComplaints('treated elsewhere')[0].complaint.id).toBe('referred_continuing_care');
  });
});

describe('differentials from the treatment history', () => {
  const ctx = { ageYears: 67, sex: 'Female' };
  const ids = (data: ClerkingData) => rankDifferentials(data, ctx).map(d => d.rule.id);

  it('considers FRI and failed fixation for Maria, but not unrelated post-treatment diagnoses', () => {
    // Free-text complaint (no linked diagnoses): everything must come from the history.
    const got = ids(clerking([complaint('other', 'Knee problem after operations', maria())]));
    expect(got).toContain('fracture_related_infection');
    expect(got).toContain('failed_fixation');
    expect(got).not.toContain('tendon_rerupture');
    expect(got).not.toContain('implant_exposure');
    expect(got).not.toContain('graft_failure');
    expect(got).not.toContain('testicular_torsion');
  });

  it('considers tendon re-rupture and adhesions from a hand history, but not FRI / PJI', () => {
    const tendon: PriorTreatment = { treated: 'elsewhere', interventions: [{ uid: 't', type: 'Operation', procedure: 'Flexor tendon repair', outcome: ['Re-rupture'] }] };
    const got = ids(clerking([complaint('other', 'Finger will not bend', tendon)]));
    expect(got).toContain('tendon_rerupture');
    expect(got).not.toContain('fracture_related_infection');
    expect(got).not.toContain('periprosthetic_joint_infection');
    expect(got).not.toContain('failed_fixation');
    const adh: PriorTreatment = { treated: 'here', interventions: [{ uid: 't', type: 'Operation', procedure: 'Flexor tendon repair', outcome: ['Tendon adhesion / stiffness'] }] };
    expect(ids(clerking([complaint('other', 'Stiff finger', adh)]))).toContain('tendon_adhesion');
  });

  it('nothing post-treatment appears without a treatment history', () => {
    const got = ids(clerking([complaint('other', 'Knee pain')]));
    for (const id of ['fracture_related_infection', 'failed_fixation', 'periprosthetic_joint_infection', 'nonunion', 'tendon_rerupture', 'implant_exposure']) expect(got).not.toContain(id);
  });

  it('PJI comes in on a recorded periprosthetic joint infection', () => {
    const pji: PriorTreatment = { treated: 'elsewhere', interventions: [{ uid: 'p', type: 'Operation', procedure: 'Total hip arthroplasty', implantsPlaced: ['Arthroplasty components — THA'], outcome: ['Infection — periprosthetic joint (PJI)'] }] };
    expect(ids(clerking([complaint('other', 'Painful hip replacement', pji)]))).toContain('periprosthetic_joint_infection');
  });
});

describe('implant register', () => {
  const at = '2026-11-03T09:00:00.000Z';
  it('derives Maria\'s register: spacer in situ, plate and TKA removed', () => {
    const reg = deriveImplantRegister({ clerkings: [{ encounterId: 'e1', at, complaints: [complaint('previous_surgery_complication', 'Complication after previous surgery', maria())] }] });
    expect(implantsSummary(reg)).toEqual(['Antibiotic cement spacer, left knee, since 12 Oct 2026']);
    expect(reg.filter(e => e.status === 'removed').map(e => e.type).sort()).toEqual(['Arthroplasty components — TKA', 'Plate and screws']);
    expect(implantText(reg.find(e => e.type === 'Plate and screws')!)).toBe('Plate and screws, left knee, removed 12 Oct 2026');
  });

  it('adds our operations (spacer exchange), and applies corrections and additions', () => {
    const reg = deriveImplantRegister({
      clerkings: [{ encounterId: 'e1', at, complaints: [complaint('previous_surgery_complication', 'Complication', maria())] }],
      surgeries: [
        { id: 's1', procedureName: 'Spacer exchange, left knee', status: 'completed', implantPlaced: true, actualEndTime: '2026-11-20T12:00:00Z' },
        { id: 's2', procedureName: 'ORIF right distal radius', status: 'scheduled', implantPlaced: true },
      ],
      records: [
        { id: 'r1', patientId: 'p1', type: 'Breast implant', site: 'Breast', side: 'Bilateral', status: 'in_situ', placedOn: { value: '2015', precision: 'year' }, authorId: 'd1', createdAt: at, updatedAt: at },
      ],
    });
    const live = implantsSummary(reg);
    expect(live).toContain('Antibiotic cement spacer, left knee, since 20 Nov 2026');
    expect(live).not.toContain('Antibiotic cement spacer, left knee, since 12 Oct 2026');
    expect(live).toContain('Breast implant, bilateral breast, since 2015');
    expect(live.some(l => /radius|Plate/.test(l))).toBe(false); // the scheduled ORIF is not done
    // A correction: the derived spacer was in fact removed.
    const key = reg.find(e => e.source === 'surgery')!.key;
    const corrected = deriveImplantRegister({
      clerkings: [], surgeries: [{ id: 's1', procedureName: 'Spacer exchange, left knee', status: 'completed', implantPlaced: true, actualEndTime: '2026-11-20T12:00:00Z' }],
      records: [{ id: 'r2', patientId: 'p1', derivedKey: key, type: 'Antibiotic-loaded cement spacer', status: 'not_present', authorId: 'd1', createdAt: at, updatedAt: at }],
    });
    expect(implantsSummary(corrected)).toEqual([]);
    expect(corrected[0].status).toBe('not_present');
  });

  it('reads implant types from a procedure name', () => {
    expect(implantTypesFromText('ORIF left distal radius with plate and screws')).toEqual(['Plate and screws']);
    expect(implantTypesFromText('Tissue expander insertion, scalp')).toEqual(['Tissue expander']);
    expect(implantTypesFromText('Intramedullary nailing of the right tibia with locking screws')).toEqual(['Intramedullary nail']);
  });
});

// ── Pathways ───────────────────────────────────────────────────────────────

const iso = (d: string) => new Date(`${d}T09:00:00.000Z`).toISOString();
const mariaPathway = (): ProblemPathway => startPathway({ templateId: 'fri_pji_two_stage', stageId: 'antibiotics', startedAt: iso('2026-10-12'), stageStartedAt: iso('2026-10-12') }, doctor, iso('2026-11-03'));
const labs = (crp: Array<[string, number]>, esr: Array<[string, number]> = []): GateInput => ({
  labs: { crp: crp.map(([d, v]) => ({ at: iso(d), value: v })), esr: esr.map(([d, v]) => ({ at: iso(d), value: v })) },
});

describe('staged pathways: templates', () => {
  it('every template is well formed (unique stage and gate ids, setbacks to real stages, sources cited)', () => {
    expect(PATHWAYS.length).toBeGreaterThanOrEqual(11);
    for (const t of PATHWAYS) {
      expect(t.sources.length, t.id).toBeGreaterThan(0);
      const stageIds = t.stages.map(s => s.id);
      expect(new Set(stageIds).size, t.id).toBe(stageIds.length);
      for (const s of t.stages) {
        expect(s.gates.length, `${t.id}/${s.id}`).toBeGreaterThan(0);
        expect(new Set(s.gates.map(g => g.id)).size, `${t.id}/${s.id}`).toBe(s.gates.length);
        expect(s.goal.length, `${t.id}/${s.id}`).toBeGreaterThan(10);
      }
      for (const sb of t.setbacks) expect(stageIds, `${t.id}/${sb.id}`).toContain(sb.toStageId);
    }
    expect(PATHWAY_BY_ID.fri_pji_two_stage.stages.find(s => s.id === 'antibiotics')?.label).toBe('Infection control (antibiotics)');
  });

  it('custom stages', () => {
    const t = customTemplate('Serial casting', [{ id: 'c1', label: 'Cast 1', days: 7 }, { id: 'c2', label: 'Cast 2' }]);
    expect(t.stages[0].gates.map(g => g.id)).toEqual(['min_days', 'goal_met']);
    expect(t.stages[1].gates.map(g => g.id)).toEqual(['goal_met']);
  });
});

describe('staged pathways: Maria at "Infection control (antibiotics)"', () => {
  it('the history suggests the FRI / PJI two-stage pathway at infection control, from the spacer date', () => {
    const s = suggestPathway(maria(), 'previous_surgery_complication', new Date(iso('2026-11-30')));
    expect(s?.templateId).toBe('fri_pji_two_stage');
    expect(s?.stageId).toBe('antibiotics');
    expect(s?.stageStartedAt?.slice(0, 10)).toBe('2026-10-12');
  });

  it('gates show the CRP / ESR trends; the wound gate waits for the wound state', () => {
    const pw = mariaPathway();
    const input = labs([['2026-10-20', 86], ['2026-11-03', 41], ['2026-11-24', 18]], [['2026-10-20', 95], ['2026-11-03', 70], ['2026-11-24', 52]]);
    const r = evaluateGates(pw, input, iso('2026-11-30'));
    const g = (id: string) => r.find(x => x.gate.id === id)!;
    expect(g('abx_course').met).toBe(true);
    expect(g('abx_course').evidence).toBe('Day 49 of the stage (needs 42)');
    expect(g('crp_falling').met).toBe(true);
    expect(g('crp_falling').evidence).toBe('CRP 86 → 41 → 18 mg/L (20 Oct–24 Nov) — falling');
    expect(g('esr_falling').evidence).toContain('ESR 95 → 70 → 52 mm/h');
    expect(g('wound_healed').met).toBeNull();
    expect(readiness(r).ready).toBe(false);
    expect(pathwayLine(pw, iso('2026-11-30'))).toBe('Fracture-related / periprosthetic joint infection — two-stage — Infection control (antibiotics), day 49 (typically 42–84 days)');

    const healed = recordWound(pw, { healed: true, sinus: false }, iso('2026-11-30'));
    const r2 = readiness(evaluateGates(healed, input, iso('2026-11-30')));
    expect(r2.ready).toBe(true);
    expect(r2.metPhrases).toEqual(expect.arrayContaining(['antibiotic course done', 'CRP falling', 'wound healed']));
  });

  it('a rising CRP, a sinus or too few results keep the gate shut', () => {
    const pw = recordWound(mariaPathway(), { healed: false, sinus: true }, iso('2026-11-30'));
    const r = evaluateGates(pw, labs([['2026-10-20', 40], ['2026-11-24', 62]]), iso('2026-11-30'));
    expect(r.find(x => x.gate.id === 'crp_falling')!.met).toBe(false);
    expect(r.find(x => x.gate.id === 'wound_healed')!.evidence).toMatch(/^Sinus \/ drainage present/);
    const one = evaluateGates(mariaPathway(), labs([['2026-11-24', 62]]), iso('2026-11-30'));
    expect(one.find(x => x.gate.id === 'crp_falling')!.met).toBeNull();
    // Results before the stage began do not count.
    const before = evaluateGates(mariaPathway(), labs([['2026-09-01', 90], ['2026-09-20', 50]]), iso('2026-11-30'));
    expect(before.find(x => x.gate.id === 'crp_falling')!.met).toBeNull();
  });

  it('holiday stage: CRP normal ×2 needs two results at least a week apart', () => {
    let pw = advanceStage(mariaPathway(), { note: '6 weeks of rifampicin + levofloxacin completed' }, doctor, iso('2026-11-30'));
    expect(pw.stageId).toBe('holiday');
    const g = (input: GateInput) => evaluateGates(pw, input, iso('2026-12-14')).find(x => x.gate.id === 'crp_normal_x2')!;
    expect(g(labs([['2026-12-01', 8], ['2026-12-03', 6]])).met).toBeNull();
    const ok = g(labs([['2026-12-01', 8], ['2026-12-03', 6], ['2026-12-10', 7]]));
    expect(ok.met).toBe(true);
    expect(ok.evidence).toBe('CRP 6 (3 Dec), 7 (10 Dec) mg/L — normal ×2');
    expect(g(labs([['2026-12-01', 8], ['2026-12-10', 14]])).met).toBe(false);
    // A doctor may confirm a gate the record cannot show; it is marked as an override when the check said no.
    pw = tickGate(pw, 'crp_normal_x2', true, doctor, iso('2026-12-14'));
    const t = evaluateGates(pw, labs([['2026-12-10', 14]]), iso('2026-12-14')).find(x => x.gate.id === 'crp_normal_x2')!;
    expect(t.met).toBe(true);
    expect(t.overridden).toBe(true);
  });

  it('only a doctor changes the stage; a setback goes back to the stage it names', () => {
    expect(canChangeStage(nurse)).toBe(false);
    expect(canChangeStage(doctor)).toBe(true);
    expect(() => startPathway({ templateId: 'fri_pji_two_stage' }, nurse, iso('2026-11-30'))).toThrow(/doctor/);
    expect(() => advanceStage(mariaPathway(), {}, nurse, iso('2026-11-30'))).toThrow(/doctor/);
    expect(() => tickGate(mariaPathway(), 'abx_course', true, nurse, iso('2026-11-30'))).toThrow(/doctor/);
    const back = recordSetback(mariaPathway(), { setbackId: 'persistent_infection', note: 'Sinus reopened' }, doctor, iso('2026-11-30'));
    expect(back.stageId).toBe('debridement_spacer');
    expect(back.history[back.history.length - 1].note).toBe('Persistent infection — repeat debridement and spacer exchange — Sinus reopened');
    expect(back.ticks).toEqual({});
    // The last stage completes the pathway.
    let pw = mariaPathway();
    while (nextStageOf(pw)) pw = advanceStage(pw, {}, doctor, iso('2026-12-01'));
    expect(advanceStage(pw, {}, doctor, iso('2026-12-01')).status).toBe('completed');
  });
});

describe('staged pathways: signing', () => {
  const problem = (over: Partial<ClinicalProblem> = {}): ClinicalProblem => ({
    id: 'e1|rules:prior:u_x', patientId: 'p1', encounterId: 'e1', suggestionId: 'rules:prior:u_x', label: MARIA_LABEL, reasons: [], dangerous: false,
    status: 'active', createdAt: iso('2026-11-03'), updatedAt: iso('2026-11-03'), ...over,
  });

  it('a signed initial clerking starts the proposed pathway on the problem accepted from the history', () => {
    const c = complaint('x', 'Complication after previous surgery', { ...maria(), pathway: { templateId: 'fri_pji_two_stage', stageId: 'antibiotics', stageStartedAt: iso('2026-10-12') } });
    c.uid = 'u_x';
    const r = initialPathways({ id: 'e1', patientId: 'p1', complaints: [c] }, [problem()], doctor, iso('2026-11-03'));
    expect(r.problems[0].pathway?.stageId).toBe('antibiotics');
    expect(r.problems[0].pathway?.stageStartedAt).toBe(iso('2026-10-12'));
    expect(r.entries[0].intervention).toBe('Staged care started: Fracture-related / periprosthetic joint infection — two-stage — Infection control (antibiotics)');
    // A nurse cannot sign, so nothing starts.
    expect(initialPathways({ id: 'e1', patientId: 'p1', complaints: [c] }, [problem()], nurse, iso('2026-11-03')).problems).toEqual([]);
  });

  it('a signed follow-up applies the wound, ticks and stage change in the signer\'s name, once', () => {
    const p = problem({ pathway: mariaPathway() });
    const reviews = [{
      problemId: p.id, label: p.label, templateId: 'fri_pji_two_stage', stageId: 'antibiotics',
      wound: { healed: 'Healed' as const, sinus: 'No' as const }, action: { kind: 'advance' as const, note: 'CRP normalising, wound healed' },
    }];
    const r = applyPathwayReviews({ id: 'f1', patientId: 'p1', reviews }, [p], doctor, iso('2026-11-30'));
    expect(r.problems[0].pathway?.stageId).toBe('holiday');
    expect(r.problems[0].pathway?.wound?.healed).toBe(true);
    expect(r.entries.map(e => e.intervention)).toEqual(['Stage advanced: Infection control (antibiotics) → Antibiotic holiday and infection-control check']);
    expect(r.entries[0].authorName).toBe('Dr Okafor');
    expect(r.entries[0].id).toBe('f1|pathway|e1|rules:prior:u_x|0');
    // Again with the result: no second advance.
    const again = applyPathwayReviews({ id: 'f1', patientId: 'p1', reviews }, r.problems, doctor, iso('2026-11-30'));
    expect(again.entries).toEqual([]);
    // Another patient's problem is ignored.
    expect(applyPathwayReviews({ id: 'f2', patientId: 'p2', reviews }, [p], doctor, iso('2026-11-30')).problems).toEqual([]);
  });

  it('the follow-up note says what was proposed', () => {
    const fu = { ...emptyFollowUp(), pathways: [{ problemId: 'x', label: 'Infected failed fixation', templateId: 'fri_pji_two_stage', stageId: 'antibiotics', action: { kind: 'advance' as const } }] };
    expect(generateFollowUpNarrative(fu)).toContain('• Infected failed fixation: stage: Infection control (antibiotics) · PROPOSED: advance to Antibiotic holiday and infection-control check');
  });
});

describe('staged pathways: plan and Today', () => {
  it('proposes gate investigations while the gates are open, and the next stage when they are met', () => {
    const open = stagedCarePlanLines([{ problemLabel: 'Maria problem', templateId: 'fri_pji_two_stage', stageId: 'antibiotics', ready: false, unmet: ['Wound healed — no sinus, drainage or dehiscence'] }]);
    expect(open.filter(l => l.section === 'investigations').map(l => l.test?.id)).toEqual(['esr_crp', 'fbc', 'eucr']);
    expect(open.some(l => l.section === 'monitoring' && l.text.includes('Wound healed'))).toBe(true);
    expect(open.find(l => l.section === 'follow_up')?.followUp?.days).toBe(14);
    const ready = stagedCarePlanLines([{ problemLabel: 'Maria problem', templateId: 'fri_pji_two_stage', stageId: 'holiday', ready: true, met: ['CRP normal ×2', 'wound healed'] }]);
    expect(ready.filter(l => l.section === 'procedures')[0].text).toMatch(/^Definitive reconstruction/);
    expect(ready.find(l => l.section === 'problems')?.text).toContain('ready for Stage 2: definitive reconstruction');
  });

  it('the rules plan carries the staged lines (follow-up: evaluated; initial: from the complaint)', () => {
    const data = clerking([complaint('previous_surgery_complication', 'Complication after previous surgery', maria())], {
      stagedCare: [{ problemLabel: MARIA_LABEL, templateId: 'fri_pji_two_stage', stageId: 'antibiotics', ready: false }],
    });
    const plan = buildRulesPlan({ data, ctx: { ageYears: 67, sex: 'Female' } });
    const staged = plan.lines.filter(l => l.id.includes('staged_'));
    expect(staged.length).toBeGreaterThan(2);
    expect(staged[0].source.label).toBe('Fracture-related / periprosthetic joint infection — two-stage pathway');
    const initial = clerking([complaint('x', 'Complication', { ...maria(), pathway: { templateId: 'fri_pji_two_stage', stageId: 'antibiotics' } })]);
    expect(buildRulesPlan({ data: initial, ctx: {} }).lines.some(l => l.id.startsWith('inv:staged_'))).toBe(true);
  });

  it('Today: "Ready for …?" when the gates are met, and the stage review when it is due', () => {
    const ready = recordWound(mariaPathway(), { healed: true, sinus: false }, iso('2026-11-30'));
    const input = labs([['2026-10-20', 86], ['2026-11-03', 41], ['2026-11-24', 18]]);
    const tasks = stagedCareTodayTasks({
      problems: [
        { id: 'a', patientId: 'p1', label: 'Maria', status: 'active', pathway: ready },
        { id: 'b', patientId: 'p2', label: 'Hand', status: 'active', pathway: startPathway({ templateId: 'flexor_tendon_rehab', startedAt: iso('2026-11-01') }, doctor, iso('2026-11-01')) },
        { id: 'c', patientId: 'p3', label: 'Closed', status: 'resolved', pathway: ready },
      ],
      gateInput: pid => (pid === 'p1' ? input : {}), today: '2026-11-30', now: new Date(iso('2026-11-30')),
    });
    expect(tasks.map(t => t.title)).toEqual(['Ready for Antibiotic holiday and infection-control check?', 'Staged care review due — Weeks 0–3: protective splint and protected active motion']);
    expect(tasks[0].why).toContain('CRP falling');
    expect(tasks[1].dueDay).toBe('2026-11-08');
  });
});

describe('tendon rehabilitation week', () => {
  it('flexor: week and phase from the repair date', () => {
    const w = tendonStageFor('flexor', new Date(2026, 10, 1), new Date(2026, 10, 30));
    expect(w.day).toBe(29);
    expect(w.weekOf).toBe(5);
    expect(w.stageId).toBe('w3_6');
    expect(w.next).toEqual({ stageId: 'w6_8', label: 'Weeks 6–8: splint discarded, light functional use', inDays: 13 });
    expect(tendonStageFor('flexor', new Date(2026, 10, 1), new Date(2026, 10, 1)).stageId).toBe('w0_3');
    expect(tendonStageFor('flexor', new Date(2026, 10, 1), new Date(2026, 10, 21)).stageId).toBe('w0_3');
    expect(tendonStageFor('flexor', new Date(2026, 10, 1), new Date(2026, 10, 22)).stageId).toBe('w3_6');
    const late = tendonStageFor('flexor', new Date(2026, 6, 1), new Date(2026, 10, 1));
    expect(late.stageId).toBe('outcome');
    expect(late.tenolysisWindow).toBe(true);
  });

  it('extensor: mallet protects for 8 weeks', () => {
    // Day 35: out of the splint after an ordinary extensor repair, still splinted for a mallet.
    expect(tendonStageFor('extensor', new Date(2026, 9, 1), new Date(2026, 10, 5)).stageId).toBe('mobilise');
    expect(tendonStageFor('extensor', new Date(2026, 9, 1), new Date(2026, 10, 5), { mallet: true }).stageId).toBe('protect');
    expect(tendonStageFor('extensor', new Date(2026, 9, 1), new Date(2026, 10, 15)).stageId).toBe('strengthen');
  });

  it('a recent flexor repair in the history suggests the rehab pathway at the right phase', () => {
    const pt: PriorTreatment = { treated: 'elsewhere', interventions: [{ uid: 'r', type: 'Operation', procedure: 'Flexor tendon repair', date: { value: '2026-11-01', precision: 'day' } }] };
    const s = suggestPathway(pt, 'hand_injury', new Date(2026, 10, 30));
    expect(s?.templateId).toBe('flexor_tendon_rehab');
    expect(s?.stageId).toBe('w3_6');
  });
});

describe('gate inputs from investigations', () => {
  const inv = (over: Partial<Investigation>): Investigation => ({
    id: 'i', patientId: 'p1', hospitalId: 'h', type: 'other', category: 'laboratory', priority: 'routine', status: 'completed', requestedBy: 'u', requestedAt: new Date(),
    createdAt: new Date(), updatedAt: new Date(), ...over,
  } as Investigation);

  it('CRP / ESR series and culture results', () => {
    const invs = [
      inv({ id: 'c1', name: 'CRP', results: [{ parameter: 'CRP', value: 86, unit: 'mg/L', resultDate: new Date(iso('2026-10-20')) }] }),
      inv({ id: 'c2', name: 'CRP', results: [{ parameter: 'C-reactive protein', value: '4.1', unit: 'mg/dL', resultDate: new Date(iso('2026-11-03')) }] }),
      inv({ id: 'm1', name: 'Aspirate culture', category: 'microbiology', results: [{ parameter: 'Culture', value: 'No growth after 5 days', resultDate: new Date(iso('2026-11-25')) }] }),
      inv({ id: 'm2', name: 'Wound swab M/C/S', category: 'microbiology', results: [{ parameter: 'Culture', value: 'Staphylococcus aureus isolated', resultDate: new Date(iso('2026-10-15')) }] }),
    ];
    const g = gateInputFrom(invs);
    expect(g.labs?.crp?.map(p => p.value)).toEqual([86, 41]);
    expect(culturesFrom(invs).map(c => c.result)).toEqual(['positive', 'negative']);
  });
});
