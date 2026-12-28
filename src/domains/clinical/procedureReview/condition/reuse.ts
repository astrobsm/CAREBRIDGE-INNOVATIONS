/**
 * Reusing an existing procedure module's rules and scores in a condition
 * review whose phases differ (a condition review is reviewed at
 * 'wound_review' and 'follow_up'; the procedure modules at 'pre_op',
 * 'post_op' and 'follow_up'). The borrowed rule runs only at the review's
 * phase and sees the phase it was written for, so its content stays in one
 * place. Combine with condition/adapt.ts namespaceAdapter for the field ids.
 */
import type { EncounterField, EncounterSection } from '../../data/encounterModel';
import type { PlanContext, PlanRule, ReviewPhase, ScoreRule } from '../types';

/** A rule that runs at `phase` and is told it is `as`; `when` adds a condition on the (review's) context. */
export function ruleAtPhase(r: PlanRule, phase: ReviewPhase, as: ReviewPhase, when?: (ctx: PlanContext) => boolean): PlanRule {
  return ctx => (ctx.phase === phase && (!when || when(ctx)) ? r({ ...ctx, phase: as }) : null);
}

/** A score that runs at `phase` and is told it is `as`. */
export function scoreAtPhase(s: ScoreRule, phase: ReviewPhase, as: ReviewPhase): ScoreRule {
  return input => (input.phase === phase ? s({ ...input, phase: as }) : null);
}

/** The fields of these sections with these (original) ids, in the order given. */
export function pickFields(sections: EncounterSection[], ids: string[]): EncounterField[] {
  const all = sections.flatMap(s => s.fields);
  return ids.map(id => {
    const f = all.find(x => x.id === id);
    if (!f) throw new Error(`pickFields: no field ${id}`);
    return f;
  });
}

/** The fields of a section other than these (original) ids. */
export function otherFields(section: EncounterSection, ids: string[]): EncounterField[] {
  return section.fields.filter(f => !ids.includes(f.id));
}
