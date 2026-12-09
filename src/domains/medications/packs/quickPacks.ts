/**
 * Quick prescription packs: Analgesics, Antibiotics, DVT prophylaxis. Pure.
 *
 * Each pack is a list of rows chosen from the patient's clinical state. The
 * regimens are the owner's, used as written (owner approval, 9 Dec 2026):
 *
 *   Analgesia   paracetamol 1 g QDS; diclofenac 50 mg TDS oral, or 75 mg IM BD;
 *               ibuprofen 400 mg TDS; tramadol 50–100 mg TDS PRN; pentazocine
 *               30 mg IM 4-hourly PRN; morphine 5 mg IV 4-hourly PRN (2.5 mg if
 *               elderly or renal impairment); pantoprazole 40 mg OD with an NSAID.
 *   Antibiotics prophylaxis: cefuroxime 1.5 g IV at induction, or clindamycin
 *               600 mg IV with a penicillin allergy. Mild SSTI: cloxacillin
 *               500 mg QDS, or clindamycin 300 mg QDS. Severe SSTI: ceftriaxone
 *               2 g OD, or cloxacillin 2 g QDS IV, or clindamycin 600 mg TDS IV.
 *               Necrotising: ceftriaxone 2 g with metronidazole 500 mg TDS, or
 *               meropenem 1 g TDS; plus clindamycin 600–900 mg TDS; plus
 *               vancomycin if MRSA is suspected. Diabetic foot: ceftriaxone with
 *               metronidazole, or ciprofloxacin with clindamycin. Open fracture:
 *               cefuroxime 1.5 g TDS for 24–72 h; plus gentamicin 5 mg/kg OD for
 *               Gustilo III; plus tetanus toxoid. Bite: co-amoxiclav 625 mg TDS
 *               for 5 days, plus tetanus toxoid. Burns: no pack (see BURN_NOTE).
 *   VTE         early mobilisation; compression stockings (not on an ischaemic
 *               limb, a grafted or flapped leg, or severe oedema); enoxaparin
 *               40 mg SC OD, or UFH 5,000 units SC TDS; 28 days after cancer surgery.
 *
 * Where the owner gave no dose (diabetic-foot drugs, vancomycin, tetanus
 * toxoid, lactulose) the dose comes from the matching regimen above, else from
 * the dosing engine (src/data/dosing suggestDose) for this patient; a field the
 * owner did not give (most durations) also comes from the engine. Nothing is
 * invented: when the engine has no dose the field is left blank.
 *
 * Rules: NOTHING is pre-ticked; suggested rows are marked. Every drug row goes
 * through the prescribing safety screen (safety/drugRules.ts screenOne):
 * 'contraindicated' disables the row with the reason, 'caution' shows it and
 * still allows a tick. Pack-level rules (PACK_RULES below) add what the screen
 * does not say. Exclusive groups: one NSAID, one opioid, one prophylactic
 * antibiotic, one anticoagulant (and one regimen where the owner wrote "or").
 *
 * Packs use adult doses: a child (under ADULT_FROM_YEARS) gets no rows.
 */
import type { MedicationRoute } from '../../../types';
import { ADULT_FROM_YEARS, drugRecord, suggestDose, type PatientFacts as DosingFacts } from '../../../data/dosing';
import { CATALOGUE_CATEGORIES } from '../../../data/dosing/types';
import { screenOne, type effectiveAnswers } from '../safety/drugRules';
import { draftQuantity, type DraftLine } from '../prescribe';
import type { AutoField } from '../autofill';

export type PackKind = 'analgesics' | 'antibiotics' | 'vte';
export type PainLevel = 'mild' | 'moderate' | 'severe';
export type InfectionType = 'surgical_prophylaxis' | 'mild_ssti' | 'severe_ssti' | 'necrotising' | 'diabetic_foot' | 'open_fracture' | 'bite' | 'burn';
export type VteBand = 'low' | 'moderate' | 'high' | 'highest';
export type SafetyAnswers = ReturnType<typeof effectiveAnswers>;

export const PACK_TITLES: Record<PackKind, string> = { analgesics: 'Analgesics', antibiotics: 'Antibiotics', vte: 'DVT prophylaxis' };

export const INFECTION_LABELS: Record<InfectionType, string> = {
  surgical_prophylaxis: 'Surgical prophylaxis',
  mild_ssti: 'Mild skin / soft-tissue infection',
  severe_ssti: 'Severe skin / soft-tissue infection',
  necrotising: 'Necrotising infection',
  diabetic_foot: 'Diabetic foot',
  open_fracture: 'Open fracture / contaminated wound',
  bite: 'Bite',
  burn: 'Burn',
};

export const VTE_BAND_LABELS: Record<VteBand, string> = { low: 'Low (Caprini 0)', moderate: 'Moderate (Caprini 1–2)', high: 'High (Caprini 3–4)', highest: 'Highest (Caprini 5 or more)' };

export const ANTIBIOTIC_FOOTER = 'Send cultures before the first dose; review at 48–72 h.';
/**
 * Burns: the owner gave no regimen. The burns module (src/domains/burns) does
 * not state a "no routine prophylaxis" rule, so no pack is offered.
 */
export const BURN_NOTE = 'No pack for burns — choose individually.';
export const CHILD_NOTE = `Quick packs use adult doses. For a child (under ${ADULT_FROM_YEARS}), choose each medicine individually so the weight-based dose applies.`;
export const STOCKINGS_CAUTION = 'Not on an ischaemic limb, a grafted or flapped leg, or severe oedema.';

/** Caprini score → band (owner's bands: 0 low, 1–2 moderate, 3–4 high, 5 or more highest). */
export function capriniBand(score: number | null | undefined): VteBand | null {
  if (score == null || !Number.isFinite(Number(score))) return null;
  const s = Number(score);
  if (s <= 0) return 'low';
  if (s <= 2) return 'moderate';
  if (s <= 4) return 'high';
  return 'highest';
}

/** The infection type guessed from the diagnosis text (editable in the panel). Default: surgical prophylaxis. */
export function guessInfection(text: string | null | undefined): InfectionType {
  const t = (text || '').toLowerCase();
  if (/necroti[sz]ing|fournier|gas gangrene|nec(rotising)? fasc/.test(t)) return 'necrotising';
  if (/diabetic foot|\bdfu\b|diabetic (ulcer|gangrene|sepsis)/.test(t)) return 'diabetic_foot';
  if (/open fracture|compound fracture|gustilo|contaminated wound/.test(t)) return 'open_fracture';
  if (/\bbites?\b|\bbitten\b/.test(t)) return 'bite';
  if (/\bburns?\b|\bscald/.test(t)) return 'burn';
  if (/(cellulitis|abscess|soft[- ]tissue infection|ssti|erysipelas|wound infection|infected wound)/.test(t)) {
    return /sever|sepsis|septic|spreading|extensive|systemic/.test(t) ? 'severe_ssti' : 'mild_ssti';
  }
  return 'surgical_prophylaxis';
}

export const guessGustilo3 = (text?: string | null) => /gustilo\s*(type\s*)?(iii|3)/i.test(text || '');
export const guessMrsa = (text?: string | null) => /\bmrsa\b/i.test(text || '');
export const guessCancer = (text?: string | null) => /cancer|carcinoma|malignan|sarcoma|melanoma|metasta|lymphoma/i.test(text || '');
/** Leg problems that rule out stockings, from the diagnosis text (editable). */
export const guessLegProblem = (text?: string | null) => /isch(a)?emi|peripheral arter|\bpad\b|severe (o)?edema|lymph(o)?edema/i.test(text || '');

export interface PackInputs {
  ageYears?: number | null;
  weightKg?: number | null;
  egfr?: number | null;
  /** The prescribing safety screen's answers (drugRules.effectiveAnswers: saved answers and record pre-fills). */
  answers: SafetyAnswers;
  nilByMouth?: boolean;
  pain?: PainLevel;
  infection?: InfectionType;
  /** Open fracture: Gustilo III → gentamicin. */
  gustilo3?: boolean;
  /** Necrotising: MRSA suspected → vancomycin. */
  mrsa?: boolean;
  vteBand?: VteBand | null;
  bleedingRisk?: boolean;
  cancerSurgery?: boolean;
  /** Ischaemic limb, grafted / flapped leg or severe oedema: no stockings. */
  legProblem?: boolean;
  now?: Date;
}

export interface PackRow {
  id: string;
  /** 'drug' rows go on the prescription; 'advice' rows (mobilisation, stockings) go in its notes. */
  kind: 'drug' | 'advice';
  /** The drug name as the dosing database knows it (drugRecord). For advice rows, the text. */
  name: string;
  label: string;
  route: MedicationRoute;
  dose: string;
  frequency: string;
  duration: string;
  instructions: string;
  /** Exclusive group: rows in one group with different options cannot both be ticked. */
  group?: string;
  /** Rows sharing an option are one regimen ("ceftriaxone with metronidazole"). Default: the row id. */
  option?: string;
  suggested: boolean;
  /** Why it is suggested (shown with the "Suggested" mark). */
  why?: string;
  disabled: boolean;
  /** Why it is disabled. */
  reasons: string[];
  cautions: string[];
  /** Where the dose came from: the owner's regimen, or the dosing engine for this patient. */
  doseFrom: 'owner' | 'engine' | 'none';
  note?: string;
}

export interface Pack {
  kind: PackKind;
  title: string;
  rows: PackRow[];
  /** The panel footer (antibiotics: cultures and review). */
  footer?: string;
  /** Shown instead of rows (burns, a child). */
  empty?: string;
  /** What the pack read ("Penicillin allergy (from the safety check)", "Kidney impairment"…). */
  using: string[];
}

export const GROUP_LABELS: Record<string, string> = {
  nsaid: 'one NSAID', opioid: 'one opioid', prophylactic_antibiotic: 'one prophylactic antibiotic', anticoagulant: 'one anticoagulant',
  antibiotic: 'one antibiotic', backbone: 'one regimen',
};

// ── Pack-level rules (what the prescribing safety screen does not say) ──────
/**
 * Owner's pack rules (9 Dec 2026), cited:
 *  - NSAID with kidney impairment: contraindicated here (the screen gives a
 *    caution). BNF, NSAIDs: "avoid if possible" in renal impairment (risk of
 *    acute kidney injury).
 *  - NSAID in pregnancy: contraindicated here (the screen gives a caution).
 *    BNF, NSAIDs, Pregnancy: avoid unless essential; contraindicated in the
 *    third trimester.
 *  - Bleeding risk: no anticoagulant (mechanical prophylaxis only).
 *  - Nil by mouth: oral-only rows are disabled.
 * (NSAID with peptic ulcer and penicillins with a penicillin allergy are
 * already 'contraindicated' in the screen.)
 */
export const PACK_RULES = {
  nsaidRenal: 'Kidney impairment: avoid NSAIDs (risk of acute kidney injury). Owner pack rule; BNF, NSAIDs.',
  nsaidPregnancy: 'Pregnancy: avoid NSAIDs. Owner pack rule; BNF, NSAIDs (Pregnancy).',
  bleeding: 'Bleeding risk: no anticoagulant — use mechanical prophylaxis.',
  nilByMouth: 'Oral only: the patient is nil by mouth.',
} as const;

const NSAID_IDS = new Set(['ibuprofen', 'diclofenac_oral', 'diclofenac_im']);

// ── Row building ────────────────────────────────────────────────────────────

interface Spec {
  id: string;
  name: string;
  label?: string;
  /** The owner's dose by route; `oral` is used unless nil by mouth, then `parenteral`. Absent fields come from the engine. */
  oral?: Partial<Pick<PackRow, 'dose' | 'frequency' | 'duration' | 'instructions'>>;
  parenteral?: Partial<Pick<PackRow, 'dose' | 'frequency' | 'duration' | 'instructions'>> & { route: MedicationRoute };
  group?: string;
  option?: string;
  note?: string;
  /** Use the engine's dose for the route (the owner gave none). */
  engineDose?: boolean;
}

const yes = (a: SafetyAnswers, id: keyof SafetyAnswers) => a[id]?.answer === 'yes';

interface Ctx {
  i: PackInputs;
  facts: DosingFacts;
  renal: boolean;
  elderly: boolean;
  nbm: boolean;
  penicillin: boolean;
}

function context(i: PackInputs): Ctx {
  const renal = yes(i.answers, 'renal') || (i.egfr != null && i.egfr < 30);
  const facts: DosingFacts = {
    ...(i.ageYears != null ? { ageYears: i.ageYears } : {}),
    ...(i.weightKg ? { weightKg: i.weightKg } : {}),
    ...(i.egfr != null ? { egfr: i.egfr } : {}),
  };
  return { i, facts, renal, elderly: (i.ageYears ?? 0) >= 65, nbm: !!i.nilByMouth, penicillin: yes(i.answers, 'allergy_penicillin') };
}

function row(c: Ctx, s: Spec): PackRow {
  const useParenteral = c.nbm ? !!s.parenteral : !s.oral;
  const route: MedicationRoute = useParenteral ? s.parenteral!.route : 'oral';
  const own = useParenteral ? s.parenteral : s.oral;
  const rec = drugRecord(s.name);
  const eng = rec && rec.routes.some(r => r.route === route) ? suggestDose(rec, route, c.facts, { now: c.i.now }) : null;
  const engOk = eng?.status === 'ok';
  const pick = (f: 'dose' | 'frequency' | 'duration') => own?.[f] ?? (engOk ? eng![f] ?? '' : '');
  const dose = s.engineDose ? (engOk ? eng!.dose ?? '' : '') : pick('dose');
  // The route's own instructions; the medicine's general ones only by mouth (they are often about tablets).
  const rd = rec?.routes.find(r => r.route === route);
  const engInstr = rd?.instructions ?? (route === 'oral' ? eng?.instructions || '' : '');
  const instructions = [s.note, own?.instructions ?? engInstr].filter(Boolean).join(' ');
  const out: PackRow = {
    id: s.id, kind: 'drug', name: rec?.name ?? s.name, label: s.label ?? rec?.name ?? s.name, route,
    dose, frequency: s.engineDose ? (engOk ? eng!.frequency ?? '' : '') : pick('frequency'), duration: pick('duration'), instructions,
    ...(s.group ? { group: s.group } : {}), ...(s.option ? { option: s.option } : {}),
    suggested: false, disabled: false, reasons: [], cautions: [],
    doseFrom: s.engineDose ? (dose ? 'engine' : 'none') : 'owner',
    ...(s.note ? { note: s.note } : {}),
  };
  if (s.engineDose && !dose && eng) out.cautions.push(`No dose from the dosing list for this patient (${eng.basis}): enter it yourself.`);
  if (c.nbm && !s.parenteral) { out.disabled = true; out.reasons.push(PACK_RULES.nilByMouth); }
  // The prescribing safety screen (allergies and conditions from the patient's check).
  const screen = screenOne({ key: s.id, name: out.name, route }, c.i.answers);
  for (const f of screen.findings) {
    const text = `${f.reason}${f.fromRecord ? ' (from the patient record — confirm)' : ''}${f.suggest ? ` ${f.suggest}` : ''}`;
    if (f.severity === 'contraindicated') { out.disabled = true; out.reasons.push(text); } else out.cautions.push(text);
  }
  return out;
}

function advice(id: string, text: string, extra: Partial<PackRow> = {}): PackRow {
  return {
    id, kind: 'advice', name: text, label: text, route: 'oral', dose: '', frequency: '', duration: '', instructions: '',
    suggested: false, disabled: false, reasons: [], cautions: [], doseFrom: 'none', ...extra,
  };
}

const suggest = (r: PackRow | undefined, why: string) => { if (r && !r.disabled) { r.suggested = true; r.why = why; } };
const block = (r: PackRow, reason: string) => { if (!r.reasons.includes(reason)) { r.disabled = true; r.reasons.push(reason); } };

function analgesics(c: Ctx): PackRow[] {
  const pain = c.i.pain ?? 'moderate';
  const opioidLow = c.elderly || c.renal;
  const rows = [
    row(c, { id: 'paracetamol', name: 'Paracetamol', oral: { dose: '1 g', frequency: '6 hourly' }, parenteral: { route: 'intravenous', dose: '1 g', frequency: '6 hourly' } }),
    row(c, { id: 'ibuprofen', name: 'Ibuprofen', oral: { dose: '400 mg', frequency: '8 hourly' }, group: 'nsaid' }),
    row(c, { id: 'diclofenac_oral', name: 'Diclofenac', label: 'Diclofenac (oral)', oral: { dose: '50 mg', frequency: '8 hourly' }, group: 'nsaid' }),
    row(c, { id: 'diclofenac_im', name: 'Diclofenac', label: 'Diclofenac (IM)', parenteral: { route: 'intramuscular', dose: '75 mg', frequency: '12 hourly' }, group: 'nsaid' }),
    row(c, {
      id: 'tramadol', name: 'Tramadol', group: 'opioid',
      oral: { dose: c.elderly ? '50 mg' : '50–100 mg', frequency: c.renal ? '12 hourly when needed' : '8 hourly when needed' },
      parenteral: { route: 'intravenous', dose: c.elderly ? '50 mg' : '50–100 mg', frequency: c.renal ? '12 hourly when needed' : '8 hourly when needed' },
    }),
    row(c, { id: 'pentazocine', name: 'Pentazocine', group: 'opioid', parenteral: { route: 'intramuscular', dose: '30 mg', frequency: '4 hourly when needed' } }),
    row(c, { id: 'morphine', name: 'Morphine', group: 'opioid', parenteral: { route: 'intravenous', dose: opioidLow ? '2.5 mg' : '5 mg', frequency: '4 hourly when needed' } }),
    row(c, { id: 'lactulose', name: 'Lactulose', engineDose: true, oral: {}, note: 'While on an opioid.' }),
    row(c, { id: 'pantoprazole', name: 'Pantoprazole', oral: { dose: '40 mg', frequency: 'Once daily' }, parenteral: { route: 'intravenous', dose: '40 mg', frequency: 'Once daily' }, note: 'With an NSAID.' }),
  ];
  const by = (id: string) => rows.find(r => r.id === id)!;
  for (const r of rows) {
    if (!NSAID_IDS.has(r.id)) continue;
    if (c.renal) block(r, PACK_RULES.nsaidRenal);
    if (yes(c.i.answers, 'pregnancy')) block(r, PACK_RULES.nsaidPregnancy);
  }
  if (c.elderly) {
    by('tramadol').cautions.push('65 or older: the lower tramadol dose (50 mg).');
    by('morphine').cautions.push('65 or older: the lower morphine dose (2.5 mg).');
    by('pentazocine').cautions.push('65 or older: start low; the owner gave no lower pentazocine dose — check it.');
  } else if (c.renal) by('morphine').cautions.push('Kidney impairment: the lower morphine dose (2.5 mg).');
  if (c.renal) by('tramadol').cautions.push('Kidney impairment: tramadol 12 hourly.');

  suggest(by('paracetamol'), 'Regular simple analgesia.');
  let nsaid: PackRow | undefined;
  if (pain !== 'mild') {
    nsaid = c.nbm ? by('diclofenac_im') : by('ibuprofen');
    suggest(nsaid, `${pain === 'severe' ? 'Severe' : 'Moderate'} pain.`);
    if (!nsaid.suggested) nsaid = undefined;
  }
  if (pain === 'moderate') suggest(by('tramadol'), 'Moderate pain: for breakthrough pain.');
  if (pain === 'severe') {
    suggest(by('morphine'), 'Severe pain.');
    if (by('morphine').suggested) suggest(by('lactulose'), 'While on the opioid (constipation).');
  }
  if (c.elderly && nsaid) suggest(by('pantoprazole'), '65 or older with an NSAID: add a PPI.');
  return rows;
}

function antibiotics(c: Ctx): PackRow[] {
  const inf = c.i.infection ?? 'surgical_prophylaxis';
  const rows: PackRow[] = [];
  const add = (s: Spec) => { const r = row(c, s); rows.push(r); return r; };
  const by = (id: string) => rows.find(r => r.id === id);
  // Drugs given only IV / IM in the owner's regimens: the same whether or not nil by mouth.
  const iv = (dose: string, frequency: string, duration?: string) => ({ route: 'intravenous' as MedicationRoute, dose, frequency, ...(duration ? { duration } : {}) });
  switch (inf) {
    case 'surgical_prophylaxis':
      add({ id: 'cefuroxime_induction', name: 'Cefuroxime', parenteral: iv('1.5 g', 'Stat (at induction)', 'Single dose'), group: 'prophylactic_antibiotic' });
      add({ id: 'clindamycin_induction', name: 'Clindamycin', parenteral: iv('600 mg', 'Stat (at induction)', 'Single dose'), group: 'prophylactic_antibiotic', note: 'With a penicillin allergy.' });
      if (c.penicillin) suggest(by('clindamycin_induction'), 'Penicillin allergy.');
      else suggest(by('cefuroxime_induction'), 'Surgical prophylaxis.');
      break;
    case 'mild_ssti':
      add({ id: 'cloxacillin', name: 'Cloxacillin', oral: { dose: '500 mg', frequency: '6 hourly' }, parenteral: iv('500 mg', '6 hourly'), group: 'antibiotic' });
      add({ id: 'clindamycin', name: 'Clindamycin', oral: { dose: '300 mg', frequency: '6 hourly' }, parenteral: iv('300 mg', '6 hourly'), group: 'antibiotic' });
      suggest(c.penicillin ? by('clindamycin') : by('cloxacillin'), c.penicillin ? 'Penicillin allergy.' : 'Mild skin / soft-tissue infection.');
      break;
    case 'severe_ssti':
      add({ id: 'ceftriaxone', name: 'Ceftriaxone', parenteral: iv('2 g', 'Once daily'), group: 'antibiotic' });
      add({ id: 'cloxacillin_iv', name: 'Cloxacillin', parenteral: iv('2 g', '6 hourly'), group: 'antibiotic' });
      add({ id: 'clindamycin_iv', name: 'Clindamycin', parenteral: iv('600 mg', '8 hourly'), group: 'antibiotic' });
      suggest(c.penicillin ? by('clindamycin_iv') : by('ceftriaxone'), c.penicillin ? 'Penicillin allergy.' : 'Severe skin / soft-tissue infection.');
      break;
    case 'necrotising':
      add({ id: 'ceftriaxone', name: 'Ceftriaxone', parenteral: iv('2 g', 'Once daily'), group: 'backbone', option: 'cef_metro', note: 'With metronidazole.' });
      add({ id: 'metronidazole', name: 'Metronidazole', parenteral: iv('500 mg', '8 hourly'), group: 'backbone', option: 'cef_metro', note: 'With ceftriaxone.' });
      add({ id: 'meropenem', name: 'Meropenem', parenteral: iv('1 g', '8 hourly'), group: 'backbone', option: 'meropenem', note: 'Instead of ceftriaxone with metronidazole.' });
      add({ id: 'clindamycin_nec', name: 'Clindamycin', parenteral: iv('600–900 mg', '8 hourly'), note: 'Plus, with either regimen.' });
      add({ id: 'vancomycin', name: 'Vancomycin', parenteral: { route: 'intravenous' }, engineDose: true, note: 'If MRSA is suspected.' });
      suggest(by('ceftriaxone'), 'Necrotising infection.');
      suggest(by('metronidazole'), 'Necrotising infection (with ceftriaxone).');
      suggest(by('clindamycin_nec'), 'Necrotising infection (toxin suppression).');
      if (c.i.mrsa) suggest(by('vancomycin'), 'MRSA suspected.');
      break;
    case 'diabetic_foot':
      // Doses from the matching regimens above: ceftriaxone 2 g OD (severe SSTI), metronidazole 500 mg TDS IV
      // (necrotising), clindamycin 300 mg QDS oral (mild SSTI) or 600 mg TDS IV (severe SSTI) when nil by mouth.
      // Ciprofloxacin: no owner dose, so the dosing engine's.
      add({ id: 'ceftriaxone', name: 'Ceftriaxone', parenteral: iv('2 g', 'Once daily'), group: 'backbone', option: 'cef_metro', note: 'With metronidazole.' });
      add({ id: 'metronidazole', name: 'Metronidazole', parenteral: iv('500 mg', '8 hourly'), group: 'backbone', option: 'cef_metro', note: 'With ceftriaxone.' });
      add({ id: 'ciprofloxacin', name: 'Ciprofloxacin', oral: {}, parenteral: { route: 'intravenous' }, engineDose: true, group: 'backbone', option: 'cipro_clinda', note: 'With clindamycin.' });
      add({ id: 'clindamycin', name: 'Clindamycin', oral: { dose: '300 mg', frequency: '6 hourly' }, parenteral: iv('600 mg', '8 hourly'), group: 'backbone', option: 'cipro_clinda', note: 'With ciprofloxacin.' });
      if (c.penicillin) { suggest(by('ciprofloxacin'), 'Penicillin allergy.'); suggest(by('clindamycin'), 'Penicillin allergy.'); }
      else { suggest(by('ceftriaxone'), 'Diabetic foot.'); suggest(by('metronidazole'), 'Diabetic foot (with ceftriaxone).'); }
      break;
    case 'open_fracture': {
      add({ id: 'cefuroxime', name: 'Cefuroxime', parenteral: iv('1.5 g', '8 hourly', '24–72 hours') });
      const w = c.i.weightKg;
      add({ id: 'gentamicin', name: 'Gentamicin', parenteral: iv(w ? `${Math.round((5 * w) / 10) * 10} mg` : '5 mg/kg', 'Once daily'), note: `Gustilo III.${w ? ` 5 mg/kg × ${w} kg.` : ' Weight not recorded: work out 5 mg/kg.'}` });
      add({ id: 'tetanus', name: 'Tetanus Toxoid', parenteral: { route: 'intramuscular', duration: 'Single dose' }, engineDose: true });
      suggest(by('cefuroxime'), 'Open fracture / contaminated wound.');
      if (c.i.gustilo3) suggest(by('gentamicin'), 'Gustilo III.');
      suggest(by('tetanus'), 'Open wound.');
      break;
    }
    case 'bite':
      add({ id: 'coamoxiclav', name: 'Co-amoxiclav', label: 'Co-amoxiclav', oral: { dose: '625 mg', frequency: '8 hourly', duration: '5 days' } });
      add({ id: 'tetanus', name: 'Tetanus Toxoid', parenteral: { route: 'intramuscular', duration: 'Single dose' }, engineDose: true });
      suggest(by('coamoxiclav'), 'Bite.');
      suggest(by('tetanus'), 'Bite wound.');
      break;
    case 'burn':
      break;
  }
  return rows;
}

function vte(c: Ctx): PackRow[] {
  const band = c.i.vteBand ?? null;
  const bleeding = !!c.i.bleedingRisk;
  const duration = c.i.cancerSurgery ? '28 days' : undefined;
  const cancer = c.i.cancerSurgery ? 'Extended to 28 days after cancer surgery.' : undefined;
  const mob = advice('mobilisation', 'Early mobilisation');
  const stockings = advice('stockings', 'Compression stockings', { cautions: [STOCKINGS_CAUTION] });
  if (c.i.legProblem) block(stockings, `${STOCKINGS_CAUTION} (A leg problem is recorded.)`);
  const enox = row(c, { id: 'enoxaparin', name: 'Enoxaparin', parenteral: { route: 'subcutaneous', dose: c.renal ? '20 mg' : '40 mg', frequency: 'Once daily', ...(duration ? { duration } : {}) }, group: 'anticoagulant', note: cancer });
  const ufh = row(c, { id: 'ufh', name: 'Heparin', label: 'Unfractionated heparin (UFH)', parenteral: { route: 'subcutaneous', dose: '5,000 units', frequency: c.renal ? '12 hourly' : '8 hourly', ...(duration ? { duration } : {}) }, group: 'anticoagulant', note: cancer });
  if (c.renal) { enox.cautions.push('Kidney impairment: enoxaparin 20 mg once daily, or prefer UFH.'); ufh.cautions.push('Kidney impairment: UFH 5,000 units 12 hourly (preferred).'); }
  for (const r of [enox, ufh]) if (bleeding) block(r, PACK_RULES.bleeding);

  suggest(mob, 'Every patient who can move.');
  if (band && band !== 'low') suggest(stockings, `${VTE_BAND_LABELS[band]} VTE risk.`);
  if (band === 'high' || band === 'highest') suggest(c.renal ? ufh : enox, `${VTE_BAND_LABELS[band]} VTE risk${c.renal ? '; kidney impairment: UFH preferred' : ''}.`);
  return [mob, stockings, enox, ufh];
}

/** The pack for this patient. Nothing in it is ticked: the prescriber ticks. */
export function buildPack(kind: PackKind, i: PackInputs): Pack {
  const c = context(i);
  const using: string[] = [];
  if (i.ageYears != null) using.push(`Age ${i.ageYears}${c.elderly ? ' (65 or older)' : ''}`);
  const fromRec = (id: keyof SafetyAnswers) => (i.answers[id]?.fromRecord ? ' (from the record — confirm)' : '');
  if (c.penicillin) using.push(`Penicillin allergy${fromRec('allergy_penicillin')}`);
  if (c.renal) using.push(yes(i.answers, 'renal') ? `Kidney impairment${fromRec('renal')}` : `eGFR ${Math.round(i.egfr!)} (under 30)`);
  if (yes(i.answers, 'liver')) using.push('Liver disease');
  if (yes(i.answers, 'peptic_ulcer')) using.push('Peptic ulcer');
  if (yes(i.answers, 'asthma')) using.push('Asthma');
  if (yes(i.answers, 'pregnancy')) using.push('Pregnant');
  if (c.nbm) using.push('Nil by mouth');
  const base: Pack = { kind, title: PACK_TITLES[kind], rows: [], using };
  if (i.ageYears != null && i.ageYears < ADULT_FROM_YEARS) return { ...base, empty: CHILD_NOTE };
  if (kind === 'analgesics') return { ...base, rows: analgesics(c) };
  if (kind === 'antibiotics') {
    const rows = antibiotics(c);
    return { ...base, rows, footer: ANTIBIOTIC_FOOTER, ...((i.infection ?? 'surgical_prophylaxis') === 'burn' ? { empty: BURN_NOTE } : {}) };
  }
  return { ...base, rows: vte(c) };
}

// ── Ticking ─────────────────────────────────────────────────────────────────

/** Two rows that cannot both be ticked: the same exclusive group, a different regimen. */
export const conflicts = (a: PackRow, b: PackRow) =>
  a.id !== b.id && !!a.group && a.group === b.group && (a.option ?? a.id) !== (b.option ?? b.id);

/** Tick or untick a row. Ticking unticks any row it conflicts with; a disabled row is never ticked. */
export function toggleRow(rows: PackRow[], ticked: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(ticked);
  const r = rows.find(x => x.id === id);
  if (!r) return next;
  if (next.has(id)) { next.delete(id); return next; }
  if (r.disabled) return next;
  for (const o of rows) if (next.has(o.id) && conflicts(r, o)) next.delete(o.id);
  next.add(id);
  return next;
}

// ── Onto the prescription ───────────────────────────────────────────────────

const CATEGORY_ORDER = CATALOGUE_CATEGORIES as readonly string[];

/**
 * A ticked drug row as a prescription line (the form's own line type). The
 * fields the pack filled are marked as typed, so a later dose suggestion does
 * not overwrite them; "Use suggested" still shows when the dosing list differs.
 */
export function packDraft(r: PackRow, id: string, edited: Partial<Pick<PackRow, 'dose' | 'route' | 'frequency' | 'duration' | 'instructions'>> = {}): DraftLine {
  const rec = drugRecord(r.name);
  const v = { ...r, ...edited };
  const category = (rec?.categories as string[] | undefined)?.find(cat => CATEGORY_ORDER.includes(cat)) ?? '';
  const touched: AutoField[] = (['dosage', 'frequency', 'duration', 'instructions'] as const).filter(f => !!(f === 'dosage' ? v.dose : v[f])?.trim());
  touched.push('route');
  const d: DraftLine = {
    id, category, name: rec?.name ?? r.name, genericName: rec?.genericName ?? '', dosage: v.dose, frequency: v.frequency, route: v.route,
    duration: v.duration, quantity: 0, instructions: v.instructions, touched,
  };
  return { ...d, quantity: draftQuantity(d) };
}

/** A ticked advice row as a line for the prescription notes. */
export const adviceNote = (r: PackRow) => `${r.label}${r.cautions.length ? ` (${r.cautions.join(' ')})` : ''}`;

/** Every drug name any pack can put on a prescription (for the dosing-database test). */
export function packDrugNames(): string[] {
  const names = new Set<string>();
  const answers: SafetyAnswers = {};
  for (const nilByMouth of [false, true]) {
    for (const kind of ['analgesics', 'vte'] as PackKind[]) for (const r of buildPack(kind, { answers, nilByMouth, ageYears: 40 }).rows) if (r.kind === 'drug') names.add(r.name);
    for (const infection of Object.keys(INFECTION_LABELS) as InfectionType[]) {
      for (const r of buildPack('antibiotics', { answers, nilByMouth, infection, ageYears: 40 }).rows) if (r.kind === 'drug') names.add(r.name);
    }
  }
  return [...names].sort();
}
