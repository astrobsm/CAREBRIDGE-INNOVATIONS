/**
 * Small pieces several condition reviews share.
 *
 * NSAIDs: the owner decided on 26 Dec 2026 that the diabetic foot ulcer
 * review never suggests a regular NSAID, whatever the kidney function
 * (kidney risk in diabetes). The pressure sore and hand infection reviews
 * apply the same block when diabetes is recorded — an extension of that
 * decision, DRAFT until the owner confirms it.
 *
 * Osteomyelitis: the owner decided (26 Dec) that the review asks directly
 * whether it is acute or chronic, instead of inferring it from the time to
 * presentation. "Not known" codes the unspecified osteomyelitis (M86.9).
 */
import type { EncounterAnswers } from '../../data/encounterModel';
import type { PlanContext, PlanRule } from '../types';
import { isOneOf } from '../core/answers';

export const NSAID_BLOCK_TEXT = 'No NSAIDs: kidney risk in diabetes (owner decision 26 Dec)';

/** Diabetes recorded in the core answers (diet, tablets or insulin). */
export const diabetesRecorded = (ctx: PlanContext) => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin');

/** The caution line, always (diabetic foot ulcer review). */
export const nsaidBlockAlways: PlanRule = () => ({ cautions: [NSAID_BLOCK_TEXT] });

/** The caution line when diabetes is recorded (pressure sore, hand infection). */
export const diabetesNsaidBlock: PlanRule = ctx => (diabetesRecorded(ctx) ? { cautions: [NSAID_BLOCK_TEXT] } : null);

export const OSTEO_TYPE_OPTIONS = [
  { value: 'acute', label: 'Acute' },
  { value: 'chronic', label: 'Chronic' },
  { value: 'unknown', label: 'Not known' },
];

/** The acute / chronic answer, or null when it was not answered. */
export function osteoTypeOf(a: EncounterAnswers, id: string): 'acute' | 'chronic' | 'unknown' | null {
  const v = a[id];
  return v === 'acute' || v === 'chronic' || v === 'unknown' ? v : null;
}
