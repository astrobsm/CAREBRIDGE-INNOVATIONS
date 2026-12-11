/**
 * A scanned transfusion monitoring chart: Claude's reply → the chart's series
 * of readings placed as pre-, during- and post-transfusion observations, with
 * every blank cell kept blank (no made-up defaults), and the monitoring chart
 * saved only from what the clinician confirmed. Synthetic chart values only.
 */
import { describe, it, expect } from 'vitest';
import {
  TRANSFUSION_SCAN_SYSTEM_PROMPT, TRANSFUSION_SCAN_USER_TEXT, chartFieldsFromScan, chartProblems, groupByPhase, normaliseTransfusionScan,
  phaseFromClock, phaseFromLabel, readingProblems, toMonitoringEntries, transfusionScanText, writtenBp, writtenNumber,
  type TransfusionChartScan,
} from '../transfusionChartScan';

const reply = {
  ward_bed: 'Ward T / Bed 9', chart_date: '2026-12-10', product_type: 'Packed red cells', unit_number: 'TEST-UNIT-001',
  start_time: '10:00', end_time: '12:30',
  readings: [
    { row_label: 'Pre-transfusion', clock_time: '09:50', phase: 'pre', temperature: '36.8', pulse: '84', bp: '118/76', respiratory_rate: '18', spo2: '98', volume_ml: null, symptoms: null, initials: 'TN', readable: true },
    // pulse left blank on the chart: must stay blank
    { row_label: '15 min after start', clock_time: null, phase: 'during', temperature: '37.0', pulse: null, bp: '120/78', respiratory_rate: null, spo2: '97', volume_ml: '50', symptoms: 'None', initials: 'TN', readable: true },
    { row_label: '30 min', phase: 'during', temperature: '37.1', pulse: '88', bp: null, readable: false },
    { row_label: 'End', phase: 'during', temperature: '37.0', pulse: '86', bp: '122/80', volume_ml: '280' },
    { row_label: '1 hr post-transfusion', phase: 'post', temperature: '36.9', pulse: '82', bp: '120/80' },
    // a completely empty row is not a reading
    { row_label: '1 hr', phase: 'during', temperature: null, pulse: null, bp: null },
  ],
  total_volume_ml: '280', complications: null, outcome: 'completed_uneventful', unreadable: ['BP at 30 min illegible'],
};

describe('the prompt asks only for what is on the page', () => {
  it('forbids invented, copied or "normal" values and patient identifiers', () => {
    expect(TRANSFUSION_SCAN_SYSTEM_PROMPT).toMatch(/NEVER invent, estimate, complete or copy a value: a blank cell is null/);
    expect(TRANSFUSION_SCAN_SYSTEM_PROMPT).toMatch(/Do not fill in a "normal" value/);
    expect(TRANSFUSION_SCAN_SYSTEM_PROMPT).toMatch(/Do NOT transcribe patient identifiers/);
    expect(TRANSFUSION_SCAN_USER_TEXT).toMatch(/a blank cell is null/);
    // no clinical thresholds are put to Claude
    expect(TRANSFUSION_SCAN_SYSTEM_PROMPT).not.toMatch(/normal range|threshold|fever if|tachycardi/i);
  });
});

describe('normalising Claude\'s reply', () => {
  const s = normaliseTransfusionScan(JSON.stringify(reply));
  it('reads the chart fields and drops rows with nothing written', () => {
    expect(s).toMatchObject({ wardBed: 'Ward T / Bed 9', chartDate: '2026-12-10', productType: 'Packed red cells', unitNumber: 'TEST-UNIT-001', startTime: '10:00', endTime: '12:30', totalVolume: '280', outcome: 'completed_uneventful' });
    expect(s.readings.map(r => r.rowLabel)).toEqual(['Pre-transfusion', '15 min after start', '30 min', 'End', '1 hr post-transfusion']);
    expect(s.unreadable).toEqual(['BP at 30 min illegible']);
  });
  it('a blank cell stays blank (null), never a default', () => {
    const r15 = s.readings[1];
    expect(r15.pulse).toBeNull();
    expect(r15.respiratoryRate).toBeNull();
    expect(s.readings[2].bp).toBeNull();
    expect(s.readings[0].volumeInfused).toBeNull();
    expect(s.complications).toBeNull();
  });
  it('keeps "readable: false" rows marked', () => {
    expect(s.readings[2].readable).toBe(false);
    expect(s.readings[0].readable).toBe(true);
  });
  it('accepts a fenced reply; a broken reply is an empty scan with a note, not an invented one', () => {
    expect(normaliseTransfusionScan('```json\n' + JSON.stringify(reply) + '\n```').readings).toHaveLength(5);
    const bad = normaliseTransfusionScan('not json');
    expect(bad.readings).toEqual([]);
    expect(bad.chartDate).toBeNull();
    expect(bad.unreadable[0]).toMatch(/readable answer/);
  });
  it('an invalid date, time or outcome is dropped (null), not repaired', () => {
    const x = normaliseTransfusionScan({ chart_date: '2026-02-30', start_time: '25:00', outcome: 'probably fine', readings: [] });
    expect(x.chartDate).toBeNull();
    expect(x.startTime).toBeNull();
    expect(x.outcome).toBeNull();
    expect(normaliseTransfusionScan({ chart_date: '10/12/2026', readings: [] }).chartDate).toBeNull();
  });
  it('"N/A", "-" and empty strings are blank', () => {
    const x = normaliseTransfusionScan({ readings: [{ row_label: 'End', temperature: 'N/A', pulse: '-', bp: '  ', spo2: '96' }] });
    expect(x.readings[0]).toMatchObject({ temperature: null, pulse: null, bp: null, spo2: '96' });
  });
});

describe('pre / during / post', () => {
  it('places rows by the app template wording', () => {
    expect(phaseFromLabel('Pre-transfusion')).toBe('pre');
    expect(phaseFromLabel('Baseline')).toBe('pre');
    expect(phaseFromLabel('15 min after start')).toBe('during');
    expect(phaseFromLabel('1.5 hr')).toBe('during');
    expect(phaseFromLabel('End')).toBe('during');
    expect(phaseFromLabel('1 hr post-transfusion')).toBe('post');
    expect(phaseFromLabel('After transfusion')).toBe('post');
    expect(phaseFromLabel('10:40')).toBeNull();
    expect(phaseFromLabel('')).toBeNull();
  });
  it('a clock-time row is placed by the chart\'s own start and end times, only when both were read', () => {
    expect(phaseFromClock('09:45', '10:00', '12:30')).toBe('pre');
    expect(phaseFromClock('10:00', '10:00', '12:30')).toBe('during');
    expect(phaseFromClock('12:30', '10:00', '12:30')).toBe('during');
    expect(phaseFromClock('13:30', '10:00', '12:30')).toBe('post');
    expect(phaseFromClock('13:30', '10:00', null)).toBeNull();
    expect(phaseFromClock('01:00', '23:00', '02:00')).toBeNull(); // across midnight: the clinician places it
  });
  it('the label wins over Claude\'s phase; an unclear row is left unplaced', () => {
    const s = normaliseTransfusionScan({ start_time: null, end_time: null, readings: [
      { row_label: 'Pre-transfusion', phase: 'during', pulse: '80' },
      { row_label: null, clock_time: '11:00', phase: null, pulse: '82' },
      { row_label: 'Obs', phase: 'post', pulse: '84' },
    ] });
    expect(s.readings.map(r => r.phase)).toEqual(['pre', null, 'post']);
    const g = groupByPhase(s.readings);
    expect(g.pre).toHaveLength(1);
    expect(g.post).toHaveLength(1);
    expect(g.unplaced.map(r => r.clockTime)).toEqual(['11:00']);
  });
  it('the series maps onto pre, during and post in chart order', () => {
    const g = groupByPhase(normaliseTransfusionScan(reply).readings);
    expect(g.pre.map(r => r.rowLabel)).toEqual(['Pre-transfusion']);
    expect(g.during.map(r => r.rowLabel)).toEqual(['15 min after start', '30 min', 'End']);
    expect(g.post.map(r => r.rowLabel)).toEqual(['1 hr post-transfusion']);
    expect(g.unplaced).toEqual([]);
  });
});

describe('values are checked, never guessed', () => {
  it('written numbers', () => {
    expect(writtenNumber('37.2')).toBe(37.2);
    expect(writtenNumber('37,2')).toBe(37.2);
    expect(writtenNumber('98%')).toBe(98);
    expect(writtenNumber('88/min')).toBe(88);
    expect(writtenNumber('36.8°C')).toBe(36.8);
    expect(writtenNumber('')).toBeUndefined();
    expect(writtenNumber(null)).toBeUndefined();
    expect(writtenNumber('afebrile')).toBeNaN();
  });
  it('blood pressure', () => {
    expect(writtenBp('120 / 80')).toBe('120/80');
    expect(writtenBp('120/80 mmHg')).toBe('120/80');
    expect(writtenBp(null)).toBeUndefined();
    expect(writtenBp('normal')).toBeNull();
  });
  it('a non-number or an unplaced row must be put right before saving', () => {
    const s = normaliseTransfusionScan({ readings: [{ row_label: 'Obs', temperature: 'warm', bp: 'ok' }] });
    const p = readingProblems(s.readings);
    expect(p.join(' | ')).toMatch(/choose pre, during or post/);
    expect(p.join(' | ')).toMatch(/temperature "warm" is not a number/);
    expect(p.join(' | ')).toMatch(/BP "ok" is not in the form 120\/80/);
    expect(() => toMonitoringEntries(s.readings)).toThrow();
  });
});

describe('saving the confirmed chart', () => {
  it('entries: pre first, then during, then post; blank cells left out (undefined), never filled', () => {
    const s = normaliseTransfusionScan(reply);
    const e = toMonitoringEntries(s.readings);
    expect(e.map(x => [x.time, x.phase])).toEqual([
      ['Pre-transfusion', 'pre'], ['15 min after start', 'during'], ['30 min', 'during'], ['End', 'during'], ['1 hr post-transfusion', 'post'],
    ]);
    expect(e[0]).toMatchObject({ temperature: 36.8, pulse: 84, bp: '118/76', respiratoryRate: 18, spo2: 98, nurseInitials: 'TN', clockTime: '09:50' });
    expect(e[0].volumeInfused).toBeUndefined();
    expect('pulse' in e[1]).toBe(false); // the blank pulse at 15 min stays blank
    expect('respiratoryRate' in e[1]).toBe(false);
    expect('bp' in e[2]).toBe(false);
    expect(e[3].volumeInfused).toBe(280);
  });
  it('the chart fields come from the scan; blanks stay blank', () => {
    const f = chartFieldsFromScan(normaliseTransfusionScan(reply));
    expect(f.chartDate.getFullYear()).toBe(2026);
    expect(f.chartDate.getMonth()).toBe(11);
    expect(f.chartDate.getDate()).toBe(10);
    expect(f).toMatchObject({ wardBed: 'Ward T / Bed 9', productType: 'Packed red cells', unitNumber: 'TEST-UNIT-001', startTime: '10:00', endTime: '12:30', totalVolumeTransfused: 280, outcome: 'completed_uneventful' });
    expect(f.complications).toBeUndefined();
    expect(f.entries).toHaveLength(5);
  });
  it('a chart date that was not read is not assumed: the clinician enters it', () => {
    const s: TransfusionChartScan = { ...normaliseTransfusionScan(reply), chartDate: null };
    expect(chartProblems(s)[0]).toMatch(/Enter the chart date/);
    expect(() => chartFieldsFromScan(s)).toThrow(/chart date/);
  });
  it('no outcome is recorded unless a box was ticked', () => {
    const f = chartFieldsFromScan({ ...normaliseTransfusionScan(reply), outcome: null });
    expect(f.outcome).toBeUndefined();
  });
  it('the text kept with the chart lists the readings by phase', () => {
    const t = transfusionScanText(normaliseTransfusionScan(reply));
    expect(t).toMatch(/Pre-transfusion:\nPre-transfusion: T 36\.8, P 84/);
    expect(t).toMatch(/During the transfusion:/);
    expect(t).toMatch(/Post-transfusion:\n1 hr post-transfusion/);
    expect(t).not.toMatch(/undefined|null/);
  });
});
