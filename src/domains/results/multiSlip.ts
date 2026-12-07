/**
 * Several result pages at once (photos taken one after another, or photos
 * and PDFs chosen from the phone): each page is read by Claude separately,
 * then pages of the same test are joined into one table and different tests
 * become separate tables, each saved as its own investigation with its
 * pages attached. Pure: the sheet does the reading and the saving.
 */
import type { NormalisedScan, ScanRow } from './scanLab';

/** The most pages read in one go (each is one Claude call). */
export const MAX_SLIP_PAGES = 12;

export interface PageRead {
  /** 1-based position in the tray. */
  page: number;
  slipId: string;
  scan?: NormalisedScan;
  error?: string;
}

export interface ScanGroup {
  key: string;
  testName: string;
  panelId: string;
  sampleDate?: string;
  rows: ScanRow[];
  unreadable: string[];
  pages: number[];
  slipIds: string[];
}

const norm = (s: string | undefined) => (s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Same test: the same recognised panel, else the same printed test name. */
function groupKey(scan: NormalisedScan): string {
  if (scan.panelId) return `panel:${scan.panelId}`;
  const n = norm(scan.testName);
  return n ? `name:${n}` : '';
}

/**
 * Pages → tests. A page with no test name of its own continues the test of
 * the page before it (the second page of a long report rarely repeats the
 * heading). Rows repeated across pages are kept once (first reading wins).
 * Pages that failed or found nothing are listed in `notes`.
 */
export function groupPages(reads: PageRead[]): { groups: ScanGroup[]; notes: string[] } {
  const groups: ScanGroup[] = [];
  const notes: string[] = [];
  let last: ScanGroup | undefined;
  for (const r of [...reads].sort((a, b) => a.page - b.page)) {
    if (r.error) { notes.push(`Page ${r.page}: ${r.error}`); continue; }
    const scan = r.scan;
    if (!scan || !scan.rows.length) { notes.push(`Page ${r.page}: no results found`); continue; }
    const key = groupKey(scan);
    let g = key ? groups.find(x => x.key === key) : last;
    if (!g) {
      g = {
        key: key || `page:${r.page}`,
        testName: scan.testName || '',
        panelId: scan.panelId || '',
        sampleDate: scan.sampleDate,
        rows: [], unreadable: [], pages: [], slipIds: [],
      };
      groups.push(g);
    }
    if (!g.testName && scan.testName) g.testName = scan.testName;
    if (!g.sampleDate && scan.sampleDate) g.sampleDate = scan.sampleDate;
    const have = new Set(g.rows.map(x => norm(x.name)));
    for (const row of scan.rows) {
      const n = norm(row.name);
      if (n && have.has(n)) continue;
      if (n) have.add(n);
      g.rows.push({ ...row, id: `p${r.page}_${row.id}` });
    }
    g.unreadable.push(...scan.unreadable.map(u => (reads.length > 1 ? `page ${r.page}: ${u}` : u)));
    g.pages.push(r.page);
    g.slipIds.push(r.slipId);
    last = g;
  }
  return { groups, notes };
}

/** "page 1" / "pages 2–3" / "pages 1, 3 and 4" */
export function pagesLabel(pages: number[]): string {
  const p = [...pages].sort((a, b) => a - b);
  if (p.length === 1) return `page ${p[0]}`;
  const consecutive = p.every((n, i) => i === 0 || n === p[i - 1] + 1);
  if (consecutive) return `pages ${p[0]}–${p[p.length - 1]}`;
  return `pages ${p.slice(0, -1).join(', ')} and ${p[p.length - 1]}`;
}

/** Room left in the tray, and how many of the chosen files fit. */
export function trayRoom(current: number, adding: number): { take: number; dropped: number } {
  const take = Math.max(0, Math.min(adding, MAX_SLIP_PAGES - current));
  return { take, dropped: adding - take };
}
