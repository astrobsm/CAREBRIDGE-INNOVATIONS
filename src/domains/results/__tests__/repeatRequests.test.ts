/**
 * Repeat tests from the results review and the trend alerts (owner 30 Dec
 * 2026): the line → pre-filled request, and the due/overdue list that clears
 * when a matching result arrives. Fictional data only.
 */
import { describe, expect, it, vi } from 'vitest';

// The request path imports the device database and the cloud sync: stand-ins (no browser here).
vi.mock('../../../database', () => ({ db: {} }));
vi.mock('../../../database/db', () => ({ db: {} }));
vi.mock('../../../services/cloudSyncService', () => ({ syncRecord: vi.fn() }));
import type { Investigation, InvestigationRequestBundle } from '../../../types';
import {
  dueHoursFromLine, pendingRepeats, pendingText, repeatFromLine, reviewContextCodes, REPEAT_RULES, REPEAT_SOURCE_PREFIX,
  REPEAT_WORDING_CONFIRMED, TREND_CONTEXT_CODES,
} from '../repeatRequests';
import { itemFor } from '../../investigations/reviewRequests';
import { modifierText } from '../../investigations/requestPdf';

const H = 3_600_000;
const NOW = new Date('2026-12-30T10:00:00');
const codes = (s: ReturnType<typeof repeatFromLine>) => s?.tests.map(t => t.code);
const hoursAhead = (s: ReturnType<typeof repeatFromLine>) => (s!.dueAt.getTime() - NOW.getTime()) / H;

describe('repeat request from a line', () => {
  it('potassium within 4–6 hours: electrolytes, due in 6 hours, urgent', () => {
    const s = repeatFromLine('Repeat the potassium within 4–6 hours.', { title: 'Potassium rose 1.2', severity: 'warning', contextCodes: TREND_CONTEXT_CODES['k-change'], now: NOW });
    expect(codes(s)).toEqual(['electrolytes']);
    expect(hoursAhead(s)).toBe(6);
    expect(s!.priority).toBe('urgent');
    expect(s!.reason).toBe('Potassium rose 1.2');
    expect(s!.dueDefaulted).toBe(false);
  });

  it('names several tests in the order written', () => {
    const s = repeatFromLine('Recheck creatinine, urea and potassium within 24 hours; dose-adjust medicines.', { title: 'AKI', now: NOW });
    expect(codes(s)).toEqual(['creatinine', 'urea', 'electrolytes']);
    expect(hoursAhead(s)).toBe(24);
  });

  it('takes the first time in the line (sodium 2–4 hours, not the 4–6 hourly checks)', () => {
    expect(dueHoursFromLine('Repeat the sodium within 2–4 hours to confirm, and every 4–6 hours while it is moving.', null, NOW)).toMatchObject({ hours: 4 });
  });

  it('the day before theatre: 08:00 the day before the booked operation; none booked = no button', () => {
    const op = new Date('2027-01-04T09:30:00').getTime();
    const s = repeatFromLine('Repeat the INR the day before theatre.', { title: 'INR 1.8', contextCodes: ['inr'], nextOperationAt: op, now: NOW });
    expect(codes(s)).toEqual(['inr']);
    expect(s!.dueAt.toString()).toBe(new Date('2027-01-03T08:00:00').toString());
    expect(s!.priority).toBe('routine');
    expect(repeatFromLine('Repeat the INR the day before theatre.', { title: 'INR 1.8', now: NOW })).toBeNull();
  });

  it('a blood film goes with a full blood count', () => {
    const s = repeatFromLine('Repeat with a blood film (to exclude clumping); review other drugs that lower platelets.', { title: 'Platelets fell', contextCodes: ['fbc'], now: NOW });
    expect(codes(s)).toEqual(['fbc', 'pbf']);
  });

  it('a line naming no test uses the alert\'s own test', () => {
    const s = repeatFromLine('Below 6.0: stop potassium sources and contributing drugs, recheck within 24 hours, low-potassium diet.', { title: 'High potassium', contextCodes: reviewContextCodes('eucr', 'k-high'), now: NOW });
    expect(codes(s)).toEqual(['electrolytes']);
    // "potassium sources" sits before the word "recheck": the context gives the same test.
  });

  it('liver tests in 1–2 weeks: the liver tests, routine, 2 weeks', () => {
    const s = repeatFromLine('Stop or replace a likely culprit where it is safe to; recheck the liver tests in 1–2 weeks.', { title: 'Liver injury', now: NOW });
    expect(codes(s)).toEqual(['alt', 'ast', 'alp', 'ggt', 'tbil', 'albumin']);
    expect(hoursAhead(s)).toBe(14 * 24);
    expect(s!.priority).toBe('routine');
  });

  it('no time in the line: 24 hours for a warning, 7 days for information, marked as defaulted', () => {
    const warn = repeatFromLine('Recheck after stopping the source.', { title: 'High magnesium', severity: 'warning', contextCodes: ['magnesium'], now: NOW });
    expect(hoursAhead(warn)).toBe(REPEAT_RULES.defaultHours);
    expect(warn!.dueDefaulted).toBe(true);
    expect(warn!.dueText).toMatch(/no time in the line/);
    const info = repeatFromLine('Usually reactive; repeat after the cause settles.', { title: 'High platelets', severity: 'info', contextCodes: ['fbc'], now: NOW });
    expect(hoursAhead(info)).toBe(REPEAT_RULES.defaultInfoHours);
  });

  it('"A or a repeat B": requests B (the repeat)', () => {
    const s = repeatFromLine('Fasting glucose 7 or more is in the diabetes range: if not already diagnosed, confirm with an HbA1c or a repeat fasting glucose.', { title: 'High glucose', contextCodes: ['rbg'], now: NOW });
    expect(codes(s)).toEqual(['fbg']);
  });

  it('no button for bedside rechecks, blood gases, or lines that ask for no repeat', () => {
    expect(repeatFromLine('Conscious and able to swallow: 15–20 g quick-acting carbohydrate; recheck in 10–15 minutes, repeat up to 3 times.', { title: 'Low glucose', contextCodes: ['rbg'], now: NOW })).toBeNull();
    expect(repeatFromLine('Type 2 (raised CO₂): controlled oxygen; repeat the gas in 30–60 minutes.', { title: 'Gas', contextCodes: [], now: NOW })).toBeNull();
    expect(repeatFromLine('3% saline 100 mL, repeated up to twice until symptoms stop.', { title: 'Low sodium', contextCodes: ['electrolytes'], now: NOW })).toBeNull();
    expect(repeatFromLine('Check the INR.', { title: 'x', contextCodes: ['inr'], now: NOW })).toBeNull();
  });

  it('lactate within 2 hours', () => {
    const s = repeatFromLine('Repeat lactate within 2 hours: it should fall with treatment.', { title: 'Lactate 6', contextCodes: reviewContextCodes('abg', 'abg-lactate'), now: NOW });
    expect(codes(s)).toEqual(['lactate']);
    expect(hoursAhead(s)).toBe(2);
  });

  it('is draft wording until the owner confirms it', () => {
    expect(REPEAT_WORDING_CONFIRMED).toBe(false);
  });
});

describe('the due time on the request', () => {
  it('is saved on the item, printed as "Due", and the machine time is never printed', () => {
    const item = itemFor({ code: 'electrolytes', priority: 'urgent', modifiers: { due: 'by 30 Dec, 16:00', _dueAt: '2026-12-30T15:00:00.000Z' } })!;
    expect(item.modifiers).toMatchObject({ due: 'by 30 Dec, 16:00', _dueAt: '2026-12-30T15:00:00.000Z' });
    expect(modifierText(item.modifiers)).toBe('Due: by 30 Dec, 16:00');
  });
});

const PID = 'pt-fictional-rpq';
const bundle = (over: Partial<InvestigationRequestBundle> = {}, dueAt = new Date(NOW.getTime() + 4 * H)): InvestigationRequestBundle => ({
  id: 'b-rpq-1', patientId: PID, hospitalId: 'h-test', sourceModule: 'general', sourceAssessmentId: `${REPEAT_SOURCE_PREFIX}abc`,
  requestDate: new Date(NOW.getTime() - 2 * H), requestedBy: 'u1', priority: 'urgent', clinicalNotes: 'Repeat test: Potassium rose',
  items: [{ id: 'i1', category: 'biochemistry', group: 'Electrolytes', code: 'electrolytes', name: 'Electrolytes (Na+, K+, Cl-, HCO3-)', ticked: true, investigationId: 'inv-req', modifiers: { due: 'x', _dueAt: dueAt.toISOString() } }],
  status: 'requested', createdAt: new Date(NOW.getTime() - 2 * H), updatedAt: new Date(NOW.getTime() - 2 * H), ...over,
} as InvestigationRequestBundle);
const row = (id: string, status: Investigation['status'], results: Array<[string, string, string]> = [], at = NOW.toISOString()) => ({
  id, patientId: PID, name: 'Electrolytes', status, createdAt: at, completedAt: at,
  results: results.map(([parameter, value, unit]) => ({ parameter, value, unit, resultDate: at })),
} as unknown as Investigation);

describe('pending repeat tests', () => {
  it('lists an open repeat as due, and overdue once the time has passed', () => {
    const due = pendingRepeats([bundle()], [row('inv-req', 'requested')], NOW);
    expect(due).toHaveLength(1);
    expect(due[0]).toMatchObject({ code: 'electrolytes', label: 'Electrolytes', overdue: false });
    expect(pendingText(due[0], NOW)).toBe('Electrolytes due in 4 h');
    const late = pendingRepeats([bundle({}, new Date(NOW.getTime() - 3 * H))], [row('inv-req', 'requested')], NOW);
    expect(late[0].overdue).toBe(true);
    expect(pendingText(late[0], NOW)).toBe('Electrolytes overdue by 3 h');
  });

  it('clears when a matching result is saved after the request (on any record)', () => {
    const later = row('inv-scan', 'completed', [['Sodium', '136', 'mmol/L'], ['Potassium', '4.4', 'mmol/L']], new Date(NOW.getTime() - H).toISOString());
    expect(pendingRepeats([bundle()], [row('inv-req', 'requested'), later], NOW)).toEqual([]);
  });

  it('a result from before the request does not clear it', () => {
    const earlier = row('inv-old', 'completed', [['Potassium', '6.1', 'mmol/L']], new Date(NOW.getTime() - 5 * H).toISOString());
    expect(pendingRepeats([bundle()], [row('inv-req', 'requested'), earlier], NOW)).toHaveLength(1);
  });

  it('clears when the requested test is completed or cancelled; ignores other requests', () => {
    expect(pendingRepeats([bundle()], [row('inv-req', 'completed')], NOW)).toEqual([]);
    expect(pendingRepeats([bundle({ status: 'cancelled' })], [row('inv-req', 'requested')], NOW)).toEqual([]);
    expect(pendingRepeats([bundle({ sourceAssessmentId: 'review:enc-1' })], [row('inv-req', 'requested')], NOW)).toEqual([]);
  });

  it('never names the drafting tool on screen', () => {
    const s = repeatFromLine('Repeat the potassium within 4–6 hours.', { title: 'K', contextCodes: ['electrolytes'], now: NOW });
    expect(JSON.stringify(s)).not.toMatch(/Claude|\bAI\b/);
  });
});
