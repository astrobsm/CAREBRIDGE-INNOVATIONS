/**
 * The fluid chart: chart-day / shift bucketing (local time, across midnight
 * and the 08:00 boundary), infusion pro rata and the bag cap, entered in
 * error, the requirement (adult, restricted, child Holliday–Segar
 * boundaries, losses, burns, doctor, no weight), the verdicts, the Today
 * alerts, the vocabularies and the migration.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { FluidBalanceEntry } from '../types';
import {
  buildChartDay, chartDayKey, chartDayStart, currentTarget, entrySpan, previousDayLossesMl, runningVolume, shiftOf, totalsBetween, trend, volumeBetween,
} from '../chart';
import { fluidRequirement, restrictionReasons } from '../requirement';
import { fluidStatus, todayAlerts } from '../status';
import { buildFluidPicture, factsFrom, fluidAlertTasks, fluidSummaryLines, postOpFluidContext } from '../summary';
import { buildEntry, buildInfusion, buildTarget, endInfusion, FluidEntryError, markEnteredInError } from '../entries';
import { ABNORMAL_LOSS_IDS, ALL_CATEGORIES, characteristicsText, entryLabel, OUTPUT_CATEGORIES } from '../vocab';
import { hollidaySegarMl } from '../../nutrition/engine/woundTargets';
import { gatherTasks } from '../../dashboard/todayAgenda';
import { hubQuickActions } from '../../patients/patientHubLinks';
import { buildWardShareSnapshot } from '../../ward-share/snapshotBuilder';

// Local-time constructors: the chart day is the device's local 08:00.
const L = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m, 0, 0); // November 2026
const iso = (d: Date) => d.toISOString();
let n = 0;
const by = { id: 'n1', name: 'Nurse Ada', role: 'nurse' };

function e(p: Partial<FluidBalanceEntry> & Pick<FluidBalanceEntry, 'direction' | 'category'>): FluidBalanceEntry {
  return { id: `e${++n}`, patientId: 'p1', at: iso(L(30, 9)), recordedBy: 'n1', createdAt: iso(L(30, 9)), updatedAt: iso(L(30, 9)), ...p };
}
const inn = (ml: number, at: Date, category: FluidBalanceEntry['category'] = 'oral') => e({ direction: 'in', category, volumeMl: ml, at: iso(at) });
const out = (ml: number, at: Date, category: FluidBalanceEntry['category'] = 'urine') => e({ direction: 'out', category, volumeMl: ml, at: iso(at) });

describe('chart day and shifts (08:00 to 08:00, local time)', () => {
  it('07:59 belongs to the previous chart day, 08:00 starts a new one', () => {
    expect(chartDayKey(L(30, 7, 59))).toBe('2026-11-29');
    expect(chartDayKey(L(30, 8, 0))).toBe('2026-11-30');
    expect(chartDayStart(L(30, 7, 59)).getTime()).toBe(L(29, 8).getTime());
  });
  it('across midnight stays on the same chart day', () => {
    expect(chartDayKey(L(30, 23, 30))).toBe('2026-11-30');
    expect(chartDayKey(new Date(2026, 11, 1, 0, 30))).toBe('2026-11-30');
    expect(chartDayKey(new Date(2026, 11, 1, 7, 59))).toBe('2026-11-30');
  });
  it('shifts: morning 08–14, afternoon 14–20, night 20–08', () => {
    expect(shiftOf(L(30, 8))).toBe('morning');
    expect(shiftOf(L(30, 13, 59))).toBe('morning');
    expect(shiftOf(L(30, 14))).toBe('afternoon');
    expect(shiftOf(L(30, 19, 59))).toBe('afternoon');
    expect(shiftOf(L(30, 20))).toBe('night');
    expect(shiftOf(L(30, 3))).toBe('night');
    expect(shiftOf(L(30, 7, 59))).toBe('night');
  });
  it('buckets entries into shifts and the day, with a running net', () => {
    const now = new Date(2026, 11, 1, 9, 0);
    const entries = [inn(500, L(30, 9)), out(300, L(30, 15)), inn(200, L(30, 23)), out(100, new Date(2026, 11, 1, 2)), inn(1000, new Date(2026, 11, 1, 8, 0))];
    const d = buildChartDay(entries, L(30, 12), now);
    expect(d.totals.inMl).toBe(700);
    expect(d.totals.outMl).toBe(400);
    expect(d.totals.netMl).toBe(300);
    expect(d.shifts.map(s => s.totals.netMl)).toEqual([500, -300, 100]);
    expect(d.hours[0].runningNetMl).toBe(0); // 08:00–09:00
    expect(d.hours[1].runningNetMl).toBe(500); // the 09:00 drink
    expect(d.hours[1].entries).toHaveLength(1);
    expect(d.hours[23].runningNetMl).toBe(300);
    expect(d.current).toBe(false);
    // The 08:00 entry starts the next chart day.
    expect(buildChartDay(entries, new Date(2026, 11, 1, 8), now).totals.inMl).toBe(1000);
  });
  it('entered in error counts nowhere', () => {
    const bad = { ...inn(900, L(30, 10)), enteredInErrorAt: iso(L(30, 11)), enteredInErrorReason: 'wrong patient' };
    const d = buildChartDay([inn(100, L(30, 10)), bad], L(30, 10), L(30, 12));
    expect(d.totals.inMl).toBe(100);
    expect(d.entries).toHaveLength(1);
  });
});

describe('IV infusions', () => {
  const bag = (startedAt: Date, extra: Partial<FluidBalanceEntry> = {}) => e({
    direction: 'in', category: 'iv_fluid', fluidType: 'normal_saline', infusionStatus: 'running', startedAt: iso(startedAt), at: iso(startedAt),
    rateMlPerHour: 125, bagVolumeMl: 1000, ...extra,
  });
  it('counts pro rata while running and never more than the bag', () => {
    const b = bag(L(30, 9));
    expect(runningVolume(b, L(30, 11))).toBeCloseTo(250);
    expect(runningVolume(b, L(30, 17))).toBeCloseTo(1000); // 8 h × 125 = the whole bag
    expect(runningVolume(b, L(30, 23))).toBeCloseTo(1000); // capped
    expect(runningVolume(b, L(30, 8))).toBe(0); // not started yet
  });
  it('a running bag across 08:00 is split between the two chart days', () => {
    const b = bag(L(30, 6)); // 06:00 → 14:00
    const now = L(30, 12);
    expect(buildChartDay([b], L(29, 12), now).totals.inMl).toBeCloseTo(250); // 06–08
    expect(buildChartDay([b], L(30, 12), now).totals.inMl).toBeCloseTo(500); // 08–12
  });
  it('finished: the actual volume spread over the time it ran; stopped: the same', () => {
    const b = bag(L(30, 10));
    const done = endInfusion(b, 'stopped', 300, iso(L(30, 13)), iso(L(30, 13)), 'tissued');
    expect(done).toMatchObject({ infusionStatus: 'stopped', volumeMl: 300 });
    expect(entrySpan(done, L(30, 20))).toEqual({ from: L(30, 10).getTime(), to: L(30, 13).getTime(), ml: 300 });
    expect(volumeBetween(done, L(30, 10), L(30, 11), L(30, 20))).toBeCloseTo(100);
    expect(() => endInfusion(done, 'completed', 300, iso(L(30, 14)), iso(L(30, 14)))).toThrow(FluidEntryError);
    expect(() => endInfusion(b, 'completed', 300, iso(L(30, 9)), iso(L(30, 9)))).toThrow(/before it started/);
  });
  it('validates a new bag', () => {
    expect(() => buildInfusion({ patientId: 'p1', fluidType: 'normal_saline', bagVolumeMl: 1000, rateMlPerHour: 0, startedAt: iso(L(30, 9)) }, by, 'i1', iso(L(30, 9)))).toThrow(/rate/);
    expect(buildInfusion({ patientId: 'p1', fluidType: 'normal_saline', bagVolumeMl: 1000, rateMlPerHour: 125, startedAt: iso(L(30, 9)) }, by, 'i1', iso(L(30, 9))))
      .toMatchObject({ direction: 'in', category: 'iv_fluid', infusionStatus: 'running', bagVolumeMl: 1000, rateMlPerHour: 125 });
  });
});

describe('daily requirement', () => {
  const now = L(30, 14);
  it('adult: NICE CG174 30 mL/kg/day, range 25–30, with the working', () => {
    const r = fluidRequirement({ now, ageYears: 40, sex: 'male', weightKg: 70 });
    expect(r).toMatchObject({ status: 'ok', basis: 'adult', targetMlPerDay: 2100, range: { low: 1750, high: 2100 }, urineTargetMlPerKgPerHour: 0.5 });
    expect(r.working.join(' ')).toMatch(/30 mL\/kg\/day × 70 kg = 2,100/);
  });
  it('elderly or heart failure: the lower 20–25 mL/kg/day, and says why', () => {
    const old = fluidRequirement({ now, ageYears: 80, weightKg: 60 });
    expect(old).toMatchObject({ basis: 'adult_restricted', targetMlPerDay: 1500, range: { low: 1200, high: 1500 } });
    expect(old.restrictionReasons).toEqual(['age 80 (75 or over)']);
    const hf = fluidRequirement({ now, ageYears: 50, weightKg: 80, conditions: ['Congestive cardiac failure', 'CKD stage 4'] });
    expect(hf.basis).toBe('adult_restricted');
    expect(hf.restrictionReasons).toEqual(['heart failure', 'kidney disease']);
    expect(hf.working.join(' ')).toMatch(/heart failure, kidney disease/);
    expect(restrictionReasons(40, ['on haemodialysis'])).toEqual(['on dialysis']);
    expect(restrictionReasons(40, ['refeeding risk'])).toEqual(['malnourished / refeeding risk']);
    expect(restrictionReasons(40, ['hypertension'])).toEqual([]);
  });
  it('adult cap of 3 L and the obesity note', () => {
    const r = fluidRequirement({ now, ageYears: 40, sex: 'female', weightKg: 130, heightCm: 160 });
    expect(r.targetMlPerDay).toBe(3000);
    expect(r.notes.join(' ')).toMatch(/BMI 50\.8 \(over 40\).*ideal body weight/);
  });
  it('child: Holliday–Segar at the 10 kg and 20 kg boundaries (the nutrition engine)', () => {
    const at = (kg: number) => fluidRequirement({ now, ageYears: 6, sex: 'male', weightKg: kg }).targetMlPerDay;
    expect(at(10)).toBe(1000);
    expect(at(11)).toBe(1050);
    expect(at(20)).toBe(1500);
    expect(at(21)).toBe(1520);
    expect(at(8)).toBe(800);
    expect(hollidaySegarMl(20)).toBe(1500);
    const c = fluidRequirement({ now, ageYears: 6, sex: 'male', weightKg: 20 });
    expect(c).toMatchObject({ basis: 'child', group: 'child', urineTargetMlPerKgPerHour: 1 });
    expect(c.working[0]).toMatch(/100 mL\/kg × 10 kg \+ 50 mL\/kg × 10 kg = 1,500/);
  });
  it('child caps: 2.5 L male, 2 L female (NICE NG29); infant urine target 2', () => {
    expect(fluidRequirement({ now, ageYears: 15, sex: 'male', weightKg: 90 }).targetMlPerDay).toBe(2500);
    expect(fluidRequirement({ now, ageYears: 15, sex: 'female', weightKg: 90 }).targetMlPerDay).toBe(2000);
    expect(fluidRequirement({ now, ageYears: 0, ageMonths: 6, weightKg: 7 }).urineTargetMlPerKgPerHour).toBe(2);
  });
  it("adds the previous chart day's abnormal losses, not urine", () => {
    const nowDay = L(30, 14);
    const entries = [out(400, L(29, 20), 'drain'), out(300, L(30, 2), 'ng_aspirate'), out(1500, L(29, 22), 'urine'), out(200, L(30, 9), 'drain'), out(100, L(29, 10), 'blood_loss')];
    expect(previousDayLossesMl(entries, nowDay)).toBe(700);
    const r = fluidRequirement({ now: nowDay, ageYears: 40, weightKg: 70, previousDayLossesMl: previousDayLossesMl(entries, nowDay) });
    expect(r.targetMlPerDay).toBe(2800);
    expect(r.working.join(' ')).toMatch(/\+ 700 mL ongoing losses.*not urine/);
    expect(ABNORMAL_LOSS_IDS).not.toContain('urine');
  });
  it('no weight: nothing is calculated, and it says so', () => {
    const r = fluidRequirement({ now, ageYears: 40 });
    expect(r).toMatchObject({ status: 'no_weight', targetMlPerDay: null, message: 'Record a weight to calculate the requirement.' });
  });
  it('fever: guidance only, not added', () => {
    const r = fluidRequirement({ now, ageYears: 40, weightKg: 70, latestTempC: 39 });
    expect(r.targetMlPerDay).toBe(2100);
    expect(r.notes.join(' ')).toMatch(/39\.0 °C.*10–12% more per °C.*420–500 mL\/day.*not added/);
  });
  it('burns within 24 h: the ATLS volume from the burns module, timed from the burn', () => {
    const r = fluidRequirement({ now, ageYears: 30, weightKg: 70, burn: { tbsa: 20, timeOfInjury: iso(L(30, 10)), electrical: false } });
    expect(r.basis).toBe('burns');
    expect(r.targetMlPerDay).toBe(2800); // 2 × 70 × 20
    expect(r.burn!.expectedByNowMl).toBe(700); // 4 h of the first 8 h: half of 1,400
    const child = fluidRequirement({ now, ageYears: 8, weightKg: 25, burn: { tbsa: 10, timeOfInjury: iso(L(30, 10)), electrical: false } });
    expect(child.burn!.plan.mlPerKg).toBe(3);
    expect(child.targetMlPerDay).toBe(750 + 65 * 24); // + Holliday–Segar maintenance (≤ 30 kg)
    expect(child.urineTargetMlPerKgPerHour).toBe(1);
    const late = fluidRequirement({ now, ageYears: 30, weightKg: 70, burn: { tbsa: 20, timeOfInjury: iso(L(29, 10)), electrical: false } });
    expect(late.basis).toBe('adult');
  });
  it("a doctor's restriction replaces the figure and keeps the calculation", () => {
    const t = buildTarget({ patientId: 'p1', kind: 'restriction', mlPerDay: 1200, reason: 'heart failure' }, { id: 'd1', name: 'Dr Obi' }, true, 't1', iso(L(30, 9)));
    const r = fluidRequirement({ now, ageYears: 40, weightKg: 70, override: t });
    expect(r).toMatchObject({ basis: 'doctor', targetMlPerDay: 1200, calculatedMlPerDay: 2100, doctor: { kind: 'restriction', reason: 'heart failure', by: 'Dr Obi' } });
    expect(() => buildTarget({ patientId: 'p1', kind: 'target', mlPerDay: 1200, reason: 'x' }, by, false, 't2', iso(now))).toThrow(/Only a doctor/);
    const cleared = buildTarget({ patientId: 'p1', kind: 'cleared', reason: '' }, { id: 'd1' }, true, 't3', iso(L(30, 10)));
    expect(currentTarget([t, cleared])).toBeNull();
    expect(currentTarget([t])).toBe(t);
  });
});

describe('is the patient getting enough?', () => {
  const req = (over: Partial<Parameters<typeof fluidRequirement>[0]> = {}) => fluidRequirement({ now: over.now ?? L(30, 14), ageYears: 40, weightKg: 70, ...over });
  it('nothing charted today: not enough data, never on track', () => {
    const s = fluidStatus({ now: L(30, 14), entries: [inn(500, L(29, 12))], requirement: req(), weightKg: 70 });
    expect(s.verdicts.map(v => v.code)).toEqual(['not_enough_data']);
    expect(s.alert).toBe(false);
  });
  it('on track: intake near the pro-rata share, urine above 0.5 mL/kg/h', () => {
    const now = L(30, 14); // 6 h into the day: 2,100 × 6/24 = 525 due
    const entries = [inn(550, L(30, 9)), out(250, L(30, 9, 30)), out(250, L(30, 12))];
    const s = fluidStatus({ now, entries, requirement: req(), weightKg: 70 });
    expect(Math.round(s.expectedMl!)).toBe(525);
    // The chart began at 09:00, so the urine window is 09:00–14:00 (5 h), not 6.
    expect(s.urine.hours).toBeCloseTo(5);
    expect(s.urine.mlPerKgPerHour).toBeCloseTo(500 / 70 / 5);
    expect(s.verdicts.map(v => v.code)).toEqual(['on_track']);
  });
  it('behind on intake: says how much more by 08:00', () => {
    const now = L(30, 20); // 12 h: 1,050 due
    const entries = [inn(300, L(30, 9)), out(400, L(30, 15)), out(300, L(30, 19))];
    const s = fluidStatus({ now, entries, requirement: req({ now }), weightKg: 70 });
    const v = s.verdicts.find(x => x.code === 'behind')!;
    expect(v.text).toBe('Behind on intake (needs ~1,800 mL more by 08:00)');
    expect(v.tone).toBe('alert'); // under 60%
  });
  it('too early in the chart day to judge intake', () => {
    const now = L(30, 9, 30);
    const s = fluidStatus({ now, entries: [inn(100, L(30, 9))], requirement: req({ now }), weightKg: 70 });
    expect(s.verdicts.map(v => v.code)).toContain('too_early');
    expect(s.verdicts.map(v => v.code)).not.toContain('on_track');
  });
  it('low urine output over 6 h', () => {
    const now = L(30, 16);
    const entries = [inn(1000, L(30, 9)), out(120, L(30, 11)), out(30, L(30, 13))];
    const s = fluidStatus({ now, entries, requirement: req({ now }), weightKg: 50 });
    // window 10:00–16:00: 150 mL / 50 kg / 6 h = 0.5 → not low; drop one
    expect(s.verdicts.map(v => v.code)).not.toContain('low_urine');
    const s2 = fluidStatus({ now, entries: entries.slice(0, 2).concat(out(0, L(30, 15))), requirement: req({ now }), weightKg: 70 });
    expect(s2.verdicts.find(v => v.code === 'low_urine')?.text).toBe('Low urine output (0.3 mL/kg/h over 6 h) — review');
  });
  it('no urine recorded for 6 h', () => {
    const now = L(30, 18);
    const entries = [out(400, L(30, 9)), inn(800, L(30, 10)), inn(400, L(30, 16))];
    const s = fluidStatus({ now, entries, requirement: req({ now }), weightKg: 70 });
    expect(s.verdicts.find(v => v.code === 'no_urine')?.text).toMatch(/^No urine recorded for 6 h/);
    expect(s.alert).toBe(true);
  });
  it('positive balance over 1.5 L in an adult', () => {
    const now = L(30, 20);
    const entries = [inn(1000, L(30, 9), 'iv_fluid'), inn(1000, L(30, 12), 'iv_fluid'), inn(500, L(30, 16)), out(300, L(30, 15)), out(300, L(30, 19))];
    const s = fluidStatus({ now, entries, requirement: req({ now }), weightKg: 70 });
    expect(s.verdicts.find(v => v.code === 'positive_balance')?.text).toBe('Positive balance +1.9 L — check for overload');
  });
  it('urine needs a weight; the requirement asks for one', () => {
    const now = L(30, 16);
    const s = fluidStatus({ now, entries: [out(300, L(30, 10))], requirement: fluidRequirement({ now, ageYears: 40 }), weightKg: null });
    expect(s.urine.mlPerKgPerHour).toBeNull();
    expect(s.verdicts[0].code).toBe('no_weight');
  });
  it('burns: intake since the burn against the ATLS schedule', () => {
    const now = L(30, 14);
    const r = fluidRequirement({ now, ageYears: 30, weightKg: 70, burn: { tbsa: 20, timeOfInjury: iso(L(30, 10)), electrical: false } });
    const s = fluidStatus({ now, entries: [inn(300, L(30, 11), 'iv_fluid'), out(200, L(30, 13))], requirement: r, weightKg: 70 });
    expect(s.expectedMl).toBe(700);
    expect(s.verdicts.find(v => v.code === 'behind')?.text).toMatch(/needs ~2,500 mL more by 10:00/);
  });
});

describe('summary, ward round, Today', () => {
  const patient = { dateOfBirth: new Date(1980, 0, 1), gender: 'female' as const, comorbidities: [{ condition: 'Heart failure', currentlyManaged: true }], chronicConditions: [] };
  it('facts: the latest weighed weight (vitals or nutrition), never an estimate; conditions; temperature', () => {
    const now = L(30, 14);
    const f = factsFrom({
      patient, now,
      vitals: [{ weight: 72, recordedAt: L(20, 9), temperature: 36.8 }, { temperature: 38.4, recordedAt: L(30, 12) }] as never,
      measurements: [{ id: 'm', patientId: 'p1', kind: 'weight', value: 99, method: 'estimated', measuredAt: iso(L(29, 9)), unit: 'kg', createdAt: '', updatedAt: '' }],
    });
    expect(f).toMatchObject({ ageYears: 46, sex: 'female', weightKg: 72, latestTempC: 38.4, conditions: ['Heart failure'] });
  });
  it('builds the picture, the ward-round lines and a Today task', () => {
    const now = L(30, 18);
    const entries = [inn(600, L(29, 10)), out(500, L(29, 15)), out(400, L(30, 9)), inn(200, L(30, 10))];
    const facts = factsFrom({ patient, now, vitals: [{ weight: 60, recordedAt: L(25, 9) }] as never });
    const p = buildFluidPicture(entries, facts, now);
    expect(p.requirement.basis).toBe('adult_restricted');
    const lines = fluidSummaryLines(p);
    expect(lines[0]).toBe('Last chart day (08:00–08:00): in 600 mL, out 500 mL (urine 500 mL), net +100 mL');
    expect(lines).toContain('No urine recorded for 6 h — check the catheter / bladder and review');
    const tasks = fluidAlertTasks([{ patientId: 'p1', picture: p, where: 'Ward 3' }], '2026-11-30');
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ source: 'fluid_alert', title: '⚠ Fluids: no urine for 6 h', href: '/patients/p1?tab=fluids', dueDay: '2026-11-30' });
    expect(gatherTasks({ today: '2026-11-30', fluidTasks: tasks }).map(t => t.source)).toEqual(['fluid_alert']);
    expect(todayAlerts(p.status).map(v => v.code)).toEqual(expect.arrayContaining(['no_urine']));
  });
  it('nothing charted: no ward-round lines and no task', () => {
    const p = buildFluidPicture([], factsFrom({ patient, now: L(30, 12) }), L(30, 12));
    expect(fluidSummaryLines(p)).toEqual([]);
    expect(fluidAlertTasks([{ patientId: 'p1', picture: p }], '2026-11-30')).toEqual([]);
  });
  it('the shared ward-round snapshot carries the lines read-only', () => {
    const { snapshot } = buildWardShareSnapshot({ patient: { id: 'p1', firstName: 'A', lastName: 'B', gender: 'female', dateOfBirth: new Date(1980, 0, 1), hospitalNumber: 'H1', allergies: [] }, fluidLines: ['Since 08:00 today: in 200 mL'] }, L(30, 12));
    expect(snapshot.fluids).toEqual({ lines: ['Since 08:00 today: in 200 mL'] });
    expect(buildWardShareSnapshot({ patient: { id: 'p1', firstName: 'A', lastName: 'B', gender: 'female', dateOfBirth: new Date(1980, 0, 1), hospitalNumber: 'H1', allergies: [] } }, L(30, 12)).snapshot.fluids).toBeUndefined();
  });
  it('post-op observation fluids are context only (not chart totals)', () => {
    const t = postOpFluidContext([{ recordedAt: L(30, 10), observation: { oralIntake: 200, ivFluidIntake: 500, urineOutput: 300, drainOneOutput: 50, drainTwoOutput: 20 } }, { recordedAt: L(29, 10), observation: { oralIntake: 999 } }], L(30, 8), L(31 - 0, 8));
    expect(t).toEqual({ count: 1, oralMl: 200, ivMl: 500, urineMl: 300, drainMl: 70 });
  });
  it('the hub offers the Fluid chart quick action', () => {
    expect(hubQuickActions('P').find(a => a.id === 'fluids')).toEqual({ id: 'fluids', label: 'Fluid chart', href: '/patients/P?tab=fluids' });
  });
  it('a seven-day trend, oldest first, today partial', () => {
    const now = L(30, 12);
    const t = trend([inn(500, L(29, 10)), out(300, L(30, 9))], now, 7);
    expect(t).toHaveLength(7);
    expect(t[5]).toMatchObject({ key: '2026-11-29', inMl: 500 });
    expect(t[6]).toMatchObject({ key: '2026-11-30', outMl: 300, urineMl: 300, current: true });
  });
});

describe('entries', () => {
  it('builds an output with characteristics, and refuses bad volumes / categories', () => {
    const x = buildEntry({ patientId: 'p1', direction: 'out', category: 'urine', route: 'catheter', volumeMl: 250, at: iso(L(30, 10)), characteristics: { colour: 'amber', odour: 'offensive', clots: true, notes: ' ' } }, by, 'x1', iso(L(30, 10)));
    expect(x).toMatchObject({ direction: 'out', category: 'urine', route: 'catheter', volumeMl: 250, recordedByName: 'Nurse Ada', characteristics: { colour: 'amber', odour: 'offensive', clots: true } });
    expect(characteristicsText(x)).toBe('Amber, offensive / foul odour, clots');
    expect(entryLabel(x)).toBe('Urine · catheter');
    expect(() => buildEntry({ patientId: 'p1', direction: 'in', category: 'urine', volumeMl: 10, at: iso(L(30, 10)) }, by, 'x2', '')).toThrow(FluidEntryError);
    expect(() => buildEntry({ patientId: 'p1', direction: 'out', category: 'drain', volumeMl: 25000, at: iso(L(30, 10)) }, by, 'x3', '')).toThrow(/20,000/);
  });
  it('entered in error needs a reason and is final', () => {
    const x = inn(100, L(30, 10));
    expect(() => markEnteredInError(x, by, ' ', iso(L(30, 11)))).toThrow(/reason/);
    const y = markEnteredInError(x, by, 'duplicate', iso(L(30, 11)));
    expect(y).toMatchObject({ enteredInErrorBy: 'n1', enteredInErrorReason: 'duplicate' });
    expect(totalsBetween([y], L(30, 8), L(31, 8), L(30, 12)).inMl).toBe(0);
    expect(() => markEnteredInError(y, by, 'again', iso(L(30, 12)))).toThrow(/Already/);
  });
});

describe('vocabularies', () => {
  it('every output type has its characteristic dropdowns, none empty', () => {
    const need: Record<string, string[]> = { urine: ['colour', 'odour', 'character'], drain: ['character', 'odour'], vomit: ['character'], ng_aspirate: ['character'], stool: ['character'], exudate: ['character'] };
    for (const [id, fields] of Object.entries(need)) {
      const c = OUTPUT_CATEGORIES.find(x => x.id === id)!;
      for (const f of fields) expect((c.characteristics as Record<string, unknown[]>)[f]?.length, `${id}.${f}`).toBeGreaterThan(0);
    }
    for (const c of ALL_CATEGORIES) if (c.types) expect(c.types.length, c.id).toBeGreaterThan(1);
    const ids = ALL_CATEGORIES.map(c => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('migration and wiring', () => {
  const root = resolve(__dirname, '../../../..');
  const read = (p: string) => readFileSync(resolve(root, p), 'utf8').replace(/\r\n/g, '\n');
  const sql = read('supabase/migrations/20261130171500_fluid_balance_entries.sql');
  it('creates the table members-only / scoped, no client delete, anon nothing, checks every category', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.fluid_balance_entries/);
    expect(sql).toMatch(/ENABLE ROW LEVEL SECURITY/);
    expect(sql).toMatch(/public\.is_app_member\(\)/);
    expect(sql).toMatch(/public\.app_can_access_patient\(patient_id::text, hospital_id::text\)/);
    expect(sql).toMatch(/app_fluid_balance_entries_no_delete ON public\.fluid_balance_entries AS RESTRICTIVE FOR DELETE TO authenticated\n  USING \(false\)/);
    expect(sql).toMatch(/REVOKE ALL ON public\.fluid_balance_entries FROM anon/);
    expect(sql).not.toMatch(/USING \(true\)/);
    expect(sql).not.toMatch(/TO anon/);
    for (const c of ALL_CATEGORIES) expect(sql).toContain(`'${c.id}'`);
    expect(read('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('fluid_balance_entries',\s+'patient',\s+'patient_id', 'hospital_id'/);
  });
  it('Dexie v102 and the sync lists carry the table', () => {
    expect(read('src/database/db.ts')).toMatch(/this\.version\(102\)\.stores\(\{\n\s+fluidBalanceEntries: 'id, patientId/);
    expect(read('src/services/supabaseClient.ts').match(/fluidBalanceEntries: 'fluid_balance_entries'/g)).toHaveLength(2);
    const sync = read('src/services/cloudSyncService.ts');
    expect(sync).toMatch(/pullTable\(TABLES\.fluidBalanceEntries, 'fluidBalanceEntries'\)/);
    expect(sync).toMatch(/pushTable\('fluidBalanceEntries', TABLES\.fluidBalanceEntries\)/);
  });
  it('the hub has the Fluids tab', () => {
    const page = read('src/domains/patients/pages/PatientDetailsPage.tsx');
    expect(page).toMatch(/\{ id: 'fluids', label: 'Fluids' \}/);
    expect(page).toMatch(/tab === 'fluids' && <FluidsTab patientId=\{patient\.id\} \/>/);
  });
});
