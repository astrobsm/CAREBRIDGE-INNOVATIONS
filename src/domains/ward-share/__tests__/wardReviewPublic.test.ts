/**
 * /ward-review/<token> is public: it starts without the EMR, reaches the
 * server only through three anonymous RPCs, is never cached or indexed, and
 * the database gives anon nothing but those three functions.
 */

import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { isPublicWardReviewPath, WARD_REVIEW_PATH, wardReviewLink, wardReviewTokenFromPath } from '../route';
import { isPublicReviewPath } from '../../review-share/route';
import { createWardApi, photoSrc } from '../public/api';
import WardReviewApp, { INVALID_MESSAGE, InvalidScreen, SentScreen, SnapshotPanel } from '../public/WardReviewApp';
import { initialsOf, wardShareWhatsApp } from '../whatsapp';
import type { WardShareSnapshot } from '../types';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const TOKEN = 'A'.repeat(20) + 'b_c-' + 'Z'.repeat(19);

describe('the route', () => {
  it('matches /ward-review and below only, and does not collide with /review', () => {
    expect(WARD_REVIEW_PATH).toBe('/ward-review');
    for (const p of ['/ward-review', `/ward-review/${TOKEN}`]) expect(isPublicWardReviewPath(p), p).toBe(true);
    for (const p of ['/', '/review', '/ward-reviews', '/ward-rounds', '']) expect(isPublicWardReviewPath(p), p).toBe(false);
    expect(isPublicReviewPath(`/ward-review/${TOKEN}`)).toBe(false);
    expect(wardReviewTokenFromPath(`/ward-review/${TOKEN}`)).toBe(TOKEN);
    for (const p of ['/ward-review/', '/ward-review/short', `/ward-review/${TOKEN}/x`]) expect(wardReviewTokenFromPath(p), p).toBeNull();
    expect(wardReviewLink('https://x.test/', TOKEN)).toBe(`https://x.test/ward-review/${TOKEN}`);
    expect(read('src/domains/ward-share/route.ts')).not.toMatch(/^import\s/m);
    expect(read('src/domains/ward-share/lagosTime.ts')).not.toMatch(/^import\s/m);
    expect(read('src/domains/ward-share/types.ts')).not.toMatch(/^import\s/m);
  });

  it('main.tsx starts the ward page before the EMR; App.tsx has a lazy route outside the login guard', () => {
    const main = read('src/main.tsx');
    expect(main).toMatch(/\} else if \(isPublicWardReviewPath\(window\.location\.pathname\)\) \{\s*void import\('\.\/domains\/ward-share\/public\/boot'\);/);
    expect(main.indexOf('isPublicWardReviewPath(window')).toBeLessThan(main.indexOf("void import('./bootEmr')"));
    const app = read('src/App.tsx');
    const route = app.indexOf('<Route path="/ward-review/*"');
    expect(route).toBeGreaterThan(0);
    expect(route).toBeLessThan(app.indexOf('<Route element={isAuthenticated ? <AgreementGuard><MainLayout />'));
    expect(app).not.toMatch(/^import .*ward-share\/public/m);
  });

  it('vercel.json: no-store, noindex, no-referrer, no framing', () => {
    const vercel = JSON.parse(read('vercel.json'));
    const rule = vercel.headers.find((h: { source: string }) => h.source === '/ward-review/(.*)');
    const hv = Object.fromEntries(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(hv).toMatchObject({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    const idx = (s: string) => vercel.headers.findIndex((h: { source: string }) => h.source === s);
    expect(idx('/ward-review/(.*)')).toBeGreaterThan(idx('/(.*)'));
  });
});

// The import graph of the public page.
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
  const graph = walk('src/domains/ward-share/public/boot.tsx');
  it('finds its own modules', () => {
    for (const f of ['src/domains/ward-share/public/WardReviewApp.tsx', 'src/domains/ward-share/public/api.ts', 'src/domains/ward-share/validate.ts', 'src/domains/ward-share/route.ts']) expect(graph.files).toContain(f);
  });
  it.each([
    [/^src\/database\//], [/^src\/services\//], [/^src\/contexts\//], [/^src\/bootEmr/], [/^src\/App\.tsx$/],
    [/^src\/domains\/(?!ward-share\/)/], [/^src\/domains\/ward-share\/(wardShareService|snapshotBuilder|approval|components|useWardSubmissions)/],
  ] as const)('never imports %s', pattern => {
    expect(graph.files.filter(f => pattern.test(f))).toEqual([]);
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
    const api = strip(read('src/domains/ward-share/public/api.ts'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_ward_share_open', 'app_ward_share_status', 'app_ward_share_submit']);
    expect(api).toMatch(/cache: 'no-store'/);
    expect(api).toMatch(/credentials: 'omit'/);
  });
});

describe('the RPC client', () => {
  it('POSTs token, PIN and payload to the three functions', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const f = (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response('{"ok":false,"error":"invalid"}', { status: 200 }); }) as unknown as typeof fetch;
    const api = createWardApi({ url: 'https://p.supabase.co', anonKey: 'k', fetchImpl: f });
    await api.status(TOKEN);
    await api.open(TOKEN, '1234');
    await api.submit(TOKEN, '1234', { v: 1, reviewer: { name: 'A B', role: 'nurse', phone: '0803123456' }, generalNote: 'x' });
    expect(calls.map(c => c.url.split('/rpc/')[1])).toEqual(['app_ward_share_status', 'app_ward_share_open', 'app_ward_share_submit']);
    expect(calls[2].body).toMatchObject({ p_token: TOKEN, p_pin: '1234', p_payload: { generalNote: 'x' } });
  });
  it('only raster photos become image sources', () => {
    expect(photoSrc({ mime: 'image/svg+xml', data: 'PHN2Zz4=' })).toBeNull();
    expect(photoSrc({ mime: 'image/jpeg', data: 'QUJD' })).toBe('data:image/jpeg;base64,QUJD');
  });
});

describe('what the reviewer sees', () => {
  const snapshot: WardShareSnapshot = {
    version: 1, snapshotAt: '2026-11-29T08:00:00Z',
    patient: { name: '<img src=x onerror=alert(1)>', age: '46 y', sex: 'Female', hospital: 'St Mary', ward: 'Ward 3', bed: '12', dayOfAdmission: 5, postOpDay: 2 },
    allergies: ['Penicillin'], clerking: { findings: ['Presenting complaint: burns'] },
    problems: [{ id: 'p1', label: 'Burn wound', status: 'Active', dangerous: false }], wounds: [], photos: [{ mime: 'image/jpeg', data: 'QUJD' }],
    vitals: [{ at: '2026-11-28T08:00:00Z', temperature: 37.2 }], results: [], pending: [], plan: [], notes: [],
  };
  it('escapes everything and shows the context', () => {
    const html = renderToStaticMarkup(createElement(SnapshotPanel, { share: { patient_name: 'x', shared_by: 'Dr Owner', invitee_name: null, created_at: '', expires_at: '', snapshot_at: '' }, snapshot }));
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toContain('Day 5 of admission');
    expect(html).toContain('POD 2');
    expect(html).toContain('Allergies: Penicillin');
    expect(html).toContain('valid until midnight today');
  });
  it('one generic message for an unknown, expired or revoked link; a clear thank-you', () => {
    expect(renderToStaticMarkup(createElement(InvalidScreen))).toContain('expired');
    expect(INVALID_MESSAGE).not.toMatch(/revoked|wrong|PIN/i);
    expect(renderToStaticMarkup(createElement(SentScreen, { at: '2026-11-29T10:05:00Z' }))).toContain('Submitted — thank you');
    expect(renderToStaticMarkup(createElement(SentScreen, { already: true }))).toContain('Already submitted');
  });
  it('starts on loading (nothing shown before the server answers)', () => {
    const api = { status: async () => ({ needs_pin: true, expired_or_invalid: true }), open: async () => ({ ok: false as const, error: 'invalid' as const }), submit: async () => ({ ok: false as const, error: 'invalid' as const }) };
    expect(renderToStaticMarkup(createElement(WardReviewApp, { api, pathname: `/ward-review/${TOKEN}`, storage: null }))).toContain('Opening the ward round');
  });
  it('WhatsApp carries the link only, never the PIN, and initials not the name', () => {
    const url = wardShareWhatsApp(`https://x/ward-review/${TOKEN}`, { sharedBy: 'Dr Owner', patientLabel: 'N.E., Ward 3', inviteeName: 'Ada' });
    const text = decodeURIComponent(url.split('text=')[1]);
    expect(text).toContain(TOKEN);
    expect(text).toContain('N.E., Ward 3');
    expect(text).toMatch(/send the PIN separately/);
    expect(text).not.toMatch(/PIN\s*[:=]?\s*\d{4}/);
    expect(text).not.toContain('Ngozi');
    expect(initialsOf('Ngozi  ada Eze')).toBe('N.A.E.');
    // The sheet passes no PIN to the WhatsApp message at all.
    expect(read('src/domains/ward-share/components/WardShareSheet.tsx')).not.toMatch(/wardShareWhatsApp\([^)]*pin/i);
  });
});

describe('the migration', () => {
  const sql = read('supabase/migrations/20261130130000_ward_round_shares.sql');
  const code = sql.replace(/--.*$/gm, '');
  it('anon gets EXECUTE on the three RPCs and nothing else', () => {
    const anonGrants = [...code.matchAll(/GRANT[^;]*\banon\b[^;]*;/g)].map(m => m[0].replace(/\s+/g, ' '));
    expect(anonGrants).toEqual([
      'GRANT EXECUTE ON FUNCTION public.app_ward_share_status(TEXT) TO anon, authenticated, service_role;',
      'GRANT EXECUTE ON FUNCTION public.app_ward_share_open(TEXT, TEXT) TO anon, authenticated, service_role;',
      'GRANT EXECUTE ON FUNCTION public.app_ward_share_submit(TEXT, TEXT, JSONB) TO anon, authenticated, service_role;',
    ]);
    for (const t of ['ward_round_shares', 'ward_round_share_access_log', 'ward_round_submissions', 'ward_round_submission_photos']) {
      expect(code).toMatch(new RegExp(`REVOKE ALL ON public\\.${t} FROM PUBLIC, anon, authenticated;`));
    }
    for (const helper of ['app_ward_share_gate', 'app_ward_share_payload_problem', 'app_ward_share_client', 'app_ward_jt', 'app_ward_str_ok']) {
      expect(code).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${helper}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
    }
  });
  it('the token hash, PIN hash and salt are never readable by members', () => {
    const select = /GRANT SELECT \(([^)]*)\)\s+ON public\.ward_round_shares TO authenticated/.exec(code)?.[1] ?? '';
    expect(select).toContain('patient_id');
    expect(select).not.toMatch(/token_hash|pin_hash|pin_salt|snapshot\b/);
  });
  it('the server sets the expiry to the next Lagos midnight, locks the row, and takes one submission', () => {
    expect(code).toMatch(/NEW\.expires_at := \(\(v_local_day \+ 1\)::timestamp\) AT TIME ZONE 'Africa\/Lagos';/);
    expect(code.match(/FOR UPDATE;/g)?.length).toBe(2);
    expect(code).toMatch(/CONSTRAINT ward_round_submissions_share_key UNIQUE \(share_id\)/);
    expect(code).toMatch(/c_max_consecutive CONSTANT INTEGER := 5;/);
    expect(code).toMatch(/c_lock CONSTANT INTERVAL := interval '15 minutes';/);
    expect(code).toMatch(/c_max_total CONSTANT INTEGER := 15;/);
    expect(code).toMatch(/SECURITY DEFINER/);
  });
  it('the server limits match the client\'s', async () => {
    const { LIMITS } = await import('../types');
    expect(code).toContain(`length(x ->> 'data') > ${LIMITS.photoChars}`);
    expect(code).toContain(`v_total > ${LIMITS.photoTotalChars}`);
    expect(code).toContain(`jsonb_array_length(p -> 'photos') > ${LIMITS.photos}`);
    expect(code).toContain(`> ${LIMITS.payloadBytes}`);
  });
});
