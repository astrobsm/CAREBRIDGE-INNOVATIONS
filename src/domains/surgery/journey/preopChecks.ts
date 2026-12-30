/**
 * Pre-op readiness card (owner 30 Dec 2026): one ready / not-ready answer per
 * booked operation from the patient's latest results and safety records.
 *
 * It sits BESIDE the surgical readiness model (readiness.ts), not inside it:
 * readiness.ts "missing" items block Start Surgery, and the owner asked for
 * these checks to flag only and never block. Pure: preopChecksData.ts loads
 * the records.
 *
 * Reuses, rather than repeats:
 *   - the results series and its "usable value" test (results/series.ts,
 *     results/labTrends usablePoints): bounds and impossible values never count;
 *   - the owner's transfusion threshold (labReview transfusionThreshold: 8 g/dL
 *     with surgery, 9 if actively bleeding);
 *   - the app's one eGFR (renal/egfr estimateEgfr) when the lab gave none;
 *   - the fitness record and its doctor sign-off (surgery/fitness/record.ts);
 *   - the consent item of the readiness model (consentItem);
 *   - the medicine lines (medications/lines.ts) and drug classes (safety screen);
 *   - repeat tests still waiting (results/repeatRequests pendingRepeats).
 *
 * Result age (owner): within 7 days for major, intermediate or emergency
 * surgery, or for any patient not recorded as well; within 30 days for a
 * minor elective operation in a well patient (ASA 1–2). HbA1c: 90 days.
 * A missing or too-old result is "not done", never read as normal. Children:
 * no doses are given anywhere on the card.
 *
 * DRAFT until the owner confirms the rules and wording (PREOP_CHECKS_CONFIRMED).
 */
import type { BloodTransfusion, CalculatorResult, Investigation, InvestigationRequestBundle, Patient, Prescription, ScannedDocument, Surgery, TransfusionOrder } from '../../../types';
import { ANALYTE_BY_KEY, refFor } from '../../clinician-assistant/services/engine/referenceRanges';
import { childHbLimit } from '../../clinical/clerkingPlan/ownerDecisions';
import { estimateEgfr } from '../../renal/egfr';
import { allSeries, buildSeries, type Series, type SeriesPoint } from '../../results/series';
import { gasInvestigations, transfusionThreshold } from '../../results/labReview';
import { usablePoints } from '../../results/labTrends';
import { pendingRepeats, pendingText, type PendingRepeat } from '../../results/repeatRequests';
import { patientLines, type RxLine } from '../../medications/lines';
import { resolveSafetyDrug } from '../../medications/safety/drugRules';
import { fitnessSignKey, readFitnessPayload, FITNESS_CALCULATOR_TYPE } from '../fitness/record';
import { VERDICT_LABEL } from '../fitness/types';
import { signOffValid } from '../../../utils/clinicianSignOff';
import { consentItem } from './readiness';

/** Not yet confirmed by the owner: the card shows a "Draft rules" badge. */
export const PREOP_CHECKS_CONFIRMED = false;

export const PREOP_CHECK_RULES = {
  /** Results must be this recent for major, intermediate or emergency surgery (days). */
  recentDaysMajor: 7,
  /** …or this recent for a minor elective operation in a well patient (ASA 1–2). */
  recentDaysMinorWell: 30,
  /** HbA1c covers about three months. */
  hba1cDays: 90,
  /** INR above this: not ready. */
  inrMax: 1.5,
  /** Potassium outside this range: not ready. */
  kLow: 3.0,
  kHigh: 5.5,
  /** HbA1c above this (%): optimise before ELECTIVE surgery (the clerking threshold). */
  hba1cMax: 8.5,
  /** Glucose (mmol/L): below = not ready; above = to check. */
  glucoseLow: 4.0,
  glucoseHigh: 11.0,
  /** eGFR (mL/min/1.73m²): below = to check (medicines, contrast, fluids); below the second = not ready. */
  egfrCheckBelow: 30,
  egfrStopBelow: 15,
  /** Blood bookings count from this many days before the operation. */
  bloodBookingDays: 14,
  /** A fitness assessment not tied to the operation counts if this recent (days). */
  fitnessDays: 30,
} as const;

export type PreopCheckId =
  | 'hb' | 'k' | 'egfr' | 'inr' | 'glucose' | 'hba1c'
  | 'fitness' | 'consent' | 'fasting' | 'blood' | 'medicines' | 'repeats';

/** ok = fine; check = amber, to look at; stop = red, not ready; not_done = missing; na = not needed for this case. */
export type PreopCheckStatus = 'ok' | 'check' | 'stop' | 'not_done' | 'na';

export interface PreopCheck {
  id: PreopCheckId;
  label: string;
  status: PreopCheckStatus;
  detail: string;
}

export interface PreopChecks {
  surgeryId: string;
  /** Ready = nothing red and nothing missing (amber items are shown, not counted). */
  ready: boolean;
  checks: PreopCheck[];
  /** Labels of the red and missing items. */
  toSort: string[];
  /** Days a result may be old for this case, and why. */
  window: { days: number; why: string };
  draft: boolean;
}

export interface PreopChecksInput {
  surgery: Surgery;
  patient?: Pick<Patient, 'dateOfBirth' | 'gender' | 'chronicConditions'> | null;
  investigations: Investigation[];
  prescriptions?: Prescription[];
  /** calculatorResults rows of this patient (the fitness assessments are picked out here). */
  calculatorResults?: CalculatorResult[];
  /** Documents stored against the surgery (consent). */
  documents?: ScannedDocument[];
  bloodTransfusions?: BloodTransfusion[];
  transfusionOrders?: TransfusionOrder[];
  requestBundles?: InvestigationRequestBundle[];
  /** Latest height (cm), for a child's eGFR. */
  heightCm?: number | null;
  /** Recorded active bleeding (raises the Hb threshold to 9). */
  activeBleeding?: boolean | null;
  now?: Date;
}

const D = 86_400_000;
const R = PREOP_CHECK_RULES;
const ms = (v: unknown) => { const t = v instanceof Date ? v.getTime() : new Date(String(v)).getTime(); return Number.isFinite(t) ? t : NaN; };
const dateText = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const rnd = (n: number, dp = 1) => { const f = 10 ** dp; return Math.round(n * f) / f; };
const ageYearsOf = (dob: unknown, now: number): number | null => {
  const t = ms(dob);
  if (!Number.isFinite(t) || t > now) return null;
  return (now - t) / (365.25 * D);
};

/** The result-age window for this case, and the reason in words. */
export function resultWindow(surgery: Pick<Surgery, 'type' | 'category' | 'preOperativeAssessment'>): { days: number; why: string } {
  const asa = surgery.preOperativeAssessment?.asaScore;
  if (surgery.type === 'emergency') return { days: R.recentDaysMajor, why: 'emergency operation' };
  if (surgery.category !== 'minor') return { days: R.recentDaysMajor, why: `${(surgery.category || 'major').replace('_', ' ')} operation` };
  if (typeof asa !== 'number') return { days: R.recentDaysMajor, why: 'minor operation, ASA not recorded (treated as not well)' };
  if (asa <= 2) return { days: R.recentDaysMinorWell, why: `minor elective operation, ASA ${asa}` };
  return { days: R.recentDaysMajor, why: `minor operation, ASA ${asa}` };
}

const DIABETES_RE = /diabet|\bdm\b|t1dm|t2dm|iddm|niddm/i;
const LIVER_RE = /cirrho|liver disease|hepatic|hepatitis/i;

const STOP_GUIDE: Array<{ test: (classes: string[], key: string) => boolean; name: string; days: (egfr: number | null, key: string) => number; how: string }> = [
  { test: c => c.includes('vka'), name: 'warfarin', days: () => 5, how: 'stop 5 days before; INR the day before; bridging as the surgeon decides' },
  { test: (_c, k) => k === 'clopidogrel' || k === 'prasugrel', name: 'antiplatelet', days: () => 7, how: 'stop 7 days before unless the cardiologist or surgeon says to continue' },
  { test: (_c, k) => k === 'ticagrelor', name: 'antiplatelet', days: () => 5, how: 'stop 5 days before unless the cardiologist or surgeon says to continue' },
  { test: (_c, k) => k === 'dabigatran', name: 'anticoagulant', days: e => (e != null && e < 50 ? 4 : 2), how: 'stop 2 days before (4 days if eGFR below 50)' },
  { test: c => c.includes('doac'), name: 'anticoagulant', days: e => (e != null && e < 50 ? 3 : 2), how: 'stop 2 days before (3 days if eGFR below 50)' },
  { test: c => c.includes('lmwh'), name: 'heparin', days: () => 1, how: 'last dose the day before (24 hours for a treatment dose, 12 hours for a preventive dose)' },
  { test: (c, k) => k === 'heparin' && c.includes('anticoagulant'), name: 'heparin', days: () => 0, how: 'an infusion stops 4–6 hours before' },
  { test: c => c.includes('antiplatelet'), name: 'aspirin', days: () => -1, how: 'usually continued: decide with the surgeon' },
  { test: c => c.includes('metformin'), name: 'metformin', days: () => 0, how: 'omit on the day of the operation' },
];

function latest(s: Series | undefined, since: number, exclude?: Set<string>): SeriesPoint | undefined {
  const pts = usablePoints(s, exclude);
  const inWindow = pts.filter(p => p.t >= since);
  return inWindow[inWindow.length - 1];
}

function lastEver(s: Series | undefined, exclude?: Set<string>): SeriesPoint | undefined {
  const pts = usablePoints(s, exclude);
  return pts[pts.length - 1];
}

/** "Not done" text: none on record, or the last one is too old. */
function notDone(label: string, s: Series | undefined, days: number, now: number, exclude?: Set<string>): string {
  const last = lastEver(s, exclude);
  if (!last) return `No ${label} on record: request it before theatre.`;
  const age = Math.floor((now - last.t) / D);
  return `Last ${label} ${rnd(last.value, 1)} on ${dateText(last.t)} (${age} days ago), older than ${days} days: repeat it before theatre.`;
}

export function preopChecks(input: PreopChecksInput): PreopChecks {
  const { surgery } = input;
  const now = (input.now ?? new Date()).getTime();
  const window = resultWindow(surgery);
  const since = now - window.days * D;
  const sex = input.patient?.gender === 'male' || input.patient?.gender === 'female' ? input.patient.gender : undefined;
  const age = ageYearsOf(input.patient?.dateOfBirth, now);
  const child = age == null || age < 18;
  const conditions = (input.patient?.chronicConditions ?? []).join(' ');
  const series = allSeries(buildSeries(input.investigations ?? [], { sex }));
  const by = (key: string) => series.find(s => s.key === key);
  const gas = gasInvestigations(series);
  const checks: PreopCheck[] = [];
  const add = (c: PreopCheck) => checks.push(c);
  const at = (p: SeriesPoint) => dateText(p.t);
  const major = surgery.category === 'major' || surgery.category === 'super_major';

  // ── Medicines (read once: INR and glucose need them) ───────────────────────
  const lines = patientLines(input.prescriptions ?? [], new Date(now)).active;
  const lineDrug = (l: RxLine) => resolveSafetyDrug(l.med.genericName || l.med.name);
  const onClass = (classes: string[]) => lines.filter(l => lineDrug(l).classes.some(c => classes.includes(c)));
  const onAnticoagulant = onClass(['vka', 'doac', 'lmwh', 'anticoagulant']).length > 0;
  const onDiabetesDrug = onClass(['insulin', 'sulfonylurea', 'metformin']).length > 0;

  // ── Hb ─────────────────────────────────────────────────────────────────────
  {
    const s = by('hb');
    const p = latest(s, since);
    if (!p) add({ id: 'hb', label: 'Haemoglobin', status: 'not_done', detail: notDone('Hb', s, window.days, now) });
    else {
      const threshold = transfusionThreshold({ transfusionRisk: true, activeBleeding: input.activeBleeding ?? null });
      const def = ANALYTE_BY_KEY.hb;
      const low = child && age != null
        ? childHbLimit(Math.floor(age * 12), sex ?? null).belowGdl
        : (s?.range?.low ?? (def ? refFor(def, sex ?? 'unspecified')?.low : undefined) ?? null);
      if (p.value < threshold) {
        add({ id: 'hb', label: 'Haemoglobin', status: 'stop', detail: `Hb ${rnd(p.value)} g/dL on ${at(p)}: below ${threshold} g/dL, the transfusion level with surgery. Correct it and book blood before theatre${child ? '; any transfusion by weight with the paediatric team (BNF for Children)' : ''}.` });
      } else if (low != null && p.value < low) {
        add({ id: 'hb', label: 'Haemoglobin', status: 'check', detail: `Hb ${rnd(p.value)} g/dL on ${at(p)}: low (below ${low}) but above the transfusion level. Look for the cause; book blood for a major operation.` });
      } else {
        add({ id: 'hb', label: 'Haemoglobin', status: 'ok', detail: `Hb ${rnd(p.value)} g/dL on ${at(p)}.` });
      }
    }
  }

  // ── Potassium (the lab's first; a blood gas only when there is no other) ────
  {
    const s = by('k');
    const lab = latest(s, since, gas);
    const anyK = latest(s, since);
    const p = lab ?? anyK;
    const note = !lab && anyK ? ' (blood gas)' : '';
    if (!p) add({ id: 'k', label: 'Potassium', status: 'not_done', detail: notDone('potassium', s, window.days, now) });
    else if (p.value < R.kLow || p.value > R.kHigh) {
      add({ id: 'k', label: 'Potassium', status: 'stop', detail: `K ${rnd(p.value)} mmol/L${note} on ${at(p)}: outside ${R.kLow}–${R.kHigh}. Correct it (see the results review) and repeat before theatre.` });
    } else add({ id: 'k', label: 'Potassium', status: 'ok', detail: `K ${rnd(p.value)} mmol/L${note} on ${at(p)}.` });
  }

  // ── Kidney: the lab's eGFR when newest, else calculated from creatinine ─────
  let egfrValue: number | null = null;
  {
    const eLab = latest(by('egfr'), since);
    const cr = latest(by('creatinine'), since);
    if (eLab && (!cr || eLab.t >= cr.t)) egfrValue = eLab.value;
    else if (cr) {
      const e = estimateEgfr({ creatinine: cr.value, creatinineUnit: 'umol/L', ageYears: age, sex: input.patient?.gender, heightCm: input.heightCm ?? null });
      if (e.value != null && Number.isFinite(e.value)) egfrValue = Math.round(e.value);
      else {
        const missing = e.missing.filter(m => m !== 'creatinine');
        add({ id: 'egfr', label: 'Kidney function (eGFR)', status: 'check', detail: `Creatinine ${rnd(cr.value, 0)} µmol/L on ${at(cr)}; eGFR not worked out (${missing.join(', ') || 'details'} not recorded). Read the creatinine against the normal range.` });
      }
    }
    const t = eLab && (!cr || eLab.t >= cr.t) ? eLab.t : cr?.t;
    if (egfrValue != null && t != null) {
      const src = eLab && (!cr || eLab.t >= cr.t) ? 'reported' : 'calculated from creatinine';
      if (egfrValue < R.egfrStopBelow) add({ id: 'egfr', label: 'Kidney function (eGFR)', status: 'stop', detail: `eGFR ${egfrValue} (${src}) on ${dateText(t)}: kidney failure range. Discuss with the renal team and anaesthetist before theatre.` });
      else if (egfrValue < R.egfrCheckBelow) add({ id: 'egfr', label: 'Kidney function (eGFR)', status: 'check', detail: `eGFR ${egfrValue} (${src}) on ${dateText(t)}: review kidney-cleared medicines, contrast and fluids.` });
      else add({ id: 'egfr', label: 'Kidney function (eGFR)', status: 'ok', detail: `eGFR ${egfrValue} (${src}) on ${dateText(t)}.` });
    } else if (!checks.some(c => c.id === 'egfr')) {
      add({ id: 'egfr', label: 'Kidney function (eGFR)', status: 'not_done', detail: notDone('creatinine', by('creatinine'), window.days, now) });
    }
  }

  // ── INR: needed for major or emergency surgery, an anticoagulant or liver disease ──
  {
    const s = by('inr');
    const p = latest(s, since);
    const needed = major || surgery.type === 'emergency' || onAnticoagulant || LIVER_RE.test(conditions);
    if (!p) {
      add(needed
        ? { id: 'inr', label: 'INR (clotting)', status: 'not_done', detail: notDone('INR', s, window.days, now) }
        : { id: 'inr', label: 'INR (clotting)', status: 'na', detail: 'Not needed: minor or intermediate elective operation, no anticoagulant, no liver disease recorded.' });
    } else if (p.value > R.inrMax) {
      add({ id: 'inr', label: 'INR (clotting)', status: 'stop', detail: `INR ${rnd(p.value)} on ${at(p)}: above ${R.inrMax}. Find the cause and correct it (see the clotting review); repeat before theatre.` });
    } else add({ id: 'inr', label: 'INR (clotting)', status: 'ok', detail: `INR ${rnd(p.value)} on ${at(p)}.` });
  }

  // ── Glucose and HbA1c (diabetes recorded, on a diabetes medicine, or a value on record) ──
  const diabetic = DIABETES_RE.test(conditions) || onDiabetesDrug;
  {
    const s = by('glucose');
    const p = latest(s, since);
    if (!p) {
      add(diabetic
        ? { id: 'glucose', label: 'Blood glucose', status: 'not_done', detail: notDone('glucose', s, window.days, now) }
        : { id: 'glucose', label: 'Blood glucose', status: 'na', detail: 'Not needed: no diabetes or diabetes medicine recorded.' });
    } else if (p.value < R.glucoseLow) {
      add({ id: 'glucose', label: 'Blood glucose', status: 'stop', detail: `Glucose ${rnd(p.value)} mmol/L on ${at(p)}: low. Treat it and find the cause before theatre.` });
    } else if (p.value > R.glucoseHigh) {
      add({ id: 'glucose', label: 'Blood glucose', status: 'check', detail: `Glucose ${rnd(p.value)} mmol/L on ${at(p)}: high. Plan glucose control for the operation day (target 6–10).` });
    } else add({ id: 'glucose', label: 'Blood glucose', status: 'ok', detail: `Glucose ${rnd(p.value)} mmol/L on ${at(p)}.` });
  }
  {
    const s = by('hba1c');
    const p = latest(s, now - R.hba1cDays * D);
    const elective = surgery.type !== 'emergency';
    if (!diabetic && !p) add({ id: 'hba1c', label: 'HbA1c', status: 'na', detail: 'Not needed: no diabetes recorded.' });
    else if (!elective && !p) add({ id: 'hba1c', label: 'HbA1c', status: 'na', detail: 'Not needed before an emergency operation.' });
    else if (!p) add({ id: 'hba1c', label: 'HbA1c', status: 'not_done', detail: notDone('HbA1c', s, R.hba1cDays, now) });
    else if (p.value > R.hba1cMax && elective) {
      add({ id: 'hba1c', label: 'HbA1c', status: 'stop', detail: `HbA1c ${rnd(p.value)}% on ${at(p)}: above ${R.hba1cMax}%. Optimise diabetes control before this elective operation.` });
    } else if (p.value > R.hba1cMax) {
      add({ id: 'hba1c', label: 'HbA1c', status: 'check', detail: `HbA1c ${rnd(p.value)}% on ${at(p)}: above ${R.hba1cMax}%; tight glucose control around the operation.` });
    } else add({ id: 'hba1c', label: 'HbA1c', status: 'ok', detail: `HbA1c ${rnd(p.value)}% on ${at(p)}.` });
  }

  // ── Fitness assessment and its doctor approval ─────────────────────────────
  {
    const rows = (input.calculatorResults ?? []).filter(r => r.calculatorType === FITNESS_CALCULATOR_TYPE && r.patientId === surgery.patientId);
    const mine = rows.filter(r => r.surgeryId === surgery.id);
    const recent = rows.filter(r => !r.surgeryId && now - ms(r.calculatedAt) <= R.fitnessDays * D);
    const pick = [...(mine.length ? mine : recent)].sort((a, b) => ms(b.calculatedAt) - ms(a.calculatedAt))[0];
    const payload = readFitnessPayload(pick);
    if (!pick || !payload) add({ id: 'fitness', label: 'Surgical fitness approval', status: 'not_done', detail: 'No surgical fitness assessment for this operation.' });
    else {
      const verdict = payload.summary.verdict;
      const signed = [true, false].some(h => signOffValid(payload.signOff, fitnessSignKey(verdict, payload.note, h)));
      const v = VERDICT_LABEL[verdict];
      if (verdict === 'optimise' || verdict === 'postpone') add({ id: 'fitness', label: 'Surgical fitness approval', status: 'stop', detail: `Fitness: ${v}${signed ? '' : ' (not yet approved by a doctor)'}.` });
      else if (!signed) add({ id: 'fitness', label: 'Surgical fitness approval', status: 'check', detail: `Fitness: ${v}, not yet approved by a doctor.` });
      else add({ id: 'fitness', label: 'Surgical fitness approval', status: verdict === 'proceed_with_precautions' ? 'check' : 'ok', detail: `Fitness: ${v}, approved by ${payload.signOff!.byName}.` });
    }
  }

  // ── Consent (the readiness model's own consent item) ───────────────────────
  {
    const c = consentItem(surgery, input.documents ?? []);
    add({ id: 'consent', label: 'Signed consent', status: c.status === 'done' ? 'ok' : 'not_done', detail: c.detail ?? (c.status === 'done' ? 'Signed.' : 'Not signed.') });
  }

  // ── Fasting instructions given ─────────────────────────────────────────────
  {
    const pkg = surgery.preopPackage;
    const fastingAccepted = pkg?.sections?.find(s => s.id === 'fasting')?.accepted;
    const packSent = (surgery.patientPack?.log ?? []).filter(l => l.contents.some(c => /fasting/i.test(c)));
    const lastSent = packSent.sort((a, b) => ms(b.at) - ms(a.at))[0];
    if (lastSent) add({ id: 'fasting', label: 'Fasting instructions', status: 'ok', detail: `Given in the patient pack on ${dateText(ms(lastSent.at))} (${lastSent.via === 'whatsapp' ? 'WhatsApp' : 'download'}).` });
    else if (fastingAccepted || surgery.patientPack?.fastingText || surgery.preOperativeAssessment?.npoStatus) add({ id: 'fasting', label: 'Fasting instructions', status: 'check', detail: surgery.preOperativeAssessment?.npoStatus && !fastingAccepted && !surgery.patientPack?.fastingText ? 'Nil by mouth ticked at booking, but no fasting instructions recorded as given: send or print the patient pack.' : 'Written, but not recorded as given to the patient: send or print the patient pack.' });
    else add({ id: 'fasting', label: 'Fasting instructions', status: 'not_done', detail: 'No fasting instructions recorded: add them in the pre-op package and give them to the patient.' });
  }

  // ── Blood booked (major surgery, or Hb below the transfusion level) ─────────
  {
    const hbStop = checks.find(c => c.id === 'hb')?.status === 'stop';
    const needed = major || hbStop;
    const opAt = ms(surgery.scheduledDate);
    const from = (Number.isFinite(opAt) ? opAt : now) - R.bloodBookingDays * D;
    const tx = (input.bloodTransfusions ?? []).filter(b => b.status !== 'cancelled'
      && (b.surgeryId === surgery.id || (b.patientId === surgery.patientId && !b.surgeryId && ms(b.requestDate) >= from)));
    const orders = (input.transfusionOrders ?? []).filter(o => o.patientId === surgery.patientId && ms(o.orderDate) >= from
      && !/cancel/i.test(String((o as { status?: string }).status ?? '')));
    const ready = tx.find(b => b.status === 'crossmatched' || b.status === 'ready' || b.crossmatchResult === 'compatible');
    if (!needed && !tx.length && !orders.length) add({ id: 'blood', label: 'Blood booked', status: 'na', detail: 'Not needed: not a major operation and Hb above the transfusion level.' });
    else if (ready) add({ id: 'blood', label: 'Blood booked', status: 'ok', detail: `Cross-matched${ready.crossmatchDate ? ` on ${dateText(ms(ready.crossmatchDate))}` : ''}.` });
    else if (tx.length || orders.length) add({ id: 'blood', label: 'Blood booked', status: 'check', detail: 'Requested, not yet cross-matched: chase the blood bank.' });
    else if (surgery.preOperativeAssessment?.bloodTyped) add({ id: 'blood', label: 'Blood booked', status: 'check', detail: 'Blood typed ticked at booking, but no blood request or cross-match on record.' });
    else add({ id: 'blood', label: 'Blood booked', status: 'not_done', detail: `No blood request for this ${hbStop ? 'patient (Hb below the transfusion level)' : 'major operation'}: group and cross-match.` });
  }

  // ── Anticoagulants, antiplatelets and metformin: stopped in time? ───────────
  {
    const opAt = ms(surgery.scheduledDate);
    const notes: string[] = [];
    let worst: PreopCheckStatus = 'ok';
    for (const l of lines) {
      const d = lineDrug(l);
      const g = STOP_GUIDE.find(x => x.test(d.classes as string[], d.key));
      if (!g) continue;
      const name = d.label || l.med.name;
      if (l.held) { notes.push(`${name}: withheld.`); continue; }
      const days = g.days(egfrValue, d.key);
      if (days < 0) { notes.push(`${name}: ${g.how}.`); if (worst === 'ok') worst = 'check'; continue; }
      const stopBy = Number.isFinite(opAt) ? opAt - days * D : NaN;
      const due = Number.isFinite(stopBy) && now >= stopBy - D;
      notes.push(`${name}: still active; ${g.how}${Number.isFinite(stopBy) && days > 0 ? ` (by ${dateText(stopBy)})` : ''}.`);
      if (due) worst = 'check';
    }
    if (!notes.length) add({ id: 'medicines', label: 'Blood thinners and metformin', status: 'ok', detail: 'None on the current medicines.' });
    else add({ id: 'medicines', label: 'Blood thinners and metformin', status: worst, detail: notes.join(' ') });
  }

  // ── Repeat tests still waiting ─────────────────────────────────────────────
  {
    const waiting: PendingRepeat[] = pendingRepeats((input.requestBundles ?? []).filter(b => b.patientId === surgery.patientId), input.investigations ?? [], new Date(now));
    if (!waiting.length) add({ id: 'repeats', label: 'Repeat tests waiting', status: 'ok', detail: 'None waiting.' });
    else add({
      id: 'repeats', label: 'Repeat tests waiting', status: waiting.some(w => w.overdue) ? 'stop' : 'check',
      detail: waiting.map(w => pendingText(w, new Date(now))).join('; ') + '.',
    });
  }

  const toSort = checks.filter(c => c.status === 'stop' || c.status === 'not_done').map(c => c.label);
  return { surgeryId: surgery.id, ready: toSort.length === 0, checks, toSort, window, draft: !PREOP_CHECKS_CONFIRMED };
}

/** Booked and still to happen (or today): the operations the card is for. */
export function isUpcoming(s: Pick<Surgery, 'status' | 'scheduledDate'>, now: Date = new Date()): boolean {
  if (['completed', 'cancelled', 'in-progress', 'postponed'].includes(s.status)) return false;
  const t = ms(s.scheduledDate);
  return !Number.isFinite(t) || t >= now.getTime() - D;
}
