/**
 * Prescriptions and test requests on the patient's page (20270125100000) and
 * the follow-up doctor lock (20270126100000). Both SQL files also ran against
 * a real Postgres 16 (both RLS states, every earlier teleconsultation file,
 * with the earlier suites re-run on top) before release. Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  FOLLOWUP_LOCK_MIGRATION_FILE, PAPERS_MIGRATION_FILE, TIDY_MIGRATION_FILE, explainTeleconsultError, papersRefusal,
} from '../teleconsultService';
import {
  PAPER_LIMITS, PAPERS_CONTENT_STATUS, PAPERS_PATIENT_NOTE, PRESCRIPTION_PATIENT_NOTE, paperProblem, paperText, type ReleasePaper,
} from '../content/papers';
import {
  latestByKey, medicineItem, paperState, prescriptionPapers, sameContent, teleconsultEncounterFromSearch, teleconsultTestRequestLink, testRequestPapers,
  type PrescriptionPaperSource, type TestRequestSource,
} from '../notes/papers';
import { cliniciansForInvite, INVITE_CLINICIAN_TEXT, reserveErrorText, RPC } from '../public/api';
import PatientPapers from '../public/PatientPapers';

const ROOT = resolve(__dirname, '../../../..');
const MIG = join(ROOT, 'supabase/migrations');
const read = (f: string) => readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const PAPERS = read(PAPERS_MIGRATION_FILE);
const LOCK = read(FOLLOWUP_LOCK_MIGRATION_FILE);
const TIDY = read(TIDY_MIGRATION_FILE);
const fnIn = (src: string, name: string) => src.split('CREATE OR REPLACE FUNCTION ').find(p => p.startsWith(`public.${name}(`))?.split(/\n\$\$;/)[0] ?? '';
const code = (src: string) => src.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('--'));
const defined = (src: string) => [...src.matchAll(/CREATE OR REPLACE FUNCTION (public\.[a-z_]+)\(/g)].map(m => m[1]);

describe('the papers SQL file', () => {
  it('runs after the feedback file and says so, before creating anything', () => {
    expect(PAPERS).toContain("RAISE EXCEPTION 'Run 20270122100000_teleconsult_feedback.sql first (then this file).'");
    expect(PAPERS.indexOf('RAISE EXCEPTION')).toBeLessThan(PAPERS.indexOf('CREATE TABLE'));
    const all = readdirSync(MIG).filter(x => /^2027\d+_teleconsult_.+\.sql$/.test(x)).sort();
    expect(all.indexOf('20270125100000_teleconsult_patient_papers.sql')).toBeGreaterThan(all.indexOf('20270122100000_teleconsult_feedback.sql'));
  });

  it('redefines no function an earlier teleconsultation file made', () => {
    const earlier = readdirSync(MIG).filter(x => /^2027\d+_teleconsult_.+\.sql$/.test(x) && x < '20270125100000').map(f => read(`supabase/migrations/${f}`));
    const before = new Set(earlier.flatMap(defined));
    for (const f of defined(PAPERS)) expect(before.has(f), f).toBe(false);
  });

  it('the table: no client access, append-only, deleted only by the purge, at most 16,000 bytes a paper', () => {
    expect(PAPERS).toContain('ALTER TABLE public.teleconsult_paper_releases ENABLE ROW LEVEL SECURITY;');
    expect(PAPERS).toContain('REVOKE ALL ON public.teleconsult_paper_releases FROM PUBLIC, anon, authenticated;');
    expect(PAPERS).not.toMatch(/CREATE POLICY/);
    expect(fnIn(PAPERS, 'app_teleconsult_paper_releases_append_only')).toMatch(/TG_OP = 'DELETE' AND public\.app_teleconsult_purging\(\)/);
    expect(PAPERS).toMatch(/BEFORE UPDATE OR DELETE ON public\.teleconsult_paper_releases/);
    expect(PAPERS).toContain('REFERENCES public.teleconsult_bookings (id) ON DELETE CASCADE');
    expect(PAPERS).toContain('octet_length(content::text) <= 16000');
  });

  it('is registered for hospital scoping', () => {
    expect(read('supabase/manual/20261020100000_hospital_scoping.sql')).toMatch(/\('teleconsult_paper_releases',\s+'service_only'/);
  });

  it('only the signing clinician releases or withdraws; the clinician or a hospital admin reads the history', () => {
    expect(fnIn(PAPERS, 'app_teleconsult_release_papers')).toContain('b := public.app_teleconsult_my_call(p_booking);');
    expect(fnIn(PAPERS, 'app_teleconsult_withdraw_paper')).toContain('b := public.app_teleconsult_my_call(p_booking);');
    expect(fnIn(PAPERS, 'app_teleconsult_release_papers')).toContain("RETURN jsonb_build_object('ok', false, 'error', 'not_signed');");
    expect(fnIn(PAPERS, 'app_teleconsult_paper_history')).toContain("me.id IS DISTINCT FROM b.clinician_id AND NOT public.app_teleconsult_role_can(me.role, 'manage')");
  });

  it("the patient's function has the same link + PIN gate as the summary and shows only what is not withdrawn", () => {
    const f = fnIn(PAPERS, 'app_teleconsult_patient_papers');
    expect(f).toContain("IF coalesce(p_token, '') !~ '^[0-9a-f]{64}$' THEN");
    expect(f).toContain('v_gate := public.app_teleconsult_gate(b, p_pin, c.ip);');
    expect(f).toContain('b.revoked_at IS NOT NULL');
    expect(f).toContain('WHERE NOT n.withdrawn');
  });

  it('grants: only the patient function to anon; helpers to nobody', () => {
    expect(PAPERS).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_patient_papers(TEXT, TEXT) TO anon, authenticated;');
    const grants = [...PAPERS.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO ([a-z, ]+);/g)].map(m => [m[1], m[2]]);
    for (const [fn, to] of grants) if (fn !== 'app_teleconsult_patient_papers') expect(to, fn).toBe('authenticated');
    for (const h of ['app_teleconsult_paper_problem', 'app_teleconsult_papers_now', 'app_teleconsult_papers_staff_view', 'app_teleconsult_paper_releases_append_only'])
      expect(grants.some(([fn]) => fn === h), h).toBe(false);
  });

  it('every function fixes its search_path; no extensions, no dropped tables', () => {
    for (const f of PAPERS.split('CREATE OR REPLACE FUNCTION ').slice(1)) expect(f.split('AS $$')[0]).toMatch(/SET search_path = public, pg_temp/);
    expect(PAPERS).not.toMatch(/CREATE EXTENSION|DROP TABLE/i);
  });

  it('the server limits match the page', () => {
    const p = fnIn(PAPERS, 'app_teleconsult_paper_problem');
    expect(p).toContain(`NOT BETWEEN 1 AND ${PAPER_LIMITS.title}`);
    expect(p).toContain(`NOT BETWEEN 1 AND ${PAPER_LIMITS.items}`);
    expect(p).toContain(`NOT BETWEEN 1 AND ${PAPER_LIMITS.name}`);
    expect(p).toContain(`> ${PAPER_LIMITS.detail}`);
    expect(p).toContain(`> ${PAPER_LIMITS.note}`);
    expect(fnIn(PAPERS, 'app_teleconsult_release_papers')).toContain(`NOT BETWEEN 1 AND ${PAPER_LIMITS.papers}`);
  });

  it('a missing function names this file', () => {
    for (const fn of ['app_teleconsult_release_papers', 'app_teleconsult_patient_papers', 'app_teleconsult_paper_history', 'app_teleconsult_withdraw_paper']) {
      const e = explainTeleconsultError({ code: 'PGRST202', message: `Could not find the function public.${fn} in the schema cache` });
      expect(e.message, fn).toContain(PAPERS_MIGRATION_FILE);
    }
  });
});

describe('the follow-up lock SQL file', () => {
  const OLD = fnIn(TIDY, 'app_teleconsult_reserve');
  const NEW = fnIn(LOCK, 'app_teleconsult_reserve');

  it('runs after the feedback file and checks the tidy file ran', () => {
    expect(LOCK).toContain("RAISE EXCEPTION 'Run 20270122100000_teleconsult_feedback.sql first (then this file).'");
    expect(LOCK).toContain("RAISE EXCEPTION 'Run 20270120100000_teleconsult_tidy.sql first (then this file).'");
    expect(LOCK.indexOf('RAISE EXCEPTION')).toBeLessThan(LOCK.indexOf('CREATE OR REPLACE FUNCTION'));
  });

  it('redefines only reserve, with no table or data change', () => {
    expect(defined(LOCK)).toEqual(['public.app_teleconsult_reserve']);
    expect(LOCK.replace(NEW, '')).not.toMatch(/\b(ALTER TABLE|CREATE TABLE|CREATE INDEX|INSERT INTO|UPDATE |DELETE FROM|DROP )/i);
  });

  it('keeps every line of the tidy reserve, in order, and only adds the lock', () => {
    const want = code(OLD);
    const have = code(NEW);
    expect(want.length).toBeGreaterThan(100);
    const added: string[] = [];
    let at = 0;
    for (const l of have) {
      if (at < want.length && l === want[at]) at++;
      else added.push(l);
    }
    expect(at).toBe(want.length);
    expect(added).toEqual([
      'IF v_inv.from_booking_id IS NOT NULL AND v_inv.clinician_id IS NOT NULL',
      'AND cl.user_id IS DISTINCT FROM v_inv.clinician_id',
      'AND EXISTS (SELECT 1 FROM public.teleconsult_clinicians x',
      'WHERE x.hospital_id = cfg.hospital_id AND x.user_id = v_inv.clinician_id AND x.active) THEN',
      "INSERT INTO public.teleconsult_intake_log (form, ok, reason, ip, user_agent) VALUES ('reserve', false, 'invite_clinician', v_ip, c.user_agent);",
      "RETURN jsonb_build_object('ok', false, 'error', 'invite_clinician');",
      'END IF;',
    ]);
  });

  it('the lock comes after the invitation is checked and before the slot is taken', () => {
    expect(NEW.indexOf("'invite_clinician'")).toBeGreaterThan(NEW.indexOf("'invite_invalid'"));
    expect(NEW.indexOf("'invite_clinician'")).toBeLessThan(NEW.indexOf('pg_advisory_xact_lock'));
  });

  it('keeps the same grants', () => {
    expect(LOCK).toContain('GRANT EXECUTE ON FUNCTION public.app_teleconsult_reserve(JSONB) TO anon, authenticated;');
  });
});

describe('building the papers from the record', () => {
  const rx = (o: Partial<PrescriptionPaperSource> = {}): PrescriptionPaperSource => ({
    id: 'rx-1', patientId: 'p-1', encounterId: 'enc-123456', status: 'pending', prescribedAt: '2026-12-24T09:00:00Z', notes: '',
    medications: [
      { name: 'Paracetamol', dosage: '1 g', frequency: '8 hourly', route: 'oral', duration: '5 days', quantity: 15, instructions: 'After food' },
      { name: 'Stopped drug', dosage: '1', frequency: 'daily', withdrawnAt: '2026-12-24T10:00:00Z' },
    ],
    ...o,
  });

  it('a prescription from this consultation: lines for the pharmacist and in plain words, stopped lines left out', () => {
    const [p] = prescriptionPapers([rx()], 'p-1', 'enc-123456');
    expect(p.key).toBe('rx:rx-1');
    expect(p.kind).toBe('prescription');
    expect(p.content.title).toBe('Prescription');
    expect(p.content.date).toBe('24 Dec 2026');
    expect(p.content.items).toHaveLength(1);
    expect(p.content.items[0]).toEqual({ name: 'Paracetamol', detail: '1 g · oral · 8 hourly · 5 days · quantity 15', plain: '1 g, by mouth, every 8 hours (3 times a day), for 5 days. After food.' });
    expect(paperProblem(p)).toBe('');
  });

  it('only this patient and this consultation; never cancelled or replaced', () => {
    expect(prescriptionPapers([rx({ patientId: 'p-2' })], 'p-1', 'enc-123456')).toEqual([]);
    expect(prescriptionPapers([rx({ encounterId: 'enc-other1' })], 'p-1', 'enc-123456')).toEqual([]);
    expect(prescriptionPapers([rx({ status: 'cancelled' })], 'p-1', 'enc-123456')).toEqual([]);
    expect(prescriptionPapers([rx({ supersededAt: '2026-12-24' })], 'p-1', 'enc-123456')).toEqual([]);
    expect(prescriptionPapers([rx()], null, 'enc-123456')).toEqual([]);
    expect(prescriptionPapers([rx({ medications: [] })], 'p-1', 'enc-123456')).toEqual([]);
  });

  it('a medicine with only a name still makes a line', () => {
    expect(medicineItem({ name: 'Cream', dosage: '', frequency: '' })).toEqual({ name: 'Cream' });
  });

  const bundle = (o: Partial<TestRequestSource> = {}): TestRequestSource => ({
    id: 'b-1', patientId: 'p-1', encounterId: 'enc-123456', status: 'requested', requestDate: '2026-12-24T09:00:00Z',
    priority: 'urgent', diagnosis: 'Infected wound', clinicalNotes: 'Fever for 2 days', affectedSide: 'left',
    items: [
      { name: 'Full Blood Count (FBC)', group: 'Haematology', ticked: true },
      { name: 'Crossmatch', group: 'Blood bank', ticked: true, modifiers: { units: 2 } },
      { name: 'Not ticked', ticked: false },
    ],
    ...o,
  });

  it('a test request: the ticked tests, the priority, side, diagnosis and notes', () => {
    const [t] = testRequestPapers([bundle()], 'p-1', 'enc-123456');
    expect(t.key).toBe('test:b-1');
    expect(t.content.items.map(i => i.name)).toEqual(['Full Blood Count (FBC)', 'Crossmatch']);
    expect(t.content.items[1].detail).toBe('Blood bank · 2 units');
    expect(t.content.note).toBe('Priority: urgent. Side: left side. Diagnosis: Infected wound. Clinical notes: Fever for 2 days.');
    expect(paperProblem(t)).toBe('');
  });

  it('never a draft or cancelled form, or another consultation', () => {
    expect(testRequestPapers([bundle({ status: 'draft' })], 'p-1', 'enc-123456')).toEqual([]);
    expect(testRequestPapers([bundle({ status: 'cancelled' })], 'p-1', 'enc-123456')).toEqual([]);
    expect(testRequestPapers([bundle({ encounterId: undefined })], 'p-1', 'enc-123456')).toEqual([]);
  });

  it('long text is cut to the server limits', () => {
    const [p] = prescriptionPapers([rx({ notes: 'n'.repeat(2000), medications: [{ name: 'x'.repeat(200), dosage: 'd'.repeat(400), frequency: '' }] })], 'p-1', 'enc-123456');
    expect(p.content.items[0].name.length).toBe(PAPER_LIMITS.name);
    expect(p.content.items[0].detail!.length).toBe(PAPER_LIMITS.detail);
    expect(p.content.note!.length).toBe(PAPER_LIMITS.note);
    expect(paperProblem(p)).toBe('');
  });

  it('the checks mirror the server', () => {
    const ok: ReleasePaper = { key: 'rx:a', kind: 'prescription', content: { title: 'Prescription', items: [{ name: 'A' }] } };
    expect(paperProblem(ok)).toBe('');
    expect(paperProblem({ ...ok, key: 'test:a' })).toBe('kind');
    expect(paperProblem({ ...ok, key: 'rx:a b' })).toBe('key');
    expect(paperProblem({ ...ok, content: { ...ok.content, items: [] } })).toBe('items');
  });
});

describe('where each paper stands', () => {
  const p: ReleasePaper = { key: 'rx:a', kind: 'prescription', content: { title: 'Prescription', items: [{ name: 'A', detail: 'd' }] } };
  it('same content whatever the key order (the server stores JSONB)', () => {
    expect(sameContent(p.content, { items: [{ detail: 'd', name: 'A' }], title: 'Prescription' })).toBe(true);
    expect(sameContent(p.content, { title: 'Prescription', items: [{ name: 'B' }] })).toBe(false);
  });
  it('new, released, changed or withdrawn, from the latest version', () => {
    const v = (version: number, withdrawn: boolean, content = p.content) => ({ key: 'rx:a', version, withdrawn, content: withdrawn ? null : content });
    expect(paperState(p, latestByKey([]))).toBe('new');
    expect(paperState(p, latestByKey([v(1, false)]))).toBe('released');
    expect(paperState(p, latestByKey([v(1, false, { title: 'Prescription', items: [{ name: 'Old' }] })]))).toBe('changed');
    expect(paperState(p, latestByKey([v(2, true), v(1, false)]))).toBe('withdrawn');
    expect(paperState(p, latestByKey([v(1, true), v(2, false)]))).toBe('released');
  });
});

describe('requesting tests from the call', () => {
  it('the link opens the request form for this patient, marked with the encounter', () => {
    expect(teleconsultTestRequestLink('p-1', 'enc-123456')).toBe('/patients/p-1/investigations/request/new?from=teleconsult&encounter=enc-123456');
  });
  it('the form keeps the encounter only when opened from a call, and only a sane id', () => {
    expect(teleconsultEncounterFromSearch(new URLSearchParams('from=teleconsult&encounter=enc-123456'))).toBe('enc-123456');
    expect(teleconsultEncounterFromSearch(new URLSearchParams('encounter=enc-123456'))).toBe('');
    expect(teleconsultEncounterFromSearch(new URLSearchParams('from=teleconsult&encounter=<script>'))).toBe('');
  });
  it('the request form saves it', () => {
    const f = read('src/domains/investigations/components/InvestigationRequestForm.tsx');
    expect(f).toContain('const teleEncounter = teleconsultEncounterFromSearch(searchParams);');
    expect(f).toMatch(/teleEncounter \? \{ encounterId: teleEncounter \}/);
  });
});

describe('the follow-up lock on the booking page', () => {
  const docs = [{ id: 'a' }, { id: 'b' }];
  it("a follow-up invitation offers only the doctor who saw the patient", () => {
    expect(cliniciansForInvite(docs, { visit_kind: 'follow_up', clinician_id: 'b' })).toEqual([{ id: 'b' }]);
  });
  it("everyone when that doctor no longer offers video, or for other invitations or none", () => {
    expect(cliniciansForInvite(docs, { visit_kind: 'follow_up', clinician_id: 'gone' })).toEqual(docs);
    expect(cliniciansForInvite(docs, { visit_kind: null, clinician_id: 'b' })).toEqual(docs);
    expect(cliniciansForInvite(docs, { visit_kind: 'follow_up', clinician_id: null })).toEqual(docs);
    expect(cliniciansForInvite(docs, null)).toEqual(docs);
  });
  it("the server's refusal in words", () => {
    expect(reserveErrorText({ ok: false, error: 'invite_clinician' })).toBe(INVITE_CLINICIAN_TEXT);
  });
});

describe("the patient's page", () => {
  const data = {
    ok: true as const, patient_name: 'Test Patient', date_of_birth: '1980-05-01', clinician_name: 'Dr Test Doctor', clinician_title: 'Consultant',
    mdcn_number: 'MDCN-TEST-1', reference: 'TC-TEST1', starts_at: '2026-12-24T09:00:00Z',
    papers: [
      { key: 'rx:a', kind: 'prescription' as const, version: 2, sha256: 'a'.repeat(64), released_at: '2026-12-24T10:00:00Z',
        content: { title: 'Prescription', date: '24 Dec 2026', items: [{ name: 'Paracetamol', detail: '1 g · oral', plain: 'every 8 hours' }], note: 'After food.' } },
      { key: 'test:b', kind: 'test_request' as const, version: 1, sha256: 'b'.repeat(64), released_at: '2026-12-24T10:00:00Z',
        content: { title: 'Test request', items: [{ name: 'Full Blood Count (FBC)' }], note: 'Priority: routine.' } },
    ],
  };
  const html = renderToStaticMarkup(<PatientPapers data={data} fallbackReference="TC-X" />);
  it('each paper with the patient, the doctor and MDCN number, the reference, and a print button', () => {
    expect(html).toContain('Your prescriptions and test requests');
    expect(html).toContain('For Test Patient');
    expect(html).toContain('MDCN registration MDCN-TEST-1');
    expect(html).toContain('TC-TEST1');
    expect(html).toContain('Paracetamol');
    expect(html).toContain('Full Blood Count (FBC)');
    expect(html.match(/data-testid="tc-patient-paper-print"/g)).toHaveLength(2);
    expect(html).toContain(PRESCRIPTION_PATIENT_NOTE);
  });
  it('nothing when no paper is released', () => {
    expect(renderToStaticMarkup(<PatientPapers data={{ ...data, papers: [] }} fallbackReference="TC-X" />)).toBe('');
  });
  it('the page asks the server for them', () => {
    expect(RPC.papers).toBe('app_teleconsult_patient_papers');
    expect(read('src/domains/teleconsult/public/VisitApp.tsx')).toContain('api.papers(token, pin)');
  });
});

describe('the wording (DRAFT)', () => {
  it('is marked DRAFT and never names a company or AI', () => {
    expect(PAPERS_CONTENT_STATUS).toMatch(/DRAFT/);
    for (const t of [PAPERS_PATIENT_NOTE, PRESCRIPTION_PATIENT_NOTE, INVITE_CLINICIAN_TEXT, read('src/domains/teleconsult/public/PatientPapers.tsx')])
      expect(t).not.toMatch(/claude|anthropic|deepgram|livekit|\bAI\b|openai/i);
  });
  it('tells the patient a pharmacy or lab may check with the clinic', () => {
    expect(PAPERS_PATIENT_NOTE).toMatch(/may call the clinic to confirm/);
  });
  it('a paper as text for the history', () => {
    expect(paperText({ title: 'Prescription', date: '24 Dec 2026', items: [{ name: 'A', detail: 'd', plain: 'p' }], note: 'n' }))
      .toBe('Prescription (24 Dec 2026)\n- A: d (p)\nn');
  });
  it("the clinician's refusals in words", () => {
    expect(papersRefusal({ error: 'not_signed' })).toMatch(/Sign the note first/);
    expect(papersRefusal({ error: 'too_many' })).toMatch(/At most 20/);
  });
});
