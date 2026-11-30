/**
 * "Treatment so far" for a presenting complaint: was it treated already, here
 * or elsewhere, and how — a repeatable list of previous interventions with the
 * implants placed and removed, the outcome, and where things stand now. Pure.
 *
 *   PriorTreatment            rides on ComplaintEntry.priorTreatment (inside
 *                             the encounter's clerking JSONB: no migration)
 *   chronological / implantsInSitu
 *                             interventions in date order; placed minus removed
 *   priorTreatmentLines       the narrative ("Previous treatment: …")
 *   problemLabel              the problem as a consultant would title it:
 *     "Infected failed fixation of a periprosthetic distal femoral fracture,
 *      left TKA — after implant removal and antibiotic cement spacer; awaiting
 *      infection control before definitive surgery"
 *   priorKeyValues            the `prior.<field>` values the differential rules
 *                             read (site-specific evidence: the history of THIS
 *                             complaint, never general background)
 */
import {
  ALL_IMPLANTS, DEEP_INFECTION, IMPLANT_BY_LABEL, IMPLANT_LABELS, INTERVENTION_TYPES, OPERATIVE_TYPES, OUT, OUTCOMES, PROCEDURE_KINDS,
  TREATED_OPTIONS, WHERE_OPTIONS, procedureKinds,
  approxToDate, formatApprox, type ApproxDate, type TreatedWhere,
} from './vocabulary';

export interface PriorIntervention {
  uid: string;
  /** vocabulary INTERVENTION_TYPES */
  type: string;
  /** Catalogue name or free text. */
  procedure?: string;
  date?: ApproxDate;
  /** vocabulary WHERE_OPTIONS */
  where?: string;
  /** The named hospital / clinic. */
  facility?: string;
  /** Surgeon, team or bone-setter. Never sent to the AI. */
  by?: string;
  /** vocabulary IMPLANT_TYPES labels. */
  implantsPlaced?: string[];
  /** IMPLANT_TYPES labels, or ALL_IMPLANTS. */
  implantsRemoved?: string[];
  /** vocabulary OUTCOMES */
  outcome?: string[];
  complications?: string;
  /** vocabulary OP_NOTE_OPTIONS */
  opNote?: string;
  /** The operation note photographed / scanned (patientPhotos ids, kind 'document'). */
  opNotePhotoIds?: string[];
  /** Anything else: the antibiotic and its duration, the splint, the therapist's protocol… */
  details?: string;
}

export interface ProposedPathway {
  templateId: string;
  stageId: string;
  /** When the current stage began (ISO), if known. */
  stageStartedAt?: string;
  /** Custom stages (templateId 'custom'). */
  customStages?: Array<{ id: string; label: string; days?: number }>;
}

export interface PriorTreatment {
  treated?: TreatedWhere;
  /** The original problem: "Closed periprosthetic distal femoral fracture". */
  condition?: string;
  site?: string;
  side?: string;
  /** When it started (injury / diagnosis). */
  onset?: ApproxDate;
  interventions: PriorIntervention[];
  /** vocabulary CURRENT_STATES, or free text. */
  currentState?: string;
  /** Staged pathway proposed in the clerking; it starts on the problem when the clerking is signed. */
  pathway?: ProposedPathway;
  notes?: string;
}

/** The suggestion id of the problem a complaint's treatment history proposes (engine.ruleSuggestions). */
export const priorSuggestionId = (complaintUid: string) => `rules:prior:${complaintUid}`;

export const emptyPriorTreatment = (): PriorTreatment => ({ interventions: [] });

export const hasPriorTreatment = (pt?: PriorTreatment | null): pt is PriorTreatment =>
  !!pt && (pt.treated === 'here' || pt.treated === 'elsewhere' || pt.treated === 'both' || pt.interventions.length > 0);

const lowerFirst = (s: string) => (/^[A-Z]{2}/.test(s) ? s : s.charAt(0).toLowerCase() + s.slice(1));
const upperFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const article = (s: string) => (/^(a|e|i|o|u)/i.test(s) && !/^(uni|eu|one)/i.test(s) ? 'an' : 'a');

// ── Order and implants ─────────────────────────────────────────────────────

/** Interventions oldest first; an undated one keeps its place after the one listed before it. */
export function chronological(xs: PriorIntervention[]): PriorIntervention[] {
  let last = -Infinity;
  const keyed = xs.map((x, i) => {
    const t = approxToDate(x.date)?.getTime();
    if (t != null && Number.isFinite(t)) last = t;
    return { x, i, k: t ?? last };
  });
  return keyed.sort((a, b) => a.k - b.k || a.i - b.i).map(k => k.x);
}

export interface InSitu { label: string; placedBy: PriorIntervention }

/** Placed minus removed, in date order ("All implants at this site" clears them). */
export function implantsInSitu(pt?: PriorTreatment | null): InSitu[] {
  const out: InSitu[] = [];
  for (const x of chronological(pt?.interventions ?? [])) {
    const removed = x.implantsRemoved ?? [];
    if (removed.includes(ALL_IMPLANTS)) out.length = 0;
    else for (const r of removed) { const i = out.map(o => o.label).lastIndexOf(r); if (i >= 0) out.splice(i, 1); }
    for (const p of x.implantsPlaced ?? []) out.push({ label: p, placedBy: x });
  }
  return out;
}

/** Every implant ever placed (for context such as "periprosthetic", "left TKA"). */
export const implantsEver = (pt?: PriorTreatment | null): string[] =>
  [...new Set((pt?.interventions ?? []).flatMap(x => x.implantsPlaced ?? []))];

const allOutcomes = (pt: PriorTreatment) => new Set((pt.interventions ?? []).flatMap(x => x.outcome ?? []));

// ── Narrative ──────────────────────────────────────────────────────────────

const TREATED_TEXT: Record<string, string> = {
  here: 'treated here', elsewhere: 'treated elsewhere', both: 'treated here and elsewhere', no: 'not treated before', unknown: 'previous treatment unknown',
};

/** "Antibiotic-loaded cement spacer" → "antibiotic cement spacer" inside a sentence. */
const implantPhrase = (label: string) => IMPLANT_BY_LABEL[label]?.phrase ?? lowerFirst(label);
const implantShort = (label: string) => lowerFirst(label.replace(/^Arthroplasty components — /, ''));

function whereText(x: PriorIntervention): string {
  const where = x.where && x.where !== 'Unknown' ? x.where : '';
  const named = x.facility?.trim();
  const at = named ? (where && where !== 'Another hospital' ? `${where}, ${named}` : named) : where;
  return [at, x.by?.trim() && `by ${x.by.trim()}`].filter(Boolean).join(' ');
}

/** One intervention in one line ("Oct 2026 — Operation: ORIF … (Another hospital, St Mary's); implants placed: …; outcome: …"). */
export function interventionLine(x: PriorIntervention, opts: { withBy?: boolean } = {}): string {
  const when = formatApprox(x.date) || 'date unknown';
  const what = [x.type, x.procedure?.trim()].filter(Boolean).join(': ');
  const where = whereText(opts.withBy === false ? { ...x, by: undefined } : x);
  const parts = [`${when} — ${what || 'intervention'}${where ? ` (${where})` : ''}`];
  if (x.implantsPlaced?.length) parts.push(`implants placed: ${x.implantsPlaced.map(implantShort).join(', ')}`);
  if (x.implantsRemoved?.length) parts.push(`removed: ${x.implantsRemoved.map(r => (r === ALL_IMPLANTS ? 'all implants' : implantShort(r))).join(', ')}`);
  if (x.outcome?.length) parts.push(`outcome: ${x.outcome.map(lowerFirst).join(', ')}`);
  if (x.complications?.trim()) parts.push(`complications: ${x.complications.trim()}`);
  if (x.details?.trim()) parts.push(x.details.trim());
  if (x.opNote && OPERATIVE_TYPES.includes(x.type)) parts.push(`operation note: ${lowerFirst(x.opNote)}`);
  return parts.join('; ');
}

const siteText = (pt: Pick<PriorTreatment, 'site' | 'side'>) =>
  [pt.side && !['Not applicable', 'Midline'].includes(pt.side) ? pt.side.toLowerCase() : '', pt.site ? lowerFirst(pt.site) : ''].filter(Boolean).join(' ');

/** The implants in situ, with site and date ("antibiotic cement spacer, left knee, since 12 Oct 2026"). */
export function inSituText(pt: PriorTreatment): string[] {
  const site = siteText(pt);
  return implantsInSitu(pt).map(i => [implantPhrase(i.label), site, formatApprox(i.placedBy.date) && `since ${formatApprox(i.placedBy.date)}`].filter(Boolean).join(', '));
}

/**
 * The narrative lines for one complaint's treatment history. The first line
 * reads "Previous treatment: …"; the rest give each intervention, what is in
 * situ and where things stand. Empty when nothing was recorded.
 */
export function priorTreatmentLines(pt?: PriorTreatment | null, opts: { withBy?: boolean } = {}): string[] {
  if (!pt || (!pt.treated && !pt.interventions.length && !pt.condition)) return [];
  const L: string[] = [];
  const steps = chronological(pt.interventions);
  const brief = steps.map(x => [x.procedure?.trim() || x.type, formatApprox(x.date)].filter(Boolean).join(' ')).join('; ');
  L.push(`Previous treatment: ${TREATED_TEXT[pt.treated ?? ''] ?? 'recorded'}${brief ? ` — ${brief}` : ''}`);
  if (pt.condition?.trim()) {
    const where = siteText(pt);
    L.push(`Original problem: ${pt.condition.trim()}${where ? `, ${where}` : ''}${pt.onset ? ` (from ${formatApprox(pt.onset)})` : ''}`);
  }
  steps.forEach((x, i) => L.push(`${i + 1}. ${interventionLine(x, opts)}`));
  const inSitu = inSituText(pt);
  if (inSitu.length) L.push(`Implants now in situ: ${inSitu.join('; ')}`);
  else if (implantsEver(pt).length) L.push('Implants now in situ: none (all removed)');
  if (pt.currentState?.trim()) L.push(`Current position: ${lowerFirst(pt.currentState.trim())}`);
  if (pt.notes?.trim()) L.push(pt.notes.trim());
  return L;
}

// ── Problem label ──────────────────────────────────────────────────────────

/**
 * The problem as a consultant titles it, from the history:
 *   <what went wrong> of <the original problem>[, <side> <arthroplasty>]
 *   — after <the latest operation>; <where things stand>
 * e.g. "Infected failed fixation of a periprosthetic distal femoral fracture,
 * left TKA — after implant removal and antibiotic cement spacer; awaiting
 * infection control before definitive surgery". The clinician may edit it.
 */
export function problemLabel(pt: PriorTreatment, complaintLabel?: string): string {
  let cond = lowerFirst((pt.condition?.trim() || complaintLabel || 'the presenting problem').replace(/\.$/, ''));
  const ever = implantsEver(pt);
  const arth = ever.map(l => IMPLANT_BY_LABEL[l]).find(t => t?.group === 'arthroplasty');
  const side = pt.side && !['Not applicable', 'Midline'].includes(pt.side) ? pt.side.toLowerCase() : '';
  if (arth && !/\b(tka|tha|tkr|thr|arthroplasty|replacement)\b/i.test(cond)) cond = `${cond}, ${[side, arth.abbr].filter(Boolean).join(' ')}`;
  else {
    const w = siteText(pt);
    const already = side ? new RegExp(`\\b${side}\\b`, 'i').test(cond) : !!pt.site && cond.toLowerCase().includes(pt.site.toLowerCase());
    if (w && !already) cond = `${cond}, ${w}`;
  }

  const o = allOutcomes(pt);
  const infected = DEEP_INFECTION.some(x => o.has(x));
  const a = `${article(cond)} ${cond}`;
  let head: string;
  let headOutcomes: string[];
  if (o.has(OUT.failedFixation)) { head = `${infected ? 'Infected failed' : 'Failed'} fixation of ${a}`; headOutcomes = [OUT.failedFixation]; }
  else if (o.has(OUT.nonunion)) { head = `${infected ? 'Infected nonunion' : 'Nonunion'} of ${a}`; headOutcomes = [OUT.nonunion]; }
  else if (o.has(OUT.malunion)) { head = `Malunion of ${a}`; headOutcomes = [OUT.malunion]; }
  else if (o.has(OUT.rerupture)) { head = `Re-rupture after repair of ${a}`; headOutcomes = [OUT.rerupture]; }
  else if (o.has(OUT.adhesion)) { head = `Tendon adhesions after repair of ${a}`; headOutcomes = [OUT.adhesion]; }
  else if (o.has(OUT.pji)) { head = `Periprosthetic joint infection — ${cond}`; headOutcomes = [OUT.pji]; }
  else if (o.has(OUT.fri)) { head = `Fracture-related infection — ${cond}`; headOutcomes = [OUT.fri]; }
  else if (o.has(OUT.deep)) { head = `Deep infection after treatment of ${a}`; headOutcomes = [OUT.deep]; }
  else if (o.has(OUT.exposure)) { head = `Implant exposure after treatment of ${a}`; headOutcomes = [OUT.exposure]; }
  else if (o.has(OUT.flapLoss)) { head = `Flap loss after reconstruction of ${a}`; headOutcomes = [OUT.flapLoss]; }
  else if (o.has(OUT.graftLoss)) { head = `Graft loss after grafting of ${a}`; headOutcomes = [OUT.graftLoss]; }
  else if (o.has(OUT.dehiscence)) { head = `Wound dehiscence after treatment of ${a}`; headOutcomes = [OUT.dehiscence]; }
  else if (o.has(OUT.delayedUnion)) { head = `Delayed union of ${a}`; headOutcomes = [OUT.delayedUnion]; }
  else if (o.has(OUT.contracture)) { head = `Contracture after treatment of ${a}`; headOutcomes = [OUT.contracture]; }
  else if (o.has(OUT.stiffness)) { head = `Joint stiffness after treatment of ${a}`; headOutcomes = [OUT.stiffness]; }
  else if (o.has(OUT.recurrence)) { head = `Recurrent ${cond}`; headOutcomes = [OUT.recurrence]; }
  else if (o.has(OUT.ssi)) { head = `Superficial wound infection after treatment of ${a}`; headOutcomes = [OUT.ssi]; }
  else { head = upperFirst(cond); headOutcomes = []; }

  // The latest operation (or, failing that, the latest intervention), unless it is the one that went wrong.
  const steps = chronological(pt.interventions);
  const ops = steps.filter(x => OPERATIVE_TYPES.includes(x.type));
  const latest = (ops.length ? ops : steps)[(ops.length ? ops : steps).length - 1];
  let after = '';
  if (latest && !headOutcomes.some(h => latest.outcome?.includes(h))) {
    const removed = latest.implantsRemoved ?? [];
    const placed = latest.implantsPlaced ?? [];
    const bits: string[] = [];
    if (removed.length) bits.push('implant removal');
    if (placed.length) bits.push(...placed.map(implantPhrase));
    after = bits.length ? bits.join(' and ') : lowerFirst(latest.procedure?.trim() || latest.type);
  }
  const state = pt.currentState?.trim() && pt.currentState !== 'Not yet decided' ? lowerFirst(pt.currentState.trim()) : '';
  return `${head}${after ? ` — after ${after}` : ''}${state ? `; ${state}` : ''}`;
}

// ── Values the differential rules read ─────────────────────────────────────

/**
 * `prior.<field>` keys for the differential engine. They describe the history
 * of the complaint itself (its operations, implants and outcomes), so they are
 * SITE-SPECIFIC evidence, not background: an FRI rule may come in on them.
 */
export const PRIOR_KEY_FIELDS = ['treated', 'type', 'outcome', 'implant_in_situ', 'implant_ever', 'procedure_kind', 'where'] as const;

export function priorKeyValues(pts: Array<PriorTreatment | undefined | null>, field: string): string[] {
  const out = new Set<string>();
  for (const pt of pts) {
    if (!pt) continue;
    const xs = pt.interventions ?? [];
    switch (field) {
      case 'treated': if (pt.treated) out.add(pt.treated); break;
      case 'type': xs.forEach(x => x.type && out.add(x.type)); break;
      case 'outcome': xs.forEach(x => (x.outcome ?? []).forEach(v => out.add(v))); break;
      case 'implant_in_situ': implantsInSitu(pt).forEach(i => out.add(i.label)); break;
      case 'implant_ever': implantsEver(pt).forEach(l => out.add(l)); break;
      case 'procedure_kind': xs.forEach(x => procedureKinds(x.procedure).forEach(k => out.add(k))); break;
      case 'where': xs.forEach(x => x.where && out.add(x.where)); break;
      default: break;
    }
  }
  return [...out];
}

/** Options of each prior.* key (the knowledge-base integrity test checks rule answers against them). */
export const PRIOR_KEY_OPTIONS: Record<string, readonly string[]> = {
  treated: TREATED_OPTIONS.map(t => t.id),
  type: INTERVENTION_TYPES,
  outcome: OUTCOMES,
  implant_in_situ: IMPLANT_LABELS,
  implant_ever: IMPLANT_LABELS,
  procedure_kind: PROCEDURE_KINDS,
  where: WHERE_OPTIONS,
};
