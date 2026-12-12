/**
 * The public website must never load the EMR: no device database, no cloud
 * sync, no Supabase client or supabase-js, no EMR auth, no demo data. Walks
 * its import graph (static and dynamic, through every shared module) from its
 * start-up and fails if any of them is reachable.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';

const ROOT = process.cwd();
const rel = (p: string) => relative(ROOT, p).replace(/\\/g, '/');
const ALIASES: Record<string, string> = {
  '@/': 'src/', '@components/': 'src/components/', '@domains/': 'src/domains/', '@database/': 'src/database/',
  '@services/': 'src/services/', '@hooks/': 'src/hooks/', '@utils/': 'src/utils/', '@types/': 'src/types/', '@assets/': 'src/assets/',
};

function resolveLocal(from: string, spec: string): string | null {
  let base: string | null = null;
  if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else {
    const alias = Object.keys(ALIASES).find(a => spec.startsWith(a));
    if (alias) base = join(ROOT, ALIASES[alias], spec.slice(alias.length));
  }
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) {
    if (existsSync(c) && statSync(c).isFile()) return c;
  }
  return null;
}

function specifiers(code: string): string[] {
  const noComments = code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const out: string[] = [];
  for (const re of [
    /\b(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]) for (const m of noComments.matchAll(re)) out.push(m[1]);
  return out;
}

function walk(entries: string[]) {
  const files = new Set<string>();
  const packages = new Set<string>();
  const stack = entries.map(e => join(ROOT, e));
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

const graph = walk(['src/domains/public-site/boot.tsx']);
const code = (f: string) => readFileSync(join(ROOT, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');

describe('the public website does not reach the EMR', () => {
  it('finds the site modules (the walker itself works)', () => {
    for (const f of [
      'src/domains/public-site/site/SiteApp.tsx',
      'src/domains/public-site/site/Contact.tsx',
      'src/domains/public-site/site/Events.tsx',
      'src/domains/public-site/api.ts',
      'src/domains/public-site/route.ts',
      'src/domains/public-site/content/merge.ts',
      'src/index.css',
    ]) expect(graph.files, f).toContain(f);
  });

  it.each([
    [/^src\/database\//, 'the EMR database (db.ts)'],
    [/^src\/services\//, 'any EMR service (cloud sync, the Supabase client)'],
    [/^src\/contexts\//, 'the EMR auth and contexts'],
    [/^src\/bootEmr/, 'the EMR start-up'],
    [/^src\/App\.tsx$/, 'the EMR app'],
    [/^src\/components\//, 'the EMR components and layout'],
    [/^src\/domains\/(?!public-site\/)/, 'another domain'],
    [/^src\/domains\/public-site\/admin\//, 'the editor (it uses the EMR)'],
  ] as const)('never imports %s (%s)', (pattern, what) => {
    expect(graph.files.filter(f => pattern.test(f)), `${what} is reachable from the website`).toEqual([]);
  });

  it('uses no packages beyond React, framer-motion and icons — not supabase-js, not Dexie', () => {
    expect(graph.packages.filter(p => /supabase|dexie|jspdf|tensorflow|recharts|react-router/.test(p))).toEqual([]);
    expect(graph.packages).toEqual(['framer-motion', 'lucide-react', 'react', 'react-dom/client']);
  });

  it('calls only the two anonymous RPCs, and never the REST tables or the app API', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = code(f);
      expect(c, f).not.toMatch(/createClient\(|['"`]\/api\//);
      expect(c, f).not.toMatch(/rest\/v1\/(?!rpc\/)/);
    }
    const api = code('src/domains/public-site/api.ts');
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_site_enquiry_submit', 'app_site_public']);
    expect(api).toMatch(/\/rest\/v1\/rpc\/\$\{fn\}/);
    expect(api).toMatch(/cache: 'no-store'/);
    expect(api).toMatch(/credentials: 'omit'/);
  });

  it('keeps only the public content on the device, and never IndexedDB', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = code(f);
      expect(c, f).not.toMatch(/sessionStorage|indexedDB|caches\.open|serviceWorker/);
      if (f !== 'src/domains/public-site/site/SiteApp.tsx') expect(c, f).not.toMatch(/localStorage/);
    }
  });

  it('never renders content as HTML', () => {
    for (const f of graph.files.filter(x => /\.tsx$/.test(x))) expect(code(f), f).not.toMatch(/dangerouslySetInnerHTML|innerHTML/);
  });

  it('videos never autoplay and download nothing until Play', () => {
    const ui = code('src/domains/public-site/site/ui.tsx');
    expect(ui).toMatch(/preload="none"/);
    for (const f of graph.files.filter(x => /\.tsx$/.test(x))) expect(code(f), f).not.toMatch(/autoPlay|autoplay/);
  });

  it('images load lazily unless they are the first thing on screen', () => {
    const ui = code('src/domains/public-site/site/ui.tsx');
    expect(ui).toMatch(/loading=\{eager \? 'eager' : 'lazy'\}/);
    expect(ui).toMatch(/decoding="async"/);
  });
});

describe('start-up and serving', () => {
  const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');

  it('main.tsx switches /astrohealth to the site before the EMR', () => {
    const main = read('src/main.tsx');
    expect(main).toMatch(/import \{ isPublicSitePath \} from '\.\/domains\/public-site\/route';/);
    expect(main).toMatch(/else if \(isPublicSitePath\(window\.location\.pathname\)\) \{[\s\S]*?void import\('\.\/domains\/public-site\/boot'\);/);
    expect(main.indexOf("import('./domains/public-site/boot')")).toBeLessThan(main.indexOf("import('./bootEmr')"));
  });

  it('the boot has no EMR start-up', () => {
    const boot = code('src/domains/public-site/boot.tsx');
    expect(boot).not.toMatch(/AuthProvider|initCloudSync|fullSync|initializeDemoData|BrowserRouter|registerSW|virtual:pwa/);
  });

  it('astrohealth.html is its own page with link-preview tags and the site boot', () => {
    const html = read('astrohealth.html');
    expect(html).toMatch(/<title>AstroHealth Services — Home Care<\/title>/);
    expect(html).toMatch(/<meta name="description" content="[^"]+"/);
    expect(html).toMatch(/<meta property="og:image" content="https:\/\/carebridge-innovations\.vercel\.app\/astrohealth\/og-image\.jpg"/);
    expect(html).toMatch(/<meta name="twitter:card" content="summary_large_image"/);
    expect(html).toMatch(/<script type="module" src="\/src\/domains\/public-site\/boot\.tsx"><\/script>/);
    expect(html).not.toMatch(/src\/main\.tsx|manifest/);
    for (const f of ['og-image.jpg', 'logo-480.jpg', 'logo-800.jpg', 'logo-1200.jpg', 'icon-192.png']) {
      expect(existsSync(join(ROOT, 'public/astrohealth', f)), f).toBe(true);
    }
  });

  it('vite builds both pages and Vercel serves /astrohealth from astrohealth.html', () => {
    expect(read('vite.config.ts')).toMatch(/astrohealth: path\.resolve\(__dirname, 'astrohealth\.html'\)/);
    const rewrites: { source: string; destination: string }[] = JSON.parse(read('vercel.json')).rewrites;
    const at = (s: string) => rewrites.findIndex(r => r.source === s);
    expect(rewrites[at('/astrohealth')]?.destination).toBe('/astrohealth.html');
    expect(rewrites[at('/astrohealth/:path*')]?.destination).toBe('/astrohealth.html');
    expect(at('/astrohealth')).toBeLessThan(at('/(.*)'));
    expect(at('/astrohealth/:path*')).toBeLessThan(at('/(.*)'));
  });

  it('the editor is lazy in App.tsx, so the EMR bundle does not grow', () => {
    const app = read('src/App.tsx');
    expect(app).toMatch(/const WebsiteEditorPage = lazy\(\(\) => import\('\.\/domains\/public-site\/admin\/WebsiteEditorPage'\)\)/);
    expect(app).not.toMatch(/^import .*public-site/m);
  });
});
