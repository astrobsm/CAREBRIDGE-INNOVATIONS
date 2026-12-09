/** Quick prescription packs (packs/quickPacks.ts). Fictional patients only. */
import { describe, expect, it } from 'vitest';
import { drugRecord } from '../../../../data/dosing';
import {
  ANTIBIOTIC_FOOTER, BURN_NOTE, buildPack, capriniBand, CHILD_NOTE, conflicts, guessCancer, guessGustilo3, guessInfection, INFECTION_LABELS,
  packDraft, packDrugNames, PACK_RULES, toggleRow, type InfectionType, type PackInputs, type PackRow, type SafetyAnswers,
} from '../quickPacks';

const Y = { answer: 'yes' as const };
const adult = (o: Partial<PackInputs> = {}): PackInputs => ({ ageYears: 40, weightKg: 70, answers: {}, ...o });
const rowOf = (rows: PackRow[], id: string) => {
  const r = rows.find(x => x.id === id);
  if (!r) throw new Error(`no row ${id}`);
  return r;
};
const allPacks = (i: PackInputs) => [
  ...buildPack('analgesics', i).rows,
  ...(Object.keys(INFECTION_LABELS) as InfectionType[]).flatMap(infection => buildPack('antibiotics', { ...i, infection }).rows),
  ...buildPack('vte', { ...i, vteBand: 'highest' }).rows,
];

describe('quick packs: nothing pre-ticked', () => {
  it('a pack has no ticked state at all; suggested rows are only marked', () => {
    const rows = allPacks(adult({ pain: 'severe' }));
    expect(rows.length).toBeGreaterThan(10);
    for (const r of rows) expect(Object.keys(r)).not.toContain('ticked');
    expect(rows.some(r => r.suggested)).toBe(true);
  });

  it('toggleRow starts from an empty set and never ticks a disabled row', () => {
    const rows = buildPack('analgesics', adult({ answers: { renal: Y } })).rows;
    expect(toggleRow(rows, new Set(), 'ibuprofen').size).toBe(0);
    expect([...toggleRow(rows, new Set(), 'paracetamol')]).toEqual(['paracetamol']);
  });
});

describe('quick packs: exclusive groups', () => {
  const a = buildPack('analgesics', adult()).rows;
  it('one NSAID', () => {
    let t = toggleRow(a, new Set(), 'ibuprofen');
    t = toggleRow(a, t, 'diclofenac_im');
    expect([...t]).toEqual(['diclofenac_im']);
  });
  it('one opioid', () => {
    let t = toggleRow(a, new Set(['paracetamol']), 'tramadol');
    t = toggleRow(a, t, 'morphine');
    expect([...t].sort()).toEqual(['morphine', 'paracetamol']);
  });
  it('one prophylactic antibiotic', () => {
    const p = buildPack('antibiotics', adult({ infection: 'surgical_prophylaxis' })).rows;
    let t = toggleRow(p, new Set(), 'cefuroxime_induction');
    t = toggleRow(p, t, 'clindamycin_induction');
    expect([...t]).toEqual(['clindamycin_induction']);
  });
  it('one anticoagulant (mechanical prophylaxis alongside)', () => {
    const v = buildPack('vte', adult({ vteBand: 'high' })).rows;
    let t = toggleRow(v, new Set(['stockings']), 'enoxaparin');
    t = toggleRow(v, t, 'ufh');
    expect([...t].sort()).toEqual(['stockings', 'ufh']);
  });
  it('one regimen: ceftriaxone with metronidazole, or meropenem; clindamycin with either', () => {
    const n = buildPack('antibiotics', adult({ infection: 'necrotising' })).rows;
    let t = toggleRow(n, new Set(), 'ceftriaxone');
    t = toggleRow(n, t, 'metronidazole');
    t = toggleRow(n, t, 'clindamycin_nec');
    expect([...t].sort()).toEqual(['ceftriaxone', 'clindamycin_nec', 'metronidazole']);
    t = toggleRow(n, t, 'meropenem');
    expect([...t].sort()).toEqual(['clindamycin_nec', 'meropenem']);
    expect(conflicts(rowOf(n, 'ceftriaxone'), rowOf(n, 'metronidazole'))).toBe(false);
  });
});

describe('quick packs: penicillin allergy', () => {
  const pen = adult({ answers: { allergy_penicillin: Y } });
  it('disables co-amoxiclav and cloxacillin with the reason', () => {
    const bite = rowOf(buildPack('antibiotics', { ...pen, infection: 'bite' }).rows, 'coamoxiclav');
    expect(bite.disabled).toBe(true);
    expect(bite.reasons.join(' ')).toMatch(/Penicillin allergy/);
    for (const [inf, id] of [['mild_ssti', 'cloxacillin'], ['severe_ssti', 'cloxacillin_iv']] as const) {
      const r = rowOf(buildPack('antibiotics', { ...pen, infection: inf }).rows, id);
      expect(r.disabled).toBe(true);
      expect(r.suggested).toBe(false);
    }
  });
  it('suggests clindamycin instead', () => {
    expect(rowOf(buildPack('antibiotics', { ...pen, infection: 'surgical_prophylaxis' }).rows, 'clindamycin_induction').suggested).toBe(true);
    expect(rowOf(buildPack('antibiotics', { ...pen, infection: 'surgical_prophylaxis' }).rows, 'cefuroxime_induction').suggested).toBe(false);
    expect(rowOf(buildPack('antibiotics', { ...pen, infection: 'mild_ssti' }).rows, 'clindamycin').suggested).toBe(true);
    expect(rowOf(buildPack('antibiotics', { ...pen, infection: 'severe_ssti' }).rows, 'clindamycin_iv').suggested).toBe(true);
  });
  it('without the allergy: cefuroxime at induction is suggested, co-amoxiclav allowed', () => {
    const p = buildPack('antibiotics', adult({ infection: 'surgical_prophylaxis' })).rows;
    expect(rowOf(p, 'cefuroxime_induction')).toMatchObject({ suggested: true, dose: '1.5 g', route: 'intravenous' });
    expect(rowOf(buildPack('antibiotics', adult({ infection: 'bite' })).rows, 'coamoxiclav')).toMatchObject({ disabled: false, dose: '625 mg', duration: '5 days' });
  });
  it('a cephalosporin is a caution (allowed) with a penicillin allergy', () => {
    const c = rowOf(buildPack('antibiotics', { ...pen, infection: 'open_fracture' }).rows, 'cefuroxime');
    expect(c.disabled).toBe(false);
    expect(c.cautions.join(' ')).toMatch(/cross-reactivity/);
  });
});

describe('quick packs: NSAIDs', () => {
  const nsaids = ['ibuprofen', 'diclofenac_oral', 'diclofenac_im'];
  it.each([
    ['kidney impairment', { renal: Y }, PACK_RULES.nsaidRenal],
    ['peptic ulcer', { peptic_ulcer: Y }, 'Peptic ulcer'],
    ['pregnancy', { pregnancy: Y }, PACK_RULES.nsaidPregnancy],
  ] as Array<[string, SafetyAnswers, string]>)('disabled with %s', (_l, answers, reason) => {
    const rows = buildPack('analgesics', adult({ answers, pain: 'moderate' })).rows;
    for (const id of nsaids) {
      const r = rowOf(rows, id);
      expect(r.disabled).toBe(true);
      expect(r.suggested).toBe(false);
      expect(r.reasons.join(' ')).toContain(reason);
    }
    expect(rowOf(rows, 'paracetamol').disabled).toBe(false);
  });
  it('an eGFR under 30 counts as kidney impairment', () => {
    expect(rowOf(buildPack('analgesics', adult({ egfr: 22 })).rows, 'ibuprofen').disabled).toBe(true);
  });
});

describe('quick packs: bleeding risk', () => {
  it('disables anticoagulants but not stockings or mobilisation', () => {
    const v = buildPack('vte', adult({ vteBand: 'highest', bleedingRisk: true })).rows;
    for (const id of ['enoxaparin', 'ufh']) {
      expect(rowOf(v, id).disabled).toBe(true);
      expect(rowOf(v, id).reasons).toContain(PACK_RULES.bleeding);
    }
    expect(rowOf(v, 'stockings')).toMatchObject({ disabled: false, suggested: true });
    expect(rowOf(v, 'mobilisation')).toMatchObject({ disabled: false, suggested: true });
  });
  it('a leg problem disables stockings only', () => {
    const v = buildPack('vte', adult({ vteBand: 'high', legProblem: true })).rows;
    expect(rowOf(v, 'stockings').disabled).toBe(true);
    expect(rowOf(v, 'enoxaparin').disabled).toBe(false);
  });
});

describe('quick packs: kidney impairment', () => {
  const renal = adult({ answers: { renal: Y } });
  it('enoxaparin 20 mg; UFH 5,000 units 12 hourly, suggested in preference', () => {
    const v = buildPack('vte', { ...renal, vteBand: 'high' }).rows;
    expect(rowOf(v, 'enoxaparin')).toMatchObject({ dose: '20 mg', frequency: 'Once daily', suggested: false });
    expect(rowOf(v, 'ufh')).toMatchObject({ dose: '5,000 units', frequency: '12 hourly', suggested: true });
  });
  it('without it: enoxaparin 40 mg, UFH 8 hourly', () => {
    const v = buildPack('vte', adult({ vteBand: 'high' })).rows;
    expect(rowOf(v, 'enoxaparin')).toMatchObject({ dose: '40 mg', suggested: true, route: 'subcutaneous' });
    expect(rowOf(v, 'ufh')).toMatchObject({ frequency: '8 hourly', suggested: false });
  });
  it('tramadol 12 hourly; morphine 2.5 mg', () => {
    const a = buildPack('analgesics', renal).rows;
    expect(rowOf(a, 'tramadol').frequency).toBe('12 hourly when needed');
    expect(rowOf(a, 'morphine').dose).toBe('2.5 mg');
    expect(rowOf(buildPack('analgesics', adult()).rows, 'tramadol').frequency).toBe('8 hourly when needed');
  });
});

describe('quick packs: 65 or older', () => {
  it('lower opioid doses and a PPI suggested with the NSAID', () => {
    const a = buildPack('analgesics', adult({ ageYears: 72, pain: 'moderate' })).rows;
    expect(rowOf(a, 'tramadol').dose).toBe('50 mg');
    expect(rowOf(a, 'morphine').dose).toBe('2.5 mg');
    expect(rowOf(a, 'ibuprofen').suggested).toBe(true);
    expect(rowOf(a, 'pantoprazole')).toMatchObject({ suggested: true, dose: '40 mg', frequency: 'Once daily' });
  });
  it('under 65: full doses, no PPI suggested', () => {
    const a = buildPack('analgesics', adult({ pain: 'moderate' })).rows;
    expect(rowOf(a, 'tramadol').dose).toBe('50–100 mg');
    expect(rowOf(a, 'morphine').dose).toBe('5 mg');
    expect(rowOf(a, 'pantoprazole').suggested).toBe(false);
  });
});

describe('quick packs: pain level', () => {
  it('severe: morphine and lactulose; moderate: tramadol; mild: paracetamol only', () => {
    const s = buildPack('analgesics', adult({ pain: 'severe' })).rows;
    expect(rowOf(s, 'morphine').suggested).toBe(true);
    expect(rowOf(s, 'lactulose').suggested).toBe(true);
    expect(rowOf(s, 'tramadol').suggested).toBe(false);
    const m = buildPack('analgesics', adult({ pain: 'moderate' })).rows;
    expect(rowOf(m, 'tramadol').suggested).toBe(true);
    expect(rowOf(m, 'morphine').suggested).toBe(false);
    const mild = buildPack('analgesics', adult({ pain: 'mild' })).rows;
    expect(mild.filter(r => r.suggested).map(r => r.id)).toEqual(['paracetamol']);
  });
  it('the lactulose dose comes from the dosing engine', () => {
    const l = rowOf(buildPack('analgesics', adult({ pain: 'severe' })).rows, 'lactulose');
    expect(l.doseFrom).toBe('engine');
    expect(l.dose).not.toBe('');
  });
});

describe('quick packs: Caprini bands', () => {
  it('0 low, 1–2 moderate, 3–4 high, 5 or more highest', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(capriniBand)).toEqual(['low', 'moderate', 'moderate', 'high', 'high', 'highest', 'highest']);
    expect(capriniBand(undefined)).toBeNull();
  });
  it('low: mobilisation only; moderate: + stockings; high and highest: + an anticoagulant', () => {
    const sug = (vteBand: PackInputs['vteBand']) => buildPack('vte', adult({ vteBand })).rows.filter(r => r.suggested).map(r => r.id);
    expect(sug('low')).toEqual(['mobilisation']);
    expect(sug('moderate')).toEqual(['mobilisation', 'stockings']);
    expect(sug('high')).toEqual(['mobilisation', 'stockings', 'enoxaparin']);
    expect(sug('highest')).toEqual(['mobilisation', 'stockings', 'enoxaparin']);
    expect(sug(null)).toEqual(['mobilisation']);
  });
});

describe('quick packs: nil by mouth', () => {
  it('parenteral routes; oral-only medicines disabled', () => {
    const a = buildPack('analgesics', adult({ nilByMouth: true, pain: 'severe' })).rows;
    expect(rowOf(a, 'paracetamol').route).toBe('intravenous');
    expect(rowOf(a, 'tramadol').route).toBe('intravenous');
    expect(rowOf(a, 'pantoprazole').route).toBe('intravenous');
    for (const id of ['ibuprofen', 'diclofenac_oral', 'lactulose']) {
      expect(rowOf(a, id).disabled).toBe(true);
      expect(rowOf(a, id).reasons).toContain(PACK_RULES.nilByMouth);
    }
    expect(rowOf(a, 'diclofenac_im').suggested).toBe(true);
    const m = buildPack('antibiotics', adult({ nilByMouth: true, infection: 'mild_ssti' })).rows;
    expect(rowOf(m, 'cloxacillin').route).toBe('intravenous');
    expect(rowOf(buildPack('antibiotics', adult({ nilByMouth: true, infection: 'bite' })).rows, 'coamoxiclav').disabled).toBe(true);
    for (const r of [...a, ...m]) if (!r.disabled) expect(r.route).not.toBe('oral');
  });
  it('by mouth: oral routes', () => {
    const a = buildPack('analgesics', adult()).rows;
    expect(rowOf(a, 'paracetamol').route).toBe('oral');
    expect(rowOf(a, 'ibuprofen').disabled).toBe(false);
  });
});

describe('quick packs: cancer surgery', () => {
  it('extends the anticoagulant to 28 days', () => {
    const v = buildPack('vte', adult({ vteBand: 'highest', cancerSurgery: true })).rows;
    expect(rowOf(v, 'enoxaparin').duration).toBe('28 days');
    expect(rowOf(v, 'ufh').duration).toBe('28 days');
    expect(rowOf(buildPack('vte', adult({ vteBand: 'highest' })).rows, 'enoxaparin').duration).not.toBe('28 days');
  });
  it('is guessed from the diagnosis', () => {
    expect(guessCancer('Squamous cell carcinoma of the left leg')).toBe(true);
    expect(guessCancer('Post-burn contracture')).toBe(false);
  });
});

describe('quick packs: infection guessed from the diagnosis', () => {
  it.each([
    ['Necrotising fasciitis of the right thigh', 'necrotising'],
    ["Fournier's gangrene", 'necrotising'],
    ['Diabetic foot ulcer with cellulitis', 'diabetic_foot'],
    ['Open fracture of the tibia, Gustilo IIIb', 'open_fracture'],
    ['Dog bite to the forearm', 'bite'],
    ['Flame burns 25% TBSA', 'burn'],
    ['Cellulitis of the leg', 'mild_ssti'],
    ['Severe spreading cellulitis with sepsis', 'severe_ssti'],
    ['Abscess of the axilla', 'mild_ssti'],
    ['Breast reduction', 'surgical_prophylaxis'],
    ['', 'surgical_prophylaxis'],
  ] as Array<[string, InfectionType]>)('%s → %s', (text, want) => expect(guessInfection(text)).toBe(want));
  it('Gustilo III from the text, and gentamicin then suggested', () => {
    expect(guessGustilo3('Open fracture, Gustilo IIIa')).toBe(true);
    expect(guessGustilo3('Open fracture, Gustilo II')).toBe(false);
    const rows = buildPack('antibiotics', adult({ infection: 'open_fracture', gustilo3: true })).rows;
    expect(rowOf(rows, 'gentamicin')).toMatchObject({ suggested: true, dose: '350 mg', frequency: 'Once daily' });
    expect(rowOf(rows, 'tetanus').suggested).toBe(true);
    expect(rowOf(rows, 'cefuroxime')).toMatchObject({ dose: '1.5 g', frequency: '8 hourly', duration: '24–72 hours' });
  });
});

describe('quick packs: footer, burns, children', () => {
  it('antibiotics carry the cultures / review footer', () => {
    expect(buildPack('antibiotics', adult()).footer).toBe(ANTIBIOTIC_FOOTER);
  });
  it('burns: no pack', () => {
    const b = buildPack('antibiotics', adult({ infection: 'burn' }));
    expect(b.rows).toEqual([]);
    expect(b.empty).toBe(BURN_NOTE);
  });
  it('a child gets no rows', () => {
    const c = buildPack('analgesics', adult({ ageYears: 9 }));
    expect(c.rows).toEqual([]);
    expect(c.empty).toBe(CHILD_NOTE);
  });
});

describe('quick packs: onto the prescription', () => {
  it('a ticked row becomes a draft line with its catalogue name, category and the pack fields kept', () => {
    const r = rowOf(buildPack('antibiotics', adult({ infection: 'bite' })).rows, 'coamoxiclav');
    const d = packDraft(r, 'x1');
    expect(d).toMatchObject({ id: 'x1', name: 'Amoxicillin-Clavulanate', category: 'antibiotics', dosage: '625 mg', frequency: '8 hourly', duration: '5 days', route: 'oral' });
    expect(d.quantity).toBe(15);
    expect(d.touched).toEqual(expect.arrayContaining(['dosage', 'frequency', 'duration', 'route']));
    expect(packDraft(r, 'x2', { dose: '1 g' }).dosage).toBe('1 g');
  });
});

describe('quick packs: every drug resolves in the dosing database', () => {
  it('each pack drug name is a dosing record by that name', () => {
    const names = packDrugNames();
    expect(names.length).toBeGreaterThanOrEqual(15);
    for (const n of names) {
      const rec = drugRecord(n);
      expect(rec, n).toBeTruthy();
      expect(rec!.name).toBe(n);
    }
  });
  it('every drug row in every pack has a route the dosing record knows', () => {
    for (const nilByMouth of [false, true]) {
      for (const r of allPacks(adult({ nilByMouth })).filter(x => x.kind === 'drug' && !x.disabled)) {
        expect(drugRecord(r.name)!.routes.map(x => x.route), `${r.id} ${r.route}`).toContain(r.route);
      }
    }
  });
});
