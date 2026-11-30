/**
 * The pre-dose reaction screen. Pure; the clinical tables are reactionTables.ts.
 *
 * Before every dose the user asks the patient about the medicine's side
 * effects and a short red-flag list (screenItems), ticks what is positive or
 * presses "None of these", and the app then
 *   classifyScreen   none / mild / serious / anaphylaxis (a confirmed earlier
 *                    reaction to the medicine counts as at least serious)
 *   doseOptions      what can be done, the recommended one first, with why:
 *                    Give, Give with the remedy, Withhold for senior review,
 *                    Stop now (Give after a serious reaction only by a doctor,
 *                    with a typed reason; anaphylaxis: Stop now only)
 *   alternativesFor  1–3 suggested alternatives that avoid the reacting class
 *                    (and cross-reactive classes), passed through the MDT
 *                    safety checks so one that the patient's allergies,
 *                    medicines or kidneys rule out is dropped
 *   remediesFor      treatment for the reaction already present (adult dose,
 *                    or "check the BNFc" for a child)
 *   emergencyFor     the anaphylaxis box with the adrenaline dose for the age
 */
import type { MedicationRoute } from '../../types';
import { commonEffectsFor, reactionWarningsFor } from '../riskScores/adverseEvents';
import type { AeAction, AeSeverity, ConfirmedReaction } from '../riskScores/records';
import { resolveDrug, type DrugClass } from '../mdt/drugLexicon';
import { checkSafety, type CheckLine } from '../mdt/reconcile';
import type { Harmonisation, SafetyFlag } from '../mdt/records';
import {
  ADRENALINE_IM, ALLERGIC_SIGNS, ALTERNATIVES, ANAPHYLAXIS_EMERGENCY, ANAPHYLAXIS_SIGNS, ANTIBIOTIC_CLASSES, CHILD_BELOW_YEARS, CHILD_DOSE_TEXT,
  CIRCULATORY_SIGNS, NO_ALTERNATIVE, NOT_PATIENT_REPORTABLE, REMEDIES, SERIOUS_SIGNS, SEVERE_DIARRHOEA, UNIVERSAL_SCREEN,
  type ReactionClass, type SuggestedDrug,
} from './reactionTables';

export type { ReactionClass, SuggestedDrug };

export const SUGGESTION_LABEL = 'Suggestion — the prescriber decides';

export interface ScreenItem { label: string; serious: boolean; universal: boolean }

/** What to ask about before a dose: the medicine's common and serious side effects and the universal red flags, once each. */
export function screenItems(drug: string): ScreenItem[] {
  const fx = commonEffectsFor(drug);
  const out: ScreenItem[] = [];
  const seen = new Set<string>();
  const add = (label: string, serious: boolean, universal: boolean) => {
    const k = label.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push({ label: label.trim(), serious, universal });
  };
  for (const e of fx.common) if (!NOT_PATIENT_REPORTABLE.test(e)) add(e, false, false);
  for (const e of fx.serious) if (!NOT_PATIENT_REPORTABLE.test(e)) add(e, true, false);
  for (const e of UNIVERSAL_SCREEN) add(e, false, true);
  return out;
}

/** The recorded answer, kept on the administration. */
export interface ScreenResult { askedAt: string; positives: string[]; none: boolean }

export interface Classification {
  cls: ReactionClass;
  /** The positives that made it serious / anaphylaxis, and the earlier confirmed reaction, in words. */
  reasons: string[];
  /** A red flag (not only "listed as serious for this drug" or an earlier reaction): Stop is recommended. */
  redFlag: boolean;
  priorReaction: boolean;
}

export interface ClassifyInput {
  drug: string;
  positives: string[];
  /** The patient's confirmed reactions (riskScores confirmedReactions). */
  reactions?: ConfirmedReaction[];
  /**
   * The prescriber already prescribed this line despite an allergy / reaction,
   * with a typed reason (Medication.safetyOverrides). The earlier reaction then
   * does not by itself stop the dose (the warning is still shown); anything the
   * patient reports today is classified as usual.
   */
  overridden?: boolean;
}

const any = (res: RegExp[], s: string) => res.some(re => re.test(s));

export function classifyScreen(i: ClassifyInput): Classification {
  const positives = i.positives.map(p => p.trim()).filter(Boolean);
  const fx = commonEffectsFor(i.drug);
  const seriousListed = new Set(fx.serious.map(s => s.toLowerCase()));
  const classes = resolveDrug(i.drug).classes;
  const antibiotic = classes.some(c => ANTIBIOTIC_CLASSES.includes(c));
  const prior = reactionWarningsFor(i.reactions ?? [], [i.drug]);
  const reasons: string[] = [];

  // Anaphylaxis: airway / breathing signs, or collapse with any allergic sign.
  const airway = positives.filter(p => any(ANAPHYLAXIS_SIGNS, p));
  const collapse = positives.filter(p => any(CIRCULATORY_SIGNS, p));
  const allergic = positives.some(p => any(ALLERGIC_SIGNS, p));
  if (airway.length || (collapse.length && allergic)) {
    reasons.push(...(airway.length ? airway : collapse));
    return { cls: 'anaphylaxis', reasons, redFlag: true, priorReaction: prior.length > 0 };
  }

  let redFlag = false;
  for (const p of positives) {
    const flag = SERIOUS_SIGNS.find(s => s.re.test(p));
    if (flag) { redFlag = true; reasons.push(p); continue; }
    if (antibiotic && /diarrh/i.test(p) && SEVERE_DIARRHOEA.test(p)) { redFlag = true; reasons.push(p); continue; }
    if (seriousListed.has(p.toLowerCase())) reasons.push(p);
  }
  if (i.overridden && !positives.length) return { cls: 'none', reasons: [], redFlag: false, priorReaction: prior.length > 0 };
  for (const w of prior) reasons.push(`Earlier confirmed reaction: ${w.reaction.effects.join(', ') || w.reaction.agent}`);
  if (reasons.length) return { cls: 'serious', reasons, redFlag, priorReaction: prior.length > 0 };
  return { cls: positives.length ? 'mild' : 'none', reasons: [], redFlag: false, priorReaction: false };
}

// ── What can be done ───────────────────────────────────────────────────────

export type DoseOptionId = 'give' | 'give_with_remedy' | 'withhold_review' | 'stop';

export interface DoseOption {
  id: DoseOptionId;
  label: string;
  recommended: boolean;
  why: string;
  /** Give after a serious reaction: a doctor's typed reason is needed. */
  needsOverrideReason?: boolean;
}

export interface OptionSet { options: DoseOption[]; emergency: boolean }

const OPT = (id: DoseOptionId, label: string, recommended: boolean, why: string, extra: Partial<DoseOption> = {}): DoseOption => ({ id, label, recommended, why, ...extra });

/** The choices for a classification; `doctor` = may sign (canSign). */
export function doseOptions(c: Pick<Classification, 'cls' | 'redFlag'>, doctor: boolean): OptionSet {
  switch (c.cls) {
    case 'none':
      return { emergency: false, options: [
        OPT('give', 'Give', true, 'No side effects reported.'),
        OPT('withhold_review', 'Withhold for senior review', false, 'Hold the dose and ask a doctor to review.'),
      ] };
    case 'mild':
      return { emergency: false, options: [
        OPT('give_with_remedy', 'Give with the remedy', true, 'An expected, tolerable side effect: give, and treat it.'),
        OPT('withhold_review', 'Withhold for senior review', false, 'If the patient finds it hard to tolerate.'),
        OPT('stop', 'Stop now', false, 'Stop this medicine and use an alternative.'),
      ] };
    case 'serious': {
      const options = [
        OPT('stop', 'Stop now', c.redFlag, c.redFlag ? 'A red-flag reaction: stop the medicine and use an alternative.' : 'Stop the medicine and use an alternative.'),
        OPT('withhold_review', 'Withhold for senior review', !c.redFlag, c.redFlag ? 'Hold it while a doctor reviews.' : 'A serious side effect or an earlier reaction: a doctor decides.'),
      ];
      if (!c.redFlag) options.reverse();
      if (doctor) options.push(OPT('give', 'Give anyway (doctor)', false, 'Only with a reason you type: the reason is recorded.', { needsOverrideReason: true }));
      return { emergency: false, options };
    }
    case 'anaphylaxis':
      return { emergency: true, options: [OPT('stop', 'Stop now', true, 'Possible anaphylaxis: do not give. Start the emergency treatment.')] };
  }
}

/** The adverse event's severity and action for a classification and choice. */
export function aeSeverityFor(cls: ReactionClass): AeSeverity {
  return cls === 'anaphylaxis' ? 'life_threatening' : cls === 'serious' ? 'severe' : 'mild';
}
export function aeActionFor(choice: DoseOptionId): AeAction {
  return choice === 'stop' ? 'stopped' : choice === 'withhold_review' ? 'held' : choice === 'give_with_remedy' ? 'treated' : 'continued';
}

// ── Alternatives ───────────────────────────────────────────────────────────

export interface Alternative extends SuggestedDrug { flags: SafetyFlag[] }

export interface AlternativesInput {
  drug: string;
  cls: ReactionClass;
  positives: string[];
  basis: Harmonisation['basis'];
  /** The other medicines running now (the reacting one left out). */
  current: Array<{ drug: string; dose?: string; route?: string; frequency?: string }>;
}

export interface Alternatives { suggestions: Alternative[]; message?: string }

const DROP = (f: SafetyFlag) => f.kind === 'allergy' || f.kind === 'adverse_reaction' || f.kind === 'duplicate_drug' || f.severity === 'contraindicated' || f.severity === 'major';

export function alternativesFor(i: AlternativesInput): Alternatives {
  if (i.cls === 'none') return { suggestions: [] };
  const r = resolveDrug(i.drug);
  const classes = r.classes;
  const rule = ALTERNATIVES.find(a => a.when.includes(i.cls)
    && ((a.keys?.includes(r.key)) || (a.classes?.some(c => classes.includes(c))))
    && (!a.effect || i.positives.some(p => a.effect!.test(p))));
  if (!rule) return { suggestions: [], message: NO_ALTERNATIVE };
  // A serious reaction counts as an allergy to the medicine for the checks (class and cross-reactivity).
  const basis: Harmonisation['basis'] = i.cls === 'serious' || i.cls === 'anaphylaxis'
    ? { ...i.basis, allergies: [...(i.basis.allergies ?? []), r.known ? r.label : i.drug] }
    : i.basis;
  const kept: Alternative[] = [];
  for (const s of rule.suggestions) {
    const alt = resolveDrug(s.drug);
    if (alt.key === r.key) continue;
    if (alt.classes.some((c: DrugClass) => rule.avoid.includes(c))) continue;
    if (i.current.some(c => resolveDrug(c.drug).key === alt.key)) continue;
    const lines: CheckLine[] = [
      ...i.current.map((c, n): CheckLine => ({ id: `cur:${n}`, action: 'continue', drug: c.drug, dose: c.dose, route: c.route, frequency: c.frequency })),
      { id: 'alt', action: 'start', drug: s.drug, dose: s.dosage, route: s.route, frequency: s.frequency },
    ];
    const flags = checkSafety(lines, basis).filter(f => f.lineIds.includes('alt'));
    if (flags.some(DROP)) continue;
    kept.push({ ...s, flags });
    if (kept.length >= 3) break;
  }
  if (!kept.length) return { suggestions: [], message: rule.noAuto ?? NO_ALTERNATIVE };
  return { suggestions: kept, ...(rule.noAuto ? { message: rule.noAuto } : {}) };
}

// ── Remedies ───────────────────────────────────────────────────────────────

export interface RemedyAdvice {
  id: string;
  title: string;
  text: string;
  /** The medicine to prescribe (adult only; none for a child). */
  drug?: SuggestedDrug;
  child: boolean;
}

export function remediesFor(i: { drug: string; cls: ReactionClass; positives: string[]; ageYears?: number | null }): RemedyAdvice[] {
  if (i.cls === 'none') return [];
  const classes = resolveDrug(i.drug).classes;
  const child = typeof i.ageYears === 'number' && i.ageYears < CHILD_BELOW_YEARS;
  const out: RemedyAdvice[] = [];
  const used = new Set<string>();
  for (const rem of REMEDIES) {
    if (rem.when && !rem.when.includes(i.cls)) continue;
    if (rem.onClasses && !rem.onClasses.some(c => classes.includes(c))) continue;
    if (!i.positives.some(p => rem.effect.test(p))) continue;
    // One remedy per effect group (diarrhoea on an antibiotic replaces plain diarrhoea).
    const group = rem.id.replace(/_antibiotic$/, '');
    if (used.has(group)) continue;
    used.add(group);
    out.push({
      id: rem.id, title: rem.title, child,
      text: child && /\d/.test(rem.text) ? `${rem.drug ? rem.drug.drug : rem.title}: ${CHILD_DOSE_TEXT}` : rem.text,
      ...(rem.drug && !child ? { drug: rem.drug } : {}),
    });
    if (rem.id === 'anaphylaxis') break;
  }
  return out;
}

/** Adult text for a remedy line: "Ondansetron 4mg oral 8 hourly when needed". */
export const suggestionText = (s: Pick<SuggestedDrug, 'drug' | 'dosage' | 'route' | 'frequency'>) => [s.drug, s.dosage, s.route, s.frequency].join(' ');

// ── Anaphylaxis ────────────────────────────────────────────────────────────

export interface EmergencyBox { steps: string[]; adrenaline: typeof ADRENALINE_IM; forPatient?: string }

/** The emergency box; `forPatient` is the adrenaline dose for the patient's age (unknown age: the adult dose is not assumed). */
export function emergencyFor(ageYears?: number | null): EmergencyBox {
  let forPatient: string | undefined;
  if (typeof ageYears === 'number') {
    const row = ADRENALINE_IM.find(a => (a.fromYears == null || ageYears >= a.fromYears) && (a.belowYears == null || ageYears < a.belowYears));
    if (row) forPatient = `${row.who}: ${row.dose}`;
  }
  return { steps: ANAPHYLAXIS_EMERGENCY, adrenaline: ADRENALINE_IM, ...(forPatient ? { forPatient } : {}) };
}

/** The draft fields for prescribing a suggestion. */
export const draftFieldsOf = (s: SuggestedDrug): { name: string; dosage: string; route: MedicationRoute; frequency: string; instructions: string } =>
  ({ name: s.drug, dosage: s.dosage, route: s.route, frequency: s.frequency, instructions: s.note });
