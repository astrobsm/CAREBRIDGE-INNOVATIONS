// The after-visit summary (20270121100000): the rule-built draft with the
// consultation's medicines and the emergency line, the version history the
// server keeps, the staff history list, and the patient's print view.
// Fictional data only.
import { describe, expect, it, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  emergencyLine, emptyNote, medicineLine, medicinesForSummary, plainFrequency, summaryFromNote,
  type PrescriptionLike, type TeleNote,
} from '../notes/noteModel';
import SummaryHistory from '../notes/SummaryHistory';
import { explainTeleconsultError, getSummaryHistory, VISIT_SUMMARY_MIGRATION_FILE } from '../teleconsultService';
import { SUMMARY_PRINT_CSS, printSummary } from '../public/VisitApp';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const SQL = readFileSync(join(ROOT, VISIT_SUMMARY_MIGRATION_FILE), 'utf8').replace(/\r\n/g, '\n');
const SCOPING = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');

const note = (over: Partial<TeleNote> = {}): TeleNote => ({
  ...emptyNote('enc-test-0001'),
  chiefComplaint: 'Leg ulcer review',
  assessment: 'The ulcer is healing',
  plan: 'Continue dressings every 2 days.',
  safetyNet: 'Fever or spreading redness',
  ...over,
});

const rx = (over: Partial<PrescriptionLike> = {}): PrescriptionLike => ({
  patientId: 'p-test-1', encounterId: 'enc-test-0001', status: 'pending',
  medications: [
    { name: 'Paracetamol', dosage: '1 g', frequency: '8 hourly', route: 'oral', duration: '5 days', instructions: 'Take after food' },
    { name: 'Amoxicillin', dosage: '500 mg', frequency: 'Three times daily', route: 'oral', duration: 'for 7 days' },
  ],
  ...over,
});

describe('medicines prescribed in the consultation', () => {
  it('takes only this patient and this consultation, and skips cancelled, replaced and stopped lines', () => {
    const list: PrescriptionLike[] = [
      rx(),
      rx({ encounterId: 'enc-other-0002' }),
      rx({ patientId: 'p-test-2' }),
      rx({ status: 'cancelled' }),
      rx({ supersededAt: '2026-12-20T10:00:00Z' }),
      rx({ medications: [{ name: 'Ibuprofen', dosage: '400 mg', frequency: 'PRN', withdrawnAt: '2026-12-21T09:00:00Z' }, { name: 'Zinc oxide cream', dosage: 'thin layer', frequency: 'Twice daily', route: 'topical' }] }),
    ];
    const m = medicinesForSummary(list, 'p-test-1', 'enc-test-0001');
    expect(m.map(x => x.name)).toEqual(['Paracetamol', 'Amoxicillin', 'Zinc oxide cream']);
  });
  it('nothing without a patient record or a consultation id', () => {
    expect(medicinesForSummary([rx()], null, 'enc-test-0001')).toEqual([]);
    expect(medicinesForSummary([rx()], 'p-test-1', '')).toEqual([]);
  });
  it('frequencies in plain words', () => {
    expect(plainFrequency('8 hourly')).toBe('every 8 hours (3 times a day)');
    expect(plainFrequency('12 hourly')).toBe('every 12 hours (twice a day)');
    expect(plainFrequency('Every 6 hours')).toBe('every 6 hours (4 times a day)');
    expect(plainFrequency('6-8 hourly')).toBe('every 6 to 8 hours');
    expect(plainFrequency('BD')).toBe('twice a day');
    expect(plainFrequency('PRN')).toBe('only when needed');
    expect(plainFrequency('As needed (PRN)')).toBe('only when needed');
    expect(plainFrequency('Once daily at night')).toBe('once a day, at night');
    expect(plainFrequency('Per protocol')).toBe('Per protocol');
    expect(plainFrequency('')).toBe('');
  });
  it('one line per medicine: dose, how, how often, how long, and the instructions', () => {
    const [p, a] = medicinesForSummary([rx()], 'p-test-1', 'enc-test-0001');
    expect(medicineLine(p)).toBe('- Paracetamol: 1 g, by mouth, every 8 hours (3 times a day), for 5 days. Take after food.');
    expect(medicineLine(a)).toBe('- Amoxicillin: 500 mg, by mouth, 3 times a day, for 7 days.');
    expect(medicineLine({ name: 'Zinc oxide cream', dosage: '', frequency: '' })).toBe('- Zinc oxide cream.');
  });
});

describe('the draft for the patient', () => {
  it('lists the medicines, keeps the plan and the urgent-care advice, and ends with the emergency line', () => {
    const s = summaryFromNote(note(), 'Dr Test Doctor', medicinesForSummary([rx()], 'p-test-1', 'enc-test-0001'));
    expect(s).toMatch(/What we talked about: Leg ulcer review\./);
    expect(s).toMatch(/Your plan:\nContinue dressings every 2 days\./);
    expect(s).toMatch(/Your medicines:\n- Paracetamol: 1 g, by mouth, every 8 hours \(3 times a day\), for 5 days\. Take after food\.\n- Amoxicillin/);
    expect(s).toMatch(/Ask the pharmacist if anything is unclear\./);
    expect(s).toMatch(/Get help urgently[^\n]*Fever or spreading redness/);
    expect(s).toContain('In an emergency, call 112 or go to the nearest emergency department.');
    expect(s.trim().endsWith('Dr Test Doctor')).toBe(true);
  });
  it('no medicines section when none was prescribed', () => {
    expect(summaryFromNote(note(), 'Dr X')).not.toMatch(/Your medicines/);
  });
  it("uses the clinic's emergency number", () => {
    expect(summaryFromNote(note(), 'Dr X', [], '199')).toContain('In an emergency, call 199 or go to the nearest emergency department.');
    expect(emergencyLine('  ')).toContain('call 112');
  });
  it('says when the patient must be seen in person', () => {
    expect(summaryFromNote(note({ inPersonReview: true }), 'Dr X')).toMatch(/The doctor needs to see you in person\. The clinic will contact you/);
    expect(summaryFromNote(note(), 'Dr X')).not.toMatch(/see you in person/);
  });
  it('the emergency line is there even when the note has no safety advice', () => {
    expect(summaryFromNote(note({ safetyNet: '' }), 'Dr X')).toMatch(/Get help urgently[\s\S]*In an emergency, call 112/);
  });
  it('stays within the 6,000 characters the server accepts', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ name: `Test medicine ${i}`, dosage: '1 tablet', frequency: '12 hourly', duration: '30 days', instructions: 'x'.repeat(300) }));
    expect(summaryFromNote(note({ plan: 'p'.repeat(4000) }), 'Dr X', many).length).toBeLessThanOrEqual(6000);
  });
  it('never names an outside service', () => {
    const s = summaryFromNote(note({ inPersonReview: true, videoFollowUpWeeks: 2 }), 'Dr X', medicinesForSummary([rx()], 'p-test-1', 'enc-test-0001'));
    expect(s).not.toMatch(/claude|anthropic|deepgram|livekit|\bAI\b/i);
  });
});

describe('the server keeps every release (SQL)', () => {
  it('runs after the tidy-up file and checks for it', () => {
    expect(SQL).toMatch(/Run 20270120100000_teleconsult_tidy\.sql first/);
    const files = readdirSync(MIG).filter(f => /_teleconsult_.+\.sql$/.test(f)).sort();
    expect(files.indexOf('20270121100000_teleconsult_visit_summary.sql')).toBeGreaterThan(files.indexOf('20270120100000_teleconsult_tidy.sql'));
  });
  it('redefines no existing function', () => {
    const defined = [...SQL.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z_]+)\(/g)].map(m => m[1]).sort();
    expect(defined).toEqual(['public.app_teleconsult_keep_summary_release', 'public.app_teleconsult_summary_history', 'public.app_teleconsult_summary_releases_append_only']);
    const earlier = readdirSync(MIG).filter(f => /^2027\d+_teleconsult_.+\.sql$/.test(f) && f < '20270121100000').map(f => readFileSync(join(MIG, f), 'utf8')).join('\n');
    for (const fn of defined) expect(earlier.includes(`FUNCTION ${fn}(`), fn).toBe(false);
  });
  it('the table is append-only, locked to clients, and registered for hospital scoping', () => {
    expect(SQL).toMatch(/ALTER TABLE public\.teleconsult_summary_releases ENABLE ROW LEVEL SECURITY/);
    expect(SQL).toMatch(/REVOKE ALL ON public\.teleconsult_summary_releases FROM PUBLIC, anon, authenticated/);
    expect(SQL).toMatch(/BEFORE UPDATE OR DELETE ON public\.teleconsult_summary_releases/);
    expect(SQL).toMatch(/IF TG_OP = 'DELETE' AND public\.app_teleconsult_purging\(\) THEN/);
    expect(SQL).toMatch(/REFERENCES public\.teleconsult_bookings \(id\) ON DELETE CASCADE/);
    expect(SCOPING).toMatch(/\('teleconsult_summary_releases',\s+'service_only'/);
    expect(SQL).toMatch(/'teleconsult_summary_releases', 'service_only'/);
  });
  it('the trigger writes a version with the sha256 of the exact text, only when a release happens', () => {
    expect(SQL).toMatch(/AFTER INSERT OR UPDATE OF summary_text, summary_released_at ON public\.teleconsult_bookings/);
    expect(SQL).toMatch(/encode\(sha256\(convert_to\(NEW\.summary_text, 'UTF8'\)\), 'hex'\)/);
    expect(SQL).toMatch(/OLD\.summary_released_at IS NOT DISTINCT FROM NEW\.summary_released_at/);
  });
  it('earlier releases are copied in once, marked as copied', () => {
    expect(SQL).toMatch(/backfilled\)\nSELECT[\s\S]*true\n\s+FROM public\.teleconsult_bookings b/);
    expect(SQL).toMatch(/AND NOT EXISTS \(SELECT 1 FROM public\.teleconsult_summary_releases r WHERE r\.booking_id = b\.id\)/);
  });
  it('the history is for the clinician or a hospital admin, signed in, never anon', () => {
    expect(SQL).toMatch(/app_teleconsult_require\('view', b\.hospital_id\)/);
    expect(SQL).toMatch(/me\.id IS DISTINCT FROM b\.clinician_id AND NOT public\.app_teleconsult_role_can\(me\.role, 'manage'\)/);
    expect(SQL).toMatch(/REVOKE ALL ON FUNCTION public\.app_teleconsult_summary_history\(TEXT\) FROM PUBLIC, anon;/);
    expect(SQL).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_teleconsult_summary_history\(TEXT\) TO authenticated;/);
    expect(SQL).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.app_teleconsult_summary_history\(TEXT\) TO anon/);
    for (const fn of ['app_teleconsult_summary_history', 'app_teleconsult_keep_summary_release']) {
      const body = SQL.slice(SQL.indexOf(`FUNCTION public.${fn}(`));
      expect(body.slice(0, 300)).toMatch(/SECURITY DEFINER\nSET search_path = public, pg_temp/);
    }
  });
});

describe('the service and the screens', () => {
  it('asks for the history of one booking and returns the versions', async () => {
    const versions = [{ version: 2, text: 'Corrected text for the test.', sha256: 'b'.repeat(64), released_at: '2026-12-24T10:00:00Z', released_by_name: 'Test Doctor', backfilled: false }];
    const rpc = vi.fn(async () => ({ data: { ok: true, versions }, error: null }));
    await expect(getSummaryHistory('b-1', { supabase: { rpc } as never, online: () => true })).resolves.toEqual(versions);
    expect(rpc).toHaveBeenCalledWith('app_teleconsult_summary_history', { p_booking: 'b-1' });
  });
  it('a server without the file names it', () => {
    const e = explainTeleconsultError({ code: 'PGRST202', message: 'Could not find the function public.app_teleconsult_summary_history(p_booking) in the schema cache' });
    expect(e.message).toContain(VISIT_SUMMARY_MIGRATION_FILE);
  });
  it('the history starts closed, behind one button', () => {
    const html = renderToStaticMarkup(<SummaryHistory bookingId="b-1" refreshKey="2026-12-24T10:00:00Z" />);
    expect(html).toContain('Versions released to the patient');
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('tc-summary-history-list');
  });
  it('printing shows only the summary, and only while printing from its button', () => {
    expect(SUMMARY_PRINT_CSS).toMatch(/^@media print \{/);
    expect(SUMMARY_PRINT_CSS).toContain('body.tc-printing-summary * { visibility: hidden; }');
    expect(SUMMARY_PRINT_CSS).toContain('[data-print-summary] * { visibility: visible; }');
    const listeners: Record<string, () => void> = {};
    const classes = new Set<string>();
    const print = vi.fn(() => { expect(classes.has('tc-printing-summary')).toBe(true); });
    vi.stubGlobal('document', { body: { classList: { add: (c: string) => classes.add(c), remove: (c: string) => classes.delete(c) } } });
    vi.stubGlobal('window', { print, addEventListener: (n: string, f: () => void) => { listeners[n] = f; }, removeEventListener: (n: string) => { delete listeners[n]; } });
    try {
      printSummary();
      expect(print).toHaveBeenCalledOnce();
      expect(classes.has('tc-printing-summary')).toBe(true);
      listeners.afterprint();
      expect(classes.has('tc-printing-summary')).toBe(false);
      expect(listeners.afterprint).toBeUndefined();
    } finally {
      vi.unstubAllGlobals();
    }
  });
  it('the visit page marks the summary for printing and labels the button', () => {
    const src = readFileSync(join(ROOT, 'src/domains/teleconsult/public/VisitApp.tsx'), 'utf8');
    expect(src).toMatch(/data-testid="tc-patient-summary" data-print-summary=""/);
    expect(src).toMatch(/onClick=\{printSummary\}[^>]*>.*Print or save as PDF/);
  });
  it('the note panel lists the versions after a release and can rebuild the draft', () => {
    const src = readFileSync(join(ROOT, 'src/domains/teleconsult/notes/TeleNotePanel.tsx'), 'utf8');
    expect(src).toContain('<SummaryHistory bookingId={booking.id} refreshKey={clinical.summary_released_at} />');
    expect(src).toContain('data-testid="tc-summary-rebuild"');
    expect(src).toContain('summaryFromNote(note, clinicianName, medicines, emergencyNumber)');
    const panel = readFileSync(join(ROOT, 'src/domains/teleconsult/staff/BookingsPanel.tsx'), 'utf8');
    expect(panel).toContain("b.summary_released_at && (isClinician || canTeleconsult(role, 'manage')) && <SummaryHistory");
  });
});
