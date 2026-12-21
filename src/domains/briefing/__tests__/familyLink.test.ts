import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { familyBriefingTokenFromPath, familyBriefingUrl, isPublicFamilyBriefingPath, FAMILY_BRIEFING_PATH } from '../family/route';
import { familyStatus, openFamilyBriefing, RPC_OPEN, RPC_STATUS } from '../family/familyApi';
import { createFamilyShare, familyDeck, familyShareStatus, familyWhatsAppUrl, FAMILY_SHARES_TABLE, type FamilyDeps } from '../family/shareService';
import { fromStored, toStored } from '../stored';
import { buildBriefing, type BriefingData } from '../buildBriefing';
import type { Admission, Patient, Prescription } from '../../../types';

// Fictional people and records only.
const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const TOKEN = 'A'.repeat(20) + 'b_c-' + 'Z'.repeat(19);
const NOW = new Date('2026-12-21T10:00:00Z');
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const patient = { id: 'p1', hospitalNumber: 'TEST-0003', firstName: 'Ada', lastName: 'Testcase', gender: 'female', dateOfBirth: new Date('1970-01-01'), allergies: [], chronicConditions: [] } as unknown as Patient;
const admission = { id: 'a1', patientId: 'p1', hospitalId: 'h1', status: 'active', admissionDate: new Date('2026-12-18'), wardName: 'Ward 2', bedNumber: '4' } as unknown as Admission;
const data: BriefingData = {
  setting: 'ward', patient, admission,
  prescriptions: [{ id: 'rx', patientId: 'p1', hospitalId: 'h1', status: 'pending', prescribedBy: 'u', prescribedAt: new Date('2026-12-20'),
    medications: [{ id: 'm1', name: 'Tenofovir/Lamivudine/Dolutegravir', genericName: 'TLD', category: 'antiretrovirals', dosage: '1 tablet', route: 'oral', frequency: 'OD', duration: '30 days', quantity: 30, isDispensed: false },
      { id: 'm2', name: 'Paracetamol', dosage: '1 g', route: 'oral', frequency: 'QDS', duration: '5 days', quantity: 20, isDispensed: false }] } as unknown as Prescription],
  photos: [{ id: 'ph', patientId: 'p1', takenAt: '2026-12-20T09:00:00Z', kind: 'clinical', consentForPhotography: true, dataUrl: PNG, thumbDataUrl: PNG, authorId: 'u', createdAt: '2026-12-20', updatedAt: '2026-12-20' }],
  photoConsent: { state: 'known', since: '2026-12-01', source: 'photo' },
};

describe('the route', () => {
  it('matches /family-briefing and below only', () => {
    expect(FAMILY_BRIEFING_PATH).toBe('/family-briefing');
    for (const p of ['/family-briefing', `/family-briefing/${TOKEN}`]) expect(isPublicFamilyBriefingPath(p), p).toBe(true);
    for (const p of ['/family', '/family/me', '/briefing/ward/p1', '/family-briefings', '']) expect(isPublicFamilyBriefingPath(p), p).toBe(false);
  });
  it('reads only a well-formed token', () => {
    expect(familyBriefingTokenFromPath(`/family-briefing/${TOKEN}`)).toBe(TOKEN);
    for (const p of ['/family-briefing/', '/family-briefing/short', `/family-briefing/${TOKEN}/x`]) expect(familyBriefingTokenFromPath(p)).toBeNull();
    expect(familyBriefingUrl('https://x.test/', TOKEN)).toBe(`https://x.test/family-briefing/${TOKEN}`);
  });
  it('the route module imports nothing; main.tsx starts it before the EMR', () => {
    expect(read('src/domains/briefing/family/route.ts')).not.toMatch(/^import\s/m);
    const main = read('src/main.tsx');
    expect(main.indexOf('isPublicFamilyBriefingPath(window.location.pathname)')).toBeGreaterThan(0);
    expect(main.indexOf("import('./domains/briefing/family/boot')")).toBeLessThan(main.indexOf("import('./bootEmr')"));
  });
  it('is never cached, indexed or framed', () => {
    const v = JSON.parse(read('vercel.json')) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
    const h = Object.fromEntries(v.headers.find(x => x.source === '/family-briefing/(.*)')!.headers.map(x => [x.key, x.value]));
    expect(h).toMatchObject({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
  });
  it("the family page's code never reaches the EMR (no database, no session)", () => {
    const seen = new Set<string>();
    const walk = (file: string) => {
      if (seen.has(file)) return;
      seen.add(file);
      const src = readFileSync(file, 'utf8');
      for (const m of src.matchAll(/^import\s[^'"]*['"](\.[^'"]+)['"]/gm)) {
        const base = resolve(dirname(file), m[1]);
        const hit = ['.ts', '.tsx', '/index.ts'].map(x => base + x).find(f => { try { readFileSync(f); return true; } catch { return false; } });
        if (hit) walk(hit);
      }
    };
    walk(join(process.cwd(), 'src/domains/briefing/family/boot.tsx'));
    const files = [...seen].map(f => f.replace(/\\/g, '/'));
    expect(files.some(f => f.endsWith('FamilyBriefingApp.tsx'))).toBe(true);
    for (const bad of ['/database/', 'supabaseClient', '/contexts/', 'bootEmr', 'shareService']) expect(files.filter(f => f.includes(bad)), bad).toEqual([]);
  });
});

describe('the family copy', () => {
  it('has no photograph, no HIV medicine and no presenter notes', () => {
    const full = JSON.stringify(toStored(buildBriefing(data, NOW)));
    expect(full).toContain('Tenofovir');
    const fam = familyDeck(data, NOW);
    const text = JSON.stringify(fam);
    expect(text).not.toContain('data:image');
    expect(text).not.toMatch(/Tenofovir|Dolutegravir|antiretroviral/i);
    expect(text).toContain('Paracetamol');
    expect(fam.slides.every(s => s.notes.length === 0)).toBe(true);
    // Marked as the family's copy, and the mark survives the round trip the viewer makes.
    expect(fam.audience).toBe('family');
    expect(fromStored(JSON.parse(text))?.audience).toBe('family');
    expect(toStored(buildBriefing(data, NOW)).audience).toBeUndefined();
  });
});

describe('making a link (staff)', () => {
  const fakeDeps = (rows: Record<string, unknown>[], opts: { online?: boolean; error?: unknown } = {}): FamilyDeps => ({
    supabase: { from: (t: string) => ({ insert: async (r: Record<string, unknown>) => { expect(t).toBe(FAMILY_SHARES_TABLE); rows.push(r); return { data: null, error: opts.error ?? null }; } }) } as never,
    origin: 'https://clinic.test', now: () => NOW, online: () => opts.online ?? true, newId: () => 'share-1',
  });

  it('stores hashes only, and returns the link and PIN once', async () => {
    const rows: Record<string, unknown>[] = [];
    const r = await createFamilyShare({ data, familyName: 'Daughter', expiry: '7d', consent: true, sharedById: 'u1', sharedByName: 'Dr Fictional' }, fakeDeps(rows));
    expect(r.pin).toMatch(/^[0-9]{4}$/);
    const token = r.link.split('/').pop()!;
    expect(r.link).toBe(`https://clinic.test/family-briefing/${token}`);
    const row = rows[0];
    expect(row.token_hash).toBe(createHash('sha256').update(token).digest('hex'));
    expect(row.pin_hash).toBe(createHash('sha256').update(`${row.pin_salt}:${r.pin}`).digest('hex'));
    expect(JSON.stringify(row)).not.toContain(token);
    expect(JSON.stringify(row)).not.toContain(`"${r.pin}"`);
    expect(row).toMatchObject({ patient_id: 'p1', setting: 'ward', scope_id: 'a1', hospital_id: 'h1', family_name: 'Daughter', created_by: 'u1' });
    expect(JSON.stringify(row.deck)).not.toContain('data:image');
    expect(new Date(row.expires_at as string).getTime() - NOW.getTime()).toBe(7 * 86_400_000);
  });

  it('needs consent, and a connection', async () => {
    await expect(createFamilyShare({ data, expiry: '7d', consent: false }, fakeDeps([]))).rejects.toThrow(/agreed/);
    await expect(createFamilyShare({ data, expiry: '7d', consent: true }, fakeDeps([], { online: false }))).rejects.toThrow(/internet/);
    await expect(createFamilyShare({ data, expiry: '7d', consent: true }, fakeDeps([], { error: { code: 'PGRST205', message: 'x' } }))).rejects.toThrow(/20270102100000_briefing_family_shares\.sql/);
  });

  it('the WhatsApp message carries the link, never the PIN', () => {
    const u = decodeURIComponent(familyWhatsAppUrl('https://clinic.test/family-briefing/abc', { familyName: 'Daughter', patientName: 'Ada Testcase', expiresAt: NOW }));
    expect(u).toContain('https://clinic.test/family-briefing/abc');
    expect(u).toContain('opens twice');
    expect(u).not.toMatch(/PIN:|PIN is/);
    expect(familyWhatsAppUrl.length).toBe(2); // (link, opts): there is no way to pass a PIN
  });

  it('status of a link', () => {
    const base = { revoked_at: null, expires_at: '2026-12-28T00:00:00Z', view_count: 0, max_views: 2, locked_until: null };
    expect(familyShareStatus(base, NOW)).toBe('active');
    expect(familyShareStatus({ ...base, view_count: 2 }, NOW)).toBe('used_up');
    expect(familyShareStatus({ ...base, expires_at: '2026-12-01T00:00:00Z' }, NOW)).toBe('expired');
    expect(familyShareStatus({ ...base, revoked_at: '2026-12-20' }, NOW)).toBe('revoked');
    expect(familyShareStatus({ ...base, locked_until: '2026-12-21T10:10:00Z' }, NOW)).toBe('locked');
  });
});

describe("the family's page calls", () => {
  const fake = (answer: unknown, seen: { url?: string; body?: unknown }[] = []) => ({
    url: 'https://db.test', anonKey: 'anon',
    fetchImpl: (async (url: string, init: RequestInit) => { seen.push({ url, body: JSON.parse(String(init.body)) }); return new Response(JSON.stringify(answer), { status: 200 }); }) as unknown as typeof fetch,
  });

  it('status: openings left', async () => {
    const seen: { url?: string; body?: unknown }[] = [];
    expect(await familyStatus(TOKEN, fake({ ok: true, needs_pin: true, views_left: 1 }, seen))).toEqual({ ok: true, viewsLeft: 1, lockedUntil: null });
    expect(seen[0].url).toBe(`https://db.test/rest/v1/rpc/${RPC_STATUS}`);
    const used = await familyStatus(TOKEN, fake({ ok: false, error: 'used_up' }));
    expect(used.ok === false && used.message).toMatch(/opened twice/);
  });

  it('open: the deck, without presenter notes', async () => {
    const deck = toStored(buildBriefing(data, NOW));
    const seen: { url?: string; body?: unknown }[] = [];
    const r = await openFamilyBriefing(TOKEN, '1234', fake({ ok: true, deck, share: { patient_name: 'Ada Testcase', view_number: 1, max_views: 2 } }, seen));
    expect(seen[0]).toMatchObject({ url: `https://db.test/rest/v1/rpc/${RPC_OPEN}`, body: { p_token: TOKEN, p_pin: '1234' } });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.share).toMatchObject({ viewNumber: 1, maxViews: 2 });
      expect(r.briefing.slides.every(s => s.notes.length === 0)).toBe(true);
    }
  });

  it('wrong PIN says how many tries are left', async () => {
    const r = await openFamilyBriefing(TOKEN, '0000', fake({ ok: false, error: 'wrong_pin', attempts_left: 3 }));
    expect(r.ok === false && r.message).toContain('3 tries left');
  });
});

describe('the SQL', () => {
  const sql = read('supabase/migrations/20270102100000_briefing_family_shares.sql');
  it('opens twice at most, and anon reaches only the two functions', () => {
    expect(sql).toMatch(/max_views = 2/);
    expect(sql).toMatch(/NEW\.max_views := 2/);
    expect(sql).toMatch(/REVOKE ALL ON public\.briefing_family_shares FROM PUBLIC, anon, authenticated/);
    const anonGrants = [...sql.matchAll(/GRANT [^;]*TO anon[^;]*;/g)].map(m => m[0]);
    expect(anonGrants).toHaveLength(2);
    expect(anonGrants.join(' ')).toMatch(/app_family_briefing_status\(TEXT\)/);
    expect(anonGrants.join(' ')).toMatch(/app_open_family_briefing\(TEXT, TEXT\)/);
    expect(sql).not.toMatch(/GRANT SELECT \([^)]*\b(token_hash|pin_hash|pin_salt|deck)\b[^)]*\) ON public\.briefing_family_shares/);
    expect(sql).toMatch(/FOR UPDATE;/);
  });
  it('is registered for hospital scoping', () => {
    const reg = read('supabase/manual/20261020100000_hospital_scoping.sql');
    expect(reg).toMatch(/\('briefing_family_shares',\s+'patient'/);
    expect(reg).toMatch(/\('briefing_family_share_log',\s+'parent'/);
  });
});
