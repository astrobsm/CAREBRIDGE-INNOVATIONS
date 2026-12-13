/**
 * Hidradenitis suppurativa (HS) care-planning protocol: the owner's
 * "HS Care-Planning Assistant" v1.0 (December 2026), based on the North
 * American (2019), European S2k / EHSF (2024 update) and BAD (2018) HS
 * guidance, adapted for resource-limited settings.
 *
 * DATA ONLY. Every dose, duration and caution below is the document's own
 * wording (its Section 7 drug table, and Section 5 for the drugs the table
 * does not list). Do not add or change a dose here without the owner: the
 * document says "use only these doses". Drug availability and licensing are
 * to be checked against the local formulary (NAFDAC-registered products).
 */
import type { PlanMedication } from '../../clinical/clerkingPlan/types';

export const HS_PROTOCOL_VERSION = '1.0';
export const HS_PROTOCOL_LABEL = `HS care-planning protocol v${HS_PROTOCOL_VERSION}`;
export const HS_PROTOCOL_SOURCE = 'Owner\'s HS care-planning protocol v1.0 (December 2026): North American HS guidelines (2019), European S2k / EHSF guideline (2024 update) and BAD guidelines (2018), adapted for resource-limited settings';

// ── Areas examined ─────────────────────────────────────────────────────────

export const HS_REGIONS = [
  { id: 'axl', label: 'Left armpit' },
  { id: 'axr', label: 'Right armpit' },
  { id: 'iml', label: 'Under the left breast' },
  { id: 'imr', label: 'Under the right breast' },
  { id: 'grl', label: 'Left groin' },
  { id: 'grr', label: 'Right groin' },
  { id: 'gen', label: 'Genital' },
  { id: 'pan', label: 'Perianal' },
  { id: 'glu', label: 'Buttocks (gluteal)' },
  { id: 'pub', label: 'Pubic' },
  { id: 'oth', label: 'Other area' },
] as const;
export type HsRegionId = typeof HS_REGIONS[number]['id'];

/** Hurley stage per area, as the clinician picks it (Section 2.1). */
export const HS_HURLEY_OPTIONS = [
  'I — nodules / abscesses, no tunnels or scarring',
  'II — tunnels and scarring, lesions widely separated',
  'III — diffuse, or interconnected tunnels across the area',
] as const;

// ── Medicines (Section 7, and Section 5 where the table is silent) ────────

export type HsDrugId =
  | 'wash' | 'clinda_topical' | 'triamcinolone_il' | 'resorcinol' | 'silver_nitrate' | 'clobetasol_granulation'
  | 'doxycycline' | 'lymecycline' | 'minocycline' | 'clinda_rif'
  | 'amox_clav' | 'clinda_cellulitis'
  | 'metformin' | 'spironolactone' | 'coc' | 'zinc'
  | 'dapsone' | 'acitretin' | 'prednisolone' | 'rif_moxi_metro' | 'ertapenem'
  | 'adalimumab' | 'secukinumab' | 'bimekizumab' | 'infliximab'
  | 'paracetamol' | 'ibuprofen';

export interface HsDrug {
  id: HsDrugId;
  med: PlanMedication;
  /** 'off_label' / 'specialist' tags shown on the line. */
  tags?: Array<'off_label' | 'specialist'>;
  /** What the clinician must check before the first dose. */
  preStart?: string[];
  monitoring?: string[];
}

const m = (drug: string, dose: string, route: string, frequency: string, duration: string, cautions: string[] = []): PlanMedication =>
  ({ drug, dose, route, frequency, duration, cautions });

export const HS_DRUGS: Record<HsDrugId, HsDrug> = {
  wash: { id: 'wash', med: m('Chlorhexidine 4% or benzoyl peroxide 5–10% wash', 'to the affected areas', 'topical', 'once daily', 'ongoing', ['Leave on 1–2 min, then rinse', 'Irritation; benzoyl peroxide bleaches fabric']) },
  clinda_topical: { id: 'clinda_topical', med: m('Clindamycin 1% solution / gel', 'to the whole affected area (not only the lesions)', 'topical', 'twice daily', '12 weeks', ['Combine with the benzoyl peroxide wash (reduces resistance)', 'Stop while on an oral antibiotic']) },
  triamcinolone_il: { id: 'triamcinolone_il', med: m('Triamcinolone acetonide 10 mg/mL', '0.2–1 mL into each painful inflamed nodule (max 40 mg per session)', 'intralesional', 'once; repeat after 2–4 weeks if needed', '', ['Skin atrophy and hypopigmentation (more visible on darker skin)']) },
  resorcinol: { id: 'resorcinol', med: m('Resorcinol 15% cream', 'to the lesions', 'topical', 'once or twice daily', '', ['Keratolytic; off-label in many places']), tags: ['off_label'] },
  silver_nitrate: { id: 'silver_nitrate', med: m('Silver nitrate stick', 'to the hypergranulating tissue only (protect the surrounding skin)', 'topical', 'every 3–7 days', 'until flat', ['Exuberant granulation usually means a tunnel underneath: plan deroofing']) },
  clobetasol_granulation: { id: 'clobetasol_granulation', med: m('Clobetasol propionate 0.05%', 'to the granulation tissue', 'topical', 'once daily', 'up to 1–2 weeks', ['Short course only']) },
  doxycycline: {
    id: 'doxycycline', med: m('Doxycycline', '100 mg', 'oral', 'twice daily (or once daily if GI upset)', '12 weeks', ['Take with water, upright, not at bedtime', 'Photosensitivity', 'Separate from iron, zinc, calcium and antacids by 2–3 h', 'Not in pregnancy, breastfeeding or under 12 years']),
    preStart: ['Pregnancy test in a woman who could be pregnant', 'Contraception counselling'],
  },
  lymecycline: { id: 'lymecycline', med: m('Lymecycline', '408 mg', 'oral', 'once daily', '12 weeks', ['As doxycycline']) },
  minocycline: { id: 'minocycline', med: m('Minocycline', '100 mg', 'oral', 'once daily', '12 weeks', ['Pigmentation, lupus-like reaction, dizziness', 'As doxycycline']) },
  clinda_rif: {
    id: 'clinda_rif', med: m('Clindamycin 300 mg + rifampicin 300 mg (or rifampicin 600 mg once daily)', 'clindamycin 300 mg + rifampicin 300 mg', 'oral', 'twice daily', '10–12 weeks', [
      'Never give rifampicin alone, and never in undiagnosed TB',
      'Makes hormonal contraception unreliable: condoms / IUD during and for 4 weeks after',
      'Lowers many drug levels (antiretrovirals, warfarin, anticonvulsants, azoles, some antihypertensives)',
      'Orange urine, tears and sweat (stains contact lenses)',
      'Stop and seek care for severe or bloody diarrhoea (C. difficile)',
    ]),
    preStart: ['Exclude active TB (symptom screen ± chest X-ray ± GeneXpert)', 'Baseline ALT', 'HIV-positive on ART: check interactions with the HIV clinic first'],
    monitoring: ['ALT at 4 weeks'],
  },
  amox_clav: { id: 'amox_clav', med: m('Amoxicillin-clavulanate', '625 mg', 'oral', 'three times daily', '7 days', ['Flare with surrounding cellulitis; adjust to the swab culture']) },
  clinda_cellulitis: { id: 'clinda_cellulitis', med: m('Clindamycin', '300–450 mg', 'oral', 'four times daily', '7 days', ['Penicillin allergy; adjust to the swab culture']) },
  metformin: {
    id: 'metformin', med: m('Metformin', '500 mg once daily with food, increasing weekly by 500 mg to 1 g twice daily (1.5–2 g/day)', 'oral', 'once daily, rising to twice daily', 'ongoing', ['Avoid if eGFR under 30; reduce the dose if eGFR 30–45', 'GI upset', 'B12 yearly on long-term use']),
    preStart: ['eGFR', 'HbA1c'],
  },
  spironolactone: {
    id: 'spironolactone', med: m('Spironolactone', '50 mg, increasing to 100–150 mg', 'oral', 'once daily', 'ongoing', ['Women only', 'Contraception required; not in pregnancy', 'Potassium and creatinine at baseline, and if on an ACE inhibitor / ARB or renal impairment']),
    preStart: ['Potassium and creatinine', 'Pregnancy test'],
  },
  coc: { id: 'coc', med: m('Combined oral contraceptive with an anti-androgenic progestin (ethinylestradiol with cyproterone acetate or drospirenone)', 'as per product', 'oral', 'daily', 'ongoing', ['Not with migraine with aura, VTE risk, smoker over 35 or uncontrolled hypertension', 'Avoid progestin-only methods where possible (may worsen HS)']) },
  zinc: { id: 'zinc', med: m('Zinc gluconate', '90 mg/day (as zinc gluconate; check the label for elemental zinc)', 'oral', 'daily with food', 'ongoing (maintenance)', ['GI upset', 'Copper deficiency with long-term use', 'Separate from doxycycline by 2–3 h']) },
  dapsone: { id: 'dapsone', med: m('Dapsone', '50–150 mg', 'oral', 'once daily', 'specialist', ['Haemolysis and agranulocytosis', 'FBC and methaemoglobin monitoring']), tags: ['specialist'], preStart: ['G6PD (deficiency is common in West Africa)', 'FBC'], monitoring: ['FBC', 'Methaemoglobin'] },
  acitretin: { id: 'acitretin', med: m('Acitretin', '0.3–0.5 mg/kg/day', 'oral', 'once daily', 'specialist', ['Teratogenic: pregnancy must be avoided for 3 years after stopping', 'Men, or women not able to conceive']), tags: ['specialist'], monitoring: ['Lipids', 'LFTs'] },
  prednisolone: { id: 'prednisolone', med: m('Prednisolone (bridge)', '0.5 mg/kg/day', 'oral', 'once daily', 'taper over 2–3 weeks', ['Bridge only; avoid repeated courses', 'Monitor glucose and BP']) },
  rif_moxi_metro: { id: 'rif_moxi_metro', med: m('Rifampicin + moxifloxacin + metronidazole', 'specialist dosing', 'oral', 'specialist', '6–12 weeks (metronidazole often limited to 6 weeks)', ['Metronidazole: neuropathy', 'Moxifloxacin: QT prolongation (check ECG / QT risk), tendinopathy', 'Rifampicin: as above']), tags: ['specialist'], preStart: ['Exclude active TB', 'ECG / QT risk'] },
  ertapenem: { id: 'ertapenem', med: m('Ertapenem', '1 g', 'IV', 'once daily', '6 weeks', ['Rescue / bridge to surgery', 'Specialist; needs IV access']), tags: ['specialist'] },
  adalimumab: {
    id: 'adalimumab', med: m('Adalimumab (or biosimilar)', '160 mg week 0, 80 mg week 2, then 40 mg weekly or 80 mg every 2 weeks from week 4', 'subcutaneous', 'as stated', 'assess at week 12–16', ['Serious infections; avoid live vaccines', 'Biosimilar is usually the most affordable biologic']),
    preStart: ['TB screen (symptoms, chest X-ray, IGRA or Mantoux)', 'HBsAg ± anti-HBc, hepatitis C, HIV', 'FBC, LFTs, pregnancy test', 'Vaccinations (no live vaccines)'],
  },
  secukinumab: {
    id: 'secukinumab', med: m('Secukinumab', '300 mg weeks 0, 1, 2, 3, 4, then every 4 weeks (every 2 weeks if inadequate response)', 'subcutaneous', 'as stated', 'review at week 16', ['Avoid or use caution with inflammatory bowel disease', 'Candidiasis']),
    preStart: ['TB screen', 'HBsAg ± anti-HBc, hepatitis C, HIV', 'FBC, LFTs, pregnancy test'],
  },
  bimekizumab: {
    id: 'bimekizumab', med: m('Bimekizumab', '320 mg every 2 weeks to week 16, then every 4 weeks', 'subcutaneous', 'as stated', 'review at week 16', ['Avoid or use caution with inflammatory bowel disease', 'Oral candidiasis is common']),
    preStart: ['TB screen', 'HBsAg ± anti-HBc, hepatitis C, HIV', 'FBC, LFTs, pregnancy test'],
  },
  infliximab: { id: 'infliximab', med: m('Infliximab', '5 mg/kg', 'IV', 'weeks 0, 2, 6, then every 4–8 weeks', 'specialist', ['Off-label; specialist only']), tags: ['off_label', 'specialist'], preStart: ['TB screen', 'HBsAg ± anti-HBc, hepatitis C, HIV'] },
  paracetamol: { id: 'paracetamol', med: m('Paracetamol', '1 g', 'oral', 'every 6–8 hours', 'as needed', ['Max 4 g/day; 2–3 g/day if low weight, liver disease or alcohol use']) },
  ibuprofen: { id: 'ibuprofen', med: m('Ibuprofen', '400 mg', 'oral', 'three times daily with food', 'as needed', ['Not with renal impairment, GI risk or pregnancy after 20 weeks']) },
};

/** "Not available / not affordable for this patient" choices (Section 3 available_resources, the ones that change the plan). */
export const HS_UNAVAILABLE_OPTIONS = [
  'Biologics (adalimumab / biosimilar, secukinumab, bimekizumab, infliximab)',
  'Rifampicin',
  'Lymecycline / minocycline',
  'Intralesional triamcinolone',
  'Silver nitrate',
  'Dapsone',
  'Acitretin',
  'Moxifloxacin / IV ertapenem',
  'Spironolactone',
  'Deroofing in this clinic',
  'Theatre (wide excision)',
  'Laser',
  'Dietitian / weight programme',
  'Psychological support service',
] as const;
