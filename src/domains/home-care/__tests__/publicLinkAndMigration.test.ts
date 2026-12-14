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

  it('calls only its four anonymous RPCs', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(c, f).not.toMatch(/createClient\(|['"`]\/api\//);
      expect(c, f).not.toMatch(/rest\/v1\/(?!rpc\/)/);
      expect(c, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
      expect(c, f).not.toMatch(/localStorage|indexedDB/);
    }
    for (const f of ['src/domains/home-care/public/WeeklyUpdates.tsx', 'src/domains/home-care/public/updateViews.ts']) expect(graph.files, f).toContain(f);
    const api = strip(readFileSync(join(ROOT, 'src/domains/home-care/public/api.ts'), 'utf8'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_home_care_link_open', 'app_home_care_link_payment', 'app_home_care_link_reports', 'app_home_care_link_status', 'app_home_care_link_submit', 'app_home_care_member_photo']);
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

// ── The two OPEN forms: /home-care-apply and /home-care-join ────────────────

const intake = walk('src/domains/home-care/public/intakeBoot.tsx');

describe('the open home-care forms do not reach the EMR', () => {
  it('finds the form modules (the walker works)', () => {
    for (const f of ['src/domains/home-care/public/ApplyApp.tsx', 'src/domains/home-care/public/JoinApp.tsx', 'src/domains/home-care/public/intakeApi.ts', 'src/domains/home-care/intake.ts', 'src/domains/surgery/preop/components/SignaturePad.tsx']) {
      expect(intake.files, f).toContain(f);
    }
  });

  it.each([
    [/^src\/database\//, 'the EMR database'],
    [/^src\/services\//, 'any EMR service (cloud sync, Supabase client)'],
    [/^src\/contexts\//, 'the EMR auth'],
    [/^src\/bootEmr/, 'the EMR start-up'],
    [/^src\/App\.tsx$/, 'the EMR app'],
    [/^src\/domains\/home-care\/(homeCareService|intakeService|intakeMapping|model|documents|prefill|pdf|settings|lifecycle)\.ts$/, 'the coordinator side'],
    [/^src\/domains\/home-care\/(pages|components)\//, 'the coordinator screens'],
    [/^src\/domains\/home-care\/public\/(HomeCareLinkApp|api)\./, 'the PIN link page'],
    [/^src\/domains\/patients\//, 'patient registration'],
  ] as const)('never imports %s (%s)', (pattern, what) => {
    expect(intake.files.filter(f => pattern.test(f)), `${what} is reachable from the open forms`).toEqual([]);
  });

  it('uses no supabase-js and no Dexie', () => {
    expect(intake.packages.filter(p => /supabase|dexie/.test(p))).toEqual([]);
  });

  it('calls only its four anonymous RPCs, without cookies, and keeps nothing in localStorage', () => {
    for (const f of intake.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(readFileSync(join(ROOT, f), 'utf8'));
      expect(c, f).not.toMatch(/createClient\(|['"`]\/api\//);
      expect(c, f).not.toMatch(/rest\/v1\/(?!rpc\/)/);
      expect(c, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
      expect(c, f).not.toMatch(/localStorage|indexedDB/);
    }
    const api = strip(readFileSync(join(ROOT, 'src/domains/home-care/public/intakeApi.ts'), 'utf8'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_home_care_apply_fee', 'app_home_care_apply_submit', 'app_home_care_join_submit', 'app_home_care_public_info']);
    expect(api).toMatch(/credentials: 'omit'/);
  });

  it('never keeps the signature in the saved draft', () => {
    for (const f of ['ApplyApp.tsx', 'JoinApp.tsx', 'intakeUi.tsx']) {
      const c = strip(readFileSync(join(ROOT, 'src/domains/home-care/public', f), 'utf8'));
      for (const m of c.matchAll(/setItem\(([^)]*)\)/g)) expect(m[1], f).not.toMatch(/sig|png/i);
    }
  });

  it('main.tsx starts them before the EMR, from the import-free route module', () => {
    const main = strip(readFileSync(join(ROOT, 'src/main.tsx'), 'utf8'));
    expect(main).toMatch(/else if \(isPublicHomeCareIntakePath\(window\.location\.pathname\)\) \{\s*void import\('\.\/domains\/home-care\/public\/intakeBoot'\);/);
    expect(main.indexOf('isPublicHomeCareIntakePath(window')).toBeLessThan(main.indexOf("import('./bootEmr')"));
  });

  it('App.tsx serves them outside the login guard, lazily', () => {
    const app = readFileSync(join(ROOT, 'src/App.tsx'), 'utf8');
    const guard = app.indexOf('<Route element={isAuthenticated ? <AgreementGuard><MainLayout />');
    for (const path of ['/home-care-apply/*', '/home-care-join/*']) {
      const i = app.indexOf(`<Route path="${path}"`);
      expect(i, path).toBeGreaterThan(0);
      expect(i, path).toBeLessThan(guard);
    }
    expect(app).not.toMatch(/^import .*home-care\/public/m);
  });

  it('Vercel sends them with no-store, noindex, no-referrer and no framing', () => {
    const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    for (const path of ['/home-care-apply', '/home-care-join']) {
      const block = vercel.headers.find(h => h.source.startsWith(path));
      expect(block, path).toBeDefined();
      const h = Object.fromEntries(block!.headers.map(x => [x.key, x.value]));
      expect(h).toMatchObject({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    }
  });
});

describe('the applications migration', () => {
  const file = 'supabase/migrations/20261206100000_home_care_applications.sql';
  const sql = readFileSync(join(ROOT, file), 'utf8');
  const fn = (name: string) => {
    const i = sql.indexOf(`FUNCTION public.${name}(`);
    expect(i, name).toBeGreaterThan(-1);
    return sql.slice(i, sql.indexOf('$$;', i));
  };
  const sqlList = (body: string, name: string) => {
    const m = body.match(new RegExp(`${name} CONSTANT TEXT\\[\\] := ARRAY\\[([^\\]]*)\\]`));
    expect(m, name).not.toBeNull();
    return [...m![1].matchAll(/'([a-z_]+)'/g)].map(x => x[1]).sort();
  };

  it('is the file the service names in its "not installed" message', () => {
    expect(readFileSync(join(ROOT, 'src/domains/home-care/intakeService.ts'), 'utf8')).toContain(file);
  });

  it('creates the tables idempotently and adds the assessment to enrolments', () => {
    for (const t of ['home_care_public_config', 'home_care_applications', 'home_care_team_profiles', 'home_care_intake_log']) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t}\\b`));
    }
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS assessment JSONB/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS application_id TEXT/);
  });

  it('gives anon only the three SECURITY DEFINER RPCs and no table', () => {
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_apply_submit', 'app_home_care_join_submit', 'app_home_care_public_info']);
    for (const f of anon) expect(fn(f)).toMatch(/SECURITY DEFINER/);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+[^;]* TO [^;]*anon/i);
  });

  it('never lets anyone insert or delete an application or a profile directly', () => {
    for (const t of ['home_care_applications', 'home_care_team_profiles']) {
      expect(sql).toMatch(new RegExp(`ON public\\.${t} AS RESTRICTIVE FOR DELETE`));
      expect(sql).toMatch(new RegExp(`ON public\\.${t} AS RESTRICTIVE FOR INSERT`));
    }
  });

  it('rate-limits by IP and overall, and fakes success for bots', () => {
    const gate = fn('app_home_care_intake_gate');
    expect(gate).toMatch(/c_ip_per_hour CONSTANT INTEGER := 3;/);
    expect(gate).toMatch(/c_ip_per_day CONSTANT INTEGER := 10;/);
    expect(gate).toMatch(/c_global_apply_per_day CONSTANT INTEGER := 200;/);
    expect(gate).toMatch(/pg_advisory_xact_lock/);
    for (const f of ['app_home_care_apply_submit', 'app_home_care_join_submit']) {
      expect(fn(f)).toMatch(/website/);
      expect(fn(f)).toMatch(/c_min_fill_seconds CONSTANT INTEGER := 5;/);
    }
  });

  it('checks the same ids as the forms, requires the meds / lab tick, and never asks about HIV', async () => {
    const { APPLY_CONDITIONS, APPLY_CONSENTS, CARE_NEEDS, COMPETENCIES, JOIN_CONSENTS } = await import('../intake');
    const { TEAM_ROLES } = await import('../types');
    const apply = fn('app_home_care_apply_problem');
    const join = fn('app_home_care_join_problem');
    expect(sqlList(apply, 'care_needs')).toEqual(CARE_NEEDS.map(x => x.id).sort());
    expect(sqlList(apply, 'conditions')).toEqual(APPLY_CONDITIONS.map(x => x.id).sort());
    expect(sqlList(apply, 'consents')).toEqual(APPLY_CONSENTS.map(x => x.id).sort());
    expect(sqlList(join, 'competencies')).toEqual(COMPETENCIES.map(x => x.id).sort());
    expect(sqlList(join, 'consents')).toEqual(JOIN_CONSENTS.map(x => x.id).sort());
    expect(sqlList(join, 'roles')).toEqual([...TEAM_ROLES].sort());
    expect(apply).toMatch(/v_required := ARRAY\['data_processing', 'contact', 'accurate', 'meds_lab_excluded', 'not_emergency'\]/);
    expect(apply).toMatch(/child applicant/);
    expect(apply.toLowerCase()).not.toMatch(/'hiv'/);
  });

  it('re-checks the signature and the signer\'s name on the server', () => {
    const common = fn('app_home_care_intake_common_problem');
    expect(common).toMatch(/c_sig_min CONSTANT INTEGER := 200;/);
    expect(common).toMatch(/signer name/);
    expect(common).toMatch(/c_total_max CONSTANT INTEGER := 250000;/);
  });

  it('classifies the new tables for hospital scoping', () => {
    const scoping = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');
    for (const t of ['home_care_applications', 'home_care_team_profiles', 'home_care_intake_log', 'home_care_public_config']) {
      expect(scoping, t).toContain(`'${t}'`);
      expect(sql, t).toContain(`'${t}'`);
    }
  });
});
