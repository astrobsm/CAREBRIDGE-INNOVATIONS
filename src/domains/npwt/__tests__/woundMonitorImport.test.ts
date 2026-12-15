/** Filling a new NPWT session from the Wound Progress Monitor (fictional data only). */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join, resolve } from 'path';
import { fieldsFromMonitor, latestMonitorPhoto, monitorImportOptions, woundLocationText } from '../woundMonitorImport';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';

const JPG = (n: number) => `data:image/jpeg;base64,/9j/${'A'.repeat(n)}`;
const wound = (over: Partial<MonitoredWound> = {}): MonitoredWound => ({
  id: 'w1', patientId: 'p1', label: 'Right foot ulcer', woundType: 'Diabetic foot ulcer — neuropathic', woundChronicity: 'chronic',
  anatomicalLocation: 'Foot - plantar', bodySide: 'Right', status: 'active', createdAt: '2026-11-01T09:00:00Z', updatedAt: '2026-11-01T09:00:00Z', ...over,
} as MonitoredWound);
const ass = (id: string, at: string, over: Partial<WoundAssessment> = {}): WoundAssessment => ({
  id, woundId: 'w1', patientId: 'p1', assessedAt: at, createdAt: at, updatedAt: at, ...over,
});

const a1 = ass('a1', '2026-12-01T09:00:00Z', { lengthCm: 8, widthCm: 6, depthCm: 2, areaCm2: 37.7, photos: [{ id: 'f1', imageData: JPG(4), takenAt: '2026-12-01T09:00:00Z' }] });
const a2 = ass('a2', '2026-12-08T09:00:00Z', {
  lengthCm: 6.04, widthCm: 4.5, depthCm: 1.5, areaCm2: 21.2, granulationPct: 64.6, exudateAmount: 'light', exudateType: 'serosanguineous',
  photos: [{ id: 'f2', imageData: JPG(5), takenAt: '2026-12-08T09:00:00Z' }],
});
const a3 = ass('a3', '2026-12-12T09:00:00Z', { lengthCm: 5, widthCm: 4, depthCm: 1, areaCm2: 15.7, exudateAmount: 'moderate', exudateType: 'serous' });

describe('fields from the latest record', () => {
  it('takes the latest assessment; maps exudate and the trend to the NPWT form', () => {
    const { fields, latest } = fieldsFromMonitor(wound(), [a2, a1, a3]);
    expect(latest?.id).toBe('a3');
    expect(fields).toEqual({
      woundChronicity: 'chronic', woundClassification: 'Diabetic foot ulcer — neuropathic', woundLocation: 'Right foot - plantar',
      length: 5, width: 4, depth: 1, exudateAmount: 'moderate', exudateType: 'serous', woundCondition: 'improving',
    });
  });

  it('maps the monitor wording to the NPWT wording, rounds to one decimal', () => {
    const { fields } = fieldsFromMonitor(wound(), [a1, a2]);
    expect(fields).toMatchObject({ length: 6, width: 4.5, granulationPercent: 65, exudateAmount: 'scant', exudateType: 'serosanguinous' });
  });

  it('a worsening wound reads as deteriorating; one assessment gives no condition', () => {
    const worse = ass('a9', '2026-12-15T09:00:00Z', { lengthCm: 9, widthCm: 7, areaCm2: 49.5 });
    expect(fieldsFromMonitor(wound(), [a1, a2, a3, worse]).fields.woundCondition).toBe('deteriorating');
    expect(fieldsFromMonitor(wound(), [a1]).fields.woundCondition).toBeUndefined();
  });

  it('never fills what was not recorded, and says what is left', () => {
    const { fields, missing } = fieldsFromMonitor(wound({ woundType: undefined, woundChronicity: undefined, anatomicalLocation: undefined, bodySide: undefined }), []);
    expect(fields).toEqual({});
    expect(missing).toEqual(['wound type', 'location', 'length and width', 'depth', 'wound class', 'undermining and tunnelling (the monitor does not record them)']);
  });

  it('an older wound without a chronicity gets it from its type; another patient’s assessment is ignored', () => {
    const { fields } = fieldsFromMonitor(wound({ woundChronicity: undefined }), [a1, ass('x', '2026-12-20T09:00:00Z', { woundId: 'w-other', lengthCm: 99 })]);
    expect(fields.woundChronicity).toBe('chronic');
    expect(fields.length).toBe(8);
  });

  it('location reads naturally', () => {
    expect(woundLocationText({ anatomicalLocation: 'Sacrum' })).toBe('Sacrum');
    expect(woundLocationText({ anatomicalLocation: 'Left leg', bodySide: 'Left' })).toBe('Left leg');
    expect(woundLocationText({ anatomicalLocation: 'Heel', bodySide: 'Right' })).toBe('Right heel');
  });
});

describe('the latest photo', () => {
  it('the newest photo held on this device, even from an earlier assessment than the record', () => {
    const { photo, onlyOnline } = latestMonitorPhoto(wound(), [a1, a2, a3]);
    expect(photo).toMatchObject({ id: 'f2', assessmentId: 'a2', dataUrl: JPG(5) });
    expect(onlyOnline).toBe(false);
  });
  it('a newer photo held only online is flagged, the local one used', () => {
    const online = ass('a4', '2026-12-14T09:00:00Z', { photos: [{ id: 'f4', url: 'https://example.test/f4.jpg', takenAt: '2026-12-14T09:00:00Z' }] });
    const r = latestMonitorPhoto(wound(), [a1, a2, online]);
    expect(r.photo?.id).toBe('f2');
    expect(r.onlyOnline).toBe(true);
  });
  it('no photo: none', () => {
    expect(latestMonitorPhoto(wound(), [a3]).photo).toBeUndefined();
  });
});

describe('options for the patient', () => {
  it('active wounds of this patient only, newest record first', () => {
    const sacrum = wound({ id: 'w2', label: 'Sacral pressure injury', anatomicalLocation: 'Sacrum', bodySide: undefined });
    const healed = wound({ id: 'w3', status: 'healed' });
    const other = wound({ id: 'w4', patientId: 'p2' });
    const s1 = ass('s1', '2026-12-14T09:00:00Z', { woundId: 'w2', lengthCm: 3, widthCm: 2 });
    const opts = monitorImportOptions([wound(), sacrum, healed, other], [a1, a2, a3, s1], 'p1');
    expect(opts.map(o => o.woundId)).toEqual(['w2', 'w1']);
    expect(opts[0].label).toBe('Sacral pressure injury · Sacrum');
    expect(opts[1]).toMatchObject({ assessmentId: 'a3', photo: { id: 'f2' } });
  });
});

describe('wiring', () => {
  it('the NPWT form offers the import and the photo, by tap only', () => {
    const page = readFileSync(join(resolve(__dirname, '../../../..'), 'src/domains/npwt/pages/NPWTPage.tsx'), 'utf8');
    expect(page).toMatch(/data-testid="npwt-import-monitor"/);
    expect(page).toMatch(/data-testid="npwt-import-photo"/);
    expect(page).toMatch(/onClick=\{\(\) => importFromMonitor\(importChoice, true\)\}/);
  });
});
