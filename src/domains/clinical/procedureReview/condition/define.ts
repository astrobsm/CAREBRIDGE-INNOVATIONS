/**
 * defineConditionModule: turns an ordinary procedure-review module into a
 * condition review. It adds, for each of the condition's phases:
 *   - the shared "For the treatment plan" section (inputs.ts);
 *   - the core VTE section (Caprini), which is otherwise pre-operative only;
 *   - one plan rule that adds the shared outputs: the diagnosis codes, the
 *     module's medicines, VTE prophylaxis, hydration, nutrition targets and
 *     the 7-day meal plan line, and paracetamol;
 * and sets `condition` (the live plan panel and the patient chip read it)
 * and `ownNutritionTargets` (the targets come from here, kidney-gated).
 *
 * A new condition review (stages 2 and 3) writes its own sections, scores
 * and rules, then: `export const X = defineConditionModule(base, spec)`,
 * registers X in its group's index, and flips `built` in catalog.ts.
 */
import type { PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine } from '../types';
import { merge } from '../ruleKit';
import { conditionInputSection, effectiveAllergy, readConditionInputs, type ConditionInputs } from './inputs';
import { conditionVte } from './vte';
import { conditionHydration } from './hydration';
import { conditionNutrition } from './nutrition';
import { conditionAnalgesia } from './analgesia';
import type { ConditionSpec } from './types';
import { followUpPlan, followUpSection } from './followUp';

/** The diagnoses as plan problems: primary codes on the module's problem, the rest as their own problems. */
export function conditionDiagnoses(ctx: PlanContext, spec: ConditionSpec): PlanContribution | null {
  const ds = spec.diagnoses(ctx);
  if (!ds.length) return null;
  const primaryName = ctx.module.problemLabel ?? ctx.module.name;
  const codes = ds.filter(d => d.primary && d.code).map(d => d.code!);
  const problems: NonNullable<PlanContribution['problems']> = [];
  if (codes.length) problems.push({ problem: primaryName, code: [...new Set(codes)].join(', '), lines: {} });
  const uncoded = ds.filter(d => d.primary && !d.code);
  const goals: RuleLine[] = uncoded.map(d => ({ text: `${d.problem}: ${d.why}`, why: 'Diagnosis code needs this answer (ICD-10-CM)' }));
  for (const d of ds.filter(x => !x.primary)) {
    problems.push({ problem: d.problem, code: d.code, lines: { goals: [d.goal ?? { text: `Treat ${d.problem.toLowerCase()}`, why: d.why }] } });
  }
  return { problems, ...(goals.length ? { problem: { goals } } : {}) };
}

/** What the prescriber must know before any suggested antibiotic is given. */
function allergyCaution(i: ConditionInputs): PlanContribution | null {
  const a = effectiveAllergy(i);
  if (i.allergy === 'not_asked' && i.recordPenicillinAllergy) {
    return { cautions: ['The record lists a penicillin or beta-lactam allergy and its severity was not asked: treated as severe until asked.'] };
  }
  if (i.allergy === 'none' && i.recordPenicillinAllergy) {
    return { cautions: ['"No antibiotic allergy" was answered but the record lists a penicillin or beta-lactam allergy: treated as severe until the record is checked.'] };
  }
  if (a === 'other') return { cautions: ['Another antibiotic allergy is recorded: check every suggested antibiotic against the allergy list before prescribing.'] };
  return null;
}

/** The shared outputs for one condition, as a plan rule. */
export function conditionRule(spec: ConditionSpec): PlanRule {
  return ctx => {
    if (!spec.phases.includes(ctx.phase)) return null;
    const i = readConditionInputs(ctx, ctx.module.id);
    const shared = merge(
      conditionDiagnoses(ctx, spec),
      allergyCaution(i),
      spec.medicines?.(ctx, i),
      conditionVte(ctx, i, spec),
      conditionHydration(ctx, i, spec),
      conditionNutrition(ctx, i, spec),
      conditionAnalgesia(i),
    );
    // A follow-up compares today with the last review of this condition
    // (condition/followUp.ts); other phases are unchanged.
    return ctx.phase === 'follow_up'
      ? followUpPlan(ctx, shared, { setting: i.setting, immobilised: spec.immobilisation?.(ctx) ?? null })
      : shared;
  };
}

export function defineConditionModule(base: ProcedureModule, spec: ConditionSpec): ProcedureModule {
  const section = conditionInputSection(base.id);
  const sections = { ...base.sections };
  const includeCore = { ...(base.includeCore ?? {}) };
  for (const ph of spec.phases) {
    // A follow-up also asks what changed since the last review.
    sections[ph] = [...(sections[ph] ?? []), ...(ph === 'follow_up' ? [followUpSection(base.id)] : []), section];
    includeCore[ph] = [...new Set([...(includeCore[ph] ?? []), 'vte' as const])];
  }
  return {
    ...base,
    sections,
    includeCore,
    ownNutritionTargets: true,
    planRules: [...base.planRules, conditionRule(spec)],
    condition: spec,
  };
}
