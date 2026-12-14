/**
 * Paste results: identifiers removed before Claude sees the text, every test
 * on every date its own table (so trends get every point), and the text kept
 * on the device until saved. Fictional patient and results only.
 */
import { describe, it, expect } from 'vitest';
import { groupPasted, loadPasteDraft, normalisePasted, prepPastedText, savePasteDraft, PASTE_MAX_CHARS, type KeyValueStore } from '../pasteLab';
import { usableDraft } from '../slipTrayDraft';

const IDS = ['Ada', 'Testpatient', 'TEST 0042', '08000000001'];

const PASTED = `UNIVERSITY TEACHING LAB — RESULT
Name: Ada Testpatient
Hosp No: TEST 0042
Age: 46   Sex: F
Phone: 08000000001

FULL BLOOD COUNT  12/12/2026
Hb 10.2 g/dL (12-16) L
WBC 14.5 x10^9/L H
Platelets 320 x10^9/L

Electrolytes 12/12/2026
Na 131 mmol/L
K 4.1 mmol/L
Comment: Ada Testpatient sample slightly haemolysed
Dr. Test Labscientist`;

describe('identifiers never leave the device', () => {
  it('drops labelled identifier lines and replaces the patient\'s own details', () => {
    const out = prepPastedText(PASTED, IDS);
    expect(out).not.toMatch(/Ada|Testpatient|TEST 0042|08000000001|Labscientist/);
    expect(out).not.toMatch(/^Name:|^Hosp No|^Age:|^Phone:/m);
    // The results themselves are all still there.
    for (const s of ['Hb 10.2 g/dL (12-16) L', 'WBC 14.5', 'Platelets 320', 'Na 131', 'K 4.1', '12/12/2026']) expect(out).toContain(s);
    // A free-text line keeps its content with the name replaced.
    expect(out).toMatch(/Comment: \[PATIENT\] \[PATIENT\] sample slightly haemolysed/);
  });

  it('is trimmed to the limit', () => {
    expect(prepPastedText('Hb 10\n'.repeat(10_000), []).length).toBeLessThanOrEqual(PASTE_MAX_CHARS);
  });
});

describe('Claude\'s reply → tables', () => {
  const now = new Date(2026, 11, 14, 9, 0);
  const reply = JSON.stringify({
    tests: [
      { test_name: 'Full blood count', sample_date: '2026-12-12', components: [
        { name: 'Haemoglobin', value: '10.2', unit: 'g/dL', reference_range: '12-16', flag: 'L', readable: true },
        { name: 'WBC', value: '14.5', unit: 'x10^9/L', reference_range: null, flag: 'H', readable: true },
        { name: 'Patient name', value: 'X', unit: null, reference_range: null, flag: null, readable: true },
      ], unreadable: [] },
      { test_name: 'Full blood count', sample_date: '2026-12-05', components: [
        { name: 'Haemoglobin', value: '9.1', unit: 'g/dL', reference_range: '12-16', flag: 'L', readable: true },
      ], unreadable: [] },
      { test_name: 'Electrolytes', sample_date: '2026-12-12', components: [
        { name: 'Sodium', value: '131', unit: 'mmol/L', reference_range: null, flag: null, readable: true },
        { name: 'Potassium', value: '4.1', unit: 'mmol/L', reference_range: null, flag: null, readable: true },
      ], unreadable: [] },
      { test_name: 'Empty', sample_date: null, components: [], unreadable: ['a line was cut off'] },
    ],
  });

  it('one table per test per date, oldest first; identifier rows dropped', () => {
    const { scans, notes } = normalisePasted(reply, now);
    expect(scans).toHaveLength(3);
    expect(notes).toEqual(['a line was cut off']);
    const groups = groupPasted(scans);
    expect(groups.map(g => [g.testName, g.sampleDate?.slice(0, 10) ? new Date(g.sampleDate).getDate() : null, g.rows.length])).toEqual([
      ['Full blood count', 5, 1],
      ['Full blood count', 12, 2],
      ['Electrolytes', 12, 2],
    ]);
    expect(groups.flatMap(g => g.rows.map(r => r.name))).not.toContain('Patient name');
    // No pages: these tables carry no photos.
    expect(groups.every(g => g.pages.length === 0 && g.slipIds.length === 0)).toBe(true);
  });

  it('never invents a value: an unreadable line stays blank for the clinician', () => {
    const { scans } = normalisePasted({ tests: [{ test_name: 'FBC', sample_date: null, components: [{ name: 'Haemoglobin', value: null, unit: null, reference_range: null, flag: null, readable: false }], unreadable: [] }] }, now);
    expect(scans[0].rows[0]).toMatchObject({ value: '', readable: false });
    expect(scans[0].rows[0].attention).toMatch(/Unreadable/);
  });

  it('a future or impossible date is dropped, not trusted', () => {
    const { scans } = normalisePasted({ tests: [{ test_name: 'FBC', sample_date: '2027-03-01', components: [{ name: 'Haemoglobin', value: '11', readable: true }] }] }, now);
    expect(scans[0].sampleDate).toBeUndefined();
  });

  it('tolerates a bad reply, a reply in a code fence, and a single test without the wrapper', () => {
    expect(normalisePasted('not json', now)).toEqual({ scans: [], notes: ['Claude did not return a readable answer'] });
    expect(normalisePasted('```json\n{"tests": []}\n```', now).scans).toEqual([]);
    expect(normalisePasted({ test_name: 'FBC', components: [{ name: 'Haemoglobin', value: '11', readable: true }] }, now).scans).toHaveLength(1);
  });
});

describe('nothing pasted or photographed is lost to a reload', () => {
  const store = (): KeyValueStore & { data: Map<string, string> } => {
    const data = new Map<string, string>();
    return { data, getItem: k => data.get(k) ?? null, setItem: (k, v) => { data.set(k, v); }, removeItem: k => { data.delete(k); } };
  };

  it('the pasted text is kept per patient until saved, for up to 3 days', () => {
    const s = store();
    const t0 = Date.UTC(2026, 11, 14, 8);
    savePasteDraft(s, 'pt-1', 'Hb 10.2', t0);
    expect(loadPasteDraft(s, 'pt-1', t0 + 3600_000)).toBe('Hb 10.2');
    expect(loadPasteDraft(s, 'pt-2', t0)).toBe('');
    expect(loadPasteDraft(s, 'pt-1', t0 + 4 * 86_400_000)).toBe('');
    savePasteDraft(s, 'pt-1', 'Hb 10.2', t0);
    savePasteDraft(s, 'pt-1', '', t0);
    expect(s.data.size).toBe(0);
    expect(loadPasteDraft(null, 'pt-1')).toBe('');
  });

  it('photographed pages are offered back only when recent and whole', () => {
    const now = Date.UTC(2026, 11, 14, 8);
    const slip = { id: 'pg-1', dataUrl: 'data:image/jpeg;base64,AAAA', thumbDataUrl: 'data:image/jpeg;base64,AA', width: 1, height: 1, bytes: 3 };
    expect(usableDraft({ patientId: 'pt-1', slips: [slip], at: now - 3600_000 }, now)).toEqual([slip]);
    expect(usableDraft({ patientId: 'pt-1', slips: [slip], at: now - 4 * 86_400_000 }, now)).toEqual([]);
    expect(usableDraft({ patientId: 'pt-1', slips: [{ ...slip, dataUrl: '' }], at: now }, now)).toEqual([]);
    expect(usableDraft(undefined, now)).toEqual([]);
  });
});
