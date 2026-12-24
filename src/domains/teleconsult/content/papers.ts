/**
 * Prescriptions and test requests released to the patient's private page
 * (20270125100000). Shared by the clinician's panel and the patient's page, so
 * no EMR imports here.
 *
 * DRAFT wording for the owner.
 */

export const PAPERS_CONTENT_STATUS = 'DRAFT: for the owner' as const;

export type PaperKind = 'prescription' | 'test_request';

/** One line of a paper: a medicine or a test. */
export interface PaperItem {
  name: string;
  /** As written for a pharmacist or lab ("1 g · by mouth · 8 hourly · 5 days"). */
  detail?: string;
  /** In plain words for the patient ("every 8 hours (3 times a day)"). */
  plain?: string;
}

/** What is frozen on release (the server checks the limits below). */
export interface PaperContent {
  title: string;
  /** The date written on the paper, as shown ("24 Dec 2026"). */
  date?: string;
  items: PaperItem[];
  note?: string;
}

/** A paper as the clinician releases it. Keys: rx:<prescription id>, test:<request id>. */
export interface ReleasePaper {
  key: string;
  kind: PaperKind;
  content: PaperContent;
}

export const PAPER_LIMITS = { papers: 20, items: 30, title: 80, name: 120, detail: 300, plain: 300, note: 1000, date: 40 } as const;
export const PAPER_KEY_RE = /^(rx|test):[A-Za-z0-9_-]{1,64}$/;

export const PAPER_KIND_LABEL: Record<PaperKind, string> = {
  prescription: 'Prescription',
  test_request: 'Test request',
};

/** The heading on the patient's page. */
export const PAPERS_HEADING = 'Your prescriptions and test requests';

/** Shown with the papers on the patient's page (DRAFT). */
export const PAPERS_PATIENT_NOTE =
  'Show these to a pharmacy or laboratory, on your phone or printed. They may call the clinic to confirm them before they give you medicines or do the tests. If anything here is unclear, ask the clinic.';

/** Shown on each prescription for the patient (DRAFT). */
export const PRESCRIPTION_PATIENT_NOTE = 'Take your medicines as written on the label. Ask the pharmacist if anything is unclear.';

/** Text a check of one paper would refuse, or '' (mirrors app_teleconsult_paper_problem). */
export function paperProblem(p: ReleasePaper): string {
  if (!PAPER_KEY_RE.test(p.key)) return 'key';
  if (p.kind !== 'prescription' && p.kind !== 'test_request') return 'kind';
  if ((p.kind === 'prescription') !== p.key.startsWith('rx:')) return 'kind';
  const c = p.content;
  if (!c.title.trim() || c.title.trim().length > PAPER_LIMITS.title) return 'title';
  if ((c.date ?? '').length > PAPER_LIMITS.date) return 'date';
  if ((c.note ?? '').length > PAPER_LIMITS.note) return 'note';
  if (c.items.length < 1 || c.items.length > PAPER_LIMITS.items) return 'items';
  for (const it of c.items) {
    if (!it.name.trim() || it.name.trim().length > PAPER_LIMITS.name) return 'item';
    if ((it.detail ?? '').length > PAPER_LIMITS.detail || (it.plain ?? '').length > PAPER_LIMITS.plain) return 'item';
  }
  return '';
}

/** A paper as one block of text (copying, and the staff history). */
export function paperText(c: PaperContent): string {
  const lines = [c.title + (c.date ? ` (${c.date})` : '')];
  for (const it of c.items) lines.push(`- ${it.name}${it.detail ? `: ${it.detail}` : ''}${it.plain ? ` (${it.plain})` : ''}`);
  if (c.note) lines.push(c.note);
  return lines.join('\n');
}
