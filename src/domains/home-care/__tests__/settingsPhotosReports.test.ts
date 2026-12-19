/**
 * Shared settings, visit photos and the weekly updates on the plan link
 * (20261208100000): the pure rules, and the promises the migration keeps.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import {
  DEFAULT_SETTINGS, SETTINGS_KEY, SHARED_CACHE_KEY, buildShared, loadSettings, newerShared, readSharedCache, refreshSharedCache,
  sameSettings, sharedSettingsId,
} from '../settings';
import { canHomeCare } from '../permissions';
import { mayPushHomeCareSettings } from '../../../services/userSyncRules';
import {
  JPEG_QUALITIES, MAX_PHOTOS_PER_VISIT, MAX_REPORT_PHOTOS, PHOTO_KINDS, PHOTO_MAX_BYTES, base64Bytes, fitWithin, photoPayloadProblem,
  pickQuality, sniffMime,
} from '../visits/photoRules';
import { createMemoryPhotoStore, photoKey, photoOutcome, photoPayloadOf, photosToSend, type PendingPhoto } from '../visits/public/photoQueue';
import { togglePhoto, weekPhotos } from '../reports/reportPhotos';
import { photoBox } from '../reports/reportPdf';
import { PRIVATE_UPDATE_LINE, updateViews } from '../public/updateViews';
import type { LinkReport } from '../public/api';
import type { HomeCareVisit, HomeCareVisitPhoto } from '../visits/visitTypes';

const ROOT = process.cwd();

function memStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); }, m };
}
const actor = { id: 'u-nurse', name: 'Nurse Ada' };

const b64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes));
const jpegB64 = (n = 600) => b64([0xff, 0xd8, 0xff, 0xe0, ...Array.from({ length: n - 4 }, (_, i) => i % 251)]);
const pngB64 = (n = 600) => b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, ...Array.from({ length: n - 8 }, () => 1)]);

// ── Settings ─────────────────────────────────────────────────────────────────

describe('shared home-care settings', () => {
  it('one row per hospital, else the practice-wide row', () => {
    expect(sharedSettingsId('h1')).toBe('h1');
    expect(sharedSettingsId('  ')).toBe('practice');
    expect(sharedSettingsId(null)).toBe('practice');
  });

  it('a saved row is never older than the one it replaces (a slow phone clock still wins over what it was shown)', () => {
    const prev = buildShared(DEFAULT_SETTINGS, { hospitalId: 'h1', actor, now: new Date('2026-12-06T10:00:00Z') });
    const next = buildShared({ ...DEFAULT_SETTINGS, bankName: 'GTB' }, { hospitalId: 'h1', actor, now: new Date('2026-12-06T09:00:00Z'), prev });
    expect(Date.parse(next.updatedAt)).toBeGreaterThan(Date.parse(prev.updatedAt));
    expect(next.createdAt).toBe(prev.createdAt);
    expect(next).toMatchObject({ id: 'h1', hospitalId: 'h1', updatedBy: 'u-nurse', updatedByName: 'Nurse Ada' });
  });

  it('last write wins by updatedAt', () => {
    const a = buildShared(DEFAULT_SETTINGS, { hospitalId: 'h1', actor, now: new Date('2026-12-06T10:00:00Z') });
    const b = { ...a, settings: { ...a.settings, bankName: 'Zenith' }, updatedAt: '2026-12-06T11:00:00.000Z' };
    expect(newerShared(a, b)).toBe(b);
    expect(newerShared(b, a)).toBe(b);
    expect(newerShared(null, a)).toBe(a);
  });

  it('loadSettings stays synchronous: the shared copy, else this device\'s own, else the defaults', () => {
    const s = memStore();
    expect(loadSettings(s)).toEqual(DEFAULT_SETTINGS);
    s.setItem(SETTINGS_KEY, JSON.stringify({ ...DEFAULT_SETTINGS, practiceName: 'Device copy' }));
    expect(loadSettings(s).practiceName).toBe('Device copy');
    refreshSharedCache(buildShared({ ...DEFAULT_SETTINGS, practiceName: 'Shared' }, { hospitalId: 'h1', actor }), 'h1', s);
    expect(loadSettings(s).practiceName).toBe('Shared');
  });

  it('the cache takes a newer row, ignores an older one, and drops another hospital\'s', () => {
    const s = memStore();
    const v1 = buildShared({ ...DEFAULT_SETTINGS, practiceName: 'v1' }, { hospitalId: 'h1', actor, now: new Date('2026-12-06T10:00:00Z') });
    const v2 = { ...v1, settings: { ...v1.settings, practiceName: 'v2' }, updatedAt: '2026-12-06T12:00:00.000Z' };
    refreshSharedCache(v2, 'h1', s);
    refreshSharedCache(v1, 'h1', s);
    expect(readSharedCache(s)?.settings.practiceName).toBe('v2');
    // Another user, another hospital without a row yet: h1's settings are not theirs.
    expect(refreshSharedCache(null, 'h2', s)).toBeNull();
    expect(s.m.has(SHARED_CACHE_KEY)).toBe(false);
  });

  it('compares settings by what they say', () => {
    expect(sameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS })).toBe(true);
    expect(sameSettings(DEFAULT_SETTINGS, { ...DEFAULT_SETTINGS, refundDays: 30 })).toBe(false);
  });

  it('only the device whose user changed them pushes them', () => {
    const session = { appUserId: 'u-nurse', authUserId: 'a', isAdmin: false };
    expect(mayPushHomeCareSettings(session, { updatedBy: 'u-nurse' })).toBe(true);
    expect(mayPushHomeCareSettings(session, { updatedBy: 'u-other' })).toBe(false);
    expect(mayPushHomeCareSettings(session, {})).toBe(false);
    expect(mayPushHomeCareSettings(null, { updatedBy: 'u-nurse' })).toBe(false);
  });
});

// ── Photos ───────────────────────────────────────────────────────────────────

describe('visit photos', () => {
  it('shrinks to at most 1280 px on the longest side, never enlarging', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1280, height: 960 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 960, height: 1280 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(0, 600)).toEqual({ width: 0, height: 0 });
  });

  it('steps the JPEG quality down until it fits 250 kB', () => {
    const sizes: Record<number, number> = { 0.82: 400_000, 0.72: 300_000, 0.62: 240_000, 0.52: 200_000, 0.42: 150_000 };
    expect(pickQuality(q => sizes[q])).toEqual({ quality: 0.62, bytes: 240_000 });
    expect(pickQuality(() => 900_000).quality).toBe(JPEG_QUALITIES[JPEG_QUALITIES.length - 1]);
  });

  it('reads the real type and size from the bytes', () => {
    expect(sniffMime(jpegB64())).toBe('image/jpeg');
    expect(sniffMime(pngB64())).toBe('image/png');
    expect(sniffMime(b64([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 1, 2, 3]))).toBe('image/webp');
    expect(sniffMime(b64([0x47, 0x49, 0x46, 0x38, 1, 2, 3, 4, 5, 6, 7, 8]))).toBeNull();
    expect(base64Bytes(jpegB64(600))).toBe(600);
  });

  const ok = { v: 1, clientVisitId: 'cv-12345678', clientPhotoId: 'ph-12345678', kind: 'wound', mime: 'image/jpeg', data: jpegB64(), width: 1280, height: 960 };
  it('checks a photo as the server does', () => {
    expect(photoPayloadProblem(ok)).toBeNull();
    expect(photoPayloadProblem({ ...ok, mime: 'image/gif' })).toBe('mime');
    expect(photoPayloadProblem({ ...ok, data: pngB64() })).toBe('not an image');
    expect(photoPayloadProblem({ ...ok, data: '!'.repeat(400) })).toBe('data');
    expect(photoPayloadProblem({ ...ok, data: 'A'.repeat(400_004) })).toBe('too large');
    expect(photoPayloadProblem({ ...ok, gps: 1 })).toBe('unknown field gps');
    expect(photoPayloadProblem({ ...ok, clientPhotoId: 'x' })).toBe('photo id');
    expect(photoPayloadProblem({ ...ok, kind: 'selfie' })).toBe('kind');
    expect(photoPayloadProblem({ ...ok, caption: 'x'.repeat(141) })).toBe('caption');
  });

  it('a waiting photo becomes exactly the payload the server accepts', async () => {
    const store = createMemoryPhotoStore();
    const p: PendingPhoto = { key: photoKey('s', 'ph-12345678'), scope: 's', clientVisitId: 'cv-12345678', clientPhotoId: 'ph-12345678', kind: 'meal', caption: '  Lunch  ', mime: 'image/jpeg', data: jpegB64(), width: 800, height: 600, takenAt: new Date().toISOString() };
    await store.put(p);
    expect(await store.list('s')).toHaveLength(1);
    expect(await store.list('other')).toHaveLength(0);
    const payload = photoPayloadOf(p);
    expect(payload.caption).toBe('Lunch');
    expect(photoPayloadProblem(payload)).toBeNull();
    await store.remove(p.key);
    expect(await store.list('s')).toHaveLength(0);
  });

  it('sends only photos of visits already sent, keeps them until the server has them', () => {
    const base = { scope: 's', kind: 'wound' as const, caption: '', mime: 'image/jpeg' as const, data: 'x', takenAt: '' };
    const all: PendingPhoto[] = [
      { ...base, key: 'a', clientVisitId: 'cv-current', clientPhotoId: 'a' },
      { ...base, key: 'b', clientVisitId: 'cv-sent', clientPhotoId: 'b' },
      { ...base, key: 'c', clientVisitId: 'cv-sent', clientPhotoId: 'c', error: 'refused' },
    ];
    expect(photosToSend(all, 'cv-current').map(p => p.key)).toEqual(['b']);
    expect(photoOutcome({ ok: true, photo_id: 'x' })).toBe('sent');
    expect(photoOutcome({ ok: false, error: 'no_visit' })).toBe('retry');
    expect(photoOutcome({ ok: false, error: 'wrong_pin' })).toBe('stop');
    expect(photoOutcome({ ok: false, error: 'too_many' })).toBe('failed');
    expect(photoOutcome({ ok: false, error: 'bad_payload', detail: 'mime' })).toBe('failed');
  });
});

// ── Photos in the weekly report ──────────────────────────────────────────────

describe('photos in the weekly report', () => {
  const visit = (id: string, at: string, enrolmentId = 'e1') => ({ id, enrolmentId, arrive: { serverAt: at }, createdAt: at }) as unknown as HomeCareVisit;
  const photo = (id: string, visitId: string, enrolmentId = 'e1') => ({ id, visitId, enrolmentId, kind: 'wound', mime: 'image/jpeg', bytes: 1, createdAt: '2026-12-02T10:00:00Z' }) as HomeCareVisitPhoto;

  it('offers only this enrolment\'s photos of visits in the period', () => {
    const visits = [visit('v1', '2026-12-02T09:00:00Z'), visit('v2', '2026-11-20T09:00:00Z'), visit('v3', '2026-12-03T09:00:00Z', 'e2')];
    const photos = [photo('p1', 'v1'), photo('p2', 'v2'), photo('p3', 'v3', 'e2')];
    expect(weekPhotos(photos, visits, 'e1', { start: '2026-11-30', end: '2026-12-06' }).map(p => p.id)).toEqual(['p1']);
  });

  it('none by default, at most six, only photos offered', () => {
    const offered = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    let ids: string[] = [];
    for (const id of offered.slice(0, MAX_REPORT_PHOTOS)) ids = togglePhoto(ids, id, offered).ids;
    expect(ids).toHaveLength(MAX_REPORT_PHOTOS);
    expect(togglePhoto(ids, 'g', offered).refused).toMatch(/At most 6/);
    expect(togglePhoto(ids, 'a', offered).ids).not.toContain('a');
    expect(togglePhoto(['zzz'], 'a', offered).ids).toEqual(['a']);
  });

  it('keeps a photo\'s shape in the PDF', () => {
    expect(photoBox(1280, 960, 80, 80)).toEqual({ w: 80, h: 60 });
    const tall = photoBox(960, 1280, 80, 80);
    expect(tall.h).toBe(80);
    expect(tall.w).toBeCloseTo(60);
  });
});

// ── Weekly updates on the plan link ──────────────────────────────────────────

describe('weekly updates on the patient\'s link', () => {
  it('shows a report with HIV information only as the neutral line, newest first', () => {
    const reports = [
      { id: 'old', private: false, sent_at: '2026-11-29T10:00:00Z', period_start: '2026-11-23', period_end: '2026-11-29', title: 'Week 1', sections: [{ title: 'This week', lines: ['Healing well', 3] }], photo_count: 1 },
      { id: 'hiv', private: true, sent_at: '2026-12-01T10:00:00Z' },
      { id: 'odd', sent_at: '2026-12-02T10:00:00Z', title: 'No private flag' },
    ] as unknown as LinkReport[];
    const v = updateViews(reports);
    expect(v.map(x => x.id)).toEqual(['odd', 'hiv', 'old']);
    expect(v[0]).toMatchObject({ kind: 'private', line: PRIVATE_UPDATE_LINE });
    expect(v[1]).toEqual({ id: 'hiv', kind: 'private', sentAt: '2026-12-01T10:00:00Z', line: 'An update was sent to you privately.' });
    expect(v[2]).toMatchObject({ kind: 'update', title: 'Week 1', photoCount: 1, sections: [{ title: 'This week', lines: ['Healing well'] }] });
    expect(JSON.stringify(v[1])).not.toMatch(/title|section/);
  });
});

// ── The migration ────────────────────────────────────────────────────────────

describe('the settings / photos / reports migration', () => {
  const file = 'supabase/migrations/20261208100000_home_care_settings_photos_reports.sql';
  const raw = readFileSync(join(ROOT, file), 'utf8');
  const sql = raw.replace(/\r\n/g, '\n');
  const fn = (name: string) => {
    const i = sql.indexOf(`FUNCTION public.${name}(`);
    expect(i, name).toBeGreaterThan(-1);
    return sql.slice(i, sql.indexOf('$$;', i));
  };

  it('uses CRLF line endings like its neighbours and runs after the four home-care migrations', () => {
    expect(raw.split('\n').length - 1).toBe((raw.match(/\r\n/g) ?? []).length);
    for (const before of ['20261205120000_home_care.sql', '20261206100000_home_care_applications.sql', '20261206140000_home_care_visits.sql', '20261207100000_home_care_visit_late_entry_6h.sql']) {
      expect(before < '20261208100000_home_care_settings_photos_reports.sql').toBe(true);
    }
  });

  it('creates the two tables idempotently and classifies them for hospital scoping', () => {
    const scoping = readFileSync(join(ROOT, 'supabase/manual/20261020100000_hospital_scoping.sql'), 'utf8');
    for (const [t, cls] of [['home_care_settings', 'hospital'], ['home_care_visit_photos', 'patient']]) {
      expect(sql).toMatch(new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${t} \\(`));
      expect(scoping).toMatch(new RegExp(`\\('${t}',\\s+'${cls}'`));
      expect(sql).toMatch(new RegExp(`\\('${t}',\\s+'${cls}'`));
    }
    expect(sql).toMatch(/INSERT INTO app_private\.hospital_scoping_classes/);
  });

  it('gives anon only the photo and weekly-update RPCs, each SECURITY DEFINER, and no table', () => {
    const anon = [...sql.matchAll(/GRANT EXECUTE ON FUNCTION public\.([a-z_]+)\([^)]*\) TO anon/g)].map(m => m[1]).sort();
    expect(anon).toEqual(['app_home_care_link_reports', 'app_home_care_visit_photo_add']);
    for (const f of anon) expect(fn(f)).toMatch(/SECURITY DEFINER/);
    expect(sql).not.toMatch(/GRANT [^;]*ON (TABLE )?public\.home_care_[a-z_]+ TO anon/i);
    for (const helper of ['app_home_care_visit_photo_problem', 'app_home_care_image_magic_ok', 'app_home_care_report_photo_ids']) {
      expect(sql).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${helper}\\([^)]*\\) FROM PUBLIC, anon, authenticated;`));
    }
  });

  it('lets only the home-care "manage" roles change the settings, enforced by RESTRICTIVE policies', () => {
    const list = fn('app_home_care_can_manage').match(/USING ARRAY\[([^\]]+)\]/)![1];
    const sqlRoles = [...list.matchAll(/'([a-z_]+)'/g)].map(m => m[1]).sort();
    const types = readFileSync(join(ROOT, 'src/types/index.ts'), 'utf8');
    const union = types.slice(types.indexOf('export type UserRole ='), types.indexOf(';', types.indexOf('export type UserRole =')));
    const allRoles = [...union.matchAll(/'([a-z_]+)'/g)].map(m => m[1]);
    expect(allRoles.length).toBeGreaterThan(10);
    expect(sqlRoles).toEqual(allRoles.filter(r => canHomeCare(r, 'manage')).sort());
    expect(sql).toMatch(/ON public\.home_care_settings AS RESTRICTIVE FOR INSERT TO authenticated\s+WITH CHECK \(public\.app_home_care_can_manage\(\)\)/);
    expect(sql).toMatch(/ON public\.home_care_settings AS RESTRICTIVE FOR UPDATE TO authenticated\s+USING \(public\.app_home_care_can_manage\(\)\)/);
    expect(sql).toMatch(/ON public\.home_care_settings AS RESTRICTIVE FOR DELETE/);
    expect(fn('app_home_care_settings_guard')).toMatch(/NEW\.updated_at < OLD\.updated_at THEN\s+RETURN OLD;/);
  });

  it('writes photos only through the function: at most 8 a visit (4 until 19 Dec 2026), the member\'s own visit, idempotent', () => {
    for (const cmd of ['INSERT', 'UPDATE', 'DELETE']) expect(sql).toMatch(new RegExp(`ON public\\.home_care_visit_photos AS RESTRICTIVE FOR ${cmd}`));
    const add = fn('app_home_care_visit_photo_add');
    // The first version allowed 4; the role-links migration redefines the function with the app's limit.
    expect(add).toMatch(/c_max_per_visit CONSTANT INTEGER := 4;/);
    // A fresh Windows checkout gives this file CRLF line endings (core.autocrlf): compare as LF.
    const later = readFileSync(join(ROOT, 'supabase/migrations/20261230100000_home_care_role_links.sql'), 'utf8').replace(/\r\n/g, '\n');
    const add2 = later.slice(later.indexOf('FUNCTION public.app_home_care_visit_photo_add('), later.indexOf('$$;', later.indexOf('FUNCTION public.app_home_care_visit_photo_add(')));
    expect(MAX_PHOTOS_PER_VISIT).toBe(8);
    expect(add2).toMatch(new RegExp(`c_max_per_visit CONSTANT INTEGER := ${MAX_PHOTOS_PER_VISIT};`));
    expect(add2.replace(/c_max_per_visit CONSTANT INTEGER := \d+/, '')).toBe(add.replace(/c_max_per_visit CONSTANT INTEGER := \d+/, ''));
    expect(add).toMatch(/app_home_care_visit_gate\(l, p_pin/);
    expect(add).toMatch(/member_key = l\.member_key AND client_visit_id = p_photo ->> 'clientVisitId'/);
    expect(add).toMatch(/'already', true/);
    expect(sql).toMatch(/UNIQUE \(visit_id, client_photo_id\)/);
    const problem = fn('app_home_care_visit_photo_problem');
    expect(problem).toMatch(new RegExp(`octet_length\\(v_bin\\) > ${PHOTO_MAX_BYTES}`));
    for (const k of PHOTO_KINDS) expect(problem).toContain(`'${k}'`);
    expect(problem).toMatch(/app_home_care_image_magic_ok/);
  });

  it('shows the plan link only sent reports, never HIV ones or the clinician\'s notes, and never to a duty link', () => {
    const rep = fn('app_home_care_link_reports');
    expect(rep).toMatch(/app_home_care_link_gate\(s, p_pin/);
    expect(rep).toMatch(/IF s\.kind <> 'patient' THEN/);
    expect(rep).toMatch(/rp\.status = 'sent'/);
    expect(rep).toMatch(/WHEN rp\.include_hiv IS NOT FALSE\s+THEN jsonb_build_object\('id', rp\.id, 'private', true, 'sent_at', rp\.sent_at\)/);
    expect(rep).not.toMatch(/notices|hivConsent|recipient_|body/);
    expect(rep).toMatch(/include_hiv IS FALSE/);
    expect(rep).toMatch(/ph\.enrolment_id = s\.enrolment_id/);
  });
});
