/**
 * Free-text dose with the listed doses as tap-to-fill buttons (owner request
 * 20 Dec 2026), and no dose dropdown left on the prescribing screens.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import DoseChoices from '../DoseChoices';

const html = (p: Parameters<typeof DoseChoices>[0]) => renderToStaticMarkup(<DoseChoices {...p} />);

describe('DoseChoices', () => {
  it('lists the doses, marks the one in the box, and says any dose can be typed', () => {
    const h = html({ doses: ['500mg', '1g'], value: '1g', onPick: () => {} });
    expect(h).toContain('>500mg<');
    expect(h).toMatch(/aria-pressed="true"[^>]*>1g</);
    expect(h).toContain('type any dose in the box');
  });

  it('a suggested dose not in the list comes first, marked suggested', () => {
    const h = html({ doses: ['500mg', '1g'], value: '', suggested: '750mg', onPick: () => {} });
    expect(h.indexOf('750mg (suggested)')).toBeGreaterThan(-1);
    expect(h.indexOf('750mg')).toBeLessThan(h.indexOf('500mg'));
  });

  it('a typed dose that is not listed marks no button', () => {
    expect(html({ doses: ['500mg'], value: '650 mg', onPick: () => {} })).not.toContain('aria-pressed="true"');
  });

  it('nothing to list: nothing shown', () => {
    expect(html({ doses: [], value: '', onPick: () => {} })).toBe('');
  });
});

describe('prescribing screens: the dose is always a typed box', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  it.each([
    'src/domains/pharmacy/pages/PharmacyPage.tsx',
    'src/components/clinical/EnhancedTreatmentPlanCard.tsx',
    'src/domains/surgery/pages/PostOpNoteFormPage.tsx',
  ])('%s has no dose dropdown', (p) => {
    const s = read(p);
    expect(s).not.toMatch(/Select dose/);
    expect(s).toContain('<DoseChoices');
  });
});
