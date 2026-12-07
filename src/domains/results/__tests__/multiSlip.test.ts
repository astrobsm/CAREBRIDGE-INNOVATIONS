import { describe, it, expect } from 'vitest';
import { MAX_SLIP_PAGES, groupPages, pagesLabel, trayRoom, type PageRead } from '../multiSlip';
import type { NormalisedScan, ScanRow } from '../scanLab';

const row = (name: string, value: string, id = name): ScanRow => ({ id, name, value, unit: '', readable: true } as ScanRow);
const scan = (testName: string | undefined, rows: ScanRow[], extra: Partial<NormalisedScan> = {}): NormalisedScan =>
  ({ testName, rows, unreadable: [], ...extra });

describe('reading several result pages at once', () => {
  it('pages of the same test join; a different test becomes its own table', () => {
    const reads: PageRead[] = [
      { page: 1, slipId: 's1', scan: scan('Full Blood Count', [row('Hb', '11.2'), row('WBC', '6.1')], { panelId: 'fbc', sampleDate: '2026-12-05T00:00:00' }) },
      { page: 2, slipId: 's2', scan: scan('Electrolytes, Urea & Creatinine', [row('Na', '138'), row('K', '4.1')], { panelId: 'eucr' }) },
      { page: 3, slipId: 's3', scan: scan('E/U/Cr', [row('Urea', '5.2'), row('Creatinine', '88'), row('K', '9.9')], { panelId: 'eucr' }) },
    ];
    const { groups, notes } = groupPages(reads);
    expect(notes).toEqual([]);
    expect(groups.map(g => [g.panelId, g.pages, g.slipIds])).toEqual([
      ['fbc', [1], ['s1']],
      ['eucr', [2, 3], ['s2', 's3']],
    ]);
    // K is on both pages: the first reading is kept, not doubled.
    expect(groups[1].rows.map(r => `${r.name}=${r.value}`)).toEqual(['Na=138', 'K=4.1', 'Urea=5.2', 'Creatinine=88']);
    expect(groups[0].sampleDate).toBe('2026-12-05T00:00:00');
  });

  it('a page with no heading continues the test before it', () => {
    const { groups } = groupPages([
      { page: 1, slipId: 'a', scan: scan('Liver Function Tests', [row('ALT', '30')]) },
      { page: 2, slipId: 'b', scan: scan(undefined, [row('ALP', '90')]) },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].testName).toBe('Liver Function Tests');
    expect(groups[0].rows.map(r => r.name)).toEqual(['ALT', 'ALP']);
    expect(groups[0].pages).toEqual([1, 2]);
  });

  it('row ids stay unique across pages', () => {
    const { groups } = groupPages([
      { page: 1, slipId: 'a', scan: scan('LFT', [row('ALT', '30', 'r0')]) },
      { page: 2, slipId: 'b', scan: scan('LFT', [row('AST', '25', 'r0')]) },
    ]);
    const ids = groups[0].rows.map(r => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('pages that failed or showed nothing are reported, the rest still read', () => {
    const { groups, notes } = groupPages([
      { page: 2, slipId: 'b', error: 'Claude is busy' },
      { page: 1, slipId: 'a', scan: scan('FBC', [row('Hb', '12')], { unreadable: ['MCV'] }) },
      { page: 3, slipId: 'c', scan: scan('FBC', []) },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].unreadable).toEqual(['page 1: MCV']);
    expect(notes).toEqual(['Page 2: Claude is busy', 'Page 3: no results found']);
  });

  it('a single page keeps the old wording', () => {
    const { groups } = groupPages([{ page: 1, slipId: 'a', scan: scan('FBC', [row('Hb', '12')], { unreadable: ['MCV'] }) }]);
    expect(groups[0].unreadable).toEqual(['MCV']);
  });

  it('labels pages naturally, and the tray holds a limited number', () => {
    expect(pagesLabel([1])).toBe('page 1');
    expect(pagesLabel([3, 2])).toBe('pages 2–3');
    expect(pagesLabel([1, 3, 4])).toBe('pages 1, 3 and 4');
    expect(trayRoom(10, 5)).toEqual({ take: MAX_SLIP_PAGES - 10, dropped: 5 - (MAX_SLIP_PAGES - 10) });
    expect(trayRoom(MAX_SLIP_PAGES, 1)).toEqual({ take: 0, dropped: 1 });
  });
});
