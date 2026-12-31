/**
 * The sickle cell leg ulcer engine: every numeric rule and gate of the
 * owner's protocol v1.0 (with the 25 Dec 2026 voxelotor correction).
 * Fictional patients only.
 */
import { describe, it, expect } from 'vitest';
import {
  abpiForLeg, compressionBand, cupSchedule, evaluateSickleUlcer, fluidRangeFor, trendCells, TREND_HEADERS,
  type ScuInput, type ScuMeasurement,
} from '../engine';
import { checkDay, scuMealPlan } from '../mealDays';
import { scuProtocolReport } from '../report';
import { VOXELOTOR } from '../protocol';

const NOW = '2026-12-25T09:00:00Z';

/** A fully recorded, non-pregnant adult man with no red flags. */
function base(over: Partial<ScuInput> = {}, ulcer: Partial<ScuInput['ulcer']> = {}): ScuInput {
  const b: ScuInput = {
    now: NOW, ageYears: 30, sex: 'male', weightKg: 60, bmi: 21, pregnant: 'no', breastfeeding: 'no',
    allergiesAsked: true, allergies: [], penicillinAllergy: 'no', medicinesReviewed: true, medicines: [],
    genotype: 'hbss', g6pd: 'normal', usualHb: 8, hb: 8, symptomaticAnaemia: false,
    kidney: { disease: 'no', advanced: false, dialysis: false, egfr: 110, albuminuria: 'none' },
    heartFailure: 'no', pulmonaryHypertensionOverload: false, lowSodium: false, generalisedOedema: false, fluidRestriction: false,
    diabetes: false, liverDisease: false, ironOverload: 'no', swallowingProblem: false, veryLittleIntakeOver5Days: false, rapidWeightLoss: false,
    hydroxyurea: { on: 'no', ulcerAfterStartOrIncrease: 'no' },
    nsaidRisks: { aceOrArb: false, anticoagulant: false, pepticUlcer: false, dehydration: false },
    redFlags: [], temperatureC: 36.8, armPressures: [120, 118],
    abpi: { left: { anklePressures: [126, 120] }, right: { anklePressures: [130, 125] } },
    venousReflux: 'absent',
    ulcer: {
      site: 'medial malleolus', side: 'right', startDate: '2026-11-20', lengthCm: 3, widthCm: 2,
      boneExposedOrProbed: 'no', infectionSigns: 'no', painRest: 3, painDressing: 5, exudate: 'moderate',
      violaceousUnderminedEdge: false, raisedFungatingEdge: false, deep: false, atypicalOrNotHealing: false, dryIschaemic: false,
      ...ulcer,
    },
    series: [], barriers: [], currentFluidLitres: 1.5,
  };
  return { ...b, ...over };
}

const pt = (at: string, areaCm2: number, method: ScuMeasurement['method'], extra: Partial<ScuMeasurement> = {}): ScuMeasurement =>
  ({ at, areaCm2, method, source: 'Wound monitor', ...extra });

describe('who the numbers are for', () => {
  it('a recorded, non-pregnant adult gets numbers', () => {
    const r = evaluateSickleUlcer(base());
    expect(r.numbersAllowed).toBe(true);
    expect(r.numbersWithheldReason).toBeNull();
  });
  it('under 18, pregnant (yes), breastfeeding or age unknown: no numbers', () => {
    for (const over of [{ ageYears: 17 }, { ageYears: null }, { sex: 'female' as const, pregnant: 'yes' as const }, { sex: 'female' as const, breastfeeding: 'yes' as const }]) {
      const r = evaluateSickleUlcer(base(over));
      expect(r.numbersAllowed).toBe(false);
      expect(r.meals.gate).toBe('specialist');
      expect(r.fluids.gate).toBe('specialist');
      expect(r.numbers.kcal_low).toBeNull();
      expect(r.numbers.fluid_low_l).toBeNull();
    }
  });
  it('18 exactly is an adult', () => {
    expect(evaluateSickleUlcer(base({ ageYears: 18 })).numbersAllowed).toBe(true);
  });
  it('a woman of 12 to 55 with pregnancy status unknown: withheld until it is recorded; a woman of 60 is not withheld', () => {
    expect(evaluateSickleUlcer(base({ sex: 'female', pregnant: 'unknown' })).numbersAllowed).toBe(false);
    expect(evaluateSickleUlcer(base({ sex: 'female', pregnant: 'unknown', ageYears: 60 })).numbersAllowed).toBe(true);
    expect(evaluateSickleUlcer(base({ sex: 'female', pregnant: 'no' })).numbersAllowed).toBe(true);
  });
});

describe('red flags (section 4)', () => {
  it('none: planning goes on', () => {
    const r = evaluateSickleUlcer(base());
    expect(r.redFlags).toEqual([]);
    expect(r.planningStopped).toBe(false);
  });
  it('temperature 38 °C or more raises sepsis; 37.9 does not', () => {
    expect(evaluateSickleUlcer(base({ temperatureC: 38 })).redFlags.map(f => f.id)).toContain('sepsis');
    expect(evaluateSickleUlcer(base({ temperatureC: 37.9 })).redFlags.map(f => f.id)).not.toContain('sepsis');
  });
  it('ABPI below 0.5 in either leg raises ischaemia; 0.5 does not', () => {
    const low = evaluateSickleUlcer(base({ abpi: { left: { value: 0.49 }, right: { anklePressures: [130] } } }));
    expect(low.redFlags.map(f => f.id)).toContain('ischaemia');
    expect(low.redFlags.find(f => f.id === 'ischaemia')!.why).toMatch(/left leg/);
    const edge = evaluateSickleUlcer(base({ armPressures: [], abpi: { left: { value: 0.5 }, right: { value: 1 } } }));
    expect(edge.redFlags.map(f => f.id)).not.toContain('ischaemia');
  });
  it('Hb 2 g/dL or more below usual raises anaemia; 1.9 does not', () => {
    expect(evaluateSickleUlcer(base({ usualHb: 8, hb: 6 })).redFlags.map(f => f.id)).toContain('anaemia');
    expect(evaluateSickleUlcer(base({ usualHb: 8, hb: 6.1 })).redFlags.map(f => f.id)).not.toContain('anaemia');
    expect(evaluateSickleUlcer(base({ symptomaticAnaemia: true })).redFlags.map(f => f.id)).toContain('anaemia');
  });
  it('bone, fever with a deep ulcer, and a raised edge raise their flags', () => {
    expect(evaluateSickleUlcer(base({}, { boneExposedOrProbed: 'yes' })).redFlags.map(f => f.id)).toContain('osteomyelitis');
    expect(evaluateSickleUlcer(base({ temperatureC: 38.5 }, { deep: true })).redFlags.map(f => f.id)).toEqual(expect.arrayContaining(['sepsis', 'osteomyelitis']));
    expect(evaluateSickleUlcer(base({}, { raisedFungatingEdge: true })).redFlags.map(f => f.id)).toContain('malignancy');
  });
  it('any red flag stops routine planning, forces red status and a same-day review', () => {
    const r = evaluateSickleUlcer(base({ redFlags: ['chest'] }));
    expect(r.planningStopped).toBe(true);
    expect(r.trend.status).toBe('red');
    expect(r.nextReview.days).toBe(0);
    expect(r.plan[0]).toMatchObject({ who: 'The clinician on duty', when: 'Today', urgent: true });
    expect(r.summary[0]).toMatch(/^RED FLAG/);
  });
});

describe('missing starred items (section 5)', () => {
  it('a full record misses nothing', () => {
    expect(evaluateSickleUlcer(base()).missing).toEqual([]);
  });
  it('lists what is missing', () => {
    const r = evaluateSickleUlcer(base({ weightKg: null, heartFailure: 'unknown', armPressures: [] }, { lengthCm: null, side: null }));
    expect(r.missing).toEqual(expect.arrayContaining(['Weight', 'Heart failure', 'Ulcer site and side', 'Ulcer length × width in cm', 'ABPI for each leg']));
  });
});

describe('ABPI (section 6 step 4)', () => {
  it('higher ankle ÷ higher arm, to 2 decimals', () => {
    const l = abpiForLeg('right', { anklePressures: [130, 125] }, [120, 118]);
    expect(l.value).toBe(1.08);
    expect(l.arithmetic).toMatch(/^130 ÷ 120 = 1\.08/);
  });
  it('a typed value when there are no pressures; not provided otherwise', () => {
    expect(abpiForLeg('left', { value: 0.72 }).value).toBe(0.72);
    expect(abpiForLeg('left', { value: 0.72 }).arithmetic).toMatch(/typed in/);
    expect(abpiForLeg('left', {}).value).toBeNull();
  });
  it('bands: <0.5, 0.5–0.79, 0.8–1.3, >1.3, not measured', () => {
    expect(compressionBand(0.49)).toBe('none_urgent');
    expect(compressionBand(0.5)).toBe('none_reduced_specialist');
    expect(compressionBand(0.79)).toBe('none_reduced_specialist');
    expect(compressionBand(0.8)).toBe('strong');
    expect(compressionBand(1.3)).toBe('strong');
    expect(compressionBand(1.31)).toBe('unreliable');
    expect(compressionBand(null)).toBe('not_measured');
  });
  it("the ulcer's leg decides; with the side unknown, the lower ABPI decides", () => {
    const right = evaluateSickleUlcer(base({ armPressures: [], abpi: { left: { value: 0.6 }, right: { value: 1.0 } } }));
    expect(right.abpi).toMatchObject({ decidingLeg: 'right', band: 'strong' });
    const unknown = evaluateSickleUlcer(base({ armPressures: [], abpi: { left: { value: 0.6 }, right: { value: 1.0 } } }, { side: null }));
    expect(unknown.abpi).toMatchObject({ decidingLeg: 'lower', band: 'none_reduced_specialist' });
    const one = evaluateSickleUlcer(base({ armPressures: [], abpi: { left: { value: 1 }, right: {} } }, { side: null }));
    expect(one.abpi.band).toBe('not_measured');
  });
  it('compression is planned only in the strong band', () => {
    const strong = evaluateSickleUlcer(base());
    expect(strong.plan.some(p => p.problem === 'Compression' && /30 to 40 mmHg/.test(p.action))).toBe(true);
    const none = evaluateSickleUlcer(base({ armPressures: [], abpi: { left: { value: 1 }, right: {} } }));
    expect(none.plan.some(p => /30 to 40 mmHg/.test(p.action))).toBe(false);
    expect(none.plan.find(p => p.problem === 'Compression')!.who).toMatch(/measure ABPI/);
  });
});

describe('area and its method (section 6 step 2)', () => {
  it('length × width with the arithmetic', () => {
    const r = evaluateSickleUlcer(base());
    expect(r.area).toEqual({ value: 6, method: 'lxw', arithmetic: '3 × 2 = 6 cm² (length × width)' });
  });
  it('a traced area wins over L×W, and is labelled as traced', () => {
    const r = evaluateSickleUlcer(base({}, { areaCm2: 4.37, areaMethod: 'traced' }));
    expect(r.area).toMatchObject({ value: 4.37, method: 'traced' });
    expect(r.area!.arithmetic).toMatch(/traced on the wound monitor/);
  });
  it('good-odds note: under 8 cm² and under 9 weeks', () => {
    expect(evaluateSickleUlcer(base()).goodOdds).toMatch(/under 8 cm², under 9 weeks old/);
    expect(evaluateSickleUlcer(base({}, { lengthCm: 4, widthCm: 2, startDate: '2026-09-01' })).goodOdds).toMatch(/8 cm² or more, 9 weeks old or more/);
  });
  it('ulcer age in whole weeks', () => {
    expect(evaluateSickleUlcer(base()).ageWeeks).toBe(5);
  });
});

describe('trend and status (section 8)', () => {
  it('% change from the first visit, measured the same way, with the arithmetic (every % is from the first)', () => {
    const r = evaluateSickleUlcer(base({ series: [pt('2026-11-20', 12, 'lxw'), pt('2026-12-11', 8, 'lxw')] }));
    expect(r.trend.pctFromFirst).toBe(50);
    expect(r.trend.arithmeticFirst).toBe('(12 − 6) ÷ 12 × 100 = 50%');
    expect(r.trend.previousPctFromFirst).toBe(33.3); // 8 cm2 against the first 12 cm2, never 8 to 6 (25%)
    expect(r.trend.arithmeticPreviousFromFirst).toBe('2026-12-11: (12 − 8) ÷ 12 × 100 = 33.3%');
    expect(r.trend.status).toBe('green');
  });
  it('different methods are not compared; the first visit measured the same way is used', () => {
    const r = evaluateSickleUlcer(base({ series: [pt('2026-11-20', 10, 'traced'), pt('2026-12-04', 8, 'lxw')] }));
    expect(r.trend.notes.join(' ')).toMatch(/not compared/);
    expect(r.trend.pctFromFirst).toBe(25);
    const only = evaluateSickleUlcer(base({ series: [pt('2026-11-20', 10, 'traced')] }));
    expect(only.trend.pctFromFirst).toBeNull();
    expect(only.trend.status).toBeNull();
  });
  it('one measurement: no trend yet', () => {
    expect(evaluateSickleUlcer(base()).trend.notes).toEqual(['One measurement so far: no trend yet.']);
  });
  it('the same measurement already in the series (from the monitor) is not added twice', () => {
    const r = evaluateSickleUlcer(base({ series: [pt('2026-12-25T08:00:00Z', 4.4, 'traced')] }, { areaCm2: 4.4, areaMethod: 'traced' }));
    expect(r.trend.rows).toHaveLength(1);
  });
  it('red: larger, new infection, or worse pain', () => {
    expect(evaluateSickleUlcer(base({ series: [pt('2026-12-18', 5, 'lxw')] })).trend.status).toBe('red');
    expect(evaluateSickleUlcer(base({ series: [pt('2026-12-18', 7, 'lxw', { infection: false })] }, { infectionSigns: 'yes' })).trend.status).toBe('red');
    expect(evaluateSickleUlcer(base({ series: [pt('2026-12-18', 7, 'lxw', { painRest: 2 })] })).trend.status).toBe('red');
  });
  it('amber: under 40% smaller at 4 weeks or more', () => {
    const r = evaluateSickleUlcer(base({ series: [pt('2026-11-20', 9, 'lxw'), pt('2026-12-18', 7, 'lxw')] }));
    expect(r.trend.pctFromFirst).toBe(33.3);
    expect(r.trend.status).toBe('amber');
    expect(r.trend.statusReasons[0]).toMatch(/under about 40% at 4 weeks/);
  });
  it('40% or more at 4 weeks and shrinking is green', () => {
    expect(evaluateSickleUlcer(base({ series: [pt('2026-11-20', 10, 'lxw'), pt('2026-12-18', 7, 'lxw')] })).trend.status).toBe('green');
  });
  it('amber: no change over 2 visits, or a target missed', () => {
    expect(evaluateSickleUlcer(base({ series: [pt('2026-12-11', 6, 'lxw'), pt('2026-12-18', 6, 'lxw')] })).trend.status).toBe('amber');
    expect(evaluateSickleUlcer(base({ proteinTargetMet: false, series: [pt('2026-12-18', 7, 'lxw')] })).trend.status).toBe('amber');
  });
  it('next review: 7 days at first, 14 once improving', () => {
    expect(evaluateSickleUlcer(base()).nextReview.days).toBe(7);
    const r = evaluateSickleUlcer(base({ series: [pt('2026-12-18', 7, 'lxw')] }));
    expect(r.nextReview).toMatchObject({ days: 14, date: '2027-01-08' });
  });
  it('the trend table has the method beside each figure', () => {
    const r = evaluateSickleUlcer(base({ series: [pt('2026-12-18', 7, 'traced')] }));
    expect(TREND_HEADERS[2]).toBe('Method');
    expect(trendCells(r.trend.rows[0])[2]).toMatch(/traced/);
  });
});

describe('meals (section 9)', () => {
  it('60 kg: 1800–2100 kcal and 75–90 g protein, with the arithmetic', () => {
    const m = evaluateSickleUlcer(base()).meals;
    expect(m.gate).toBe('targets');
    expect(m.kcal).toEqual([1800, 2100]);
    expect(m.proteinG).toEqual([75, 90]);
    expect(m.arithmetic[0]).toMatch(/60 kg × 30–35 kcal\/kg = 1800–2100/);
    expect(m.sevenDayPlanAllowed).toBe(true);
  });
  it('kidney disease (or eGFR below 60, marked albuminuria, dialysis): no raised protein target', () => {
    for (const k of [{ disease: 'yes' as const }, { egfr: 59 }, { albuminuria: 'marked' as const }, { dialysis: true }]) {
      const m = evaluateSickleUlcer(base({ kidney: { ...base().kidney, ...k } })).meals;
      expect(m.gate).toBe('kidney');
      expect(m.proteinG).toBeNull();
      expect(m.kcal).toEqual([1800, 2100]);
    }
    expect(evaluateSickleUlcer(base({ kidney: { ...base().kidney, egfr: 60 } })).meals.gate).toBe('targets');
  });
  it('kidney function unknown: no protein target and no 7-day plan', () => {
    const m = evaluateSickleUlcer(base({ kidney: { disease: 'unknown', advanced: false, dialysis: false, egfr: null, albuminuria: 'unknown' } })).meals;
    expect(m.gate).toBe('kidney_unknown');
    expect(m.proteinG).toBeNull();
    expect(m.sevenDayPlanAllowed).toBe(false);
  });
  it('BMI 30 or more needs the weight chosen for calculations', () => {
    expect(evaluateSickleUlcer(base({ bmi: 31 })).meals.gate).toBe('weight_needed');
    const m = evaluateSickleUlcer(base({ bmi: 31, weightKg: 95, calcWeightKg: 70 })).meals;
    expect(m.kcal).toEqual([2100, 2450]);
    expect(m.proteinG).toEqual([88, 105]);
  });
  it('refeeding risk (BMI under 16, very little intake, rapid loss): targets but no 7-day plan', () => {
    const m = evaluateSickleUlcer(base({ bmi: 15.5 })).meals;
    expect(m.kcal).not.toBeNull();
    expect(m.sevenDayPlanAllowed).toBe(false);
    expect(evaluateSickleUlcer(base({ rapidWeightLoss: true })).meals.sevenDayPlanAllowed).toBe(false);
  });
  it('G6PD deficiency warns about fava beans', () => {
    expect(evaluateSickleUlcer(base({ g6pd: 'deficient' })).meals.warnings.join(' ')).toMatch(/fava/i);
  });
  it('each day is checked against the whole range', () => {
    expect(checkDay({ day: 'Monday', totalKcal: 1900, totalProtein: 80 }, [1800, 2100], [75, 90])).toMatchObject({ kcalOk: true, proteinOk: true, note: 'Within target (approximate figures).' });
    const off = checkDay({ day: 'Tuesday', totalKcal: 2200, totalProtein: 70 }, [1800, 2100], [75, 90]);
    expect(off.note).toMatch(/^Adjust this day: energy 2200 kcal is outside 1800–2100; protein 70 g is outside 75–90/);
  });
  it('the 7-day plan is aimed at the middle of each range, and refused when not allowed', () => {
    const r = evaluateSickleUlcer(base());
    const plan = scuMealPlan(r.meals);
    expect(plan?.aimKcal).toBe(1950);
    expect(plan?.aimProtein).toBe(83);
    expect(plan?.checks).toHaveLength(plan!.days.length);
    expect(scuMealPlan(evaluateSickleUlcer(base({ bmi: 15 })).meals)).toBeNull();
  });
});

describe('fluids (section 10)', () => {
  it('the table rows exactly', () => {
    expect(fluidRangeFor(45)).toEqual([2, 3]);
    expect(fluidRangeFor(55)).toEqual([2.3, 3.4]);
    expect(fluidRangeFor(65)).toEqual([2.5, 3.8]);
    expect(fluidRangeFor(75)).toEqual([2.8, 4.1]);
  });
  it('interpolates between rows; null outside 45–75 kg', () => {
    expect(fluidRangeFor(60)).toEqual([2.4, 3.6]);
    expect(fluidRangeFor(50)).toEqual([2.2, 3.2]);
    expect(fluidRangeFor(44.9)).toBeNull();
    expect(fluidRangeFor(75.1)).toBeNull();
  });
  it('60 kg: 2.4–3.6 L, 10–14 cups of 250 mL, 4.8–7.2 sachets, with the arithmetic', () => {
    const f = evaluateSickleUlcer(base()).fluids;
    expect(f.gate).toBe('target');
    expect(f.litres).toEqual([2.4, 3.6]);
    expect(f.cups).toEqual([10, 14]);
    expect(f.sachets).toEqual([4.8, 7.2]);
    expect(f.arithmetic[0]).toMatch(/60 kg lies between 55 kg .* and 65 kg .*: 0\.5 of the way, so 2\.4–3\.6 L/);
    expect(f.schedule).toHaveLength(10);
  });
  it('cups spread from 7 am to 7 pm', () => {
    expect(cupSchedule(3)).toEqual(['7:00 am: 1 cup (250 mL)', '1:00 pm: 1 cup (250 mL)', '7:00 pm: 1 cup (250 mL)']);
    expect(cupSchedule(0)).toEqual([]);
  });
  it('outside the table: ask the clinician', () => {
    const f = evaluateSickleUlcer(base({ weightKg: 80, bmi: 26 })).fluids;
    expect(f.gate).toBe('ask_clinician');
    expect(f.litres).toBeNull();
  });
  it('heart failure, pulmonary hypertension with overload, advanced kidney disease, low sodium, oedema or a restriction: ask the clinician', () => {
    for (const over of [{ heartFailure: 'yes' as const }, { pulmonaryHypertensionOverload: true }, { lowSodium: true }, { generalisedOedema: true }, { fluidRestriction: true },
      { kidney: { ...base().kidney, dialysis: true } }]) {
      const f = evaluateSickleUlcer(base(over)).fluids;
      expect(f.gate).toBe('ask_clinician');
      expect(f.litres).toBeNull();
    }
  });
  it('heart failure or kidney status unknown: no target', () => {
    expect(evaluateSickleUlcer(base({ heartFailure: 'unknown' })).fluids.gate).toBe('ask_clinician');
    expect(evaluateSickleUlcer(base({ kidney: { ...base().kidney, disease: 'unknown' } })).fluids.gate).toBe('ask_clinician');
  });
});

describe('the plan (section 7)', () => {
  it('flucloxacillin only with infection, an adult and no penicillin allergy', () => {
    const fluclox = (i: ScuInput) => evaluateSickleUlcer(i).plan.some(p => /flucloxacillin/.test(p.action));
    expect(fluclox(base({}, { infectionSigns: 'yes' }))).toBe(true);
    expect(fluclox(base())).toBe(false);
    expect(fluclox(base({ penicillinAllergy: 'yes' }, { infectionSigns: 'yes' }))).toBe(false);
    expect(fluclox(base({ penicillinAllergy: 'unknown' }, { infectionSigns: 'yes' }))).toBe(false);
    expect(fluclox(base({ ageYears: 16 }, { infectionSigns: 'yes' }))).toBe(false);
  });
  it('voxelotor: the corrected wording, never started', () => {
    const row = evaluateSickleUlcer(base()).plan.find(p => p.action === VOXELOTOR)!;
    expect(row.action).toBe('Voxelotor: Do not recommend it. It was withdrawn worldwide in September 2024 for safety reasons, and the RESOLVE trial in leg ulcers was stopped.');
    expect(row.when).toBe('Not to be started');
  });
  it('folic acid follows local practice: 5 mg', () => {
    expect(evaluateSickleUlcer(base()).plan.some(p => /folic acid/i.test(p.action) && /5 mg/.test(p.action))).toBe(true);
  });
  it('NSAIDs questioned with kidney disease, albuminuria, an ACE inhibitor / ARB or anticoagulation', () => {
    const row = evaluateSickleUlcer(base({ nsaidRisks: { aceOrArb: true, anticoagulant: true, pepticUlcer: false, dehydration: false } })).plan.find(p => /NSAIDs/.test(p.action))!;
    expect(row.action).toBe('Avoid or question NSAIDs: an ACE inhibitor or ARB, anticoagulation.');
    expect(row.urgent).toBe(true);
  });
  it('a dry ischaemic wound or a violaceous edge: do not debride', () => {
    expect(evaluateSickleUlcer(base({}, { dryIschaemic: true })).plan.some(p => /^Do not debride: a dry ischaemic wound/.test(p.action))).toBe(true);
  });
  it('escalation: over 8 cm² or 9 weeks early; 12 weeks open', () => {
    expect(evaluateSickleUlcer(base({}, { lengthCm: 3, widthCm: 3 })).plan.some(p => p.problem === 'Escalation')).toBe(true);
    expect(evaluateSickleUlcer(base()).plan.some(p => p.problem === 'Escalation')).toBe(false);
    expect(evaluateSickleUlcer(base({}, { startDate: '2026-09-01' })).plan.filter(p => p.problem === 'Escalation')).toHaveLength(2);
  });
  it('every row has a who, a when and a basis', () => {
    for (const p of evaluateSickleUlcer(base({}, { infectionSigns: 'yes', boneExposedOrProbed: 'yes' })).plan) {
      expect(p.who).toBeTruthy();
      expect(p.when).toBeTruthy();
      expect(['SCD', 'General', 'Judgement']).toContain(p.basis);
    }
  });
});

describe('the flat numbers for stage 2', () => {
  it('match the figures shown', () => {
    const r = evaluateSickleUlcer(base({ series: [pt('2026-11-20', 12, 'lxw')] }));
    expect(r.numbers).toMatchObject({
      area_cm2: 6, abpi_left: 1.05, abpi_right: 1.08, pct_from_first: 50, kcal_low: 1800, kcal_high: 2100,
      protein_low_g: 75, protein_high_g: 90, fluid_low_l: 2.4, fluid_high_l: 3.6, cups_low: 10, cups_high: 14,
    });
  });
});

describe('the report (section 13 order)', () => {
  it('red flags first, then summary; after healing only when healed', () => {
    const r = evaluateSickleUlcer(base());
    const rep = scuProtocolReport(r, { redFlagsAsked: true, healed: false });
    expect(rep.sections[0].title).toMatch(/^1\. Red flags/);
    expect(rep.sections[1].title).toMatch(/^2\./);
    expect(rep.sections.some(s => /after healing/i.test(s.title))).toBe(false);
    expect(scuProtocolReport(r, { redFlagsAsked: true, healed: true }).sections.some(s => /after healing/i.test(s.title))).toBe(true);
  });
  it('red flags not asked: says it cannot tell', () => {
    const rep = scuProtocolReport(evaluateSickleUlcer(base()), { redFlagsAsked: false, healed: false });
    expect(JSON.stringify(rep.sections[0])).toMatch(/cannot tell|not asked|not recorded/i);
  });
});
