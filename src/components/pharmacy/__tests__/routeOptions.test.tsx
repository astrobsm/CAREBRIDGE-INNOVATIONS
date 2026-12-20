/**
 * Every route on every prescribing screen (owner request 20 Dec 2026): oral,
 * topical, IM, SC, IV, intrathecal and the rest, the drug's usual ones first.
 */
import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { readFileSync } from 'fs';
import RouteOptions from '../RouteOptions';
import { ALL_PRESCRIBING_ROUTES, ROUTE_LABELS, routeGroups } from '../../../data/dosing/routes';

const html = (p: Parameters<typeof RouteOptions>[0]) => renderToStaticMarkup(<div><RouteOptions {...p} /></div>);

describe('routes', () => {
  it('the full list has the routes the owner named, each once and labelled', () => {
    for (const r of ['oral', 'topical', 'intramuscular', 'subcutaneous', 'intravenous', 'intrathecal', 'epidural']) expect(ALL_PRESCRIBING_ROUTES).toContain(r);
    expect(new Set(ALL_PRESCRIBING_ROUTES).size).toBe(ALL_PRESCRIBING_ROUTES.length);
    for (const r of ALL_PRESCRIBING_ROUTES) expect(ROUTE_LABELS[r], r).toBeTruthy();
  });

  it("the drug's usual routes come first, then every other route", () => {
    const g = routeGroups(['intravenous', 'intramuscular', 'intravenous']);
    expect(g.usual).toEqual(['intravenous', 'intramuscular']);
    expect(g.others).toContain('intrathecal');
    expect(g.others).not.toContain('intravenous');
    const h = html({ usual: ['oral'] });
    expect(h.indexOf('Usual for this drug')).toBeLessThan(h.indexOf('All other routes'));
    expect(h).toContain('Intrathecal (IT)');
  });

  it('no usual routes: one list of every route', () => {
    const h = html({});
    expect(h).not.toContain('optgroup');
    expect((h.match(/<option/g) ?? []).length).toBe(ALL_PRESCRIBING_ROUTES.length);
  });

  it('post-op codes: IV saved as iv; an old saved value stays selectable', () => {
    const h = html({ usual: ['intravenous'], routeValue: r => ({ intravenous: 'iv' } as Record<string, string>)[r] ?? r, current: 'per os' });
    expect(h).toContain('value="iv"');
    expect(h).toContain('value="per os"');
  });

  it.each([
    'src/domains/pharmacy/pages/PharmacyPage.tsx',
    'src/components/clinical/EnhancedTreatmentPlanCard.tsx',
    'src/domains/surgery/pages/PostOpNoteFormPage.tsx',
  ])('%s uses the full route list', (p) => {
    expect(readFileSync(p, 'utf8')).toContain('<RouteOptions');
  });
});
