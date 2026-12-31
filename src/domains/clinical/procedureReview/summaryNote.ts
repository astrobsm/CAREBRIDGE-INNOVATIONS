/**
 * The care plan summary as the review's saved note (owner 27 Dec: the short,
 * structured summary is what the record keeps once the review is approved).
 *
 * When a review is signed, the encounter's ordinary free-text fields (which
 * the timeline, the team briefing deck, the clinical summary and the
 * discharge summary read) are rewritten from the care plan summary
 * (summaryPdf.ts buildCarePlanSummary):
 *   presenting complaint            -> history of presenting illness
 *   findings, latest results, scores and alerts -> examination findings
 *   diagnosis to cautions           -> treatment plan
 *   approval                        -> notes
 * Past medical and social history keep what the review wrote at its last save
 * (the summary has no section for them).
 *
 * Nothing is lost: the full review (every answer, the long narrative, every
 * plan line with its reason) stays in the encounter's procedureReview block,
 * and "Full record" still prints it. Drafts and reviews waiting for review
 * keep the long text until they are signed. Pure.
 */
import type { ReviewDocSection, ReviewDocument } from './pdf';

/** Sections that are examination findings in the note. */
const FINDINGS = new Set(['Summary of clinical findings', 'Latest results and corrections', 'Scores', 'Alerts']);

/** One table row as a line: "HbA1c; Status: To do", "URGENT: Ceftriaxone; Route: iv; Dose: 1 g". */
function rowText(headers: string[], row: string[]): string {
  let urgent = false;
  const parts: string[] = [];
  row.forEach((raw, k) => {
    const c = String(raw ?? '').replace(/\s*\n\s*/g, ', ').trim();
    const h = headers[k] ?? '';
    if (!c || c === '-') return;
    if (/^priority$/i.test(h)) { urgent = /urgent/i.test(c); return; }
    parts.push(parts.length && h ? `${h}: ${c}` : c);
  });
  return `${urgent ? 'URGENT: ' : ''}${parts.join('; ')}`;
}

/** A summary section as plain text, its title first; empty when it has nothing to say. */
export function sectionAsText(s: ReviewDocSection, withTitle = true): string {
  const lines: string[] = [];
  if (s.body) lines.push(s.body);
  for (const b of s.bullets ?? []) lines.push(`\u2022 ${b}`);
  if (s.table) for (const row of s.table.rows) { const t = rowText(s.table.headers, row); if (t) lines.push(`\u2022 ${t}`); }
  if (!lines.length) return '';
  return withTitle ? `${s.title}:\n${lines.join('\n')}` : lines.join('\n');
}

export interface SummaryNote {
  historyOfPresentIllness?: string;
  findings?: string;
  treatmentPlan?: string;
  notes: string;
}

export const SUMMARY_NOTE_LEAD = 'Care plan summary. The full review record is kept with the review (Full record).';

/** The note's line when the 7-day meal plan could not be built while signing (the table is otherwise in the note). */
export const MEAL_PLAN_POINTER = '7-day meal plan: not built while signing; print it with the care plan summary (Export PDF).';

/**
 * The encounter's note fields from the care plan summary (with its 7-day meal
 * plan table, owner 30 Dec 2026). `mealPlanPrinted`: the targets allow a meal
 * plan but it is not in the summary, so the note points to the PDF.
 */
export function noteFromSummary(doc: ReviewDocument, opts: { mealPlanPrinted?: boolean } = {}): SummaryNote {
  if (opts.mealPlanPrinted) {
    doc = {
      ...doc,
      sections: doc.sections.map(s => (s.title === 'Nutrition' ? { ...s, bullets: [...(s.bullets ?? []), MEAL_PLAN_POINTER] } : s)),
    };
  }
  const join = (list: ReviewDocSection[]) => list.map(s => sectionAsText(s)).filter(Boolean).join('\n\n') || undefined;
  const complaint = doc.sections.filter(s => s.title === 'Presenting complaint');
  const findings = doc.sections.filter(s => FINDINGS.has(s.title));
  const approval = doc.sections.filter(s => s.kind === 'declaration');
  const plan = doc.sections.filter(s => !complaint.includes(s) && !findings.includes(s) && !approval.includes(s));
  return {
    historyOfPresentIllness: complaint.map(s => sectionAsText(s, false)).filter(Boolean).join('\n') || undefined,
    findings: join(findings),
    treatmentPlan: join(plan),
    notes: [SUMMARY_NOTE_LEAD, ...approval.map(s => sectionAsText(s, false)).filter(Boolean)].join('\n'),
  };
}
