/**
 * The public visit-log page (/home-care-visit) must never load the EMR:
 * walks its runtime import graph from visits/public/boot.tsx. And the
 * migration keeps the promises the code relies on.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

const ROOT = process.cwd();
const rel = (p: string) => relative(ROOT, p).replace(/\\/g, '/');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return spec.startsWith('@/') ? resolveLocal(join(ROOT, 'src', 'x.ts'), `./${spec.slice(2)}`) : null;
  const base = resolve(dirname(from), spec);
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

/** Runtime imports only: `import type` / `export type` are erased by the compiler. */
function specifiers(code: string): string[] {
  const c = strip(code);
  const out: string[] = [];
  for (const m of c.matchAll(/\b(import|export)\s+(type\s)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g)) if (!m[2]) out.push(m[3]);
  for (const m of c.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) out.push(m[1]);
  for (const m of c.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) out.push(m[1]);
  return out;
}

function walk(entry: string) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const stack = [join(ROOT, entry)];
  while (stack.length) {
    const file = stack.pop()!;
    if (files.has(file)) continue;
    files.add(file);
    if (!/\.(t|j)sx?$/.test(file)) continue;
    for (const spec of specifiers(readFileSync(file, 'utf8'))) {
      const local = resolveLocal(file, spec);
      if (local) stack.push(local);
      else if (!spec.startsWith('.')) packages.add(spec);
    }
  }
  return { files: [...files].map(rel).sort(), packages: [...packages].sort() };
}

const graph = walk('src/domains/home-care/visits/public/boot.tsx');

describe('the public visit-log page does not reach the EMR', () => {
  it('finds the page modules (the walker works)', () => {
    for (const f of ['src/domains/home-care/visits/public/VisitLogApp.tsx', 'src/domains/home-care/visits/public/api.ts', 'src/domains/home-care/visits/public/draft.ts', 'src/domains/surgery/preop/components/SignaturePad.tsx']) {
      expect(graph.files, f).toContain(f);
    }
  });

  it.each([
    [/^src\/database\//, 'the EMR database'],
    [/^src\/services\//, 'any EMR service (cloud sync, Supabase client, AI proxy)'],
    [/^src\/contexts\//, 'the EMR auth'],
    [/^src\/bootEmr/, 'the EMR start-up'],
    [/^src\/App\.tsx$/, 'the EMR app'],
    [/^src\/domains\/home-care\/(homeCareService|model|documents|prefill|pdf|settings)\.ts$/, 'the coordinator side'],
    [/^src\/domains\/home-care\/(pages|components|reports)\//, 'the coordinator screens and reports'],
    [/^src\/domains\/home-care\/visits\/(components\/|visitService|visitDocument|dutyMessages)/, 'the coordinator side of visits'],
  ] as const)('never imports %s (%s)', (pattern, what) => {
    expect(graph.files.filter(f => pattern.test(f)), `${what} is reachable from the visit page`).toEqual([]);
  });

  it('uses no supabase-js and no Dexie', () => {
    expect(graph.packages.filter(p => /supabase|dexie/.test(p))).toEqual([]);
  });

  it('calls only its four anonymous RPCs', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(c, f).not.toMatch(/createClient\(|['"`]\/api\//);
      expect(c, f).not.toMatch(/rest\/v1\/(?!rpc\/)/);
      expect(c, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
      expect(c, f).not.toMatch(/sessionStorage/);
      // Photos wait in IndexedDB (too big for localStorage), only through the photo store.
      if (!f.endsWith('visits/public/photoStore.ts')) expect(c, f).not.toMatch(/indexedDB/);
    }
    for (const f of ['src/domains/home-care/visits/public/photoStore.ts', 'src/domains/home-care/visits/public/photoQueue.ts', 'src/domains/home-care/visits/public/compress.ts', 'src/domains/home-care/visits/photoRules.ts']) {
      expect(graph.files, f).toContain(f);
    }
    const api = strip(readFileSync(join(ROOT, 'src/domains/home-care/visits/public/api.ts'), 'utf8'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_home_care_member_photo', 'app_home_care_visit_link_status', 'app_home_care_visit_open', 'app_home_care_visit_photo_add', 'app_home_care_visit_submit']);
    expect(api).toMatch(/credentials: 'omit'/);
  });

  it('writes storage only through the draft helper, never the PIN or the signature', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      const sets = [...c.matchAll(/setItem\(([^)]*)\)/g)];
      if (f.endsWith('visits/public/draft.ts')) expect(sets).toHaveLength(1);
      // The family page (same start-up): its unsent entries and the name of whoever ticks.
      else if (f.endsWith('family/public/api.ts')) expect(sets).toHaveLength(2);
      // The lab page (same start-up, 19 Dec 2026): the same two.
      else if (f.endsWith('labs/public/api.ts')) expect(sets).toHaveLength(2);
      else expect(sets, f).toEqual([]);
      for (const m of sets) expect(m[1]).not.toMatch(/pin|sig/i);
    }
  });
});

describe('the visits migration', () => {
  const sql = readFileSync(join(ROOT, 'supabase/migrations/20261206140000_home_care_visits.sql'), 'utf8');
  const fn = (name: string) => {
    const i = sql.indexOf(`FUNCTION public.${name}(`);
    expect(i, name).toBeGreaterThan(-1);
    return sql.slice(i, sql.indexOf('$$;', i));
  };

  it('creates the five tables idempotently', () => {
    for (const t of ['home_care_visit_links', 'home_care_visit_link_log', 'home_care_visits', 'home_care_duty_events', 'home_care_reports']) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t} \\(`));
    }
  });

  it('gives anon only the three visit RPCs, each SECURITY DEFINER', () => {
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_visit_link_status', 'app_home_care_visit_open', 'app_home_care_visit_submit']);
    for (const f of anon) expect(fn(f)).toMatch(/SECURITY DEFINER/);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+ TO anon/i);
  });

  it('takes many visits per link, idempotently, at most 20 a day', () => {
    expect(sql).toMatch(/UNIQUE \(link_id, client_visit_id\)/);
    expect(fn('app_home_care_visit_submit')).toMatch(/c_max_per_day CONSTANT INTEGER := 20;/);
    expect(fn('app_home_care_visit_submit')).toMatch(/'already'/);
  });

  it('never lets anyone delete links, visits, duty events or reports', () => {
    for (const t of ['home_care_visit_links', 'home_care_visits', 'home_care_duty_events', 'home_care_reports', 'home_care_visit_link_log']) {
      expect(sql).toMatch(new RegExp(`ON public\\.${t} AS RESTRICTIVE FOR DELETE`));
    }
    expect(sql).toMatch(/ON public\.home_care_visits AS RESTRICTIVE FOR INSERT/);
  });

  it('clamps a link to 120 days and flags beyond 300 m', () => {
    expect(sql).toMatch(/interval '120 days'/);
    expect(sql).toMatch(/d - acc > 300/);
    expect(sql).toMatch(/c_max_consecutive CONSTANT INTEGER := 5;/);
    expect(sql).toMatch(/c_max_total CONSTANT INTEGER := 15;/);
  });

  it('keeps a sent report unchanged', () => {
    expect(fn('app_home_care_reports_guard')).toMatch(/OLD\.sent_at IS NOT NULL THEN\s+RETURN OLD;/);
  });
});
