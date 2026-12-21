import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { SIGNOFF_ITEMS, SIGNOFF_ITEM_COUNTS, UNMATCHED_FEES } from '../data/items';
import {
  answersCsv, appliedAnswer, checkAnswer, discardDraft, isChange, matchesFilter, progress, saveDraft, SignoffAnswerError, submitAnswer,
} from '../answers';
import {
  billableConsumables, buildOverrides, EMPTY_OVERRIDES, effectiveProcedure, getEffectiveFee, getEffectivePrice, isBillableConsumable, offeredProcedures,
} from '../overrides';
import { pdfSafe } from '../pdf';
import { mayPushSignoffAnswer } from '../../../services/userSyncRules';
import { surgicalConsumables, pickableConsumables, getConsumableById } from '../../../data/surgicalConsumables';
import { surgicalProcedures, getProcedureById } from '../../../data/surgicalFees';
import type { OwnerSignoffAnswer, SignoffItem } from '../types';

const owner = { id: 'u-owner', name: 'Dr Owner' };
const T0 = '2026-12-01T10:00:00.000Z';
const T1 = '2026-12-01T11:00:00.000Z';
const T2 = '2026-12-01T12:00:00.000Z';
const T3 = '2026-12-01T13:00:00.000Z';
const item = (id: string) => {
  const i = SIGNOFF_ITEMS.find(x => x.id === id);
  if (!i) throw new Error(`no item ${id}`);
  return i;
};

describe('generated items', () => {
  it('has every section, with the expected counts', () => {
    // B: 46 ward items + 6 theatre items moved to per-piece pricing (3 Dec).
    // E: +12 CHECK lines still open from dosing batch 1 (7 Dec, docs/dosing-review/batch-1.md).
    // E: +9 CHECK lines still open from dosing batch 2 (7 Dec, docs/dosing-review/batch-2.md).
    // E: +1 gabapentin kidney dosing, three sources disagree (9 Dec): a pharmacist picks one.
    // E: -3 Ampiclox child dose, Tothema child cap, gentian violet: settled by the owner (20 Dec).
    // E: all 149 settled by the owner on 21 Dec 2026 ("keep all defaults and allow the prescriber to
    //    edit in all medications"; gabapentin = the dosing library's kidney table; naloxone child IV
    //    default = the postoperative dose). Section E is empty until a new `// CHECK:` is added.
    expect(SIGNOFF_ITEM_COUNTS).toEqual({ A: 12, B: 52, C: 373, D: 47, F: 36 });
    const bySection = SIGNOFF_ITEMS.reduce<Record<string, number>>((a, i) => ({ ...a, [i.section]: (a[i.section] ?? 0) + 1 }), {});
    expect(bySection).toEqual(SIGNOFF_ITEM_COUNTS);
  });

  it('every item is well formed and every id unique', () => {
    const ids = new Set<string>();
    for (const i of SIGNOFF_ITEMS) {
      expect(i.id).toMatch(/^(tube|price|fee|q|dose|rx):/);
      expect(ids.has(i.id)).toBe(false);
      ids.add(i.id);
      expect(i.title.trim()).not.toBe('');
      expect(i.current.trim()).not.toBe('');
      expect(['ok_change', 'price', 'fee']).toContain(i.answerType);
      if (i.answerType !== 'ok_change') expect(i.provisional).toBeGreaterThan(0);
    }
  });

  it('ids are keys from the source, not positions', () => {
    for (const id of ['tube:esr', 'price:IV-001', 'price:GEN-017', 'fee:ph-hand-001', 'fee:trauma-scalp-001', 'fee:im-chest-001',
      'q:plastic-hand:cleft-timings', 'rx:universal', 'rx:alt:nsaid', 'rx:remedy:bleeding', 'rx:adrenaline:child-6-12-years']) {
      expect(SIGNOFF_ITEMS.some(i => i.id === id)).toBe(true);
    }
    for (const i of SIGNOFF_ITEMS.filter(x => x.section === 'E')) expect(i.id).toMatch(/^dose:[A-Za-z]+:[a-z0-9-]+:[0-9a-f]{8}(-\d+)?$/);
    expect(item('tube:esr').flagged).toBe(true);
  });

  it('every consumable price is a ward item with a provisional price, at the catalogue price', () => {
    for (const i of SIGNOFF_ITEMS.filter(x => x.section === 'B')) {
      const c = getConsumableById(i.catalogueId!);
      expect(c, i.id).toBeDefined();
      expect(c!.priceToConfirm).toBe(true);
      expect(i.provisional).toBe(c!.unitPrice);
    }
  });

  it('every procedure fee is matched to its catalogue entry (same name and default fee)', () => {
    expect(UNMATCHED_FEES).toEqual([]);
    for (const i of SIGNOFF_ITEMS.filter(x => x.section === 'C')) {
      const p = getProcedureById(i.catalogueId!);
      expect(p, i.id).toBeDefined();
      expect(i.id).toBe(`fee:${p!.id}`);
      expect(p!.name.toLowerCase()).toBe(i.title.toLowerCase());
      expect(i.provisional).toBe(p!.defaultFee);
      expect(p!.feeToConfirm).toBe(true);
    }
  });

  // Re-running the generator gives the same file (ids stable). Needs the stage5-inputs folder beside the repo.
  const inputs = resolve(__dirname, '../../../../../stage5-inputs');
  it.skipIf(!existsSync(inputs))('re-generating gives the same items', () => {
    const repo = resolve(__dirname, '../../../..');
    const out = execFileSync(process.execPath, [join(repo, 'scripts', 'build-signoff-items.mjs'), '--check', '--inputs', inputs], { encoding: 'utf8' });
    expect(out).toMatch(/up to date/);
  });
});

describe('answers: checking', () => {
  it('needs text for a change, a positive whole price, and not-offered only for fees', () => {
    const q = item('rx:alt:nsaid');
    const fee = item('fee:ph-hand-001');
    const price = item('price:IV-001');
    expect(checkAnswer(q, { kind: 'agree' })).toEqual({ kind: 'agree' });
    expect(() => checkAnswer(q, { kind: 'change', text: '  ' })).toThrow(SignoffAnswerError);
    expect(checkAnswer(q, { kind: 'change', text: ' ibuprofen ' })).toEqual({ kind: 'change', text: 'ibuprofen' });
    expect(() => checkAnswer(q, { kind: 'price', value: 5 })).toThrow(SignoffAnswerError);
    expect(() => checkAnswer(price, { kind: 'price', value: 0 })).toThrow(SignoffAnswerError);
    expect(() => checkAnswer(price, { kind: 'price', value: 12.5 })).toThrow(SignoffAnswerError);
    expect(() => checkAnswer(price, { kind: 'not_offered' })).toThrow(SignoffAnswerError);
    expect(checkAnswer(fee, { kind: 'not_offered' })).toEqual({ kind: 'not_offered' });
    expect(checkAnswer(price, { kind: 'price', value: 2000 })).toEqual({ kind: 'price', value: 2000 });
  });
});

describe('answers: state transitions', () => {
  const price = item('price:IV-001');

  it('draft -> submitted -> changed (draft, history kept, old answer still applies) -> re-submitted', () => {
    const d = saveDraft(undefined, price, { kind: 'price', value: 2000 }, owner, T0);
    expect(d).toMatchObject({ id: 'price:IV-001', itemId: 'price:IV-001', section: 'B', status: 'draft', value: 2000, answeredBy: 'u-owner', history: [] });
    expect(appliedAnswer(d)).toBeNull();

    const s = submitAnswer(d, owner, T1);
    expect(s).toMatchObject({ status: 'submitted', submittedBy: 'u-owner', submittedAt: T1 });
    expect(appliedAnswer(s)).toMatchObject({ kind: 'price', value: 2000 });
    expect(submitAnswer(s, owner, T2)).toBe(s);
    expect(saveDraft(s, price, { kind: 'price', value: 2000 }, owner, T2)).toBe(s);

    const c = saveDraft(s, price, { kind: 'price', value: 2500 }, owner, T2);
    expect(c).toMatchObject({ status: 'draft', value: 2500, submittedAt: null });
    expect(c.history).toHaveLength(1);
    expect(c.history[0]).toMatchObject({ kind: 'price', value: 2000, submittedAt: T1, replacedAt: T2 });
    expect(appliedAnswer(c)).toMatchObject({ value: 2000 });

    const c2 = saveDraft(c, price, { kind: 'price', value: 2600 }, owner, T2);
    expect(c2.history).toHaveLength(1);

    const r = submitAnswer(c2, owner, T3);
    expect(r).toMatchObject({ status: 'submitted', value: 2600, submittedAt: T3 });
    expect(r.history).toHaveLength(1);
    expect(appliedAnswer(r)).toMatchObject({ value: 2600 });
  });

  it('undo restores the last submitted answer; a never-submitted draft cannot be undone', () => {
    const s = submitAnswer(saveDraft(undefined, price, { kind: 'price', value: 2000 }, owner, T0), owner, T1);
    const c = saveDraft(s, price, { kind: 'price', value: 9000 }, owner, T2);
    const u = discardDraft(c, T3);
    expect(u).toMatchObject({ status: 'submitted', value: 2000, submittedAt: T1, history: [] });
    expect(() => discardDraft(saveDraft(undefined, price, { kind: 'price', value: 1 }, owner, T0), T1)).toThrow(SignoffAnswerError);
  });

  it('a change back to the submitted answer, submitted, does not add a duplicate to the history', () => {
    const s = submitAnswer(saveDraft(undefined, price, { kind: 'price', value: 2000 }, owner, T0), owner, T1);
    const back = saveDraft(saveDraft(s, price, { kind: 'price', value: 3000 }, owner, T2), price, { kind: 'price', value: 2000 }, owner, T2);
    const r = submitAnswer(back, owner, T3);
    expect(r).toMatchObject({ status: 'submitted', value: 2000, submittedAt: T1, history: [] });
  });

  it('clears the value with null (not undefined) when the kind changes, so the cloud row is cleared too', () => {
    const fee = item('fee:ph-hand-001');
    const d = saveDraft(saveDraft(undefined, fee, { kind: 'price', value: 600000 }, owner, T0), fee, { kind: 'not_offered' }, owner, T1);
    expect(d.value).toBeNull();
    expect(d.kind).toBe('not_offered');
  });

  it('isChange, filters and progress', () => {
    const q = item('rx:alt:nsaid');
    const agree = saveDraft(undefined, q, { kind: 'agree' }, owner, T0);
    const accept = saveDraft(undefined, price, { kind: 'price', value: price.provisional }, owner, T0);
    const other = submitAnswer(saveDraft(undefined, price, { kind: 'price', value: 1 }, owner, T0), owner, T1);
    expect(isChange(q, agree)).toBe(false);
    expect(isChange(price, accept)).toBe(false);
    expect(isChange(price, other)).toBe(true);
    expect(matchesFilter(price, undefined, 'unanswered')).toBe(true);
    expect(matchesFilter(price, other, 'changed')).toBe(true);
    expect(matchesFilter(q, agree, 'drafts')).toBe(true);
    const p = progress([q, price], new Map([[q.id, agree], [price.id, other]]));
    expect(p).toEqual({ total: 2, answered: 2, submitted: 1, drafts: 1, changed: 1 });
  });
});

describe('overrides: prices and fees applied once submitted', () => {
  const sub = (i: SignoffItem, input: Parameters<typeof saveDraft>[2]) => submitAnswer(saveDraft(undefined, i, input, owner, T0), owner, T1);

  it('only submitted answers count; a draft change keeps the submitted value', () => {
    const draft = saveDraft(undefined, item('price:IV-001'), { kind: 'price', value: 1800 }, owner, T0);
    expect(buildOverrides([draft]).prices).toEqual({});
    const s = sub(item('price:IV-001'), { kind: 'price', value: 1800 });
    expect(buildOverrides([s]).prices).toEqual({ 'IV-001': 1800 });
    const changed = saveDraft(s, item('price:IV-001'), { kind: 'price', value: 2500 }, owner, T2);
    expect(buildOverrides([changed]).prices).toEqual({ 'IV-001': 1800 });
  });

  it('a provisional-price consumable is billed at its provisional price (tagged to confirm), then at the confirmed price', () => {
    const cannula = getConsumableById('IV-001')!;
    expect(isBillableConsumable(cannula, EMPTY_OVERRIDES)).toBe(true);
    expect(billableConsumables(pickableConsumables(), EMPTY_OVERRIDES).find(c => c.id === 'IV-001'))
      .toMatchObject({ unitPrice: 1500, priceToConfirm: true });
    const o = buildOverrides([sub(item('price:IV-001'), { kind: 'price', value: 1800 })]);
    const billed = billableConsumables(pickableConsumables(), o).find(c => c.id === 'IV-001');
    expect(billed).toMatchObject({ unitPrice: 1800, priceToConfirm: false });
    expect(getEffectivePrice(cannula, o)).toBe(1800);
    // The catalogue itself is untouched.
    expect(getConsumableById('IV-001')!.unitPrice).toBe(1500);
    // Ordinary items are billed as before.
    const gown = getConsumableById('GLOVE-006')!;
    expect(isBillableConsumable(gown, EMPTY_OVERRIDES)).toBe(true);
    expect(getEffectivePrice(gown, o)).toBe(gown.unitPrice);
    // Items billed by size elsewhere stay out.
    const hidden = surgicalConsumables.find(c => c.hiddenFromBilling);
    if (hidden) expect(isBillableConsumable(hidden, o)).toBe(false);
  });

  it('a confirmed fee becomes the default fee, the range widened to include it', () => {
    const p = getProcedureById('ph-hand-001')!;
    const o = buildOverrides([sub(item('fee:ph-hand-001'), { kind: 'price', value: 800000 })]);
    expect(effectiveProcedure(p, o)).toMatchObject({ defaultFee: 800000, minFee: p.minFee, maxFee: 800000, feeToConfirm: false });
    expect(getEffectiveFee(p, o)).toBe(800000);
    expect(getEffectiveFee(p, EMPTY_OVERRIDES)).toBe(p.defaultFee);
  });

  it('"Not offered" takes the procedure off the pickers', () => {
    const o = buildOverrides([sub(item('fee:trauma-scalp-001'), { kind: 'not_offered' })]);
    expect(o.notOffered).toEqual({ 'trauma-scalp-001': true });
    const list = offeredProcedures(surgicalProcedures, o);
    expect(list.some(p => p.id === 'trauma-scalp-001')).toBe(false);
    expect(list).toHaveLength(surgicalProcedures.length - 1);
    expect(offeredProcedures(surgicalProcedures, EMPTY_OVERRIDES)).toHaveLength(surgicalProcedures.length);
  });

  it('clinical, dose and reaction answers do not touch prices', () => {
    const o = buildOverrides([sub(item('rx:alt:nsaid'), { kind: 'change', text: 'x' }), sub(item('tube:esr'), { kind: 'agree' })]);
    expect(o).toEqual({ prices: {}, fees: {}, notOffered: {} });
  });
});

describe('CSV export', () => {
  it('one row per answered item, quoted, with the history and formula cells defused', () => {
    const price = item('price:IV-001');
    const q = item('rx:alt:nsaid');
    const s = submitAnswer(saveDraft(undefined, price, { kind: 'price', value: 2000 }, owner, T0), owner, T1);
    const c = saveDraft(s, price, { kind: 'price', value: 2500 }, owner, T2);
    const qa = saveDraft(undefined, q, { kind: 'change', text: '=ibuprofen, "400 mg"' }, owner, T0);
    const answers = new Map<string, OwnerSignoffAnswer>([[price.id, c], [q.id, qa]]);
    const csv = answersCsv(SIGNOFF_ITEMS, answers);
    const lines = csv.trim().split('\r\n');
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatch(/^Section,Item id,Group,Item,Current value,Answer,Amount \(NGN\),Text/);
    expect(lines[1]).toContain('price:IV-001');
    expect(lines[1]).toContain(',2500,');
    expect(lines[1]).toContain('draft');
    expect(lines[1]).toContain('₦2,000 (submitted 2026-12-01)');
    expect(lines[2]).toContain(`"'=ibuprofen, ""400 mg"""`);
    expect(answersCsv(SIGNOFF_ITEMS, new Map(), true).trim().split('\r\n')).toHaveLength(SIGNOFF_ITEMS.length + 1);
  });

  it('PDF text keeps to the built-in fonts', () => {
    expect(pdfSafe('₦1,500 → ≥ 2 µg')).toBe('NGN 1,500 -> >= 2 microg');
  });
});

describe('sync: who pushes an answer', () => {
  it('only the device of the person who wrote it', () => {
    const a = { answeredBy: 'u-owner', submittedBy: 'u-owner' };
    expect(mayPushSignoffAnswer({ appUserId: 'u-owner', authUserId: 'x', isAdmin: true }, a)).toBe(true);
    expect(mayPushSignoffAnswer({ appUserId: 'u-nurse', authUserId: 'y', isAdmin: false }, a)).toBe(false);
    expect(mayPushSignoffAnswer(null, a)).toBe(false);
  });
});
