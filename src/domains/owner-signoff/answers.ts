/**
 * Owner sign-off answers: checking, saving a draft, submitting, the answer
 * that applies, progress and the CSV export. Pure.
 *
 * States: no record -> draft -> submitted. Changing a submitted answer keeps
 * it in `history` (with when it was submitted and replaced) and makes the
 * record a draft again; until that draft is submitted the earlier submitted
 * answer still applies (a confirmed price stays on bills meanwhile).
 */
import type {
  OwnerSignoffAnswer, SignoffActor, SignoffAnswerInput, SignoffHistoryEntry, SignoffItem, SignoffSection,
} from './types';

export class SignoffAnswerError extends Error {}

export const MAX_PRICE = 100_000_000;
export const MAX_TEXT = 2000;

export const SECTION_LABELS: Record<SignoffSection, string> = {
  A: 'Lab request form: tube for each test',
  B: 'Consumable prices',
  C: 'Procedure fees',
  D: 'Clinical questions from the specialty review',
  E: 'Dose auto-fill checks',
  F: 'Drug-reaction screen',
};

/** Prices and fees are applied in the app when submitted; the rest are recorded for the developer to apply. */
export const appliesLive = (section: SignoffSection) => section === 'B' || section === 'C';

/** A checked, normalised answer for this item, or a SignoffAnswerError. */
export function checkAnswer(item: Pick<SignoffItem, 'answerType' | 'title'>, input: SignoffAnswerInput): SignoffAnswerInput {
  const text = input.text?.trim() || undefined;
  if (text && text.length > MAX_TEXT) throw new SignoffAnswerError(`Keep the text under ${MAX_TEXT} characters.`);
  if (item.answerType === 'ok_change') {
    if (input.kind === 'agree') return { kind: 'agree', ...(text ? { text } : {}) };
    if (input.kind === 'change') {
      if (!text) throw new SignoffAnswerError('Write what to change.');
      return { kind: 'change', text };
    }
    throw new SignoffAnswerError('Choose Agree or Change.');
  }
  if (input.kind === 'not_offered') {
    if (item.answerType !== 'fee') throw new SignoffAnswerError('Only a procedure can be marked not offered.');
    return { kind: 'not_offered', ...(text ? { text } : {}) };
  }
  if (input.kind === 'price') {
    const v = input.value;
    if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0) throw new SignoffAnswerError('Give the amount in naira (more than 0).');
    if (!Number.isInteger(v)) throw new SignoffAnswerError('Give a whole number of naira.');
    if (v > MAX_PRICE) throw new SignoffAnswerError('That amount is too large.');
    return { kind: 'price', value: v, ...(text ? { text } : {}) };
  }
  throw new SignoffAnswerError(item.answerType === 'fee' ? 'Give the fee, or mark it not offered.' : 'Give the price.');
}

const same = (a: SignoffAnswerInput, b: SignoffAnswerInput) =>
  a.kind === b.kind && (a.value ?? null) === (b.value ?? null) && (a.text ?? '') === (b.text ?? '');

/**
 * Save an answer as a draft. A submitted answer that is changed goes into the
 * history and the record becomes a draft; an unchanged one is returned as it is.
 */
export function saveDraft(existing: OwnerSignoffAnswer | undefined, item: SignoffItem, input: SignoffAnswerInput,
  by: SignoffActor, nowIso: string): OwnerSignoffAnswer {
  const a = checkAnswer(item, input);
  // null, not undefined: an upsert leaves out undefined columns and the cloud would keep the old value.
  const answer = { kind: a.kind, value: a.value ?? null, text: a.text ?? null };
  if (!existing) {
    return { id: item.id, itemId: item.id, section: item.section, ...answer, status: 'draft',
      answeredBy: by.id, answeredByName: by.name ?? null, answeredAt: nowIso, history: [], createdAt: nowIso, updatedAt: nowIso };
  }
  if (same(existing, a)) return existing;
  const history = existing.status === 'submitted' ? [...existing.history, snapshot(existing, nowIso)] : existing.history;
  return { ...existing, ...answer, status: 'draft', answeredBy: by.id, answeredByName: by.name ?? null, answeredAt: nowIso,
    submittedBy: null, submittedByName: null, submittedAt: null, history, updatedAt: nowIso };
}

function snapshot(a: OwnerSignoffAnswer, replacedAt: string): SignoffHistoryEntry {
  return { kind: a.kind, value: a.value ?? null, text: a.text ?? null, answeredBy: a.answeredBy, answeredByName: a.answeredByName,
    answeredAt: a.answeredAt, submittedBy: a.submittedBy ?? a.answeredBy, submittedByName: a.submittedByName,
    submittedAt: a.submittedAt ?? a.answeredAt, replacedAt };
}

/** Submit a draft. A submitted answer is returned as it is. */
export function submitAnswer(a: OwnerSignoffAnswer, by: SignoffActor, nowIso: string): OwnerSignoffAnswer {
  if (a.status === 'submitted') return a;
  // An edit back to exactly the last submitted answer: restore it rather than add a duplicate.
  const last = a.history[a.history.length - 1];
  if (last && same(last, a)) return discardDraft(a, nowIso);
  return { ...a, status: 'submitted', submittedBy: by.id, submittedByName: by.name ?? null, submittedAt: nowIso, updatedAt: nowIso };
}

/** Undo the change to a submitted answer: the last submitted answer becomes current again. */
export function discardDraft(a: OwnerSignoffAnswer, nowIso: string): OwnerSignoffAnswer {
  if (a.status !== 'draft') return a;
  const last = a.history[a.history.length - 1];
  if (!last) throw new SignoffAnswerError('This answer was never submitted: change it instead.');
  return { ...a, kind: last.kind, value: last.value, text: last.text, status: 'submitted',
    answeredBy: last.answeredBy, answeredByName: last.answeredByName, answeredAt: last.answeredAt,
    submittedBy: last.submittedBy, submittedByName: last.submittedByName, submittedAt: last.submittedAt,
    history: a.history.slice(0, -1), updatedAt: nowIso };
}

/** The answer that applies: the submitted one, or while a change is drafted, the last one submitted. */
export function appliedAnswer(a: OwnerSignoffAnswer | undefined): (SignoffAnswerInput & { submittedAt: string }) | null {
  if (!a) return null;
  if (a.status === 'submitted') return { kind: a.kind, value: a.value, text: a.text, submittedAt: a.submittedAt ?? a.updatedAt };
  const last = a.history[a.history.length - 1];
  return last ? { kind: last.kind, value: last.value, text: last.text, submittedAt: last.submittedAt } : null;
}

/** Does this answer change what the app uses? */
export function isChange(item: Pick<SignoffItem, 'provisional'>, a: SignoffAnswerInput | null | undefined): boolean {
  if (!a) return false;
  if (a.kind === 'change' || a.kind === 'not_offered') return true;
  if (a.kind === 'price') return a.value !== item.provisional;
  return false;
}

/** How the answer reads ("Agree", "₦2,000", "Not offered", "Change: ..."). */
export function answerText(a: SignoffAnswerInput | null | undefined): string {
  if (!a) return '';
  switch (a.kind) {
    case 'agree': return a.text ? `Agree (${a.text})` : 'Agree';
    case 'change': return `Change: ${a.text ?? ''}`;
    case 'price': return `${naira(a.value ?? 0)}${a.text ? ` (${a.text})` : ''}`;
    case 'not_offered': return a.text ? `Not offered (${a.text})` : 'Not offered';
  }
}

export const naira = (n: number) => `₦${Math.round(n).toLocaleString('en-US')}`;

export type SignoffFilter = 'all' | 'unanswered' | 'changed' | 'drafts';

export function matchesFilter(item: SignoffItem, a: OwnerSignoffAnswer | undefined, f: SignoffFilter): boolean {
  if (f === 'unanswered') return !a;
  if (f === 'changed') return isChange(item, a);
  if (f === 'drafts') return a?.status === 'draft';
  return true;
}

export function matchesSearch(item: SignoffItem, q: string): boolean {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = [item.title, item.current, item.detail, item.group, item.catalogueId].filter(Boolean).join(' ').toLowerCase();
  return words.every(w => hay.includes(w));
}

export interface SignoffProgress { total: number; answered: number; submitted: number; drafts: number; changed: number }

export function progress(items: SignoffItem[], answers: Map<string, OwnerSignoffAnswer>): SignoffProgress {
  const p: SignoffProgress = { total: items.length, answered: 0, submitted: 0, drafts: 0, changed: 0 };
  for (const i of items) {
    const a = answers.get(i.id);
    if (!a) continue;
    p.answered++;
    if (a.status === 'submitted') p.submitted++; else p.drafts++;
    if (isChange(i, a)) p.changed++;
  }
  return p;
}

const csvCell = (v: unknown) => {
  const s = v === undefined || v === null ? '' : String(v);
  // Formula injection: a cell starting = + - @ is read as text by spreadsheets.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

export const CSV_HEADER = ['Section', 'Item id', 'Group', 'Item', 'Current value', 'Answer', 'Amount (NGN)', 'Text', 'Changes the app',
  'Status', 'Answered by', 'Answered at', 'Submitted by', 'Submitted at', 'Earlier answers'];

/** The answers as CSV (one row per answered item, in item order); every item with `includeUnanswered`. */
export function answersCsv(items: SignoffItem[], answers: Map<string, OwnerSignoffAnswer>, includeUnanswered = false): string {
  const rows = [CSV_HEADER];
  for (const i of items) {
    const a = answers.get(i.id);
    if (!a && !includeUnanswered) continue;
    rows.push([
      `${i.section}. ${SECTION_LABELS[i.section]}`, i.id, i.group, i.title, i.current,
      a ? ({ agree: 'Agree', change: 'Change', price: 'Price', not_offered: 'Not offered' } as const)[a.kind] : '',
      a?.kind === 'price' ? String(a.value) : '', a?.text ?? '', a ? (isChange(i, a) ? 'yes' : 'no') : '',
      a?.status ?? 'unanswered', a?.answeredByName ?? a?.answeredBy ?? '', a?.answeredAt ?? '',
      a?.submittedByName ?? a?.submittedBy ?? '', a?.submittedAt ?? '',
      (a?.history ?? []).map(h => `${answerText(h)} (submitted ${h.submittedAt.slice(0, 10)})`).join(' | '),
    ]);
  }
  return rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
