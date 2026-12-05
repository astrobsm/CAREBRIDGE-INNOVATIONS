/**
 * The public home-care link page must never load the EMR (walks its
 * runtime import graph from boot.tsx; type-only imports are erased at build
 * and skipped), and the migration keeps the promises the code relies on.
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

const graph = walk('src/domains/home-care/public/boot.tsx');

describe('the public home-care link does not reach the EMR', () => {
  it('finds the link modules (the walker works)', () => {
    for (const f of ['src/domains/home-care/public/HomeCareLinkApp.tsx', 'src/domains/home-care/public/api.ts', 'src/domains/home-care/validate.ts', 'src/domains/surgery/preop/components/SignaturePad.tsx']) {
      expect(graph.files, f).toContain(f);
    }
  });

  it.each([
    [/^src\/database\//, 'the EMR database'],
    [/^src\/services\//, 'any EMR service (cloud sync, Supabase client)'],
    [/^src\/contexts\//, 'the EMR auth'],
    [/^src\/bootEmr/, 'the EMR start-up'],
    [/^src\/App\.tsx$/, 'the EMR app'],
    [/^src\/domains\/home-care\/(homeCareService|model|documents|prefill|pdf|settings)\.ts$/, 'the coordinator side'],
    [/^src\/domains\/home-care\/(pages|components)\//, 'the coordinator screens'],
  ] as const)('never imports %s (%s)', (pattern, what) => {
    expect(graph.files.filter(f => pattern.test(f)), `${what} is reachable from the public link`).toEqual([]);
  });

  it('uses no supabase-js and no Dexie', () => {
    expect(graph.packages.filter(p => /supabase|dexie/.test(p))).toEqual([]);
  });

  it('calls only its three anonymous RPCs', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(c, f).not.toMatch(/createClient\(|['"`]\/api\//);
      expect(c, f).not.toMatch(/rest\/v1\/(?!rpc\/)/);
      expect(c, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
      expect(c, f).not.toMatch(/localStorage|indexedDB/);
    }
    const api = strip(readFileSync(join(ROOT, 'src/domains/home-care/public/api.ts'), 'utf8'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_home_care_link_open', 'app_home_care_link_status', 'app_home_care_link_submit']);
    expect(api).toMatch(/credentials: 'omit'/);
  });

  it('never keeps the PIN or the signature in storage', () => {
    const app = strip(readFileSync(join(ROOT, 'src/domains/home-care/public/HomeCareLinkApp.tsx'), 'utf8'));
    for (const m of app.matchAll(/setItem\(([^)]*)\)/g)) expect(m[1]).not.toMatch(/pin|sig/i);
  });
});

describe('the migration', () => {
  const sql = readFileSync(join(ROOT, 'supabase/migrations/20261205120000_home_care.sql'), 'utf8');
  const fn = (name: string) => {
    const i = sql.indexOf(`FUNCTION public.${name}(`);
    expect(i, name).toBeGreaterThan(-1);
    return sql.slice(i, sql.indexOf('$$;', i));
  };

  it('creates the four tables idempotently', () => {
    for (const t of ['home_care_enrolments', 'home_care_shares', 'home_care_share_access_log', 'home_care_submissions']) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t}\\b`));
    }
  });

  it('gives anon only the three link RPCs', () => {
    for (const f of ['app_home_care_link_status', 'app_home_care_link_open', 'app_home_care_link_submit']) {
      expect(sql).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${f}\\([^)]*\\) TO anon`));
      expect(fn(f)).toMatch(/SECURITY DEFINER/);
    }
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+ TO anon/i);
  });

  it('never lets anyone delete a share, a submission or an enrolment', () => {
    for (const t of ['home_care_enrolments', 'home_care_shares', 'home_care_submissions']) {
      expect(sql).toMatch(new RegExp(`ON public\\.${t}[\\s\\S]{0,80}AS RESTRICTIVE[\\s\\S]{0,40}FOR DELETE`));
    }
  });

  it('checks who signs for a child on the server too', () => {
    expect(sql).toMatch(/child signer/);
    expect(sql).toMatch(/parental responsibility/);
    expect(sql).toMatch(/capacity question/);
  });

  it('refuses activation without the signature and the up-front payment', () => {
    const guard = fn('app_home_care_enrolments_guard');
    expect(guard).toMatch(/'active'/);
    expect(guard).toMatch(/required_upfront/);
    expect(guard).toMatch(/home_care_submissions/);
  });

  it('locks a link for 15 minutes after 5 wrong PINs and revokes it after 15', () => {
    expect(sql).toMatch(/15 minutes/);
    expect(sql).toMatch(/c_max_consecutive CONSTANT INTEGER := 5;/);
    expect(sql).toMatch(/c_max_total CONSTANT INTEGER := 15;/);
  });
});
