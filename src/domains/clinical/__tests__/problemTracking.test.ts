import { describe, it, expect } from 'vitest';
import {
  applyProgress, entriesFor, followUpReviews, linkPlanItems, planItemResults, progressEntryProblem, sortProblems,
} from '../clerking/problemTracking';
import { reconcileTracking } from '../clerking/lifecycle';
import { emptyClerking, emptyFollowUp } from '../clerking/engine';
import type { ClinicalPlanItem, ClinicalProblem, ProblemProgressEntry, StructuredClerking } from '../clerking/records';
import type { Suggestion } from '../clerking/types';

const NOW = '2026-11-28T10:00:00.000Z';
const problem = (id: string, label: string, extra: Partial<ClinicalProblem> = {}): ClinicalProblem => ({
  id, patientId: 'P1', encounterId: 'E1', suggestionId: id, label, reasons: [], dangerous: false, status: 'active',
  lastReview: null, createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z', ...extra,
});
const item = (id: string, text: string, reason?: string, extra: Partial<ClinicalPlanItem> = {}): ClinicalPlanItem => ({
  id, patientId: 'P1', encounterId: 'E1', suggestionId: id, kind: 'investigation', text, reason, status: 'pending',
  lastReview: null, createdAt: '2026-11-01T09:00:00.000Z', updatedAt: '2026-11-01T09:00:00.000Z', ...extra,
});
const entry = (extra: Partial<ProblemProgressEntry>): ProblemProgressEntry => ({
  id: 'x', patientId: 'P1', at: NOW, kind: 'response', authorId: 'u1', authorName: 'Dr A', createdAt: NOW, updatedAt: NOW, ...extra,
});

describe('linking plan items to problems', () => {
  it('links every item to the only accepted problem', () => {
    expect(linkPlanItems([{ id: 'p1', labels: ['Keloid'] }], [item('i1', 'FBC'), item('i2', 'Steroid injection')])).toEqual({ i1: 'p1', i2: 'p1' });
  });

  it('with several problems, links only where the reason or text names exactly one', () => {
    const problems = [{ id: 'p1', labels: ["Marjolin's ulcer (C44.9)", 'Marjolin ulcer'] }, { id: 'p2', labels: ['Wound infection'] }];
    const links = linkPlanItems(problems, [
      item('i1', 'Wedge biopsy of the edge', 'For Marjolin ulcer'),
      item('i2', 'Wound swab MCS', 'For Wound infection'),
      item('i3', 'FBC', 'For Marjolin ulcer; for Wound infection'), // ambiguous
      item('i4', 'Chest X-ray'),                                     // names neither
    ]);
    expect(links).toEqual({ i1: 'p1', i2: 'p2' });
  });

  it('never overrides a clinician choice, including a deliberate unlink', () => {
    const links = linkPlanItems([{ id: 'p1', labels: ['Keloid'] }], [item('i1', 'FBC', undefined, { problemId: 'p9' }), item('i2', 'FBC', undefined, { problemId: null })]);
    expect(links).toEqual({});
  });

  it('reconcileTracking links at signing, using the original suggestion text too', () => {
    const suggestions: Suggestion[] = [
      { id: 'dx1', kind: 'differential', text: 'Marjolin ulcer', edited: 'Probable Marjolin ulcer, left leg', reasons: [], source: 'rules', decision: 'accepted' },
      { id: 'dx2', kind: 'differential', text: 'Wound infection', reasons: [], source: 'rules', decision: 'accepted' },
      { id: 'inv1', kind: 'investigation', text: 'Wedge biopsy', reasons: ['For Marjolin ulcer'], source: 'rules', decision: 'accepted' },
      { id: 'inv2', kind: 'investigation', text: 'FBC', reasons: [], source: 'rules', decision: 'accepted' },
    ];
    const clerking = { kind: 'initial', status: 'signed', data: emptyClerking(), suggestions, summary: {}, narrative: '', version: 2, createdBy: 'u1' } as StructuredClerking;
    const out = reconcileTracking({ id: 'E1', patientId: 'P1', clerking }, { problems: [], planItems: [] }, NOW);
    const byText = Object.fromEntries(out.planItems.map(i => [i.text, i.problemId]));
    expect(byText['Wedge biopsy']).toBe('E1|dx1');
    expect(byText.FBC).toBeUndefined();
  });
});

describe('progress entries', () => {
  it('an entry with a status updates the problem status and last review', () => {
    const p = problem('p1', 'Burn wound');
    const next = applyProgress(p, entry({ problemId: 'p1', response: 'improved', status: 'improving', note: 'Granulating' }), NOW)!;
    expect(next.status).toBe('improving');
    expect(next.lastReview).toMatchObject({ status: 'improved', note: 'Granulating', at: NOW, by: 'Dr A' });
    expect(next.updatedAt).toBe(NOW);
  });

  it('an entry without a status, or for another problem, leaves the problem alone', () => {
    const p = problem('p1', 'Burn wound');
    expect(applyProgress(p, entry({ problemId: 'p1', kind: 'note', note: 'Seen' }), NOW)).toBeNull();
    expect(applyProgress(p, entry({ problemId: 'p2', status: 'resolved' }), NOW)).toBeNull();
  });

  it('a back-dated entry records history without overwriting a newer review', () => {
    const p = problem('p1', 'Burn wound', { status: 'worsening', lastReview: { status: 'worse', at: '2026-11-20T09:00:00.000Z' } });
    expect(applyProgress(p, entry({ problemId: 'p1', status: 'improving', at: '2026-11-10T09:00:00.000Z' }), NOW)).toBeNull();
  });

  it('validates what each kind needs', () => {
    expect(progressEntryProblem(entry({ kind: 'complication' }))).toBe('Name the complication');
    expect(progressEntryProblem(entry({ kind: 'intervention' }))).toBe('Describe the intervention');
    expect(progressEntryProblem(entry({ kind: 'response', response: 'worse', status: 'worsening' }))).toBe('A status needs a problem');
    expect(progressEntryProblem(entry({ kind: 'note', note: 'General review, well' }))).toBeNull();
    expect(progressEntryProblem(entry({ kind: 'complication', problemId: 'p1', complication: { name: 'Graft loss', anticipated: false, severity: 'moderate' } }))).toBeNull();
  });

  it('a signed follow-up writes one review entry per reviewed problem, idempotently', () => {
    const fu = emptyFollowUp();
    fu.problems = [
      { problemId: 'p1', label: 'Burn wound', status: 'improved', note: 'Smaller' },
      { problemId: 'p2', label: 'Anaemia', status: 'not_reviewed' },
      { problemId: 'p3', label: 'Cellulitis', status: 'ruled_out' },
    ];
    const problems = [problem('p1', 'Burn wound'), problem('p2', 'Anaemia'), problem('p3', 'Cellulitis')];
    const rows = followUpReviews({ id: 'F1', patientId: 'P1', data: fu }, problems, { id: 'u1', name: 'Dr A', role: 'consultant' }, NOW);
    expect(rows.map(r => [r.id, r.kind, r.response, r.status])).toEqual([
      ['F1|review|p1', 'review', 'improved', 'improving'],
      ['F1|review|p3', 'review', undefined, 'ruled_out'],
    ]);
    expect(rows[0]).toMatchObject({ encounterId: 'F1', note: 'Smaller', authorRole: 'consultant' });
  });

  it('lists active problems first and logs entries chronologically', () => {
    const sorted = sortProblems([problem('a', 'A', { status: 'resolved' }), problem('b', 'B', { status: 'improving' }), problem('c', 'C', { status: 'worsening' })]);
    expect(sorted.map(p => p.id)).toEqual(['c', 'b', 'a']);
    const log = entriesFor([
      entry({ id: '2', problemId: 'p1', at: '2026-11-05T00:00:00.000Z' }),
      entry({ id: '1', problemId: 'p1', at: '2026-11-02T00:00:00.000Z' }),
      entry({ id: 'g', at: '2026-11-03T00:00:00.000Z' }),
    ], 'p1');
    expect(log.map(e => e.id)).toEqual(['1', '2']);
  });

  it('shows results already recorded for a linked investigation', () => {
    const it = item('i1', 'Full blood count', undefined, { lastReview: { note: 'Sent 25/11' } });
    const res = planItemResults(it, [{
      encounterId: 'E1',
      lines: [{ id: 'l1', section: 'investigations', text: 'Full blood count (FBC)', source: { kind: 'protocol', label: 'x' }, test: { id: 'fbc', analytes: ['hb'] } }],
      results: [
        { testId: 'fbc', analyte: 'hb', value: 9.1, unit: 'g/dL', flag: 'low', via: 'direct', confirmed: true, at: NOW },
        { testId: 'fbc', analyte: 'hb', value: 7, unit: 'g/dL', via: 'scan', confirmed: false, at: NOW },
      ],
    }]);
    expect(res).toEqual(['Sent 25/11', 'hb 9.1 g/dL (low)']);
  });
});

import { fieldsForKind } from '../clerking/problemTracking';
describe('progress sheet asks only what fits the kind', () => {
  it('shows intervention fields only for interventions, complications for complications and reviews', () => {
    expect(fieldsForKind('intervention')).toEqual({ intervention: true, response: true, complication: false });
    expect(fieldsForKind('complication')).toEqual({ intervention: false, response: false, complication: true });
    expect(fieldsForKind('review')).toEqual({ intervention: false, response: true, complication: true });
    expect(fieldsForKind('note')).toEqual({ intervention: false, response: false, complication: false });
  });
});
