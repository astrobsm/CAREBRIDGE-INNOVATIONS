/**
 * Antimicrobial combinations (owner 30 Dec 2026). Pure. Owner-confirmed
 * 31 Dec 2026 (ANTIBIOTIC_COMBOS_CONFIRMED): major pairs stay red; QTc limits,
 * the drug-level rule, the cover lists, sepsis, newborn calcium, rifampicin,
 * the new medicines and the wording as built. A protocol combination is only
 * drugs a review gives TOGETHER (one regimen); alternatives are checked
 * normally.
 *
 * When two or more medicines run together and at least one is an
 * antimicrobial, four kinds of finding:
 *   1. Duplicate cover: same class or overlapping spectrum (two beta-lactams,
 *      double anaerobic cover, two aminoglycosides, two quinolones, two
 *      macrolides…).
 *   2. Toxic pairs: vancomycin + aminoglycoside, vancomycin +
 *      piperacillin-tazobactam (kidney), aminoglycoside + loop diuretic, QT
 *      pairs, linezolid + an antidepressant, ceftriaxone + IV calcium in a
 *      newborn.
 *   3. Interactions: warfarin, statins, rifampicin, theophylline,
 *      methotrexate, potassium.
 *   4. Wrong for the infection: no anaerobic cover for a diabetic foot,
 *      Fournier's, a bite or a necrotising infection; no MRSA cover when the
 *      last 30 days' culture grew MRSA; every antibiotic by mouth when sepsis
 *      is recorded.
 *
 * 1–3 are the shared interaction engine (mdt/safetyRules.ts, applied by
 * mdt/reconcile.checkSafety); this file grades its antimicrobial findings and
 * adds 4. A combination a condition review itself prescribes (the "protocol"
 * list, read from the reviews' own antibiotic engines, never copied by hand)
 * shows as "Protocol combination: <reason>" without a warning.
 *
 * Strength: red for linezolid with an antidepressant, ceftriaxone with IV
 * calcium in a newborn, vancomycin with an aminoglycoside and no level in 7
 * days, and a QT pair when the QTc is unknown or long; amber for the rest
 * (findings the shared engine already rates major stay red). Continuing needs
 * a one-line reason, saved on the line; nothing is refused. Children: BNF for
 * Children wording, no adult doses.
 */
import { DRUG_BY_KEY, isSystemicRoute, resolveDrug, type DrugClass } from '../../mdt/drugLexicon';
import { checkSafety, type CheckLine } from '../../mdt/reconcile';
import type { FlagSeverity, SafetyFlag } from '../../mdt/records';
import { BNFC } from '../../results/labReview';
import type { ConditionInputs, AllergyStatus } from '../../clinical/procedureReview/condition/inputs';
import type { PlanContext, PlanContribution, RuleLine } from '../../clinical/procedureReview/types';
import { CELLULITIS_BASIS, cellulitisAntibiotics, type CellulitisAbxInput, type CellulitisType, type EronClass } from '../../clinical/procedureReview/procedures/wound/cellulitisAntibiotics';
import { dfuAntibiotics, type DfuAntibioticInput } from '../../clinical/procedureReview/procedures/limb_hand_burns/dfuAntibiotics';
import { HAND_BASIS, handAntibiotics, type HandAbxInput, type HandInfectionType } from '../../clinical/procedureReview/procedures/limb_hand_burns/handInfectionAntibiotics';
import { TENDON_ABX_BASIS, tendonAntibiotics, type TendonAbxInput } from '../../clinical/procedureReview/procedures/limb_hand_burns/tendonAntibiotics';
import { antibioticOf, type AbxFacts, type AbxLine } from './antibioticRules';

/** Owner-confirmed 31 Dec 2026: no "Draft rules" badge. */
export const ANTIBIOTIC_COMBOS_CONFIRMED = true;

const dateText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

export const COMBO_RULES = {
  /** Newborn: ceftriaxone and IV calcium are never given together under this age (days). */
  neonateDays: 28,
  /** QTc at or above this (ms) is long; the lower (men's) limit when sex is not recorded. */
  qtcLongMale: 450,
  qtcLongFemale: 470,
} as const;

// ── Which medicines are antimicrobials ─────────────────────────────────────

const ANTIMICROBIAL_CLASSES = new Set<DrugClass>([
  'aminoglycoside', 'glycopeptide', 'penicillin', 'cephalosporin', 'carbapenem', 'sulfonamide', 'macrolide', 'quinolone',
  'nitroimidazole', 'azole', 'tetracycline', 'lincosamide', 'antitubercular',
]);
const ANTIMICROBIAL_KEYS = new Set(['linezolid', 'rifampicin', 'nitrofurantoin', 'trimethoprim', 'ethambutol']);

export const isAntimicrobial = (d: { key: string; classes: DrugClass[] }) =>
  ANTIMICROBIAL_KEYS.has(d.key) || d.classes.some(c => ANTIMICROBIAL_CLASSES.has(c));
/** Antibacterial (not an antifungal): the cover checks. */
const isAntibacterial = (d: { key: string; classes: DrugClass[] }) => isAntimicrobial(d) && !d.classes.includes('azole');

const ANAEROBIC_COVER = new Set(['metronidazole', 'tinidazole', 'clindamycin', 'amoxicillin_clavulanate', 'piperacillin_tazobactam', 'meropenem', 'imipenem', 'ertapenem', 'moxifloxacin']);
const MRSA_COVER = new Set(['vancomycin', 'teicoplanin', 'linezolid', 'doxycycline', 'cotrimoxazole', 'clindamycin']);

// ── Protocol combinations, read from the condition reviews' engines ────────

export interface ProtocolSet { keys: string[]; source: string; reason: string }

const BASE: ConditionInputs = {
  setting: 'admitted', reducedMobility: false, ageYears: 40, sex: null, weightKg: 70, heightCm: 170, bmi: 24,
  creatinineUmol: 80, crcl: 90, crclMissing: [], kidney: 'normal', heartFailure: false, liverDisease: false, pregnant: false,
  tempC: null, allergy: 'none', recordPenicillinAllergy: false, anticoagulated: false, bleeding: [], bleedingAnswered: true,
  platelets: null, heparinBarred: false, intake: 'normal', fluidLimitMl: null, painPresent: false,
  // By mouth: the feeding route never changes which antibiotics a review gives.
  feeding: null, tubeUnrecorded: false, parenteral: false,
  feedProduct: { product: '', kcalPerMl: null, proteinGPerMl: null, waterMlPer100Ml: null },
};

/** Adult variants the engines choose between: allergy, setting, and pregnancy (it changes only the severe-allergy choice). */
function variants(): ConditionInputs[] {
  const out: ConditionInputs[] = [];
  for (const allergy of ['none', 'penicillin_mild', 'betalactam_severe'] as AllergyStatus[]) {
    for (const setting of ['outpatient', 'admitted'] as const) {
      out.push({ ...BASE, allergy, setting });
      if (allergy === 'betalactam_severe') out.push({ ...BASE, allergy, setting, pregnant: true });
    }
  }
  return out;
}

function* bools(n: number): Generator<boolean[]> {
  for (let m = 0; m < 1 << n; m++) yield Array.from({ length: n }, (_, i) => !!(m & (1 << i)));
}

/** A line offered as an alternative ("Option: …", "Or …", "Alternative: …"), not given with the rest. */
const ALTERNATIVE = /^\s*(option|or|alternative|alternatively|instead)\b/i;

/**
 * The prescriptions of ONE regimen: the engines return one regimen per set of
 * answers (an allergy or another setting is another call, so another set).
 * Lines worded as alternatives are left out (owner 31 Dec 2026: only drugs
 * given together are a protocol combination).
 */
function rxLinesOf(c: PlanContribution | null): RuleLine[] {
  if (!c) return [];
  const groups: Array<RuleLine[] | undefined> = [
    ...(c.general ?? []).map(g => g.items),
    ...Object.values(c.problem ?? {}),
    ...(c.problems ?? []).flatMap(p => Object.values(p.lines)),
  ];
  return groups.flatMap(g => g ?? []).filter(l => !!l.rx && !ALTERNATIVE.test(l.text));
}

const BASES = [CELLULITIS_BASIS, HAND_BASIS, TENDON_ABX_BASIS, 'IWGDF/IDSA 2023'];
function shortWhy(why: string): string {
  let s = why;
  for (const b of BASES) s = s.split(` (${b})`).join('').split(`; ${b}`).join('');
  return s.trim();
}

function keyOfDrugId(drugId: string): string {
  return DRUG_BY_KEY[drugId]?.key ?? resolveDrug(drugId).key;
}

let PROTOCOLS: ProtocolSet[] | null = null;

/**
 * Every antibiotic combination the condition reviews prescribe, by running
 * their engines over the answers they choose between (adult inputs; a child
 * gets no regimen from them). Computed once, on first use.
 */
export function protocolCombinations(): ProtocolSet[] {
  if (PROTOCOLS) return PROTOCOLS;
  const seen = new Map<string, ProtocolSet>();
  const add = (source: string, c: PlanContribution | null) => {
    const lines = rxLinesOf(c);
    const keys = [...new Set(lines.map(l => keyOfDrugId(l.rx!.drugId)))].filter(k => {
      const d = DRUG_BY_KEY[k];
      return !!d && isAntimicrobial(d);
    }).sort();
    if (keys.length < 2) return;
    const id = `${source}|${keys.join('+')}`;
    if (seen.has(id)) return;
    const whys = [...new Set(lines.map(l => shortWhy(l.why)).filter(Boolean))];
    seen.set(id, { keys, source, reason: whys.join('; ') });
  };
  const vs = variants();

  // Cellulitis, skin abscess and necrotising infection (also Fournier's and the soft-tissue reviews).
  const types: Array<CellulitisType | null> = ['cellulitis', 'abscess', 'abscess_cellulitis'];
  const erons: Array<EronClass | null> = ['I', 'II', 'III', 'IV'];
  for (const i of vs) {
    for (const [mrsaRisk] of bools(1)) {
      add('Necrotising infection review', cellulitisAntibiotics(i, { type: 'cellulitis', eron: 'IV', drained: false, facial: false, orbital: false, bite: false, necrotising: true, systemic: true, highRiskHost: false, immunosuppressed: false, mrsaRisk, unanswered: [] }));
    }
    for (const type of types) for (const eron of erons) {
      for (const [drained, facial, bite, systemic, highRiskHost, immunosuppressed, mrsaRisk] of bools(7)) {
        const x: CellulitisAbxInput = { type, eron, drained, facial, orbital: false, bite, necrotising: false, systemic, highRiskHost, immunosuppressed, mrsaRisk, unanswered: [] };
        add('Cellulitis review', cellulitisAntibiotics(i, x));
      }
    }
  }
  // Diabetic foot infection.
  for (const i of vs) for (const grade of ['2', '3', '4'] as const) {
    for (const [recentAntibiotics, mrsaRisk, pseudomonasRisk, osteomyelitis] of bools(4)) {
      const x: DfuAntibioticInput = { grade, recentAntibiotics, mrsaRisk, pseudomonasRisk, osteomyelitis, unanswered: [] };
      add('Diabetic foot review', dfuAntibiotics({} as PlanContext, i, x));
    }
  }
  // Hand infection.
  const handTypes: HandInfectionType[] = ['paronychia_acute', 'paronychia_chronic', 'felon', 'herpetic_whitlow', 'cellulitis', 'abscess',
    'flexor_tenosynovitis', 'deep_space', 'septic_arthritis', 'osteomyelitis', 'bite', 'necrotising'];
  for (const i of vs) for (const type of handTypes) {
    for (const [bite, drained, cellulitis, systemic, highRiskHost, mrsaRisk] of bools(6)) {
      const x: HandAbxInput = { type, bite, drained, cellulitis, systemic, highRiskHost, mrsaRisk, unanswered: [] };
      add('Hand infection review', handAntibiotics(i, x));
    }
  }
  // Tendon injuries and open fractures.
  for (const i of vs) for (const wound of ['clean', 'bite', 'contaminated', 'none'] as Array<TendonAbxInput['wound']>) {
    for (const [openFracture] of bools(1)) add(openFracture ? 'Open fracture review' : 'Tendon injury review', tendonAntibiotics(i, { wound, openFracture }));
  }
  PROTOCOLS = [...seen.values()];
  return PROTOCOLS;
}

/** The smallest protocol combination that contains all these drugs. */
export function protocolFor(keys: string[]): ProtocolSet | undefined {
  const want = [...new Set(keys)];
  if (want.length < 2) return undefined;
  return protocolCombinations()
    .filter(p => want.every(k => p.keys.includes(k)))
    .sort((a, b) => a.keys.length - b.keys.length || a.source.localeCompare(b.source))[0];
}

// ── Grading the shared engine's findings ───────────────────────────────────

/** A line the checks see: its id (new:, cur:, mar:) and the written name. */
export interface ComboLine { lineId: string; name: string; route?: string; indication?: string }

/** Rule of an engine flag: "interaction:<rule>:…" or "duplicate_class:<class>:…". */
export function comboRuleOf(f: Pick<SafetyFlag, 'id' | 'kind'>): string {
  const parts = f.id.split(':');
  return f.kind === 'duplicate_class' ? `duplicate-${parts[1]}` : parts[1] ?? 'interaction';
}

/** Overlap findings: the advice to keep one is dropped when a review prescribes the pair. */
const OVERLAP = /^(duplicate-|betalactam_overlap|anaerobe_overlap)/;

function qtcLong(facts: AbxFacts | null): number {
  return facts?.sex === 'female' ? COMBO_RULES.qtcLongFemale : COMBO_RULES.qtcLongMale;
}

/**
 * The shared engine's interaction and duplicate findings that involve an
 * antimicrobial, graded the owner's way and marked abxCombo (a reason to
 * continue); a protocol combination becomes a note. Other findings are
 * returned unchanged.
 */
export function gradeCombos(flags: SafetyFlag[], lines: ComboLine[], facts: AbxFacts | null): SafetyFlag[] {
  const byId = new Map(lines.map(l => [l.lineId, resolveDrug(l.name)]));
  return flags.map(f => {
    if (f.kind !== 'interaction' && f.kind !== 'duplicate_class') return f;
    const drugs = f.lineIds.map(id => byId.get(id)).filter((d): d is NonNullable<typeof d> => !!d);
    if (!drugs.some(isAntimicrobial)) return f;
    const rule = comboRuleOf(f);
    const keys = [...new Set(drugs.map(d => d.key))];
    if (drugs.every(isAntimicrobial)) {
      const p = protocolFor(keys);
      if (p) {
        return {
          ...f, severity: 'info' as FlagSeverity, abxCombo: true,
          message: `Protocol combination: ${[...new Set(drugs.map(d => d.label))].join(' + ')} — ${p.source}: ${p.reason}.`,
          ...(OVERLAP.test(rule) ? { action: undefined } : {}),
        };
      }
    }
    let severity = f.severity;
    let message = f.message;
    if ((rule === 'antidepressant_maoi' || rule === 'serotonergic_opioid_antidepressant') && keys.includes('linezolid')) severity = 'major';
    if (rule === 'aminoglycoside_vancomycin') {
      if (facts?.drugLevel) { severity = 'caution'; message = `${message} Level recorded: ${facts.drugLevel.name}, ${dateText(facts.drugLevel.at)}.`; }
      else { severity = 'major'; message = `${message} No vancomycin or aminoglycoside level in the last 7 days.`; }
    }
    if (rule === 'qt_combination') {
      const q = facts?.qtc;
      if (q && q.ms < qtcLong(facts)) { severity = 'caution'; message = `${message} QTc ${q.ms} ms on ${dateText(q.at)}.`; }
      else { severity = 'major'; message = q ? `${message} QTc ${q.ms} ms on ${dateText(q.at)} is long.` : `${message} No QTc recorded in the last 30 days.`; }
    }
    return { ...f, severity, message, abxCombo: true };
  });
}

// ── Wrong for the infection, and the newborn calcium check ─────────────────

const ANAEROBIC_NEED: Array<[RegExp, string]> = [
  [/fournier/i, 'Fournier’s gangrene'],
  [/necroti[sz]ing|gas gangrene/i, 'a necrotising infection'],
  [/diabetic foot|\bdfu\b/i, 'a diabetic foot infection'],
  [/\bbites?\b|\bbitten\b/i, 'a bite'],
];
const SEPSIS = /\bsepsis\b|\bseptic shock\b|septic(a)?emia/i;
/** Enteral routes (not IV / IM): by mouth, tube, under the tongue, rectal. */
const ORAL = /\b(oral|po|by mouth|mouth|enteral|nasogastric|ng|ngt|peg|sublingual|buccal|rectal)\b/i;

const fitId = (rule: string, ids: string[]) => `labrx:abx-combo-fit-${rule}:${[...ids].sort().join(',')}`;

/**
 * Findings on the whole regimen: no anaerobic cover where it is needed, no
 * MRSA cover against a recent MRSA culture, all oral with sepsis recorded,
 * ceftriaxone with IV calcium in a newborn. Kind lab_result (the reason to
 * continue is the result-warning one).
 */
export function comboFitFlags(lines: ComboLine[], facts: AbxFacts | null): SafetyFlag[] {
  if (!facts) return [];
  const out: SafetyFlag[] = [];
  const all = lines.map(l => ({ ...l, d: resolveDrug(l.name) })).filter(l => l.name.trim() && isSystemicRoute(l.route));
  const abx = all.filter(l => isAntibacterial(l.d));
  const names = (xs: typeof all) => [...new Set(xs.map(x => x.d.known ? x.d.label : x.name.trim()))].join(', ');
  const childAction = (adult: string) => (facts.child ? `${adult} ${BNFC}` : adult);
  const push = (rule: string, xs: typeof all, severity: FlagSeverity, message: string, action: string) =>
    out.push({ id: fitId(rule, xs.map(x => x.lineId)), kind: 'lab_result', severity, message, action, lineIds: xs.map(x => x.lineId), abxCombo: true });

  if (abx.length) {
    const text = facts.recordText ?? '';
    const inds = new Set(abx.map(l => l.indication).filter(Boolean));
    // 1. Anaerobic cover.
    const need = inds.has('dfu_soft_tissue') ? 'a diabetic foot infection' : inds.has('necrotising') ? 'a necrotising infection'
      : ANAEROBIC_NEED.find(([re]) => re.test(text))?.[1];
    if (need && !abx.some(l => ANAEROBIC_COVER.has(l.d.key))) {
      push('anaerobe', abx, 'caution', `No anaerobic cover for ${need}: ${names(abx)} ${abx.length > 1 ? 'do' : 'does'} not cover anaerobes.`,
        childAction('Add anaerobic cover (metronidazole), or use a regimen that has it (co-amoxiclav); give the reason if leaving it out is deliberate.'));
    }
    // 2. MRSA grown in the last 30 days (one antibiotic alone is the stewardship check's: culture against the drug).
    const c = abx.length >= 2 ? facts.culture : undefined;
    const mrsa = c?.organisms.find(o => o.key === 'mrsa' || o.resistanceMarkers.some(m => m.toUpperCase() === 'MRSA'));
    if (c && mrsa) {
      const sensitive = new Set(mrsa.susceptibilities.filter(s => s.result === 'S').map(s => s.key));
      const covered = abx.some(l => MRSA_COVER.has(l.d.key) || (antibioticOf(l.name, l.route) && sensitive.has(antibioticOf(l.name, l.route)!.key)));
      if (!covered) {
        push('mrsa', abx, 'caution', `${c.specimen} ${dateText(c.at)} grew MRSA; ${names(abx)} ${abx.length > 1 ? 'do' : 'does'} not cover it.`,
          childAction('Add or change to an antibiotic the MRSA is sensitive to (vancomycin, linezolid, doxycycline, co-trimoxazole or clindamycin, by the sensitivities).'));
      }
    }
    // 3. Sepsis with every antibiotic by mouth.
    const sepsis = inds.has('sepsis_unknown') || SEPSIS.test(text);
    if (sepsis && abx.every(l => !!l.route && ORAL.test(l.route))) {
      push('oral-sepsis', abx, 'caution', `Sepsis is recorded but every antibiotic is by mouth or another non-injected route (${names(abx)}).`,
        childAction('Sepsis needs IV antibiotics within the hour: change to IV, or give the reason (for example, the sepsis has resolved).'));
    }
  }
  // 4. Ceftriaxone with IV calcium in a newborn.
  const cef = all.filter(l => l.d.key === 'ceftriaxone');
  const ca = all.filter(l => l.d.classes.includes('calcium_iv') && (!l.route || /\b(iv|intravenous|infusion)\b/i.test(l.route)));
  if (cef.length && ca.length) {
    const xs = [...cef, ...ca];
    if (facts.ageDays != null && facts.ageDays < COMBO_RULES.neonateDays) {
      push('neonate-calcium', xs, 'major', `Ceftriaxone with IV calcium (${names(ca)}) in a newborn ${facts.ageDays} days old: fatal precipitates in the lungs and kidneys have been reported.`,
        `Do not give them together, even through separate lines or hours apart; calcium-containing infusions (Ringer’s lactate, parenteral nutrition) count. Use cefotaxime instead. ${BNFC}`);
    } else if (facts.ageDays == null) {
      push('neonate-calcium-age', xs, 'caution', `Ceftriaxone with IV calcium (${names(ca)}): the date of birth is not recorded, and in a newborn under ${COMBO_RULES.neonateDays} days the two must never be given together.`,
        'Record the date of birth; if the patient is a newborn, use cefotaxime instead.');
    }
  }
  return out;
}

// ── The Medications tab and the medication chart ───────────────────────────

const SEP = '|';

/**
 * Combination findings for the running medicines, one per line it touches
 * (kind lab_result, id labrx:abx-combo-…|<line>): the reason to continue is
 * saved on that line and the warning is not asked again for the same
 * medicines at the same strength.
 */
export function comboFlags(lines: Array<ComboLine | AbxLine>, facts: AbxFacts | null): SafetyFlag[] {
  const named = lines.filter(l => l.name?.trim());
  if (named.length < 1) return [];
  const checkLines: CheckLine[] = named.map(l => ({ id: l.lineId, action: 'continue', drug: l.name, route: l.route }));
  const engine = named.length >= 2
    ? gradeCombos(checkSafety(checkLines, { allergies: [] }).filter(f => f.kind === 'interaction' || f.kind === 'duplicate_class'), named, facts).filter(f => f.abxCombo)
    : [];
  const keyOf = new Map(named.map(l => [l.lineId, resolveDrug(l.name).key]));
  const out: SafetyFlag[] = [];
  for (const f of [...engine, ...comboFitFlags(named, facts)]) {
    const rule = f.id.startsWith('labrx:abx-combo-fit-') ? f.id.slice('labrx:abx-combo-'.length).split(':')[0] : comboRuleOf(f);
    const keys = [...new Set(f.lineIds.map(id => keyOf.get(id) ?? id))].sort().join('+');
    for (const lineId of f.lineIds) {
      out.push({ ...f, kind: 'lab_result', id: `labrx:abx-combo-${rule}-${f.severity}:${keys}${SEP}${lineId}`, lineIds: [lineId], abxCombo: true });
    }
  }
  return out;
}

export const isComboFlag = (f: Pick<SafetyFlag, 'id' | 'abxCombo'>) => !!f.abxCombo || f.id.startsWith('labrx:abx-combo-');

