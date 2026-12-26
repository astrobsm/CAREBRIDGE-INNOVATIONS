/**
 * "Not available" on vital signs (26 Dec 2026): the charts, the ward nurse
 * link and the caregiver link. A reading that could not be taken is left
 * empty and named in fieldStatus; it is never saved as 0 or a normal value.
 * Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { bpText, buildVitalFieldStatus, notAvailableLabels, vitalText } from '../vitalsFieldStatus';
import { buildObservationVitals, hasVitals } from '../../post-op-care/services/postOpObservation';
import { entryProblem } from '../../ward-nurse/wardNurseLogic';
import { familyTickProblem } from '../../home-care/family/familyLogic';
import { vitalsDetails } from '../../home-care/family/public/ChartParts';
import type { VitalSigns } from '../../../types';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8').replace(/\r\n/g, '\n');

describe('vitals field status helpers', () => {
  it('shows Not available, a dash, or the reading', () => {
    const v = { temperature: 37.2, fieldStatus: { oxygenSaturation: 'not_available' } } as Partial<VitalSigns>;
    expect(vitalText(v, 'temperature', '°C')).toBe('37.2°C');
    expect(vitalText(v, 'oxygenSaturation', '%')).toBe('Not available');
    expect(vitalText(v, 'pulse')).toBe('—');
    expect(bpText({ fieldStatus: { bloodPressureSystolic: 'not_available' } })).toBe('Not available');
    expect(bpText({ bloodPressureSystolic: 120 })).toBe('120/—');
    expect(notAvailableLabels(v)).toEqual(['SpO2']);
  });

  it('drops a mark when the reading was typed after all', () => {
    expect(buildVitalFieldStatus(['temperature', 'pulse'], { temperature: 37, pulse: undefined })).toEqual({ pulse: 'not_available' });
    expect(buildVitalFieldStatus([], {})).toBeUndefined();
  });
});

describe('post-op monitoring', () => {
  const obs = { vitalSignsId: 'vs-1', patientId: 'p-1', surgeryId: 's-1', dayPostOp: 1, recordedAt: new Date(), recordedBy: 'u-1' } as never;
  it('never saves a blank reading as 0', () => {
    const v = buildObservationVitals({ heartRate: 90, overallCondition: 'stable', painScore: 2 } as never, obs)!;
    expect(v.pulse).toBe(90);
    expect(v.temperature).toBeUndefined();
    expect(v.oxygenSaturation).toBeUndefined();
  });
  it('charts a set whose readings were marked Not available', () => {
    const data = { notAvailable: ['oxygenSaturation'], heartRate: 90, overallCondition: 'stable', painScore: 2 } as never;
    expect(hasVitals(data)).toBe(true);
    expect(buildObservationVitals(data, obs)!.fieldStatus).toEqual({ oxygenSaturation: 'not_available' });
  });
});

describe('ward nurse link (same rules as app_ward_nurse_problem)', () => {
  const t = new Date().toISOString();
  const p = (details: object) => ({ v: 1, kind: 'vitals', clientEntryId: 'entry-0001', patientId: 'p-1', doneAt: t, deviceSubmittedAt: t, details });
  it('accepts a core reading marked Not available', () => {
    expect(entryProblem(p({ pulse: 88, rr: 18, sbp: 110, dbp: 70, notAvailable: ['temp', 'spo2'] }))).toBeNull();
  });
  it('still asks for every core reading not marked', () => {
    expect(entryProblem(p({ pulse: 88, rr: 18, sbp: 110, dbp: 70 }))).toBe('vitals');
  });
  it('refuses all marks and no reading, a reading also marked, or an unknown key', () => {
    expect(entryProblem(p({ notAvailable: ['temp', 'pulse', 'rr', 'sbp', 'dbp', 'spo2'] }))).toBe('vitals');
    expect(entryProblem(p({ temp: 37, pulse: 80, rr: 16, sbp: 120, dbp: 80, spo2: 98, notAvailable: ['temp'] }))).toBe('vitals');
    expect(entryProblem(p({ pulse: 80, rr: 16, sbp: 120, dbp: 80, spo2: 98, notAvailable: ['temperature'] }))).toBe('vitals');
  });
});

describe('caregiver link (same rules as app_home_care_family_problem)', () => {
  const t = new Date().toISOString();
  const doc = { tasks: [{ id: 't-v', kind: 'vitals' }] } as never;
  const tick = (details: object) => familyTickProblem({ v: 1, kind: 'family_tick', clientTickId: 'tick-00001', taskId: 't-v', doneAt: t, deviceSubmittedAt: t, doneBy: 'Relative', details } as never, doc);
  it('accepts marks with or without readings', () => {
    expect(tick({ pulse: 80, notAvailable: ['temp'] })).toBeNull();
    expect(tick({ notAvailable: ['sbp', 'dbp'] })).toBeNull();
    expect(tick({ sbp: 120, notAvailable: ['dbp'] })).toBeNull();
  });
  it('refuses weight, a reading also marked, and a lone BP number', () => {
    expect(tick({ pulse: 80, notAvailable: ['weightKg'] })).toBe('details');
    expect(tick({ pulse: 80, notAvailable: ['pulse'] })).toBe('details');
    expect(tick({ sbp: 120 })).toBe('vitals');
  });
  it('the form sends marks only for empty boxes', () => {
    const task = { items: [] } as never;
    expect(vitalsDetails(task, { pulse: '80', notAvailable: ['temp', 'pulse'] })).toEqual({ pulse: 80, notAvailable: ['temp'] });
  });
});

describe('the migration', () => {
  const sql = read('supabase/migrations/20270130100000_vital_signs_not_available.sql');
  it('adds one nullable column and keeps the helpers private', () => {
    expect(sql).toMatch(/ALTER TABLE public\.vital_signs ADD COLUMN IF NOT EXISTS field_status JSONB;/);
    expect(sql).not.toMatch(/DROP |CREATE TABLE|GRANT [^\n]*app_vital_/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.app_vital_field_status\(JSONB\) FROM PUBLIC, anon, authenticated;/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_ward_nurse_entry\(TEXT, TEXT, JSONB\) TO anon, authenticated, service_role;/);
  });
  it('maps link keys to the app field names the charts read', () => {
    for (const k of ['temperature', 'pulse', 'respiratoryRate', 'bloodPressureSystolic', 'bloodPressureDiastolic', 'oxygenSaturation', 'painScore', 'bloodGlucose']) {
      expect(sql).toContain(`'${k}')`);
    }
  });
  it('is the staged copy, when staged', () => {
    let staged: string | null = null;
    try { staged = readFileSync(join(ROOT, '../stage5-inputs/run-in-supabase-vital-signs-not-available.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql);
  });
});
