/**
 * "Structure with Claude": turns the surgeon's dictated / typed account of
 * the operation into the structured note, using the owner's extraction
 * prompt (prompt.md, kept word for word) through the existing proxy
 * (services/aiProxy → /api/ai-chat).
 *
 *   1. The text is de-identified before it leaves the device.
 *   2. Claude's reply is checked field by field in code: a value outside its
 *      vocabulary, a number that is not a number, a time that is not a time,
 *      is DROPPED (left blank) and listed in `unresolved` for the surgeon.
 *   3. `problems` are recomputed in code (checks.ts); the model's own list is
 *      not trusted.
 *   4. Nothing is saved until the surgeon has reviewed the form and pressed
 *      Save; blocking problems stop the save.
 */
import PROMPT from './prompt.md?raw';
import { aiFailureReason, proxyChat } from '../../../services/aiProxy';
import { deidentifyText } from '../../clinical/clerking/aiSuggestions';
import { FIELDS, type Drain, type HeldMedication, type NoteFields, type PrepStep, type Specimen, type StructuredPostOpNote } from './types';
import { inVocab, type VocabName } from './vocab';

export const STRUCTURED_NOTE_PROMPT: string = PROMPT;

/** Added after the owner's prompt; changes how the reply is sent, not the rules. */
export const TRANSPORT_NOTES = `## Notes from the app (they do not change any rule above)

- You may leave out any key whose value would be null or [] — a missing key is read as null. Keep "hairRemoval" ("NOT_RECORDED" unless the surgeon said otherwise).
- The app recomputes "problems" itself; return "problems": [].
- The text was de-identified on the device: [PATIENT], [HOSPITAL-NO], [PHONE] and [EMAIL] stand for removed identifiers. Never try to restore them.
- Clock times: the operation date and time zone are given with the text. Resolve a stated clock time ("at 6pm", "tomorrow 8am") on that date in that zone and write it with the offset (e.g. 2026-12-06T18:00:00+01:00). If the day or time is not clear, leave it null and add the phrase to "unresolved".`;

export const SYSTEM_PROMPT = `${STRUCTURED_NOTE_PROMPT.trim()}\n\n${TRANSPORT_NOTES}`;

export interface ExtractInput {
  dictation: string;
  /** yyyy-MM-dd of the operation (Africa/Lagos). */
  operationDate: string;
  /** The patient's own identifiers, scrubbed from the text as a safety net. */
  identifiers?: Array<string | null | undefined>;
}

export function buildUserPrompt(i: ExtractInput): string {
  const text = deidentifyText(i.dictation.trim().slice(0, 30000), i.identifiers ?? []);
  return `Operation date: ${i.operationDate}. Time zone: Africa/Lagos (UTC+01:00).\n\nSURGEON'S ACCOUNT OF THE OPERATION:\n"""\n${text}\n"""`;
}

// ---------------------------------------------------------------------------
// Checking the reply
// ---------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const txt = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : null);

function isoTime(v: unknown): string | null {
  if (typeof v !== 'string' || !v.trim()) return null;
  // A date-time with a time part; a bare date is not an instruction a nurse can act on.
  if (!/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v)) return null;
  return Number.isNaN(Date.parse(v)) ? null : v.trim();
}

function num(v: unknown): number | null | undefined {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && /^\s*-?\d+(\.\d+)?\s*$/.test(v)) return Number(v);
  return undefined; // invalid
}

/** Normalise for the "copied word for word" check: case, spacing and punctuation only. */
const flat = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function findingsCopiedVerbatim(findings: string, dictation: string): boolean {
  const f = flat(findings);
  return !f || flat(dictation).includes(f);
}

export interface ParseResult {
  note: StructuredPostOpNote;
  /** Values Claude returned that were not allowed, as "field: value". */
  dropped: string[];
}

export function parseStructuredReply(raw: unknown, dictation: string): ParseResult {
  const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
  if (!isObj(obj)) throw new Error('The assisted reply was not a JSON object.');
  const src = isObj(obj.note) ? obj.note : {};
  const dropped: string[] = [];
  const drop = (where: string, v: unknown) => dropped.push(`${where}: ${JSON.stringify(v)}`);

  const note: NoteFields = {};
  for (const spec of FIELDS) {
    const v = src[spec.key];
    if (v == null || v === '') { note[spec.key] = null; continue; }
    switch (spec.kind) {
      case 'text': case 'longtext': {
        const t = txt(v);
        if (t == null) drop(spec.key, v);
        note[spec.key] = t;
        break;
      }
      case 'number': {
        const n = num(v);
        if (n === undefined) { drop(spec.key, v); note[spec.key] = null; } else note[spec.key] = n;
        break;
      }
      case 'bool':
        if (typeof v === 'boolean') note[spec.key] = v; else { drop(spec.key, v); note[spec.key] = null; }
        break;
      case 'datetime': {
        const t = isoTime(v);
        if (t == null) drop(spec.key, v);
        note[spec.key] = t;
        break;
      }
      case 'enum':
        if (inVocab(spec.vocab as VocabName, v)) note[spec.key] = v; else { drop(spec.key, v); note[spec.key] = null; }
        break;
      case 'multi': {
        const arr = Array.isArray(v) ? v : [v];
        const ok = [...new Set(arr.filter(x => inVocab(spec.vocab as VocabName, x)) as string[])];
        arr.filter(x => !inVocab(spec.vocab as VocabName, x)).forEach(x => drop(spec.key, x));
        note[spec.key] = ok;
        break;
      }
    }
  }
  // Three states, never a boolean; default NOT_RECORDED.
  if (note.hairRemoval == null) note.hairRemoval = 'NOT_RECORDED';

  const rows = (k: string) => (Array.isArray(obj[k]) ? (obj[k] as unknown[]).filter(isObj) : []);
  const en = (where: string, vocab: VocabName, v: unknown): string | null => {
    if (v == null || v === '') return null;
    if (inVocab(vocab, v)) return v;
    drop(where, v);
    return null;
  };
  const tm = (where: string, v: unknown): string | null => {
    if (v == null || v === '') return null;
    const t = isoTime(v);
    if (t == null) drop(where, v);
    return t;
  };

  const prepSteps: PrepStep[] = rows('prepSteps')
    .map((r, i) => ({ r, i, seq: typeof r.sequence === 'number' ? r.sequence : i + 1 }))
    .sort((a, b) => a.seq - b.seq || a.i - b.i)
    .map(({ r }, i) => ({
      sequence: i + 1,
      kind: en(`prepSteps.${i + 1}.kind`, 'prepKind', r.kind),
      agent: en(`prepSteps.${i + 1}.agent`, 'prepAgent', r.agent),
      dryingMethod: en(`prepSteps.${i + 1}.dryingMethod`, 'dryingMethod', r.dryingMethod),
      agentOther: txt(r.agentOther), site: txt(r.site), notes: txt(r.notes),
    }));
  const drains: Drain[] = rows('drains').map((r, i) => ({
    drainType: en(`drains.${i + 1}.drainType`, 'drainType', r.drainType),
    drainTypeOther: txt(r.drainTypeOther), site: txt(r.site), sizeFr: txt(r.sizeFr),
    suction: en(`drains.${i + 1}.suction`, 'suction', r.suction),
    fixation: txt(r.fixation), monitoring: txt(r.monitoring), removalCriteria: txt(r.removalCriteria),
  }));
  const specimens: Specimen[] = rows('specimens').map((r, i) => ({
    label: txt(r.label), description: txt(r.description), site: txt(r.site),
    destination: en(`specimens.${i + 1}.destination`, 'destination', r.destination),
    destinationOther: txt(r.destinationOther),
  }));
  const heldMedications: HeldMedication[] = rows('heldMedications').map((r, i) => ({
    drugName: txt(r.drugName), previousDose: txt(r.previousDose), reasonHeld: txt(r.reasonHeld),
    restartInstruction: en(`heldMedications.${i + 1}.restartInstruction`, 'restartInstruction', r.restartInstruction),
    restartAt: tm(`heldMedications.${i + 1}.restartAt`, r.restartAt), restartOther: txt(r.restartOther),
  }));

  const unresolved = (Array.isArray(obj.unresolved) ? obj.unresolved : []).map(txt).filter((x): x is string => !!x);
  if (typeof note.findings === 'string' && !findingsCopiedVerbatim(note.findings, dictation)) {
    unresolved.unshift('Findings were not copied word for word from the dictation. Compare them before saving.');
  }
  for (const d of dropped) unresolved.push(`Not a value the form allows, left blank: ${d}`);

  return {
    note: { version: 1, note, prepSteps, drains, specimens, heldMedications, unresolved, dictation, ai: null },
    dropped,
  };
}

/** Ask Claude to structure the account. Throws with a message a clinician can act on. */
export async function requestStructuredNote(i: ExtractInput): Promise<StructuredPostOpNote> {
  if (!i.dictation.trim()) throw new Error('Type or dictate the operation first.');
  let raw: string;
  try {
    raw = await proxyChat({
      system: SYSTEM_PROMPT,
      prompt: buildUserPrompt(i),
      maxTokens: 14000,
      responseFormat: { type: 'json_object' },
      effort: 'low',
    });
  } catch (e) {
    throw new Error(aiFailureReason(e));
  }
  const { note } = parseStructuredReply(raw, i.dictation);
  return { ...note, ai: { at: new Date().toISOString() } };
}
