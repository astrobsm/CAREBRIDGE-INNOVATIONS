/**
 * ECG and Doppler readings from a photo or scan: the prompts and the parsers.
 * Pure. The call is in assistedClient.ts.
 *
 * What comes back is a DRAFT. Every field starts as 'draft' and reaches the
 * engine only once the clinician confirms or edits it (readings.ts). Anything
 * the model cannot read is 'cannot_determine' / null and is never filled in.
 * Only the age band and sex go with the image; the image itself is redacted
 * first (redaction.ts).
 */
import type { ConfirmState, DopplerLeg, DopplerReport, EcgField, EcgReading, Waveform } from './types';
import { ECG_FIELDS } from './readings';

export const ECG_SYSTEM = `You read a photographed or scanned 12-lead ECG for a pre-operative assessment. You are assisting a clinician who will check every field.

Rules:
- Report ONLY what you can see. If a value cannot be measured reliably from this image, return null (numbers) or "cannot_determine" (categories). NEVER estimate or invent a measurement.
- If the machine's printed measurements or interpretation are visible, copy them into "machineText" exactly, and use the printed numbers.
- Give your confidence for each field (high, medium or low) and say why in "notes".
- Use paediatric normal ranges for a child.

Return ONE JSON object:
{
 "rate": number|null, "rhythm": "sinus|af|flutter|svt|vt|paced|other|cannot_determine",
 "prMs": number|null, "qrsMs": number|null, "qtMs": number|null, "qtcMs": number|null, "qtcMethod": "Bazett|Fridericia|machine|null",
 "axis": "normal|left|right|extreme|cannot_determine",
 "avBlock": "none|first|mobitz1|mobitz2|complete|cannot_determine",
 "bundleBranchBlock": "none|rbbb|lbbb|bifascicular|cannot_determine",
 "acuteIschaemia": true|false|null, "oldInfarct": true|false|null, "lvh": true|false|null, "lvhStrain": true|false|null,
 "quality": "good|adequate|poor", "machineText": string|null,
 "confidence": {"<field>": "high|medium|low"},
 "notes": "..."
}`;

export const ecgUserText = (ctx: { ageBand: string; sex: string }) =>
  `Patient: ${ctx.ageBand}, ${ctx.sex}. Read this ECG. Return the JSON only.`;

export const DOPPLER_SYSTEM = `You extract values from a photographed or scanned arterial / venous Doppler or vascular-lab report of the legs, for a diabetic-foot pre-operative assessment. A clinician will check every field.

Rules:
- Copy ONLY values printed in the report. If a value is not in the report, return null and list it under "notStated". NEVER calculate, estimate or invent a value (the app calculates ABI and TBI itself).
- Keep right and left apart. Pressures in mmHg; TcPO2 in mmHg.

Return ONE JSON object:
{
 "right": {"brachialMmHg": n|null, "dpMmHg": n|null, "ptMmHg": n|null, "abi": n|null, "toePressureMmHg": n|null, "tbi": n|null, "tcpo2MmHg": n|null,
   "waveforms": {"femoral": "triphasic|biphasic|monophasic|absent|null", "popliteal": "...", "pt": "...", "dp": "..."},
   "stenosis": string|null, "nonCompressible": true|false|null, "dvt": true|false|null, "venousReflux": true|false|null},
 "left": { ...same... },
 "conclusion": string|null,
 "notStated": ["..."],
 "notes": "..."
}`;

export const dopplerUserText = (ctx: { ageBand: string; sex: string }) =>
  `Patient: ${ctx.ageBand}, ${ctx.sex}. Extract the values from this report. Return the JSON only.`;

function parseJson(raw: string): Record<string, unknown> {
  const strip = raw.replace(/^```(?:json)?\s*|\s*```$/g, '');
  try { return JSON.parse(strip); } catch { /* fall through */ }
  const m = raw.match(/\{[\s\S]*\}/);
  if (m) { try { return JSON.parse(m[0]); } catch { /* fall through */ } }
  throw new Error('The reading could not be understood. Enter the values by hand.');
}

const num = (v: unknown, lo: number, hi: number): number | null => {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi ? n : null;
};
const bool = (v: unknown): boolean | null => (v === true || v === false ? v : null);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T | null => {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return (allowed as readonly string[]).includes(s) ? (s as T) : s ? ('cannot_determine' as T) : null;
};
const str = (v: unknown, max = 600) => (typeof v === 'string' && v.trim() && v.trim().toLowerCase() !== 'null' ? v.trim().slice(0, max) : null);

export interface EcgDraftExtras { confidence: Partial<Record<EcgField, string>>; notes: string | null }

/** Parse the vision reply into a draft reading; every field present starts as 'draft'. */
export function parseEcgReply(raw: string): EcgReading & { draft: EcgDraftExtras } {
  const j = parseJson(raw);
  const r: EcgReading = {
    origin: 'assisted',
    rate: num(j.rate, 15, 350),
    rhythm: oneOf(j.rhythm, ['sinus', 'af', 'flutter', 'svt', 'vt', 'paced', 'other', 'cannot_determine'] as const),
    prMs: num(j.prMs, 40, 600),
    qrsMs: num(j.qrsMs, 30, 300),
    qtMs: num(j.qtMs, 150, 800),
    qtcMs: num(j.qtcMs, 200, 800),
    qtcMethod: str(j.qtcMethod, 40),
    axis: str(j.axis, 40),
    avBlock: oneOf(j.avBlock, ['none', 'first', 'mobitz1', 'mobitz2', 'complete', 'cannot_determine'] as const),
    bundleBranchBlock: oneOf(j.bundleBranchBlock, ['none', 'rbbb', 'lbbb', 'bifascicular', 'cannot_determine'] as const),
    acuteIschaemia: bool(j.acuteIschaemia),
    oldInfarct: bool(j.oldInfarct),
    lvh: bool(j.lvh),
    lvhStrain: bool(j.lvhStrain),
    quality: str(j.quality, 40),
    machineText: str(j.machineText, 1500),
  };
  const confirm: Partial<Record<EcgField, ConfirmState>> = {};
  for (const f of ECG_FIELDS) if (r[f] != null) confirm[f] = 'draft';
  r.confirm = confirm;
  const conf = (j.confidence && typeof j.confidence === 'object' ? j.confidence : {}) as Record<string, unknown>;
  const confidence: Partial<Record<EcgField, string>> = {};
  for (const f of ECG_FIELDS) { const c = str(conf[f], 10); if (c) confidence[f] = c; }
  return { ...r, draft: { confidence, notes: str(j.notes, 1500) } };
}

const WAVES = ['triphasic', 'biphasic', 'monophasic', 'absent'] as const;

function parseLeg(v: unknown): DopplerLeg | null {
  if (!v || typeof v !== 'object') return null;
  const x = v as Record<string, unknown>;
  const w = (x.waveforms && typeof x.waveforms === 'object' ? x.waveforms : {}) as Record<string, unknown>;
  const waveforms: DopplerLeg['waveforms'] = {};
  for (const k of ['femoral', 'popliteal', 'pt', 'dp'] as const) {
    const s = typeof w[k] === 'string' ? (w[k] as string).toLowerCase() : '';
    if ((WAVES as readonly string[]).includes(s)) waveforms[k] = s as Waveform;
  }
  const leg: DopplerLeg = {
    brachialMmHg: num(x.brachialMmHg, 30, 300), dpMmHg: num(x.dpMmHg, 0, 350), ptMmHg: num(x.ptMmHg, 0, 350),
    abi: num(x.abi, 0, 3), toePressureMmHg: num(x.toePressureMmHg, 0, 250), tbi: num(x.tbi, 0, 2), tcpo2MmHg: num(x.tcpo2MmHg, 0, 120),
    waveforms: Object.keys(waveforms).length ? waveforms : undefined,
    stenosis: str(x.stenosis, 400), nonCompressible: bool(x.nonCompressible), dvt: bool(x.dvt), venousReflux: bool(x.venousReflux),
  };
  const anything = Object.entries(leg).some(([, val]) => val != null);
  return anything ? leg : null;
}

/** Parse the extraction into a draft report; each side and the conclusion start as 'draft'. */
export function parseDopplerReply(raw: string): DopplerReport & { notStated: string[]; notes: string | null } {
  const j = parseJson(raw);
  const right = parseLeg(j.right);
  const left = parseLeg(j.left);
  const conclusion = str(j.conclusion, 1500);
  const confirm: DopplerReport['confirm'] = {};
  if (right) confirm.right = 'draft';
  if (left) confirm.left = 'draft';
  if (conclusion) confirm.conclusion = 'draft';
  const notStated = (Array.isArray(j.notStated) ? j.notStated : []).map(x => str(x, 80)).filter((x): x is string => !!x).slice(0, 30);
  return { origin: 'assisted', right, left, conclusion, confirm, notStated, notes: str(j.notes, 1500) };
}

/**
 * Words from a machine's printed ECG interpretation → a reading the clinician
 * has typed (origin 'machine', counts as theirs). Recognises the common phrases only.
 */
export function ecgFromMachineText(text: string, at?: string): EcgReading {
  const t = text.toLowerCase();
  const n = (re: RegExp) => { const m = text.match(re); return m ? Number(m[1]) : null; };
  const r: EcgReading = { origin: 'machine', at, machineText: text.slice(0, 1500) };
  r.rate = n(/(?:vent(?:ricular)?\.?\s*rate|rate|hr)\s*[:=]?\s*(\d{2,3})/i);
  r.prMs = n(/\bpr(?:\s*int(?:erval)?)?\s*[:=]?\s*(\d{2,3})\s*ms/i);
  r.qrsMs = n(/\bqrs(?:\s*dur(?:ation)?)?\s*[:=]?\s*(\d{2,3})\s*ms/i);
  const qtPair = text.match(/\bqt\s*\/\s*qtc[a-z]*\s*[:=]?\s*(\d{3})\s*\/\s*(\d{3})/i);
  if (qtPair) { r.qtMs = Number(qtPair[1]); r.qtcMs = Number(qtPair[2]); }
  else { r.qtMs = n(/\bqt\s*[:=]?\s*(\d{3})\s*ms/i); r.qtcMs = n(/\bqtc[a-z]*\s*[:=]?\s*(\d{3})/i); }
  if (/atrial fibrillation/.test(t)) r.rhythm = 'af';
  else if (/atrial flutter/.test(t)) r.rhythm = 'flutter';
  else if (/paced/.test(t)) r.rhythm = 'paced';
  else if (/sinus/.test(t)) r.rhythm = 'sinus';
  if (/complete (heart|av) block|third[- ]degree/.test(t)) r.avBlock = 'complete';
  else if (/mobitz (ii|2)|second[- ]degree.*type (ii|2)/.test(t)) r.avBlock = 'mobitz2';
  else if (/mobitz (i|1)\b|wenckebach/.test(t)) r.avBlock = 'mobitz1';
  else if (/first[- ]degree|1st degree/.test(t)) r.avBlock = 'first';
  if (/left bundle branch block|\blbbb\b/.test(t)) r.bundleBranchBlock = 'lbbb';
  else if (/right bundle branch block|\brbbb\b/.test(t)) r.bundleBranchBlock = 'rbbb';
  if (/acute (mi|infarct)|st elevation|stemi|injury pattern|acute ischemi|acute ischaemi/.test(t)) r.acuteIschaemia = true;
  if (/old (inferior |anterior |lateral |septal )?infarct|prior infarct|q waves/.test(t)) r.oldInfarct = true;
  if (/left ventricular hypertrophy|\blvh\b/.test(t)) { r.lvh = true; if (/repolari[sz]ation|strain/.test(t)) r.lvhStrain = true; }
  return r;
}
