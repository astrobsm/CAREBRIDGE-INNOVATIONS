/**
 * "Write with Claude": the same facts the app summary is written from
 * (summary.ts clerkingFacts / followUpFacts: age and sex only, no name,
 * hospital number or phone), de-identified again with the patient's own
 * identifiers, sent through the server proxy. The model is chosen on the
 * server; nothing here talks to Anthropic directly.
 */
import { aiFailureReason, proxyChat } from '../../../services/aiProxy';
import { deidentifyText } from './aiSuggestions';
import type { ClerkingFacts, FollowUpFacts } from './summary';

export const SUMMARY_SYSTEM_PROMPT = `You are a consultant plastic and reconstructive surgeon writing the summary at the top of a clerking in a Nigerian hospital's case notes.
You receive a de-identified JSON object of exactly what was documented. "kind" is "initial" (a first clerking) or "follow_up" (a review).
Write 2 to 5 short paragraphs of concise consultant-style clinical prose:
- for an initial clerking: who (age and sex as given), presenting complaints with durations, the key history features, relevant past, drug, allergy and social history, examination findings and vital signs, the impression and problem list, then the agreed plan (key investigations, treatment, follow-up);
- for a follow-up: interval history, the response of each problem, examination, and the changes to the plan.
Strict rules:
- Use ONLY facts present in the JSON. Never add a finding, diagnosis, investigation, treatment, drug, dose or plan that is not there.
- Never describe something as normal, absent or negative unless the JSON says so. Leave out anything empty or missing; do not mention that it is missing, except that an allergy status of "not_recorded" must be stated as not recorded.
- Give drug doses only exactly as written in the JSON.
- Refer to the patient only by the age and sex given.
- British spelling. Plain text only: no headings, bullet points, markdown or preamble.`;

/** Ask Claude for the summary. Throws with a readable reason when it fails. */
export async function requestClaudeSummary(
  facts: ClerkingFacts | FollowUpFacts,
  identifiers: Array<string | null | undefined> = [],
): Promise<string> {
  const prompt = deidentifyText(JSON.stringify(facts).slice(0, 40000), identifiers);
  let text: string;
  try {
    text = await proxyChat({ system: SUMMARY_SYSTEM_PROMPT, prompt, maxTokens: 1500 });
  } catch (e) {
    throw new Error(aiFailureReason(e));
  }
  const out = String(text || '').replace(/^```[a-z]*\s*|\s*```$/g, '').trim();
  if (!out) throw new Error(aiFailureReason(new Error('Claude returned an empty summary')));
  return out;
}
