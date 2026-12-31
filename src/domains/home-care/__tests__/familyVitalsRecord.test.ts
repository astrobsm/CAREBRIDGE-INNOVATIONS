/**
 * Caregiver-link vital signs reach the patient's vital signs record, and
 * public link pages always load the current version (21 Dec 2026: a caregiver
 * link opened on a computer with the app installed showed the pre-20-Dec form
 * with no reading boxes). Fictional people only.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { linkEntryTracking } from '../../../utils/linkEntryTracking';
import { isHomeCareFamilyPath, isHomeCareLabPath, isPublicHomeCareVisitPath } from '../visits/route';

const ROOT = process.cwd();
const sw = readFileSync(join(ROOT, 'public/sw.js'), 'utf8').replace(/\r\n/g, '\n');
const publicPages = (() => {
  const m = /const PUBLIC_PAGE_PATHS = (\/.+\/i);/.exec(sw);
  if (!m) throw new Error('PUBLIC_PAGE_PATHS not found in public/sw.js');
  const body = m[1].slice(1, -2);
  return new RegExp(body, 'i');
})();

describe('public link pages load the current version', () => {
  const token = 'A'.repeat(40);
  const samples = [
    `/home-care-visit/family/${token}`, `/home-care-visit/lab/${token}`, `/home-care-visit/${token}`, `/home-care-link/${token}`,
    '/home-care-apply', '/home-care-join', `/nurse-link/${token}`, `/ward-review/${token}`, `/surgery-link/${token}`, `/consent-link/${token}`,
    `/family-briefing/${token}`, `/review/${token}`, `/verify-staff/${'B'.repeat(24)}`, '/astrohealth', '/astrohealth/events/open-day', '/wound-tool',
    '/teleconsult/book', `/teleconsult/visit/${'a'.repeat(64)}`, `/translation-check/${token}`,
  ];
  it('the service worker sends every public page to the network first', () => {
    for (const p of samples) expect(publicPages.test(p), p).toBe(true);
  });
  it('but not the app itself (that keeps its offline copy and the update button)', () => {
    for (const p of ['/', '/patients', '/patients/p1', '/home-care', '/home-care/e1', '/reviews', '/settings', '/teleconsultations', '/translation-checks']) expect(publicPages.test(p), p).toBe(false);
  });
  it('every public page start-up in main.tsx is covered', () => {
    const main = readFileSync(join(ROOT, 'src/main.tsx'), 'utf8');
    // A new public page in main.tsx must be added to PUBLIC_PAGE_PATHS in public/sw.js, then here.
    const boots = [...main.matchAll(/import\('\.\/domains\/([^']+)'\)/g)].map(m => m[1]).sort();
    expect(boots).toEqual([
      'briefing/family/boot', 'consent-share/public/boot', 'home-care/public/boot', 'home-care/public/intakeBoot', 'home-care/visits/public/boot',
      'public-site/boot', 'review-share/viewer/boot', 'staff-id-cards/public/boot', 'surgery-share/public/boot', 'teleconsult/public/boot', 'translation-check/public/boot', 'ward-nurse/public/boot',
      'ward-share/public/boot', 'wounds/public-tool/boot',
    ]);
    expect(isPublicHomeCareVisitPath(samples[0]) || isHomeCareFamilyPath(samples[0])).toBe(true);
    expect(isHomeCareLabPath(samples[1])).toBe(true);
  });
  it('the network-first route comes before the offline app route, and falls back offline', () => {
    expect(sw.indexOf('PUBLIC_PAGE_PATHS.test(url.pathname)')).toBeGreaterThan(-1);
    expect(sw.indexOf('PUBLIC_PAGE_PATHS.test(url.pathname)')).toBeLessThan(sw.indexOf('registerRoute(new NavigationRoute(navigationHandler'));
    expect(sw).toMatch(/const res = await fetch\(options\.request\);/);
    expect(sw).toMatch(/return navigationHandler\(options\);/);
    // Never take over by itself: the only skipWaiting is the app's "update" tap.
    expect([...sw.matchAll(/self\.skipWaiting\(\)/g)]).toHaveLength(1);
    expect(sw).toMatch(/case 'SKIP_WAITING':\n\s+self\.skipWaiting\(\);/);
  });
});

describe('who entered a reading made on a link', () => {
  it('names the caregiver', () => {
    expect(linkEntryTracking('family-link:fl-1', 'Entered on the caregiver link by Mama Test · Before breakfast', '2026-12-21T08:00:00Z'))
      .toEqual({ userName: 'Mama Test (caregiver link)', userRole: 'caregiver', timestamp: '2026-12-21T08:00:00Z' });
    expect(linkEntryTracking('family-link:fl-1', undefined)?.userName).toBe('Caregiver link');
  });
  it('names the nurse', () => {
    expect(linkEntryTracking('nurse-link:nl-1', 'Charted on the nurse link by Nurse Test')?.userName).toBe('Nurse Test (nurse link)');
  });
  it('leaves staff entries to the user look-up', () => {
    expect(linkEntryTracking('user-1', 'Entered on the caregiver link by X')).toBeUndefined();
  });
});

describe('the migration', () => {
  const name = 'supabase/migrations/20270105100000_home_care_family_vitals_to_record.sql';
  const sql = readFileSync(join(ROOT, name), 'utf8').replace(/\r\n/g, '\n');
  const prev = readFileSync(join(ROOT, 'supabase/migrations/20261231110000_home_care_family_vitals_io.sql'), 'utf8').replace(/\r\n/g, '\n');
  const fn = (s: string) => { const i = s.indexOf('CREATE OR REPLACE FUNCTION public.app_home_care_family_tick'); return s.slice(i, s.indexOf('$$;', i) + 3); };
  it('is the staged copy, when staged', () => {
    let staged: string | null = null;
    try { staged = readFileSync(join(ROOT, '../stage5-inputs/run-in-supabase-home-care-family-vitals-to-record.sql'), 'utf8'); } catch { /* not on CI */ }
    if (staged !== null) expect(staged.replace(/\r\n/g, '\n')).toBe(sql);
  });
  it('replaces only the tick function, the same plus the vital signs step', () => {
    const added = fn(sql).replace(fn(prev).split('  UPDATE public.home_care_family_links\n     SET tick_count')[0], '');
    expect(fn(sql).startsWith(fn(prev).split('  UPDATE public.home_care_family_links\n     SET tick_count')[0])).toBe(true);
    expect(added).toMatch(/INSERT INTO public\.vital_signs/);
    expect(added).toMatch(/'hcfam-' \|\| v_id/);
    expect(added).toMatch(/EXCEPTION WHEN OTHERS THEN\n\s+-- Never lose the caregiver's entry/);
    expect(fn(sql).replace(/  -- The patient's vital signs:[\s\S]*?  END IF;\n\n(?=  UPDATE public\.home_care_family_links)/, '')).toBe(fn(prev));
    expect([...sql.matchAll(/CREATE OR REPLACE FUNCTION/g)]).toHaveLength(1);
    expect(sql).not.toMatch(/CREATE TABLE|ALTER TABLE|DROP |GRANT [^\n]*TO PUBLIC/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_home_care_family_tick\(TEXT, TEXT, JSONB\) TO anon, authenticated, service_role;/);
  });
  it('copies earlier readings once, never twice', () => {
    expect(sql).toMatch(/NOT EXISTS \(SELECT 1 FROM public\.vital_signs v WHERE v\.id = 'hcfam-' \|\| t\.id\)/);
  });
});
