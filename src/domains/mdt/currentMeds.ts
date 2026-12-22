/**
 * The patient's CURRENT medicines, from every place the app records them, and
 * the facts the safety checks need (allergies, weight, age, kidney and liver
 * function). Pure: the service reads the tables and passes the rows in.
 *
 * Sources, most authoritative first:
 *   prescription   prescriptions not cancelled, not superseded, and still
 *                  running (prescribed date + written duration; when the
 *                  duration cannot be read, prescribed in the last 30 days)
 *   chart          the latest medication chart (MAR) of the last 2 days, rows
 *                  without an end date in the past
 *   clerking_plan  medicine lines of a clerking plan approved in the last 30 days
 *   drug_history   the newest clerking's drug history (what the patient takes)
 *   comorbidity    medicines listed against a managed comorbidity
 *
 * The same medicine found in several places is ONE current medicine with
 * every source listed; where the places disagree on the dose or frequency the
 * difference is kept (conflicts) so the doctor sees it.
 */
import type { ClinicalEncounter, Investigation, Patient, Prescription, VitalSigns } from '../../types';
import type { DailyMedicationChart } from '../medication-chart/types';
import type { ClerkingPlanRecord } from '../clinical/clerkingPlan/records';
import type { ClerkingData } from '../clinical/clerking/types';
import type { AdverseEvent } from '../riskScores/records';
import { ITEM_BY_ID, type PrescribingSafetyProfile, type SafetyItemId } from '../medications/safety/safetyItems';
import { resolveDrug } from './drugLexicon';
import { durationDays, sameDose, sameFrequency } from './medParse';
import { MED_SOURCE_LABEL, type Harmonisation, type MedLineValues, type MedSource, type MedSourceKind } from './records';

export const CURRENT_WINDOW_DAYS = 30;
export const CHART_WINDOW_DAYS = 2;
const DAY = 86_400_000;

/** A prescription row (supersededAt / supersededBy: replaced by a harmonised prescription; cloud columns superseded_*). */
export type PrescriptionRow = Prescription;

export interface CurrentMed extends MedLineValues {
  key: string;
  sources: MedSource[];
  /** The same medicine recorded differently elsewhere. */
  conflicts: Array<{ source: MedSource; dose?: string; frequency?: string }>;
}

export interface CurrentMedInput {
  prescriptions?: PrescriptionRow[];
  charts?: DailyMedicationChart[];
  clerkingPlans?: ClerkingPlanRecord[];
  encounters?: ClinicalEncounter[];
  patient?: Pick<Patient, 'comorbidities'> | null;
  now?: Date;
}

const time = (v: unknown) => { const t = v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : NaN; };
const shortDate = (v: unknown) => { const t = time(v); return Number.isFinite(t) ? new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; };
const RANK: Record<MedSourceKind, number> = { prescription: 0, chart: 1, clerking_plan: 2, drug_history: 3, comorbidity: 4 };

const CHART_FREQ: Record<string, string> = {
  stat: 'stat', once_daily: 'once daily', twice_daily: 'twice daily', thrice_daily: 'three times daily', four_times_daily: 'four times daily',
  every_4_hours: 'every 4 hours', every_6_hours: 'every 6 hours', every_8_hours: 'every 8 hours', every_12_hours: 'every 12 hours',
  before_meals: 'before meals', after_meals: 'after meals', at_bedtime: 'at night', as_needed: 'when needed', weekly: 'weekly', other: '',
};

/** A line a doctor withdrew (src/domains/medications/withdrawal.ts): never current. */
/** Withdrawn, or the course marked completed by a doctor: no longer given. */
const withdrawn = (m: { withdrawnAt?: string; completedAt?: string }) => !!m.withdrawnAt || !!m.completedAt;
const lineKey = (rxId: string, id: string | undefined, name: string | undefined) =>
  (id ? `${rxId}|${id}` : `${rxId}|name:${(name || '').trim().toLowerCase().replace(/\s+/g, ' ')}`);

/** Is this prescription still running on `now`? (One whose every line is withdrawn is not.) */
export function prescriptionIsCurrent(p: PrescriptionRow, now: Date): boolean {
  if (p.status === 'cancelled' || p.supersededAt) return false;
  const at = time(p.prescribedAt);
  if (!Number.isFinite(at) || at > now.getTime() + DAY) return false;
  const live = (p.medications ?? []).filter(m => !withdrawn(m));
  if ((p.medications ?? []).length && !live.length) return false;
  const days = Math.max(0, ...live.map(m => durationDays(m.duration) ?? -1));
  if (days > 0) return at + days * DAY >= now.getTime() - DAY / 2;
  return now.getTime() - at <= CURRENT_WINDOW_DAYS * DAY;
}

/**
 * A course carried onto a new prescription must not restart: "5 days" written
 * 3 days ago becomes "2 days (to complete a 5-day course started 9 Nov 2026)".
 * The leading number is what durationDays reads.
 */
export function remainingCourse(duration: string | undefined, prescribedAt: unknown, now: Date): string | undefined {
  const d = durationDays(duration);
  const at = time(prescribedAt);
  if (d == null || !Number.isFinite(at)) return duration || undefined;
  const elapsed = Math.max(0, Math.floor((now.getTime() - at) / DAY));
  if (elapsed === 0) return duration;
  const left = Math.max(1, d - elapsed);
  return `${left} day${left === 1 ? '' : 's'} (to complete a ${d}-day course started ${shortDate(prescribedAt)})`;
}

/** One raw entry before merging. */
interface Raw extends MedLineValues { source: MedSource }

export function gatherCurrentMedications(input: CurrentMedInput): CurrentMed[] {
  const now = input.now ?? new Date();
  const raws: Raw[] = [];

  for (const p of input.prescriptions ?? []) {
    if (!prescriptionIsCurrent(p, now)) continue;
    const source: MedSource = { kind: 'prescription', id: p.id, label: `${MED_SOURCE_LABEL.prescription} ${shortDate(p.prescribedAt)}`.trim() };
    for (const m of p.medications ?? []) {
      if (withdrawn(m)) continue;
      // A medicine with its own duration that has run out is not current even if the prescription has other lines still running.
      const d = durationDays(m.duration);
      if (d != null && time(p.prescribedAt) + d * DAY < now.getTime() - DAY / 2) continue;
      raws.push({ drug: m.name || m.genericName || '', dose: m.dosage, route: m.route, frequency: m.frequency, duration: remainingCourse(m.duration, p.prescribedAt, now), source });
    }
  }

  const charts = (input.charts ?? []).filter(c => now.getTime() - time(c.chartDate) <= CHART_WINDOW_DAYS * DAY && time(c.chartDate) <= now.getTime() + DAY);
  const chart = charts.sort((a, b) => time(b.chartDate) - time(a.chartDate))[0];
  if (chart) {
    const source: MedSource = { kind: 'chart', id: chart.id, label: `${MED_SOURCE_LABEL.chart} ${shortDate(chart.chartDate)}` };
    const rxIds = new Set((input.prescriptions ?? []).filter(p => prescriptionIsCurrent(p, now)).map(p => p.id));
    // Rows of withdrawn lines (the chart may not have been reconciled since the withdrawal).
    const stopped = new Set((input.prescriptions ?? []).flatMap(p => (p.medications ?? []).filter(withdrawn)
      .flatMap(m => [lineKey(p.id, m.id, m.name), lineKey(p.id, undefined, m.name)])));
    for (const m of chart.scheduledMedications ?? []) {
      if (m.endDate && time(m.endDate) < now.getTime()) continue;
      if (stopped.has(lineKey(m.prescriptionId, m.medicationId, m.medicationName))) continue;
      // A row copied from a prescription only restates it; charts made before the chart read the prescribed
      // frequency all say "three times daily", so its frequency is not compared with the prescription's.
      const copied = !!m.prescriptionId && rxIds.has(m.prescriptionId);
      raws.push({ drug: m.medicationName || m.genericName || '', dose: m.dosage, route: m.route, frequency: copied ? undefined : CHART_FREQ[m.frequency] ?? m.frequency, source });
    }
  }

  for (const r of input.clerkingPlans ?? []) {
    const approval = r.approvals?.[r.approvals.length - 1];
    if (!approval || now.getTime() - time(approval.at) > CURRENT_WINDOW_DAYS * DAY) continue;
    const source: MedSource = { kind: 'clerking_plan', id: r.id, label: `${MED_SOURCE_LABEL.clerking_plan} v${approval.version} ${shortDate(approval.at)}` };
    for (const l of approval.lines ?? []) {
      if (l.section !== 'medications' || !l.medication?.drug) continue;
      const m = l.medication;
      raws.push({ drug: m.drug, dose: m.dose, route: m.route, frequency: m.frequency, duration: m.duration, indication: l.why, source });
    }
  }

  // The newest clerking (not entered in error) that documented a drug history.
  const clerked = (input.encounters ?? [])
    .filter(e => e.clerking && e.clerking.status !== 'entered_in_error' && Array.isArray((e.clerking.data as ClerkingData)?.medications) && (e.clerking.data as ClerkingData).medications.length)
    .sort((a, b) => time(b.createdAt) - time(a.createdAt))[0];
  if (clerked) {
    const data = clerked.clerking!.data as ClerkingData;
    if (data.medicationStatus !== 'none') {
      const source: MedSource = { kind: 'drug_history', id: clerked.id, label: `${MED_SOURCE_LABEL.drug_history} ${shortDate(clerked.createdAt)}` };
      for (const m of data.medications) if (m.name?.trim()) raws.push({ drug: m.name, dose: m.dose, route: m.route, frequency: m.frequency, indication: m.indication, source });
    }
  }

  for (const c of input.patient?.comorbidities ?? []) {
    if (!c.currentlyManaged) continue;
    for (const name of c.medications ?? []) {
      if (name?.trim()) raws.push({ drug: name, indication: c.condition, source: { kind: 'comorbidity', label: `${MED_SOURCE_LABEL.comorbidity}: ${c.condition}` } });
    }
  }

  // Merge by drug key; the most authoritative source gives the values.
  raws.sort((a, b) => RANK[a.source.kind] - RANK[b.source.kind]);
  const byKey = new Map<string, CurrentMed>();
  for (const r of raws) {
    if (!r.drug.trim()) continue;
    const { key, label, known } = resolveDrug(r.drug);
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        key, drug: known ? label : r.drug.trim(), dose: r.dose || undefined, route: r.route || undefined, frequency: r.frequency || undefined,
        duration: r.duration || undefined, indication: r.indication || undefined, sources: [r.source], conflicts: [],
      });
      continue;
    }
    if (!prev.sources.some(s => s.kind === r.source.kind && s.id === r.source.id)) prev.sources.push(r.source);
    prev.dose ??= r.dose || undefined;
    prev.route ??= r.route || undefined;
    prev.frequency ??= r.frequency || undefined;
    prev.indication ??= r.indication || undefined;
    if (!sameDose(prev.dose, r.dose) || !sameFrequency(prev.frequency, r.frequency)) {
      prev.conflicts.push({ source: r.source, dose: r.dose, frequency: r.frequency });
    }
  }
  return [...byKey.values()];
}

// ── Facts for the safety checks ────────────────────────────────────────────

const NO_ALLERGY = /^(nil|none|nkda|nka|no known( drug)? allerg(y|ies)|not known|unknown|n\/a|na|-)$/i;

export interface AllergySources {
  patient?: Pick<Patient, 'allergies'> | null;
  admissions?: Array<{ allergies?: string[] }>;
  encounters?: ClinicalEncounter[];
  /**
   * The prescribing safety check (Patient.prescribingSafety): allergy items
   * answered Yes. Passed explicitly, so callers that do not pass it read what
   * they always read.
   */
  prescribingSafety?: Pick<PrescribingSafetyProfile, 'answers'> | null;
  /** Adverse events: confirmed medication reactions not already added to the allergy list. */
  adverseEvents?: Array<Pick<AdverseEvent, 'kind' | 'status' | 'drug' | 'addedToAllergies'>>;
}

/**
 * Allergies from the patient record, the admissions, the clerkings and, when
 * passed, the prescribing safety check and confirmed adverse drug reactions
 * (deduplicated, "NKDA" left out). The one reader of a patient's allergies.
 */
export function allergiesOf(i: AllergySources): string[] {
  const out = new Map<string, string>();
  const add = (s?: string) => { const t = (s || '').trim(); if (t && !NO_ALLERGY.test(t) && !out.has(t.toLowerCase())) out.set(t.toLowerCase(), t); };
  const list = (v: unknown) => (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/[,;]/) : []);
  /** Already listed in other words ("Penicillin" covers "Penicillin allergy"). */
  const mentioned = (word: string) => { const w = word.trim().toLowerCase(); return !!w && [...out.keys()].some(k => k.includes(w)); };
  for (const a of list(i.patient?.allergies)) add(String(a));
  for (const adm of i.admissions ?? []) for (const a of list(adm.allergies)) add(String(a));
  for (const e of i.encounters ?? []) {
    if (!e.clerking || e.clerking.status === 'entered_in_error') continue;
    for (const a of ((e.clerking.data as ClerkingData)?.allergies ?? [])) add(a?.substance);
  }
  for (const [id, a] of Object.entries(i.prescribingSafety?.answers ?? {})) {
    const item = ITEM_BY_ID[id as SafetyItemId];
    if (!item || item.group !== 'allergy' || a?.answer !== 'yes') continue;
    const text = id === 'allergy_other' ? (a.detail || '').trim() || item.alert : item.alert;
    const word = id === 'allergy_other' ? text : item.alert.split(/[\s/]/)[0];
    if (!mentioned(word)) add(text);
  }
  for (const e of i.adverseEvents ?? []) {
    if (e.kind !== 'medication' || e.status !== 'confirmed' || e.addedToAllergies || !e.drug?.trim()) continue;
    if (!mentioned(e.drug)) add(`${e.drug.trim()} (confirmed adverse reaction)`);
  }
  return [...out.values()];
}

const resultsOf = (investigations: Investigation[]) => investigations.flatMap(inv => (inv.results ?? []).map(r => ({
  name: String(r.parameterName || r.parameter || inv.name || ''), value: Number(String(r.value ?? '').replace(/[^0-9.\-]/g, '')),
  unit: r.unit, at: time((r as { resultDate?: unknown }).resultDate ?? inv.completedAt ?? inv.updatedAt ?? inv.createdAt),
}))).filter(r => Number.isFinite(r.value) && String(r.value) !== '');

const latest = <T extends { at: number }>(xs: T[]) => xs.filter(x => Number.isFinite(x.at)).sort((a, b) => b.at - a.at)[0] ?? xs[0];

/** CKD-EPI 2021 (race-free), creatinine in mg/dL. Adults only. */
export function ckdEpi2021(creatinineMgDl: number, ageYears: number, sex: 'male' | 'female'): number {
  const k = sex === 'female' ? 0.7 : 0.9;
  const a = sex === 'female' ? -0.241 : -0.302;
  const r = creatinineMgDl / k;
  const e = 142 * Math.pow(Math.min(r, 1), a) * Math.pow(Math.max(r, 1), -1.2) * Math.pow(0.9938, ageYears) * (sex === 'female' ? 1.012 : 1);
  return Math.round(e);
}

export interface BasisInput {
  patient?: Pick<Patient, 'dateOfBirth' | 'gender' | 'allergies'> | null;
  admissions?: Array<{ allergies?: string[] }>;
  encounters?: ClinicalEncounter[];
  vitals?: Pick<VitalSigns, 'weight' | 'recordedAt'>[];
  investigations?: Investigation[];
  now?: Date;
}

/** Allergies, weight, age, eGFR (reported, or CKD-EPI 2021 from the latest creatinine in adults) and any liver-test concern. */
export function harmonisationBasis(i: BasisInput): Harmonisation['basis'] {
  const now = i.now ?? new Date();
  const dob = i.patient?.dateOfBirth ? new Date(i.patient.dateOfBirth) : null;
  let ageYears: number | undefined;
  if (dob && !Number.isNaN(dob.getTime())) {
    ageYears = now.getFullYear() - dob.getFullYear();
    const m = now.getMonth() - dob.getMonth();
    if (m < 0 || (m === 0 && now.getDate() < dob.getDate())) ageYears--;
  }
  const weights = (i.vitals ?? []).filter(v => typeof v.weight === 'number' && v.weight > 0).map(v => ({ w: v.weight as number, at: time(v.recordedAt) }));
  const latestWeight = latest(weights);
  const weightKg = latestWeight?.w;
  const weightAt = latestWeight && Number.isFinite(latestWeight.at) ? new Date(latestWeight.at).toISOString() : undefined;
  const ageDays = dob && !Number.isNaN(dob.getTime()) ? Math.floor((now.getTime() - dob.getTime()) / 86_400_000) : undefined;

  const results = resultsOf(i.investigations ?? []);
  const egfrRow = latest(results.filter(r => /\begfr\b|glomerular filtration/i.test(r.name)));
  let egfr = egfrRow?.value;
  if (egfr == null) {
    const cr = latest(results.filter(r => /creatinine/i.test(r.name) && !/clearance|urine|ratio/i.test(r.name)));
    if (cr && ageYears != null && ageYears >= 18 && (i.patient?.gender === 'male' || i.patient?.gender === 'female')) {
      // Nigerian laboratories report µmol/L or mg/dL; a value above 20 is µmol/L.
      const mgDl = /mg\/?dl/i.test(cr.unit || '') ? cr.value : /mol/i.test(cr.unit || '') || cr.value > 20 ? cr.value / 88.4 : cr.value;
      if (mgDl > 0) egfr = ckdEpi2021(mgDl, ageYears, i.patient.gender);
    }
  }

  let hepaticConcern: string | undefined;
  const alt = latest(results.filter(r => /\b(alt|sgpt|alanine)\b/i.test(r.name)));
  const ast = latest(results.filter(r => /\b(ast|sgot|aspartate)\b/i.test(r.name)));
  const bili = latest(results.filter(r => /bilirubin/i.test(r.name) && !/direct|conjugated/i.test(r.name)));
  if (alt && alt.value > 120) hepaticConcern = `ALT ${alt.value}`;
  else if (ast && ast.value > 120) hepaticConcern = `AST ${ast.value}`;
  else if (bili && (bili.value > 34 || (/mg/i.test(bili.unit || '') && bili.value > 2))) hepaticConcern = `bilirubin ${bili.value}${bili.unit ? ` ${bili.unit}` : ''}`;

  return {
    allergies: allergiesOf(i),
    ...(weightKg ? { weightKg } : {}),
    ...(weightKg && weightAt ? { weightAt } : {}),
    ...(ageYears != null ? { ageYears } : {}),
    ...(ageDays != null && ageDays >= 0 ? { ageDays } : {}),
    ...(egfr != null && Number.isFinite(egfr) ? { egfr } : {}),
    ...(hepaticConcern ? { hepaticConcern } : {}),
  };
}
