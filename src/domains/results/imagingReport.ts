/**
 * Imaging and other narrative reports (ultrasound, Doppler, X-ray, CT, MRI,
 * echocardiography, ECG...): the study chosen from the request catalogue, the
 * pages photographed or chosen (photos or PDF), and the report's findings and
 * conclusion, typed or read by Claude for the clinician to check. Pure.
 *
 * The report is saved in the existing `investigations` store (the results are
 * "Findings", "Impression" and, when given, "Reported by"), so it shows on the
 * Results tab and the timeline like any other result. The pages are kept as
 * the patient's document photos, linked to that investigation.
 */
import { INVESTIGATION_CATALOG } from '../../services/investigationRequestService';
import type { Investigation, InvestigationCategory, InvestigationResult } from '../../types';

/** Catalogue sections whose results are a written report, not a table of values. */
export const REPORT_SECTIONS: InvestigationCategory[] = ['ultrasound', 'vascular', 'plain_xray', 'advanced_imaging', 'echocardiography', 'cardiac_preop'];

export interface ReportStudy {
  code: string;
  name: string;
  section: InvestigationCategory;
  /** The catalogue section's title, for grouping ("Ultrasound"). */
  sectionTitle: string;
}

const sectionTitle = (t: string) => t.replace(/^.*?—\s*/, '').trim() || t;

/** Every study that is reported in writing, grouped by section in catalogue order. */
export function reportStudies(): ReportStudy[] {
  const out: ReportStudy[] = [];
  for (const c of INVESTIGATION_CATALOG) {
    if (!REPORT_SECTIONS.includes(c.category)) continue;
    for (const g of c.groups) {
      // The cardiac work-up also lists blood tests; only its ECG studies are reports.
      if (c.category === 'cardiac_preop' && !/electrocardio/i.test(g.group)) continue;
      for (const it of g.items) out.push({ code: it.code, name: it.name, section: c.category, sectionTitle: sectionTitle(c.title) });
    }
  }
  return out;
}

/** Echo and ECG are cardiology; every other report is imaging. */
export function reportCategory(section: InvestigationCategory | undefined): Investigation['category'] {
  return section === 'echocardiography' || section === 'cardiac_preop' ? 'cardiology' : 'imaging';
}

/** A requested study on the patient's record that is still waiting for its report. */
export function awaitingReport(investigations: Investigation[]): Investigation[] {
  return investigations
    .filter(i => (i.category === 'imaging' || i.category === 'radiology' || i.category === 'cardiology')
      && i.status !== 'completed' && i.status !== 'cancelled' && !(i.results ?? []).length)
    .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
}

/** The report as result rows ("Findings", "Impression", "Reported by"), empty ones left out. */
export function reportResults(r: { findings?: string; impression?: string; reportedBy?: string }, at: Date): InvestigationResult[] {
  const rows: [string, string | undefined][] = [['Findings', r.findings], ['Impression', r.impression], ['Reported by', r.reportedBy]];
  return rows
    .map(([parameter, v]) => [parameter, (v ?? '').trim()] as const)
    .filter(([, v]) => v)
    .map(([parameter, value]) => ({ parameter, parameterName: parameter, value, resultDate: at, recordedAt: at }));
}

export const REPORT_SCAN_SYSTEM_PROMPT = `You read photographed or scanned medical reports (ultrasound, Doppler, X-ray, CT, MRI, echocardiography, ECG) for a hospital clinician. You transcribe; you do not interpret.
Return ONLY one JSON object:
{
  "study": string|null,
  "report_date": "YYYY-MM-DD"|null,
  "findings": string|null,
  "impression": string|null,
  "unreadable": [string]
}
Rules:
- "study": the examination as titled on the report (e.g. "Abdominopelvic ultrasound scan", "Lower limb arterial Doppler"); null if not printed.
- "findings": the body of the report (the description of each organ, vessel or structure), transcribed in full, in the report's own words and order. Keep measurements, units and sides (left / right) exactly as printed. Separate paragraphs with a blank line.
- "impression": the conclusion / impression / summary / diagnosis section as printed; null if the report has none. Never write your own conclusion.
- "report_date": the examination or report date printed; null if absent or unclear. Reports from Nigeria usually write dates day-first (DD/MM/YYYY).
- NEVER guess, complete or correct a word or a number. Write [unclear] where you cannot read a word.
- Do NOT transcribe patient identifiers or names: no patient name, hospital or folder number, age, address, phone number, and no names of doctors, sonographers or radiologists.
- "unreadable": short notes on parts you could not read. Empty array if none.
- If the images are not a medical report, return {"study": null, "report_date": null, "findings": null, "impression": null, "unreadable": ["not a medical report"]}.`;

export const REPORT_SCAN_USER_TEXT = 'Transcribe this report as the JSON object described. These are consecutive pages of one report. Leave out every patient identifier and every name.';

export interface ReadReport {
  study?: string;
  /** ISO date (local midnight) printed on the report. */
  date?: string;
  findings: string;
  impression: string;
  unreadable: string[];
}

const str = (v: unknown): string => {
  if (v == null) return '';
  const s = String(v).trim();
  return /^(null|n\/a|none|-|—)$/i.test(s) ? '' : s;
};

/** A printed date → ISO (local midnight). Day-first for slashed dates; rejects impossible and future dates. */
export function reportDate(input: unknown, now: Date = new Date()): string | undefined {
  const s = str(input);
  let y: number, m: number, d: number;
  let mm = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (mm) { y = +mm[1]; m = +mm[2]; d = +mm[3]; }
  else if ((mm = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/))) { d = +mm[1]; m = +mm[2]; y = +mm[3]; if (y < 100) y += 2000; }
  else return undefined;
  const dt = new Date(y, m - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) return undefined;
  if (dt.getTime() > now.getTime() + 24 * 3600_000 || y < 2000) return undefined;
  return dt.toISOString();
}

/** Lines that look like an identifier or a name are dropped from what Claude read. */
const IDENTIFIER_LINE = /^\s*(name|patient('s)? name|surname|hosp(ital)?\s*(no|number)|folder|reg(istration)?\s*no|mrn|address|phone|tel|age|sex|dob|date of birth|referr(ed|ing)( by| doctor| physician)?|sonographer|radiologist|reported by|signed|signature|consultant|dr\.?\s)\b.*$/gim;

export function cleanReportText(s: string): string {
  return s.replace(IDENTIFIER_LINE, '').replace(/\n{3,}/g, '\n\n').trim();
}

/** The JSON object in Claude's reply (fenced or not); null when there is none. */
export function parseReportReply(raw: string): unknown {
  const a = raw.indexOf('{');
  const b = raw.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try { return JSON.parse(raw.slice(a, b + 1)); } catch { return null; }
}

/** One reply from Claude (a batch of pages) → the report fields. */
export function normaliseReport(reply: unknown, now: Date = new Date()): ReadReport {
  const o = (reply && typeof reply === 'object' ? reply : {}) as Record<string, unknown>;
  const unreadable = Array.isArray(o.unreadable) ? o.unreadable.map(str).filter(Boolean) : [];
  return {
    study: str(o.study) || undefined,
    date: reportDate(o.report_date, now),
    findings: cleanReportText(str(o.findings)),
    impression: cleanReportText(str(o.impression)),
    unreadable,
  };
}

/** Batches of pages read in turn (the reader takes a few pages per call) → one report. */
export function mergeReports(parts: ReadReport[]): ReadReport {
  const join = (xs: string[]) => xs.map(x => x.trim()).filter(Boolean).join('\n\n');
  return {
    study: parts.find(p => p.study)?.study,
    date: parts.find(p => p.date)?.date,
    findings: join(parts.map(p => p.findings)),
    impression: join(parts.map(p => p.impression)),
    unreadable: [...new Set(parts.flatMap(p => p.unreadable))],
  };
}

/** Pages → batches for the reader (it takes up to `size` images at a time). */
export function batches<T>(pages: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < pages.length; i += size) out.push(pages.slice(i, i + size));
  return out;
}

const resultOf = (i: Pick<Investigation, 'results'>, p: string) =>
  (i.results ?? []).find(x => (x.parameter || x.parameterName || '').toLowerCase() === p.toLowerCase());

/** An investigation that holds a written report (Findings / Impression / Report), not lab values. */
export function isReport(i: Pick<Investigation, 'results'>): boolean {
  return !!(resultOf(i, 'Findings') || resultOf(i, 'Impression') || resultOf(i, 'Report'));
}

/** The report's parts, as saved. */
export function reportText(i: Pick<Investigation, 'results' | 'interpretation'>): { findings: string; impression: string; reportedBy: string } {
  const v = (p: string) => String(resultOf(i, p)?.value ?? '').trim();
  return { findings: v('Findings'), impression: v('Impression') || (i.interpretation ?? '').trim(), reportedBy: v('Reported by') };
}
