/**
 * What a Caprini band and a Braden band put in the plan. Pure.
 *
 * VTE PROPHYLAXIS follows the app's existing conventions (procedureReview
 * coreRules.ts vteLines, NICE NG89):
 *   under 16         no routine pharmacological prophylaxis (NICE NG89 is 16+,
 *                    Caprini was derived in adults) — never a dose for a child
 *   Caprini 0        early mobilisation and hydration
 *   Caprini 1–2      mechanical prophylaxis unless contraindicated
 *   Caprini 3+       pharmacological + mechanical, UNLESS a contraindication
 *                    (active bleeding, recent intracranial haemorrhage,
 *                    thrombocytopenia < 50, a bleeding disorder, uncontrolled
 *                    hypertension) → mechanical only, review daily; heparin-
 *                    induced thrombocytopenia / heparin allergy → no heparin of
 *                    any kind, haematology advice; already anticoagulated →
 *                    no extra prophylaxis
 *   Caprini 5+       also: consider extended prophylaxis after major or cancer
 *                    surgery, per local protocol
 * The plan line never prescribes: it says "per local protocol", names the
 * unit's usual agent (enoxaparin, the convention in coreRules and scribePlan)
 * and leaves the dose to the prescriber, adjusted for weight and kidney
 * function. It carries no structured medication, so it can never become a
 * prescription or a MAR row by itself.
 *
 * PRESSURE-INJURY PREVENTION (Braden ≤ 18; NPIAP/EPUAP 2019, the hub's
 * turning schedule): repositioning interval by band, a pressure-redistributing
 * surface, skin inspection, moisture management, nutrition referral, heel
 * offloading and friction reduction where those subscales score low.
 * Repositioning:  mild 2–4 hourly · moderate 2 hourly · high 1–2 hourly · very high hourly.
 */
import type { BradenBand, CapriniBand } from './records';
import { BRADEN_BAND_LABEL, CAPRINI_BAND_LABEL, type BradenScores } from './scoring';

export interface RiskPlanLine {
  id: string;
  section: 'medications' | 'monitoring' | 'nutrition' | 'referrals';
  text: string;
  why: string;
  urgency?: 'urgent' | 'soon' | 'routine';
}

/** Under this age: no routine pharmacological VTE prophylaxis (NICE NG89 covers 16 and over). */
export const VTE_ADULT_FROM_YEARS = 16;
/** Under this age Braden is not validated (Braden Q / Glamorgan instead). */
export const BRADEN_FROM_YEARS = 8;
/** Platelets below this (×10⁹/L): pharmacological prophylaxis contraindicated (coreRules uses the same 50). */
export const PLATELET_FLOOR = 50;

export interface VteContraindications {
  activeBleeding?: boolean;
  /** Intracranial haemorrhage in the last few weeks. */
  intracranialBleed?: boolean;
  /** Platelets under 50 ×10⁹/L (ticked, or from the latest count). */
  thrombocytopenia?: boolean;
  bleedingDisorder?: boolean;
  /** Systolic ≥ 230 or diastolic ≥ 120 mmHg (NICE NG89). */
  uncontrolledHypertension?: boolean;
  /** Already on an anticoagulant. */
  anticoagulated?: boolean;
  /** Heparin-induced thrombocytopenia or a heparin / LMWH allergy, or a confirmed reaction to one. */
  heparinBarred?: boolean;
  /** Cautions, not contraindications. */
  ckd?: boolean;
  liverDisease?: boolean;
  /** Peripheral arterial disease: IPC, not anti-embolism stockings. */
  arterialDisease?: boolean;
}

export const CONTRAINDICATION_LABEL: Record<'activeBleeding' | 'intracranialBleed' | 'thrombocytopenia' | 'bleedingDisorder' | 'uncontrolledHypertension', string> = {
  activeBleeding: 'active bleeding',
  intracranialBleed: 'recent intracranial haemorrhage',
  thrombocytopenia: `platelets under ${PLATELET_FLOOR} ×10⁹/L`,
  bleedingDisorder: 'a bleeding disorder',
  uncontrolledHypertension: 'uncontrolled hypertension (≥ 230 / 120 mmHg)',
};

/** The contraindications to pharmacological prophylaxis that are present. */
export function pharmacologicalContraindications(c: VteContraindications): string[] {
  return (Object.keys(CONTRAINDICATION_LABEL) as Array<keyof typeof CONTRAINDICATION_LABEL>).filter(k => c[k]).map(k => CONTRAINDICATION_LABEL[k]);
}

export function vtePlanLines(i: { score: number; band: CapriniBand; ageYears: number | null | undefined; c?: VteContraindications }): RiskPlanLine[] {
  const c = i.c ?? {};
  const why = `Caprini ${i.score} (${CAPRINI_BAND_LABEL[i.band]})`;
  const mech = c.arterialDisease
    ? 'Mechanical prophylaxis by intermittent pneumatic compression — not anti-embolism stockings (arterial disease)'
    : 'Mechanical prophylaxis (anti-embolism stockings or intermittent pneumatic compression) unless contraindicated — not over a leg wound, graft or flap, or with arterial disease';
  const L = (id: string, text: string, urgency: RiskPlanLine['urgency'] = 'routine', w = why): RiskPlanLine => ({ id: `risk:vte:${id}`, section: 'medications', text, why: w, urgency });

  if (i.ageYears != null && i.ageYears < VTE_ADULT_FROM_YEARS) {
    return [L('child',
      'No routine pharmacological VTE prophylaxis: early mobilisation and good hydration. Discuss with the paediatric team if there are major risk factors (post-pubertal with prolonged immobility, central venous catheter, known thrombophilia or previous VTE, oestrogen therapy)',
      'routine', `${why} — child under 16: outside NICE NG89, Caprini was derived in adults`)];
  }
  if (i.score <= 0) return [L('mobilise', 'Early mobilisation and good hydration; no specific VTE prophylaxis needed', 'routine', `${why} (NICE NG89)`)];
  if (i.score <= 2) return [L('mechanical', `${mech}; early mobilisation and hydration`, 'routine', `${why} (NICE NG89)`)];

  if (c.anticoagulated) {
    return [L('anticoagulated', 'Already anticoagulated: no additional VTE prophylaxis; agree the peri-operative stop / restart plan, with mechanical prophylaxis while it is held', 'soon', `${why}; on an anticoagulant`)];
  }
  const contra = pharmacologicalContraindications(c);
  if (contra.length) {
    return [L('mechanical_only',
      `${mech} now. Pharmacological prophylaxis is contraindicated (${contra.join(', ')}): review daily and start it once the contraindication has resolved`,
      'urgent', `${why} — pharmacological prophylaxis indicated but contraindicated (NICE NG89)`)];
  }
  if (c.heparinBarred) {
    return [L('non_heparin',
      `${mech}; pharmacological prophylaxis only with a non-heparin agent on haematology advice — no LMWH, unfractionated heparin or heparin flushes`,
      'urgent', `${why} — heparin-induced thrombocytopenia, heparin allergy or a confirmed reaction to heparin recorded (BSH 2012; ASH 2018)`)];
  }
  const cautions = [
    c.ckd && 'kidney disease: the prescriber adjusts the dose for creatinine clearance (unfractionated heparin if under 30 mL/min)',
    c.liverDisease && 'liver disease: bleeding risk raised — review before the first dose',
  ].filter(Boolean) as string[];
  const out = [
    L('pharmacological',
      `Pharmacological VTE prophylaxis per local protocol — LMWH (the unit's usual agent is enoxaparin); the prescriber writes the dose for weight and kidney function${cautions.length ? ` (${cautions.join('; ')})` : ''}; after surgery, first dose once haemostasis is secure; continue until fully mobile`,
      i.score >= 5 ? 'urgent' : 'soon', `${why} — pharmacological prophylaxis indicated (NICE NG89)`),
    L('mechanical_with', mech, 'routine'),
  ];
  if (i.score >= 5) out.push(L('extended', 'Consider extended prophylaxis after major or cancer surgery, per local protocol', 'routine'));
  return out;
}

export function pressurePlanLines(i: { score: number; band: BradenBand; scores?: BradenScores; ageYears?: number | null; inpatient?: boolean }): RiskPlanLine[] {
  if (i.band === 'no_risk') return [];
  const why = `Braden ${i.score} (${BRADEN_BAND_LABEL[i.band]})`;
  const s = i.scores ?? {};
  const L = (id: string, section: RiskPlanLine['section'], text: string, urgency: RiskPlanLine['urgency'] = 'routine'): RiskPlanLine => ({ id: `risk:pi:${id}`, section, text, why, urgency });
  const turn: Record<Exclude<BradenBand, 'no_risk'>, string> = {
    mild: 'every 2–4 hours', moderate: 'every 2 hours', high: 'every 1–2 hours', very_high: 'every hour (or more often)',
  };
  const surface: Record<Exclude<BradenBand, 'no_risk'>, string> = {
    mild: 'high-specification foam mattress or overlay',
    moderate: 'pressure-redistributing mattress; chair cushion when sitting',
    high: 'alternating-pressure (dynamic) mattress; pressure-redistributing chair cushion, sitting limited to 1 hour at a time',
    very_high: 'alternating-pressure or low-air-loss mattress; chair sitting limited and cushioned',
  };
  const inspect: Record<Exclude<BradenBand, 'no_risk'>, string> = {
    mild: 'daily', moderate: 'every shift', high: 'at every repositioning', very_high: 'at every repositioning',
  };
  const band = i.band as Exclude<BradenBand, 'no_risk'>;
  const out: RiskPlanLine[] = [
    L('reposition', 'monitoring', `Pressure-injury prevention bundle: reposition ${turn[band]} (30° tilt), with a turning chart`, band === 'high' || band === 'very_high' ? 'urgent' : 'soon'),
    L('surface', 'monitoring', `Pressure-redistributing surface: ${surface[band]}`, band === 'high' || band === 'very_high' ? 'urgent' : 'routine'),
    L('inspect', 'monitoring', `Skin inspection ${inspect[band]} — sacrum, heels, hips, occiput, and under devices, splints and dressings`),
    L('moisture', 'monitoring', (s.moisture ?? 4) <= 2
      ? 'Moisture management: continence care, barrier cream, change wet linen promptly; manage wound exudate away from intact skin'
      : 'Keep the skin clean and dry; barrier cream where it is exposed to moisture'),
  ];
  if ((s.nutrition ?? 4) <= 2 || band === 'high' || band === 'very_high') {
    out.push(L('nutrition', 'referrals', 'Nutrition referral (dietitian) and MUST screen: protein and energy to target, oral supplements if intake is poor', 'soon'));
  }
  if ((s.frictionShear ?? 3) <= 2 || (s.mobility ?? 4) <= 2) {
    out.push(L('friction', 'monitoring', 'Reduce friction and shear: slide sheets for moving, head of bed at 30° or less unless needed, offload the heels (heels floating)'));
  }
  if (i.inpatient !== false) out.push(L('reassess', 'monitoring', 'Reassess Braden daily and whenever the condition changes'));
  return out;
}
