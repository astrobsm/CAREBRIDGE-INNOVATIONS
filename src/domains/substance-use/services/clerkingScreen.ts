/**
 * Clerking social history -> substance-use screen.
 *
 * When the social history records heavy alcohol use, current tobacco use or
 * any other substance, the clerking's rule suggestions offer a substance-use
 * screen (a plan line the clinician accepts or rejects like any other), and
 * for a current smoker, cessation advice. Called from
 * clinical/clerking/engine.ts ruleSuggestions(). Pure.
 */
import type { Suggestion } from '../../clinical/clerking/types';

export const SCREEN_SUGGESTION_ID = 'rules:inv:substance-use screen';
export const CESSATION_SUGGESTION_ID = 'rules:tx:smoking cessation advice';

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)]);

/** Why the social history calls for a screen (empty when it does not). */
export function substanceScreenReasons(social: Record<string, unknown> | undefined | null): string[] {
  if (!social) return [];
  const out: string[] = [];
  if (social.alcohol === 'Heavy') out.push('Heavy alcohol use (social history)');
  if (social.smoking === 'Current smoker') out.push('Current smoker (social history)');
  if (social.smoking === 'Snuff / chewing tobacco') out.push('Snuff / chewing tobacco (social history)');
  const other = list(social.substances).filter(s => !['None', 'Unknown'].includes(s));
  if (other.length) out.push(`Other substances: ${other.join(', ')} (social history)`);
  return out;
}

export function substanceScreenSuggestions(social: Record<string, unknown> | undefined | null): Suggestion[] {
  const reasons = substanceScreenReasons(social);
  if (!reasons.length) return [];
  const out: Suggestion[] = [{
    id: SCREEN_SUGGESTION_ID, kind: 'investigation', source: 'rules', decision: 'pending', priority: 'routine',
    text: 'Substance-use screen and withdrawal-risk assessment (Substance use module)',
    reasons: [...reasons, 'Peri-operative risk: withdrawal after surgery, analgesic tolerance, flap / graft healing'],
  }];
  if (social?.smoking === 'Current smoker' || social?.smoking === 'Snuff / chewing tobacco') {
    out.push({
      id: CESSATION_SUGGESTION_ID, kind: 'treatment', source: 'rules', decision: 'pending', priority: 'routine',
      text: 'Smoking / tobacco cessation advice; stop at least 4 weeks before flap or graft surgery',
      reasons: ['Nicotine and carbon monoxide impair flap and graft perfusion and wound healing'],
    });
  }
  return out;
}
