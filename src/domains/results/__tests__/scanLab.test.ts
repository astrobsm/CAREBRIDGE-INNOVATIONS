import { describe, it, expect } from 'vitest';
import { normaliseScan, parseSlipDate, SCAN_SYSTEM_PROMPT, SCAN_USER_TEXT } from '../scanLab';
import { buildResultRows } from '../labPanels';

const NOW = new Date(2026, 10, 29, 10, 0);

const reply = {
  test_name: 'FULL BLOOD COUNT',
  sample_date: '27/11/2026',
  components: [
    { name: 'Patient name', value: 'JOHN DOE', unit: null, reference_range: null, flag: null, readable: true },
    { name: 'Hospital No', value: 'UNTH/123', readable: true },
    { name: 'Haemoglobin', value: '6.8 L', unit: 'g/dL', reference_range: '12.0 - 16.0', flag: 'L', readable: true },
    { name: 'WBC', value: '14.2 x10^9/L', unit: null, reference_range: '4.0 - 11.0', flag: null, readable: true },
    { name: 'Platelets', value: null, unit: 'x10^9/L', reference_range: '150 - 400', flag: null, readable: false },
    { name: 'Hb', value: '7.0', unit: 'g/dL', readable: true },
    { name: 'Funny marker', value: '3.3', unit: 'u', reference_range: null, readable: true },
  ],
  unreadable: ['bottom right corner torn', null],
};

describe('normaliseScan', () => {
  const out = normaliseScan(reply, NOW);

  it('drops identifier rows and keeps result rows in order', () => {
    expect(out.rows.map(r => r.name)).toEqual(['Haemoglobin', 'WBC', 'Platelets', 'Hb', 'Funny marker']);
  });

  it('maps names to the dictionary and splits value, unit and printed flag', () => {
    const [hb, wbc] = out.rows;
    expect(hb).toMatchObject({ key: 'hb', value: '6.8', unit: 'g/dL', referenceRange: '12.0 - 16.0', printedFlag: 'L', readable: true });
    expect(wbc).toMatchObject({ key: 'wbc', value: '14.2', unit: 'x10^9/L', referenceRange: '4.0 - 11.0' });
    expect(hb.attention).toBeUndefined();
  });

  it('marks unreadable, duplicate and unknown rows for the clinician, never filling a value', () => {
    expect(out.rows[2]).toMatchObject({ key: 'plt', value: '', readable: false });
    expect(out.rows[2].attention).toMatch(/Unreadable/);
    expect(out.rows[3].attention).toMatch(/twice/);
    expect(out.rows[4].key).toBeUndefined();
    expect(out.rows[4].attention).toMatch(/no app range/);
  });

  it('reads the date day-first, the panel and the unreadable notes', () => {
    expect(out.sampleDate).toBe(new Date(2026, 10, 27).toISOString());
    expect(out.panelId).toBe('fbc');
    expect(out.testName).toBe('FULL BLOOD COUNT');
    expect(out.unreadable).toEqual(['bottom right corner torn']);
  });

  it('confirmed rows save through the same builder as typed results', () => {
    const { results, problems } = buildResultRows(out.rows.filter(r => r.readable && r.key), { at: new Date(out.sampleDate!) });
    expect(problems).toEqual([]);
    expect(results.find(r => r.parameterId === 'hb' && r.value === 6.8)).toMatchObject({ flag: 'LL', referenceRange: '12–16' });
    expect(results.find(r => r.parameterId === 'wbc')).toMatchObject({ value: 14.2, flag: 'H' });
  });

  it('tolerates junk: text, fences, wrong shapes', () => {
    expect(normaliseScan('not json').rows).toEqual([]);
    expect(normaliseScan('not json').unreadable[0]).toMatch(/readable answer/);
    expect(normaliseScan('```json\n{"components":[{"name":"Potassium","value":"5.9","unit":"mmol/L","readable":true}]}\n```').rows[0]).toMatchObject({ key: 'k', value: '5.9' });
    expect(normaliseScan({ components: 'x' }).rows).toEqual([]);
    expect(normaliseScan(null).rows).toEqual([]);
    expect(normaliseScan({ results: [{ test: 'Sodium', value: '<120' }] }).rows[0]).toMatchObject({ key: 'na', value: '<120' });
  });
});

describe('parseSlipDate', () => {
  it('reads ISO and day-first dates, rejects impossible and future ones', () => {
    expect(parseSlipDate('2026-11-28', NOW)).toBe(new Date(2026, 10, 28).toISOString());
    expect(parseSlipDate('03/11/26', NOW)).toBe(new Date(2026, 10, 3).toISOString());
    expect(parseSlipDate('31/02/2026', NOW)).toBeUndefined();
    expect(parseSlipDate('01/01/2027', NOW)).toBeUndefined();
    expect(parseSlipDate('yesterday', NOW)).toBeUndefined();
    expect(parseSlipDate(null, NOW)).toBeUndefined();
  });
});

describe('the scan prompt', () => {
  it('forbids guessing and identifiers, and sends no patient details', () => {
    expect(SCAN_SYSTEM_PROMPT).toMatch(/NEVER guess/);
    expect(SCAN_SYSTEM_PROMPT).toMatch(/Do NOT transcribe patient identifiers/);
    expect(SCAN_SYSTEM_PROMPT).toMatch(/"readable": false/);
    expect(SCAN_USER_TEXT).not.toMatch(/\$\{/);
  });
});
