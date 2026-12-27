/**
 * Recipe portions scaled to a count read as people say them: "1½ plates",
 * never "1½ × 1 plate" (seen in the care plan summary's meal plan, 27 Dec).
 */
import { describe, it, expect } from 'vitest';
import { scalePortionLabel } from '../planner/catalogue';

describe('scalePortionLabel', () => {
  it('counts a one-of label', () => {
    expect(scalePortionLabel('1 plate', 1.5)).toBe('1½ plates');
    expect(scalePortionLabel('1 plate', 1)).toBe('1 plate');
    expect(scalePortionLabel('1 plate', 0.5)).toBe('½ plate');
    expect(scalePortionLabel('1 wrap', 2)).toBe('2 wraps');
  });
  it('keeps a size word and makes the note per item', () => {
    expect(scalePortionLabel('1 medium plantain', 2)).toBe('2 medium plantains');
    expect(scalePortionLabel('1 large bowl (about 300 mL)', 1.5)).toBe('1½ large bowls (each about 300 mL)');
    expect(scalePortionLabel('1 serving (with 1 piece of meat)', 1.5)).toBe('1½ servings (each with 1 piece of meat)');
    expect(scalePortionLabel('1 cup (250 mL)', 2)).toBe('2 cups (250 mL)');
  });
  it('leaves other labels as a multiple', () => {
    expect(scalePortionLabel('5 balls (about 80 g)', 1.5)).toBe('1½ × 5 balls (about 80 g)');
  });
});
