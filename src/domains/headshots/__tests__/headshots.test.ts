/**
 * Headshots: the pure rules (crop and size, the payload check that mirrors
 * the server, phone matching, when to ask), the join payload, the link API
 * calls and the migration's shape. Fictional names and phone numbers only.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  HEADSHOT_MAX_BASE64, headshotDataUrl, headshotDismissKey, headshotOutputSize, headshotPayloadProblem, headshotProblemInWords,
  headshotToDataUrl, normalisePhone, portraitCrop, shouldAskForHeadshot, splitHeadshotDataUrl, userHeadshot,
} from '../headshotRules';
import { emptyPhotoSources, memberHeadshot, userPhotoMap } from '../../home-care/memberPhotoRules';
import { JOIN_CONSENTS, intakeContentHash, intakeHashMatches, intakeProblemInWords, teamProfileProblem } from '../../home-care/intake';
import { emptyJoinForm, joinFormToPayload, type JoinForm } from '../../home-care/public/intakeForms';
import { createLinkApi } from '../../home-care/public/api';
import { createVisitApi } from '../../home-care/visits/public/api';

const b64 = (bytes: number[], fill = 600) => {
  let s = String.fromCharCode(...bytes);
  for (let i = 0; i < fill; i++) s += String.fromCharCode((i * 37) % 256);
  const out = btoa(s);
  return out.slice(0, out.length - (out.length % 4));
};
const JPEG = b64([0xff, 0xd8, 0xff, 0xe0]);
const PNG_BYTES = b64([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const photo = (o: Record<string, unknown> = {}) => ({ mime: 'image/jpeg', data: JPEG, width: 450, height: 600, ...o });

describe('crop and size', () => {
  it('crops a landscape picture to the centre 3:4 portrait', () => {
    expect(portraitCrop(4000, 3000)).toEqual({ sx: 875, sy: 0, sw: 2250, sh: 3000 });
  });
  it('crops a tall phone picture top and bottom equally', () => {
    expect(portraitCrop(1080, 1920)).toEqual({ sx: 0, sy: 240, sw: 1080, sh: 1440 });
  });
  it('leaves a 3:4 picture whole', () => {
    expect(portraitCrop(3000, 4000)).toEqual({ sx: 0, sy: 0, sw: 3000, sh: 4000 });
  });
  it('refuses nonsense sizes', () => {
    expect(portraitCrop(0, 100).sw).toBe(0);
    expect(headshotOutputSize(0, 0)).toEqual({ width: 0, height: 0 });
  });
  it('makes it at most 600 px tall, never larger', () => {
    expect(headshotOutputSize(2250, 3000)).toEqual({ width: 450, height: 600 });
    expect(headshotOutputSize(300, 400)).toEqual({ width: 300, height: 400 });
  });
});

describe('the payload check (mirrors app_home_care_headshot_problem)', () => {
  it('accepts a JPEG and a PNG that really are one', () => {
    expect(headshotPayloadProblem(photo())).toBeNull();
    expect(headshotPayloadProblem(photo({ mime: 'image/png', data: PNG_BYTES }))).toBeNull();
    expect(headshotPayloadProblem({ mime: 'image/jpeg', data: JPEG })).toBeNull();
  });
  it.each([
    ['wrong magic bytes', photo({ data: PNG_BYTES }), 'not an image'],
    ['gif', photo({ mime: 'image/gif' }), 'mime'],
    ['svg', photo({ mime: 'image/svg+xml' }), 'mime'],
    ['too big', photo({ data: 'A'.repeat(HEADSHOT_MAX_BASE64 + 4) }), 'too large'],
    ['bad base64', photo({ data: `!!!!${JPEG.slice(4)}` }), 'data'],
    ['too short', photo({ data: '/9j/' }), 'data'],
    ['not a multiple of 4', photo({ data: `${JPEG}A` }), 'data'],
    ['unknown key', photo({ caption: 'x' }), 'unknown field caption'],
    ['zero width', photo({ width: 0 }), 'dimensions'],
    ['text width', photo({ height: '600' }), 'dimensions'],
    ['an array', [], 'not an object'],
    ['null', null, 'not an object'],
  ])('refuses %s', (_l, p, code) => {
    expect(headshotPayloadProblem(p)).toBe(code);
  });
  it('puts every refusal in words', () => {
    expect(headshotProblemInWords('photo: too large')).toMatch(/too large/);
    expect(headshotProblemInWords('not an image')).toMatch(/JPEG, PNG or WebP/);
    expect(headshotProblemInWords('unknown field x')).toMatch(/JPEG, PNG or WebP/);
    expect(headshotProblemInWords('limit')).toMatch(/tomorrow/);
    expect(headshotProblemInWords('missing')).toMatch(/Add a photo/);
    expect(headshotProblemInWords('whatever')).toMatch(/could not be saved/);
  });
});

describe('data URLs and users', () => {
  it('builds and splits a data URL', () => {
    const url = headshotToDataUrl({ mime: 'image/jpeg', data: JPEG });
    expect(headshotDataUrl('image/jpeg', JPEG)).toBe(url);
    expect(splitHeadshotDataUrl(url)).toEqual({ mime: 'image/jpeg', data: JPEG });
  });
  it('never turns other content into an image source', () => {
    expect(headshotDataUrl('image/svg+xml', JPEG)).toBeNull();
    expect(headshotDataUrl('image/jpeg', '<script>')).toBeNull();
    expect(headshotDataUrl(null, null)).toBeNull();
    expect(splitHeadshotDataUrl('data:text/html;base64,AAAA')).toBeNull();
  });
  it('reads a user photo: data URL or https, nothing else', () => {
    expect(userHeadshot({ avatar: headshotToDataUrl({ mime: 'image/jpeg', data: JPEG }) })).toMatch(/^data:image\/jpeg/);
    expect(userHeadshot({ avatar: 'https://example.com/a.jpg' })).toBe('https://example.com/a.jpg');
    expect(userHeadshot({ avatar: 'javascript:alert(1)' })).toBeNull();
    expect(userHeadshot({ avatar: '' })).toBeNull();
    expect(userHeadshot({})).toBeNull();
    expect(userHeadshot(null)).toBeNull();
  });
});

describe('phone numbers (mirrors app_home_care_phone_norm)', () => {
  it.each([
    ['0803 000 0009', '08030000009'],
    ['+234 803 000 0009', '08030000009'],
    ['234-803-000-0009', '08030000009'],
    ['(803) 000 0009', '08030000009'],
    ['+44 20 7946 0000', '442079460000'],
    ['12', null],
    ['', null],
    [undefined, null],
  ])('%s -> %s', (raw, want) => {
    expect(normalisePhone(raw as string | undefined)).toBe(want);
  });
});

describe('when to ask', () => {
  it('asks only when it is known that there is no photo and not dismissed', () => {
    expect(shouldAskForHeadshot({ onFile: false, dismissed: false })).toBe(true);
    expect(shouldAskForHeadshot({ onFile: true, dismissed: false })).toBe(false);
    expect(shouldAskForHeadshot({ onFile: null, dismissed: false })).toBe(false);
    expect(shouldAskForHeadshot({ onFile: false, dismissed: true })).toBe(false);
    expect(shouldAskForHeadshot({ onFile: false, dismissed: false, allowed: false })).toBe(false);
  });
  it('remembers "Not now" per user', () => {
    expect(headshotDismissKey('u-1')).not.toBe(headshotDismissKey('u-2'));
  });
});

describe('a team member\'s photo, from the best source', () => {
  const src = (n: string) => `data:image/jpeg;base64,${n}`;
  const sources = { byUser: { u1: src('U') }, byMember: { m1: src('M'), m2: src('M2') }, byProfile: { p1: src('P') }, byPhone: { '08030000009': src('T') } };
  it('app user first, then this enrolment, then the join profile, then the same phone', () => {
    expect(memberHeadshot({ id: 'm1', userId: 'u1' }, sources)).toBe(src('U'));
    expect(memberHeadshot({ id: 'm1', userId: 'u9' }, sources)).toBe(src('M'));
    expect(memberHeadshot({ id: 'm5', profileId: 'p1' }, sources)).toBe(src('P'));
    expect(memberHeadshot({ id: 'm6', phone: '+234 803 000 0009' }, sources)).toBe(src('T'));
    expect(memberHeadshot({ id: 'm7', phone: '0803 000 0001' }, sources)).toBeNull();
    expect(memberHeadshot({ id: 'm1' }, emptyPhotoSources())).toBeNull();
  });
  it('keeps only real photos from the users table', () => {
    expect(userPhotoMap([{ id: 'a', avatar: src(JPEG) }, { id: 'b', avatar: '' }, { id: 'c' }])).toEqual({ a: src(JPEG) });
  });
});

describe('the join form with a headshot', () => {
  const NOW = new Date('2026-12-08T10:00:00Z');
  const SIG = 'A'.repeat(400);
  const form = (patch: Partial<JoinForm> = {}): JoinForm => ({
    ...emptyJoinForm(NOW.getTime() - 5 * 60_000),
    name: 'Ada Testperson', role: 'nurse', regBody: 'NMCN', regNumber: 'RN-000001', phone: '0803 000 0001',
    homeArea: 'Enugu North', days: ['mon'], consents: JOIN_CONSENTS.map(c => c.id), signerName: 'Ada Testperson', ...patch,
  });
  it('sends the photo, outside what is signed', () => {
    const without = joinFormToPayload(form(), SIG, NOW);
    const withPhoto = joinFormToPayload(form(), SIG, NOW, 'test', photo() as never);
    expect(without.photo).toBeUndefined();
    expect(withPhoto.photo).toEqual({ mime: 'image/jpeg', data: JPEG, width: 450, height: 600 });
    expect(withPhoto.contentHash).toBe(without.contentHash);
    expect(intakeContentHash(withPhoto)).toBe(withPhoto.contentHash);
    // The server stores the payload without the photo: the staff screen's hash check still matches.
    const { photo: _p, ...stored } = withPhoto;
    expect(intakeHashMatches(stored)).toBe(true);
  });
  it('passes the check with or without a photo (the server keeps it optional)', () => {
    expect(teamProfileProblem(joinFormToPayload(form(), SIG, NOW))).toBeNull();
    expect(teamProfileProblem(joinFormToPayload(form(), SIG, NOW, undefined, photo() as never))).toBeNull();
  });
  it('refuses a bad photo after the rest, as the server does', () => {
    const bad = { ...joinFormToPayload(form(), SIG, NOW), photo: photo({ data: PNG_BYTES }) };
    expect(teamProfileProblem(bad)).toBe('photo: not an image');
    expect(teamProfileProblem({ ...bad, name: 'x' })).toBe('name');
    expect(intakeProblemInWords('photo: not an image')).toMatch(/JPEG, PNG or WebP/);
    expect(intakeProblemInWords('photo')).toMatch(/Add a photo/);
  });
  it('does not count the photo in the form size limits', () => {
    const big = { ...joinFormToPayload(form(), 'A'.repeat(199_000), NOW), photo: photo({ data: `/9j/${'A'.repeat(150_000)}` }) };
    expect(teamProfileProblem(big)).toBeNull();
  });
});

describe('the link pages call one function, saying which link', () => {
  const fake = () => {
    const calls: { url: string; body: Record<string, unknown> }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, body: JSON.parse(String(init.body)) });
      return new Response(JSON.stringify({ ok: true, on_file: false }), { status: 200 });
    }) as unknown as typeof fetch;
    return { calls, fetchImpl };
  };
  it('invitation link: kind invite', async () => {
    const f = fake();
    const api = createLinkApi({ url: 'https://x.example', anonKey: 'k', fetchImpl: f.fetchImpl });
    expect(await api.headshotStatus('t'.repeat(40), '1234')).toEqual({ ok: true, on_file: false });
    await api.addHeadshot('t'.repeat(40), '1234', photo() as never);
    expect(f.calls[0].url).toMatch(/\/rpc\/app_home_care_member_photo$/);
    expect(f.calls[0].body).toEqual({ p_token: 't'.repeat(40), p_pin: '1234', p_kind: 'invite' });
    expect(f.calls[1].body.p_kind).toBe('invite');
    expect((f.calls[1].body.p_photo as { mime: string }).mime).toBe('image/jpeg');
  });
  it('visit link: kind visit', async () => {
    const f = fake();
    const api = createVisitApi({ url: 'https://x.example', anonKey: 'k', fetchImpl: f.fetchImpl });
    await api.headshotStatus('t'.repeat(40), '1234');
    await api.addHeadshot('t'.repeat(40), '1234', photo() as never);
    expect(f.calls.map(c => c.body.p_kind)).toEqual(['visit', 'visit']);
  });
});

describe('the migration', () => {
  const sql = readFileSync('supabase/migrations/20261215100000_staff_headshots.sql', 'utf8');
  it('is re-runnable and reloads the schema', () => {
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS public\.home_care_member_photos/);
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS photo_data/);
    const policies = [...sql.matchAll(/^CREATE POLICY (\w+) ON/gm)].map(m => m[1]);
    expect(policies.length).toBe(3);
    for (const name of policies) expect(sql).toContain(`DROP POLICY IF EXISTS ${name} ON`);
    expect(sql.trim().endsWith("NOTIFY pgrst, 'reload schema';")).toBe(true);
  });
  it('keeps the join function\'s signature, definer rights and grants', () => {
    expect(sql).toMatch(/CREATE OR REPLACE FUNCTION public\.app_home_care_join_submit\(p_payload JSONB\)\s+RETURNS JSONB\s+LANGUAGE plpgsql\s+VOLATILE\s+SECURITY DEFINER\s+SET search_path = public, pg_temp/);
    expect(sql).toMatch(/GRANT EXECUTE ON FUNCTION public\.app_home_care_join_submit\(JSONB\) TO anon, authenticated, service_role/);
  });
  it('goes through the existing gates and refuses the patient\'s link', () => {
    expect(sql).toMatch(/app_home_care_link_gate\(s, p_pin/);
    expect(sql).toMatch(/app_home_care_visit_gate\(l, p_pin/);
    expect(sql).toMatch(/IF s\.kind <> 'member' THEN/);
  });
  it('gives members read-only access and anon none', () => {
    expect(sql).toMatch(/REVOKE ALL ON public\.home_care_member_photos FROM PUBLIC, anon, authenticated/);
    expect(sql).toMatch(/GRANT SELECT ON public\.home_care_member_photos TO authenticated/);
    expect(sql).not.toMatch(/GRANT (INSERT|UPDATE|DELETE)[^;]*home_care_member_photos/);
  });
});
