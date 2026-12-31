/**
 * Follow-up tracker (owner request 30 Dec 2026). Fictional patients only.
 */
import { describe, expect, it } from 'vitest';
import {
  dueText, FOLLOW_UP_RULES, FOLLOW_UP_TRACKER_CONFIRMED, followUpItems, followUpMessage, scheduledDays,
  type DischargeSource, type OperationSource, type ReviewSource, type VisitEvent,
} from '../followUpTracker';

const NOW = new Date(2026, 11, 30, 10, 0); // 30 Dec 2026, local
const ago = (days: number, h = 9) => new Date(2026, 11, 30 - days, h, 0).toISOString();

const review = (over: Partial<ReviewSource> = {}): ReviewSource => ({
  encounterId: 'enc-1', patientId: 'pt-a', moduleId: 'venous_leg_ulcer_review', label: 'Venous leg ulcer review',
  at: ago(14), status: 'signed',
  followUp: [{ when: '2 weeks', purpose: 'Measure and photograph; compression', schedule: { kind: 'next', startDay: 14, everyDays: 14, from: 'operation' } }],
  ...over,
});

describe('follow-up tracker: condition reviews', () => {
  it('is owner-confirmed (31 Dec 2026)', () => {
    expect(FOLLOW_UP_TRACKER_CONFIRMED).toBe(true);
  });

  it('lists a visit due today from the review schedule', () => {
    const items = followUpItems({ reviews: [review()], discharges: [], events: [], now: NOW });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ group: 'today', daysLate: 0, due: '2026-12-30', what: 'Venous leg ulcer review', wound: true });
    expect(dueText(items[0])).toBe('due today');
  });

  it('a visit up to 3 days late is "today"; more than 3 days late is missed', () => {
    const late2 = followUpItems({ reviews: [review({ at: ago(16) })], discharges: [], events: [], now: NOW })[0];
    expect(late2).toMatchObject({ group: 'today', daysLate: 2 });
    expect(dueText(late2)).toBe('2 days late');
    const late4 = followUpItems({ reviews: [review({ at: ago(18) })], discharges: [], events: [], now: NOW })[0];
    expect(late4).toMatchObject({ group: 'missed', daysLate: 4 });
    expect(FOLLOW_UP_RULES.missedAfterDays).toBe(3);
  });

  it('lists visits due in the next 7 days as "this week", and nothing further ahead', () => {
    expect(followUpItems({ reviews: [review({ at: ago(10) })], discharges: [], events: [], now: NOW })[0]).toMatchObject({ group: 'week', daysLate: -4 });
    expect(followUpItems({ reviews: [review({ at: ago(2) })], discharges: [], events: [], now: NOW })).toHaveLength(0);
  });

  it('a later encounter from 3 days before the due date counts as attended', () => {
    const r = review({ at: ago(20) }); // due 6 days ago
    const came: VisitEvent[] = [{ patientId: 'pt-a', at: ago(8), id: 'enc-2' }]; // 2 days before due
    expect(followUpItems({ reviews: [r], discharges: [], events: came, now: NOW })).toHaveLength(0);
    const tooEarly: VisitEvent[] = [{ patientId: 'pt-a', at: ago(12), id: 'enc-2' }]; // 6 days before due
    expect(followUpItems({ reviews: [r], discharges: [], events: tooEarly, now: NOW })[0].group).toBe('missed');
    const otherPatient: VisitEvent[] = [{ patientId: 'pt-b', at: ago(5) }];
    expect(followUpItems({ reviews: [r], discharges: [], events: otherPatient, now: NOW })).toHaveLength(1);
  });

  it('the review itself is not its own follow-up', () => {
    const r = review({ at: ago(20) });
    expect(followUpItems({ reviews: [r], discharges: [], events: [{ patientId: 'pt-a', at: ago(20), id: 'enc-1' }], now: NOW })).toHaveLength(1);
  });

  it('only the newest usable review of a condition counts; drafts and errors are ignored', () => {
    const old = review({ encounterId: 'enc-old', at: ago(40) });
    const newer = review({ encounterId: 'enc-new', at: ago(14) });
    const items = followUpItems({ reviews: [old, newer], discharges: [], events: [], now: NOW });
    expect(items.map(i => i.sourceId)).toEqual(['enc-new']);
    expect(followUpItems({ reviews: [review({ status: 'draft' })], discharges: [], events: [], now: NOW })).toHaveLength(0);
    expect(followUpItems({ reviews: [review({ status: 'entered_in_error' })], discharges: [], events: [], now: NOW })).toHaveLength(0);
  });

  it('a multi-visit schedule lists the first visit not yet attended', () => {
    const r = review({ at: ago(95), followUp: [{ when: '3, 6 and 12 months', purpose: 'Scar check', schedule: { kind: 'multi', days: [180, 90, 360], from: 'operation' } }] });
    // Came back on day 90 (5 days ago): the 6-month visit is next, not due yet.
    expect(followUpItems({ reviews: [r], discharges: [], events: [{ patientId: 'pt-a', at: ago(5) }], now: NOW })).toHaveLength(0);
    // Never came back: the 3-month visit is missed.
    expect(followUpItems({ reviews: [r], discharges: [], events: [], now: NOW })[0]).toMatchObject({ group: 'missed', daysLate: 5 });
  });

  it('visits without a schedule and inpatient frequencies are not tracked; a recall is "to confirm"', () => {
    expect(scheduledDays({ when: '1 week', purpose: 'x' }).days).toEqual([]);
    expect(scheduledDays({ when: 'Daily', purpose: 'x', schedule: { kind: 'ward' } }).days).toEqual([]);
    const r = review({ followUp: [{ when: 'If planned', purpose: 'Graft planning', schedule: { kind: 'recall', dueDay: 14, from: 'operation' } }] });
    expect(followUpItems({ reviews: [r], discharges: [], events: [], now: NOW })[0]).toMatchObject({ toConfirm: true, group: 'today' });
  });

  it('missed visits older than 90 days are no longer listed', () => {
    expect(followUpItems({ reviews: [review({ at: ago(14 + 91) })], discharges: [], events: [], now: NOW })).toHaveLength(0);
  });
});

describe('follow-up tracker: discharges', () => {
  const dc = (status: string, scheduledDaysAgo: number): DischargeSource => ({
    id: 'dc-1', patientId: 'pt-c', dischargeDate: ago(20),
    appointments: [{ id: 'ap-1', type: 'Wound review', department: 'Plastic surgery clinic', scheduledDate: ago(scheduledDaysAgo), status }],
  });

  it('lists a scheduled discharge follow-up and its group', () => {
    const it0 = followUpItems({ reviews: [], discharges: [dc('scheduled', 0)], events: [], now: NOW })[0];
    expect(it0).toMatchObject({ source: 'discharge', group: 'today', what: 'Discharge follow-up: Wound review, Plastic surgery clinic', wound: true });
  });

  it('completed, rescheduled or attended visits drop off; a visit marked missed is missed', () => {
    expect(followUpItems({ reviews: [], discharges: [dc('completed', 5)], events: [], now: NOW })).toHaveLength(0);
    expect(followUpItems({ reviews: [], discharges: [dc('rescheduled', 5)], events: [], now: NOW })).toHaveLength(0);
    expect(followUpItems({ reviews: [], discharges: [dc('scheduled', 5)], events: [{ patientId: 'pt-c', at: ago(5) }], now: NOW })).toHaveLength(0);
    expect(followUpItems({ reviews: [], discharges: [dc('missed', 2)], events: [], now: NOW })[0].group).toBe('missed');
  });

  it('sorts missed first, then today, then this week', () => {
    const items = followUpItems({
      reviews: [review({ at: ago(10) }), review({ encounterId: 'e2', patientId: 'pt-b', at: ago(30) })],
      discharges: [dc('scheduled', 0)], events: [], now: NOW,
    });
    expect(items.map(i => i.group)).toEqual(['missed', 'today', 'week']);
  });
});

describe('follow-up tracker: WhatsApp message', () => {
  it('a reminder names the day and place and what to bring; staff send it', () => {
    const msg = followUpMessage({ firstName: 'Chidinma Testcase', place: 'the Plastic surgery clinic', item: { due: '2026-12-30', group: 'today', purpose: 'Measure', wound: true } });
    expect(msg).toMatch(/^Dear Chidinma,/);
    expect(msg).toMatch(/Wednesday, 30 December 2026/);
    expect(msg).toMatch(/hospital card/);
    expect(msg).toMatch(/dressing on/);
    expect(msg).not.toMatch(/Claude|\bAI\b/);
  });

  it('a missed visit asks the patient to reply for a new day', () => {
    const msg = followUpMessage({ item: { due: '2026-12-20', group: 'missed', purpose: 'Measure', wound: false } });
    expect(msg).toMatch(/^Dear there,/);
    expect(msg).toMatch(/did not see you/);
    expect(msg).not.toMatch(/dressing/);
  });
});

describe('follow-up tracker: post-op visits from the operation (owner 31 Dec 2026)', () => {
  const ymdAgo = (days: number) => { const d = new Date(2026, 11, 30 - days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const op = (items: OperationSource['items'], over: Partial<OperationSource> = {}): OperationSource => ({
    surgeryId: 'sx-1', patientId: 'pt-d', procedureName: 'Split skin graft, leg', operatedAt: ago(20), items, ...over,
  });
  const item = (over: Partial<OperationSource['items'][number]> = {}): OperationSource['items'][number] => ({
    key: 'v1', when: '1 week', purpose: 'Wound check and dressing', dueDate: ymdAgo(0), status: 'pending_discharge', ...over,
  });

  it('lists a post-op visit due today from the surgery follow-up plan', () => {
    const [it0] = followUpItems({ reviews: [], discharges: [], operations: [op([item()])], events: [], now: NOW });
    expect(it0).toMatchObject({ source: 'operation', sourceId: 'sx-1', group: 'today', due: ymdAgo(0), wound: true });
    expect(it0.what).toBe('After the operation: Split skin graft, leg (1 week)');
    expect(it0.booked).toBeUndefined();
  });

  it('a visit booked in the diary shows as booked; a recall is to confirm', () => {
    const items = followUpItems({
      reviews: [], discharges: [], events: [], now: NOW,
      operations: [op([item({ status: 'booked' }), item({ key: 'v2', status: 'recall', dueDate: ymdAgo(-3) })])],
    });
    expect(items.find(i => i.key === 'op:sx-1:v1')!.booked).toBe(true);
    expect(items.find(i => i.key === 'op:sx-1:v2')).toMatchObject({ toConfirm: true, group: 'week' });
  });

  it('attended, cancelled, stopped or undated visits are not listed; a late one is missed', () => {
    const base = { reviews: [], discharges: [], now: NOW };
    expect(followUpItems({ ...base, operations: [op([item({ dueDate: ymdAgo(2) })])], events: [{ patientId: 'pt-d', at: ago(2) }] })).toHaveLength(0);
    expect(followUpItems({ ...base, operations: [op([item({ status: 'cancelled' })])], events: [] })).toHaveLength(0);
    expect(followUpItems({ ...base, operations: [op([item({ status: 'stopped' })])], events: [] })).toHaveLength(0);
    expect(followUpItems({ ...base, operations: [op([item({ dueDate: undefined })])], events: [] })).toHaveLength(0);
    expect(followUpItems({ ...base, operations: [op([item({ dueDate: ymdAgo(6) })])], events: [] })[0]).toMatchObject({ group: 'missed', daysLate: 6 });
  });

  it('keeps the review and discharge sources alongside', () => {
    const items = followUpItems({ reviews: [review()], discharges: [], operations: [op([item()])], events: [], now: NOW });
    expect(items.map(i => i.source).sort()).toEqual(['operation', 'review']);
  });
});
