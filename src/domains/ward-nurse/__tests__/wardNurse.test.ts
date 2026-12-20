/**
 * Nurse links for admitted patients: the phone's rules match the server's,
 * today's dose times, the trend points, the public page never loads the EMR,
 * and the migration keeps its promises. Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { doseLines, entryProblem, isAnaphylaxisSign, screenOf, vitalOk, allergyText, isFinalRefusal } from '../wardNurseLogic';
import { NURSE_FLUID_IN, NURSE_FLUID_OUT, NURSE_INFECTION_SIGNS, NURSE_VITAL_FIELDS } from '../wardNurseTypes';
import { isPublicNurseLinkPath, nurseLinkTokenFromPath, nurseLinkUrl } from '../route';
import { fluidSeries, vitalSeries } from '../public/trendData';
import { clampDays, explainNurseError, nurseLinkMessage, nurseLinkState } from '../wardNurseService';
import { UNIVERSAL_SCREEN } from '../../medications/reactionTables';
import { toProgressEntries } from '../../wounds/services/woundAnalytics';
import type { WoundAssessment } from '../../wounds/monitorTypes';

const ROOT = process.cwd();
const SQL = readFileSync(join(ROOT, 'supabase/migrations/20261231120000_ward_nurse_links.sql'), 'utf8');
const now = new Date();
const iso = (d = now) => d.toISOString();
const entry = (kind: string, details: unknown, over: Record<string, unknown> = {}) =>
  ({ v: 1, kind, clientEntryId: 'e-12345678', patientId: 'p-test', doneAt: iso(), deviceSubmittedAt: iso(), details, ...over });
const full = { temp: 37.2, pulse: 88, rr: 18, sbp: 124, dbp: 78, spo2: 97 };

describe('entry rules (same as app_ward_nurse_problem)', () => {
  it('vital signs: a full set within range', () => {
    expect(entryProblem(entry('vitals', full))).toBeNull();
    expect(entryProblem(entry('vitals', { ...full, pain: 3, glucose: 5.4 }))).toBeNull();
    expect(entryProblem(entry('vitals', { pulse: 80 }))).toBe('vitals');
    expect(entryProblem(entry('vitals', { ...full, temp: 50 }))).toBe('vitals');
    expect(entryProblem(entry('vitals', { ...full, temp: 37.25 }))).toBe('vitals');
    expect(entryProblem(entry('vitals', { ...full, pulse: '88' }))).toBe('vitals');
    expect(entryProblem(entry('vitals', { ...full, sbp: 70, dbp: 80 }))).toBe('vitals');
    expect(entryProblem(entry('vitals', { ...full, map: 90 }))).toBe('vitals');
  });
  it('times: ISO only, not in the future', () => {
    expect(entryProblem(entry('vitals', full, { doneAt: 'yesterday' }))).toBe('time');
    expect(entryProblem(entry('vitals', full, { doneAt: new Date(now.getTime() + 3600e3).toISOString() }))).toBe('time');
    expect(entryProblem({ ...entry('vitals', full), extra: 1 })).toBe('unknown field');
  });
  it('fluids', () => {
    expect(entryProblem(entry('fluid', { io: 'out', category: 'urine', ml: 350, route: 'catheter' }))).toBeNull();
    expect(entryProblem(entry('fluid', { io: 'in', category: 'iv_fluid', ml: 1000, fluidType: 'Normal saline' }))).toBeNull();
    expect(entryProblem(entry('fluid', { io: 'out', category: 'drain', ml: 40 }))).toBe('fluid');
    expect(entryProblem(entry('fluid', { io: 'out', category: 'drain', ml: 40, site: 'Left chest drain' }))).toBeNull();
    expect(entryProblem(entry('fluid', { io: 'in', category: 'urine', ml: 100 }))).toBe('fluid');
    expect(entryProblem(entry('fluid', { io: 'in', category: 'oral', ml: 100, estimated: true }))).toBe('fluid');
    expect(entryProblem(entry('fluid', { io: 'out', category: 'urine', ml: 6000 }))).toBe('fluid');
  });
  it('doses: the reaction questions before every dose given', () => {
    const none = { positives: [], none: true };
    expect(entryProblem(entry('dose', { rowId: 'r1', scheduledTime: '12:00', status: 'given', screen: none }))).toBeNull();
    expect(entryProblem(entry('dose', { rowId: 'r1', status: 'given' }))).toBe('screen');
    expect(entryProblem(entry('dose', { rowId: 'r1', status: 'given', screen: { positives: ['Itching'], none: false } }))).toBe('reaction');
    expect(entryProblem(entry('dose', { rowId: 'r1', status: 'given', screen: { positives: ['Itching'], none: true } }))).toBe('screen');
    expect(entryProblem(entry('dose', { rowId: 'r1', status: 'withheld' }))).toBe('dose reason');
    expect(entryProblem(entry('dose', { rowId: 'r1', status: 'refused', reason: 'Asleep' }))).toBeNull();
    expect(entryProblem(entry('dose', { rowId: 'r1', status: 'self_administered', reason: 'xxx' }))).toBe('dose');
  });
  it('wounds', () => {
    expect(entryProblem(entry('wound', { woundId: 'w1', dressing: 'Foam', exudate: 'light', infectionSigns: ['Malodour'], pain: 2 }))).toBeNull();
    expect(entryProblem(entry('wound', { woundId: 'w1', dressing: 'Foam', infectionSigns: ['Bad'] }))).toBe('wound');
    expect(entryProblem(entry('wound', { woundId: 'w1' }))).toBe('wound');
  });
  it('the SQL holds the same ranges, categories and signs', () => {
    for (const [k, f] of Object.entries(NURSE_VITAL_FIELDS)) expect(SQL, k).toMatch(new RegExp(`WHEN '${k}'\\s+THEN v_n BETWEEN ${f.min} AND ${f.max} `));
    expect(SQL).toContain(`ARRAY[${NURSE_FLUID_IN.map(c => `'${c}'`).join(', ')}]`);
    expect(SQL).toContain(`ARRAY[${NURSE_FLUID_OUT.map(c => `'${c}'`).join(', ')}]`);
    expect(SQL).toContain(`ARRAY[${NURSE_INFECTION_SIGNS.map(c => `'${c}'`).join(', ')}]`);
  });
  it('anaphylaxis signs are the swelling and breathing questions', () => {
    expect(UNIVERSAL_SCREEN.filter(isAnaphylaxisSign)).toEqual(['Swelling of the face, lips or tongue', 'Difficulty breathing or wheeze']);
    expect(screenOf([], true)).toEqual({ positives: [], none: true });
    expect(screenOf([], false)).toBeNull();
    expect(vitalOk('temp', 36.8)).toBe(true);
  });
});

describe("today's dose times", () => {
  const at = (hhmm: string) => new Date(`2026-12-20T${hhmm}:00+01:00`);
  const rows = [
    { id: 'r1', medicationName: 'Paracetamol', scheduledTimes: ['06:00', '12:00', '18:00'] },
    { id: 'r2', medicationName: 'Ceftriaxone', scheduledTimes: ['08:00'], heldAt: '2026-12-20T07:00:00Z' },
    { id: 'r3', medicationName: 'Morphine', frequency: 'PRN', scheduledTimes: [] },
    { id: 'r4', medicationName: 'Metronidazole', scheduledTimes: ['08:00'], endDate: '2026-12-19T00:00:00Z' },
  ];
  const doses = [{ id: 'd1', scheduledMedicationId: 'r1', scheduledTime: '06:00', status: 'given', administeredByName: 'Staff' }];
  it('recorded, due, overdue, later, held, stopped, PRN', () => {
    const l = doseLines(rows, doses, at('12:20'));
    expect(l[0].slots.map(s => s.state)).toEqual(['recorded', 'due', 'later']);
    expect(l[1].slots[0].state).toBe('held');
    expect(l[2].prn).toBe(true);
    expect(l[3].slots[0].state).toBe('stopped');
    expect(doseLines(rows, doses, at('13:30'))[0].slots[1].state).toBe('overdue');
  });
});

describe('trend points', () => {
  it('vitals oldest first, missing readings skipped', () => {
    const s = vitalSeries([{ at: '2026-12-20T10:00:00Z', pulse: 90 }, { at: '2026-12-20T06:00:00Z', pulse: 80 }, { at: '2026-12-20T08:00:00Z' }], 'pulse');
    expect(s.map(p => p.v)).toEqual([80, 90]);
  });
  it('fluids: running in, out and balance', () => {
    const from = Date.parse('2026-12-20T00:00:00Z');
    const s = fluidSeries([
      { at: '2026-12-20T04:00:00Z', direction: 'out', category: 'urine', ml: 300 },
      { at: '2026-12-20T02:00:00Z', direction: 'in', category: 'iv_fluid', ml: 1000 },
      { at: '2026-12-19T20:00:00Z', direction: 'in', category: 'oral', ml: 500 },
    ], from);
    expect(s.in.map(p => p.v)).toEqual([0, 1000]);
    expect(s.out.map(p => p.v)).toEqual([0, 300]);
    expect(s.balance.map(p => p.v)).toEqual([0, 1000, 700]);
  });
  it('a dressing without measurement is not a 0 cm² point on the wound trend', () => {
    const a = (id: string, area?: number) => ({ id, woundId: 'w', patientId: 'p', assessedAt: `2026-12-1${id}T08:00:00Z`, ...(area != null ? { areaCm2: area } : {}) }) as unknown as WoundAssessment;
    expect(toProgressEntries([a('1', 12), a('2'), a('3', 10)]).map(e => e.area)).toEqual([12, 10]);
  });
});

describe('route and staff helpers', () => {
  it('route', () => {
    const t = 'a'.repeat(43);
    expect(isPublicNurseLinkPath(`/nurse-link/${t}`)).toBe(true);
    expect(isPublicNurseLinkPath('/nurse-linkx')).toBe(false);
    expect(nurseLinkTokenFromPath(`/nurse-link/${t}`)).toBe(t);
    expect(nurseLinkTokenFromPath('/nurse-link/short')).toBeNull();
    expect(nurseLinkUrl('https://x.test/', t)).toBe(`https://x.test/nurse-link/${t}`);
  });
  it('days clamped, states, messages, errors', () => {
    expect(clampDays(90)).toBe(30);
    expect(clampDays(0)).toBe(1);
    expect(clampDays(undefined)).toBe(14);
    expect(nurseLinkState({ revoked_at: 'x', revoked_reason: 'pin_failures', expires_at: iso(), locked_until: null })).toBe('blocked');
    expect(nurseLinkState({ revoked_at: null, revoked_reason: null, expires_at: new Date(now.getTime() + 1e6).toISOString(), locked_until: null })).toBe('active');
    const m = nurseLinkMessage({ nurseName: 'Nurse Test', link: 'https://x.test/nurse-link/abc', expiresAt: now });
    expect(m).toContain('https://x.test/nurse-link/abc');
    expect(m).not.toMatch(/PIN is/);
    expect(explainNurseError({ message: 'ward_nurse_not_admitted: x' }).message).toMatch(/admitted now/);
    expect(explainNurseError({ code: 'PGRST205', message: 'x' }).kind).toBe('not_installed');
    expect(allergyText(['Penicillin', 'none', { name: 'Latex' }, 'Penicillin'])).toBe('Penicillin, Latex');
    expect(isFinalRefusal('bad_payload') && !isFinalRefusal('locked')).toBe(true);
  });
});

// ── The public page never loads the EMR ─────────────────────────────────────

const rel = (p: string) => relative(ROOT, p).replace(/\\/g, '/');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}
function specifiers(code: string): string[] {
  const c = strip(code);
  const out: string[] = [];
  for (const m of c.matchAll(/\b(import|export)\s+(type\s)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g)) if (!m[2]) out.push(m[3]);
  for (const m of c.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of c.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}
function walk(entry: string) {
  const files = new Set<string>(); const packages = new Set<string>(); const stack = [join(ROOT, entry)];
  while (stack.length) {
    const file = stack.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(t|j)sx?$/.test(file)) continue;
    for (const spec of specifiers(readFileSync(file, 'utf8'))) {
      const local = resolveLocal(file, spec);
      if (local) stack.push(local); else if (!spec.startsWith('.')) packages.add(spec);
    }
  }
  return { files: [...files].map(rel).sort(), packages: [...packages].sort() };
}

describe('the public nurse page does not reach the EMR', () => {
  const graph = walk('src/domains/ward-nurse/public/boot.tsx');
  it('finds its modules', () => {
    for (const f of ['src/domains/ward-nurse/public/NurseApp.tsx', 'src/domains/ward-nurse/public/api.ts', 'src/domains/ward-nurse/public/TrendCharts.tsx', 'src/domains/medications/reactionTables.ts']) expect(graph.files).toContain(f);
  });
  it.each([
    [/^src\/database\//, 'the EMR database'], [/^src\/services\//, 'any EMR service'], [/^src\/contexts\//, 'the EMR auth'],
    [/^src\/bootEmr/, 'the EMR start-up'], [/^src\/App\.tsx$/, 'the EMR app'], [/wardNurseService|components\/NurseLinksSheet/, 'the staff side'],
  ] as const)('never imports %s (%s)', (pattern, what) => {
    expect(graph.files.filter(f => pattern.test(f)), what).toEqual([]);
  });
  it('no supabase-js, no Dexie, no chart library; only its four RPCs; storage only for the queue', () => {
    expect(graph.packages.filter(p => /supabase|dexie|recharts/.test(p))).toEqual([]);
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(c, f).not.toMatch(/createClient\(|rest\/v1\/(?!rpc\/)|dangerouslySetInnerHTML|innerHTML|sessionStorage|indexedDB/);
      const sets = [...c.matchAll(/setItem\(([^)]*)\)/g)];
      if (f.endsWith('ward-nurse/public/api.ts')) expect(sets).toHaveLength(1); else expect(sets, f).toEqual([]);
      for (const m of sets) expect(m[1]).not.toMatch(/pin/i);
    }
    const api = strip(readFileSync(join(ROOT, 'src/domains/ward-nurse/public/api.ts'), 'utf8'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_ward_nurse_entry', 'app_ward_nurse_link_status', 'app_ward_nurse_open', 'app_ward_nurse_photo']);
    expect(api).toMatch(/credentials: 'omit'/);
  });
  it('is served no-store and not indexed', () => {
    const v = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }> };
    const h = v.headers.find(x => x.source === '/nurse-link/(.*)');
    expect(h?.headers).toEqual(expect.arrayContaining([{ key: 'Cache-Control', value: 'no-store' }, { key: 'Referrer-Policy', value: 'no-referrer' }]));
  });
});

describe('the migration', () => {
  it('anon gets the four functions and no table', () => {
    for (const t of ['ward_nurse_links', 'ward_nurse_link_patients', 'ward_nurse_link_log', 'ward_nurse_entries']) {
      expect(SQL).toContain(`REVOKE ALL ON public.${t} FROM PUBLIC, anon, authenticated;`);
    }
    const anon = [...SQL.matchAll(/GRANT EXECUTE ON FUNCTION public\.(\w+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_ward_nurse_entry', 'app_ward_nurse_link_status', 'app_ward_nurse_open', 'app_ward_nurse_photo']);
  });
  it('the hashes are never readable from the API', () => {
    const sel = /GRANT SELECT \(([^)]*)\)\s*ON public\.ward_nurse_links TO authenticated/.exec(SQL)?.[1] ?? '';
    expect(sel).toContain('nurse_name');
    expect(sel).not.toMatch(/token_hash|pin_hash|pin_salt/);
  });
  it('dressings leave the area out, and only active admissions count', () => {
    const ins = /INSERT INTO public\.wound_assessments \(([^)]*)\)/.exec(SQL)?.[1] ?? '';
    expect(ins).toContain('dressing_type');
    expect(ins).not.toContain('area_cm2');
    expect(SQL).toContain("a.status = 'active'");
  });
  it('the staged copy is the migration', () => {
    const staged = join(ROOT, '../stage5-inputs/run-in-supabase-ward-nurse-links.sql');
    // Line endings differ by checkout (CRLF here, LF in the staged copy); the text must not.
    if (existsSync(staged)) expect(readFileSync(staged, 'utf8').replace(/\r\n/g, '\n')).toBe(SQL.replace(/\r\n/g, '\n'));
  });
});
