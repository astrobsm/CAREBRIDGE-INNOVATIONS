/**
 * MDT medication harmonisation: the patient's current medicines
 * (currentMeds.ts) compared with the MDT prescription, as a PROPOSED list —
 * continue / start / stop / change, each with its reason and source — and the
 * safety flags on the list as it would be. Pure.
 *
 * The app proposes; the doctor approves each line (finalLines below, and
 * service.approveHarmonisation, which re-runs checkSafety on the approved
 * list and refuses an unacknowledged major flag).
 */
import { getDrugById, checkDrugInteractions } from '../../data/bnfDrugDatabase';
import { weightDose } from '../clinical/clerkingPlan/dosing';
import { ACTIVE_WOUND_PROTOCOL } from '../clinical/clerkingPlan/protocols/woundClinic.v1';
import { CLASS_LABEL, DRUG_BY_KEY, isSystemicRoute, resolveDrug, type DrugClass } from './drugLexicon';
import { medText, parseDose, sameDose, sameFrequency, sameRoute } from './medParse';
import { reactionIsContraindication, reactionWarningText, sameMedicine } from '../riskScores/adverseEvents';
import { relationTo } from '../medications/reactionAlerts';
import type { AeSeverity } from '../riskScores/records';
import {
  ALLERGY_CLASS_RULES, CHILD_DOSES, DUPLICATE_CLASSES, HEPATIC_RULES, INTERACTION_RULES, RENAL_RULES, type Matcher,
} from './safetyRules';
import type { CurrentMed } from './currentMeds';
import type {
  FinalMedLine, FlagSeverity, Harmonisation, LineApproval, MdtPrescriptionLine, MedLineValues, ProposedLine, SafetyFlag,
} from './records';

/** Children are under the wound clinic protocol's adult age (18). */
export const ADULT_FROM_YEARS = ACTIVE_WOUND_PROTOCOL.thresholds.adultFromYears;

export const SEVERITY_RANK: Record<FlagSeverity, number> = { contraindicated: 0, major: 1, caution: 2, info: 3 };
/** Flags the approving doctor must acknowledge one by one. */
export const MUST_ACKNOWLEDGE = (f: SafetyFlag) => f.severity === 'major' || f.severity === 'contraindicated';

const values = (x: MedLineValues): MedLineValues => ({
  drug: x.drug, ...(x.dose ? { dose: x.dose } : {}), ...(x.route ? { route: x.route } : {}), ...(x.frequency ? { frequency: x.frequency } : {}),
  ...(x.duration ? { duration: x.duration } : {}), ...(x.indication ? { indication: x.indication } : {}),
});
export { medText };

function differences(before: MedLineValues, after: MedLineValues): string[] {
  const out: string[] = [];
  if (!sameDose(before.dose, after.dose)) out.push(`dose ${before.dose || '?'} → ${after.dose || '?'}`);
  if (!sameRoute(before.route, after.route)) out.push(`route ${before.route || '?'} → ${after.route || '?'}`);
  if (!sameFrequency(before.frequency, after.frequency)) out.push(`frequency ${before.frequency || '?'} → ${after.frequency || '?'}`);
  return out;
}

export interface ReconcileInput {
  current: CurrentMed[];
  mdt: MdtPrescriptionLine[];
  basis: Harmonisation['basis'];
  /** "Cardiology (Dr Okafor)", for the reasons. */
  mdtLabel?: string;
}

export interface Proposal { lines: ProposedLine[]; flags: SafetyFlag[] }

export function reconcile(input: ReconcileInput): Proposal {
  const who = input.mdtLabel ? `the MDT review (${input.mdtLabel})` : 'the MDT review';
  const lines: ProposedLine[] = [];
  const flags: SafetyFlag[] = [];
  const used = new Set<string>();
  const currentByKey = new Map(input.current.map(c => [c.key, c]));

  for (const m of input.mdt) {
    if (!m.drug?.trim()) continue;
    const r = resolveDrug(m.drug);
    const cur = currentByKey.get(r.key);
    const after: MedLineValues = values({ drug: r.known ? r.label : m.drug.trim(), dose: m.dose, route: m.route, frequency: m.frequency, duration: m.duration, indication: m.indication });
    const id = `mdt:${m.id}`;
    if (m.unreadable) {
      flags.push({ id: `unreadable:${id}`, kind: 'unreadable', severity: 'caution', lineIds: [id],
        message: `Part of "${m.drug}" could not be read on the scanned note.`, action: 'Check the line against the MDT note before approving.' });
    }
    if (m.action === 'stop') {
      if (cur) {
        used.add(cur.key);
        lines.push({ id, key: cur.key, action: 'stop', ...values(cur), before: values(cur), sources: cur.sources, mdtLineId: m.id,
          reason: `${who} advised stopping it${m.note ? ` (${m.note})` : ''}.` });
      } else {
        flags.push({ id: `unmatched:${id}`, kind: 'unmatched', severity: 'info', lineIds: [],
          message: `${who} advised stopping ${after.drug}, which is not on the patient's current list.`, action: 'Nothing to stop; check it was not recorded under another name.' });
      }
      continue;
    }
    if (cur && !used.has(cur.key)) {
      used.add(cur.key);
      const before = values(cur);
      // Missing MDT values keep the current ones (the MDT wrote "continue X").
      const merged: MedLineValues = { ...before, ...after, indication: after.indication ?? before.indication };
      const diff = differences(before, merged);
      if (m.action === 'start') {
        flags.push({ id: `duplicate_drug:${id}`, kind: 'duplicate_drug', severity: 'caution', lineIds: [id], newWithMdt: true,
          message: `${who} wrote "start ${after.drug}", but the patient is already on it (${cur.sources.map(s => s.label).join('; ')}).`,
          action: diff.length ? 'Proposed as a change of the existing prescription, not a second one.' : 'Proposed as continue: it is not started twice.' });
      }
      if (diff.length) {
        lines.push({ id, key: cur.key, action: 'change', ...merged, before, sources: cur.sources, mdtLineId: m.id,
          reason: `${who} changed it: ${diff.join('; ')}.` });
        flags.push({ id: `dose_difference:${id}`, kind: 'dose_difference', severity: 'info', lineIds: [id], newWithMdt: true,
          message: `${after.drug}: ${diff.join('; ')}.`, action: 'Confirm the new values; the chart is changed only on approval.' });
      } else {
        lines.push({ id, key: cur.key, action: 'continue', ...merged, before, sources: cur.sources, mdtLineId: m.id,
          reason: `${who} advised continuing it at the current dose.` });
      }
      continue;
    }
    if (lines.some(l => l.key === r.key && l.action !== 'stop')) {
      flags.push({ id: `duplicate_drug:${id}`, kind: 'duplicate_drug', severity: 'caution', lineIds: [id, ...lines.filter(l => l.key === r.key).map(l => l.id)], newWithMdt: true,
        message: `${after.drug} appears twice in the MDT prescription.`, action: 'Keep one line.' });
    }
    if (m.action !== 'start') {
      flags.push({ id: `unmatched:${id}`, kind: 'unmatched', severity: 'info', lineIds: [id], newWithMdt: true,
        message: `${who} wrote "${m.action} ${after.drug}", which is not on the patient's current list.`, action: 'Proposed as a new start: confirm it is intended.' });
    }
    lines.push({ id, key: r.key, action: 'start', ...after, sources: [], mdtLineId: m.id, reason: `New: started by ${who}.` });
  }

  // Everything on the current list the MDT did not mention continues.
  for (const c of input.current) {
    if (used.has(c.key)) continue;
    lines.push({ id: `cur:${c.key}`, key: c.key, action: 'continue', ...values(c), before: values(c), sources: c.sources,
      reason: 'On the current list and not mentioned in the MDT review: continue unless you decide otherwise.' });
  }

  // The same medicine recorded differently in two places.
  for (const c of input.current) {
    if (!c.conflicts.length) continue;
    const line = lines.find(l => l.key === c.key);
    flags.push({ id: `duplicate_drug:sources:${c.key}`, kind: 'duplicate_drug', severity: 'caution', lineIds: line ? [line.id] : [],
      message: `${c.drug} is recorded differently: ${[`${c.sources[0]?.label}: ${[c.dose, c.frequency].filter(Boolean).join(' ') || 'no dose'}`,
        ...c.conflicts.map(x => `${x.source.label}: ${[x.dose, x.frequency].filter(Boolean).join(' ') || 'no dose'}`)].join('; ')}.`,
      action: 'Confirm which is right; the harmonised prescription carries one.' });
  }

  return { lines, flags: sortFlags([...flags, ...checkSafety(lines, input.basis)]) };
}

export const sortFlags = (flags: SafetyFlag[]) => {
  const seen = new Set<string>();
  return flags.filter(f => (seen.has(f.id) ? false : (seen.add(f.id), true)))
    .sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || Number(!!b.newWithMdt) - Number(!!a.newWithMdt) || a.id.localeCompare(b.id));
};

// ── Safety checks on a list as it would be ─────────────────────────────────

/** What the checks need of a line. */
export type CheckLine = Pick<ProposedLine, 'id' | 'action' | 'drug' | 'dose' | 'route' | 'frequency'> & { key?: string };

interface Active { id: string; key: string; label: string; classes: DrugClass[]; dose?: string; route?: string; changed: boolean }

const matches = (m: Matcher, a: Active) => !!(m.keys?.includes(a.key) || m.classes?.some(c => a.classes.includes(c)));

/**
 * Interactions, therapeutic duplication, allergies (with class
 * cross-reactivity), kidney / liver cautions, children's weight-based doses
 * and glucose monitoring, on the lines that are not stopped.
 */
export function checkSafety(lines: CheckLine[], basis: Harmonisation['basis']): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const all: Active[] = lines.filter(l => l.action !== 'stop' && l.drug?.trim()).map((l): Active => {
    const r = resolveDrug(l.drug);
    return { id: l.id, key: l.key && !l.key.startsWith('unknown:') ? l.key : r.key, label: r.known ? r.label : l.drug.trim(), classes: r.classes, dose: l.dose, changed: l.action === 'start' || l.action === 'change', route: l.route };
  });
  // Topical / eye / ear medicines take part in allergy checks only.
  const active = all.filter(a => isSystemicRoute(a.route));
  const ids = (xs: Active[]) => [...new Set(xs.map(x => x.id))];
  const isNew = (xs: Active[]) => xs.some(x => x.changed);
  const names = (xs: Active[]) => [...new Set(xs.map(x => x.label))].join(' + ');

  // Interactions.
  const fired: Array<{ rule: string; lineIds: string[] }> = [];
  for (const rule of INTERACTION_RULES.filter(r => r.c)) {
    const A = active.filter(x => matches(rule.a, x)), B = active.filter(x => matches(rule.b, x)), C = active.filter(x => matches(rule.c!, x));
    const combo = A.flatMap(a => B.filter(b => b.key !== a.key).flatMap(b => C.filter(c => c.key !== a.key && c.key !== b.key).map(c => [a, b, c])))[0];
    if (!combo) continue;
    const involved = [...A, ...B, ...C];
    fired.push({ rule: rule.id, lineIds: ids(involved) });
    flags.push({ id: `interaction:${rule.id}:${ids(involved).sort().join(',')}`, kind: 'interaction', severity: rule.severity, lineIds: ids(involved),
      message: `${names(combo)}: ${rule.message}`, action: rule.action, newWithMdt: isNew(involved) });
  }
  const pairDone = new Set<string>();
  for (const rule of INTERACTION_RULES.filter(r => !r.c)) {
    for (const a of active) for (const b of active) {
      if (a.key === b.key || !matches(rule.a, a) || !matches(rule.b, b)) continue;
      const pair = [a.id, b.id].sort().join(',');
      const k = `${rule.id}:${pair}`;
      if (pairDone.has(k)) continue;
      pairDone.add(k);
      if (fired.some(f => INTERACTION_RULES.find(r => r.id === f.rule)?.supersedes?.includes(rule.id) && [a.id, b.id].every(x => f.lineIds.includes(x)))) continue;
      flags.push({ id: `interaction:${k}`, kind: 'interaction', severity: rule.severity, lineIds: [a.id, b.id],
        message: `${a.label} + ${b.label}: ${rule.message}`, action: rule.action, newWithMdt: a.changed || b.changed });
      fired.push({ rule: rule.id, lineIds: [a.id, b.id] });
    }
  }
  // The BNF database's own major interactions, for pairs no curated rule covered.
  for (let i = 0; i < active.length; i++) for (let j = i + 1; j < active.length; j++) {
    const a = active[i], b = active[j];
    if (a.key === b.key || fired.some(f => f.lineIds.includes(a.id) && f.lineIds.includes(b.id))) continue;
    const da = getDrugById(a.key), db = getDrugById(b.key);
    if (!da || !db) continue;
    const major = checkDrugInteractions(da, db).filter(x => x.severity === 'major');
    if (!major.length) continue;
    const pair = [a.id, b.id].sort().join(',');
    flags.push({ id: `interaction:bnf:${pair}`, kind: 'interaction', severity: 'major', lineIds: [a.id, b.id],
      message: major.map(x => x.effect).join(' '), action: 'Check the BNF monograph; monitor or choose an alternative.', newWithMdt: a.changed || b.changed });
  }

  // Therapeutic duplication (different medicines, same class).
  for (const dup of DUPLICATE_CLASSES) {
    const xs = active.filter(x => x.classes.includes(dup.cls));
    if (new Set(xs.map(x => x.key)).size < 2) continue;
    flags.push({ id: `duplicate_class:${dup.cls}:${ids(xs).sort().join(',')}`, kind: 'duplicate_class', severity: dup.severity, lineIds: ids(xs),
      message: `Two ${CLASS_LABEL[dup.cls] ?? dup.cls} medicines: ${names(xs)}.`, action: dup.action, newWithMdt: isNew(xs) });
  }

  // Allergies, including class cross-reactivity.
  for (const allergy of basis.allergies ?? []) {
    const text = allergy.toLowerCase();
    const allergen = resolveDrug(allergy);
    for (const x of all) {
      if ((allergen.known && allergen.key === x.key) || (x.label && text.includes(x.label.toLowerCase())) || DRUG_BY_KEY[x.key]?.names.some(n => n.length > 3 && text.includes(n))) {
        flags.push({ id: `allergy:${x.id}:${text}`, kind: 'allergy', severity: 'contraindicated', lineIds: [x.id], newWithMdt: x.changed,
          message: `Allergy recorded to ${allergy}: ${x.label}.`, action: 'Do not give. Choose an alternative.' });
        continue;
      }
      for (const rule of ALLERGY_CLASS_RULES) {
        if (!rule.match.test(text) && !rule.avoid.some(c => allergen.classes.includes(c))) continue;
        if (rule.avoid.some(c => x.classes.includes(c)) || rule.avoidKeys?.includes(x.key)) {
          flags.push({ id: `allergy:${x.id}:${text}`, kind: 'allergy', severity: 'contraindicated', lineIds: [x.id], newWithMdt: x.changed,
            message: `${rule.label} allergy recorded (${allergy}): ${x.label} is a ${CLASS_LABEL[x.classes.find(c => rule.avoid.includes(c)) as DrugClass] ?? rule.label}.`, action: 'Do not give. Choose an alternative from another class.' });
          break;
        }
        const cross = rule.crossReact?.find(c => x.classes.includes(c));
        if (cross) {
          flags.push({ id: `allergy:${x.id}:${text}`, kind: 'allergy', severity: 'caution', lineIds: [x.id], newWithMdt: x.changed,
            message: `${rule.label} allergy recorded (${allergy}): ${x.label} (${CLASS_LABEL[cross] ?? cross}) can cross-react.`,
            action: 'Avoid if the reaction was anaphylaxis, angioedema or a severe rash; otherwise give with monitoring, after checking what the reaction was.' });
          break;
        }
      }
    }
  }

  // Adverse reactions (riskScores/adverseEvents.ts). Doctor-confirmed, to the same medicine: severe ones
  // are contraindications, milder ones cautions. The same class (another penicillin, another NSAID…) or a
  // cross-reactive class (penicillin → cephalosporin), and reactions reported but not yet reviewed, are
  // warnings too (owner decision 2026-11-30: never an outright refusal; a typed reason overrides).
  for (const r of basis.adverseReactions ?? []) {
    const reaction = { kind: 'medication' as const, agent: r.agent, drugKey: r.drugKey, eventId: r.eventId, effects: r.effects, severity: r.severity as AeSeverity, at: r.at };
    const severe = reactionIsContraindication(reaction);
    for (const x of all) {
      const same = sameMedicine(reaction, x.label) || !!(r.drugKey && r.drugKey === x.key);
      const rel = same ? 'same' : relationTo(x.label, r.agent, r.drugKey);
      if (!rel) continue;
      const severity: FlagSeverity = r.reported
        ? (severe && rel !== 'cross' ? 'major' : 'caution')
        : rel === 'same' ? (severe ? 'contraindicated' : 'caution') : rel === 'class' && severe ? 'major' : 'caution';
      const base = reactionWarningText(reaction);
      const message = `${r.reported ? 'Reported, not yet reviewed by a doctor: ' : ''}${rel === 'same' ? base : `${base.replace(/:.*$/, '')}. ${x.label} is in ${rel === 'class' ? 'the same class' : 'a cross-reactive class'}.`}`;
      flags.push({ id: `adverse_reaction:${x.id}:${r.eventId}`, kind: 'adverse_reaction', severity, lineIds: [x.id], newWithMdt: x.changed,
        message, action: severity === 'contraindicated' ? 'Do not give. Choose an alternative.' : 'Give only with monitoring, or choose an alternative.' });
    }
  }

  // Kidney function.
  if (typeof basis.egfr === 'number') {
    for (const x of active) {
      const rule = RENAL_RULES.find(r => matches(r.match, x) && basis.egfr! < r.below);
      if (rule) {
        flags.push({ id: `renal:${x.id}`, kind: 'renal', severity: rule.severity, lineIds: [x.id], newWithMdt: x.changed,
          message: `${x.label} with eGFR ${basis.egfr}: ${rule.message}` });
        continue;
      }
      const bnf = getDrugById(x.key);
      // The BNF entry's own threshold ("<30 ml/min") when it states one.
      const stated = Number((bnf?.dosage.renalImpairment?.gfrThreshold ?? '').match(/(\d+)/)?.[1]);
      const threshold = Number.isFinite(stated) && stated > 0 ? stated : bnf?.renalRisk === 'avoid' ? 60 : 30;
      if (bnf && basis.egfr < threshold && (bnf.renalRisk === 'avoid' || bnf.renalRisk === 'dose_adjust')) {
        flags.push({ id: `renal:${x.id}`, kind: 'renal', severity: bnf.renalRisk === 'avoid' && basis.egfr < 30 ? 'major' : 'caution', lineIds: [x.id], newWithMdt: x.changed,
          message: `${x.label} with eGFR ${basis.egfr}: ${bnf.dosage.renalImpairment?.adjustment || bnf.renalNotes || 'adjust for kidney function'}.` });
      }
    }
  }

  // Liver function.
  if (basis.hepaticConcern) {
    for (const x of active) {
      const rule = HEPATIC_RULES.find(r => matches(r.match, x));
      if (rule) {
        flags.push({ id: `hepatic:${x.id}`, kind: 'hepatic', severity: rule.severity, lineIds: [x.id], newWithMdt: x.changed,
          message: `${x.label} with ${basis.hepaticConcern}: ${rule.message}` });
        continue;
      }
      const bnf = getDrugById(x.key);
      if (bnf && (bnf.hepaticRisk === 'avoid' || bnf.hepaticRisk === 'dose_adjust' || bnf.hepaticRisk === 'caution')) {
        flags.push({ id: `hepatic:${x.id}`, kind: 'hepatic', severity: bnf.hepaticRisk === 'avoid' ? 'major' : 'caution', lineIds: [x.id], newWithMdt: x.changed,
          message: `${x.label} with ${basis.hepaticConcern}: ${bnf.dosage.hepaticImpairment?.adjustment || bnf.hepaticNotes || 'adjust for liver function'}.` });
      }
    }
  }

  // Children: weight-based doses, never above the adult dose.
  if (typeof basis.ageYears === 'number' && basis.ageYears < ADULT_FROM_YEARS) {
    if (!basis.weightKg) {
      if (active.length) flags.push({ id: 'child_dose:no_weight', kind: 'child_dose', severity: 'caution', lineIds: ids(active.filter(x => CHILD_DOSES[x.key])),
        message: `Child (${basis.ageYears} years) with no weight recorded: the weight-based dose check could not be done.`, action: 'Weigh the child and record it before approving.' });
    } else {
      for (const x of active) {
        const table = CHILD_DOSES[x.key];
        const p = parseDose(x.dose);
        const mg = p.mg ?? (p.mgPerKg != null ? p.mgPerKg * basis.weightKg : undefined);
        if (!table || mg == null) continue;
        const wd = weightDose({ perKg: table.perKg, weightKg: basis.weightKg, maxDose: table.maxDose, adultDose: table.adultDose });
        const shown = p.mgPerKg != null ? `${x.dose} (= ${Math.round(mg * 10) / 10} mg)` : x.dose;
        if (mg > table.adultDose + 1e-6) {
          flags.push({ id: `child_dose:${x.id}`, kind: 'child_dose', severity: 'contraindicated', lineIds: [x.id], newWithMdt: x.changed,
            message: `${x.label} ${shown} is above the adult dose (${table.adultDose} mg). A child never gets more than the adult dose.`, action: `Use ${wd.low === wd.high ? wd.low : `${wd.low}–${wd.high}`} mg (${wd.basis}).` });
        } else if (mg > wd.high * 1.1) {
          flags.push({ id: `child_dose:${x.id}`, kind: 'child_dose', severity: 'major', lineIds: [x.id], newWithMdt: x.changed,
            message: `${x.label} ${shown} is above the weight-based dose for ${basis.weightKg} kg.`, action: `Usual dose ${wd.low === wd.high ? wd.low : `${wd.low}–${wd.high}`} mg (${wd.basis}).` });
        }
      }
    }
  }

  // Glucose monitoring when diabetes treatment or a systemic steroid changes.
  const glucose = active.filter(x => x.changed && x.classes.some(c => c === 'insulin' || c === 'sulfonylurea' || c === 'metformin' || c === 'corticosteroid'));
  const stoppedGlucose = lines.filter(l => l.action === 'stop' && resolveDrug(l.drug).classes.some(c => c === 'insulin' || c === 'sulfonylurea' || c === 'metformin'));
  if (glucose.length || stoppedGlucose.length) {
    flags.push({ id: 'glucose:monitor', kind: 'glucose', severity: 'info', lineIds: [...ids(glucose), ...stoppedGlucose.map(l => l.id)], newWithMdt: true,
      message: `Diabetes treatment or a steroid changes (${[...glucose.map(x => x.label), ...stoppedGlucose.map(l => l.drug)].join(', ')}).`, action: 'Check capillary glucose before meals and at bedtime for the next 48 hours.' });
  }

  return sortFlags(flags);
}

// ── The doctor's decisions → the final list ────────────────────────────────

/** Lines that need a decision before approval (continue lines are accepted unless changed). */
export const needsDecision = (l: ProposedLine) => l.action !== 'continue';

export function decisionFor(approvals: LineApproval[] | undefined, lineId: string): LineApproval | undefined {
  return approvals?.find(a => a.lineId === lineId);
}

/**
 * The final medicine list from the proposal and the doctor's decisions.
 * Rejecting a proposed change keeps the medicine as it is now; rejecting a new
 * start leaves it out; an edit replaces the proposal's values (and may change
 * the action).
 */
export function finalLines(lines: ProposedLine[], approvals: LineApproval[] = []): FinalMedLine[] {
  const out: FinalMedLine[] = [];
  for (const l of lines) {
    const a = decisionFor(approvals, l.id);
    const origin: FinalMedLine['origin'] = l.mdtLineId ? (l.sources.length ? 'both' : 'mdt') : 'current';
    if (a?.decision === 'rejected') {
      if (l.action === 'start') continue;
      const keep = l.before ?? values(l);
      out.push({ lineId: l.id, action: 'continue', ...keep, before: l.before, edited: false, origin });
      continue;
    }
    if (a?.decision === 'edited' && a.edited) {
      const v: MedLineValues = { ...values(l), ...Object.fromEntries(Object.entries(a.edited).filter(([k]) => k !== 'action')) } as MedLineValues;
      let action = a.edited.action ?? l.action;
      // An edited "continue" that now differs from before is a change.
      if (action === 'continue' && l.before && differences(l.before, v).length) action = 'change';
      if (action === 'start' && l.before) action = 'change';
      out.push({ lineId: l.id, action, ...v, before: l.before, edited: true, origin });
      continue;
    }
    out.push({ lineId: l.id, action: l.action, ...values(l), before: l.before, edited: false, origin });
  }
  return out;
}

/** Why the list cannot be approved yet (empty = it can). */
export function approvalProblems(lines: ProposedLine[], approvals: LineApproval[] = []): string[] {
  const problems: string[] = [];
  for (const l of lines) if (needsDecision(l) && !decisionFor(approvals, l.id)) problems.push(`Decide on ${l.action} ${l.drug}`);
  for (const f of finalLines(lines, approvals)) {
    if (f.action === 'stop') continue;
    const missing = (['dose', 'route', 'frequency'] as const).filter(k => !(f[k] || '').trim());
    if (missing.length) problems.push(`${f.drug}: give the ${missing.join(', ')}`);
  }
  return problems;
}
