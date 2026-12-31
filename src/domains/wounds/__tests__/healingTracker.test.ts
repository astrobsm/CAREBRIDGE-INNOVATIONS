/**
 * Wound healing tracker (owner request 30 Dec 2026). Fictional data only.
 */
import { describe, expect, it } from 'vitest';
import type { WoundAssessment } from '../monitorTypes';
import { areaPoints, HEALING_TRACKER_CONFIRMED, HEALING_TRACKER_RULES, sortRows, trackWound } from '../services/healingTracker';

const NOW = new Date('2026-12-30T10:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000).toISOString();
let n = 0;
const a = (daysAgo: number, area: number | null, extra: Partial<WoundAssessment> = {}): WoundAssessment => ({
  id: `as-${++n}`, woundId: 'w-1', patientId: 'pt-a', assessedAt: ago(daysAgo),
  areaCm2: area, createdAt: ago(daysAgo), updatedAt: ago(daysAgo), ...extra,
});
const wound = { id: 'w-1', patientId: 'pt-a', status: 'active' as const };
const ids = (r: ReturnType<typeof trackWound>) => r.flags.map(f => f.id);

describe('healing tracker', () => {
  it('is DRAFT until the owner confirms it', () => {
    expect(HEALING_TRACKER_CONFIRMED).toBe(false);
  });

  it('uses the traced area, else length x width (marked), oldest first', () => {
    const pts = areaPoints([a(2, null, { lengthCm: 4, widthCm: 2.5 }), a(10, 12)]);
    expect(pts.map(p => [p.area, p.source])).toEqual([[12, 'traced'], [10, 'lxw']]);
    expect(trackWound(wound, [a(2, null, { lengthCm: 4, widthCm: 2.5 }), a(10, 12)], NOW).mixedSources).toBe(true);
  });

  it('works out % smaller since the first measurement', () => {
    const r = trackWound(wound, [a(10, 20), a(3, 15)], NOW);
    expect(r.pctSmaller).toBeCloseTo(25);
    expect(r.baselineArea).toBe(20);
    expect(r.latestArea).toBe(15);
  });

  it('amber when less than 40% smaller at about 4 weeks', () => {
    const r = trackWound(wound, [a(30, 20), a(2, 14)], NOW); // 28 days: 30% smaller
    expect(ids(r)).toContain('under_40_at_4wk');
    expect(r.flags.find(f => f.id === 'under_40_at_4wk')!.level).toBe('amber');
    expect(ids(trackWound(wound, [a(30, 20), a(2, 10)], NOW))).not.toContain('under_40_at_4wk'); // 50% smaller
    expect(ids(trackWound(wound, [a(15, 20), a(2, 19)], NOW))).not.toContain('under_40_at_4wk'); // not 4 weeks yet
  });

  it('red at 12 weeks not healed, with the biopsy prompt', () => {
    const r = trackWound(wound, [a(90, 20), a(5, 8)], NOW);
    const f = r.flags.find(x => x.id === 'not_healed_12wk')!;
    expect(f.level).toBe('red');
    expect(f.text).toMatch(/biopsy/);
    expect(f.text).toMatch(/Marjolin/);
    expect(HEALING_TRACKER_RULES.biopsyAfterDays).toBe(84);
  });

  it('red when 25% or more bigger between the last two measurements', () => {
    expect(ids(trackWound(wound, [a(10, 10), a(3, 12.5)], NOW))).toContain('growing');
    expect(ids(trackWound(wound, [a(10, 10), a(3, 12)], NOW))).not.toContain('growing');
  });

  it('every percentage in the growth flag is from the first measurement; the last step is in cm2', () => {
    const f = trackWound(wound, [a(20, 10), a(10, 4), a(3, 6)], NOW).flags.find(x => x.id === 'growing')!;
    expect(f.text).toMatch(/4\.0 cm² to 6\.0 cm²/);
    expect(f.text).toMatch(/now 40% smaller than at the first measurement/);
    expect(f.text).toMatch(/was 60% smaller than at the first measurement/);
    expect(f.text).not.toMatch(/50%/); // 4 to 6 cm2 is never shown as a % of the previous area
  });

  it('amber when not measured or photographed for 14 days; a photo counts', () => {
    expect(ids(trackWound(wound, [a(20, 10)], NOW))).toContain('not_measured');
    const photoOnly = a(3, null, { photos: [{ id: 'ph-1', takenAt: ago(3) }] });
    expect(ids(trackWound(wound, [a(20, 10), photoOnly], NOW))).not.toContain('not_measured');
    expect(trackWound(wound, [], NOW).flags.map(f => f.id)).toEqual(['not_measured']);
  });

  it('a healed wound has no flags', () => {
    expect(trackWound(wound, [a(100, 20), a(30, 0)], NOW).flags).toEqual([]);
    expect(trackWound({ ...wound, status: 'healed' }, [a(100, 20), a(30, 4)], NOW).healed).toBe(true);
  });

  it('a blank area is never read as healed', () => {
    const r = trackWound(wound, [a(10, 12), a(2, null)], NOW);
    expect(r.healed).toBe(false);
    expect(r.latestArea).toBe(12);
  });

  it('sorts red first, then amber, then the rest', () => {
    const rows = sortRows([
      { flags: [], daysInCare: 5 },
      { flags: [{ id: 'not_measured' as const, level: 'amber' as const, text: '' }], daysInCare: 20 },
      { flags: [{ id: 'growing' as const, level: 'red' as const, text: '' }], daysInCare: 3 },
    ]);
    expect(rows.map(r => r.daysInCare)).toEqual([3, 20, 5]);
  });

  it('never names the drafting tool', () => {
    expect(JSON.stringify(trackWound(wound, [a(100, 20), a(30, 25), a(20, 32)], NOW))).not.toMatch(/Claude|\bAI\b/);
  });
});
