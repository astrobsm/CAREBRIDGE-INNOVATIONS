// The Report tab: period presets in Lagos days, the rows shared by the screen
// and the PDF, the service call, the panel, and the SQL file's shape.
// Fictional data only.
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import ReportPanel, { ReportView } from '../staff/ReportPanel';
import { teleconsultRoles } from '../permissions';
import {
  isTeleReport, minutesText, periodProblem, periodText, presetPeriod, reportFileName, reportSections, reportTables,
  REPORT_MIGRATION_FILE, type TeleReport,
} from '../report/report';

const ROOT = resolve(__dirname, '../../../..');
const SQL = readFileSync(join(ROOT, REPORT_MIGRATION_FILE), 'utf8');

const sample = (over: Partial<TeleReport> = {}): TeleReport => ({
  ok: true, hospital_id: 'h1', from: '2026-11-01', to: '2026-11-30', clinician_id: null, generated_at: '2026-12-01T09:00:00Z',
  bookings: { made: 13, appointments: 12, completed: 2, upcoming: 2, cancelled_patient: 1, cancelled_staff: 1, no_show_patient: 1,
    no_show_clinician: 1, expired: 2, technical_failure: 1, rescheduled: 1 },
  payments: { paid: 3, waived: 2, unpaid: 4, part_paid: 1, receipt_waiting: 0, refund_due: 1, refunded: 1 },
  money: {
    received: 75000, received_for_refund: 30000, refunds_paid: 15000, net: 60000,
    by_clinician: [
      { clinician_id: 'u-doc', clinician_name: 'Dr Test One', received: 50000, refunds_paid: 15000, net: 35000 },
      { clinician_id: 'u-doc2', clinician_name: 'Dr Test Two', received: 25000, refunds_paid: 0, net: 25000 },
    ],
    by_week: [{ week_start: '2026-11-02', received: 30000, refunds_paid: 0 }, { week_start: '2026-11-16', received: 35000, refunds_paid: 15000 }],
    by_month: [{ month: '2026-11-01', received: 75000, refunds_paid: 15000 }],
    refunds_owed: [{ reference: 'TC-ABCDEF', clinician_name: 'Dr Test Two', amount: 15000, starts_at: '2026-11-18T10:00:00Z' }],
    refunds_owed_total: 15000,
  },
  receipts: { sent: 8, decided: 7, accepted: 6, rejected: 1, waiting: 1, average_minutes: 262, slowest_minutes: 1500, over_2h: 2, over_24h: 1, oldest_waiting_minutes: 90 },
  calls: { started: 2, timed: 2, average_minutes: 30, video: 1, audio: 1, phone: 1, emergency_panel: 1, in_person_review: 1 },
  invitations: { sent: 4, used: 1, revoked: 1, ran_out: 1, open: 1, follow_up_bookings: 1 },
  ...over,
});

describe('period presets (Lagos days)', () => {
  it('this month runs from the 1st to today in Lagos', () => {
    // 23:30 UTC on 31 Dec is already 1 Jan in Lagos.
    expect(presetPeriod('this_month', new Date('2026-12-31T23:30:00Z'))).toEqual({ from: '2027-01-01', to: '2027-01-01' });
    expect(presetPeriod('this_month', new Date('2026-11-15T10:00:00Z'))).toEqual({ from: '2026-11-01', to: '2026-11-15' });
  });
  it('last month is the whole previous month, across the year end and February', () => {
    expect(presetPeriod('last_month', new Date('2027-01-10T10:00:00Z'))).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(presetPeriod('last_month', new Date('2028-03-05T10:00:00Z'))).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(presetPeriod('last_month', new Date('2026-12-23T10:00:00Z'))).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
  it('refuses a missing date, an end before the start and more than 400 days', () => {
    expect(periodProblem('', '2026-11-30')).toMatch(/both dates/);
    expect(periodProblem('2026-11-30', '2026-11-01')).toMatch(/on or before/);
    expect(periodProblem('2025-01-01', '2026-11-30')).toMatch(/400 days/);
    expect(periodProblem('2026-01-01', '2026-12-31')).toBeNull();
    expect(periodProblem('2026-11-01', '2026-11-01')).toBeNull();
  });
  it('prints the period plainly', () => {
    expect(periodText('2026-11-01', '2026-11-30')).toBe('1 Nov 2026 to 30 Nov 2026');
    expect(periodText('2026-11-01', '2026-11-01')).toBe('1 Nov 2026');
  });
});

describe('rows shared by the screen and the PDF', () => {
  it('waits read as minutes, hours or days', () => {
    expect(minutesText(null)).toBe('–');
    expect(minutesText(45)).toBe('45 min');
    expect(minutesText(185)).toBe('3 h 05 min');
    expect(minutesText(1500)).toBe('1 d 01 h');
  });
  it('sections carry the numbers and money in naira', () => {
    const s = Object.fromEntries(reportSections(sample()).map(x => [x.id, Object.fromEntries(x.rows)]));
    expect(s.bookings['Appointments in the period']).toBe('12');
    expect(s.bookings['Cancelled by the patient']).toBe('1');
    expect(s.payments['Part paid']).toBe('1');
    expect(s.money['Net']).toBe('₦60,000');
    expect(s.money['  of which to be refunded']).toBe('₦30,000');
    expect(s.receipts['Average wait to be checked']).toBe('4 h 22 min');
    expect(s.receipts['Oldest still waiting']).toBe('1 h 30 min');
    expect(s.calls['Moved to a phone call']).toBe('1');
    expect(s.invitations['Led to a follow-up booking']).toBe('1');
    expect(s.invitations['Sent from a call for follow-up']).toBeUndefined();
  });
  it('the follow-up line appears once the server counts it; no invitations section before the pilot file', () => {
    const withCol = reportSections(sample({ invitations: { sent: 4, used: 1, revoked: 1, ran_out: 1, open: 1, follow_up_bookings: 1, from_calls: 2 } }));
    expect(Object.fromEntries(withCol.find(x => x.id === 'invitations')!.rows)['Sent from a call for follow-up']).toBe('2');
    expect(reportSections(sample({ invitations: null })).some(x => x.id === 'invitations')).toBe(false);
  });
  it('the oldest-waiting line only shows when a receipt is waiting', () => {
    const r = sample();
    r.receipts = { ...r.receipts, waiting: 0, oldest_waiting_minutes: null };
    expect(Object.fromEntries(reportSections(r).find(x => x.id === 'receipts')!.rows)['Oldest still waiting']).toBeUndefined();
  });
  it('tables: clinicians, weeks (Monday), months and refunds owed by reference', () => {
    const t = Object.fromEntries(reportTables(sample()).map(x => [x.id, x]));
    expect(t['by-clinician'].rows[0]).toEqual(['Dr Test One', '₦50,000', '₦15,000', '₦35,000']);
    expect(t['by-week'].rows[0][0]).toBe('Week of 2 Nov');
    expect(t['by-month'].rows[0]).toEqual(['November 2026', '₦75,000', '₦15,000']);
    expect(t.owed.rows[0][0]).toBe('TC-ABCDEF');
    expect(t.owed.rows[0][2]).toMatch(/^Wed,? 18 Nov 2026$/);
    expect(t.owed.rows[0][3]).toBe('₦15,000');
    const empty = reportTables(sample({ money: { ...sample().money, by_clinician: [], refunds_owed: [] } }));
    expect(empty.find(x => x.id === 'owed')!.rows).toEqual([]);
    expect(empty.find(x => x.id === 'owed')!.empty).toMatch(/No refunds owed/);
  });
  it('file name and shape check', () => {
    expect(reportFileName(sample())).toBe('teleconsult-report-2026-11-01-to-2026-11-30.pdf');
    expect(isTeleReport(sample())).toBe(true);
    expect(isTeleReport({ ok: true })).toBe(false);
    expect(isTeleReport(null)).toBe(false);
  });
});

describe('the service call', () => {
  it('sends the hospital, the Lagos dates and the clinician (null for all)', async () => {
    const { fetchReport } = await import('../teleconsultService');
    const rpc = vi.fn(async () => ({ data: sample(), error: null }));
    const deps = { supabase: { rpc } as never, online: () => true };
    await fetchReport({ hospitalId: 'h1', from: '2026-11-01', to: '2026-11-30' }, deps);
    expect(rpc).toHaveBeenCalledWith('app_teleconsult_report', { p_hospital: 'h1', p_from: '2026-11-01', p_to: '2026-11-30', p_clinician: null });
    await fetchReport({ hospitalId: 'h1', from: '2026-11-01', to: '2026-11-30', clinicianId: 'u-doc' }, deps);
    expect(rpc).toHaveBeenLastCalledWith('app_teleconsult_report', expect.objectContaining({ p_clinician: 'u-doc' }));
  });
  it('refuses a reply it cannot read', async () => {
    const { fetchReport } = await import('../teleconsultService');
    const deps = { supabase: { rpc: async () => ({ data: { ok: true }, error: null }) } as never, online: () => true };
    await expect(fetchReport({ hospitalId: 'h1', from: '2026-11-01', to: '2026-11-30' }, deps)).rejects.toThrow(/cannot read/);
  });
  it('a missing function names this SQL file', async () => {
    const { explainTeleconsultError } = await import('../teleconsultService');
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_report(p_clinician, p_from, p_hospital, p_to) in the schema cache' });
    expect(e.kind).toBe('not_installed');
    expect(e.message).toContain(REPORT_MIGRATION_FILE);
  });
});

describe('the SQL file', () => {
  it('needs the practice-bookings file first', () => {
    expect(SQL).toMatch(/column_name = 'is_rehearsal'/);
    expect(SQL).toMatch(/Run 20270117100000_teleconsult_rehearsal\.sql first/);
  });
  it('is read-only, security definer, stable, fixed search_path, for the payments roles', () => {
    expect(SQL).toMatch(/FUNCTION public\.app_teleconsult_report\(p_hospital TEXT, p_from DATE, p_to DATE, p_clinician TEXT DEFAULT NULL\)/);
    expect(SQL).toMatch(/STABLE\s+SECURITY DEFINER\s+SET search_path = public, pg_temp/);
    expect(SQL).toMatch(/app_teleconsult_require\('payments', p_hospital\)/);
    expect(SQL).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b\s+(INTO|public\.|FROM)/i);
    expect(SQL).not.toMatch(/app_teleconsult_log\(/);
  });
  it('grants: signed-in users only', () => {
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_report\(TEXT, DATE, DATE, TEXT\) FROM PUBLIC, anon;/);
    expect(SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_teleconsult_report\(TEXT, DATE, DATE, TEXT\) TO authenticated;/);
    expect(SQL).toMatch(/NOTIFY pgrst, 'reload schema';/);
  });
  it('every read of the bookings leaves practice bookings out', () => {
    const parts = SQL.split(/public\.teleconsult_bookings bk/).slice(1);
    expect(parts.length).toBeGreaterThanOrEqual(8);
    for (const p of parts) {
      const head = p.slice(0, 400);
      // The one exception: an invitation's own booking (practice bookings are never booked by invitation).
      if (/WHERE bk\.id = i\.booking_id/.test(head)) continue;
      expect(head).toMatch(/is_rehearsal IS NOT TRUE/);
    }
  });
  it('reads no patient details', () => {
    expect(SQL).not.toMatch(/\b(patient_name|patient_id|phone_key|date_of_birth|hospital_number|guardian_\w+|email|payer_name|summary_text|note_draft)\b/);
    expect(SQL).not.toMatch(/\breason\b/);
  });
  it('days are Lagos days', () => {
    expect(SQL).toMatch(/p_from::timestamp AT TIME ZONE 'Africa\/Lagos'/);
    expect(SQL).toMatch(/\(p_to \+ 1\)::timestamp AT TIME ZONE 'Africa\/Lagos'/);
  });
});

// ── The screen (static markup: this repo has no DOM test environment) ──
describe('the report on screen', () => {
  it('shows every section, money in naira, and the owed list by reference only', () => {
    const html = renderToStaticMarkup(<ReportView report={sample()} clinicianName={null} />);
    for (const id of ['bookings', 'payments', 'money', 'receipts', 'calls', 'invitations', 'by-clinician', 'by-week', 'by-month', 'owed']) {
      expect(html).toContain(`data-testid="tc-report-${id}"`);
    }
    expect(html).toContain('1 Nov 2026 to 30 Nov 2026');
    expect(html).toContain('All clinicians');
    expect(html).toContain('₦60,000');
    expect(html).toContain('TC-ABCDEF');
    expect(html).not.toMatch(/Test Patient|0806/);
  });
  it('tables stack as cards on phones and are tables on wider screens, with row headers', () => {
    const html = renderToStaticMarkup(<ReportView report={sample()} clinicianName="Dr Test One" />);
    expect(html).toMatch(/<ul class="sm:hidden[^"]*" data-testid="tc-report-owed-cards"/);
    expect(html).toMatch(/<table class="hidden sm:table[^"]*" data-testid="tc-report-owed-table"/);
    expect(html).toContain('<th scope="row"');
    expect(html).toContain('Dr Test One');
  });
  it('an empty table says so', () => {
    const r = sample();
    r.money = { ...r.money, refunds_owed: [], refunds_owed_total: 0 };
    const html = renderToStaticMarkup(<ReportView report={r} clinicianName={null} />);
    expect(html).toContain('No refunds owed.');
    expect(html).not.toContain('tc-report-owed-table');
  });
  it('the form: three period choices, this month chosen, a clinician filter and the PDF button', () => {
    const html = renderToStaticMarkup(<ReportPanel hospitalId="h1" practiceName="Test Practice" />);
    expect(html).toMatch(/aria-pressed="true" data-testid="tc-report-this_month"/);
    expect(html).toMatch(/aria-pressed="false" data-testid="tc-report-last_month"/);
    expect(html).toContain('data-testid="tc-report-clinician"');
    expect(html).toContain('All clinicians');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*data-testid="tc-report-pdf"/);
  });
});

describe('the Report tab', () => {
  it('is offered to the payments roles only', () => {
    const src = readFileSync(join(ROOT, 'src/domains/teleconsult/staff/TeleconsultPage.tsx'), 'utf8');
    expect(src).toMatch(/\['report', 'Report', canTeleconsult\(role, 'payments'\)\]/);
    expect(src).toMatch(/tab === 'report' && canPay && <ReportPanel/);
    expect(teleconsultRoles('payments')).toEqual(expect.arrayContaining(['hospital_admin', 'accountant', 'super_admin']));
    expect(teleconsultRoles('payments')).not.toContain('nurse');
  });
});

describe('the PDF', () => {
  it('prints the same sections and tables, naira as NGN, with page numbers', async () => {
    const texts: string[] = [];
    const fake = {
      internal: { pageSize: { getWidth: () => 210, getHeight: () => 297 } },
      setFillColor() {}, rect() {}, setTextColor() {}, setFont() {}, setFontSize() {}, setDrawColor() {}, setLineWidth() {}, line() {},
      text(t: string | string[]) { texts.push(...(Array.isArray(t) ? t : [t])); },
      splitTextToSize: (t: string) => [t],
      addPage() { pages++; }, getNumberOfPages: () => pages, setPage() {}, save: vi.fn(),
    };
    let pages = 1;
    vi.doMock('jspdf', () => ({ jsPDF: function () { return fake; } }));
    const { renderReportPdf } = await import('../report/reportPdf');
    await renderReportPdf(sample(), { practiceName: 'Test Practice', clinicianName: null });
    vi.doUnmock('jspdf');
    const all = texts.join('\n');
    expect(all).toContain('Video consultations report');
    expect(all).toContain('1 Nov 2026 to 30 Nov 2026');
    expect(all).toContain('NGN 60,000');
    expect(all).not.toContain('₦');
    expect(all).toContain('TC-ABCDEF');
    expect(all).toContain('Takings by clinician');
    expect(all).toMatch(/page 1 of \d/);
    expect(all).not.toMatch(/DRAFT|Test Patient/);
  });
});
