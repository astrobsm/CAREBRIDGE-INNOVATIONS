/**
 * /consent-link/<token> is public: it starts without the EMR, reaches the
 * server only through three anonymous RPCs, and is never cached or indexed.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync, statSync } from 'fs';
import { dirname, join, relative, resolve } from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { consentLink, consentLinkTokenFromPath, CONSENT_LINK_PATH, isPublicConsentLinkPath } from '../route';
import { isPublicReviewPath } from '../../review-share/route';
import { isPublicWardReviewPath } from '../../ward-share/route';
import { createConsentApi } from '../public/api';
import ConsentLinkApp, { DecisionBanner, NO_MORE_SIGNATURES_MESSAGE, SIGN_AGAIN_MESSAGE } from '../public/ConsentLinkApp';
import type { ConsentShareMeta } from '../public/api';
import { linkSigningState, mayShowForm } from '../public/linkState';

const ROOT = process.cwd();
const read = (p: string) => readFileSync(join(ROOT, p), 'utf8');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
const TOKEN = 'A'.repeat(20) + 'b_c-' + 'Z'.repeat(19);

describe('the route', () => {
  it('matches /consent-link and below only', () => {
    expect(CONSENT_LINK_PATH).toBe('/consent-link');
    for (const p of ['/consent-link', `/consent-link/${TOKEN}`]) expect(isPublicConsentLinkPath(p), p).toBe(true);
    for (const p of ['/', '/consent', '/consent-links', '/surgery-link/x', '']) expect(isPublicConsentLinkPath(p), p).toBe(false);
    expect(isPublicReviewPath(`/consent-link/${TOKEN}`)).toBe(false);
    expect(isPublicWardReviewPath(`/consent-link/${TOKEN}`)).toBe(false);
    expect(consentLinkTokenFromPath(`/consent-link/${TOKEN}`)).toBe(TOKEN);
    for (const p of ['/consent-link/', '/consent-link/short', `/consent-link/${TOKEN}/x`]) expect(consentLinkTokenFromPath(p), p).toBeNull();
    expect(consentLink('https://x.test/', TOKEN)).toBe(`https://x.test/consent-link/${TOKEN}`);
    expect(read('src/domains/consent-share/route.ts')).not.toMatch(/^import\s/m);
    expect(read('src/domains/consent-share/types.ts')).not.toMatch(/^import\s/m);
  });

  it('main.tsx starts the page before the EMR; App.tsx has a lazy route outside the login guard', () => {
    const main = read('src/main.tsx');
    expect(main).toMatch(/\} else if \(isPublicConsentLinkPath\(window\.location\.pathname\)\) \{[^}]*void import\('\.\/domains\/consent-share\/public\/boot'\);/);
    expect(main.indexOf('isPublicConsentLinkPath(window')).toBeLessThan(main.indexOf("void import('./bootEmr')"));
    const app = read('src/App.tsx');
    const route = app.indexOf('<Route path="/consent-link/*"');
    expect(route).toBeGreaterThan(0);
    expect(route).toBeLessThan(app.indexOf('<Route element={isAuthenticated ? <AgreementGuard><MainLayout />'));
    expect(app).not.toMatch(/^import .*consent-share\/public/m);
  });

  it('vercel.json: no-store, noindex, no-referrer, no framing', () => {
    const vercel = JSON.parse(read('vercel.json'));
    const rule = vercel.headers.find((h: { source: string }) => h.source === '/consent-link/(.*)');
    const hv = Object.fromEntries(rule.headers.map((h: { key: string; value: string }) => [h.key, h.value]));
    expect(hv).toMatchObject({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    const idx = (s: string) => vercel.headers.findIndex((h: { source: string }) => h.source === s);
    expect(idx('/consent-link/(.*)')).toBeGreaterThan(idx('/(.*)'));
  });

  it('the scoping file classifies the three tables', () => {
    const scoping = read('supabase/manual/20261020100000_hospital_scoping.sql');
    for (const t of ['consent_shares', 'consent_share_access_log', 'consent_share_submissions']) expect(scoping).toContain(`('${t}',`);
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
/** Runtime imports only: `import type` / `export type` are erased by the compiler. */
function walk(entry: string) {
  const files = new Set<string>(); const packages = new Set<string>(); const stack = [join(ROOT, entry)];
  while (stack.length) {
    const f = stack.pop()!;
    if (files.has(f)) continue;
    files.add(f);
    if (!/\.(t|j)sx?$/.test(f)) continue;
    const code = strip(readFileSync(f, 'utf8'));
    const specs: string[] = [];
    for (const m of code.matchAll(/\b(import|export)\s+(type\s)?[^'"`;]*?\sfrom\s*['"]([^'"]+)['"]/g)) if (!m[2]) specs.push(m[3]);
    for (const m of code.matchAll(/\bimport\s*['"]([^'"]+)['"]/g)) specs.push(m[1]);
    for (const m of code.matchAll(/\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1]);
    for (const s of specs) { const l = resolveLocal(f, s); if (l) stack.push(l); else if (!s.startsWith('.')) packages.add(s); }
  }
  return { files: [...files].map(f => relative(ROOT, f).replace(/\\/g, '/')).sort(), packages: [...packages].sort() };
}

describe('the public page does not reach the EMR', () => {
  const graph = walk('src/domains/consent-share/public/boot.tsx');
  // The signature pad is shared with the public home-care pages (public-safe: React and icons only).
  const SHARED_OK = ['src/domains/surgery/preop/components/SignaturePad.tsx'];
  it('finds its own modules (the walker works)', () => {
    for (const f of ['src/domains/consent-share/public/ConsentLinkApp.tsx', 'src/domains/consent-share/public/api.ts', 'src/domains/consent-share/validate.ts',
      'src/domains/consent-share/route.ts', 'src/domains/surgery/preop/components/SignaturePad.tsx']) expect(graph.files).toContain(f);
  });
  it.each([
    [/^src\/database\//], [/^src\/services\//], [/^src\/contexts\//], [/^src\/bootEmr/], [/^src\/App\.tsx$/],
    [/^src\/domains\/consent-share\/(consentShareService|snapshot|loadSnapshot|accept|components)/],
  ] as const)('never imports %s', pattern => {
    expect(graph.files.filter(f => pattern.test(f))).toEqual([]);
  });
  it('reaches no other domain except the signature pad', () => {
    expect(graph.files.filter(f => /^src\/domains\/(?!consent-share\/)/.test(f) && !SHARED_OK.includes(f))).toEqual([]);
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
    const api = strip(read('src/domains/consent-share/public/api.ts'));
    expect([...api.matchAll(/'(app_[a-z_]+)'/g)].map(m => m[1]).sort()).toEqual(['app_consent_share_open', 'app_consent_share_status', 'app_consent_share_submit']);
    expect(api).toMatch(/cache: 'no-store'/);
    expect(api).toMatch(/credentials: 'omit'/);
  });
  it('offers no thumbprint on the public page', () => {
    expect(strip(read('src/domains/consent-share/public/ConsentLinkApp.tsx'))).not.toMatch(/allowThumbprint|thumbprint_/);
  });
});

describe('the RPC client', () => {
  it('POSTs token, PIN and payload to the three functions', async () => {
    const calls: { url: string; body: unknown }[] = [];
    const f = (async (url: string, init: RequestInit) => { calls.push({ url, body: JSON.parse(String(init.body)) }); return new Response('{"ok":false,"error":"invalid"}', { status: 200 }); }) as unknown as typeof fetch;
    const api = createConsentApi({ url: 'https://p.supabase.co/', anonKey: 'k', fetchImpl: f });
    await api.status(TOKEN);
    await api.open(TOKEN, '1234');
    await api.submit(TOKEN, '1234', { v: 1, kind: 'consent', signer: { name: 'A B', phone: '0803123456' }, signedBy: 'patient', teachBack: 'x'.repeat(12), questionsChoice: 'none', anaesthesiaAgreed: 'general', signature: { mime: 'image/png', data: 'iVBORw0KGgo' } });
    expect(calls.map(c => c.url)).toEqual(['status', 'open', 'submit'].map(n => `https://p.supabase.co/rest/v1/rpc/app_consent_share_${n}`));
    expect(calls[2].body).toMatchObject({ p_token: TOKEN, p_pin: '1234', p_payload: { kind: 'consent' } });
  });
  it('a network failure says the answers are kept', async () => {
    const api = createConsentApi({ url: 'https://p.supabase.co', anonKey: 'k', fetchImpl: (async () => { throw new TypeError('Failed to fetch'); }) as unknown as typeof fetch });
    await expect(api.status(TOKEN)).rejects.toMatchObject({ offline: true });
  });
  it('without configuration it refuses before calling', async () => {
    const api = createConsentApi({ url: '', anonKey: '' });
    await expect(api.status(TOKEN)).rejects.toThrow(/not connected/);
  });
});

describe('first render', () => {
  it('shows the loading state, not the EMR', () => {
    const api = { status: () => new Promise(() => {}), open: async () => ({ ok: false, error: 'invalid' }), submit: async () => ({ ok: false, error: 'invalid' }) } as unknown as ReturnType<typeof createConsentApi>;
    const html = renderToStaticMarkup(createElement(ConsentLinkApp, { api, pathname: `/consent-link/${TOKEN}`, storage: null }));
    expect(html).toContain('cl-loading');
    expect(html).toContain('Consent for your operation');
  });
});

describe("the surgeon's decision on the link (show reason, sign again)", () => {
  const base: ConsentShareMeta = { shared_by: 'Dr Test', created_at: '2026-12-07T08:00:00Z', expires_at: '2026-12-14T08:00:00Z', snapshot_at: null, submitted: false, submitted_at: null };
  const signed = { ...base, submitted: true, submitted_at: '2026-12-07T09:00:00Z' };
  const rejected = { status: 'rejected' as const, submitted_at: '2026-12-07T09:00:00Z', decided_at: '2026-12-07T10:00:00Z', decision_note: 'Please write your full name.' };

  it('an older server (no decision field) behaves as before', () => {
    expect(linkSigningState(base)).toEqual({ kind: 'open' });
    expect(linkSigningState(signed)).toEqual({ kind: 'pending', submittedAt: signed.submitted_at });
    expect(mayShowForm(linkSigningState(signed))).toBe(false);
  });
  it('never signed: the form', () => {
    const s = linkSigningState({ ...base, decision: null, can_sign: true });
    expect(s).toEqual({ kind: 'open' });
    expect(mayShowForm(s)).toBe(true);
  });
  it('pending: no form, "the surgeon will countersign"', () => {
    const s = linkSigningState({ ...signed, decision: { status: 'pending', submitted_at: signed.submitted_at, decided_at: null }, can_sign: false });
    expect(s.kind).toBe('pending');
    expect(mayShowForm(s)).toBe(false);
    expect(renderToStaticMarkup(createElement(DecisionBanner, { state: s }))).toBe('');
  });
  it('rejected: the reason, and the form again while the link takes a signature', () => {
    const s = linkSigningState({ ...signed, decision: rejected, can_sign: true });
    expect(s).toMatchObject({ kind: 'rejected', reason: 'Please write your full name.', canSignAgain: true });
    expect(mayShowForm(s)).toBe(true);
    const html = renderToStaticMarkup(createElement(DecisionBanner, { state: s }));
    expect(html).toContain('cl-rejected');
    expect(html).toContain('Not accepted');
    expect(html).toContain('Please write your full name.');
    expect(html).toContain(SIGN_AGAIN_MESSAGE);
  });
  it('rejected at the cap (or no can_sign): the reason, no form, ask for a new link', () => {
    for (const share of [{ ...signed, decision: rejected, can_sign: false }, { ...signed, decision: rejected }]) {
      const s = linkSigningState(share);
      expect(s).toMatchObject({ kind: 'rejected', canSignAgain: false });
      expect(mayShowForm(s)).toBe(false);
      const html = renderToStaticMarkup(createElement(DecisionBanner, { state: s }));
      expect(html).toContain(NO_MORE_SIGNATURES_MESSAGE);
      expect(html).not.toContain(SIGN_AGAIN_MESSAGE);
    }
  });
  it('the reason is shown as text, never as HTML', () => {
    const s = linkSigningState({ ...signed, decision: { ...rejected, decision_note: '<img src=x onerror=alert(1)>' }, can_sign: true });
    const html = renderToStaticMarkup(createElement(DecisionBanner, { state: s }));
    expect(html).not.toContain('<img');
    expect(html).toContain('&lt;img');
  });
  it('accepted: "Countersigned" with the date and the surgeon; no form', () => {
    const s = linkSigningState({ ...signed, decision: { status: 'accepted', submitted_at: signed.submitted_at, decided_at: '2026-12-07T11:00:00Z', decided_by_name: 'Dr Test Surgeon' }, can_sign: false });
    expect(s).toEqual({ kind: 'accepted', decidedAt: '2026-12-07T11:00:00Z', decidedBy: 'Dr Test Surgeon' });
    expect(mayShowForm(s)).toBe(false);
    const html = renderToStaticMarkup(createElement(DecisionBanner, { state: s }));
    expect(html).toContain('cl-countersigned');
    expect(html).toContain('Countersigned');
    expect(html).toContain('Dr Test Surgeon countersigned');
    expect(html).toMatch(/7 Dec 2026/);
    const anon = renderToStaticMarkup(createElement(DecisionBanner, { state: linkSigningState({ ...signed, decision: { status: 'accepted', decided_at: null }, can_sign: false }) }));
    expect(anon).toContain('The surgeon countersigned this consent.');
  });
  it('the page renders the banner above the consent and the form only when it may', () => {
    const page = strip(read('src/domains/consent-share/public/ConsentLinkApp.tsx'));
    expect(page.indexOf('<DecisionBanner state={state} />')).toBeGreaterThan(0);
    expect(page.indexOf('<DecisionBanner state={state} />')).toBeLessThan(page.indexOf('<ConsentText share={screen.share}'));
    expect(page).toMatch(/\{mayShowForm\(state\) && \(/);
    expect(page).toMatch(/r\.error === 'too_many_submissions'/);
  });
});

describe('the reject / sign-again SQL', () => {
  const sql = read('supabase/migrations/20261214100000_consent_link_reject_resign.sql');
  it('replaces only open and submit, keeps them SECURITY DEFINER, and hides the helper', () => {
    expect([...sql.matchAll(/CREATE OR REPLACE FUNCTION public\.(\w+)/g)].map(m => m[1]).sort()).toEqual(['app_consent_share_latest', 'app_consent_share_open', 'app_consent_share_submit']);
    expect(sql.match(/^SECURITY DEFINER\s*$/gm)?.length).toBe(2);
    expect(sql).toContain('REVOKE ALL ON FUNCTION public.app_consent_share_latest(TEXT) FROM PUBLIC, anon, authenticated;');
    expect(sql).not.toMatch(/GRANT [^;]*app_consent_share_latest/);
    expect(sql).not.toMatch(/GRANT [^;]* ON (TABLE )?public\.consent_share/);
  });
  it('drops one-per-link for one live submission per link, capped at 5', () => {
    expect(sql).toContain('DROP CONSTRAINT IF EXISTS consent_share_submissions_one_per_link');
    expect(sql).toMatch(/CREATE UNIQUE INDEX IF NOT EXISTS uq_consent_share_submissions_one_live\s+ON public\.consent_share_submissions \(share_id\) WHERE status <> 'rejected'/);
    expect(sql).toContain('submission_count BETWEEN 0 AND 5');
    expect(sql.match(/c_max_submissions CONSTANT INTEGER := 5;/g)?.length).toBe(2);
  });
  it('exposes the reason only when rejected and the name only when accepted', () => {
    expect(sql).toMatch(/WHEN x\.status = 'rejected' THEN jsonb_build_object\('decision_note', x\.decision_note\)/);
    expect(sql).toMatch(/WHEN x\.status = 'accepted' THEN jsonb_build_object\('decided_by_name', x\.decided_by_name\)/);
    expect(sql).not.toMatch(/signature_png'|'signer_phone'|'decided_by'[^_]/);
  });
  it('the stage-5 copy is byte-identical', () => {
    const copy = join(ROOT, '..', 'stage5-inputs', 'run-in-supabase-consent-reject-resign.sql');
    if (!existsSync(copy)) return; // only on the owner's machine
    expect(readFileSync(copy, 'utf8')).toBe(sql);
  });
});
