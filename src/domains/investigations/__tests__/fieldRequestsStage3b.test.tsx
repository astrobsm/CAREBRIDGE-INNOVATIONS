/**
 * Stage 3b of "Not available" / "Request" (owner, 26 Dec 2026): the nutrition
 * planner's record results.
 * Fictional data.
 */
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { requestTestsFor } from '../fieldRequests';
import { collectRequested, withStatus } from '../fieldStatus';
import { FieldStatusChips } from '../components/FieldStatusChips';
import { NUTRITION_LAB_KEYS } from '../../nutrition/mealPlan/recordLabs';
import { NUTRITION_LAB_LABEL, requestableNutritionLabs } from '../../nutrition/pages/planner/RecordLabStrip';

describe('nutrition planner record results', () => {
  it('maps every nutrition result to a catalogue test', () => {
    const want: Record<string, string> = {
      albumin: 'albumin', glucose: 'rbg', hba1c: 'hba1c', creatinine: 'creatinine', egfr: 'egfr', urea: 'urea',
      k: 'electrolytes', na: 'electrolytes', phosphate: 'phosphate', magnesium: 'magnesium', hb: 'hb',
    };
    for (const key of NUTRITION_LAB_KEYS) {
      const codes = requestTestsFor({ id: `nutrition.${key}`, label: NUTRITION_LAB_LABEL[key], kind: 'number' })?.map(t => t.code);
      expect(codes, key).toEqual([want[key]]);
    }
  });

  it('offers missing and out-of-date results, not current ones', () => {
    const out = requestableNutritionLabs([{ key: 'albumin' }, { key: 'hb', stale: true }]);
    expect(out.find(o => o.key === 'albumin')).toBeUndefined();
    expect(out.find(o => o.key === 'hb')).toEqual({ key: 'hb', stale: true });
    expect(out.find(o => o.key === 'egfr')).toEqual({ key: 'egfr', stale: false });
    expect(out).toHaveLength(NUTRITION_LAB_KEYS.length - 1);
  });

  it('shows Request without Not available when there is no value box', () => {
    const html = renderToStaticMarkup(
      <FieldStatusChips field={{ id: 'nutrition.albumin', label: 'Albumin', kind: 'number' }} status={null} hasValue={false}
        onStatus={() => {}} offerNotAvailable={false} />,
    );
    expect(html).toContain('fs-req-nutrition.albumin');
    expect(html).not.toContain('Not available');
  });

  it('collects sodium and potassium as one electrolytes request', () => {
    let map: Record<string, unknown> = {};
    map = withStatus(map, 'nutrition.na', { kind: 'req', codes: ['electrolytes'] });
    map = withStatus(map, 'nutrition.k', { kind: 'req', codes: ['electrolytes'] });
    expect(collectRequested(map)).toEqual([{ code: 'electrolytes', fieldIds: ['nutrition.na', 'nutrition.k'] }]);
  });
});

