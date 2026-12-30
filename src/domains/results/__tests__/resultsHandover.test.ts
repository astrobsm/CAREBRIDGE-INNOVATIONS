/**
 * The results handover block (owner 30 Dec 2026): discharge, ward round
 * handover, referral and consult letters. Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import type { Investigation, InvestigationRequestBundle } from '../../../types';
import {
  buildResultsHandover, handoverAtFor, resultsHandoverLines, resultsHandoverText,
  RESULTS_HANDOVER_DRAFT_NOTE, RESULTS_HANDOVER_WORDING_CONFIRMED,
} from '../resultsHandover';
import { REPEAT_SOURCE_PREFIX } from '../repeatRequests';
import { BNFC } from '../labReview';
import { summaryLines, type ConsultSummaryInput } from '../../consults/consultLetter';

const H = 3_600_000;
const D = 24 * H;
const NOW = new Date('2026-12-30T10:00:00Z');
const PID = 'pt-fictional-dsh';
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

let seq = 0;
const inv = (at: string, rows: Array<[string, string, string]>, name = 'Results', id = `inv-dsh-${++seq}`): Investigation => ({
  id, patientId: PID, name, status: 'completed', createdAt: at, completedAt: at,
  results: rows.map(([parameter, value, unit]) => ({ parameter, value, unit, resultDate: at })),
} as unknown as Investigation);

const ADULT = { id: PID, dateOfBirth: '1970-03-01', gender: 'female', chronicConditions: [] as string[] };
const CHILD_NO_DOB = { id: PID, dateOfBirth: null, gender: 'male', chronicConditions: [] as string[] };
const EUCR = (at: string, k: string, cr = '80') =>
  inv(at, [['Sodium', '138', 'mmol/L'], ['Potassium', k, 'mmol/L'], ['Urea', '5', 'mmol/L'], ['Creatinine', cr, 'umol/L']], 'E/U/Cr');

describe('results handover: results', () => {
  it('hands over an abnormal result with its key correction, critical first', () => {
    const h = buildResultsHandover({ investigations: [EUCR(ago(5 * H), '2.4')], patient: ADULT, now: NOW });
    expect(h.noRecentResults).toBe(false);
    expect(h.results).toHaveLength(1);
    expect(h.results[0]).toMatch(/^Electrolytes/);
    expect(h.results[0]).toMatch(/Potassium 2\.4 mmol\/L \(low\)/);
    expect(h.results[0]).toMatch(/ — /); // the first correction step follows the action
  });

  it('names an all-normal panel once instead of leaving it out', () => {
    const fbc = inv(ago(D), [['Haemoglobin', '13.0', 'g/dL'], ['WBC', '6', 'x10^9/L'], ['Platelets', '250', 'x10^9/L']], 'Full blood count');
    const h = buildResultsHandover({ investigations: [fbc], patient: ADULT, now: NOW });
    expect(h.results).toEqual([]);
    expect(h.normal.join(' ')).toMatch(/Full blood count/);
    expect(resultsHandoverLines(h)[0]).toMatch(/^Within range: /);
  });

  it('never reads missing results as normal', () => {
    const h = buildResultsHandover({ investigations: [], patient: ADULT, now: NOW });
    expect(h.noRecentResults).toBe(true);
    expect(resultsHandoverLines(h)[0]).toBe('No results in the last 7 days.');
  });

  it('lists results older than 7 days as not used, not as current', () => {
    const h = buildResultsHandover({ investigations: [EUCR(ago(12 * D), '2.4')], patient: ADULT, now: NOW });
    expect(h.results).toEqual([]);
    expect(h.older.join(' ')).toMatch(/Electrolytes/);
    expect(h.noRecentResults).toBe(true);
  });

  it('gives a child (or an unknown age) no adult dose: the BNF for Children line instead', () => {
    const h = buildResultsHandover({ investigations: [EUCR(ago(5 * H), '2.4')], patient: CHILD_NO_DOB, now: NOW });
    expect(h.isChild).toBe(true);
    const text = h.results.join(' ');
    expect(text).toContain(BNFC);
    expect(text.replace(BNFC, '')).not.toMatch(/\b\d+(?:\.\d+)?\s*(?:mg|mmol|mL|units?)\b(?!\s*\/)/);
  });

  it('ignores results dated after the handover time (a past discharge)', () => {
    const h = buildResultsHandover({ investigations: [EUCR(new Date(NOW.getTime() + 2 * D).toISOString(), '2.4')], patient: ADULT, now: NOW });
    expect(h.results).toEqual([]);
    expect(h.noRecentResults).toBe(true);
  });
});

describe('results handover: warnings and repeats', () => {
  it('carries an open trend warning (creatinine doubling within 48 hours)', () => {
    const h = buildResultsHandover({ investigations: [EUCR(ago(40 * H), '4.0', '80'), EUCR(ago(2 * H), '4.0', '170')], patient: ADULT, now: NOW });
    expect(h.warnings.length).toBeGreaterThan(0);
    expect(h.warnings.join(' ')).toMatch(/Creatinine/);
    expect(resultsHandoverLines(h).some(l => l.startsWith('Warning: '))).toBe(true);
  });

  it('carries a repeat test still waiting, marked overdue once its time has passed', () => {
    const bundle = {
      id: 'b-dsh-1', patientId: PID, hospitalId: 'h-test', sourceModule: 'general', sourceAssessmentId: `${REPEAT_SOURCE_PREFIX}x`,
      requestDate: new Date(NOW.getTime() - 8 * H), requestedBy: 'u1', priority: 'urgent', clinicalNotes: 'Repeat test: Potassium low',
      items: [{ id: 'i1', category: 'biochemistry', group: 'Electrolytes', code: 'electrolytes', name: 'Electrolytes', ticked: true, investigationId: 'inv-req',
        modifiers: { due: 'x', _dueAt: new Date(NOW.getTime() - 2 * H).toISOString() } }],
      status: 'requested', createdAt: new Date(NOW.getTime() - 8 * H), updatedAt: new Date(NOW.getTime() - 8 * H),
    } as unknown as InvestigationRequestBundle;
    const requested = { id: 'inv-req', patientId: PID, name: 'Electrolytes', status: 'requested', createdAt: ago(8 * H), results: [] } as unknown as Investigation;
    const h = buildResultsHandover({ investigations: [requested], bundles: [bundle], patient: ADULT, now: NOW });
    expect(h.repeats).toEqual(['Electrolytes overdue by 2 h (OVERDUE)']);
    expect(resultsHandoverLines(h)).toContain('Repeat test: Electrolytes overdue by 2 h (OVERDUE)');
  });

  it('leaves out another patient\'s repeat requests', () => {
    const other = { id: 'b-x', patientId: 'someone-else', sourceAssessmentId: `${REPEAT_SOURCE_PREFIX}y`, status: 'requested', items: [] } as unknown as InvestigationRequestBundle;
    expect(buildResultsHandover({ investigations: [], bundles: [other], patient: ADULT, now: NOW }).repeats).toEqual([]);
  });
});

describe('results handover: text, draft note and time', () => {
  it('adds no draft note now the wording is confirmed (owner 30 Dec 2026)', () => {
    expect(RESULTS_HANDOVER_WORDING_CONFIRMED).toBe(true);
    const h = buildResultsHandover({ investigations: [EUCR(ago(5 * H), '2.4')], patient: ADULT, now: NOW });
    const lines = resultsHandoverLines(h, { draftNote: true });
    expect(lines[lines.length - 1] === RESULTS_HANDOVER_DRAFT_NOTE).toBe(!RESULTS_HANDOVER_WORDING_CONFIRMED);
    expect(resultsHandoverLines(h)).not.toContain(RESULTS_HANDOVER_DRAFT_NOTE);
  });

  it('copies a heading per patient for the ward round handover', () => {
    const h = buildResultsHandover({ investigations: [], patient: ADULT, now: NOW });
    const text = resultsHandoverText([{ heading: 'Ada Testcase · TEST-0404 · Ward A, bed 3', handover: h }]);
    expect(text).toMatch(/^RESULTS TO HAND OVER/);
    expect(text).toContain('Ada Testcase · TEST-0404 · Ward A, bed 3\n  - No results in the last 7 days.');
  });

  it('builds a past discharge at the end of that day, never later than now', () => {
    const d = handoverAtFor('2026-12-20T09:00:00Z', NOW);
    expect(d.getDate()).toBe(new Date('2026-12-20T09:00:00Z').getDate());
    expect(d.getHours()).toBe(23);
    expect(handoverAtFor(NOW, NOW).getTime()).toBe(NOW.getTime());
    expect(handoverAtFor('not a date', NOW).getTime()).toBe(NOW.getTime());
  });

  it('never names the drafting tool', () => {
    const h = buildResultsHandover({ investigations: [EUCR(ago(5 * H), '2.4')], patient: ADULT, now: NOW });
    expect(JSON.stringify(h) + resultsHandoverLines(h, { draftNote: true }).join(' ')).not.toMatch(/Claude|\bAI\b/);
  });
});

describe('consult letters carry the block', () => {
  const base: ConsultSummaryInput = { diagnoses: [], keyPoints: [], medications: [], allergies: [], pendingInvestigations: [] };
  it('adds "Latest results and repeat tests" when there is something to say', () => {
    const s = summaryLines({ ...base, resultsHandover: ['No results in the last 7 days.'] });
    expect(s.find(x => x.label === 'Latest results and repeat tests')?.lines).toEqual(['No results in the last 7 days.']);
  });
  it('leaves the section out when the block could not be built', () => {
    expect(summaryLines(base).some(x => x.label === 'Latest results and repeat tests')).toBe(false);
  });
});
