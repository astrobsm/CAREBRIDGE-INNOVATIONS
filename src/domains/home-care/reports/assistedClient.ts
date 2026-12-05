/**
 * The network half of the report's Assisted analysis. The prompt is built by
 * the pure assisted.ts, passed through the scribe's identifier scrub, checked
 * for HIV text when HIV is excluded (nothing is sent if it leaks), and the
 * reply is re-identified on this device. Failures read without the
 * provider's name. The result is a suggestion: never sent automatically.
 */
import { aiFailureReason, proxyChat } from '../../../services/aiProxy';
import type { Patient } from '../../../types';
import { parseJsonObject } from '../../clinical/clerkingPlan/aiPlan';
import { scrubCaseText } from '../../clinical/scribe/report/claudeCase';
import { assistedFailureText, leaksHiv } from '../../surgery/fitness/assisted';
import { mentionsHiv } from '../conditions';
import type { ReportContent } from './reportTypes';
import { buildReportPrompt, mergeAssisted, parseReportAssisted, REPORT_ASSISTED_SYSTEM, type AssistedNames } from './assisted';
import type { WeekData } from './weeklyDraft';

export async function requestReportAssisted(d: WeekData, draft: ReportContent, patient: Partial<Patient> | null, names: AssistedNames, opts: { includeHiv: boolean }): Promise<ReportContent> {
  const prompt = scrubCaseText(buildReportPrompt(d, draft, names, opts), patient);
  if (!opts.includeHiv && (leaksHiv(prompt) || mentionsHiv(prompt))) {
    throw new Error('HIV details were found in the outgoing text although they are excluded — nothing was sent. Remove them from the visit notes or tick "Include HIV information".');
  }
  let raw: string;
  try {
    raw = await proxyChat({ system: REPORT_ASSISTED_SYSTEM, prompt, maxTokens: 4000, responseFormat: { type: 'json_object' } });
  } catch (e) {
    throw new Error(`${assistedFailureText(aiFailureReason(e))} The rules-based draft is unaffected.`);
  }
  const parsed = parseReportAssisted(parseJsonObject(raw).obj);
  if (!parsed) throw new Error('Assisted analysis returned an unreadable answer. The rules-based draft is unaffected.');
  return mergeAssisted(draft, parsed, names, d.patient.firstName, opts);
}
