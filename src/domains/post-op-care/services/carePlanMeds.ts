/**
 * The medicines on a post-op care plan. Pure.
 *
 *   scheduleFromSurgeryPrescriptions  the post-op prescriptions written for
 *                                     THIS surgery (surgical workflow step 12
 *                                     saves them with encounterId = surgery id)
 *   scheduleFromCurrentMeds           the patient's other current medicines
 *                                     (mdt loadMedContext), an option
 *   screenSuggestion                  a drug the app would suggest, through the
 *                                     prescribing safety check PLUS every
 *                                     allergy / adverse reaction in the record
 *   carePlanSuggestions               paracetamol, tramadol rescue and (Caprini
 *                                     moderate or higher) enoxaparin, each a
 *                                     suggestion the clinician accepts — or
 *                                     withheld with the reason
 *   painProtocolFrom                  the plan's pain protocol from the lines
 *                                     the clinician kept (no hard-coded drug)
 *
 * Doses come only from the dosing data (src/data/dosing suggestDose); when it
 * has no dose for this patient the dose is left blank for the clinician.
 */
import type { Patient, Prescription } from '../../../types';
import type { CurrentMed } from '../../mdt/currentMeds';
import type { RiskPoint } from '../../riskScores/riskAssessments';
import { bandLabel } from '../../riskScores/scoring';
import { drugRecord, suggestDose, type PatientFacts as DosingFacts } from '../../../data/dosing';
import { effectiveAnswers, resolveSafetyDrug, screenOne } from '../../medications/safety/drugRules';
import { ITEM_BY_ID, patientFacts as safetyFacts } from '../../medications/safety/safetyItems';
import type { PainManagementProtocol, PostOpMedication } from '../types';

const ANALGESIA = 'Analgesia';
const RESCUE = 'Rescue analgesia';
const VTE = 'VTE prophylaxis';

/** Withdrawn, or the course marked completed by a doctor: no longer given. */
const withdrawn = (m: { withdrawnAt?: string; completedAt?: string }) => !!m.withdrawnAt || !!m.completedAt;
const sameDrug = (a: string, b: string) => {
  const x = resolveSafetyDrug(a), y = resolveSafetyDrug(b);
  return x.known && y.known ? x.key === y.key : a.trim().toLowerCase() === b.trim().toLowerCase();
};
export const onSchedule = (lines: Pick<PostOpMedication, 'name'>[], name: string) => lines.some(l => l.name.trim() && sameDrug(l.name, name));

/** The post-op prescriptions written for this surgery (not cancelled, replaced or withdrawn), as schedule lines. */
export function scheduleFromSurgeryPrescriptions(prescriptions: Prescription[] = [], surgeryId: string): PostOpMedication[] {
  const out: PostOpMedication[] = [];
  for (const p of prescriptions) {
    if (p.encounterId !== surgeryId || p.status === 'cancelled' || p.supersededAt) continue;
    for (const m of p.medications ?? []) {
      if (withdrawn(m) || !m.name?.trim() || onSchedule(out, m.name)) continue;
      out.push({
        name: m.name.trim(),
        dosage: m.dosage || '',
        route: String(m.route || ''),
        frequency: m.frequency || '',
        duration: m.duration || '',
        purpose: m.category === 'analgesics' ? ANALGESIA : 'Post-op prescription',
        startDay: 0,
      });
    }
  }
  return out;
}

/** The patient's other current medicines not already on the schedule. */
export function scheduleFromCurrentMeds(current: CurrentMed[] = [], already: Pick<PostOpMedication, 'name'>[] = []): PostOpMedication[] {
  const out: PostOpMedication[] = [];
  for (const c of current) {
    if (!c.drug?.trim() || onSchedule(already, c.drug) || onSchedule(out, c.drug)) continue;
    out.push({ name: c.drug.trim(), dosage: c.dose || '', route: c.route || '', frequency: c.frequency || '', duration: c.duration || '', purpose: c.indication || 'Current medicine', startDay: 0 });
  }
  return out;
}

export interface SuggestionScreen {
  /** Reasons the app will not suggest it (allergy, reaction, contraindication). */
  withheld: string[];
  /** Shown with the suggestion (renal, uncertain answers…). */
  cautions: string[];
}

export interface ScreenSources {
  patient: Partial<Patient> | null | undefined;
  /** Every allergy in the record (patient-record facts.allergies: includes confirmed reactions). */
  allergies?: string[];
  /** Adverse reactions (mdt basis.adverseReactions), reported ones included. */
  reactions?: Array<{ agent: string; drugKey?: string; reported?: boolean }>;
}

/**
 * A drug the app would put forward, against the prescribing safety check and
 * every allergy and reaction on the record. Withheld on any allergy finding
 * (even a cross-reactivity caution), any recorded reaction to the same drug,
 * and any contraindication.
 */
export function screenSuggestion(name: string, route: string, s: ScreenSources): SuggestionScreen {
  const answers = effectiveAnswers(s.patient?.prescribingSafety, s.patient, safetyFacts(s.patient as Patient | undefined));
  const recorded = [...(s.allergies ?? []), ...(s.reactions ?? []).map(r => r.agent)].map(a => (a || '').trim()).filter(Boolean);
  if (recorded.length) {
    const prior = answers.allergy_other?.answer === 'yes' ? answers.allergy_other.detail : '';
    answers.allergy_other = { answer: 'yes', detail: [prior, ...recorded].filter(Boolean).join(', ') };
  }
  const screen = screenOne({ key: 'suggestion', name, route }, answers);
  const withheld: string[] = [];
  const cautions: string[] = [];
  for (const f of screen.findings) {
    const allergy = ITEM_BY_ID[f.itemId]?.group === 'allergy';
    if (f.severity === 'contraindicated' || allergy) withheld.push(f.reason);
    else cautions.push(f.reason);
  }
  for (const r of s.reactions ?? []) {
    if (r.drugKey && r.drugKey === screen.drugKey && !withheld.some(w => w.includes(r.agent))) {
      withheld.push(`${r.reported ? 'Reaction reported (not yet reviewed)' : 'Adverse reaction recorded'} to ${r.agent}.`);
    }
  }
  return { withheld: [...new Set(withheld)], cautions: [...new Set(cautions)] };
}

export type SuggestionRole = 'analgesic' | 'rescue' | 'vte';

export interface CarePlanSuggestion extends SuggestionScreen {
  id: SuggestionRole;
  role: SuggestionRole;
  /** The line the clinician can accept (dose blank when the dosing data has none for this patient). */
  line: PostOpMedication;
  /** How the dose was worked out, or why there is none. */
  basis: string;
  /** Why it is suggested (the Caprini for VTE). */
  why: string;
}

const CANDIDATES: Array<{ role: SuggestionRole; name: string; route: string; purpose: string; why: string }> = [
  { role: 'analgesic', name: 'Paracetamol', route: 'oral', purpose: ANALGESIA, why: 'Regular simple analgesia after surgery.' },
  { role: 'rescue', name: 'Tramadol', route: 'oral', purpose: RESCUE, why: 'Rescue analgesia for breakthrough pain.' },
];

/** Caprini bands that call for a VTE prophylaxis prompt. */
export const VTE_PROMPT_BANDS = new Set(['moderate', 'high', 'very_high']);
export const capriniNeedsVte = (c: Pick<RiskPoint, 'band'> | null | undefined) => !!c && VTE_PROMPT_BANDS.has(String(c.band));

function lineFor(name: string, route: string, purpose: string, dosing: DosingFacts, now: Date): { line: PostOpMedication; basis: string } {
  const rec = drugRecord(name);
  const sug = rec ? suggestDose(rec, route, dosing, { now }) : null;
  const ok = sug?.status === 'ok';
  return {
    line: { name, dosage: ok ? sug!.dose || '' : '', route, frequency: ok ? sug!.frequency || '' : '', duration: ok ? sug!.duration || '' : '', purpose, startDay: 0 },
    basis: sug ? `${sug.basis}${ok ? '' : ' Dose left blank for the prescriber.'}` : 'Not in the dosing list: dose left blank for the prescriber.',
  };
}

/**
 * The suggestions for this patient: never auto-inserted. A drug already on
 * the schedule is not suggested again.
 */
export function carePlanSuggestions(i: ScreenSources & {
  schedule: Pick<PostOpMedication, 'name'>[];
  dosing: DosingFacts;
  caprini: RiskPoint | null | undefined;
  now?: Date;
}): CarePlanSuggestion[] {
  const now = i.now ?? new Date();
  const list = [...CANDIDATES];
  if (capriniNeedsVte(i.caprini)) {
    list.push({ role: 'vte', name: 'Enoxaparin', route: 'subcutaneous', purpose: VTE, why: `Caprini ${i.caprini!.score} (${bandLabel('caprini', i.caprini!.band)} VTE risk) on ${new Date(i.caprini!.at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}.` });
  }
  return list
    .filter(c => !onSchedule(i.schedule, c.name))
    .map(c => {
      const { line, basis } = lineFor(c.name, c.route, c.purpose, i.dosing, now);
      return { id: c.role, role: c.role, line, basis, why: c.why, ...screenSuggestion(c.name, c.route, i) };
    });
}

const PROTOCOL_ROUTES: PainManagementProtocol['route'][] = ['oral', 'iv', 'im', 'subcutaneous', 'pca', 'epidural'];
const ROUTE_ALIAS: Record<string, PainManagementProtocol['route']> = { intravenous: 'iv', intramuscular: 'im', sc: 'subcutaneous', po: 'oral' };
const protocolRoute = (r: string): PainManagementProtocol['route'] => {
  const k = (r || '').trim().toLowerCase();
  return (PROTOCOL_ROUTES as string[]).includes(k) ? (k as PainManagementProtocol['route']) : ROUTE_ALIAS[k] ?? 'oral';
};

/** The pain protocol from the schedule the clinician kept: nothing named when no analgesic is on it. */
export function painProtocolFrom(schedule: PostOpMedication[]): PainManagementProtocol {
  const primary = schedule.find(l => l.purpose === ANALGESIA && l.name.trim());
  const rescue = schedule.find(l => l.purpose === RESCUE && l.name.trim());
  return {
    primaryAnalgesic: primary?.name || '',
    dosage: primary?.dosage || '',
    frequency: primary?.frequency || '',
    route: protocolRoute(primary?.route || 'oral'),
    ...(rescue ? { rescueMedication: rescue.name, rescueDosage: rescue.dosage || '' } : {}),
  };
}
