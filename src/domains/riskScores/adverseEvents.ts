/**
 * Side effects and reactions to medicines given and to interventions. Pure —
 * the Dexie writes are in service.ts.
 *
 *   commonEffectsFor        quick picks for a medicine (drug database side effects)
 *   INTERVENTION_EFFECTS    quick picks for a dressing, contrast, a graft donor site…
 *   newAdverseEvent         a validated record (anyone may report one)
 *   reviewAdverseEvent      a doctor confirms or refutes it; only on confirmation,
 *                           and only when the doctor chooses, it is added to the
 *                           allergy / intolerance list (never automatically)
 *   isRedFlag               severe or life-threatening, not refuted
 *   confirmedReactions      what prescribing checks read (MDT harmonisation,
 *                           the clerking plan)
 *   reactionWarningsFor     a warning for each medicine / intervention that has
 *                           a confirmed reaction
 *   adverseEventTasks       Today: severe reactions awaiting a doctor
 *   adverseTimelineItems    the patient timeline
 */
import { getDrugById, searchDrugs } from '../../data/bnfDrugDatabase';
import { cleanName, DRUG_BY_KEY, resolveDrug } from '../mdt/drugLexicon';
import {
  AE_ACTION_LABEL, AE_SEVERITY_LABEL, INTERVENTION_LABEL,
  type AdverseEvent, type AeAction, type AeKind, type AeSeverity, type ConfirmedReaction, type InterventionType,
} from './records';

const nonEmpty = (s?: string | null) => !!(s && s.trim());
const dateOf = (v: unknown) => { const d = new Date(String(v ?? '')); return Number.isNaN(d.getTime()) ? null : d; };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (v: unknown) => { const d = dateOf(v); return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : null; };
const shortDate = (v: unknown) => dateOf(v)?.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) ?? '';

// ── Quick picks ────────────────────────────────────────────────────────────

/** Common and serious side effects of a medicine as written ("Tab. Augmentin 625mg"), from the drug database. */
export function commonEffectsFor(drug: string): { common: string[]; serious: string[]; drugKey?: string } {
  const r = resolveDrug(drug);
  const byKey = r.known ? getDrugById(r.key) : undefined;
  const name = (r.known ? r.label : cleanName(drug)).toLowerCase();
  const found = byKey ?? (name.length >= 3
    ? searchDrugs(name).find(x => x.genericName.toLowerCase().includes(name) || x.brandNames.some(b => b.toLowerCase().includes(name)))
    : undefined);
  return {
    common: found?.sideEffects.common ?? [],
    serious: found?.sideEffects.serious ?? [],
    ...(r.known ? { drugKey: r.key } : {}),
  };
}

/** Quick picks for reactions to interventions (plastic & reconstructive, wound and burn care). */
export const INTERVENTION_EFFECTS: Record<InterventionType, string[]> = {
  dressing: ['Contact dermatitis / rash', 'Itching', 'Blistering', 'Maceration', 'Pain on removal', 'Skin stripping', 'Silver staining'],
  contrast: ['Urticaria', 'Nausea / vomiting', 'Bronchospasm', 'Hypotension', 'Angioedema', 'Contrast-associated kidney injury'],
  graft_donor_site: ['Pain', 'Bleeding', 'Infection', 'Delayed healing', 'Hypertrophic scar / keloid', 'Pigment change'],
  graft_recipient_site: ['Graft loss (partial)', 'Graft loss (total)', 'Haematoma / seroma under graft', 'Infection', 'Shear'],
  flap: ['Venous congestion', 'Arterial insufficiency', 'Partial flap necrosis', 'Total flap loss', 'Haematoma', 'Seroma', 'Wound dehiscence'],
  procedure: ['Haematoma', 'Wound infection', 'Wound dehiscence', 'Nerve injury', 'Excess bleeding'],
  anaesthesia: ['Nausea / vomiting', 'Sore throat', 'Hypotension', 'Delayed recovery', 'Local anaesthetic toxicity'],
  transfusion: ['Fever', 'Rigors', 'Urticaria', 'Breathlessness', 'Hypotension', 'Haemolysis (dark urine, back pain)'],
  device: ['Device-related pressure injury', 'Skin stripping', 'Maceration', 'Leak / loss of seal', 'Bleeding'],
  other: [],
};

// ── Records ────────────────────────────────────────────────────────────────

export interface NewAdverseEvent {
  patientId: string;
  hospitalId?: string;
  admissionId?: string;
  kind: AeKind;
  drug?: string;
  dose?: string;
  route?: string;
  chartId?: string;
  administrationId?: string;
  scheduledMedicationId?: string;
  prescriptionId?: string;
  intervention?: string;
  interventionType?: InterventionType;
  surgeryId?: string;
  planItemId?: string;
  progressEntryId?: string;
  effects: string[];
  description?: string;
  severity: AeSeverity;
  action: AeAction;
  treatment?: string;
  onsetAt: string;
}

export interface AeActor { id: string; name?: string; role?: string }

export class AdverseEventError extends Error {}

export function newAdverseEvent(n: NewAdverseEvent, by: AeActor, uuid: () => string, nowIso: string): AdverseEvent {
  const effects = [...new Set((n.effects ?? []).map(e => e.trim()).filter(Boolean))];
  if (!n.patientId) throw new AdverseEventError('No patient');
  if (n.kind === 'medication' && !nonEmpty(n.drug)) throw new AdverseEventError('Which medicine?');
  if (n.kind === 'intervention' && !nonEmpty(n.intervention) && !n.interventionType) throw new AdverseEventError('Which intervention?');
  if (!effects.length && !nonEmpty(n.description)) throw new AdverseEventError('Describe the side effect or reaction');
  if (!dateOf(n.onsetAt)) throw new AdverseEventError('When did it start?');
  const drugKey = n.kind === 'medication' && n.drug ? resolveDrug(n.drug) : null;
  const clean = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')) as T;
  return clean({
    id: uuid(),
    patientId: n.patientId,
    hospitalId: n.hospitalId,
    admissionId: n.admissionId,
    kind: n.kind,
    drug: n.drug?.trim(),
    drugKey: drugKey?.known ? drugKey.key : undefined,
    dose: n.dose,
    route: n.route,
    chartId: n.chartId,
    administrationId: n.administrationId,
    scheduledMedicationId: n.scheduledMedicationId,
    prescriptionId: n.prescriptionId,
    intervention: n.intervention?.trim() || (n.interventionType ? INTERVENTION_LABEL[n.interventionType] : undefined),
    interventionType: n.interventionType,
    surgeryId: n.surgeryId,
    planItemId: n.planItemId,
    progressEntryId: n.progressEntryId,
    effects,
    description: n.description?.trim(),
    severity: n.severity,
    action: n.action,
    treatment: n.treatment?.trim(),
    onsetAt: new Date(n.onsetAt).toISOString(),
    status: 'reported' as const,
    reportedBy: by.id,
    reportedByName: by.name,
    reportedByRole: by.role,
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

/** The medicine or intervention, in words. */
export const agentOf = (e: Pick<AdverseEvent, 'kind' | 'drug' | 'intervention' | 'interventionType'>) =>
  (e.kind === 'medication' ? e.drug : e.intervention || (e.interventionType ? INTERVENTION_LABEL[e.interventionType] : undefined)) || 'unspecified';

export const effectsText = (e: Pick<AdverseEvent, 'effects' | 'description'>) =>
  [e.effects.join(', '), e.description].filter(nonEmpty).join(' — ') || 'reaction';

/** The line added to the allergy / intolerance list when a doctor chooses to. */
export function allergyTextOf(e: AdverseEvent, at: string): string {
  const what = e.kind === 'medication' ? 'adverse drug reaction' : 'reaction';
  return `${agentOf(e)} — ${e.effects.join(', ') || e.description || 'reaction'} (${AE_SEVERITY_LABEL[e.severity].toLowerCase()} ${what}, confirmed ${shortDate(at)})`;
}

export interface ReviewDecision { confirmed: boolean; note?: string; addToAllergies?: boolean }

/**
 * A doctor's review. `mayConfirm` is the caller's role check (doctors who can
 * sign). Refuted events are never added to the allergy list; a confirmed one
 * only when the doctor ticked it.
 */
export function reviewAdverseEvent(e: AdverseEvent, d: ReviewDecision, reviewer: AeActor, mayConfirm: boolean, nowIso: string): { event: AdverseEvent; allergyText: string | null } {
  if (!mayConfirm) throw new AdverseEventError('Only a doctor can confirm or refute a reaction');
  if (e.status === 'entered_in_error') throw new AdverseEventError('This entry was withdrawn');
  const add = d.confirmed && !!d.addToAllergies && !e.addedToAllergies;
  const allergyText = add ? allergyTextOf(e, nowIso) : null;
  return {
    event: {
      ...e,
      status: d.confirmed ? 'confirmed' : 'refuted',
      reviewedBy: reviewer.id, reviewedByName: reviewer.name, reviewedAt: nowIso,
      ...(nonEmpty(d.note) ? { reviewNote: d.note!.trim() } : {}),
      ...(add ? { addedToAllergies: true, allergyText: allergyText! } : {}),
      updatedAt: nowIso,
    },
    allergyText,
  };
}

/** Add a line to the patient's allergy list without duplicating it. */
export function withAllergy(allergies: string[] | undefined, text: string): string[] {
  const list = (allergies ?? []).filter(a => a && !/^(none|nil|nkda|no known)/i.test(a.trim()));
  return list.some(a => a.trim().toLowerCase() === text.trim().toLowerCase()) ? list : [...list, text];
}

const LIVE = (e: AdverseEvent) => e.status !== 'refuted' && e.status !== 'entered_in_error';

export const isRedFlag = (e: AdverseEvent) => LIVE(e) && (e.severity === 'severe' || e.severity === 'life_threatening');

/** Confirmed reactions, newest first (what prescribing reads as contraindications / cautions). */
export function confirmedReactions(events: AdverseEvent[] = []): ConfirmedReaction[] {
  return events.filter(e => e.status === 'confirmed')
    .sort((a, b) => b.onsetAt.localeCompare(a.onsetAt))
    .map(e => ({
      eventId: e.id, kind: e.kind, agent: agentOf(e), drugKey: e.drugKey ?? (e.drug ? resolveDrug(e.drug).key : undefined),
      interventionType: e.interventionType, effects: e.effects.length ? e.effects : e.description ? [e.description] : [], severity: e.severity, at: e.onsetAt,
    }));
}

/** Severe and life-threatening reactions are contraindications; milder ones are cautions. */
export const reactionIsContraindication = (r: Pick<ConfirmedReaction, 'severity'>) => r.severity === 'severe' || r.severity === 'life_threatening';

/** Whether a written medicine is the one a reaction was to (same lexicon key, or the same name). */
export function sameMedicine(r: Pick<ConfirmedReaction, 'kind' | 'drugKey' | 'agent'>, drug: string): boolean {
  if (r.kind !== 'medication' || !drug.trim()) return false;
  const x = resolveDrug(drug);
  if (r.drugKey && r.drugKey === x.key) return true;
  const a = cleanName(r.agent), b = cleanName(drug);
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
  return !!(r.drugKey && DRUG_BY_KEY[r.drugKey]?.names.some(n => n.length > 3 && b.includes(n)));
}

export interface ReactionWarning { reaction: ConfirmedReaction; text: string; contraindicated: boolean }

/** The warning line for a confirmed reaction. */
export function reactionWarningText(r: ConfirmedReaction): string {
  const sev = AE_SEVERITY_LABEL[r.severity].toLowerCase();
  const when = shortDate(r.at);
  return reactionIsContraindication(r)
    ? `Confirmed ${sev} reaction to ${r.agent} (${r.effects.join(', ') || 'reaction'}, ${when}): do not give again without a senior decision — choose an alternative.`
    : `Confirmed ${sev} reaction to ${r.agent} (${r.effects.join(', ') || 'reaction'}, ${when}): use with caution and monitor, or choose an alternative.`;
}

/** A warning for each medicine (by name) that has a confirmed reaction. */
export function reactionWarningsFor(reactions: ConfirmedReaction[], drugs: string[]): Array<ReactionWarning & { drug: string }> {
  const out: Array<ReactionWarning & { drug: string }> = [];
  for (const drug of drugs) for (const r of reactions) {
    if (sameMedicine(r, drug)) out.push({ drug, reaction: r, text: reactionWarningText(r), contraindicated: reactionIsContraindication(r) });
  }
  return out;
}

/** Whether any confirmed reaction is to heparin / LMWH (the VTE plan then avoids heparin of any kind). */
export const heparinReaction = (reactions: ConfirmedReaction[]) =>
  reactions.some(r => r.kind === 'medication' && (/heparin|enoxaparin|dalteparin|tinzaparin|clexane|lmwh/i.test(r.agent) || ['enoxaparin', 'dalteparin', 'heparin', 'tinzaparin'].includes(r.drugKey ?? '')));

// ── Today, ward round, timeline ────────────────────────────────────────────

export interface AdverseTask { key: string; source: 'adverse_event'; title: string; patientId: string; why: string; dueDay: string; href: string }

/** Today (doctors): severe and life-threatening reactions not yet confirmed or refuted. */
export function adverseEventTasks(events: AdverseEvent[] = []): AdverseTask[] {
  return events.filter(e => isRedFlag(e) && e.status === 'reported').map(e => ({
    key: `adverse:${e.id}`, source: 'adverse_event' as const, patientId: e.patientId,
    title: `⚠ ${AE_SEVERITY_LABEL[e.severity]} reaction to ${agentOf(e)} — confirm or refute`,
    why: [effectsText(e), AE_ACTION_LABEL[e.action].toLowerCase(), e.reportedByName && `reported by ${e.reportedByName}`].filter(Boolean).join(' · '),
    dueDay: dayKey(e.onsetAt) ?? dayKey(e.createdAt) ?? '',
    href: `/patients/${encodeURIComponent(e.patientId)}?tab=ward_round`,
  })).filter(t => !!t.dueDay);
}

/** The ward round's list: red flags first, then the last week's reactions. */
export function wardRoundEvents(events: AdverseEvent[] = [], now: Date, days = 7): AdverseEvent[] {
  const from = now.getTime() - days * 86_400_000;
  return events.filter(e => LIVE(e) && (isRedFlag(e) && e.status === 'reported' || new Date(e.onsetAt).getTime() >= from))
    .sort((a, b) => Number(isRedFlag(b)) - Number(isRedFlag(a)) || b.onsetAt.localeCompare(a.onsetAt));
}

export interface AdverseTimelineItem { id: string; kind: 'adverse_event'; at: Date; title: string; detail?: string; status?: string; href: string }

export function adverseTimelineItems(patientId: string, events: AdverseEvent[] = []): AdverseTimelineItem[] {
  return events.filter(e => e.status !== 'entered_in_error').map(e => ({
    id: `adverse:${e.id}`, kind: 'adverse_event' as const, at: dateOf(e.onsetAt) ?? new Date(e.createdAt),
    title: `${isRedFlag(e) ? '⚠ ' : ''}${AE_SEVERITY_LABEL[e.severity]} reaction to ${agentOf(e)}`,
    detail: [effectsText(e), AE_ACTION_LABEL[e.action].toLowerCase(), e.treatment && `treated: ${e.treatment}`,
      e.status === 'confirmed' ? `confirmed by ${e.reviewedByName || 'a doctor'}` : e.status === 'refuted' ? `not a reaction (${e.reviewedByName || 'doctor'})` : 'awaiting a doctor',
      e.addedToAllergies && 'added to the allergy list'].filter(Boolean).join(' · '),
    status: e.status === 'reported' ? 'awaiting review' : e.status === 'refuted' ? 'refuted' : undefined,
    href: `/patients/${encodeURIComponent(patientId)}?tab=ward_round`,
  }));
}
