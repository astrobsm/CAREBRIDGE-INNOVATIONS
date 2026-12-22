/**
 * Each team member's own weeks (owner, 22 Dec 2026): "the doctor 2 weeks at
 * ₦50,000 per visit, the nurse 6 visits a week but only for one week — the
 * calculation must not extend the nurse to 2 weeks". Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { feeSummary, hasOwnWeeks, memberWeeksIn, ownWeeks, periodCost, planOptionTotals } from '../fees';
import { feeSummaryText, patientDocument } from '../documents';
import { newEnrolment } from '../model';
import { renewalAmount } from '../renewal';
import { DEFAULT_SETTINGS } from '../settings';
import { expectedDuties } from '../visits/schedule';
import type { HomeCareEnrolment, TeamMember } from '../types';

const NOW = new Date('2026-12-15T10:00:00Z');
const S = { ...DEFAULT_SETTINGS, practiceName: 'Test Practice' };
const P = { firstName: 'Ada', lastName: 'Testperson', hospitalNumber: 'H1', dateOfBirth: '1960-01-01' };
const doctor = (over: Partial<TeamMember> = {}): TeamMember => ({ id: 'd1', role: 'doctor', source: 'external', name: 'Dr Test', visitsPerWeek: 1, feePerVisit: 50000, ...over } as TeamMember);
const nurse = (over: Partial<TeamMember> = {}): TeamMember => ({ id: 'n1', role: 'nurse', source: 'external', name: 'Nurse Test', visitsPerWeek: 6, feePerVisit: 10000, ...over } as TeamMember);

const enrol = (team: TeamMember[], fees: HomeCareEnrolment['fees'] = {}, schedule: HomeCareEnrolment['schedule'] = { startDate: '2026-12-21', durationWeeks: 2 }): HomeCareEnrolment => ({
  ...newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: S, now: NOW }),
  team, schedule, fees,
});

describe("a member's own weeks", () => {
  it('reads blank / zero / nonsense as the whole package, and rounds up', () => {
    expect(ownWeeks({})).toBeNull();
    expect(ownWeeks({ weeks: 0 })).toBeNull();
    expect(ownWeeks({ weeks: Number.NaN })).toBeNull();
    expect(ownWeeks({ weeks: 1.5 })).toBe(2);
    expect(memberWeeksIn({}, 0, 2)).toBe(2);
    expect(memberWeeksIn({ weeks: 1 }, 0, 2)).toBe(1);
    expect(memberWeeksIn({ weeks: 1 }, 2, 4)).toBe(0);
    expect(memberWeeksIn({ weeks: 3 }, 2, 4)).toBe(1);
    expect(memberWeeksIn({ weeks: 9 }, 0, 2)).toBe(2);
  });

  it("the owner's example: doctor 2 weeks at ₦50,000, nurse 6 a week for 1 week only", () => {
    const f = feeSummary(enrol([doctor(), nurse({ weeks: 1 })]));
    // Doctor 50,000 × 1 × 2 = 100,000; nurse 10,000 × 6 × 1 = 60,000 (not 120,000).
    expect(f.weeks).toBe(2);
    expect(f.packageTotal).toBe(160000);
    expect(f.lines.find(l => l.memberId === 'n1')).toMatchObject({ weeks: 1, total: 60000, note: '6 visits a week for 1 week' });
    expect(f.lines.find(l => l.memberId === 'd1')).toMatchObject({ weeks: 2, total: 100000, note: '1 visit a week' });
    // Without the nurse's weeks it would be 220,000.
    expect(feeSummary(enrol([doctor(), nurse()])).packageTotal).toBe(220000);
  });

  it('the first period up front counts each member only for the weeks they work in it', () => {
    const e = enrol([doctor(), nurse({ weeks: 1 })], { terms: 'first_period', periodWeeks: 1, coordinationFee: { amount: 20000, basis: 'one_off' } }, { startDate: '2026-12-21', durationWeeks: 4 });
    const f = feeSummary(e);
    expect(f.packageTotal).toBe(50000 * 4 + 60000 + 20000);
    expect(f.requiredUpfront).toBe(50000 + 60000 + 20000);
    expect(periodCost(e, 1, 2)).toBe(50000);
  });

  it('plan options: the nurse is in the first 2-weekly period, not in the renewal', () => {
    const e = enrol([doctor(), nurse({ weeks: 1 })], { planOptions: true, coordinationFee: { amount: 20000, basis: 'one_off' } });
    const [two, month] = planOptionTotals(e);
    expect(two).toMatchObject({ weeks: 2, total: 100000 + 60000 + 20000, renewal: 100000 });
    expect(month).toMatchObject({ weeks: 4, total: 200000 + 60000 + 20000, renewal: 200000 });
    const chosen = { ...e, fees: { ...e.fees, planChoice: '2_weekly' as const } };
    expect(renewalAmount(chosen)).toBe(100000);
    // A nurse for 3 weeks: one week of her in the first renewal, none in the second.
    const three = { ...chosen, team: [doctor(), nurse({ weeks: 3 })] };
    expect(renewalAmount(three)).toBe(100000 + 60000);
    expect(renewalAmount({ ...three, renewals: [{} as never] })).toBe(100000);
  });

  it('without own weeks every total is exactly as before', () => {
    const e = enrol([doctor(), nurse()], { planOptions: true, planChoice: 'monthly', consumables: { amount: 10000, basis: 'per_month' } });
    expect(hasOwnWeeks(e.team)).toBe(false);
    const f = feeSummary(e);
    expect(f.packageTotal).toBe(Math.round((110000 + 10000 / (52 / 12)) * 4));
    expect(renewalAmount(e)).toBe(Math.round(f.perWeek * 4));
    expect(f.lines.every(l => !/ for \d+ week/.test(l.note ?? ''))).toBe(true);
  });

  it("the plan link shows the nurse's weeks; a member without them reads as before", () => {
    const doc = patientDocument(enrol([doctor(), nurse({ weeks: 1 })]), P, S, NOW);
    expect(doc.team.find(m => m.name === 'Nurse Test')).toMatchObject({ weeks: 1 });
    expect(doc.team.find(m => m.name === 'Dr Test')).not.toHaveProperty('weeks');
    expect(doc.fees.packageTotal).toBe(160000);
    expect(feeSummaryText(enrol([doctor(), nurse({ weeks: 1 })]), P, S)).toContain('6 visits a week for 1 week');
  });

  it('expected visits stop after the member\'s last week', () => {
    const e = { ...enrol([doctor({ visitPattern: 'Mon' }), nurse({ visitPattern: 'Mon-Sat', weeks: 1 })], {}, { startDate: '2026-12-07', durationWeeks: 2 }), status: 'active' as const, activatedAt: '2026-12-06T23:30:00Z' };
    const all = expectedDuties(e as HomeCareEnrolment, '2026-12-07', '2026-12-20');
    const nurseDays = all.filter(d => d.memberKey === 'n1').map(d => d.date);
    expect(nurseDays).toHaveLength(6);
    expect(nurseDays.every(d => d <= '2026-12-13')).toBe(true);
    expect(all.filter(d => d.memberKey === 'd1').map(d => d.date)).toEqual(['2026-12-07', '2026-12-14']);
  });
});
