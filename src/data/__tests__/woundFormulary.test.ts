import { describe, expect, it } from 'vitest';
import {
  appendProduct, bedStatesFrom, COBAN_CAUTION, dressingPlainText, dressingPlanText, DRESSING_QUICK_PICKS,
  formularyByRole, STOPAIN_PAIN_THRESHOLD, suggestDressings, THEATRE_LAVAGE, WOUND_FORMULARY,
} from '../woundFormulary';

const names = (xs: { product: { name: string } }[]) => xs.map(x => x.product.name);

describe('wound formulary', () => {
  it('holds exactly the unit products, by role', () => {
    expect(WOUND_FORMULARY.map(p => p.name)).toEqual([
      'Wound-Clex spray', 'Wound-care honey gauze', 'Hera wound gel', 'Coban self-adherent bandage', 'Stopain spray',
    ]);
    expect(formularyByRole('primary').map(p => p.id)).toEqual(['honey_gauze', 'hera_gel']);
    expect(formularyByRole('secondary')[0].cautions).toContain(COBAN_CAUTION);
    expect(COBAN_CAUTION).toMatch(/no stretch over an ischaemic limb/i);
    expect(DRESSING_QUICK_PICKS.map(p => p.id)).not.toContain('stopain');
    expect(THEATRE_LAVAGE).toBe('Normal saline');
  });

  it('suggests Hera gel for a dry bed and honey gauze for slough, wet or infected beds', () => {
    expect(names(suggestDressings({ beds: ['dry'] }).primary)).toEqual(['Hera wound gel']);
    for (const bed of ['slough', 'wet', 'infected'] as const) {
      expect(names(suggestDressings({ beds: [bed] }).primary)).toEqual(['Wound-care honey gauze']);
    }
    // Slough wins over "dry": one primary, honey.
    expect(names(suggestDressings({ beds: ['dry', 'slough'] }).primary)).toEqual(['Wound-care honey gauze']);
    expect(suggestDressings({ beds: [] }).primary).toEqual([]);
  });

  it('always cleanses with Wound-Clex and secures with Coban', () => {
    const s = suggestDressings({ beds: ['wet'] });
    expect(s.cleanse.product.name).toBe('Wound-Clex spray');
    expect(names(s.secondary)).toEqual(['Coban self-adherent bandage']);
    expect(s.cautions).toEqual([COBAN_CAUTION]);
    expect(suggestDressings({ beds: ['wet'], ischaemic: true }).cautions[0]).toMatch(/^Ischaemic limb: .*No stretch/);
  });

  it(`offers Stopain only at pain ${STOPAIN_PAIN_THRESHOLD}/10 or more`, () => {
    expect(suggestDressings({ beds: ['dry'], painScore: 3 }).analgesia).toEqual([]);
    expect(suggestDressings({ beds: ['dry'], painScore: null }).analgesia).toEqual([]);
    expect(names(suggestDressings({ beds: ['dry'], painScore: 4 }).analgesia)).toEqual(['Stopain spray']);
    expect(names(suggestDressings({ beds: [], painScore: 9 }).analgesia)).toEqual(['Stopain spray']);
  });

  it('reads the bed state from monitor findings', () => {
    expect(bedStatesFrom({})).toEqual([]);
    expect(bedStatesFrom({ tissueTypes: ['granulation'], exudateAmount: 'light' })).toEqual(['dry']);
    expect(bedStatesFrom({ tissueTypes: ['granulation', 'slough'] })).toEqual(['slough']);
    expect(bedStatesFrom({ sloughPct: 0, necroticPct: 12 })).toEqual(['slough']);
    expect(bedStatesFrom({ exudateAmount: 'heavy' })).toEqual(['wet']);
    expect(bedStatesFrom({ infected: true, exudateAmount: 'moderate', tissueTypes: ['Slough'] })).toEqual(['infected', 'slough', 'wet']);
  });

  it('writes the plan line and the plain-words line', () => {
    const s = suggestDressings({ beds: ['slough'], painScore: 6 });
    expect(dressingPlanText(s)).toBe('Stopain spray before the change (pain 6/10); Cleanse with Wound-Clex spray; primary: Wound-care honey gauze (sloughy bed); secure with Coban self-adherent bandage');
    expect(dressingPlainText(s)).toMatch(/^Stopain numbing spray .* then the wound is cleaned with Wound-Clex .* honey gauze .* Coban/);
  });

  it('adds a product to a free-text dressing without repeating it', () => {
    expect(appendProduct('', 'Hera wound gel')).toBe('Hera wound gel');
    expect(appendProduct('Hera wound gel', 'Coban self-adherent bandage')).toBe('Hera wound gel + Coban self-adherent bandage');
    expect(appendProduct('hera wound gel + foam', 'Hera wound gel')).toBe('hera wound gel + foam');
  });
});
