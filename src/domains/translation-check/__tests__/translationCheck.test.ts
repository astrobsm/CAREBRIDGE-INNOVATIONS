/**
 * Translation check link (owner, 30 Dec 2026): the line catalogue, the
 * override store, the practice's service (mock cloud) and the checker page's
 * line logic. Fictional names only.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  allLinesChecked, effectiveText, EMPTY_SNAPSHOT, flattenStrings, isLineChecked, pairLines, placeholdersOf, samePlaceholders,
  setTranslationChecks, withApproved,
} from '../checks';
import { catalogFor, catalogLines, CONDITION_KEYS } from '../catalog';
import {
  approvalProblem, createTranslationCheckLink, listTranslationReviews, snapshotFromReviews, translationLinkMessage, translationLinkState,
  type TranslationReviewRow,
} from '../translationCheckService';
import { isPublicTranslationCheckPath, translationCheckTokenFromPath, translationCheckUrl } from '../route';
import { applySent, checkerLines, needsChecking } from '../public/checkerLogic';
import { refusalText } from '../public/api';
import { CONDITION_TEXT, SHARED_TEXT } from '../../clinical/procedureReview/condition/handoutText';
import { HANDOUT_TEXT } from '../../wounds/sickleUlcer/handout';

afterEach(() => setTranslationChecks(EMPTY_SNAPSHOT, false));

const TOKEN = 'A'.repeat(43);

describe('line catalogue', () => {
  it('every language has the same keys, all valid for the server, none repeated', () => {
    const keys = (l: 'pcm' | 'ig' | 'yo' | 'ha') => catalogFor(l).flatMap(g => g.lines.map(x => x.key));
    const pcm = keys('pcm');
    expect(new Set(pcm).size).toBe(pcm.length);
    for (const l of ['ig', 'yo', 'ha'] as const) expect(keys(l)).toEqual(pcm);
    for (const k of pcm) expect(k).toMatch(/^[A-Za-z0-9_.]{1,160}$/);
    expect(pcm.length).toBeGreaterThan(200);
  });

  it('covers the shared lines, the sickle cell handout and every condition handout', () => {
    const ids = catalogFor('ig').map(g => g.id);
    expect(ids).toContain('shared');
    expect(ids).toContain('sickle');
    for (const k of CONDITION_KEYS) expect(ids).toContain(`condition.${k}`);
    expect(CONDITION_KEYS).toContain('venous_ulcer');
    expect(CONDITION_KEYS).toContain('chronic_leg_ulcer');
    const lines = catalogLines('ig');
    expect(lines.get('condition.dfu.what')?.english).toBe(CONDITION_TEXT.dfu.en.what);
    expect(lines.get('sickle.intro')?.translated).toBe(HANDOUT_TEXT.ig.intro);
    expect(lines.get('shared.whatTitle')?.english).toBe(SHARED_TEXT.en.whatTitle);
  });

  it('keys are stable paths (array index, object key)', () => {
    expect(flattenStrings({ a: ['x', 'y'], b: { c: 'z' } })).toEqual([
      { path: 'a.0', value: 'x' }, { path: 'a.1', value: 'y' }, { path: 'b.c', value: 'z' },
    ]);
    expect(pairLines('p', { a: 'E' }, { a: 'T', extra: 'no English' })).toEqual([{ key: 'p.a', english: 'E', translated: 'T' }]);
  });

  it('does not include the tube-feeding steps', () => {
    expect(readFileSync('src/domains/translation-check/catalog.ts', 'utf8')).not.toMatch(/import[^\n]*tubeFeeding/);
  });
});

describe('override store', () => {
  const en = { a: 'Hello', list: ['One', 'Two'] };
  const tr = { a: 'Translated hello', list: ['T one', 'T two'] };

  it('English and unchecked languages are untouched', () => {
    expect(withApproved(en, tr, 'x', 'pcm')).toBe(tr);
    expect(effectiveText('en', 'x.a', 'Hello', 'Hello')).toBe('Hello');
    expect(isLineChecked('en', 'x.a', 'Hello', 'Hello')).toBe(true);
    expect(allLinesChecked('pcm', [{ prefix: 'x', english: en, translated: tr }])).toBe(false);
  });

  it('an approval changes only its line and language', () => {
    setTranslationChecks({ ticks: [], fetchedAt: null, approved: [{ key: 'x.list.1', language: 'pcm', english: 'Two', text: 'Fixed two', at: '2026-12-31T09:00:00Z' }] }, false);
    expect(withApproved(en, tr, 'x', 'pcm')).toEqual({ a: 'Translated hello', list: ['T one', 'Fixed two'] });
    expect(withApproved(en, tr, 'x', 'ig')).toEqual(tr);
    expect(tr.list[1]).toBe('T two');
  });

  it('the newest approval wins', () => {
    setTranslationChecks({ ticks: [], fetchedAt: null, approved: [
      { key: 'x.a', language: 'yo', english: 'Hello', text: 'Newer', at: '2026-12-31T10:00:00Z' },
      { key: 'x.a', language: 'yo', english: 'Hello', text: 'Older', at: '2026-12-30T10:00:00Z' },
    ] }, false);
    expect(effectiveText('yo', 'x.a', 'Hello', 'bundled')).toBe('Newer');
  });

  it('ticks count only for the exact English and translation', () => {
    setTranslationChecks({ ticks: [
      { key: 'x.a', language: 'ha', english: 'Hello', shown: 'Translated hello' },
      { key: 'x.list.0', language: 'ha', english: 'One', shown: 'T one' },
      { key: 'x.list.1', language: 'ha', english: 'Two', shown: 'old translation' },
    ], approved: [], fetchedAt: null }, false);
    expect(allLinesChecked('ha', [{ prefix: 'x', english: en, translated: tr }])).toBe(false);
    setTranslationChecks({ ticks: [
      { key: 'x.a', language: 'ha', english: 'Hello', shown: 'Translated hello' },
      { key: 'x.list.0', language: 'ha', english: 'One', shown: 'T one' },
    ], approved: [{ key: 'x.list.1', language: 'ha', english: 'Two', text: 'Fixed', at: '2026-12-31T00:00:00Z' }], fetchedAt: null }, false);
    expect(allLinesChecked('ha', [{ prefix: 'x', english: en, translated: tr }])).toBe(true);
  });

  it('placeholders must match', () => {
    expect(placeholdersOf('Drink {cups} cups on day {n}')).toEqual(['{cups}', '{n}']);
    expect(samePlaceholders('Drink {cups} cups', 'Mmiri {cups}')).toBe(true);
    expect(samePlaceholders('Drink {cups} cups', 'Mmiri 8')).toBe(false);
  });
});

const row = (over: Partial<TranslationReviewRow>): TranslationReviewRow => ({
  id: 'r1', link_id: 'l1', language: 'ig', string_key: 'condition.dfu.what', english_text: CONDITION_TEXT.dfu.en.what, shown_text: CONDITION_TEXT.dfu.ig.what,
  verdict: 'correct', correction_text: null, checker_name: 'Test Checker', created_at: '2026-12-31T08:00:00Z',
  decision: null, approved_text: null, decided_by_name: null, decided_at: null, ...over,
});

describe('service', () => {
  it('a newer correction waiting reopens a ticked line; approvals become overrides', () => {
    const s = snapshotFromReviews([
      row({ id: 'a' }),
      row({ id: 'b', verdict: 'correction', correction_text: 'Better words', created_at: '2026-12-31T09:00:00Z' }),
      row({ id: 'c', string_key: 'condition.dfu.title', english_text: 'T', shown_text: 'S', created_at: '2026-12-31T07:00:00Z' }),
      row({ id: 'd', string_key: 'sickle.intro', verdict: 'correction', correction_text: 'X', decision: 'approved', approved_text: 'Approved words', decided_at: '2026-12-31T11:00:00Z' }),
      row({ id: 'e', string_key: 'sickle.title', verdict: 'correction', correction_text: 'Y', decision: 'rejected' }),
    ], null);
    expect(s.ticks.map(t => t.key)).toEqual(['condition.dfu.title']);
    expect(s.approved).toEqual([{ key: 'sickle.intro', language: 'ig', english: CONDITION_TEXT.dfu.en.what, text: 'Approved words', at: '2026-12-31T11:00:00Z' }]);
  });

  it('approval refuses ticks, unknown lines, changed English and lost placeholders', () => {
    const corr = row({ verdict: 'correction', correction_text: 'Better' });
    expect(approvalProblem(corr, 'Better words')).toBeNull();
    expect(approvalProblem(row({}), 'x')).toMatch(/Only a correction/);
    expect(approvalProblem({ ...corr, string_key: 'condition.dfu.nothing' }, 'x')).toMatch(/no longer/);
    expect(approvalProblem({ ...corr, english_text: 'Old English' }, 'x')).toMatch(/changed/);
    expect(approvalProblem(corr, '  ')).toMatch(/Write/);
    const withCups = [...catalogLines('ig').values()].find(l => l.english.includes('{cups}'));
    expect(withCups).toBeTruthy();
    expect(approvalProblem({ ...corr, string_key: withCups!.key, english_text: withCups!.english }, 'no number here')).toMatch(/placeholders/);
  });

  it('a new link sends only hashes and returns the link and PIN once', async () => {
    const inserted: Record<string, unknown>[] = [];
    const sb = {
      from: () => ({
        insert: (r: Record<string, unknown>) => {
          inserted.push(r);
          return { select: () => ({ single: async () => ({ data: { id: r.id, expires_at: r.expires_at }, error: null }) }) };
        },
      }),
    };
    const now = new Date('2026-12-31T09:00:00Z');
    const made = await createTranslationCheckLink({ language: 'yo', sharedBy: { id: 'u1', name: 'Test Owner' } },
      { supabase: sb as never, online: () => true, origin: 'https://example.test', now: () => now });
    expect(made.pin).toMatch(/^\d{4}$/);
    expect(made.link).toMatch(/^https:\/\/example\.test\/translation-check\/[A-Za-z0-9_-]{32,128}$/);
    const r = inserted[0];
    expect(r.language).toBe('yo');
    expect(JSON.stringify(r)).not.toContain(made.link.split('/').pop()!);
    expect(Object.keys(r)).not.toContain('pin');
    expect(Object.keys(r)).not.toContain('token');
    expect(r.pin_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(Date.parse(String(r.expires_at)) - now.getTime()).toBe(7 * 86_400_000);
  });

  it('reviews are paged past 1,000 rows', async () => {
    const ranges: Array<[number, number]> = [];
    const q = {
      select: () => q, order: () => q,
      range: async (a: number, b: number) => { ranges.push([a, b]); return { data: Array.from({ length: a === 0 ? 1000 : 3 }, (_, i) => row({ id: `r${a + i}` })), error: null }; },
    };
    const rows = await listTranslationReviews({ supabase: { from: () => q } as never, online: () => true });
    expect(rows).toHaveLength(1003);
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  });

  it('offline: refuses before sending anything', async () => {
    const from = vi.fn();
    await expect(createTranslationCheckLink({ language: 'ha', sharedBy: { id: 'u', name: 'n' } }, { supabase: { from } as never, online: () => false }))
      .rejects.toThrow(/internet/);
    expect(from).not.toHaveBeenCalled();
  });

  it('link state and message', () => {
    const now = new Date('2026-12-31T09:00:00Z');
    expect(translationLinkState({ revoked_at: null, revoked_reason: null, expires_at: '2027-01-05T00:00:00Z', locked_until: null }, now)).toBe('active');
    expect(translationLinkState({ revoked_at: '2026-12-30T00:00:00Z', revoked_reason: 'replaced', expires_at: '2027-01-05T00:00:00Z', locked_until: null }, now)).toBe('replaced');
    expect(translationLinkState({ revoked_at: null, revoked_reason: null, expires_at: '2026-12-30T00:00:00Z', locked_until: null }, now)).toBe('expired');
    const m = translationLinkMessage({ language: 'pcm', link: 'https://example.test/translation-check/x', expiresAt: now });
    expect(m).toContain('Nigerian Pidgin');
    expect(m).not.toMatch(/PIN is/);
  });
});

describe('public page', () => {
  it('routes', () => {
    expect(isPublicTranslationCheckPath(`/translation-check/${TOKEN}`)).toBe(true);
    expect(isPublicTranslationCheckPath('/translation-checks')).toBe(false);
    expect(isPublicTranslationCheckPath('/translation-check')).toBe(false);
    expect(translationCheckTokenFromPath(`/translation-check/${TOKEN}/`)).toBe(TOKEN);
    expect(translationCheckTokenFromPath('/translation-check/short')).toBeNull();
    expect(translationCheckUrl('https://example.test/', TOKEN)).toBe(`https://example.test/translation-check/${TOKEN}`);
  });

  it('line status: approved text shown, ticks, waiting, stale', () => {
    const lines = [
      { key: 'k.a', english: 'E1', translated: 'T1' },
      { key: 'k.b', english: 'E2', translated: 'T2' },
      { key: 'k.c', english: 'E3', translated: 'T3' },
      { key: 'k.d', english: 'E4', translated: 'T4' },
    ];
    const v = checkerLines(lines, {
      approved: [{ key: 'k.a', english: 'E1', text: 'Fixed1', at: '2026-12-31T00:00:00Z' }],
      latest: [
        { key: 'k.b', english: 'E2', shown: 'T2', verdict: 'correct', correction: null, decision: null, checker: 'A', at: '' },
        { key: 'k.c', english: 'E3', shown: 'T3', verdict: 'correction', correction: 'New3', decision: null, checker: 'A', at: '' },
        { key: 'k.d', english: 'old', shown: 'T4', verdict: 'correct', correction: null, decision: null, checker: 'A', at: '' },
      ],
    });
    expect(v.map(l => [l.shown, l.status])).toEqual([['Fixed1', 'approved'], ['T2', 'ticked'], ['T3', 'waiting'], ['T4', 'unchecked']]);
    expect(v.filter(needsChecking).map(l => l.key)).toEqual(['k.d']);
    const after = applySent({ latest: [], approved: [] }, { key: 'k.d', english: 'E4', shown: 'T4', verdict: 'correct', checkerName: 'A' }, 'now');
    expect(checkerLines(lines, after)[3].status).toBe('ticked');
  });

  it('refusals are explained', () => {
    expect(refusalText({ ok: false, error: 'wrong_pin', attempts_left: 2 })).toMatch(/2 tries/);
    expect(refusalText({ ok: false, error: 'invalid' })).toMatch(/expired/);
  });

  it('share button says the person sends it, and nothing is sent automatically', () => {
    const page = readFileSync('src/domains/translation-check/TranslationChecksPage.tsx', 'utf8');
    expect(page).toContain('WhatsApp (you send it)');
    expect(page).not.toMatch(/fetch\(|sendWhatsApp|sendSms/);
  });
});
