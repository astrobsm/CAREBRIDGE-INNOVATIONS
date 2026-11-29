/**
 * Stage D: risk assessments (Caprini, Braden) and adverse events — the pure
 * modules: prefill from the clerking, band → plan lines, the reassessment
 * schedule, series and change, adverse-event flags and contraindications.
 */
import { describe, it, expect } from 'vitest';
import { emptyClerking } from '../../clinical/clerking/engine';
import type { ClerkingData } from '../../clinical/clerking/types';
import {
  bandOf, bradenPrefill, capriniBand, bradenBand, capriniPrefill, scoreBradenScores, scoreCapriniTicks,
} from '../scoring';
import { pressurePlanLines, vtePlanLines } from '../planLines';
import {
  buildRiskRecord, changeOf, reassessmentDue, riskRecordId, riskTimelineItems, riskTodayTasks, seriesOf,
} from '../riskAssessments';
import {
  adverseEventTasks, allergyTextOf, commonEffectsFor, confirmedReactions, heparinReaction, isRedFlag, newAdverseEvent,
  reactionWarningsFor, reviewAdverseEvent, withAllergy, AdverseEventError,
} from '../adverseEvents';
import { clerkingRiskRows, prefillFromLast, riskNarrative, riskSummary } from '../clerkingRisk';
import type { AdverseEvent, RiskContext, RiskScoreType } from '../records';
import type { CalculatorResult } from '../../../types';

const DOSE = /\b\d+(\.\d+)?\s*(mg|units|iu|ml)\b/i;
let n = 0;
const uuid = () => `u${++n}`;
const NOW = '2026-11-29T09:00:00.000Z';
const by = { id: 'd1', name: 'Dr Obi', role: 'plastic_surgeon' };

function clerk(patch: (d: ClerkingData) => void): ClerkingData {
  const d = emptyClerking();
  patch(d);
  return d;
}

function row(type: RiskScoreType, score: number, at: string, context: RiskContext = 'ward_round', extra: Partial<CalculatorResult> = {}): CalculatorResult {
  return { ...buildRiskRecord({ type, score, patientId: 'p1', context, at, by }, uuid, at), ...extra };
}

// ── Prefill ────────────────────────────────────────────────────────────────

describe('Caprini prefill from the clerking', () => {
  it('ticks what the clerking documents, with the reason, and nothing it does not', () => {
    const d = clerk(d => {
      d.vitals = { weight: 100, height: 170 };
      d.history.pmh = { thromboembolism: { status: 'Yes' }, cancer: { status: 'Yes', treatment: ['Chemotherapy'] }, asthma_copd: { status: 'No' } };
      d.history.social = { mobility: 'Bed-bound' };
      d.history.gyn = { contraception: 'Combined pill (oestrogen — VTE risk)', pregnancy_possible: 'No' };
      d.history.family = { family_conditions: ['Blood clots'] };
    });
    const p = capriniPrefill(d, { ageYears: 45, sex: 'Female' }, { category: 'major', name: 'Free ALT flap' });
    expect(p.ticks).toEqual({
      bmi30Plus: true, ocp: true, bedridden: true, cancer: true, chemotherapy: true, previousDVT: true, familyHistory: true, majorSurgery: true,
    });
    expect(p.reasons.bmi30Plus).toMatch(/BMI 34\.6/);
    expect(p.reasons.majorSurgery).toMatch(/Free ALT flap/);
    expect(p.ticks.lungDisease).toBeUndefined();
    expect(p.ticks.pregnancy).toBeUndefined();
  });

  it('a minor booked operation is minor surgery; nothing booked ticks no surgery', () => {
    expect(capriniPrefill(emptyClerking(), {}, { category: 'minor' }).ticks).toEqual({ minorSurgery: true });
    expect(capriniPrefill(emptyClerking(), {}, null).ticks).toEqual({});
  });

  it('scores through the hub engine with the age band (65: +2, previous DVT +3, major surgery +2 → 7, high)', () => {
    const s = scoreCapriniTicks(65, { previousDVT: true, majorSurgery: true });
    expect(s).toMatchObject({ score: 7, band: 'high' });
    expect(scoreCapriniTicks(null, { previousDVT: true })).toBeNull();
  });
});

describe('Braden prefill and score', () => {
  it('fills activity, mobility, friction, sensory and nutrition from the clerking; moisture stays unscored', () => {
    const d = clerk(d => { d.history.social = { mobility: 'Bed-bound', diet: 'Poor intake' }; d.vitals = { consciousness: 'Alert' }; });
    const p = bradenPrefill(d);
    expect(p.scores).toEqual({ activity: 1, mobility: 2, frictionShear: 2, sensoryPerception: 4, nutrition: 2 });
    expect(scoreBradenScores(p.scores)).toBeNull();
    expect(scoreBradenScores({ ...p.scores, moisture: 3 })).toEqual({ score: 14, band: 'moderate' });
  });

  it('bands', () => {
    expect([0, 1, 2, 3, 4, 5, 8, 9].map(capriniBand)).toEqual(['very_low', 'low', 'low', 'moderate', 'moderate', 'high', 'high', 'very_high']);
    expect([23, 19, 18, 15, 14, 13, 12, 10, 9, 6].map(bradenBand)).toEqual(['no_risk', 'no_risk', 'mild', 'mild', 'moderate', 'moderate', 'high', 'high', 'very_high', 'very_high']);
  });
});

// ── Plan lines ─────────────────────────────────────────────────────────────

describe('Caprini band → VTE prophylaxis plan line', () => {
  const texts = (score: number, ageYears: number | null, c = {}) => vtePlanLines({ score, band: capriniBand(score), ageYears, c }).map(l => l.text);

  it('0: mobilise; 1–2: mechanical; 3+: pharmacological per local protocol plus mechanical — never a dose', () => {
    expect(texts(0, 40)[0]).toMatch(/Early mobilisation/);
    expect(texts(2, 40)[0]).toMatch(/^Mechanical prophylaxis/);
    const mod = texts(4, 40);
    expect(mod[0]).toMatch(/Pharmacological VTE prophylaxis per local protocol — LMWH \(the unit's usual agent is enoxaparin\); the prescriber writes the dose/);
    expect(mod[1]).toMatch(/^Mechanical prophylaxis/);
    expect(mod.some(t => /extended/i.test(t))).toBe(false);
    expect(texts(6, 40).some(t => /extended prophylaxis/i.test(t))).toBe(true);
    for (const s of [0, 1, 3, 5, 9]) for (const t of texts(s, 40)) expect(t).not.toMatch(DOSE);
  });

  it('a contraindication (active bleeding, intracranial bleed, platelets < 50) gives mechanical only, urgent', () => {
    for (const c of [{ activeBleeding: true }, { intracranialBleed: true }, { thrombocytopenia: true }, { bleedingDisorder: true }]) {
      const lines = vtePlanLines({ score: 6, band: 'high', ageYears: 50, c });
      expect(lines).toHaveLength(1);
      expect(lines[0].text).toMatch(/Pharmacological prophylaxis is contraindicated/);
      expect(lines[0].text).not.toMatch(/per local protocol/);
      expect(lines[0].urgency).toBe('urgent');
    }
  });

  it('heparin barred: no heparin of any kind; already anticoagulated: nothing extra', () => {
    expect(texts(5, 50, { heparinBarred: true })[0]).toMatch(/no LMWH, unfractionated heparin/);
    expect(texts(5, 50, { anticoagulated: true })[0]).toMatch(/Already anticoagulated/);
  });

  it('a child under 16: no routine pharmacological prophylaxis and no dose, whatever the score', () => {
    for (const s of [0, 3, 9]) {
      const t = texts(s, 12);
      expect(t).toHaveLength(1);
      expect(t[0]).toMatch(/No routine pharmacological VTE prophylaxis/);
      expect(t[0]).not.toMatch(DOSE);
    }
  });

  it('arterial disease: IPC, not stockings; kidney disease: the prescriber adjusts', () => {
    const t = texts(4, 60, { arterialDisease: true, ckd: true });
    expect(t[0]).toMatch(/kidney disease: the prescriber adjusts/);
    expect(t[1]).toMatch(/intermittent pneumatic compression — not anti-embolism stockings/);
  });
});

describe('Braden ≤ 18 → pressure-injury prevention bundle', () => {
  const lines = (score: number, scores = {}) => pressurePlanLines({ score, band: bradenBand(score), scores });
  it('repositioning interval by band', () => {
    expect(lines(17)[0].text).toMatch(/every 2–4 hours/);
    expect(lines(13)[0].text).toMatch(/every 2 hours/);
    expect(lines(11)[0].text).toMatch(/every 1–2 hours/);
    expect(lines(8)[0].text).toMatch(/every hour/);
    expect(lines(19)).toEqual([]);
  });
  it('surface, skin inspection, moisture, nutrition referral and friction where the subscales are low', () => {
    const t = lines(12, { moisture: 2, nutrition: 2, frictionShear: 1, mobility: 2 }).map(l => l.text).join('\n');
    expect(t).toMatch(/alternating-pressure/);
    expect(t).toMatch(/Skin inspection at every repositioning/);
    expect(t).toMatch(/Moisture management/);
    expect(t).toMatch(/Nutrition referral \(dietitian\)/);
    expect(t).toMatch(/slide sheets/);
    expect(lines(17, { nutrition: 3 }).some(l => /Nutrition referral/.test(l.text))).toBe(false);
  });
});

// ── Series, change, schedule ───────────────────────────────────────────────

describe('series and change', () => {
  it('orders oldest first; Braden falling is worse, Caprini rising is worse', () => {
    const rows = [row('braden', 14, '2026-11-28T08:00:00Z'), row('braden', 17, '2026-11-26T08:00:00Z'), row('caprini', 3, '2026-11-26T08:00:00Z'), row('caprini', 6, '2026-11-28T08:00:00Z')];
    const b = seriesOf(rows, 'braden');
    expect(b.map(p => p.score)).toEqual([17, 14]);
    expect(changeOf(b)).toMatchObject({ delta: -3, direction: 'worse', bandChanged: true });
    expect(changeOf(seriesOf(rows, 'caprini'))).toMatchObject({ delta: 3, direction: 'worse' });
    expect(changeOf(seriesOf([row('braden', 12, '2026-11-26T08:00:00Z'), row('braden', 16, '2026-11-27T08:00:00Z')], 'braden'))?.direction).toBe('better');
  });

  it('the record carries the score as text and number, the band, the context and a stable id when given', () => {
    const r = buildRiskRecord({ id: riskRecordId('caprini', 'pre_op', 's1'), type: 'caprini', score: 5, patientId: 'p1', context: 'pre_op', surgeryId: 's1', at: NOW, by }, uuid, NOW);
    expect(r).toMatchObject({ id: 'risk-caprini-pre_op-s1', calculatorType: 'caprini', resultValue: '5', score: 5, band: 'high', riskLevel: 'high', context: 'pre_op', surgeryId: 's1', calculatedBy: 'd1' });
    expect(buildRiskRecord({ type: 'braden', score: 17, patientId: 'p1', context: 'ward_round', at: NOW, by }, uuid, NOW).riskLevel).toBe('low');
  });

  it('timeline: the first of each kind and every band change', () => {
    const items = riskTimelineItems('p1', [row('braden', 20, '2026-11-20T08:00:00Z'), row('braden', 19, '2026-11-21T08:00:00Z'), row('braden', 14, '2026-11-22T08:00:00Z')]);
    expect(items.map(i => i.title)).toEqual(['Braden 20 — no risk', 'Braden worse: no risk → moderate risk (14)']);
  });
});

describe('reassessment schedule (inpatients)', () => {
  const admission = { id: 'a1', patientId: 'p1', admissionDate: '2026-11-25T10:00:00', status: 'active' };
  const due = (records: CalculatorResult[], extra: Partial<Parameters<typeof reassessmentDue>[0]> = {}) =>
    reassessmentDue({ records, admission, today: '2026-11-29', ...extra });

  it('nothing for an outpatient or a discharged admission', () => {
    expect(reassessmentDue({ records: [], admission: null, today: '2026-11-29' })).toEqual([]);
    expect(due([], { admission: { ...admission, status: 'discharged' } })).toEqual([]);
  });

  it('none since admission: Braden and Caprini due on the admission day (overdue now)', () => {
    const d = due([row('caprini', 2, '2026-11-01T10:00:00', 'registration')]);
    expect(d.find(x => x.type === 'braden')).toMatchObject({ reason: 'admission', dueDay: '2026-11-25' });
    expect(d.find(x => x.type === 'caprini')).toMatchObject({ reason: 'admission', dueDay: '2026-11-25', title: 'Caprini due — on admission' });
  });

  it('Braden daily: due the day after the last; Caprini weekly after the last', () => {
    const d = due([row('braden', 15, '2026-11-28T09:00:00'), row('caprini', 4, '2026-11-25T12:00:00', 'admission')]);
    expect(d.find(x => x.type === 'braden')).toMatchObject({ reason: 'daily', dueDay: '2026-11-29' });
    expect(d.find(x => x.type === 'caprini')).toMatchObject({ reason: 'weekly', dueDay: '2026-12-02' });
  });

  it('before surgery: due the day before unless one was done in the 2 days before; after surgery: the day after', () => {
    const base = [row('braden', 15, '2026-11-29T09:00:00'), row('caprini', 4, '2026-11-25T12:00:00', 'admission')];
    const op = { id: 's1', patientId: 'p1', scheduledDate: '2026-11-30T08:00:00', status: 'scheduled', procedureName: 'Split-skin graft' };
    expect(due(base, { surgeries: [op] }).find(x => x.reason === 'pre_op')).toMatchObject({ dueDay: '2026-11-29', title: 'Caprini due — pre-op', surgeryId: 's1' });
    expect(due([...base, row('caprini', 5, '2026-11-29T08:00:00', 'pre_op')], { surgeries: [op] }).find(x => x.reason === 'pre_op')).toBeUndefined();
    const done = { ...op, scheduledDate: '2026-11-27T08:00:00', status: 'completed', actualEndTime: '2026-11-27T11:00:00' };
    expect(due(base, { surgeries: [done] }).find(x => x.reason === 'post_op')).toMatchObject({ dueDay: '2026-11-28', title: 'Caprini due — post-op' });
    expect(due([...base, row('caprini', 6, '2026-11-28T09:00:00', 'post_op')], { surgeries: [done] }).find(x => x.reason === 'post_op')).toBeUndefined();
  });

  it('children: no Caprini under 16, no Braden under 8', () => {
    expect(due([], { ageYears: 12 }).map(x => x.type)).toEqual(['braden']);
    expect(due([], { ageYears: 5 })).toEqual([]);
  });

  it('Today tasks link to the ward round', () => {
    const t = riskTodayTasks({ admissions: [admission], records: [], today: '2026-11-29' });
    expect(t.map(x => x.title).sort()).toEqual(['Braden due', 'Caprini due — on admission']);
    expect(t[0]).toMatchObject({ source: 'risk_reassessment', patientId: 'p1', href: '/patients/p1?tab=ward_round' });
  });
});

// ── Adverse events ─────────────────────────────────────────────────────────

const ae = (patch: Partial<Parameters<typeof newAdverseEvent>[0]> = {}): AdverseEvent => newAdverseEvent({
  patientId: 'p1', kind: 'medication', drug: 'Tab. Ibuprofen 400mg', effects: ['Rash'], severity: 'moderate', action: 'stopped', onsetAt: NOW, ...patch,
}, { id: 'n1', name: 'Nurse Eze', role: 'nurse' }, uuid, NOW);

describe('adverse events', () => {
  it('validates, resolves the drug key, and starts as reported', () => {
    const e = ae();
    expect(e).toMatchObject({ status: 'reported', drugKey: 'ibuprofen', reportedBy: 'n1' });
    expect(() => ae({ effects: [], description: '' })).toThrow(AdverseEventError);
    expect(() => ae({ drug: '' })).toThrow(/Which medicine/);
    expect(newAdverseEvent({ patientId: 'p1', kind: 'intervention', interventionType: 'contrast', effects: ['Urticaria'], severity: 'mild', action: 'treated', onsetAt: NOW }, by, uuid, NOW).intervention).toBe('Contrast medium');
  });

  it('quick picks come from the drug database', () => {
    expect(commonEffectsFor('Tab. Paracetamol 1g').common.length).toBeGreaterThan(0);
  });

  it('severe → red flag and a Today task until a doctor reviews it; mild → neither', () => {
    const severe = ae({ severity: 'severe' });
    expect(isRedFlag(severe)).toBe(true);
    expect(adverseEventTasks([severe, ae()])).toHaveLength(1);
    expect(adverseEventTasks([severe])[0]).toMatchObject({ source: 'adverse_event', title: expect.stringMatching(/Severe reaction to Tab\. Ibuprofen/), dueDay: expect.stringMatching(/^2026-11-29$/) });
    const reviewed = reviewAdverseEvent(severe, { confirmed: true }, by, true, NOW).event;
    expect(adverseEventTasks([reviewed])).toHaveLength(0);
  });

  it('only a doctor confirms; the allergy list gains it only when confirmed AND chosen — never automatically', () => {
    const e = ae({ severity: 'severe' });
    expect(() => reviewAdverseEvent(e, { confirmed: true, addToAllergies: true }, { id: 'n1', role: 'nurse' }, false, NOW)).toThrow(/Only a doctor/);
    expect(reviewAdverseEvent(e, { confirmed: true }, by, true, NOW).allergyText).toBeNull();
    expect(reviewAdverseEvent(e, { confirmed: false, addToAllergies: true }, by, true, NOW)).toMatchObject({ allergyText: null, event: { status: 'refuted' } });
    const r = reviewAdverseEvent(e, { confirmed: true, addToAllergies: true }, by, true, NOW);
    expect(r.event).toMatchObject({ status: 'confirmed', addedToAllergies: true, reviewedBy: 'd1' });
    expect(r.allergyText).toBe(allergyTextOf(e, NOW));
    expect(withAllergy(['NKDA'], r.allergyText!)).toEqual([r.allergyText]);
    expect(withAllergy([r.allergyText!], r.allergyText!)).toHaveLength(1);
  });

  it('confirmed reactions become warnings for the same medicine (by brand too); unconfirmed ones do not', () => {
    const conf = reviewAdverseEvent(ae({ drug: 'Clexane 40mg', severity: 'life_threatening', effects: ['Thrombocytopenia'] }), { confirmed: true }, by, true, NOW).event;
    const reactions = confirmedReactions([conf, ae()]);
    expect(reactions).toHaveLength(1);
    const w = reactionWarningsFor(reactions, ['Enoxaparin 40 mg SC', 'Paracetamol 1 g']);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ drug: 'Enoxaparin 40 mg SC', contraindicated: true });
    expect(heparinReaction(reactions)).toBe(true);
  });
});

// ── The clerking block ─────────────────────────────────────────────────────

describe('clerking risk block', () => {
  const rs = { ageYears: 62, caprini: { ticks: { majorSurgery: true, previousDVT: true } }, braden: { scores: { sensoryPerception: 4, moisture: 2, activity: 2, mobility: 2, nutrition: 2, frictionShear: 2 } } };

  it('note lines, summary phrases and plan lines; a confirmed heparin reaction bars heparin', () => {
    const s = riskSummary({ rs, ageYears: 62 });
    expect(s.phrases).toEqual(['Caprini 7 (high VTE risk)', 'Braden 14 (moderate risk)']);
    expect(riskNarrative(s)).toMatch(/RISK ASSESSMENTS\n• Caprini VTE risk: 7 — high/);
    expect(s.plan.some(l => /per local protocol/.test(l.text))).toBe(true);
    expect(s.plan.some(l => /every 2 hours/.test(l.text))).toBe(true);
    const reaction = confirmedReactions([reviewAdverseEvent(ae({ drug: 'Enoxaparin', severity: 'severe' }), { confirmed: true }, by, true, NOW).event]);
    const barred = riskSummary({ rs, ageYears: 62, reactions: reaction });
    expect(barred.plan[0].text).toMatch(/non-heparin agent/);
    expect(riskNarrative(barred)).toMatch(/Confirmed adverse reaction: Enoxaparin/);
  });

  it('rows at signing: stable ids per encounter, context by kind; nothing when not scored', () => {
    const rows = clerkingRiskRows({ id: 'e1', patientId: 'p1', kind: 'follow_up', data: { riskScores: rs } }, by, NOW, uuid);
    expect(rows.map(r => [r.id, r.context, r.score])).toEqual([['risk-caprini-follow_up-e1', 'follow_up', 7], ['risk-braden-follow_up-e1', 'follow_up', 14]]);
    expect(rows[0].inputValues).toMatchObject({ majorSurgery: true, previousDVT: true, ageYears: 62 });
    expect(clerkingRiskRows({ id: 'e1', patientId: 'p1', kind: 'initial', data: {} }, by, NOW, uuid)).toEqual([]);
    expect(clerkingRiskRows({ id: 'e1', patientId: 'p1', kind: 'initial', data: { riskScores: { caprini: { ticks: {}, notAssessed: true } } } }, by, NOW, uuid)).toEqual([]);
  });

  it('a follow-up starts from the last stored values', () => {
    const last = { caprini: { inputs: { previousDVT: true, ageYears: 62 }, score: 6, at: NOW }, braden: { inputs: { sensoryPerception: 3, moisture: 3, activity: 3, mobility: 3, nutrition: 3, frictionShear: 2 }, score: 17, at: NOW } };
    const p = prefillFromLast(last);
    expect(p.caprini?.ticks).toEqual({ previousDVT: true });
    expect(p.braden?.scores).toEqual(last.braden.inputs);
    expect(p.previous).toEqual({ caprini: { score: 6, at: NOW }, braden: { score: 17, at: NOW } });
  });

  it('bandOf follows the scale', () => {
    expect(bandOf('caprini', 9)).toBe('very_high');
    expect(bandOf('braden', 9)).toBe('very_high');
  });
});
