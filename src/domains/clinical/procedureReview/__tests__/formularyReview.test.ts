/** The wound review suggests and records dressings from the unit's wound formulary. */
import { describe, expect, it } from 'vitest';
import { planLines } from '../planBuilder';
import { woundCareReview } from '../procedures/wound/woundCareReview';
import { WOUND_DRESSING, suggestDressingPicks } from '../core/wound';
import { planFor } from './fixtures';

const text = (p: ReturnType<typeof planFor>) => planLines(p.plan).map(x => x.line.text).join('\n');
const base = { 'core.wound_aetiology': 'traumatic' };

describe('wound review: the unit formulary', () => {
  it('plans Hera wound gel for a dry bed and honey gauze for slough', () => {
    const dry = text(planFor(woundCareReview, 'follow_up', { ...base, 'core.wound_tissue': ['granulation'], 'core.wound_exudate': 'light' }));
    expect(dry).toMatch(/Cleanse with Wound-Clex spray; primary: Hera wound gel \(dry bed\); secure with Coban self-adherent bandage/);
    const slough = text(planFor(woundCareReview, 'follow_up', { ...base, 'core.wound_tissue': ['slough'], 'core.wound_exudate': 'light' }));
    expect(slough).toMatch(/primary: Wound-care honey gauze \(sloughy bed\)/);
    expect(slough).not.toMatch(/Hydrocolloid|Alginate|Foam dressing/);
  });

  it('offers Stopain at pain 4/10 or more, and warns about Coban on an ischaemic limb', () => {
    const p = text(planFor(woundCareReview, 'follow_up', { ...base, 'core.wound_tissue': ['granulation'], 'core.wound_exudate': 'none', 'core.pain_score': 6, 'core.perfusion': 'poor' }));
    expect(p).toMatch(/^Stopain spray before the change \(pain 6\/10\)/m);
    expect(p).toMatch(/Ischaemic limb: No stretch over an ischaemic limb/);
    const calm = text(planFor(woundCareReview, 'follow_up', { ...base, 'core.wound_tissue': ['granulation'], 'core.wound_exudate': 'none', 'core.pain_score': 3 }));
    expect(calm).not.toMatch(/Stopain/);
  });

  it('"Current dressing" offers the formulary as quick picks and highlights the suggestion', () => {
    const f = WOUND_DRESSING.fields.find(x => x.id === 'core.current_dressing')!;
    expect(f.kind).toBe('text');
    expect(f.quickPicks!.map(o => o.label)).toEqual(['Wound-Clex spray', 'Wound-care honey gauze', 'Hera wound gel', 'Coban self-adherent bandage']);
    expect(suggestDressingPicks({ 'core.wound_tissue': ['granulation'], 'core.wound_exudate': 'none' })!.values).toContain('hera_gel');
    const s = suggestDressingPicks({ 'core.wound_tissue': ['slough'], 'core.pain_score': 5 })!;
    expect(s.values).toContain('honey_gauze');
    expect(s.note).toMatch(/offer Stopain spray/);
    expect(suggestDressingPicks({})).toBeNull();
  });
});
