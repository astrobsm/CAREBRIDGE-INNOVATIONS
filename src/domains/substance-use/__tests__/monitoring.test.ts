/**
 * Withdrawal monitoring: red flags, observation frequency and next-due,
 * dosing threshold prompts and the 24-h cumulative dose, validation, DSM-5,
 * analytics, tasks, peri-operative risk, timeline and snapshot mapping, and
 * the clerking trigger.
 */
import { describe, it, expect } from 'vitest';
import type { DetoxMonitoringRecord, SubstanceUseAssessment } from '../../../types';
import type { DetoxEpisode } from '../episodeTypes';
import { defaultScaleFor } from '../episodeTypes';
import {
  detectRedFlags, nextObservationDue, observationIntervalMinutes, validateObservation, standingReminders, recordScore,
} from '../services/monitoringRules';
import { cumulativeDose24h, protocolPrompt, validateDose } from '../services/dosing';
import { dsm5Count, dsm5Severity } from '../services/dsm5';
import { analyticsCsv, substanceAnalytics } from '../services/analytics';
import { monitoringDue, substanceUseTasksFor } from '../services/tasks';
import { periopSubstanceRisks } from '../services/periopRisk';
import { substanceScreenSuggestions, SCREEN_SUGGESTION_ID, CESSATION_SUGGESTION_ID } from '../services/clerkingScreen';
import { substanceTimelineItems } from '../services/timeline';
import { substanceUseSnapshotItems, episodeSummaryText } from '../services/snapshot';
import { validateClose } from '../services/closeRules';
import { vitalRedFlagDetails, vitalRedFlags } from '../services/withdrawalScales';
import { ruleSuggestions, emptyClerking } from '../../clinical/clerking/engine';
import { buildPatientTimeline, TAB_OF_KIND } from '../../patients/patientTimeline';
import { surgicalReadiness } from '../../surgery/journey/readiness';

const T0 = new Date('2026-11-29T08:00:00Z');
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

const episode = (over: Partial<DetoxEpisode> = {}): DetoxEpisode => ({
  id: 'E1', patientId: 'P1', hospitalId: 'H1', assessmentId: 'A1', substanceCategory: 'alcohol', substanceName: 'Ogogoro',
  scale: 'CIWA-Ar', protocol: 'symptom_triggered', setting: 'inpatient_ward', startedAt: T0.toISOString(), startedBy: 'U1',
  status: 'active', createdAt: T0.toISOString(), updatedAt: T0.toISOString(), ...over,
});

const obs = (min: number, over: Partial<DetoxMonitoringRecord> = {}): DetoxMonitoringRecord => ({
  id: `o${min}`, assessmentId: 'A1', patientId: 'P1', episodeId: 'E1', entryKind: 'observation', recordedAt: at(min), recordedBy: 'U1',
  medicationsGiven: [], alertsTriggered: [], requiresEscalation: false, ...over,
});

const dose = (min: number, medication: string, amount: number | undefined, unit = 'mg', over: Partial<DetoxMonitoringRecord> = {}): DetoxMonitoringRecord => ({
  id: `d${min}${medication}`, assessmentId: 'A1', patientId: 'P1', episodeId: 'E1', entryKind: 'dose', recordedAt: at(min), recordedBy: 'U1',
  medicationsGiven: [{ medication, dose: `${amount} ${unit}`, amount, unit, route: 'Oral', time: at(min) }],
  alertsTriggered: [], requiresEscalation: false, ...over,
});

describe('red flags', () => {
  it('a quiet observation has none', () => {
    expect(detectRedFlags({ scaleType: 'CIWA-Ar', scaleTotal: 6, pulse: 88, bloodPressure: '130/85', temperature: 37, oxygenSaturation: 98, rass: 0 }, 'alcohol')).toEqual([]);
  });
  it('seizure, hypoxia and deep sedation are critical, with actions', () => {
    const f = detectRedFlags({ clinicalSigns: ['seizure'], oxygenSaturation: 88, rass: -3 }, 'alcohol');
    expect(f.map(x => x.id)).toEqual(expect.arrayContaining(['seizure', 'hypoxia', 'over_sedation']));
    expect(f.every(x => x.severity === 'critical' && x.action.length > 0)).toBe(true);
  });
  it('confusion with autonomic overactivity in alcohol withdrawal is possible delirium tremens', () => {
    const f = detectRedFlags({ clinicalSigns: ['confusion'], pulse: 125, temperature: 38.2 }, 'alcohol');
    expect(f[0].severity).toBe('critical');
    expect(f.map(x => x.id)).toContain('delirium_tremens');
    expect(detectRedFlags({ clinicalSigns: ['confusion'], pulse: 125 }, 'opioids').map(x => x.id)).not.toContain('delirium_tremens');
  });
  it('Wernicke features and hypoglycaemia remind thiamine before glucose in alcohol use', () => {
    const f = detectRedFlags({ clinicalSigns: ['confusion', 'ataxia'], glucose: 3.1 }, 'alcohol');
    expect(f.map(x => x.id)).toEqual(expect.arrayContaining(['wernicke', 'hypoglycaemia']));
    expect(f.find(x => x.id === 'hypoglycaemia')!.action).toMatch(/thiamine BEFORE/);
    expect(detectRedFlags({ glucose: 3.1 }, 'opioids')[0].action).not.toMatch(/thiamine/);
    expect(standingReminders('alcohol').join(' ')).toMatch(/Thiamine before glucose/);
  });
  it('severe hypertension by systolic or diastolic, and severe scores', () => {
    expect(vitalRedFlagDetails({ diastolic: 112 })[0].id).toBe('severe_hypertension');
    expect(vitalRedFlags({ systolic: 185, diastolic: 112 })).toEqual(['SBP 185']);
    expect(detectRedFlags({ bloodPressure: '150/115' }).map(x => x.id)).toEqual(['severe_hypertension']);
    expect(detectRedFlags({ scaleType: 'CIWA-Ar', scaleTotal: 18 }).map(x => x.id)).toEqual(['scale_severe']);
    expect(detectRedFlags({ scaleType: 'COWS', scaleTotal: 24 })).toEqual([]);
  });
});

describe('observation frequency and next due', () => {
  it('CIWA-Ar >= 10 hourly, < 10 four-hourly; COWS and CIWA-B bands; flags shorten it', () => {
    expect(observationIntervalMinutes('CIWA-Ar', 10)).toBe(60);
    expect(observationIntervalMinutes('CIWA-Ar', 9)).toBe(240);
    expect(observationIntervalMinutes('COWS', 13)).toBe(60);
    expect(observationIntervalMinutes('COWS', 8)).toBe(120);
    expect(observationIntervalMinutes('COWS', 2)).toBe(240);
    expect(observationIntervalMinutes('CIWA-B', 45)).toBe(60);
    expect(observationIntervalMinutes('CIWA-B', 10)).toBe(480);
    expect(observationIntervalMinutes('none', null)).toBe(240);
    expect(observationIntervalMinutes('CIWA-Ar', null)).toBe(120);
    expect(observationIntervalMinutes('CIWA-Ar', 4, [{ id: 'x', label: '', severity: 'critical', action: '' }])).toBe(15);
    expect(observationIntervalMinutes('CIWA-Ar', 4, [{ id: 'x', label: '', severity: 'urgent', action: '' }])).toBe(60);
  });
  it('the baseline is due at the start and overdue after it', () => {
    const d = nextObservationDue(episode(), [], at(20))!;
    expect(d.status).toBe('overdue');
    expect(d.minutesLate).toBe(20);
    expect(d.basis).toMatch(/Baseline/);
  });
  it('after a CIWA-Ar of 12 the next is due in 1 h; of 6, in 4 h', () => {
    expect(nextObservationDue(episode(), [obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 12 })], at(30))!.dueAt).toEqual(at(60));
    const quiet = nextObservationDue(episode(), [obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 6 })], at(230))!;
    expect(quiet.dueAt).toEqual(at(240));
    expect(quiet.status).toBe('due_soon');
    expect(nextObservationDue(episode(), [obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 6 })], at(100))!.status).toBe('not_due');
  });
  it('a dose after the last observation brings the review forward to 1 h after the dose', () => {
    const d = nextObservationDue(episode(), [obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 6 }), dose(30, 'Diazepam', 10)], at(40))!;
    expect(d.dueAt).toEqual(at(90));
    expect(d.basis).toMatch(/after the dose/);
  });
  it('older records with ciwaScore only still count', () => {
    expect(recordScore(obs(0, { ciwaScore: 14 }))).toEqual({ scale: 'CIWA-Ar', total: 14 });
  });
  it('closed episodes are never due', () => {
    expect(nextObservationDue(episode({ status: 'closed' }), [], at(500))).toBeNull();
  });
});

describe('validation', () => {
  const ep = episode();
  it('needs a complete score or a reason, plausible values and a sensible time', () => {
    expect(validateObservation({ recordedAt: at(10), scaleTotal: null, pulse: 90 }, ep, at(11))).toEqual(['Score the CIWA-Ar, or give the reason it was not done.']);
    expect(validateObservation({ recordedAt: at(10), scaleTotal: 8, pulse: 90 }, ep, at(11), false)[0]).toMatch(/every CIWA-Ar item/);
    expect(validateObservation({ recordedAt: at(10), scaleTotal: null, scaleNotDoneReason: 'Asleep', pulse: 90 }, ep, at(11))).toEqual([]);
    expect(validateObservation({ recordedAt: at(10), scaleTotal: 8, pulse: 400, bloodPressure: '80/120', rass: 7 }, ep, at(11))).toHaveLength(3);
    expect(validateObservation({ recordedAt: at(-30), scaleTotal: 8 }, ep, at(11))[0]).toMatch(/before the episode/);
    expect(validateObservation({ recordedAt: at(60), scaleTotal: 8 }, ep, at(11))[0]).toMatch(/future/);
    expect(validateObservation({ recordedAt: at(10), pulse: NaN, scaleTotal: 3 }, ep, at(11))[0]).toMatch(/Heart rate/);
    expect(validateObservation({ recordedAt: at(10), scaleTotal: 90 }, episode({ scale: 'CIWA-B' }), at(11))[0]).toMatch(/CIWA-B must be a whole number from 0 to 80/);
  });
  it('a dose needs a medication, a positive amount, unit, route and time', () => {
    expect(validateDose({ medication: '', amount: 0, unit: '', route: '', givenAt: at(5) }, T0.toISOString(), at(6))).toHaveLength(4);
    expect(validateDose({ medication: 'Diazepam', amount: 10, unit: 'mg', route: 'Oral', givenAt: at(5) }, T0.toISOString(), at(6))).toEqual([]);
  });
  it('closing needs a summary, and a destination when transferred or referred', () => {
    expect(validateClose(ep, { outcome: 'referred', summary: '', closedAt: at(5) }, at(6))).toHaveLength(2);
    expect(validateClose(ep, { outcome: 'completed', summary: 'Settled', closedAt: at(5) }, at(6))).toEqual([]);
  });
});

describe('dosing decision support', () => {
  it('shows the threshold crossed and never names a drug or dose', () => {
    expect(protocolPrompt({ scale: 'CIWA-Ar', total: 8 }).level).toBe('none');
    const p = protocolPrompt({ scale: 'CIWA-Ar', total: 12 });
    expect(p.level).toBe('consider');
    expect(p.text).toMatch(/CIWA-Ar ≥ 10: consider .* per local protocol/);
    expect(protocolPrompt({ scale: 'CIWA-Ar', total: 18 }).level).toBe('consider_urgent');
    expect(protocolPrompt({ scale: 'COWS', total: 14 }).threshold).toBe('COWS ≥ 13');
    for (const t of [0, 12, 20, 40]) expect(protocolPrompt({ scale: 'CIWA-Ar', total: t }).text).not.toMatch(/\d+\s?mg|diazepam|chlordiazepoxide|lorazepam/i);
  });
  it('sedation, slow breathing or low SpO2 put a safety hold above any threshold', () => {
    const p = protocolPrompt({ scale: 'CIWA-Ar', total: 20, rass: -2 });
    expect(p.level).toBe('hold');
    expect(protocolPrompt({ scale: 'COWS', total: 30, respiratoryRate: 8 }).level).toBe('hold');
    expect(protocolPrompt({ scale: 'COWS', total: 30, oxygenSaturation: 90 }).level).toBe('hold');
  });
  it('totals doses given in the last 24 h per medication and unit', () => {
    const now = at(26 * 60);
    const recs = [dose(60, 'Diazepam', 10), dose(3 * 60, 'Diazepam', 20), dose(5 * 60, 'diazepam', 10), dose(10 * 60, 'Thiamine', 200), dose(11 * 60, 'Thiamine', undefined),
      dose(25 * 60, 'Diazepam', 5, 'mcg'), obs(100)];
    const t = cumulativeDose24h(recs, now);
    expect(t.find(x => x.medication === 'Diazepam' && x.unit === 'mg')).toMatchObject({ total: 30, doses: 2 });
    expect(t.find(x => x.unit === 'mcg')).toMatchObject({ total: 5, doses: 1 });
    expect(t.find(x => x.medication === 'Thiamine')).toMatchObject({ total: null, doses: 2 });
  });
});

describe('DSM-5 severity', () => {
  it('counts distinct known criteria: 2–3 mild, 4–5 moderate, 6+ severe', () => {
    expect(dsm5Severity(['craving'])).toBe('none');
    expect(dsm5Severity(['craving', 'tolerance'])).toBe('mild');
    expect(dsm5Severity(['craving', 'tolerance', 'withdrawal', 'cut_down'])).toBe('moderate');
    expect(dsm5Severity(['craving', 'tolerance', 'withdrawal', 'cut_down', 'time_spent', 'role_failure'])).toBe('severe');
    expect(dsm5Count(['craving', 'craving', 'bogus'])).toBe(1);
    expect(dsm5Severity(undefined)).toBe('none');
  });
});

const assessment = (over: Partial<SubstanceUseAssessment> = {}): SubstanceUseAssessment => ({
  id: 'A1', patientId: 'P1', hospitalId: 'H1', status: 'detox_in_progress', assessmentDate: T0, assessedBy: 'U1', assessedByName: 'Dr Okafor',
  primarySubstance: 'Ogogoro', polySubstanceUse: false,
  substances: [{ id: 's1', substanceCategory: 'alcohol', substanceName: 'Ogogoro', durationOfUseMonths: 60, averageDailyDose: '500', doseUnit: 'ml', routeOfAdministration: 'oral', escalationPattern: 'stable', lastUseDateTime: T0, frequencyPerDay: 2, isPrimaryConcern: true }],
  addictionSeverityScore: { severityLevel: 'moderate', totalCompositeScore: 30 } as SubstanceUseAssessment['addictionSeverityScore'],
  withdrawalRiskPrediction: { overallRisk: 'severe', redFlagComplications: ['Seizures'] } as unknown as SubstanceUseAssessment['withdrawalRiskPrediction'],
  careSettingDecision: { recommendation: 'inpatient_admission' } as SubstanceUseAssessment['careSettingDecision'],
  exclusionCriteriaFlags: { isPregnant: false, isPediatric: false, hasSeverePsychiatricIllness: false, requiresSpecialistReferral: true },
  dsmCriteria: ['craving', 'tolerance', 'withdrawal', 'cut_down'],
  auditLog: [], createdAt: T0, updatedAt: T0, relevantComorbidities: [], comorbidityModifications: [], psychiatricHistory: [],
  previousDetoxAttempts: 0, demographics: { age: 40, sex: 'male', weight: 70 },
  socialFactors: { housingStability: 'stable', employmentStatus: 'employed', familySupportLevel: 'moderate', legalIssues: false },
  ...over,
} as SubstanceUseAssessment);

describe('analytics', () => {
  const assessments = [
    assessment(),
    assessment({ id: 'A2', patientId: 'P2', primarySubstance: 'Tramadol', dsmCriteria: undefined, polySubstanceUse: true,
      substances: [{ ...assessment().substances[0], substanceCategory: 'opioids', substanceName: 'Tramadol' }] }),
    assessment({ id: 'A3', patientId: 'P1', assessmentDate: new Date('2025-01-01') }),
  ];
  const episodes = [
    episode(),
    episode({ id: 'E2', patientId: 'P2', assessmentId: 'A2', status: 'closed', outcome: 'referred', scale: 'COWS', closedAt: at(48 * 60).toISOString() }),
  ];
  const records = [
    obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 12 }), obs(60, { scaleType: 'CIWA-Ar', scaleTotal: 18, requiresEscalation: true, redFlags: ['scale_severe', 'seizure'] }),
    dose(70, 'Diazepam', 10),
    obs(0, { id: 'x', episodeId: 'E2', scaleType: 'COWS', scaleTotal: 9 }),
  ];
  const a = substanceAnalytics({ assessments, episodes, records }, { from: new Date('2026-01-01'), to: at(60 * 72) });
  it('counts assessments in range, by substance and severity', () => {
    expect(a.assessments).toBe(2);
    expect(a.patientsAssessed).toBe(2);
    expect(a.bySubstance).toEqual({ Alcohol: 1, Opioids: 1 });
    expect(a.dsmSeverity).toMatchObject({ moderate: 1, not_recorded: 1 });
    expect(a.polySubstance).toBe(1);
    expect(a.specialistReferralFlagged).toBe(2);
  });
  it('summarises episodes: active, length, peak bands, escalations, complications, outcomes', () => {
    expect(a.episodes).toMatchObject({ started: 2, active: 1, closed: 1, averageLengthHours: 48, observations: 3, dosesGiven: 1 });
    expect(a.peakScoreBands).toEqual({ 'CIWA-Ar: Severe withdrawal (16–20)': 1, 'COWS: Mild withdrawal (5–12)': 1 });
    expect(a.escalatedEpisodes).toBe(1);
    expect(a.complications).toEqual({ Seizure: 1 });
    expect(a.outcomes.referred).toBe(1);
    expect(a.referredOrTransferred).toBe(1);
  });
  it('carries no patient identifiers, in the object or the CSV', () => {
    const json = JSON.stringify(a) + analyticsCsv(a);
    for (const id of ['P1', 'P2', 'A1', 'E1', 'Okafor', 'Ogogoro']) expect(json).not.toContain(id);
    expect(analyticsCsv(a).split('\n')[0]).toBe('Section,Measure,Value');
  });
});

describe('tasks for the ward round / Today', () => {
  it('lists active episodes most urgent first, only for the given patients', () => {
    const eps = [episode(), episode({ id: 'E2', patientId: 'P2', assessmentId: 'A2' })];
    const recs = [obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 5 }), obs(0, { id: 'y', episodeId: 'E2', patientId: 'P2', clinicalSigns: ['seizure'] })];
    const due = monitoringDue(eps, recs, at(30));
    expect(due[0].episodeId).toBe('E2');
    expect(due[0].redFlags[0].id).toBe('seizure');
    const tasks = substanceUseTasksFor(['P1'], eps, recs, at(30));
    expect(tasks).toHaveLength(1);
    expect(tasks[0]).toMatchObject({ patientId: 'P1', priority: 'routine', href: '/substance-use?patientId=P1&tab=monitoring&episode=E1' });
    expect(substanceUseTasksFor(['P1'], eps, recs, at(300))[0]).toMatchObject({ priority: 'urgent' });
    expect(substanceUseTasksFor(['P1'], eps, recs, at(300))[0].title).toMatch(/overdue by 60 min/);
  });
});

describe('peri-operative risk', () => {
  it('flags alcohol withdrawal, opioid tolerance and smoking from assessments, episodes and clerking', () => {
    const r = periopSubstanceRisks({
      assessments: [assessment(), assessment({ substances: [{ ...assessment().substances[0], substanceCategory: 'opioids' }] })],
      episodes: [episode()], social: { smoking: 'Current smoker' }, now: at(60),
    });
    expect(r.map(x => x.id)).toEqual(['active_monitoring', 'alcohol_withdrawal', 'opioid_tolerance', 'smoking']);
    expect(r.find(x => x.id === 'smoking')!.detail).toMatch(/4 weeks/);
  });
  it('ignores assessments over a year old and empty social history', () => {
    expect(periopSubstanceRisks({ assessments: [assessment({ assessmentDate: new Date('2024-01-01') })], social: { smoking: 'Never', alcohol: 'None', substances: ['None'] }, now: T0 })).toEqual([]);
  });
  it('appears in surgical readiness as a warning that never blocks', () => {
    const base = {
      surgery: { id: 'S1', patientId: 'P1', createdAt: T0, status: 'planned' } as never,
      investigations: [], documents: [], preAnaesthetic: [], stage: 'booking' as const,
    };
    const without = surgicalReadiness(base);
    const withRisk = surgicalReadiness({ ...base, substanceRisks: periopSubstanceRisks({ social: { alcohol: 'Heavy' } }) });
    const item = withRisk.items.find(i => i.id === 'substance_use')!;
    expect(item.status).toBe('warning');
    expect(item.detail).toMatch(/Alcohol withdrawal/);
    expect(withRisk.missing).toEqual(without.missing);
    expect(without.items.some(i => i.id === 'substance_use')).toBe(false);
  });
});

describe('clerking social history suggests a screen', () => {
  it('heavy alcohol, tobacco or other substances trigger it; negatives do not', () => {
    expect(substanceScreenSuggestions({ alcohol: 'Occasional', smoking: 'Never', substances: ['None'] })).toEqual([]);
    expect(substanceScreenSuggestions(undefined)).toEqual([]);
    const s = substanceScreenSuggestions({ alcohol: 'Heavy', substances: ['Cannabis'] });
    expect(s.map(x => x.id)).toEqual([SCREEN_SUGGESTION_ID]);
    expect(s[0].reasons.join(' ')).toMatch(/Heavy alcohol.*Cannabis/);
    expect(substanceScreenSuggestions({ smoking: 'Current smoker' }).map(x => x.id)).toEqual([SCREEN_SUGGESTION_ID, CESSATION_SUGGESTION_ID]);
  });
  it('reaches the clerking rule suggestions as pending plan lines', () => {
    const data = emptyClerking();
    expect(ruleSuggestions(data, {}).some(x => x.id === SCREEN_SUGGESTION_ID)).toBe(false);
    data.history.social = { alcohol: 'Heavy' };
    const s = ruleSuggestions(data, {}).find(x => x.id === SCREEN_SUGGESTION_ID)!;
    expect(s).toMatchObject({ kind: 'investigation', source: 'rules', decision: 'pending' });
  });
});

describe('patient timeline and review snapshot', () => {
  const recs = [obs(0, { scaleType: 'CIWA-Ar', scaleTotal: 12 }), obs(60, { scaleType: 'CIWA-Ar', scaleTotal: 16, redFlags: ['seizure'], requiresEscalation: true }), dose(70, 'Diazepam', 10)];
  const closed = episode({ status: 'closed', outcome: 'completed', closedAt: at(3 * 24 * 60).toISOString(), summary: 'Settled' });
  it('maps assessments, episode start / end and one entry per episode per day', () => {
    const items = substanceTimelineItems('P1', [assessment()], [closed], recs);
    expect(items.map(i => i.title)).toEqual([
      'Substance-use assessment: Ogogoro',
      'Withdrawal monitoring started: Ogogoro (CIWA-Ar)',
      'Withdrawal monitoring ended: Completed',
      'CIWA-Ar observations: 2, 1 dose(s) given',
    ]);
    expect(items[3].detail).toMatch(/peak 16 · last 16 .*Diazepam 10 mg.*red flags: Seizure/);
    expect(items[3].status).toBe('escalated');
    expect(items[0].href).toBe('/substance-use?patientId=P1');
    expect(substanceTimelineItems('P9', [assessment()], [closed], recs)).toEqual([]);
  });
  it('is part of the patient timeline, using kinds the patient page knows', () => {
    const t = buildPatientTimeline({ patientId: 'P1', substanceAssessments: [assessment()], detoxEpisodes: [closed], detoxRecords: recs }, at(10_000));
    expect(t).toHaveLength(4);
    for (const i of t) expect(TAB_OF_KIND[i.kind]).toBe('visits');
  });
  it('summarises substance use for the review snapshot', () => {
    const items = substanceUseSnapshotItems([assessment({ assessmentDate: at(-60) })], [closed], recs);
    expect(items.map(i => i.title)).toEqual(['Withdrawal monitoring: Ogogoro (CIWA-Ar)', 'Substance-use assessment: Ogogoro']);
    expect(items[0].lines!.join('\n')).toMatch(/2 observation\(s\); peak CIWA-Ar 16.*\n.*Diazepam \(Oral\) ×1[\s\S]*Seizure[\s\S]*Outcome: Completed/);
    expect(items[1].lines!.join('\n')).toMatch(/DSM-5 criteria met: 4 of 11, Moderate/);
    expect(episodeSummaryText(closed, recs, at(48 * 60))).toMatch(/about 48 h.*2 observation\(s\); peak CIWA-Ar 16.*1 dose\(s\).*Seizure/);
  });
});

describe('episode defaults', () => {
  it('picks the scale that fits the substance', () => {
    expect(['alcohol', 'opioids', 'sedatives', 'cannabinoids'].map(c => defaultScaleFor(c as never))).toEqual(['CIWA-Ar', 'COWS', 'CIWA-B', 'none']);
  });
});
