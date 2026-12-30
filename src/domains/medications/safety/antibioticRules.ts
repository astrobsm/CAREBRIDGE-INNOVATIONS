/**
 * Antibiotic stewardship (owner 30 Dec 2026), four checks on each running
 * antibiotic. Pure.
 *
 *   1. Culture against the drug: the newest culture report of the last 30
 *      days is read with the clinician assistant's microbiology parser
 *      (organisms, sensitivities, MRSA / ESBL markers). A drug the organism is
 *      resistant to is red; intermediate is amber; a drug the lab did not test
 *      is a note. Each names the sensitive options in the formulary.
 *   2. IV to oral: on IV for 48 hours or more, with a temperature below 37.8
 *      in every reading of the last 24 hours (at least two readings) and the
 *      WBC or CRP falling (none rising), and no deep infection that needs IV
 *      (bone, endocarditis, necrotising infection, meningitis, septic
 *      arthritis): amber, "consider switching to oral". At 72 hours with the
 *      criteria not known (no temperatures, no repeat WBC/CRP) a note says what
 *      is missing; with a deep infection a note says IV continues.
 *   3. Stop or review date: every antibiotic has one. A readable course
 *      (duration) is its stop date; otherwise the doctor records the
 *      indication and a review date (default by indication, editable). A
 *      review date that has passed is overdue (the ward round shows it).
 *   4. Surgical prophylaxis still running after 24 hours: amber unless a
 *      reason is given.
 *
 * Findings 1, 2 and 4 are SafetyFlags of kind 'lab_result', so the reason to
 * continue is the one already used for result warnings (resultRules.ts) and is
 * saved on the line (prescribe.ts continueThroughResult). Never a refusal.
 * No doses are suggested (children: BNF for Children wording). Rules
 * owner-confirmed 30 Dec 2026 (ABX_STEWARDSHIP_CONFIRMED). The combination
 * checks (antibioticCombos.ts) read the same facts and are still DRAFT.
 */
import { lookupAntibiotic, type AntibioticDef } from '../../clinician-assistant/services/engine/modules/microbiologyData';
import { parseMicrobiology } from '../../clinician-assistant/services/parse/microParser';
import type { Organism, SusceptibilityResult } from '../../clinician-assistant/services/engine/types';
import { isSystemicRoute } from '../../mdt/drugLexicon';
import type { FlagSeverity, SafetyFlag } from '../../mdt/records';
import { allSeries, buildSeries, resultTime, withResults } from '../../results/series';
import { usablePoints } from '../../results/labTrends';
import { BNFC } from '../../results/labReview';
import { drugsInCategory } from '../../../data/prescribingCatalogue';
import type { Investigation, InvestigationResult } from '../../../types';
import type { RxLine } from '../lines';

/** Owner-confirmed 30 Dec 2026 (all 13 items, wording included): no "Draft rules" badge. */
export const ABX_STEWARDSHIP_CONFIRMED = true;

export const ABX_RULES = {
  /** A culture report counts for this many days. */
  cultureDays: 30,
  /** IV to oral: prompt from this many hours on IV… */
  ivSwitchFromHours: 48,
  /** …and a note on missing criteria from this many hours. */
  ivReviewHours: 72,
  /** Afebrile: every temperature below this (°C) in the last N hours, at least two readings. */
  afebrileBelow: 37.8,
  afebrileHours: 24,
  afebrileMinReadings: 2,
  /** WBC / CRP compared with a result up to this many days earlier. */
  markerDays: 7,
  /** Surgical prophylaxis: no longer than this many hours. */
  prophylaxisHours: 24,
  /** Combination checks (DRAFT): a QTc counts for this many days, a vancomycin / aminoglycoside level for this many. */
  qtcDays: 30,
  levelDays: 7,
} as const;

const H = 3_600_000;
const D = 24 * H;
const dateText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

// ── Indications and their default review ────────────────────────────────────

export interface AbxIndication { key: string; label: string; /** Default review / stop, in days from the start. */ days: number; note: string }

/** Default course by indication (DRAFT, from NICE / BSAC / IDSA / BOAST guidance). The doctor can change the date. */
export const ABX_INDICATIONS: AbxIndication[] = [
  { key: 'surgical_prophylaxis', label: 'Surgical prophylaxis', days: 1, note: 'A single dose, or no longer than 24 hours.' },
  { key: 'cellulitis', label: 'Cellulitis', days: 5, note: '5–7 days; review at 5 days.' },
  { key: 'abscess', label: 'Abscess (drained)', days: 5, note: '5 days after drainage if antibiotics are needed at all.' },
  { key: 'wound_infection', label: 'Wound / surgical site infection', days: 7, note: '5–7 days; review with the culture.' },
  { key: 'dfu_soft_tissue', label: 'Diabetic foot infection (soft tissue)', days: 14, note: '1–2 weeks; review weekly.' },
  { key: 'osteomyelitis', label: 'Osteomyelitis', days: 42, note: '6 weeks (shorter after the infected bone is removed).' },
  { key: 'septic_arthritis', label: 'Septic arthritis', days: 28, note: '4–6 weeks.' },
  { key: 'open_fracture', label: 'Open fracture', days: 3, note: 'Until 72 hours after the injury or 24 hours after the wound is closed, whichever is sooner.' },
  { key: 'necrotising', label: 'Necrotising soft tissue infection', days: 7, note: 'Review daily; stop about 48 hours after the last debridement once improving.' },
  { key: 'burn_infection', label: 'Burn wound infection', days: 7, note: '5–7 days; review with the culture.' },
  { key: 'pneumonia', label: 'Pneumonia', days: 5, note: '5 days, then review.' },
  { key: 'uti_lower', label: 'Urinary infection (lower)', days: 3, note: '3 days in women, 7 days in men.' },
  { key: 'pyelonephritis', label: 'Kidney infection', days: 7, note: '7 days (14 for some agents).' },
  { key: 'sepsis_unknown', label: 'Sepsis, source not yet known', days: 2, note: 'Review at 48 hours with the cultures.' },
  { key: 'other', label: 'Other (set the date)', days: 7, note: 'Set the review date yourself.' },
];
export const ABX_INDICATION_BY_KEY: Record<string, AbxIndication> = Object.fromEntries(ABX_INDICATIONS.map(i => [i.key, i]));

/** The default review date for an indication, from the start of the course. */
export function defaultReviewAt(indication: string, startedAt: Date): Date {
  const days = ABX_INDICATION_BY_KEY[indication]?.days ?? 7;
  return new Date(startedAt.getTime() + days * D);
}

// ── Which medicines are antibiotics ────────────────────────────────────────

const ANTIFUNGAL = /antifungal/;

/** The antibiotic a medicine name is (antibacterial, systemic), or undefined. */
export function antibioticOf(name?: string, route?: string): AntibioticDef | undefined {
  if (!(name || '').trim() || !isSystemicRoute(route)) return undefined;
  const def = lookupAntibiotic(name!);
  return def && !ANTIFUNGAL.test(def.className) ? def : undefined;
}

const IV_ROUTE = /intravenous|^iv\b|\biv\b/i;
export const isIvRoute = (route?: string) => IV_ROUTE.test(route || '');

const PROPHYLAXIS_TEXT = /prophyla|at induction|on induction|pre-?op(?:erative)?\s+(?:dose|antibiotic)/i;

// ── Culture reports ────────────────────────────────────────────────────────

const CULTURE_NAME = /\bmcs\b|m\/c\/s|culture|swab|sensitivit/i;
const ORGANISM_ROW = /organism|isolate|growth|culture/i;
const SENSITIVE_ROW = /sensitive|susceptib/i;
const RESISTANT_ROW = /resistant/i;
const INTERMEDIATE_ROW = /intermediate/i;
const MICRO_ROW = /gram|microscopy/i;

export interface CultureFact {
  invId: string;
  at: number;
  specimen: string;
  organisms: Organism[];
  noGrowth: boolean;
}

/** One culture investigation as report text the parser reads ("Organism: …", "Sensitive to: …"). */
function cultureText(inv: Investigation): { text: string; at: number } | null {
  const invName = `${inv.name ?? ''} ${inv.typeName ?? ''} ${inv.type ?? ''}`;
  const isCulture = CULTURE_NAME.test(invName) || inv.category === 'microbiology';
  const lines: string[] = [];
  let at = -Infinity;
  for (const r of (inv.results ?? []) as InvestigationResult[]) {
    const label = String(r.parameter || (r as { parameterName?: string }).parameterName || '');
    const value = String(r.value ?? '').trim();
    if (!value) continue;
    const t = resultTime(r, inv);
    let line: string | null = null;
    if (SENSITIVE_ROW.test(label)) line = `Sensitive to: ${value}`;
    else if (RESISTANT_ROW.test(label)) line = `Resistant to: ${value}`;
    else if (INTERMEDIATE_ROW.test(label)) line = `Intermediate: ${value}`;
    else if (MICRO_ROW.test(label)) line = `Gram stain: ${value}`;
    else if (ORGANISM_ROW.test(label) || (isCulture && CULTURE_NAME.test(label))) line = `Culture: ${value}`;
    else if (isCulture) line = `${label}: ${value}`;
    if (!line) continue;
    lines.push(line);
    if (t != null) at = Math.max(at, t);
  }
  if (!lines.length) return null;
  if (!Number.isFinite(at)) {
    const fallback = new Date((inv.completedAt ?? inv.createdAt) as unknown as string).getTime();
    if (!Number.isFinite(fallback)) return null;
    at = fallback;
  }
  const head = isCulture ? `${inv.name || inv.typeName || 'Culture'}` : '';
  return { text: [head, ...lines, inv.interpretation ?? ''].filter(Boolean).join('\n'), at };
}

/** The newest culture report (with an organism or no growth) of the window. */
export function latestCulture(investigations: Investigation[], now: Date, days: number = ABX_RULES.cultureDays): CultureFact | undefined {
  const since = now.getTime() - days * D;
  let best: CultureFact | undefined;
  for (const inv of withResults(investigations ?? [])) {
    const c = cultureText(inv);
    if (!c || c.at < since || c.at > now.getTime() + H) continue;
    const report = parseMicrobiology(c.text);
    if (!report || (!report.organisms.length && !report.noGrowth)) continue;
    if (!best || c.at > best.at) best = { invId: inv.id, at: c.at, specimen: report.specimen, organisms: report.organisms, noGrowth: report.noGrowth };
  }
  return best;
}

// ── Facts about the patient ────────────────────────────────────────────────

export interface MarkerTrend { key: 'crp' | 'wbc'; from: number; to: number; at: number; invId: string; falling: boolean; rising: boolean }

export interface AbxFacts {
  now: number;
  child: boolean;
  culture?: CultureFact;
  /** Temperatures of the last 24 hours: null when fewer than two readings. */
  afebrile: { ok: boolean; readings: number; max: number } | null;
  markers: MarkerTrend[];
  /** A deep infection named in the record (IV continues): the term found. */
  deepInfection?: string;
  /** For the combination checks (antibioticCombos.ts). */
  recordText?: string;
  /** Age in days from the date of birth; null when it is not recorded (never assumed). */
  ageDays?: number | null;
  sex?: 'male' | 'female' | null;
  /** The newest QTc (ms) of the last 30 days. */
  qtc?: { ms: number; at: number };
  /** The newest vancomycin / aminoglycoside level of the last 7 days. */
  drugLevel?: { name: string; at: number };
}

export interface AbxFactsInput {
  investigations: Investigation[];
  temperatures: Array<{ at: number; value: number }>;
  /** Conditions, admission diagnosis, problems: free text searched for a deep infection. */
  recordText?: string;
  ageYears?: number | null;
  dateOfBirth?: Date | string | null;
  /** The date of birth was estimated from an age in years: no age in days. */
  dobEstimated?: boolean;
  sex?: string | null;
}

const QTC_NAME = /\bqtc\b|corrected qt/i;
const LEVEL_NAME = /(vancomycin|gentamicin|amikacin|aminoglycoside)[^|]*\b(level|trough|peak|concentration)|\b(trough|peak)\b[^|]*(vancomycin|gentamicin|amikacin)/i;

const DEEP_INFECTION: Array<[RegExp, string]> = [
  [/osteomyel|bone infection|infected (?:bone|metalwork|implant|prosthes)/i, 'bone infection'],
  [/endocardit/i, 'endocarditis'],
  [/necroti[sz]ing|fournier|gas gangrene/i, 'necrotising infection'],
  [/meningit|brain abscess/i, 'meningitis'],
  [/septic arthritis/i, 'septic arthritis'],
];

export function abxFacts(input: AbxFactsInput, now: Date = new Date()): AbxFacts {
  const t0 = now.getTime();
  const child = input.ageYears == null || input.ageYears < 18;
  const out: AbxFacts = { now: t0, child, afebrile: null, markers: [] };
  out.culture = latestCulture(input.investigations, now);

  const temps = (input.temperatures ?? []).filter(x => Number.isFinite(x.value) && x.value > 30 && x.value < 45 && x.at <= t0 + H && x.at >= t0 - ABX_RULES.afebrileHours * H);
  if (temps.length >= ABX_RULES.afebrileMinReadings) {
    const max = Math.max(...temps.map(x => x.value));
    out.afebrile = { ok: max < ABX_RULES.afebrileBelow, readings: temps.length, max };
  }

  if (input.investigations?.length) {
    const series = allSeries(buildSeries(input.investigations));
    for (const key of ['crp', 'wbc'] as const) {
      const pts = usablePoints(series.find(s => s.key === key)).filter(p => p.t <= t0 + H);
      const last = pts[pts.length - 1];
      if (!last || last.t < t0 - ABX_RULES.markerDays * D) continue;
      const prev = [...pts].reverse().find(p => p.t < last.t && last.t - p.t <= ABX_RULES.markerDays * D && p.investigationId !== last.investigationId);
      if (!prev) continue;
      out.markers.push({ key, from: prev.value, to: last.value, at: last.t, invId: last.investigationId, falling: last.value < prev.value, rising: last.value > prev.value });
    }
  }

  const text = input.recordText ?? '';
  out.deepInfection = DEEP_INFECTION.find(([re]) => re.test(text))?.[1];
  out.recordText = text;
  const dob = input.dateOfBirth ? new Date(input.dateOfBirth).getTime() : NaN;
  out.ageDays = !input.dobEstimated && Number.isFinite(dob) && dob <= t0 ? Math.floor((t0 - dob) / D) : null;
  out.sex = input.sex === 'male' || input.sex === 'female' ? input.sex : null;
  for (const inv of withResults(input.investigations ?? [])) {
    for (const r of inv.results ?? []) {
      const at = resultTime(r, inv);
      if (at == null || at > t0 + H) continue;
      const label = `${r.parameterName ?? r.parameter ?? ''}`;
      const v = typeof r.value === 'number' ? r.value : parseFloat(String(r.value));
      if (QTC_NAME.test(label) && Number.isFinite(v) && v >= 250 && v <= 750 && at >= t0 - ABX_RULES.qtcDays * D && (!out.qtc || at > out.qtc.at)) out.qtc = { ms: v, at };
      const levelName = `${label} ${inv.name ?? ''} ${inv.typeName ?? ''}`;
      if (LEVEL_NAME.test(levelName) && at >= t0 - ABX_RULES.levelDays * D && (!out.drugLevel || at > out.drugLevel.at)) out.drugLevel = { name: label || inv.name || 'Drug level', at };
    }
  }
  return out;
}

// ── Sensitive options in the formulary ─────────────────────────────────────

/** Formulary antibiotics the organism is sensitive to (by the lab's result), optionally only those with an oral form. */
export function sensitiveOptions(org: Organism, opts: { oralOnly?: boolean } = {}): string[] {
  const sensitiveKeys = new Set(org.susceptibilities.filter(s => s.result === 'S').map(s => s.key));
  if (!sensitiveKeys.size) return [];
  const names: string[] = [];
  for (const d of drugsInCategory('antibiotics')) {
    const def = lookupAntibiotic(d.genericName || d.name) ?? lookupAntibiotic(d.name);
    if (!def || !sensitiveKeys.has(def.key)) continue;
    if (opts.oralOnly && !d.routes.includes('oral')) continue;
    if (!names.some(n => n.toLowerCase() === d.name.toLowerCase())) names.push(d.name);
  }
  // Nothing in the formulary: the lab's own sensitive list.
  if (!names.length && !opts.oralOnly) return org.susceptibilities.filter(s => s.result === 'S').map(s => s.antibiotic);
  return names;
}

const BETA_LACTAM = new Set(['penicillin', 'beta-lactam/beta-lactamase inhibitor', 'cephalosporin', 'carbapenem', 'monobactam']);

/** How the organism reads against the drug: the lab's result, else an intrinsic rule (MRSA, ESBL), else not tested. */
function organismVsDrug(org: Organism, def: AntibioticDef): { result: SusceptibilityResult | 'untested'; why: string } {
  const tested = org.susceptibilities.find(s => s.key === def.key);
  if (tested && tested.result !== 'unknown') return { result: tested.result, why: tested.result === 'R' ? 'resistant' : tested.result === 'I' ? 'intermediate' : 'sensitive' };
  const markers = org.resistanceMarkers.map(m => m.toUpperCase());
  if ((org.key === 'mrsa' || markers.includes('MRSA')) && BETA_LACTAM.has(def.className)) return { result: 'R', why: 'resistant (MRSA: resistant to beta-lactams)' };
  if (markers.includes('ESBL') && (def.className === 'penicillin' || def.className === 'cephalosporin' || (def.className === 'beta-lactam/beta-lactamase inhibitor' && def.key !== 'piperacillin-tazobactam'))) {
    return { result: 'R', why: 'resistant (ESBL)' };
  }
  return { result: 'untested', why: 'not tested' };
}

// ── The rules ───────────────────────────────────────────────────────────────

export interface AbxLine {
  /** The line id the flag points at (new:<draft id>, cur:<line key>, mar:<chart row id>). */
  lineId: string;
  name: string;
  route?: string;
  frequency?: string;
  instructions?: string;
  duration?: string;
  /** When the course started (now for a new line on the form). */
  startedAt: Date;
  /** The indication recorded with the review date. */
  indication?: string;
}

const SEP = '|';
const flagId = (rule: string, ref: string, lineId: string) => `labrx:abx-${rule}:${ref}${SEP}${lineId}`;
/** A stewardship warning (rather than a results warning). */
export const isAbxFlag = (f: Pick<SafetyFlag, 'id'>) => f.id.startsWith('labrx:abx-');
const ORDER: Record<FlagSeverity, number> = { contraindicated: 0, major: 1, caution: 2, info: 3 };

export const isProphylaxis = (l: Pick<AbxLine, 'indication' | 'instructions' | 'duration'>) =>
  l.indication === 'surgical_prophylaxis' || PROPHYLAXIS_TEXT.test(`${l.instructions ?? ''} ${l.duration ?? ''}`);

const isStatFreq = (f?: string) => /\bstat\b|once only|single dose/i.test(f || '');

/** The stewardship warnings for these medicines, red first. */
export function abxFlags(lines: AbxLine[], f: AbxFacts): SafetyFlag[] {
  const out: SafetyFlag[] = [];
  const push = (l: AbxLine, rule: string, ref: string, severity: FlagSeverity, message: string, action?: string) =>
    out.push({ id: flagId(rule, ref, l.lineId), kind: 'lab_result', severity, message, ...(action ? { action } : {}), lineIds: [l.lineId] });

  for (const l of lines) {
    const def = antibioticOf(l.name, l.route);
    if (!def) continue;
    const name = l.name.trim();
    const hours = (f.now - l.startedAt.getTime()) / H;

    // 1. Culture against the drug.
    const c = f.culture;
    if (c && c.organisms.length) {
      const when = `${c.specimen} ${dateText(c.at)}`;
      for (const org of c.organisms) {
        const v = organismVsDrug(org, def);
        const options = sensitiveOptions(org);
        const optText = options.length ? ` Sensitive options in the formulary: ${options.slice(0, 6).join(', ')}.` : ' No sensitive option was reported: discuss with the laboratory.';
        if (v.result === 'R') {
          push(l, `r-${org.key}`, c.invId, 'major', `${name}: ${when} grew ${org.name}, ${v.why} to ${def.name}. Change to an antibiotic it is sensitive to.${optText}`,
            f.child ? `Choose and dose the new antibiotic for the child's weight. ${BNFC}` : undefined);
        } else if (v.result === 'I') {
          push(l, `i-${org.key}`, c.invId, 'caution', `${name}: ${when} grew ${org.name}, intermediate to ${def.name} (works only at high exposure).${optText}`);
        } else if (v.result === 'untested' && org.susceptibilities.length) {
          push(l, `u-${org.key}`, c.invId, 'info', `${name}: ${when} grew ${org.name}; ${def.name} was not tested. Check it covers the organism.${optText}`);
        }
      }
    }

    // 4. Surgical prophylaxis beyond 24 hours.
    if (isProphylaxis(l) && !isStatFreq(l.frequency) && hours > ABX_RULES.prophylaxisHours) {
      push(l, 'prophylaxis', 'h24', 'caution',
        `${name}: surgical prophylaxis running for ${Math.floor(hours)} hours (more than ${ABX_RULES.prophylaxisHours}). Stop it unless there is an infection to treat.`,
        'Stop it (Change / stop), or continue with the reason (the infection being treated).');
    }

    // 2. IV to oral.
    if (isIvRoute(l.route) && !isProphylaxis(l) && hours >= ABX_RULES.ivSwitchFromHours) {
      const days = Math.floor(hours / 24);
      const onIv = `${name}: on IV for ${days} day${days === 1 ? '' : 's'}`;
      if (f.deepInfection) {
        if (hours >= ABX_RULES.ivReviewHours) push(l, 'iv-deep', 'iv', 'info', `${onIv}. IV continues for ${f.deepInfection}; switch to oral only on specialist advice.`);
        continue;
      }
      const rising = f.markers.some(m => m.rising);
      const falling = f.markers.some(m => m.falling) && !rising;
      const missing: string[] = [];
      if (!f.afebrile) missing.push(`temperatures of the last ${ABX_RULES.afebrileHours} hours (at least two)`);
      if (!f.markers.length) missing.push('a repeat WBC or CRP');
      if (f.afebrile?.ok && falling) {
        const markers = f.markers.map(m => `${m.key.toUpperCase()} ${m.from} → ${m.to}`).join(', ');
        const oral = c?.organisms.length ? c.organisms.flatMap(o => sensitiveOptions(o, { oralOnly: true })) : [];
        const oralText = oral.length ? ` Oral options the culture is sensitive to: ${[...new Set(oral)].slice(0, 5).join(', ')}.` : ' Use the usual oral step-down for this infection.';
        push(l, 'iv-switch', f.markers[0]?.invId ?? 'iv', 'caution',
          `${onIv}. Criteria met: no fever for ${ABX_RULES.afebrileHours} hours (highest ${f.afebrile.max} °C) and ${markers}. Consider switching to oral.${oralText}`,
          `Before switching, check the patient is improving and can eat and absorb (not vomiting, gut working).${f.child ? ` ${BNFC}` : ''}`);
      } else if (hours >= ABX_RULES.ivReviewHours && missing.length) {
        push(l, 'iv-review', 'iv', 'info', `${onIv}: review the switch to oral. Not yet known: ${missing.join(' and ')}.`);
      }
    }
  }
  return out.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
}

// ── Stop / review date ─────────────────────────────────────────────────────

export type AbxReviewState =
  | { state: 'course'; at: Date }
  | { state: 'set'; at: Date; indication?: string }
  | { state: 'overdue'; at: Date; indication?: string }
  | { state: 'missing' };

/**
 * A running antibiotic's stop or review date: the course end when its
 * duration is readable; else the recorded review date (overdue once passed);
 * else missing.
 */
export function abxReviewState(l: { courseAssumed: boolean; courseEndsAt: Date; reviewAt?: string; indication?: string }, now: Date): AbxReviewState {
  if (l.reviewAt) {
    const at = new Date(l.reviewAt);
    if (!Number.isNaN(at.getTime())) return at.getTime() < now.getTime() ? { state: 'overdue', at, indication: l.indication } : { state: 'set', at, indication: l.indication };
  }
  if (!l.courseAssumed) return { state: 'course', at: l.courseEndsAt };
  return { state: 'missing' };
}

export const reviewStateText = (s: AbxReviewState, fmt: (d: Date) => string) =>
  s.state === 'course' ? `Course ends ${fmt(s.at)}`
    : s.state === 'set' ? `Review by ${fmt(s.at)}${s.indication ? ` (${ABX_INDICATION_BY_KEY[s.indication]?.label ?? s.indication})` : ''}`
      : s.state === 'overdue' ? `Antibiotic review overdue (was due ${fmt(s.at)})`
        : 'No stop or review date';

// ── The ward round ─────────────────────────────────────────────────────────

/** Is this running line an antibiotic the stewardship checks cover? */
export const isAbxLine = (l: Pick<RxLine, 'med'>) => !!antibioticOf(l.med.name, l.med.route);

export interface AbxWardItem { patientId: string; name: string; kind: 'overdue' | 'prophylaxis'; text: string }

/** Pure: the ward round's antibiotic items for these lines (overdue reviews, prophylaxis beyond 24 hours). */
export function abxWardItems(lines: RxLine[], now: Date): AbxWardItem[] {
  const out: AbxWardItem[] = [];
  for (const l of lines) {
    if (l.state !== 'active' || l.held || !isAbxLine(l)) continue;
    const s = abxReviewState({ courseAssumed: l.courseAssumed, courseEndsAt: l.courseEndsAt, reviewAt: l.med.abxReviewAt, indication: l.med.abxIndication }, now);
    if (s.state === 'overdue') out.push({ patientId: l.prescription.patientId, name: l.med.name, kind: 'overdue', text: `${l.med.name}: review overdue` });
    const hours = (now.getTime() - l.startedAt.getTime()) / 3_600_000;
    if (!l.stat && isProphylaxis({ indication: l.med.abxIndication, instructions: l.med.instructions, duration: l.med.duration }) && hours > ABX_RULES.prophylaxisHours) {
      out.push({ patientId: l.prescription.patientId, name: l.med.name, kind: 'prophylaxis', text: `${l.med.name}: prophylaxis > ${ABX_RULES.prophylaxisHours} h` });
    }
  }
  return out;
}
