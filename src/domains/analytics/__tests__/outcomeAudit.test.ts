import { describe, it, expect } from 'vitest';
import JSZip from 'jszip';
import {
  amputationClass, buildOutcomeAudit, median, monthsBetween, NOT_RECORDED, OUTCOME_AUDIT_CONFIRMED, rangeBounds,
  rangeLabel, woundCondition, type AuditInput, type AuditWound,
} from '../outcomeAudit';
import { auditTables, auditXlsxFiles, colName, crc32, storedZip } from '../outcomeAuditExport';
import { visibleMenu, allMenuHrefs } from '../../../components/navigation/menuModel';
import type { MonitoredWound, WoundAssessment } from '../../wounds/monitorTypes';

// Fictional data only. Local-time dates: the report groups by the device's months.
const d = (y: number, m: number, day: number) => new Date(y, m - 1, day, 10, 0);
const iso = (y: number, m: number, day: number) => d(y, m, day).toISOString();
const NOV = { from: '2026-11', to: '2026-11' };

const empty = (): AuditInput => ({
  patients: [], encounters: [], admissions: [], dischargeSummaries: [], surgeries: [], surgicalOutcomes: [],
  limbSalvage: [], graftEpisodes: [], graftTakes: [], wounds: [],
});

const wound = (id: string, patientId: string, extra: Partial<MonitoredWound>, areas: [Date, number][]): AuditWound => ({
  wound: { id, patientId, status: 'active', createdAt: iso(2026, 1, 1), updatedAt: iso(2026, 1, 1), ...extra } as MonitoredWound,
  assessments: areas.map(([t, a], i) => ({ id: `${id}-a${i}`, woundId: id, assessedAt: t.toISOString(), areaCm2: a } as WoundAssessment)),
});

describe('months and ranges', () => {
  it('lists every month inclusive, across a year end, and swaps a backwards range', () => {
    expect(monthsBetween({ from: '2026-11', to: '2027-02' })).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
    expect(monthsBetween({ from: '2026-12', to: '2026-10' })).toEqual(['2026-10', '2026-11', '2026-12']);
    const { start, end } = rangeBounds(NOV);
    expect(new Date(start).getDate()).toBe(1);
    expect(new Date(end).getMonth()).toBe(11);
    expect(rangeLabel(NOV)).toBe('November 2026');
    expect(rangeLabel({ from: '2026-10', to: '2026-12' })).toBe('October to December 2026');
  });

  it('median of odd and even lists', () => {
    expect(median([])).toBeNull();
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
  });
});

describe('activity', () => {
  it('counts patients once a month, admissions, completed operations and signed reviews', () => {
    const inp = empty();
    inp.encounters = [
      { id: 'e1', patientId: 'p1', status: 'completed', startedAt: d(2026, 11, 3) },
      { id: 'e2', patientId: 'p1', status: 'completed', startedAt: d(2026, 11, 20) },
      { id: 'e3', patientId: 'p2', status: 'cancelled', startedAt: d(2026, 11, 4) },
      { id: 'e4', patientId: 'p3', status: 'completed', startedAt: d(2026, 12, 2), procedureReview: { moduleId: 'dfu_review', status: 'signed', signedAt: iso(2026, 12, 2) } },
      { id: 'e5', patientId: 'p2', status: 'completed', startedAt: d(2026, 11, 9), procedureReview: { moduleId: 'dfu_review', status: 'signed', signedAt: iso(2026, 11, 9) } },
      { id: 'e6', patientId: 'p2', status: 'completed', startedAt: d(2026, 11, 10), procedureReview: { moduleId: 'dfu_review', status: 'draft' } },
    ];
    inp.admissions = [
      { id: 'a1', patientId: 'p1', admissionDate: d(2026, 11, 5), admissionDiagnosis: 'infected  diabetic foot' },
      { id: 'a2', patientId: 'p2', admissionDate: d(2026, 10, 30), admissionDiagnosis: 'burns' },
    ];
    inp.surgeries = [
      { id: 's1', patientId: 'p1', procedureName: 'Debridement', status: 'completed', scheduledDate: d(2026, 11, 6) },
      { id: 's2', patientId: 'p1', procedureName: 'Debridement', status: 'scheduled', scheduledDate: d(2026, 11, 8) },
      { id: 's3', patientId: 'p2', procedureName: 'STSG', status: 'completed', scheduledDate: d(2026, 10, 31), actualStartTime: d(2026, 11, 1) },
    ];
    inp.reviewName = id => (id === 'dfu_review' ? 'Diabetic foot ulcer review' : undefined);
    const r = buildOutcomeAudit(inp, { from: '2026-11', to: '2026-12' });
    expect(r.activity.months[0]).toEqual({ month: '2026-11', patientsSeen: 2, admissions: 1, operations: 2, reviewsSigned: 1 });
    expect(r.activity.months[1]).toMatchObject({ patientsSeen: 1, reviewsSigned: 1 });
    expect(r.activity.totals).toMatchObject({ patientsSeen: 3, admissions: 1, operations: 2, reviewsSigned: 2 });
    expect(r.activity.reviewsByType).toEqual([{ label: 'Diabetic foot ulcer review', byMonth: { '2026-11': 1, '2026-12': 1 }, total: 2 }]);
    expect(r.activity.admissionsByDiagnosis[0].label).toBe('Infected diabetic foot');
    expect(r.activity.operationsByProcedure.map(o => [o.label, o.total])).toEqual([['Debridement', 1], ['STSG', 1]]);
  });

  it('folds long breakdowns into "All others"', () => {
    const inp = empty();
    inp.surgeries = Array.from({ length: 20 }, (_, i) => ({ id: `s${i}`, patientId: 'p', procedureName: `Op ${i}`, status: 'completed', scheduledDate: d(2026, 11, 2) }));
    const rows = buildOutcomeAudit(inp, NOV).activity.operationsByProcedure;
    expect(rows).toHaveLength(16);
    expect(rows[15]).toMatchObject({ label: 'All others (5)', total: 5 });
  });
});

describe('wound outcomes (through the healing tracker)', () => {
  it('groups wounds by condition', () => {
    const c = (w: Partial<MonitoredWound>) => woundCondition(w as MonitoredWound);
    expect(c({ woundType: 'Diabetic foot ulcer — neuropathic' })).toBe('dfu');
    expect(c({ woundType: 'Venous leg ulcer' })).toBe('vlu');
    expect(c({ woundType: 'Pressure injury — stage 3' })).toBe('pressure');
    expect(c({ woundType: 'Sickle cell leg ulcer' })).toBe('sickle');
    expect(c({ woundType: 'Flame burn' })).toBe('burns');
    expect(c({ woundType: 'Thalassaemia ulcer', anatomicalLocation: 'Left medial malleolus' })).toBe('chronic_leg');
    expect(c({ woundType: 'Laceration', anatomicalLocation: 'Leg' })).toBe('other');
    expect(c({})).toBe('other');
  });

  it('healing rate, median days to heal and 40% by 4 weeks', () => {
    const inp = empty();
    inp.wounds = [
      // Healed 20 Nov after 50 days; at day 28 it was 50% smaller (met).
      wound('w1', 'p1', { woundType: 'Venous leg ulcer' }, [[d(2026, 10, 1), 10], [d(2026, 10, 29), 5], [d(2026, 11, 20), 0]]),
      // Measured in November, not healed; its 4-week reading (day 27) fell in November: only 10% smaller (not met).
      wound('w2', 'p2', { woundType: 'Venous leg ulcer' }, [[d(2026, 10, 15), 10], [d(2026, 11, 11), 9]]),
      // Marked healed without a 0 cm² point: healed on the record's last change (10 Nov), 9 days after the first point.
      wound('w3', 'p3', { woundType: 'Diabetic foot ulcer — ischaemic', status: 'healed', updatedAt: iso(2026, 11, 10) }, [[d(2026, 11, 1), 4]]),
      // Not measured in November: not counted.
      wound('w4', 'p4', { woundType: 'Venous leg ulcer' }, [[d(2026, 9, 1), 3]]),
      // Archived: never counted.
      wound('w5', 'p5', { woundType: 'Venous leg ulcer', status: 'archived' }, [[d(2026, 11, 2), 3]]),
    ];
    const r = buildOutcomeAudit(inp, NOV);
    const vlu = r.wounds.find(w => w.condition === 'vlu')!;
    expect(vlu).toMatchObject({ underCare: 2, healed: 1, healingRatePct: 50, medianDaysToHeal: 50, fourWeekAssessed: 1, fourWeekMet: 0, fourWeekPct: 0 });
    const dfu = r.wounds.find(w => w.condition === 'dfu')!;
    expect(dfu).toMatchObject({ underCare: 1, healed: 1, healingRatePct: 100, medianDaysToHeal: 9, fourWeekAssessed: 0, fourWeekPct: null });
    const all = r.wounds.find(w => w.condition === 'all')!;
    expect(all).toMatchObject({ underCare: 3, healed: 2, medianDaysToHeal: 29.5 });
    // w1's 4-week reading fell in October.
    const oct = buildOutcomeAudit(inp, { from: '2026-10', to: '2026-10' }).wounds.find(w => w.condition === 'vlu')!;
    expect(oct).toMatchObject({ fourWeekAssessed: 1, fourWeekMet: 1, fourWeekPct: 100 });
  });
});

describe('complications', () => {
  const byId = (inp: AuditInput, range = NOV) => Object.fromEntries(buildOutcomeAudit(inp, range, d(2027, 1, 31)).complications.map(c => [c.id, c]));

  it('says "Not recorded in the app" instead of 0 when nothing was recorded', () => {
    const inp = empty();
    inp.surgeries = [{ id: 's1', patientId: 'p1', procedureName: 'Excision', status: 'completed', scheduledDate: d(2026, 11, 2) }];
    const m = byId(inp);
    for (const id of ['ssi', 'return_to_theatre', 'graft_loss', 'readmission_30d', 'death']) {
      expect(m[id].status, id).toBe('not_recorded');
      expect(m[id].count, id).toBeUndefined();
      expect(m[id].notRecordedReason, id).toContain(NOT_RECORDED);
    }
    expect(m.ssi.notRecordedReason).toContain('the 1 operation in this period');
    // An operation was recorded and was not an amputation: a real 0.
    expect(m.amputation_major).toMatchObject({ status: 'recorded', count: 0 });
    const t = auditTables(buildOutcomeAudit(inp, NOV)).find(x => x.sheet === 'Complications')!;
    expect(t.rows.find(r => r[0] === 'Surgical site infection')![1]).toBe(NOT_RECORDED);
  });

  it('says so when a table could not be read on this device', () => {
    const inp = { ...empty(), unavailable: ['surgicalOutcomes'] };
    expect(byId(inp).ssi.notRecordedReason).toContain('could not be read on this device');
  });

  it('SSI and return to theatre from the 30-day outcome form, with the form coverage', () => {
    const inp = empty();
    inp.patients = [{ id: 'p1', hospitalNumber: 'TEST-001' }, { id: 'p2', hospitalNumber: 'TEST-002' }];
    inp.surgeries = [
      { id: 's1', patientId: 'p1', procedureName: 'Flap', status: 'completed', scheduledDate: d(2026, 11, 2) },
      { id: 's2', patientId: 'p2', procedureName: 'Excision', status: 'completed', scheduledDate: d(2026, 11, 3) },
      { id: 's3', patientId: 'p2', procedureName: 'Excision', status: 'completed', scheduledDate: d(2026, 11, 4) },
    ];
    inp.surgicalOutcomes = [
      { id: 'o1', surgeryId: 's1', patientId: 'p1', procedureName: 'Flap', operationDate: d(2026, 11, 2), ssi: 'deep_incisional', returnToTheatre: true },
      { id: 'o2', surgeryId: 's2', patientId: 'p2', procedureName: 'Excision', operationDate: d(2026, 11, 3), ssi: 'none', returnToTheatre: false },
    ];
    const m = byId(inp);
    expect(m.ssi).toMatchObject({ status: 'recorded', count: 1, denominator: 2, pct: 50 });
    expect(m.ssi.cases[0]).toEqual({ date: '2026-11-02', hospitalNumber: 'TEST-001', detail: 'Flap: deep incisional SSI' });
    expect(m.ssi.note).toBe('30-day outcome form filled for 2 of 3 completed operations in the period.');
    expect(m.return_to_theatre).toMatchObject({ count: 1, denominator: 2 });
  });

  it('graft loss: failed, or latest take under 80%; unmeasured grafts noted, not counted', () => {
    const inp = empty();
    inp.graftEpisodes = [
      { id: 'g1', patientId: 'p1', status: 'failed', graftedAt: iso(2026, 11, 2) },
      { id: 'g2', patientId: 'p2', status: 'monitoring', graftedAt: iso(2026, 11, 3), label: 'Leg STSG' },
      { id: 'g3', patientId: 'p3', status: 'healed', graftedAt: iso(2026, 11, 4) },
      { id: 'g4', patientId: 'p4', status: 'monitoring', graftedAt: iso(2026, 11, 5) },
      { id: 'g5', patientId: 'p5', status: 'planned', graftedAt: iso(2026, 11, 6) },
    ];
    inp.graftTakes = [
      { episodeId: 'g2', capturedAt: iso(2026, 11, 8), takePercent: 90 },
      { episodeId: 'g2', capturedAt: iso(2026, 11, 12), takePercent: 60 },
      { episodeId: 'g3', capturedAt: iso(2026, 11, 10), takePercent: 95 },
    ];
    const m = byId(inp).graft_loss;
    expect(m).toMatchObject({ status: 'recorded', count: 2, denominator: 4, pct: 50 });
    expect(m.cases.map(c => c.detail)).toEqual(['Skin graft: marked failed', 'Leg STSG: latest take 60%']);
    expect(m.note).toContain('1 graft has no take measured');
  });

  it('amputations: major vs minor, limb salvage outcomes not double-counted', () => {
    expect(amputationClass('bka')).toBe('major');
    expect(amputationClass('Above knee amputation')).toBe('major');
    expect(amputationClass('Ray amputation, 2nd toe')).toBe('minor');
    expect(amputationClass('syme')).toBe('minor');
    const inp = empty();
    inp.surgeries = [
      { id: 's1', patientId: 'p1', procedureName: 'Below-knee amputation', status: 'completed', scheduledDate: d(2026, 11, 5) },
      { id: 's2', patientId: 'p2', procedureName: 'Toe amputation', status: 'completed', scheduledDate: d(2026, 11, 6) },
      { id: 's3', patientId: 'p3', procedureName: 'Debridement', status: 'completed', scheduledDate: d(2026, 11, 7) },
    ];
    inp.limbSalvage = [
      { id: 'l1', patientId: 'p1', actualOutcome: 'amputated', actualAmputationLevel: 'bka', outcomeDate: d(2026, 11, 6) },
      { id: 'l2', patientId: 'p4', actualOutcome: 'amputated', actualAmputationLevel: 'transmetatarsal', outcomeDate: d(2026, 11, 9) },
      { id: 'l3', patientId: 'p5', actualOutcome: 'amputated', outcomeDate: d(2026, 11, 9) },
      { id: 'l4', patientId: 'p6', actualOutcome: 'healed', outcomeDate: d(2026, 11, 9) },
    ];
    const m = byId(inp);
    expect(m.amputation_major).toMatchObject({ count: 1, denominator: 3 });
    expect(m.amputation_minor.count).toBe(2);
    expect(m.amputation_minor.cases.map(c => c.detail)).toEqual([
      'Toe amputation (operation)', 'Transmetatarsal (limb salvage outcome)',
    ]);
    // No level recorded: its own line, neither major nor minor (owner, 31 Dec 2026).
    expect(m.amputation_level_unknown).toMatchObject({ count: 1, label: 'Amputation, level not recorded' });
    expect(m.amputation_level_unknown.cases.map(c => c.detail)).toEqual(['Level not recorded (limb salvage outcome)']);
  });

  it('readmission within 30 days of a discharge alive', () => {
    const inp = empty();
    inp.admissions = [
      { id: 'a1', patientId: 'p1', admissionDate: d(2026, 11, 1), dischargeDate: d(2026, 11, 5), dischargeType: 'routine' },
      { id: 'a2', patientId: 'p1', admissionDate: d(2026, 11, 25), dischargeDate: d(2026, 11, 28), dischargeType: 'routine' },
      { id: 'a3', patientId: 'p2', admissionDate: d(2026, 11, 2), dischargeDate: d(2026, 11, 6), dischargeType: 'routine' },
      { id: 'a4', patientId: 'p2', admissionDate: d(2026, 12, 20), dischargeType: undefined },
      { id: 'a5', patientId: 'p3', admissionDate: d(2026, 11, 2), dischargeDate: d(2026, 11, 3), dischargeType: 'death' },
    ];
    const m = byId(inp).readmission_30d;
    expect(m).toMatchObject({ status: 'recorded', count: 1, denominator: 3 });
    expect(m.cases[0].detail).toBe('Discharged 2026-11-05, admitted again 2026-11-25 (20 days)');
    // Run on 10 Dec: the 28 Nov discharge has not had its 30 days yet.
    const early = Object.fromEntries(buildOutcomeAudit(inp, NOV, d(2026, 12, 10)).complications.map(c => [c.id, c]));
    expect(early.readmission_30d.note).toContain('1 discharge is less than 30 days old');
  });

  it('deaths: each patient once across admission, summary and outcome form', () => {
    const inp = empty();
    inp.admissions = [
      { id: 'a1', patientId: 'p1', admissionDate: d(2026, 11, 1), dischargeDate: d(2026, 11, 3), dischargeType: 'death', admissionDiagnosis: 'Sepsis' },
      { id: 'a2', patientId: 'p2', admissionDate: d(2026, 11, 1), dischargeDate: d(2026, 11, 4), dischargeType: 'routine' },
    ];
    inp.dischargeSummaries = [{ id: 'ds1', patientId: 'p1', dischargeDate: d(2026, 11, 3), dischargeDisposition: 'deceased' }];
    inp.surgicalOutcomes = [{ id: 'o1', surgeryId: 's9', patientId: 'p3', procedureName: 'Amputation', operationDate: d(2026, 11, 8), ssi: 'none', death: true }];
    const m = byId(inp).death;
    expect(m).toMatchObject({ status: 'recorded', count: 2, denominator: 3 });
    expect(m.cases.map(c => c.detail)).toEqual(['Died in hospital: admitted with Sepsis', 'Died within the outcome window after Amputation']);
  });
});

describe('export', () => {
  const report = () => {
    const inp = empty();
    inp.patients = [{ id: 'p1', hospitalNumber: 'TEST-001' }];
    inp.surgeries = [{ id: 's1', patientId: 'p1', procedureName: 'Flap & graft <left>', status: 'completed', scheduledDate: d(2026, 11, 2) }];
    inp.surgicalOutcomes = [{ id: 'o1', surgeryId: 's1', patientId: 'p1', procedureName: 'Flap', operationDate: d(2026, 11, 2), ssi: 'superficial_incisional' }];
    return buildOutcomeAudit(inp, { from: '2026-10', to: '2026-11' });
  };

  it('tables carry hospital numbers and the draft line', () => {
    const tables = auditTables(report());
    expect(tables.map(t => t.sheet)).toEqual(['Activity', 'Reviews', 'Operations', 'Admissions', 'Wound outcomes', 'Complications', 'Cases', 'Notes']);
    expect(tables.find(t => t.sheet === 'Cases')!.rows[0]).toEqual(['Surgical site infection', '2026-11-02', 'TEST-001', 'Flap: superficial incisional SSI']);
    expect(tables[0].rows.at(-1)![0]).toBe('Total');
    expect(OUTCOME_AUDIT_CONFIRMED).toBe(true); // owner-confirmed 31 Dec 2026
    expect(tables.find(t => t.sheet === 'Notes')!.rows.flat().join(' ')).not.toMatch(/DRAFT/);
  });

  it('column letters and CRC-32', () => {
    expect([0, 25, 26, 27, 701, 702].map(colName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xCBF43926);
  });

  it('the .xlsx is a valid ZIP with one sheet per table and escaped text', async () => {
    const files = auditXlsxFiles(report(), 'Test practice');
    const zip = await JSZip.loadAsync(storedZip(files));
    expect(Object.keys(zip.files)).toContain('xl/workbook.xml');
    const wb = await zip.file('xl/workbook.xml')!.async('string');
    expect(wb.match(/<sheet /g)).toHaveLength(8);
    expect(wb).toContain('name="Wound outcomes"');
    const ops = await zip.file('xl/worksheets/sheet3.xml')!.async('string');
    expect(ops).toContain('Flap &amp; graft &lt;left&gt;');
    expect(ops).not.toContain('<left>');
    const first = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    expect(first).toContain('Test practice - outcome audit: October to November 2026');
    expect(first).toMatch(/<c r="B\d+"><v>\d+<\/v><\/c>/);
  });
});

describe('menu', () => {
  const ctx = (role: string) => ({ role, hasPermission: () => true, multiSite: false });
  it('admins see the outcome audit; clinicians do not', () => {
    expect(allMenuHrefs(visibleMenu(ctx('super_admin')))).toContain('/outcome-audit');
    expect(allMenuHrefs(visibleMenu(ctx('hospital_admin')))).toContain('/outcome-audit');
    for (const role of ['surgeon', 'doctor', 'nurse', 'consultant']) {
      expect(allMenuHrefs(visibleMenu(ctx(role))), role).not.toContain('/outcome-audit');
    }
  });
});
