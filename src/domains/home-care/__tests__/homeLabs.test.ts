// Home care stage 2a: scheduled lab tests and swabs, the request each due
// date makes (the day before, straight to the lab), and the trend-chart
// fixes that let the Laboratory page's results plot. Fictional data only.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { newEnrolment } from '../model';
import { DEFAULT_SETTINGS } from '../settings';
import { planSections } from '../documents';
import type { HomeCareEnrolment, TeamMember } from '../types';
import type { LabRequest } from '../../../types';
import { HOME_CARE_LAB_SOURCE, HOME_LAB_TESTS, LEAD_DAYS, OWNER_CONFIRMED, type LabScheduleItem } from '../labs/labProtocol';
import {
  autoRequestId, buildLabRequest, dueDatesBetween, dueOn, labLine, labsDueBetween, nextDue, requestsDue, unassignedLabs,
} from '../labs/labSchedule';
import { makeDueLabRequests, type MakeDeps } from '../labs/labRequestService';
import { resolveAnalyte, unitFactor } from '../../results/labPanels';
import { normaliseUnitToken } from '../../clinician-assistant/services/engine/units';
import { allSeries, buildSeries } from '../../results/series';
import { labRequestsAsInvestigations } from '../../clinician-assistant/services/recordExtraction';

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const NOW = new Date('2026-12-18T09:00:00Z'); // Fri 18 Dec, Lagos
const nurse: TeamMember = { id: 'm1', role: 'nurse', source: 'external', name: 'Ada Testnurse', visitPattern: 'daily' } as TeamMember;
const lab = (p: Partial<LabScheduleItem> = {}): LabScheduleItem => ({ id: 'l1', test: 'fbc', every: 'every_2_weeks', firstDue: '2026-12-19', collectedBy: 'm1', ...p });

function enrol(items: LabScheduleItem[], patch: Partial<HomeCareEnrolment> = {}): HomeCareEnrolment {
  const e = newEnrolment({ id: 'e1', patientId: 'p1', actor: { id: 'u1', name: 'Coord' }, settings: DEFAULT_SETTINGS, now: NOW });
  return {
    ...e, status: 'active', activatedAt: '2026-12-01T08:00:00Z', team: [nurse], hospitalId: 'hosp-1',
    schedule: { startDate: '2026-12-01', durationWeeks: 12 }, plan: { ...e.plan, problems: ['Sacral pressure injury'], labSchedule: items }, ...patch,
  };
}

describe('the test list', () => {
  const LABPAGE = read('src/domains/laboratory/pages/LaboratoryPage.tsx');
  it('is a draft until the owner confirms it, and the lead time is one day (owner, 18 Dec)', () => {
    expect(OWNER_CONFIRMED).toBe(false);
    expect(LEAD_DAYS).toBe(1);
  });
  it('every line is the Laboratory page’s own test line: same name, specimen and unit', () => {
    for (const t of HOME_LAB_TESTS) for (const l of t.lines) {
      const unit = l.unit ? `unit: '${l.unit}'` : '';
      const re = new RegExp(`name: '${l.name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}', specimen: '${l.specimen}'`);
      expect(LABPAGE, l.name).toMatch(re);
      if (unit) expect(LABPAGE, l.name).toContain(`name: '${l.name}', specimen: '${l.specimen}', ${unit}`);
    }
  });
  it('every blood line plots: it resolves to an analyte and its unit converts', () => {
    for (const t of HOME_LAB_TESTS.filter(x => x.category !== 'microbiology')) for (const l of t.lines) {
      const def = resolveAnalyte(l.name);
      expect(def, l.name).toBeTruthy();
      expect(unitFactor(def!, l.unit, l.name), l.name).not.toBeNull();
    }
  });
  it('a wound swab needs the site', () => {
    expect(HOME_LAB_TESTS.find(t => t.id === 'wound_swab')?.needsSite).toBe(true);
  });
});

describe('trend-chart fixes for the Laboratory page’s results', () => {
  it('reads a raised 9 ("x10⁹/L") as x10^9/L', () => {
    expect(normaliseUnitToken('x10⁹/L')).toBe(normaliseUnitToken('x10^9/L'));
    expect(normaliseUnitToken('×10¹²/L')).toBe(normaliseUnitToken('x10^12/L'));
  });
  it('reads "ALT/SGPT" and "PCV/Haematocrit" as one test, but not two different tests', () => {
    expect(resolveAnalyte('ALT/SGPT')?.key).toBe('alt');
    expect(resolveAnalyte('AST/SGOT')?.key).toBe('ast');
    expect(resolveAnalyte('PCV/Haematocrit')?.key).toBe('hct');
    expect(resolveAnalyte('Na/K')?.key).not.toBe('na');
  });
  it('white cells and platelets from the Laboratory page now plot', () => {
    const r = (id: string, at: string, wbc: string): LabRequest => ({
      id, patientId: 'p1', hospitalId: 'h', priority: 'routine', status: 'completed', requestedBy: 'u', requestedAt: new Date(at), completedAt: new Date(at),
      tests: [{ id: 'a', name: 'White Blood Cell Count', category: 'haematology', specimen: 'EDTA Blood', unit: 'x10⁹/L', result: wbc },
        { id: 'b', name: 'Platelet Count', category: 'haematology', specimen: 'EDTA Blood', unit: 'x10⁹/L', result: '210' }],
    });
    const s = allSeries(buildSeries(labRequestsAsInvestigations([r('r1', '2026-12-01', '9.0'), r('r2', '2026-12-15', '14.2')])));
    expect(s.find(x => x.key === 'wbc')?.points.map(p => p.value)).toEqual([9, 14.2]);
    expect(s.find(x => x.key === 'plt')?.points).toHaveLength(2);
  });
});

describe('due dates', () => {
  it('weeks, fortnights and months (a month keeps its day, or the month’s last day)', () => {
    expect(dueOn('2026-12-19', 'weekly', 2)).toBe('2027-01-02');
    expect(dueOn('2026-12-19', 'every_2_weeks', 1)).toBe('2027-01-02');
    expect(dueOn('2027-01-31', 'monthly', 1)).toBe('2027-02-28');
    expect(dueOn('2027-01-31', 'monthly', 2)).toBe('2027-03-31');
    expect(dueOn('2026-11-30', 'every_3_months', 1)).toBe('2027-02-28');
    expect(dueDatesBetween(lab({ every: 'once' }), '2026-12-01', '2027-06-01')).toEqual(['2026-12-19']);
  });
  it('next due', () => {
    expect(nextDue(lab(), '2026-12-20')).toBe('2027-01-02');
    expect(nextDue(lab({ every: 'once' }), '2026-12-20')).toBeNull();
  });
});

describe('which requests are due now', () => {
  it('the day before the due date, not two days before', () => {
    expect(requestsDue(enrol([lab({ firstDue: '2026-12-19' })]), '2026-12-18').map(d => d.due)).toEqual(['2026-12-19']);
    expect(requestsDue(enrol([lab({ firstDue: '2026-12-20' })]), '2026-12-18')).toEqual([]);
  });
  it('only the latest due date, and none more than 7 days past', () => {
    expect(requestsDue(enrol([lab({ firstDue: '2026-12-01', every: 'weekly' })]), '2026-12-18').map(d => d.due)).toEqual(['2026-12-15']);
    expect(requestsDue(enrol([lab({ firstDue: '2026-12-05', every: 'once' })]), '2026-12-18')).toEqual([]);
  });
  it('only while care is active, and not after care ends', () => {
    expect(requestsDue(enrol([lab()], { status: 'signed', activatedAt: undefined }), '2026-12-18')).toEqual([]);
    expect(requestsDue(enrol([lab()], { status: 'completed', completedAt: '2026-12-16T10:00:00Z' }), '2026-12-18')).toEqual([]);
    expect(requestsDue(enrol([lab({ firstDue: '2026-12-19' })], { schedule: { startDate: '2026-12-01', endDate: '2026-12-18' } }), '2026-12-18')).toEqual([]);
  });
  it('a test no longer on the list is ignored', () => {
    expect(requestsDue(enrol([lab({ test: 'no_such_test' })]), '2026-12-18')).toEqual([]);
  });
  it('the id is fixed by the enrolment, the scheduled test and the due date', () => {
    expect(autoRequestId('e1', 'l1', '2026-12-19')).toBe('hclab-e1-l1-20261219');
    expect(requestsDue(enrol([lab()]), '2026-12-18')[0].id).toBe('hclab-e1-l1-20261219');
  });
  it('the week’s lab duties list every due date in the week', () => {
    expect(labsDueBetween(enrol([lab({ every: 'weekly', firstDue: '2026-12-14' })]), '2026-12-14', '2026-12-27').map(d => d.due)).toEqual(['2026-12-14', '2026-12-21']);
  });
});

describe('the lab request', () => {
  const d = requestsDue(enrol([lab({ test: 'wound_swab', site: 'sacrum', every: 'weekly', note: 'Swab after cleansing' })]), '2026-12-18')[0];
  const r = buildLabRequest(enrol([]), d, { firstName: 'Chika', lastName: 'Testpatient', hospitalNumber: 'H9' }, { id: 'u1' }, NOW);
  it('goes straight to the lab as a routine, pending request marked as from home care', () => {
    expect(r).toMatchObject({ id: d.id, patientId: 'p1', patientName: 'Chika Testpatient', hospitalNumber: 'H9', hospitalId: 'hosp-1', priority: 'routine', status: 'pending', source: HOME_CARE_LAB_SOURCE, requestedBy: 'u1' });
  });
  it('carries the test lines, the wound site and why it was asked for', () => {
    expect(r.tests).toEqual([{ id: `${d.id}-1`, name: 'Wound Swab M/C/S', category: 'microbiology', specimen: 'Wound Swab', notes: 'Site: sacrum' }]);
    expect(r.clinicalInfo).toContain('Home care plan: Wound swab M/C/S every week, due Sat 19 Dec.');
    expect(r.clinicalInfo).toContain('Sample taken by Ada Testnurse (Nurse).');
    expect(r.clinicalInfo).toContain('Problems: Sacral pressure injury.');
    expect(r.clinicalInfo).toContain('Swab after cleansing');
  });
  it('an FBC is four result lines', () => {
    const f = buildLabRequest(enrol([]), requestsDue(enrol([lab()]), '2026-12-18')[0], null, { id: 'u1', hospitalId: 'h2' }, NOW);
    expect(f.tests.map(t => t.name)).toEqual(['Haemoglobin', 'PCV/Haematocrit', 'White Blood Cell Count', 'Platelet Count']);
    expect(f.patientName).toBeUndefined();
  });
});

describe('making the due requests', () => {
  const fake = (res: 'inserted' | 'exists' | 'offline' | 'error', local = false) => {
    const kept: string[] = []; const tried: string[] = [];
    const deps: MakeDeps = {
      hasLocal: async () => local,
      insertIfAbsent: async r => { tried.push(r.id); return res; },
      keepLocal: async r => { kept.push(r.id); },
      patient: async () => ({ firstName: 'Chika', lastName: 'Testpatient' }),
    };
    return { deps, kept, tried };
  };
  const E = [enrol([lab()])];
  it('kept on the device only once the server has it', async () => {
    const f = fake('inserted');
    expect((await makeDueLabRequests(E, { id: 'u1' }, NOW, f.deps)).made).toEqual(['hclab-e1-l1-20261219']);
    expect(f.kept).toEqual(['hclab-e1-l1-20261219']);
  });
  it('another device made it (or staff cancelled it): left as it is', async () => {
    const f = fake('exists');
    expect((await makeDueLabRequests(E, { id: 'u1' }, NOW, f.deps)).existing).toHaveLength(1);
    expect(f.kept).toEqual([]);
  });
  it('offline: nothing is made or kept; it waits for the next run', async () => {
    const f = fake('offline');
    expect((await makeDueLabRequests(E, { id: 'u1' }, NOW, f.deps)).waiting).toHaveLength(1);
    expect(f.kept).toEqual([]);
  });
  it('already on this device: the server is not asked', async () => {
    const f = fake('inserted', true);
    await makeDueLabRequests(E, { id: 'u1' }, NOW, f.deps);
    expect(f.tried).toEqual([]);
  });
  it('a failure is reported, not kept', async () => {
    const f = fake('error');
    expect((await makeDueLabRequests(E, { id: 'u1' }, NOW, f.deps)).failed).toHaveLength(1);
    expect(f.kept).toEqual([]);
  });
});

describe('the plan', () => {
  it('the plan document lists the tests; a plan with none is unchanged', () => {
    const withLabs = planSections(enrol([lab()]));
    expect(withLabs.find(s => s.title === 'Lab tests and swabs')?.lines).toEqual(['Full blood count (FBC) every 2 weeks (from Sat 19 Dec), sample taken by Ada Testnurse (Nurse)']);
    expect(planSections(enrol([])).some(s => s.title === 'Lab tests and swabs')).toBe(false);
  });
  it('a sample-taker who left the team is flagged; "the lab" is never flagged', () => {
    const e = enrol([lab({ collectedBy: 'gone' }), lab({ id: 'l2', collectedBy: undefined })]);
    expect(unassignedLabs(e).map(i => i.id)).toEqual(['l1']);
    expect(labLine(e, e.plan.labSchedule![1])).toContain('sample taken by the lab');
  });
});

describe('wiring', () => {
  it('the cloud insert never overwrites (ON CONFLICT DO NOTHING)', () => {
    const src = read('src/services/cloudSyncService.ts');
    const fn = src.slice(src.indexOf('export async function insertRecordIfAbsent'), src.indexOf('// Delete a record from cloud'));
    expect(fn).toContain('ignoreDuplicates: true');
    expect(fn).not.toContain('ignoreDuplicates: false');
  });
  it('the due requests are made from the home-care list, the enrolment page and the Laboratory page', () => {
    expect(read('src/domains/home-care/pages/HomeCareListPage.tsx')).toContain('useDueLabRequests(');
    expect(read('src/domains/home-care/labs/HomeLabsPanel.tsx')).toContain('useDueLabRequests(');
    expect(read('src/domains/laboratory/pages/LaboratoryPage.tsx')).toContain('useDueLabRequests(');
  });
});
