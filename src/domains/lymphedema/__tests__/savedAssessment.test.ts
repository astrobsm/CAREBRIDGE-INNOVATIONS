/**
 * Saving and reopening lymphoedema assessments: the stored record carries the
 * inputs and the computed results, every field it writes has a column in the
 * cloud table, and a saved record reopens into the same form values and
 * results. Fictional patients only.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';

const { store, synced } = vi.hoisted(() => ({
  store: new Map<string, any>(),
  synced: [] as Array<{ table: string; row: any }>,
}));

vi.mock('../../../database', () => ({
  db: {
    lymphedemaAssessments: {
      get: async (id: string) => structuredClone(store.get(id)),
      put: async (r: any) => { store.set(r.id, structuredClone(r)); return r.id; },
    },
  },
}));
vi.mock('../../../services/cloudSyncService', () => ({
  syncRecord: vi.fn(async (table: string, row: any) => { synced.push({ table, row: structuredClone(row) }); }),
}));

import {
  assessLymphoedema, buildLymphoedemaRecord, inputsFromRecord, measurementsFromRecord, resultsFromRecord,
  saveLymphoedemaAssessment, statusFor, phaseFor, type LymphoedemaFormInputs,
} from '../savedAssessment';
import { compareLimbs, sitesFor } from '../services/limbVolume';
import type { BilateralMeasurementValue } from '../components/BilateralMeasurements';
import { summariseLymphoedema } from '../../patients/patientProgrammes';

const INPUTS: LymphoedemaFormInputs = {
  patientId: 'pt-test-ada',
  affectedLimb: 'lower_left',
  etiology: 'secondary_surgery',
  pittingGrade: 2,
  tissueConsistency: 'firm_non_pitting',
  stemmerSign: 'positive',
  limbElevationResponse: 'reduces_partially',
  skinConditions: ['hyperkeratotic', 'cellulitis_history'],
  episodesOfCellulitisPerYear: 2,
  hasActiveInfection: false,
  rangeOfMotion: 1,
  gripOrAmbulation: 2,
  adl: 1,
  occupation: 2,
  qolAppearance: 2,
  qolSymptoms: 3,
  qolEmotions: 1,
  qolFunction: 2,
  qolOverall: 6,
  bmi: 31.5,
  previousCDTMonths: 4,
  previousCDTVolumeReductionPercent: 12,
  patientMotivated: true,
  psychosocialImpact: 'Avoids walking to the market',
  comorbidities: ['hypertension'],
  clinicalNotes: 'Fictional test patient',
};

// Left leg larger than the right at every site; only the left is affected.
const sites = sitesFor('lower');
const MEASURE: BilateralMeasurementValue = {
  right: Object.fromEntries(sites.map((_, i) => [i, 24 + i * 2])),
  left: Object.fromEntries(sites.map((_, i) => [i, 29 + i * 2.4])),
  affected: { right: false, left: true },
};
const toSite = (v: Record<number, number | undefined>) =>
  sites.map((s, i) => ({ distanceFromLandmarkCm: s.distanceFromLandmarkCm, circumferenceCm: v[i] ?? 0 })).filter(m => m.circumferenceCm > 0);
const VOLUME = compareLimbs({ right: toSite(MEASURE.right), left: toSite(MEASURE.left), affected: MEASURE.affected });

const AUTHOR = { id: 'u-test', name: 'Dr Test Clinician' };
const NOW = new Date('2026-12-11T10:00:00Z');

beforeEach(() => { store.clear(); synced.length = 0; });

const build = (o: Partial<Parameters<typeof buildLymphoedemaRecord>[0]> = {}) => {
  const results = assessLymphoedema(INPUTS, VOLUME);
  return buildLymphoedemaRecord({
    inputs: INPUTS, results, measurements: MEASURE, volume: VOLUME, author: AUTHOR,
    hospitalId: 'hosp-test', now: NOW, newId: () => 'ly-1', ...o,
  });
};

describe('the stored assessment', () => {
  it('the comparison is unilateral, so the excess is known', () => {
    expect(VOLUME.strategy).toBe('inter_limb');
    expect(VOLUME.excessPercent).toBeGreaterThan(0);
  });

  it('carries the patient, assessor, inputs and computed results', () => {
    const r = build();
    expect(r).toMatchObject({
      id: 'ly-1', patientId: 'pt-test-ada', hospitalId: 'hosp-test', assessedBy: 'u-test', assessedByName: 'Dr Test Clinician',
      affectedLimb: 'lower_left', etiology: 'secondary_surgery', isUnilateral: true,
      pittingGrade: 2, tissueConsistency: 'firm_non_pitting', stemmerSign: 'positive', kaposi_stemmer_positive: true,
      skinConditions: ['hyperkeratotic', 'cellulitis_history'], episodesOfCellulitisPerYear: 2, hasActiveInfection: false,
      bmi: 31.5, previousCdtMonths: 4, previousCdtVolumeReductionPercent: 12, patientMotivated: true,
      psychosocialImpact: 'Avoids walking to the market', clinicalNotes: 'Fictional test patient', comorbidities: ['hypertension'],
      currentTreatmentPhase: 'cdt_intensive',
    });
    expect(r.assessmentDate).toEqual(NOW);
    expect(r.createdAt).toEqual(NOW);
    expect(r.updatedAt).toEqual(NOW);
    expect(r.islStage).toBeDefined();
    expect(r.campisiStage).toBeTruthy();
    expect(r.severityScore.totalScore).toBeGreaterThanOrEqual(0);
    expect(r.cdtIntensivePlan?.durationWeeks).toBeGreaterThan(0);
    expect(r.treatmentTimeline).toBeTruthy();
    expect(r.affectedLimbMeasurements).toEqual(MEASURE);
    expect(r.affectedLimbVolumeMl).toBeGreaterThan(r.contralateralLimbVolumeMl as number);
    expect(r.volumeDifferencePercent).toBeCloseTo(VOLUME.excessPercent as number, 1);
    expect(r.auditLog).toEqual([{ action: 'created', performedBy: 'u-test', performedAt: NOW }]);
  });

  it('status and phase follow the results', () => {
    expect(statusFor({ debulkingCriteria: { meetsThreshold: true } as never })).toBe('surgical_candidate');
    expect(statusFor({ debulkingCriteria: { meetsThreshold: false } as never })).toBe('active_treatment');
    expect(phaseFor({ hasActiveInfection: true })).toBe('infection_control');
    expect(phaseFor({ hasActiveInfection: false })).toBe('cdt_intensive');
  });

  it('bilateral disease with no baseline stores the excess as unknown, not zero', () => {
    const both = { ...MEASURE, affected: { right: true, left: true } };
    const vol = compareLimbs({ right: toSite(both.right), left: toSite(both.left), affected: both.affected });
    const r = build({ inputs: { ...INPUTS, affectedLimb: 'lower_bilateral' }, measurements: both, volume: vol });
    expect(r.isUnilateral).toBe(false);
    expect(r.volumeDifferencePercent).toBeNull();
    expect(r.affectedLimbVolumeMl).toBeNull();
  });

  it('leaves the hospital out rather than writing an empty one (the cloud column is a foreign key)', () => {
    const r = build({ hospitalId: undefined });
    expect(r.hospitalId).toBeUndefined();
    expect(JSON.parse(JSON.stringify(r))).not.toHaveProperty('hospitalId');
  });

  it('an update keeps the id, date, assessor and creation time and appends to the audit log', () => {
    const first = build();
    const later = new Date('2026-12-12T08:00:00Z');
    const r = build({ prev: first, now: later, author: { id: 'u-other', name: 'Nurse Test' }, inputs: { ...INPUTS, pittingGrade: 3 } });
    expect(r.id).toBe('ly-1');
    expect(r.assessmentDate).toEqual(NOW);
    expect(r.createdAt).toEqual(NOW);
    expect(r.updatedAt).toEqual(later);
    expect(r.assessedBy).toBe('u-test');
    expect(r.pittingGrade).toBe(3);
    expect(r.auditLog.map(e => e.action)).toEqual(['created', 'updated']);
  });

  it('refuses to save without a patient', () => {
    expect(() => build({ inputs: { ...INPUTS, patientId: '' } })).toThrow(/patient/);
  });
});

describe('every field written has a column in the cloud table', () => {
  // Columns of public.lymphedema_assessments: supabase-lymphedema-migration.sql
  // plus the reconciliation migration's ADD COLUMNs. All were confirmed present
  // in production with read-only REST probes (2026-12-11).
  const read = (p: string) => readFileSync(resolve(__dirname, '../../../..', p), 'utf8');
  const columns = new Set<string>();
  const create = read('supabase-lymphedema-migration.sql');
  const body = create.slice(create.indexOf('CREATE TABLE IF NOT EXISTS public.lymphedema_assessments'));
  for (const m of body.slice(0, body.indexOf(');')).matchAll(/^\s+([a-z_]+)\s+[A-Z]/gm)) columns.add(m[1]);
  const recon = read('supabase/migrations/20260905120000_frontend_backend_reconciliation.sql');
  for (const m of recon.matchAll(/ALTER TABLE public\.lymphedema_assessments ADD COLUMN IF NOT EXISTS ([a-z_]+)/g)) columns.add(m[1]);

  it('maps each key camel -> snake onto an existing column', () => {
    const snake = (k: string) => k.replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);
    const keys = Object.keys(JSON.parse(JSON.stringify(build())));
    const missing = keys.map(snake).filter(c => !columns.has(c));
    expect(missing).toEqual([]);
    expect(keys.length).toBeGreaterThan(35);
  });
});

describe('reopening a saved assessment', () => {
  it('gives back the same form values, measurements and results', () => {
    const r = build();
    expect(inputsFromRecord(r)).toEqual(INPUTS);
    expect(measurementsFromRecord(r)).toEqual(MEASURE);
    expect(resultsFromRecord(r)).toEqual(assessLymphoedema(INPUTS, VOLUME));
  });

  it('reads a row as it comes back from the cloud (JSON, ISL stage as text)', () => {
    const cloud = JSON.parse(JSON.stringify(build()));
    cloud.islStage = String(cloud.islStage);
    const inputs = inputsFromRecord(cloud);
    expect(inputs).toEqual(INPUTS);
    expect(resultsFromRecord(cloud)?.islStage).toBe(build().islStage);
    expect(measurementsFromRecord(cloud)?.left[0]).toBe(MEASURE.left[0]);
  });

  it('an assessment from elsewhere without saved protocols reopens without results', () => {
    const bare = { ...build(), cdtIntensivePlan: undefined };
    expect(resultsFromRecord(bare)).toBeNull();
    expect(measurementsFromRecord({ ...build(), affectedLimbMeasurements: [] })).toBeNull();
  });

  it('is listed in the patient\'s record with limb, stage and severity, opening ?id=', () => {
    const s = summariseLymphoedema(build(), 'pt-test-ada');
    expect(s.title).toBe('Lymphoedema assessment · secondary surgery');
    expect(s.summary).toMatch(/^Left leg · ISL stage /);
    expect(s.at).toBe('2026-12-11T10:00:00.000Z');
    expect(s.href).toBe('/lymphedema?patientId=pt-test-ada&id=ly-1');
  });
});

describe('saving', () => {
  const args = () => ({
    inputs: INPUTS, results: assessLymphoedema(INPUTS, VOLUME), measurements: MEASURE, volume: VOLUME,
    author: AUTHOR, hospitalId: 'hosp-test',
  });

  it('writes to the device and sends the same row to the cloud', async () => {
    const r = await saveLymphoedemaAssessment(args());
    expect(store.get(r.id)).toEqual(r);
    expect(synced).toHaveLength(1);
    expect(synced[0].table).toBe('lymphedemaAssessments');
    expect(synced[0].row.id).toBe(r.id);
  });

  it('saving with the id updates; without it, a new dated assessment', async () => {
    const r1 = await saveLymphoedemaAssessment(args());
    const r2 = await saveLymphoedemaAssessment({ ...args(), id: r1.id });
    expect(r2.id).toBe(r1.id);
    expect(store.size).toBe(1);
    const r3 = await saveLymphoedemaAssessment(args());
    expect(r3.id).not.toBe(r1.id);
    expect(store.size).toBe(2);
  });

  it('the page saves and reopens ?id=', () => {
    const page = readFileSync(resolve(__dirname, '../pages/LymphedemaAssessmentPage.tsx'), 'utf8');
    expect(page).toMatch(/saveLymphoedemaAssessment\(/);
    expect(page).toMatch(/inputsFromRecord\(savedAssessment\)/);
    expect(page).toMatch(/searchParams\.get\('id'\)/);
  });
});
