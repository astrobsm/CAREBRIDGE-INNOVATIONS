/**
 * The lab link's rules: the payload check (the same as the server's
 * app_home_care_lab_problem), when a request is due, what is left to do on
 * it, and who entered a result on a lab link. Pure; imports only types and
 * the GPS check, so the public lab page can use it.
 */

import { validLatLng } from '../visits/geo';
import { LAB_LIMITS, type LabEntryPayload, type LabLinkRequest, type LabLinkTest, type LabLocation } from './labLinkTypes';

const ISO_OK = (s: unknown) => typeof s === 'string' && s.length <= 40 && Number.isFinite(Date.parse(s));
const LOCATION_ERRORS = ['denied', 'unavailable', 'timeout', 'unsupported'];
const ENTRY_KEYS = new Set(['v', 'kind', 'clientEntryId', 'requestId', 'action', 'doneAt', 'deviceSubmittedAt', 'doneBy', 'location', 'results', 'note']);
const RESULT_KEYS = new Set(['testId', 'result', 'isAbnormal', 'notes']);

export function labLocationProblem(l: LabLocation | undefined): boolean {
  if (l === undefined) return false;
  if (!l || typeof l !== 'object') return true;
  if ('error' in l) return !LOCATION_ERRORS.includes(l.error);
  return !validLatLng(l.lat, l.lng) || !(typeof l.accuracyM === 'number' && l.accuracyM >= 0 && l.accuracyM <= 100_000);
}

/** What is wrong with an entry for this request, or null. */
export function labEntryProblem(p: LabEntryPayload, request: Pick<LabLinkRequest, 'id' | 'status' | 'tests'> | undefined): string | null {
  if (!p || p.v !== 1 || p.kind !== 'lab_entry') return 'version';
  if (Object.keys(p).some(k => !ENTRY_KEYS.has(k))) return 'unknown field';
  if (!/^[A-Za-z0-9_-]{8,80}$/.test(p.clientEntryId ?? '')) return 'clientEntryId';
  if (!request || request.id !== p.requestId) return 'request';
  if (request.status === 'cancelled') return 'cancelled';
  if (p.action !== 'collected' && p.action !== 'results') return 'action';
  if (!ISO_OK(p.doneAt) || !ISO_OK(p.deviceSubmittedAt)) return 'time';
  if (Date.parse(p.doneAt) > Date.parse(p.deviceSubmittedAt) + 5 * 60_000) return 'time';
  const name = (p.doneBy ?? '').trim();
  if (!name || name.length > LAB_LIMITS.nameMax) return 'doneBy';
  if (p.note != null && (typeof p.note !== 'string' || p.note.length > LAB_LIMITS.noteMax)) return 'note';
  if (labLocationProblem(p.location)) return 'location';
  if (p.action === 'collected') return p.results !== undefined ? 'results' : null;
  if (!Array.isArray(p.results) || p.results.length < 1 || p.results.length > LAB_LIMITS.results) return 'results';
  const seen = new Set<string>();
  for (const r of p.results) {
    if (!r || typeof r !== 'object' || Object.keys(r).some(k => !RESULT_KEYS.has(k))) return 'results';
    if (typeof r.testId !== 'string' || seen.has(r.testId)) return 'results';
    const t = request.tests.find(x => x.id === r.testId);
    if (!t) return 'test';
    seen.add(r.testId);
    if (typeof r.result !== 'string' || !r.result.trim() || r.result.trim().length > LAB_LIMITS.resultMax) return 'result';
    if (r.isAbnormal !== undefined && typeof r.isAbnormal !== 'boolean') return 'results';
    if (r.notes !== undefined && (typeof r.notes !== 'string' || r.notes.length > LAB_LIMITS.resultNotesMax)) return 'results';
    if (t.result?.trim() && !t.enteredOnLabLink) return 'resulted';
  }
  if (new TextEncoder().encode(JSON.stringify(p)).length > LAB_LIMITS.payloadMax) return 'too large';
  return null;
}

export const LAB_PROBLEM_TEXT: Record<string, string> = {
  version: 'This page is out of date. Reload it.',
  'unknown field': 'This page is out of date. Reload it.',
  clientEntryId: 'Something went wrong with this entry. Try again.',
  request: 'This request is not on this link. Ask the coordinator.',
  cancelled: 'This request was cancelled. Ask the coordinator.',
  action: 'Something went wrong with this entry. Try again.',
  time: 'Check the time (not in the future).',
  doneBy: 'Write your name.',
  note: `The note is too long (${LAB_LIMITS.noteMax} characters at most).`,
  location: 'The location could not be read. Try again, or send it without the location.',
  results: 'Check the results entered.',
  test: 'This test is no longer on the request. Reload the page.',
  result: `Enter each result (${LAB_LIMITS.resultMax} characters at most).`,
  resulted: 'A result was already entered by the practice. Call the coordinator to change it.',
  'too large': 'This entry is too long. Shorten the notes.',
  'too old': 'This was more than 3 days ago and cannot be entered here. Call the coordinator.',
  limit: 'Too many entries today. Call the coordinator.',
};

/** The day a plan request is due, from its id (hclab-<enrolment>-<item>-YYYYMMDD), as YYYY-MM-DD. */
export function labDueDay(requestId: string): string | null {
  const m = /-(\d{4})(\d{2})(\d{2})$/.exec(requestId);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export type LabStep = 'collect' | 'results' | 'done';

/** What is left on a request: collect the sample, enter the results, or nothing. */
export function labStep(r: Pick<LabLinkRequest, 'status' | 'collected_at' | 'tests'>): LabStep {
  const missing = r.tests.filter(t => !t.result?.trim()).length;
  if (r.status === 'completed' || (r.tests.length > 0 && missing === 0)) return 'done';
  if (r.status === 'pending' && !r.collected_at) return 'collect';
  return 'results';
}

/** Can the lab link enter (or correct) this test's result? Never one the practice entered. */
export const labCanEnter = (t: Pick<LabLinkTest, 'result' | 'enteredOnLabLink'>) => !t.result?.trim() || !!t.enteredOnLabLink;

/** "Entered on the lab link by A, B" for a request's tests, or null. */
export function labLinkEnteredBy(tests: readonly unknown[] | undefined): string | null {
  const names = [...new Set((tests ?? [])
    .map(t => t as { enteredOnLabLink?: unknown; uploadedByName?: unknown })
    .filter(t => t.enteredOnLabLink === true)
    .map(t => String(t.uploadedByName ?? '').replace(/ \(lab link\)$/, '').trim())
    .filter(Boolean))];
  return names.length ? `Entered on the lab link by ${names.join(', ')}` : null;
}
