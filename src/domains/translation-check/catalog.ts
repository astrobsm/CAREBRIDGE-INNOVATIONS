/**
 * Every translated line of the patient handouts, per language, grouped by
 * handout, with its stable key (owner, 30 Dec 2026: translation check link).
 *
 * Inventory of translated patient text (31 Dec 2026):
 *   - SHARED_TEXT (condition/handoutText.ts): headings, medicine routes,
 *     frequencies, purposes, meal labels shared by the condition handouts.
 *     Keys "shared.<path>".
 *   - CONDITION_TEXT (condition/handoutText.ts): the condition handouts
 *     (diabetic foot, pressure sore, ... chronic leg ulcer). Keys
 *     "condition.<handout>.<path>".
 *   - HANDOUT_TEXT (wounds/sickleUlcer/handout.ts): the sickle cell leg
 *     ulcer handout; the condition handouts also print 10 of its lines.
 *     Keys "sickle.<path>".
 * Not included: the tube-feeding steps (English by owner choice), meal-plan
 * food names and shopping lists (English data), the English handouts.
 */

import { CONDITION_TEXT, SHARED_TEXT, type ConditionHandoutKey } from '../clinical/procedureReview/condition/handoutText';
import { HANDOUT_TEXT } from '../wounds/sickleUlcer/handout';
import { HANDOUT_LANGUAGES } from '../wounds/sickleUlcer/draft';
import { pairLines, type CheckLanguage, type LinePair } from './checks';

export interface CatalogGroup { id: string; title: string; lines: LinePair[] }

export const LANGUAGE_LABEL: Record<CheckLanguage, string> = Object.fromEntries(
  HANDOUT_LANGUAGES.filter(l => l.id !== 'en').map(l => [l.id, l.label]),
) as Record<CheckLanguage, string>;

export const CONDITION_KEYS = Object.keys(CONDITION_TEXT) as ConditionHandoutKey[];

/** The handouts and their lines for one language, in a fixed order. */
export function catalogFor(language: CheckLanguage): CatalogGroup[] {
  return [
    { id: 'shared', title: 'Shared lines (all condition handouts)', lines: pairLines('shared', SHARED_TEXT.en, SHARED_TEXT[language]) },
    { id: 'sickle', title: `${HANDOUT_TEXT.en.title} (sickle cell)`, lines: pairLines('sickle', HANDOUT_TEXT.en, HANDOUT_TEXT[language]) },
    ...CONDITION_KEYS.map(k => ({
      id: `condition.${k}`,
      title: CONDITION_TEXT[k].en.title,
      lines: pairLines(`condition.${k}`, CONDITION_TEXT[k].en, CONDITION_TEXT[k][language]),
    })),
  ];
}

/** Every line for one language, keyed. */
export function catalogLines(language: CheckLanguage): Map<string, LinePair> {
  return new Map(catalogFor(language).flatMap(g => g.lines).map(l => [l.key, l]));
}
