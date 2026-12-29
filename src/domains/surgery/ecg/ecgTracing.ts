/**
 * ECG tracing reader: the pure half. Two independent reads of one photographed
 * tracing are put side by side and never silently merged:
 *
 *  - the waveform ENGINE (clinician-assistant/services/ecg), which digitises the
 *    trace on this device and measures it;
 *  - the CLAUDE reading (fitness/assistedClient requestEcgReading), a vision
 *    draft of what is printed and visible.
 *
 * Disagreements between them are flagged here, in code. The clinician then
 * confirms, edits or rejects each field (the fitness EcgReading confirm
 * states), and only confirmed or edited fields reach the suggestions or the
 * summary written into the record (fitness/readings confirmedEcg).
 */
import type { WaveformAnalysis } from '../../clinician-assistant/services/ecg/types';
import { ECG_FIELDS, confirmedEcg, unconfirmedEcgFields } from '../fitness/readings';
import { ecgRuleFindings, type EcgRuleContext } from '../fitness/ecgRules';
import type { ConfirmState, EcgField, EcgReading, Level } from '../fitness/types';

export type Rhythm = NonNullable<EcgReading['rhythm']>;
export type FieldSource = 'claude' | 'engine';

/** Below this digitisation quality score the engine's numbers are not trusted. */
export const ENGINE_MIN_QUALITY = 0.4;

// ── Engine → EcgReading ─────────────────────────────────────────────────

/** The engine's free-text rhythm label in the EcgReading vocabulary (null = not determined). */
export function engineRhythm(label: string | null | undefined): Rhythm | null {
  const l = (label ?? '').toLowerCase();
  if (!l || l.includes('could not be determined')) return null;
  // Complete block: the atrial rhythm is reported through avBlock, not here.
  if (l.includes('complete atrioventricular block')) return null;
  if (l.includes('fibrillation')) return 'af';
  if (l.includes('flutter')) return 'flutter';
  // Before VT: "supraventricular tachycardia" contains "ventricular tachycardia".
  if (l.includes('supraventricular')) return 'svt';
  if (l.includes('ventricular tachycardia')) return 'vt';
  if (l.includes('paced')) return 'paced';
  if (l.startsWith('sinus')) return 'sinus';
  return 'other';
}

const has = (a: WaveformAnalysis, k: string) => a.features.includes(k) || a.rhythm.featureKeys.includes(k);

/** The engine's measurements as an EcgReading. Every field starts as a draft. */
export function engineReading(a: WaveformAnalysis): EcgReading {
  const m = a.measurements;
  const round = (v: number | null) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
  const r: EcgReading = {
    origin: 'assisted',
    rate: round(m.heartRateBpm),
    rhythm: engineRhythm(a.rhythm.label),
    prMs: round(m.prMs),
    qrsMs: round(m.qrsMs),
    qtMs: round(m.qtMs),
    qtcMs: round(m.qtcBazettMs),
    qtcMethod: m.qtcBazettMs != null ? 'Bazett' : null,
    axis: m.axisDeg != null ? `${Math.round(m.axisDeg)}°` : null,
    avBlock: has(a, 'avb3') ? 'complete' : has(a, 'avb2t2') ? 'mobitz2' : has(a, 'avb2t1') ? 'mobitz1' : has(a, 'avb1') ? 'first' : null,
    bundleBranchBlock: has(a, 'lbbb') ? 'lbbb' : has(a, 'rbbb') ? (has(a, 'lafb') ? 'bifascicular' : 'rbbb') : null,
    // The engine only ever reports a positive finding: absence is not evidence.
    acuteIschaemia: has(a, 'stElevation') ? true : null,
    oldInfarct: has(a, 'qWaves') ? true : null,
    lvh: has(a, 'lvh') ? true : null,
    quality: `engine digitisation quality ${Math.round(a.quality.score * 100)}%`,
  };
  r.confirm = draftStates(r);
  return r;
}

function draftStates(r: EcgReading): Partial<Record<EcgField, ConfirmState>> {
  const c: Partial<Record<EcgField, ConfirmState>> = {};
  for (const f of ECG_FIELDS) if (r[f] != null) c[f] = 'draft';
  return c;
}

/** Why the engine's reading should not be relied on, or null when it is usable. */
export function engineUnreadable(analysis: WaveformAnalysis | null, error: string | null): string | null {
  if (!analysis) return `The engine could not read the tracing${error ? `: ${error}` : '.'}`;
  if (analysis.quality.score < ENGINE_MIN_QUALITY) {
    return `The engine's digitisation quality is low (${Math.round(analysis.quality.score * 100)}%): its measurements are unreliable on this image.`;
  }
  if (engineRhythm(analysis.rhythm.label) == null && analysis.measurements.heartRateBpm == null) return 'The engine found no measurable beats on this image.';
  return null;
}

// ── Disagreements ────────────────────────────────────────────────────────

export interface Disagreement {
  /** The field compared, or 'engine' when the engine could not read the image. */
  field: EcgField | 'engine';
  engine: string;
  claude: string;
  note: string;
}

/** Numeric tolerances: a difference above these is flagged. */
export const TOLERANCE = {
  /** Rate: more than 10 bpm, OR more than 10% of the higher value. */
  rateBpm: 10, ratePct: 0.1,
  prMs: 40, qrsMs: 20, qtMs: 40, qtcMs: 40, axisDeg: 30,
} as const;

const RHYTHM_WORD: Record<Rhythm, string> = {
  sinus: 'sinus rhythm', af: 'atrial fibrillation', flutter: 'atrial flutter', svt: 'SVT', vt: 'VT', paced: 'paced rhythm', other: 'other rhythm', cannot_determine: 'cannot determine',
};

/** Axis in degrees from free text ("-45°", "+60 degrees"), or null. */
export function axisDegrees(text: string | null | undefined): number | null {
  const m = (text ?? '').match(/([-+−]?\s*\d{1,3})\s*(?:°|deg)/i) ?? (text ?? '').trim().match(/^([-+−]?\s*\d{1,3})$/);
  if (!m) return null;
  const v = Number(m[1].replace('−', '-').replace(/\s/g, ''));
  return Number.isFinite(v) && v >= -180 && v <= 270 ? v : null;
}

/** Axis category from degrees or from words. */
export function axisCategory(text: string | null | undefined): 'normal' | 'left' | 'right' | 'extreme' | null {
  const d = axisDegrees(text);
  if (d != null) {
    const a = d > 180 ? d - 360 : d;
    if (a >= -30 && a <= 90) return 'normal';
    if (a > 90 && a <= 180) return 'right';
    if (a < -30 && a >= -90) return 'left';
    return 'extreme';
  }
  const t = (text ?? '').toLowerCase();
  if (/extreme|north[- ]?west|indeterminate/.test(t)) return 'extreme';
  if (/left/.test(t)) return 'left';
  if (/right/.test(t)) return 'right';
  if (/normal/.test(t)) return 'normal';
  return null;
}

const known = <T,>(v: T | null | undefined): v is T => v != null && (v as unknown) !== 'cannot_determine';

/**
 * Compare the engine's reading with Claude's. A field is compared only when
 * both sides gave a value; a value on one side only is not a disagreement.
 * When the engine could not read the image that is itself flagged, and its
 * numbers are not compared.
 */
export function compareReadings(engine: EcgReading | null, claude: EcgReading | null, unreadable: string | null): Disagreement[] {
  const out: Disagreement[] = [];
  if (unreadable) {
    out.push({ field: 'engine', engine: 'unreadable', claude: claude ? 'read' : '—', note: `${unreadable} Use the assisted reading only after checking every value against the tracing yourself.` });
    return out;
  }
  if (!engine || !claude) return out;

  const num = (f: 'prMs' | 'qrsMs' | 'qtMs' | 'qtcMs', label: string, tol: number) => {
    const e = engine[f]; const c = claude[f];
    if (e == null || c == null) return;
    const d = Math.abs(e - c);
    if (d > tol) out.push({ field: f, engine: `${e} ms`, claude: `${c} ms`, note: `${label} differs by ${d} ms (more than ${tol} ms).` });
  };

  if (engine.rate != null && claude.rate != null) {
    const d = Math.abs(engine.rate - claude.rate);
    const pct = d / Math.max(engine.rate, claude.rate);
    if (d > TOLERANCE.rateBpm || pct > TOLERANCE.ratePct) {
      out.push({ field: 'rate', engine: `${engine.rate} bpm`, claude: `${claude.rate} bpm`, note: `Rate differs by ${d} bpm (${Math.round(pct * 100)}%; flagged above ${TOLERANCE.rateBpm} bpm or ${TOLERANCE.ratePct * 100}%).` });
    }
  }
  if (known(engine.rhythm) && known(claude.rhythm) && engine.rhythm !== claude.rhythm) {
    out.push({ field: 'rhythm', engine: RHYTHM_WORD[engine.rhythm], claude: RHYTHM_WORD[claude.rhythm], note: 'The rhythm is read differently.' });
  }
  num('prMs', 'PR interval', TOLERANCE.prMs);
  num('qrsMs', 'QRS duration', TOLERANCE.qrsMs);
  num('qtMs', 'QT interval', TOLERANCE.qtMs);
  num('qtcMs', 'QTc', TOLERANCE.qtcMs);

  const ed = axisDegrees(engine.axis); const cd = axisDegrees(claude.axis);
  const ec = axisCategory(engine.axis); const cc = axisCategory(claude.axis);
  if (ed != null && cd != null && Math.abs(ed - cd) > TOLERANCE.axisDeg) {
    out.push({ field: 'axis', engine: engine.axis!, claude: claude.axis!, note: `Axis differs by ${Math.abs(ed - cd)}° (more than ${TOLERANCE.axisDeg}°).` });
  } else if ((ed == null || cd == null) && ec && cc && ec !== cc) {
    out.push({ field: 'axis', engine: `${engine.axis} (${ec})`, claude: `${claude.axis} (${cc})`, note: 'The axis category differs.' });
  }

  // Conduction: compared only when both sides named a block state.
  if (known(engine.avBlock) && known(claude.avBlock) && engine.avBlock !== claude.avBlock) {
    out.push({ field: 'avBlock', engine: engine.avBlock, claude: claude.avBlock, note: 'AV conduction is read differently.' });
  } else if (engine.avBlock === 'first' && claude.avBlock == null && known(claude.prMs) && claude.prMs <= 200) {
    out.push({ field: 'avBlock', engine: engine.avBlock, claude: `PR ${claude.prMs} ms`, note: 'The engine reports first-degree AV block but the assisted reading shows a normal PR.' });
  }
  if (known(engine.bundleBranchBlock) && known(claude.bundleBranchBlock) && engine.bundleBranchBlock !== claude.bundleBranchBlock) {
    out.push({ field: 'bundleBranchBlock', engine: engine.bundleBranchBlock, claude: claude.bundleBranchBlock, note: 'Bundle branch block is read differently.' });
  }
  // Positive engine findings that Claude explicitly denies (the engine never reports "no").
  const denied = (f: 'acuteIschaemia' | 'oldInfarct' | 'lvh', label: string) => {
    if (engine[f] === true && claude[f] === false) out.push({ field: f, engine: 'yes', claude: 'no', note: `${label}: the engine finds it, the assisted reading does not.` });
  };
  denied('acuteIschaemia', 'ST elevation / acute injury pattern');
  denied('oldInfarct', 'Pathological Q waves');
  denied('lvh', 'LVH voltage criteria');
  return out;
}

// ── Working draft ────────────────────────────────────────────────────────

export interface Draft {
  reading: EcgReading;
  /** Where each field's value came from. */
  source: Partial<Record<EcgField, FieldSource>>;
}

/**
 * The reading the clinician works on. Claude's value is offered first for each
 * field (it reads the printed values, which come from the machine's digital
 * signal); the engine fills fields Claude left empty. Disagreements stay
 * flagged beside the field either way. Every field starts as a draft.
 *
 * With `previous`, fields the clinician has already confirmed, edited or
 * rejected are kept as they are (a late Claude reading never overwrites them).
 */
export function buildDraft(engine: EcgReading | null, claude: EcgReading | null, previous?: Draft | null): Draft {
  const reading: EcgReading = { origin: 'assisted', confirm: {} };
  const source: Draft['source'] = {};
  const rec = reading as unknown as Record<string, unknown>;
  for (const f of ECG_FIELDS) {
    const prevState = previous?.reading.confirm?.[f];
    if (previous && prevState && prevState !== 'draft') {
      rec[f] = previous.reading[f];
      reading.confirm![f] = prevState;
      if (previous.source[f]) source[f] = previous.source[f];
      continue;
    }
    const c = claude?.[f]; const e = engine?.[f];
    if (known(c) || (c != null && !known(e))) { rec[f] = c; source[f] = 'claude'; }
    else if (e != null) { rec[f] = e; source[f] = 'engine'; }
    if (rec[f] != null) reading.confirm![f] = 'draft';
  }
  reading.qtcMethod = source.qtcMs === 'engine' ? engine?.qtcMethod ?? null : claude?.qtcMethod ?? null;
  reading.quality = [claude?.quality, engine?.quality].filter(Boolean).join('; ') || null;
  return { reading, source };
}

// ── Suggestions ──────────────────────────────────────────────────────────

export interface TracingSuggestion {
  level: Level;
  text: string;
  /** The confirmed finding that triggered it. */
  trigger: string;
  /** 'fitness-engine' = the surgical-fitness engine's own rule; 'tracing-reader' = added here. */
  source: 'fitness-engine' | 'tracing-reader';
  cites: string[];
}

const RANK: Record<Level, number> = { info: 0, precaution: 1, optimise: 2, postpone: 3 };

/**
 * Pre-operative suggestions from the CONFIRMED fields only. The surgical
 * fitness engine's ECG rules come first (same thresholds and wording as the
 * fitness sheet); a few rules the fitness engine does not cover are added.
 */
export function tracingSuggestions(reading: EcgReading | null, ctx: Partial<EcgRuleContext> = {}): TracingSuggestion[] {
  const ecg = confirmedEcg(reading);
  if (!ecg) return [];
  const out: TracingSuggestion[] = ecgRuleFindings(ecg, { knownArrhythmia: !!ctx.knownArrhythmia, knownIhd: !!ctx.knownIhd, qtDrugs: ctx.qtDrugs ?? [] })
    .map(f => ({ ...f, source: 'fitness-engine' as const }));
  const add = (level: Level, text: string, trigger: string) => out.push({ level, text, trigger, source: 'tracing-reader', cites: [] });

  if (ecg.rhythm === 'vt') add('postpone', 'Ventricular / broad-complex tachycardia: an emergency, not a pre-operative question — urgent medical and cardiology review now; elective surgery is off.', 'Rhythm VT');
  if (ecg.rhythm === 'svt') add('postpone', 'Supraventricular tachycardia: postpone elective surgery; treat (vagal manoeuvres / adenosine per protocol) and refer to cardiology.', 'Rhythm SVT');
  if (ecg.rhythm === 'paced') add('precaution', 'Paced rhythm: arrange a device check and a peri-operative plan for diathermy (magnet or reprogramming) with the cardiac device team.', 'Rhythm paced');
  if (ecg.bundleBranchBlock === 'lbbb') add('postpone', 'Left bundle branch block: if new or not known before, postpone elective surgery and refer to cardiology (echo; exclude ischaemia). If long-standing and documented, proceed with an echo on file.', 'Bundle branch block LBBB');
  if (ecg.lvh && !ecg.lvhStrain) add('precaution', 'LVH: review blood pressure control; echocardiogram if none on file before intermediate/high-risk surgery.', 'LVH');
  if (ecg.avBlock === 'first') add('info', 'First-degree AV block: usually no action; avoid stacking AV-nodal blocking drugs (beta-blocker with verapamil/diltiazem/digoxin).', 'AV block first degree');
  if (ecg.avBlock === 'mobitz1') add('precaution', 'Mobitz I (Wenckebach): usually benign; review AV-nodal blocking drugs and tell the anaesthetist; refer if symptomatic.', 'AV block Mobitz I');
  const sinusOrUnknown = ecg.rhythm == null || ecg.rhythm === 'sinus' || ecg.rhythm === 'other';
  if (sinusOrUnknown && ecg.rate != null && ecg.rate < 45) add('precaution', `Bradycardia ${ecg.rate}/min: review rate-slowing drugs, look for heart block on the tracing, and tell the anaesthetist; refer if symptomatic.`, `Rate ${ecg.rate} bpm`);
  if (sinusOrUnknown && ecg.rate != null && ecg.rate >= 120) add('optimise', `Tachycardia ${ecg.rate}/min: find the cause (sepsis, bleeding, pain, dehydration, anaemia, thyrotoxicosis) before elective surgery.`, `Rate ${ecg.rate} bpm`);

  if (!out.length) add('info', 'No confirmed ECG finding that changes the pre-operative plan.', 'Confirmed fields');
  return out.sort((a, b) => RANK[b.level] - RANK[a.level]);
}

// ── Summary for the record ───────────────────────────────────────────────

const RHYTHM_TEXT: Record<Rhythm, string> = {
  sinus: 'Sinus rhythm', af: 'Atrial fibrillation', flutter: 'Atrial flutter', svt: 'SVT', vt: 'VT', paced: 'Paced rhythm', other: 'Other rhythm', cannot_determine: '',
};
const AV_TEXT: Record<string, string> = { first: 'first-degree AV block', mobitz1: 'Mobitz I AV block', mobitz2: 'Mobitz II AV block', complete: 'complete heart block' };
const BBB_TEXT: Record<string, string> = { rbbb: 'RBBB', lbbb: 'LBBB', bifascicular: 'bifascicular block' };

/**
 * One line for the 12-lead ECG box, from CONFIRMED or EDITED fields only.
 * Empty string when nothing is confirmed.
 */
export function ecgSummary(reading: EcgReading | null): string {
  const e = confirmedEcg(reading);
  if (!e) return '';
  const parts: string[] = [];
  const rhythm = e.rhythm ? RHYTHM_TEXT[e.rhythm] : '';
  if (rhythm && e.rate != null) parts.push(`${rhythm} ${e.rate} bpm`);
  else if (rhythm) parts.push(rhythm);
  else if (e.rate != null) parts.push(`Rate ${e.rate} bpm`);
  if (e.prMs != null) parts.push(`PR ${e.prMs} ms`);
  if (e.qrsMs != null) parts.push(`QRS ${e.qrsMs} ms`);
  if (e.qtMs != null && e.qtcMs == null) parts.push(`QT ${e.qtMs} ms`);
  if (e.qtcMs != null) parts.push(`QTc ${e.qtcMs} ms`);
  if (e.axis) parts.push(`axis ${e.axis}`);
  if (e.avBlock === 'none') parts.push('no AV block');
  else if (e.avBlock && AV_TEXT[e.avBlock]) parts.push(AV_TEXT[e.avBlock]);
  if (e.bundleBranchBlock && BBB_TEXT[e.bundleBranchBlock]) parts.push(BBB_TEXT[e.bundleBranchBlock]);
  if (e.lvhStrain) parts.push('LVH with strain');
  else if (e.lvh) parts.push('LVH');
  if (e.oldInfarct) parts.push('Q waves (old infarct)');
  if (e.acuteIschaemia === true) parts.push('ACUTE ISCHAEMIA / INJURY PATTERN');
  else if (e.acuteIschaemia === false) parts.push('no acute ischaemia');
  if (!parts.length) return '';
  return `${parts.join('; ')} [scanned, confirmed]`;
}

/** Fields with a value that the clinician has not yet confirmed or edited. */
export const pendingFields = (r: EcgReading | null): EcgField[] => unconfirmedEcgFields(r);
