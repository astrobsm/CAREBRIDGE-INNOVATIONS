/**
 * Sickle cell leg ulcer module, stage 2: asking for a draft. The request is
 * built and de-identified on the device (draft.ts) and sent through the
 * practice's server proxy (/api/ai-chat): the key and the model stay on the
 * server. Saving, editing and approving do not need the network.
 */
import type { Patient } from '../../../types';
import type { ProtocolDraft } from '../../clinical/procedureReview/types';
import { recordAddresses, recordIdentifiers, scrubText } from '../../patient-record/recordContext';
import { assistedReviewFailure } from '../assisted/core';
import type { ScuInput, ScuResult } from './engine';
import {
  SCU_DRAFT_SYSTEM_PROMPT, buildScuDraftRequest, newScuDraft, parseScuDraftReply,
  type DraftActor, type HandoutLanguage, type ScuTask,
} from './draft';

/** The text call, replaceable in tests. Returns the raw reply. */
export type DraftTransport = (system: string, prompt: string, signal?: AbortSignal) => Promise<string>;

const defaultTransport: DraftTransport = async (system, prompt, signal) => {
  const { proxyChat } = await import('../../../services/aiProxy');
  return proxyChat({ system, prompt, maxTokens: 6000, responseFormat: { type: 'json_object' }, effort: 'medium', signal });
};

/** Scrub what could identify the patient: names, hospital number, phones, email, addresses, dates. */
export const scuScrubber = (patient: Partial<Patient> | null | undefined) => {
  const ids = recordIdentifiers(patient);
  const addresses = recordAddresses(patient);
  return (text: string) => scrubText(text, ids, addresses);
};

export interface RequestScuDraftInput {
  patient: Partial<Patient>;
  task: ScuTask;
  language?: HandoutLanguage;
  input: ScuInput;
  result: ScuResult;
  by: DraftActor;
}

/** Ask for a draft. Throws a message fit for the screen. Does not save. */
export async function requestScuDraft(i: RequestScuDraftInput, opts: { transport?: DraftTransport; signal?: AbortSignal; now?: () => Date } = {}): Promise<ProtocolDraft> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    throw new Error('Drafting needs an internet connection. The review is saved; try again when you are online.');
  }
  const prompt = buildScuDraftRequest({ task: i.task, language: i.language, input: i.input, result: i.result, scrub: scuScrubber(i.patient) });
  let raw = '';
  try {
    raw = await (opts.transport ?? defaultTransport)(SCU_DRAFT_SYSTEM_PROMPT, prompt, opts.signal);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/not configured|ANTHROPIC_API_KEY/i.test(msg)) throw new Error('Drafting is not set up on the server yet.');
    throw new Error(`The draft could not be made: ${assistedReviewFailure(msg).replace(/the assisted review/gi, 'the drafting service').replace(/Assisted review/g, 'Drafting')}`);
  }
  const parsed = parseScuDraftReply(raw);
  if (!parsed.ok) throw new Error(`The draft came back incomplete (${parsed.error}). Try again.`);
  return newScuDraft(i.task, i.language, parsed.sections, i.result, i.by, (opts.now?.() ?? new Date()).toISOString());
}
