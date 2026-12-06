/**
 * /surgery-link/<token> is public: it starts without the EMR, reaches the
 * server only through three anonymous RPCs, and is never cached or indexed.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { isPublicSurgeryLinkPath, surgeryLink, surgeryLinkTokenFromPath, SURGERY_LINK_PATH } from '../route';
import { isPublicReviewPath } from '../../review-share/route';
import { isPublicWardReviewPath } from '../../ward-share/route';
import { createSurgeryApi } from '../public/api';
import SurgeryLinkApp from '../public/SurgeryLinkApp';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const TOKEN = 'A'.repeat(20) + 'b_c-' + 'Z'.repeat(19);

describe('the route', () => {
  it('matches /surgery-link and below only', () => {
    expect(SURGERY_LINK_PATH).toBe('/surgery-link');
    for (const p of ['/surgery-link', `/surgery-link/${TOKEN}`]) expect(isPublicSurgeryLinkPath(p), p).toBe(true);
    for (const p of ['/', '/surgery', '/surgery-links', '/surgeries/x', '']) expect(isPublicSurgeryLinkPath(p), p).toBe(false);
    expect(isPublicReviewPath(`/surgery-link/${TOKEN}`)).toBe(false);
    expect(isPublicWardReviewPath(`/surgery-link/${TOKEN}`)).toBe(false);
    expect(surgeryLinkTokenFromPath(`/surgery-link/${TOKEN}`)).toBe(TOKEN);
    for (const p of ['/surgery-link/', '/surgery-link/short', `/surgery-link/${TOKEN}/x`]) expect(surgeryLinkTokenFromPath(p), p).toBeNull();
    expect(surgeryLink('https://x.test/', TOKEN)).toBe(`https://x.test/surgery-link/${TOKEN}`);
    expect(read('src/domains/surgery-share/route.ts')).not.toMatch(/^import\s/m);
  });

  it('main.tsx starts the page before the EMR; App.tsx has a lazy route outside the login guard', () => {
    const main = read('src/main.tsx');
    expect(main).toMatch(/\} else if \(isPublicSurgeryLinkPath\(window\.location\.pathname\)\) \{[^}]*void import\('\.\/domains\/surgery-share\/public\/boot'\);/);
    expect(main.indexOf('isPublicSurgeryLinkPath(window')).toBeLessThan(main.indexOf("void import('./bootEmr')"));
    const app = read('src/App.tsx');
    const route = app.indexOf('<Route path="/surgery-link/*"');
    expect(route).toBeGreaterThan(0);
    expect(route).toBeLessThan(app.indexOf('<Route element={isAuthenticated ? <AgreementGuard><MainLayout />'));
    expect(app).not.toMatch(/^import .*surgery-share\/public/m);
  });

  it('vercel.json: no-store, noindex, no-referrer, no framing', () => {
    const vercel = JSON.parse(read('vercel.json'));
    const rule = vercel.headers.find((h: { source: string }) => h.source === '/surgery-link/(.*)');
    const hv = Object.fromEntries(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(hv).toMatchObject({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    const idx = (s: string) => vercel.headers.findIndex((h: { source: string }) => h.source === s);
    expect(idx('/surgery-link/(.*)')).toBeGreaterThan(idx('/(.*)'));
  });
});

const ALIASES: Record<string, string> = { '@/': 'src/', '@domains/': 'src/domains/', '@services/': 'src/services/', '@database/': 'src/database/', '@components/': 'src/components/' };
function resolveLocal(from: string, spec: string): string | null {
  let base: string | null = null;
  if (spec.startsWith('.')) base = resolve(dirname(from), spec);
  else { const a = Object.keys(ALIASES).find(x => spec.startsWith(x)); if (a) base = join(ROOT, ALIASES[a], spec.slice(a.length)); }
  if (!base) return null;
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts'), join(base, 'index.tsx')]) if (existsSync(c) && statSync(c).isFile()) return c;
  return null;
}
function walk(entry: string) {
  const files = new Set<string>(); const packages = new Set<string>(); const stack = [join(ROOT, entry)];
  while (stack.length) {
    const f = stack.pop()!;
    if (files.has(f)) continue;
    files.add(f);
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const code = strip(readFileSync(f, 'utf8'));
    for (const re of [/\b(?:import|export)\s[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g, /\bimport\s*['"]([^'"]+)['"]/g, /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g]) {
      for (const m of code.matchAll(re)) { const l = resolveLocal(f, m[1]); if (l) stack.push(l); else if (!m[1].startsWith('.')) packages.add(m[1]); }
    }
  }
  return { files: [...files].map(f => relative(ROOT, f).replace(/\\/g, '/')).sort(), packages: [...packages].sort() };
}

describe('the public page does not reach the EMR', () => {
  const graph = walk('src/domains/surgery-share/public/boot.tsx');
  const SHARED_OK = ['src/domains/ward-share/public/compress.ts', 'src/domains/ward-share/types.ts'];
  it('finds its own modules', () => {
    for (const f of ['src/domains/surgery-share/public/SurgeryLinkApp.tsx', 'src/domains/surgery-share/public/api.ts', 'src/domains/surgery-share/validate.ts', 'src/domains/surgery-share/route.ts']) expect(graph.files).toContain(f);
  });
  it.each([
    [/^src\/database\//], [/^src\/services\//], [/^src\/contexts\//], [/^src\/bootEmr/], [/^src\/App\.tsx$/],
    [/^src\/domains\/surgery-share\/(surgeryShareService|snapshot|apply|components)/],
  ] as const)('never imports %s', pattern => {
    expect(graph.files.filter(f => pattern.test(f))).toEqual([]);
  });
  it('reaches no other domain except the photo compressor', () => {
    expect(graph.files.filter(f => /^src\/domains\/(?!surgery-share\/)/.test(f) && !SHARED_OK.includes(f))).toEqual([]);
  });
  it('uses only React and icons', () => {
    expect(graph.packages).toEqual(['lucide-react', 'react', 'react-dom/client']);
  });
  it('calls only the three anonymous RPCs, with no cookies and no cache', () => {
    for (const f of graph.files.filter(x => /\.tsx?$/.test(x))) {
      const c = strip(read(f));
      expect(c, f).not.toMatch(/createClient\(|['"`]\/api\/|rest\/v1\/(?!rpc\/)/);
      expect(c, f).not.toMatch(/dangerouslySetInnerHTML|innerHTML|localStorage|indexedDB/);
    }
    const api = strip(read('src/domains/surgery-share/public/api.ts'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_surgery_share_open', 'app_surgery_share_status', 'app_surgery_share_submit']);
    expect(api).toMatch(/cache: 'no-store'/);
    expect(api).toMatch(/credentials: 'omit'/);
  });
});

describe('the RPC client', () => {
  it('POSTs token, PIN and payload to the three functions', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const f = (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response('{"ok":false,"error":"invalid"}', { status: 200 }); }) as unknown as typeof fetch;
    const api = createSurgeryApi({ url: 'https://p.supabase.co/', anonKey: 'k', fetchImpl: f });
    await api.status(TOKEN);
    await api.open(TOKEN, '1234');
    await api.submit(TOKEN, '1234', { v: 1, kind: 'nurse', reviewer: { name: 'A B', phone: '0803123456' }, note: 'x' });
    expect(calls.map(c => c.url)).toEqual(['status', 'open', 'submit'].map(n => `https://p.supabase.co/rest/v1/rpc/app_surgery_share_${n}`));
    expect(calls[2].body).toMatchObject({ p_token: TOKEN, p_pin: '1234', p_payload: { note: 'x' } });
  });
  it('a network failure says the entries are kept', async () => {
    const api = createSurgeryApi({ url: 'https://p.supabase.co', anonKey: 'k', fetchImpl: (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch });
    await expect(api.status(TOKEN)).rejects.toMatchObject({ offline: true });
  });
  it('without configuration it refuses before calling', async () => {
    const api = createSurgeryApi({ url: '', anonKey: '' });
    await expect(api.status(TOKEN)).rejects.toThrow(/not connected/);
  });
});

describe('first render', () => {
  it('shows the loading state, not the EMR', () => {
    const api = { status: () => new Promise(() => {}), open: async () => ({ ok: false, error: 'invalid' }), submit: async () => ({ ok: false, error: 'invalid' }) } as unknown as ReturnType<typeof createSurgeryApi>;
    const html = renderToStaticMarkup(createElement(SurgeryLinkApp, { api, pathname: `/surgery-link/${TOKEN}`, storage: null }));
    expect(html).toContain('sl-loading');
    expect(html).toContain('Surgery link');
  });
});
