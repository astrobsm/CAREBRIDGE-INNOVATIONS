/**
 * Reusing an existing module's content in a condition review. The registry
 * requires every module to own its field ids (`${moduleId}.`), so a condition
 * review that reuses, say, the diabetic foot debridement sections renames
 * their ids to its own, and runs the original scores and rules on answers
 * renamed back. The IWGDF (or NPIAP, or tendon) content stays in one place.
 *
 * Every id-bearing part is renamed: section ids, field ids, showWhen,
 * prefillFrom, and the function props (visibleWhen, derive, suggestPicks)
 * are given the original ids.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../../data/encounterModel';
import type { PlanContext, PlanRule, ScoreMap, ScoreRule } from '../types';

export interface NamespaceAdapter {
  /** Original id → the review's id (ids of other modules and the core are unchanged). */
  toNew: (id: string) => string;
  /** The review's id → the original id. */
  toOld: (id: string) => string;
  answersToOld: (a: EncounterAnswers) => EncounterAnswers;
  /** The plan context as the original module's rules expect it. */
  ctxToOld: (ctx: PlanContext) => PlanContext;
  field: (f: EncounterField) => EncounterField;
  section: (s: EncounterSection) => EncounterSection;
  score: (r: ScoreRule) => ScoreRule;
  rule: (r: PlanRule) => PlanRule;
}

export function namespaceAdapter(from: string, to: string): NamespaceAdapter {
  const swap = (a: string, b: string) => (id: string) => (id.startsWith(`${a}.`) ? `${b}.${id.slice(a.length + 1)}` : id);
  const toNew = swap(from, to);
  const toOld = swap(to, from);
  const answersToOld = (a: EncounterAnswers): EncounterAnswers => {
    const out: EncounterAnswers = {};
    for (const [k, v] of Object.entries(a)) out[toOld(k)] = v;
    return out;
  };
  const scoresToOld = (s: ScoreMap): ScoreMap => {
    const out: ScoreMap = {};
    for (const [k, v] of Object.entries(s)) out[toOld(k)] = { ...v, id: toOld(v.id) };
    return out;
  };
  // The same original field gives the same renamed object, so a field shared
  // by two phases stays one object (carryForward relies on it).
  const fields = new WeakMap<EncounterField, EncounterField>();
  const sections = new WeakMap<EncounterSection, EncounterSection>();
  const field = (f: EncounterField): EncounterField => {
    const hit = fields.get(f);
    if (hit) return hit;
    const { visibleWhen, derive, suggestPicks } = f;
    const out: EncounterField = {
      ...f,
      id: toNew(f.id),
      ...(f.showWhen ? { showWhen: { ...f.showWhen, field: toNew(f.showWhen.field) } } : {}),
      ...(f.prefillFrom ? { prefillFrom: toNew(f.prefillFrom) } : {}),
      ...(visibleWhen ? { visibleWhen: (a: EncounterAnswers) => visibleWhen(answersToOld(a)) } : {}),
      ...(derive ? { derive: (a: EncounterAnswers) => derive(answersToOld(a)) } : {}),
      ...(suggestPicks ? { suggestPicks: (a: EncounterAnswers) => suggestPicks(answersToOld(a)) } : {}),
    };
    fields.set(f, out);
    return out;
  };
  const section = (s: EncounterSection): EncounterSection => {
    const hit = sections.get(s);
    if (hit) return hit;
    const out = { ...s, id: toNew(s.id), fields: s.fields.map(field) };
    sections.set(s, out);
    return out;
  };
  const score = (r: ScoreRule): ScoreRule => input => {
    const out = r({ ...input, answers: answersToOld(input.answers) });
    return out ? { ...out, id: toNew(out.id) } : null;
  };
  const ctxToOld = (ctx: PlanContext): PlanContext => ({ ...ctx, answers: answersToOld(ctx.answers), scores: scoresToOld(ctx.scores) });
  const rule = (r: PlanRule): PlanRule => ctx => r(ctxToOld(ctx));
  return { toNew, toOld, answersToOld, ctxToOld, field, section, score, rule };
}
