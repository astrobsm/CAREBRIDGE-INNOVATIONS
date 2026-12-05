/**
 * The network half of Assisted analysis (text, ECG and Doppler readings).
 * Everything sent is built by the pure modules (assisted.ts, imaging.ts) and
 * passes through the scribe's identifier scrub; replies are re-identified on
 * this device. Failures come back as readable text without the provider's name.
 */
import { aiFailureReason, proxyChat, proxyVisionJsonText } from '../../../services/aiProxy';
import { scrubCaseText } from '../../clinical/scribe/report/claudeCase';
import type { Patient } from '../../../types';
import { ASSISTED_SYSTEM, assistedFailureText, buildAssistedPayload, leaksHiv, parseAssisted, type AssistedResult } from './assisted';
import { DOPPLER_SYSTEM, ECG_SYSTEM, dopplerUserText, ecgUserText, parseDopplerReply, parseEcgReply } from './imaging';
import type { DopplerReport, EcgReading, FitnessAssessment, FitnessInputs } from './types';

export function reidentify(text: string, p: Partial<Patient> | null): string {
  if (!p) return text;
  const name = [p.firstName, p.lastName].filter(Boolean).join(' ') || 'the patient';
  return text.replace(/\[PATIENT\]/g, name).replace(/\[HOSPITAL-NO\]/g, p.hospitalNumber || '[hospital no.]');
}

export async function requestAssistedAnalysis(i: FitnessInputs, a: FitnessAssessment, patient: Partial<Patient> | null, opts: { includeHiv: boolean }): Promise<AssistedResult> {
  const json = JSON.stringify(buildAssistedPayload(i, a, opts));
  const prompt = scrubCaseText(`CASE (de-identified):\n${json}`, patient);
  if (!opts.includeHiv && leaksHiv(prompt)) throw new Error('HIV details were found in the outgoing text although they are excluded — not sent. Remove them from the free-text fields or include HIV details.');
  let raw: string;
  try {
    raw = await proxyChat({ system: ASSISTED_SYSTEM, prompt, maxTokens: 6000, responseFormat: { type: 'json_object' } });
  } catch (e) {
    throw new Error(`${assistedFailureText(aiFailureReason(e))} The rules-based assessment is unaffected.`);
  }
  const parsed = parseAssisted(raw);
  if (!parsed) throw new Error('Assisted analysis returned an unreadable answer. The rules-based assessment is unaffected.');
  return { ...parsed, improvedNote: reidentify(parsed.improvedNote, patient) };
}

export async function requestEcgReading(imageDataUrl: string, ctx: { ageBand: string; sex: string }): Promise<EcgReading> {
  try {
    const raw = await proxyVisionJsonText([imageDataUrl], ECG_SYSTEM, ecgUserText(ctx), 2500);
    return parseEcgReply(raw);
  } catch (e) {
    throw new Error(`${assistedFailureText(aiFailureReason(e))} Enter the readings by hand instead.`);
  }
}

export async function requestDopplerReading(imageDataUrl: string, ctx: { ageBand: string; sex: string }): Promise<DopplerReport> {
  try {
    const raw = await proxyVisionJsonText([imageDataUrl], DOPPLER_SYSTEM, dopplerUserText(ctx), 3000);
    return parseDopplerReply(raw);
  } catch (e) {
    throw new Error(`${assistedFailureText(aiFailureReason(e))} Enter the values by hand instead.`);
  }
}
