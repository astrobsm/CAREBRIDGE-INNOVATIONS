/**
 * More panels for the automatic results review (owner's choice, 30 Dec 2026):
 * liver function, clotting, glucose / HbA1c, calcium / magnesium / phosphate
 * and blood gases. Same design as the confirmed FBC and E/U/Cr review
 * (labReview.ts): the target is the mid-point of the normal range (the lab's
 * printed range first), impossible values are held, corrections reuse the
 * clinician-assistant engine (replacement.ts plans, the lft / coagulation /
 * electrolytes / abg modules) and stay within safe limits; a child gets no
 * adult dose. Pure.
 *
 * Owner-confirmed 30 Dec 2026: all 15 rules items (PR #291) confirmed as built.
 */
import { ANALYTE_BY_KEY } from '../clinician-assistant/services/engine/referenceRanges';
import type { CorrectionPlan, Finding } from '../clinician-assistant/services/engine/types';
import type { Series } from './series';
import {
  BNFC, findingsOf, fmtN, heldReason, isChildAge, latestInvestigation, r, rowsFor, runEngine, sevOf, stepsOf,
  type PanelReview, type ParamRow, type ReviewAction, type ReviewPanel, type ReviewPatient,
} from './labReview';

type MorePanel = Exclude<ReviewPanel, 'fbc' | 'eucr'>;

/** Owner-confirmed 30 Dec 2026 (all 15 items in PR #291): no panel shows "Draft rules". */
export const LAB_REVIEW_MORE_CONFIRMED: Record<MorePanel, boolean> = { lft: true, coag: true, glucose: true, bone: true, abg: true };

// ── Draft thresholds (owner to confirm) ───────────────────────────────────
export const LAB_REVIEW_MORE_RULES = {
  /** Hypoglycaemia below this (mmol/L). */
  hypoBelow: 4.0,
  /** Random glucose above this is high (mmol/L); fasting at or above 7.0. */
  randomHighAbove: 11.0,
  fastingHighFrom: 7.0,
  /** Glucose plan target (mmol/L), as the whole-patient screen. */
  glucoseTarget: '6–10',
  /** HbA1c (%) at or above which diabetes is in range; above which elective surgery is optimised first. */
  hba1cDiabetesFrom: 6.5,
  hba1cPreopAbove: 8.5,
  /** DKA / HHS screens. */
  dkaPhBelow: 7.3,
  dkaHco3Below: 15,
  hhsGlucoseFrom: 30,
  hhsOsmFrom: 320,
  /** INR above which an elective procedure is deferred. */
  inrProcedureAbove: 1.5,
  /** Fibrinogen kept above this when bleeding (g/L). */
  fibrinogenBleedingAbove: 1.5,
  /** ALT/AST multiple of the upper limit that prompts a drug-induced liver injury review; bilirubin multiple. */
  dilAltMultiple: 3,
  dilBiliMultiple: 2,
  /** ALT/AST multiple that means acute hepatitis-range injury. */
  acuteHepatitisMultiple: 10,
  /** Calcium: corrected = Ca + 0.02 × (40 − albumin g/L); severe high / low (mmol/L). */
  caSevereHighFrom: 3.5,
  caModerateHighFrom: 3.0,
  caSevereLowBelow: 1.9,
  /** Magnesium: IV no faster than this outside an emergency (mmol/hour). */
  mgIvMaxMmolPerHour: 8,
  mgSevereBelow: 0.5,
  /** Phosphate: severe below (mmol/L); IV phosphate over at least this many hours. */
  po4SevereBelow: 0.32,
  po4IvMinHours: 6,
  /** Lactate: raised above, shock-range from (mmol/L). */
  lactateHighAbove: 2,
  lactateShockFrom: 4,
  /** PaO2 below this (kPa) is respiratory failure; PaCO2 above 6.0 kPa makes it type 2. */
  pao2FailureBelow: 8,
  paco2Type2Above: 6.0,
  /** How far apart (hours) a nearby result may be to be used with this one. */
  nearHours: 24,
  albuminNearDays: 7,
  hba1cNearDays: 90,
} as const;

const HOUR = 3_600_000;
const DOSE_RE = /\b\d+(\.\d+)?\s?(mg|g|micrograms?|units?|mL|mmol)(\/kg)?\b/i;

interface Ctx {
  series: Series[];
  invId: string;
  at: number;
  p: ReviewPatient;
  child: boolean;
  needs: Set<string>;
  interpretation: string[];
}

const val = (rows: ParamRow[], k: string) => rows.find(x => x.key === k && x.value != null) ?? null;
const uln = (row: ParamRow | null) => (row?.range?.high != null && row.range.high > 0 ? row.range.high : null);
const multiple = (row: ParamRow | null) => { const u = uln(row); return row?.value != null && u ? row.value / u : null; };

/** The nearest valid value of an analyte within a window of this result (another investigation allowed). */
function nearValue(series: Series[], key: string, at: number, windowMs: number): { value: number; t: number } | null {
  const s = series.find(x => x.key === key);
  let best: { value: number; t: number } | null = null;
  for (const pt of s?.points ?? []) {
    if (Math.abs(pt.t - at) > windowMs || heldReason(ANALYTE_BY_KEY[key], pt.value)) continue;
    if (!best || Math.abs(pt.t - at) < Math.abs(best.t - at)) best = { value: pt.value, t: pt.t };
  }
  return best;
}

/** Engine guidance lines; for a child any line carrying a dose is replaced by the BNF for Children. */
function guidanceLines(f: Finding, child: boolean): string[] {
  const g = f.guidance ?? [];
  if (!child) return g;
  const kept = g.filter(l => !DOSE_RE.test(l));
  return kept.length < g.length ? [...kept, BNFC] : kept;
}

function engineDerived(res: ReturnType<typeof runEngine>, module: string): string[] {
  const d = res?.modules.find(m => m.module === module)?.derived ?? {};
  return Object.values(d).filter(Boolean).map(x => `${x.label}: ${x.value}${x.note ? ` — ${x.note}` : ''}`);
}

const planOf = (findings: Finding[], id: string): CorrectionPlan | undefined => findings.find(f => f.id === id)?.correction;

// ── Liver function ─────────────────────────────────────────────────────────

function lftActions(rows: ParamRow[], c: Ctx): ReviewAction[] {
  const R = LAB_REVIEW_MORE_RULES;
  const out: ReviewAction[] = [];
  const alt = val(rows, 'alt'), ast = val(rows, 'ast'), alp = val(rows, 'alp'), ggt = val(rows, 'ggt');
  const bili = val(rows, 'bilirubinTotal'), dbili = val(rows, 'bilirubinDirect'), alb = val(rows, 'albumin');
  const altX = multiple(alt), astX = multiple(ast), alpX = multiple(alp), biliX = multiple(bili);
  const transX = Math.max(altX ?? 0, astX ?? 0);

  const res = runEngine(rows, c.p, null);
  for (const f of findingsOf(res, ['lft'])) c.interpretation.push(`${f.title}: ${f.interpretation}`);
  c.interpretation.push(...engineDerived(res, 'lft'));

  // Pattern by the R ratio: (ALT / its upper limit) ÷ (ALP / its upper limit).
  if (altX != null && alpX != null && (altX > 1 || alpX > 1)) {
    const ratio = r(altX / alpX, 1);
    const pattern = ratio > 5 ? 'hepatocellular' : ratio < 2 ? 'cholestatic' : 'mixed';
    out.push({
      id: 'lft-pattern', severity: 'info', title: `Liver pattern: ${pattern} (R ratio ${ratio})`,
      lines: [
        pattern === 'hepatocellular'
          ? 'Hepatocellular: viral hepatitis, drugs and remedies, alcohol, ischaemia (shock), fatty liver; send the hepatitis screen.'
          : pattern === 'cholestatic'
            ? 'Cholestatic: bile duct obstruction (stones, tumour), drugs (co-amoxiclav, flucloxacillin), sepsis; ultrasound for dilated ducts.'
            : 'Mixed: drugs, infiltration, or obstruction with liver cell injury; ultrasound and hepatitis screen.',
      ],
    });
  }

  if (transX >= R.dilAltMultiple || (biliX != null && biliX >= R.dilBiliMultiple)) {
    const hy = transX >= R.dilAltMultiple && biliX != null && biliX >= R.dilBiliMultiple;
    out.push({
      id: 'lft-dili', severity: hy ? 'critical' : 'warning',
      title: hy ? `ALT/AST ${fmtN(transX, 1)}× and bilirubin ${fmtN(biliX as number, 1)}× the upper limit (Hy's law pattern)` : 'Possible drug-induced liver injury',
      lines: [
        'Review every medicine and remedy started in the last 3 months: anti-TB drugs, co-amoxiclav, flucloxacillin, antiretrovirals, anti-epileptics, methotrexate, statins, NSAIDs, herbal and traditional remedies.',
        hy ? 'Stop the suspected drug now and check the INR: risk of serious liver injury.' : 'Stop or replace a likely culprit where it is safe to; recheck the liver tests in 1–2 weeks.',
        'Send a hepatitis screen (hepatitis A IgM, hepatitis B surface antigen, hepatitis C antibody, hepatitis E), INR and glucose; liver ultrasound.',
      ],
      monitoring: ['Liver tests and INR every 2–3 days while rising, then weekly.'],
    });
  }

  if (transX >= R.acuteHepatitisMultiple) {
    out.push({
      id: 'lft-acute', severity: 'critical', title: `ALT/AST over ${R.acuteHepatitisMultiple}× the upper limit`,
      lines: [
        'Acute hepatitis, ischaemic ("shock") liver or toxic injury (including paracetamol).',
        'INR and glucose now; paracetamol level; if INR is above 1.5 with confusion, this is acute liver failure — discuss with a liver unit today.',
      ],
    });
  }

  if (transX > 1 || (biliX ?? 0) > 1) {
    out.push({
      id: 'lft-paracetamol', severity: transX >= R.dilAltMultiple ? 'warning' : 'info', title: 'Paracetamol and other liver-cleared medicines',
      lines: c.child
        ? ['Paracetamol: dose by weight with the BNF for Children and check the total given in 24 hours.', BNFC]
        : [
          'Paracetamol: check the total in 24 hours. Adult maximum 4 g a day; at most 15 mg/kg per dose (about 3 g a day) if under 50 kg, malnourished, alcohol excess or liver disease.',
          `With ALT or AST over ${R.dilAltMultiple}× the upper limit, review with a senior whether to continue; check a paracetamol level if an overdose is possible (acetylcysteine by the overdose protocol).`,
          'Review other liver-cleared or hepatotoxic medicines and doses.',
        ],
    });
  }

  if (bili && bili.status === 'high') {
    const frac = dbili?.value != null && bili.value ? dbili.value / bili.value : null;
    const lines: string[] = [];
    if (c.p.ageYears != null && c.p.ageYears < 1) lines.push("A baby's jaundice is judged on the neonatal (age-in-hours) treatment chart, not this range.");
    if (frac == null) lines.push('Ask for the conjugated (direct) bilirubin to tell the type.');
    else if (frac > 0.5) lines.push(`Mostly conjugated (${Math.round(frac * 100)}%): liver cell injury or bile duct obstruction — ultrasound for dilated ducts.`);
    else if (frac < 0.2) lines.push(`Mostly unconjugated (${Math.round(frac * 100)}% conjugated): haemolysis (FBC, film, reticulocytes, LDH, haptoglobin; in sickle cell disease, a crisis) or Gilbert's syndrome.`);
    else lines.push(`Mixed conjugated (${Math.round(frac * 100)}%): liver disease with or without haemolysis.`);
    out.push({ id: 'lft-bili', severity: (biliX ?? 0) >= 3 ? 'warning' : 'info', title: `Raised bilirubin ${bili.shown} ${bili.unit}`, lines });
  }

  if (alp && alp.status === 'high' && (!alt || alt.status !== 'high')) {
    out.push({
      id: 'lft-alp', severity: 'info', title: `Raised ALP ${alp.shown} ${alp.unit}`,
      lines: [
        ggt?.status === 'high' ? 'With a raised GGT: from the liver or bile ducts — ultrasound.' : ggt ? 'GGT normal: probably from bone (healing fracture, Paget\'s, bone secondaries, vitamin D deficiency).' : 'Send a GGT: raised with liver/bile duct disease, normal when the ALP comes from bone.',
        'ALP is normally higher in growing children and in late pregnancy.',
      ],
    });
  }

  if (alb && alb.status === 'low') {
    out.push({
      id: 'alb-low', severity: (alb.value as number) < 25 ? 'warning' : 'info', title: `Low albumin ${alb.shown} ${alb.unit}`,
      lines: [
        'Reflects inflammation, poor intake, liver synthesis or protein loss (kidney — check urine protein; gut; wound exudate or burns).',
        'Assess intake and refer to the dietitian; albumin infusion is not used to correct it.',
        'Correct the calcium for the albumin.',
      ],
    });
  }
  return out;
}

// ── Clotting ───────────────────────────────────────────────────────────────

function coagActions(rows: ParamRow[], c: Ctx): ReviewAction[] {
  const R = LAB_REVIEW_MORE_RULES;
  const out: ReviewAction[] = [];
  const inr = val(rows, 'inr'), pt = val(rows, 'pt'), aptt = val(rows, 'aptt'), fib = val(rows, 'fibrinogen');
  const res = runEngine(rows, c.p, null);
  const engine = findingsOf(res, ['coagulation']);
  for (const f of engine) c.interpretation.push(`${f.title}: ${f.interpretation}`);
  c.interpretation.push(...engineDerived(res, 'coagulation'));

  const inrHigh = inr?.status === 'high' || pt?.status === 'high';
  if (inrHigh) {
    const v = inr?.value ?? null;
    out.push({
      id: 'inr-high', severity: v != null && v > 8 ? 'critical' : v != null && v >= 5 ? 'warning' : c.p.activeBleeding ? 'critical' : 'warning',
      title: v != null ? `Raised INR ${inr?.shown}` : `Prolonged PT ${pt?.shown} s`,
      lines: [
        'Find the cause: warfarin (check the indication and target INR, usually 2–3), liver disease (liver tests, albumin), vitamin K deficiency (poor intake, antibiotics, cholestasis) or consumption (DIC: platelets, fibrinogen, D-dimer).',
        ...(c.child
          ? ['Reversal and vitamin K: with the paediatric haematologist; doses from the BNF for Children.']
          : [
            'On warfarin — INR 5–8, no bleeding: withhold 1–2 doses and reduce the maintenance dose. INR above 8, no bleeding: withhold and give oral vitamin K 1–5 mg. Minor bleeding: IV vitamin K 1–3 mg. Major bleeding: stop warfarin, IV vitamin K 5–10 mg and prothrombin complex concentrate (fresh frozen plasma 15 mL/kg if none), with the haematologist.',
            'Not on warfarin: a vitamin K trial (IV vitamin K 10 mg; the INR improves within 24 hours if deficient; liver disease responds poorly).',
          ]),
        `Before surgery or an invasive procedure: INR above ${R.inrProcedureAbove} — defer elective procedures and correct; discuss urgent ones with the surgeon and haematologist.`,
      ],
      monitoring: ['Repeat INR daily until stable; bleeding observations.'],
    });
  }

  if (aptt?.status === 'high') {
    out.push({
      id: 'aptt-high', severity: c.p.activeBleeding ? 'critical' : 'warning', title: `Prolonged APTT ${aptt.shown} s`,
      lines: [
        'Heparin (check the timing of the sample; anti-Xa if on heparin) or contamination from a heparinised line — repeat from a clean venepuncture.',
        'Otherwise: a factor deficiency (haemophilia, von Willebrand disease — ask about bleeding history), lupus anticoagulant, DIC or liver disease; a mixing study if unexplained.',
        'Before a procedure, discuss an unexplained prolonged APTT with the haematologist.',
      ],
    });
  }

  if (fib && fib.status === 'low') {
    const v = fib.value as number;
    out.push({
      id: 'fib-low', severity: v < 1 || c.p.activeBleeding ? 'critical' : 'warning', title: `Low fibrinogen ${fib.shown} g/L`,
      lines: [
        'Causes: DIC, massive bleeding or dilution, liver failure.',
        c.child
          ? 'With bleeding: cryoprecipitate or fibrinogen concentrate by weight with the paediatric haematologist (BNF for Children).'
          : `With bleeding: cryoprecipitate (or fibrinogen concentrate) to keep fibrinogen above ${R.fibrinogenBleedingAbove} g/L (2 g/L in obstetric bleeding).`,
      ],
    });
  }

  for (const f of engine.filter(f => /dic|doac|heparin/.test(f.id))) {
    out.push({ id: `eng-${f.id}`, severity: sevOf(f), title: f.title, lines: guidanceLines(f, c.child), steps: stepsOf(f.correction, c.child), monitoring: f.monitoring });
  }
  return out;
}

// ── Glucose and HbA1c ──────────────────────────────────────────────────────

function glucoseActions(rows: ParamRow[], c: Ctx): ReviewAction[] {
  const R = LAB_REVIEW_MORE_RULES;
  const out: ReviewAction[] = [];
  const glu = val(rows, 'glucose'), a1c = val(rows, 'hba1c');
  const fasting = !!glu && /fast|fbs|fbg/i.test(glu.label);

  if (glu && (glu.value as number) < R.hypoBelow) {
    out.push({
      id: 'glu-low', severity: 'critical', title: `Hypoglycaemia: glucose ${glu.shown} mmol/L — treat now`,
      lines: c.child
        ? ['Child: give glucose by weight now (dose with the BNF for Children / the paediatric hypoglycaemia protocol), check ketones, and recheck in 10–15 minutes.']
        : [
          'Conscious and able to swallow: 15–20 g quick-acting carbohydrate (4–5 glucose tablets or 150–200 mL pure fruit juice); recheck in 10–15 minutes, repeat up to 3 times; then a long-acting carbohydrate (bread, a meal).',
          'Unable to swallow or unconscious: IV 10% glucose 150–200 mL over 15 minutes (or 20% glucose 75–100 mL); glucagon 1 mg IM if no IV access (less effective after a sulfonylurea, in malnutrition or liver disease).',
          'Find the cause: insulin or sulfonylurea dose, missed meals, kidney impairment, sepsis, adrenal insufficiency, liver failure.',
        ],
      monitoring: ['Glucose every 15 minutes until above 4 mmol/L, then hourly for 4 hours.', 'After a sulfonylurea or long-acting insulin: admit and observe for 24 hours.'],
    });
  }

  const high = glu && (fasting ? (glu.value as number) >= R.fastingHighFrom : (glu.value as number) > R.randomHighAbove);
  if (glu && high) {
    const g = glu.value as number;
    const win = R.nearHours * HOUR;
    const ph = nearValue(c.series, 'ph', c.at, win), hco3 = nearValue(c.series, 'hco3', c.at, win);
    const na = nearValue(c.series, 'na', c.at, win), urea = nearValue(c.series, 'urea', c.at, win);
    const osm = na && urea ? r(2 * na.value + g + urea.value, 0) : null;
    const acid = (ph && ph.value < R.dkaPhBelow) || (hco3 && hco3.value < R.dkaHco3Below);
    const lines: string[] = [];
    if (acid) {
      lines.push(`Acidosis present (${[ph ? `pH ${ph.value}` : '', hco3 ? `bicarbonate ${hco3.value}` : ''].filter(Boolean).join(', ')}): check blood ketones now — diabetic ketoacidosis if ketones are 3 mmol/L or more (urine 2+ or more).`);
      lines.push(c.child ? 'Child: follow the paediatric DKA protocol (fluids and insulin by weight) with the paediatric team.' : 'DKA: start the DKA protocol — fixed-rate insulin 0.1 units/kg/hour, IV fluids, and potassium replacement by the protocol.');
    }
    if (g >= R.hhsGlucoseFrom && osm != null && osm >= R.hhsOsmFrom) {
      lines.push(`Calculated osmolality ${osm} mOsm/kg (2 × sodium + glucose + urea) with glucose ${glu.shown}: hyperosmolar hyperglycaemic state likely.`);
      lines.push(c.child ? 'Child: manage with the paediatric team.' : 'HHS: rehydrate first (0.9% sodium chloride), aim for a slow fall in glucose and sodium; low fixed-rate insulin (0.05 units/kg/hour) only if ketones are raised or glucose stops falling with fluids alone.');
    }
    if (!acid && !(g >= R.hhsGlucoseFrom && osm != null && osm >= R.hhsOsmFrom)) {
      const missing = [ph || hco3 ? '' : 'a venous gas (pH, bicarbonate)', osm == null ? 'sodium and urea (osmolality)' : ''].filter(Boolean);
      if (g > 20 || missing.length < 2) lines.push(`Check ketones (blood or urine)${missing.length ? ` and ${missing.join(' and ')}` : ''} to exclude DKA or HHS.`);
      else lines.push('Check ketones (blood or urine) if unwell, vomiting or the glucose keeps rising.');
    }
    lines.push(`Glucose plan: target ${R.glucoseTarget} mmol/L (acceptable 4–12); capillary glucose before meals and at bedtime (4-hourly if nil by mouth or unwell); review diabetes medicines and steroids; variable-rate insulin if nil by mouth or persistently above 12.`);
    lines.push(fasting ? `Fasting glucose ${R.fastingHighFrom} or more is in the diabetes range: if not already diagnosed, confirm with an HbA1c or a repeat fasting glucose.` : 'Random glucose above 11 is in the diabetes range: if not already diagnosed and without symptoms, confirm with an HbA1c or fasting glucose.');
    out.push({
      id: 'glu-high', severity: acid || g > 30 ? 'critical' : g > 20 ? 'warning' : 'info',
      title: `${fasting ? 'Fasting' : 'Random'} glucose ${glu.shown} mmol/L — high`,
      lines,
      monitoring: ['Capillary glucose as in the plan; ketones while above 14 or unwell.'],
    });
  } else if (glu && fasting && (glu.value as number) >= 5.6) {
    out.push({ id: 'glu-ifg', severity: 'info', title: `Fasting glucose ${glu.shown} mmol/L — impaired fasting glucose`, lines: ['Between 5.6 and 6.9: check an HbA1c; lifestyle advice; repeat yearly.'] });
  }

  if (a1c) {
    const v = a1c.value as number;
    const mmol = Math.round((v - 2.15) * 10.929);
    const lines: string[] = [`HbA1c ${a1c.shown}% = about ${mmol} mmol/mol.`];
    if (v >= R.hba1cDiabetesFrom) lines.push(`${R.hba1cDiabetesFrom}% or more is in the diabetes range (if not already diagnosed, confirm with a repeat unless there are symptoms).`);
    lines.push('HbA1c is unreliable in sickle cell disease and other haemoglobin variants, after transfusion or blood loss, and in pregnancy: use glucose monitoring instead.');
    if (v > R.hba1cPreopAbove) {
      lines.push(`Above ${R.hba1cPreopAbove}% (69 mmol/mol): poorly controlled. Before elective surgery, optimise first and discuss postponing with the surgeon and anaesthetist; wound healing and infection risk are worse.`);
      out.push({ id: 'hba1c-high', severity: 'warning', title: `HbA1c ${a1c.shown}% — above ${R.hba1cPreopAbove}%`, lines });
    } else if (v >= 7) {
      lines.push('Above the usual target of 7%: review diabetes treatment and adherence.');
      out.push({ id: 'hba1c-above-target', severity: 'info', title: `HbA1c ${a1c.shown}% — above target`, lines });
    } else c.interpretation.push(lines[0]);
  }
  return out;
}

// ── Calcium, magnesium, phosphate ──────────────────────────────────────────

function boneActions(rows: ParamRow[], c: Ctx): ReviewAction[] {
  const R = LAB_REVIEW_MORE_RULES;
  const out: ReviewAction[] = [];
  const ca = val(rows, 'calcium'), mg = val(rows, 'magnesium'), po4 = val(rows, 'phosphate');

  // Albumin-corrected calcium: this result's albumin, else one within 7 days.
  let alb = val(rows, 'albumin')?.value ?? null;
  if (alb == null) alb = nearValue(c.series, 'albumin', c.at, R.albuminNearDays * 24 * HOUR)?.value ?? null;
  let caRow: ParamRow | null = ca;
  if (ca && ca.value != null) {
    if (alb != null) {
      const corr = r(ca.value + 0.02 * (40 - alb), 2);
      const range = ca.range;
      const status: ParamRow['status'] = !range ? 'no-range' : range.low != null && corr < range.low ? 'low' : range.high != null && corr > range.high ? 'high' : 'normal';
      caRow = { key: 'calciumCorrected', label: `Calcium (albumin-corrected, albumin ${alb} g/L)`, unit: ca.unit, value: corr, shown: corr, range, rangeSource: ca.rangeSource, mid: ca.mid, diff: ca.mid != null ? r(corr - ca.mid, 2) : null, status, derived: true };
      rows.push(caRow);
    } else c.needs.add(`Albumin (within ${R.albuminNearDays} days) is needed to correct the calcium; the uncorrected value is used meanwhile`);
  }

  const engineRows = [...rows.filter(x => x.key !== 'calciumCorrected')];
  if (alb != null && !val(rows, 'albumin')) {
    const def = ANALYTE_BY_KEY.albumin;
    engineRows.push({ key: 'albumin', label: 'Albumin', unit: 'g/L', value: alb, shown: alb, mid: null, diff: null, status: 'normal', range: def?.ref });
  }
  const res = runEngine(engineRows, c.p, null);
  const engine = findingsOf(res, ['electrolytes']).filter(f => /calc|magnes|phosph/.test(f.id));
  c.interpretation.push(...engineDerived(res, 'electrolytes').filter(l => /calcium/i.test(l)));
  for (const f of engine.filter(f => !f.correction)) c.interpretation.push(`${f.title}: ${f.interpretation}`);

  if (caRow && caRow.value != null && caRow.status === 'high') {
    const v = caRow.value;
    out.push({
      id: 'ca-high', severity: v >= R.caSevereHighFrom ? 'critical' : v >= R.caModerateHighFrom ? 'warning' : 'info',
      title: `High calcium ${caRow.shown} mmol/L${caRow.derived ? ' (corrected)' : ''} — target ${caRow.mid ?? '—'}`,
      lines: [
        'ECG; stop calcium and vitamin D supplements, thiazides and lithium where possible.',
        v >= R.caModerateHighFrom
          ? (c.child ? 'Rehydration and any bisphosphonate with the paediatric team (BNF for Children).' : 'Rehydrate with IV 0.9% sodium chloride (about 3–4 L over 24 hours if the heart and kidneys allow; watch for overload), then a bisphosphonate once rehydrated, adjusted for kidney function.')
          : 'Mild: encourage oral fluids, stop contributing medicines and recheck.',
        'Send PTH, vitamin D, myeloma screen and a chest X-ray: a raised PTH means hyperparathyroidism; a suppressed PTH means malignancy until proven otherwise.',
      ],
      steps: v >= R.caModerateHighFrom ? stepsOf(planOf(engine, 'lyte.hypercalcaemia'), c.child) : undefined,
      monitoring: ['Calcium and kidney function daily during treatment; fluid balance.'],
    });
  } else if (caRow && caRow.value != null && caRow.status === 'low') {
    const v = caRow.value;
    out.push({
      id: 'ca-low', severity: v < R.caSevereLowBelow ? 'critical' : 'warning',
      title: `Low calcium ${caRow.shown} mmol/L${caRow.derived ? ' (corrected)' : ''} — target ${caRow.mid ?? '—'}`,
      lines: [
        `Symptoms (tingling, spasm, seizures), a long QT, or corrected calcium below ${R.caSevereLowBelow}: IV calcium gluconate with cardiac monitoring — never in the same line as bicarbonate or phosphate.`,
        'Mild without symptoms: oral calcium (and vitamin D if deficient).',
        'Check magnesium (calcium will not correct while magnesium is low), PTH, vitamin D, phosphate and kidney function. After thyroid or parathyroid surgery, check 6–12 hourly.',
      ],
      steps: stepsOf(planOf(engine, 'lyte.hypocalcaemia'), c.child),
      monitoring: ['Calcium 4–6 hourly during IV replacement, then daily.'],
    });
  }

  if (mg && mg.value != null && mg.status === 'low') {
    const v = mg.value;
    out.push({
      id: 'mg-low', severity: v < R.mgSevereBelow ? 'warning' : 'info', title: `Low magnesium ${mg.shown} mmol/L — target ${mg.mid ?? '—'}`,
      lines: [
        `Mild (${R.mgSevereBelow}–0.7) without symptoms: oral magnesium (diarrhoea limits the dose). Severe (below ${R.mgSevereBelow}) or symptomatic: IV magnesium sulfate.`,
        'Replace potassium and calcium alongside; they will not hold while magnesium is low.',
        'Causes: diuretics, proton pump inhibitors, diarrhoea, alcohol, refeeding.',
      ],
      steps: stepsOf(planOf(engine, 'lyte.hypomagnesaemia'), c.child),
      limits: [
        `IV no faster than ${R.mgIvMaxMmolPerHour} mmol (2 g) per hour outside an emergency; faster only for arrhythmia (torsades) or seizures, with monitoring.`,
        'Halve the dose and monitor levels if the eGFR is below 30.',
      ],
      monitoring: ['Magnesium the next day (6–12 hours after an IV dose); watch reflexes, breathing and blood pressure during IV replacement.'],
    });
  } else if (mg && mg.value != null && mg.status === 'high') {
    out.push({
      id: 'mg-high', severity: mg.value > 2 ? 'critical' : 'info', title: `High magnesium ${mg.shown} mmol/L`,
      lines: [
        'Stop magnesium-containing medicines (antacids, laxatives, infusions); check kidney function.',
        mg.value > 2 ? 'Above 2 mmol/L with weakness, low blood pressure or a slow heart: IV calcium gluconate as for high potassium, and discuss dialysis if kidney function is poor.' : 'Recheck after stopping the source.',
      ],
    });
  }

  if (po4 && po4.value != null && po4.status === 'low') {
    const v = po4.value;
    const risk = c.p.naHighRisk === true;
    out.push({
      id: 'po4-low', severity: v < R.po4SevereBelow ? 'critical' : risk ? 'warning' : 'info', title: `Low phosphate ${po4.shown} mmol/L — target ${po4.mid ?? '—'}`,
      lines: [
        `Refeeding syndrome risk${risk ? ' (alcohol excess, malnutrition or liver disease recorded)' : ''}: if feeding is starting or restarting after little intake for 5 days or more, start slowly (10 kcal/kg/day if high risk, increasing over 4–7 days), give thiamine before feeding, and check phosphate, potassium and magnesium daily for the first 3–5 days.`,
        `Mild (0.6–0.8): oral phosphate. Severe (below ${R.po4SevereBelow}) or symptomatic: IV phosphate.`,
      ],
      steps: stepsOf(planOf(engine, 'lyte.hypophosphataemia'), c.child),
      limits: [`IV phosphate over at least ${R.po4IvMinHours} hours; reduce in kidney impairment; never in the same line as calcium.`],
      monitoring: ['Phosphate, calcium and potassium daily during replacement.'],
    });
  } else if (po4 && po4.status === 'high') {
    const f = engine.find(x => x.id === 'lyte.hyperphosphataemia');
    out.push({ id: 'po4-high', severity: 'info', title: `High phosphate ${po4.shown} mmol/L`, lines: f ? [f.interpretation, ...guidanceLines(f, c.child)] : ['Usually reduced kidney excretion: check kidney function, calcium and potassium; consider tumour lysis or muscle breakdown.'] });
  }
  return out;
}

// ── Blood gases ────────────────────────────────────────────────────────────

function abgActions(rows: ParamRow[], c: Ctx): ReviewAction[] {
  const R = LAB_REVIEW_MORE_RULES;
  const out: ReviewAction[] = [];
  const ph = val(rows, 'ph'), paco2 = val(rows, 'paco2'), pao2 = val(rows, 'pao2'), hco3 = val(rows, 'hco3'), lac = val(rows, 'lactate');
  const na = val(rows, 'na'), cl = val(rows, 'cl'), alb = val(rows, 'albumin');
  const res = runEngine(rows, c.p, null);
  const engine = findingsOf(res, ['abg']);
  const derivedLines = engineDerived(res, 'abg');
  c.interpretation.push(...derivedLines);

  const acidBaseLines: string[] = [];
  // Expected PaCO2 for a metabolic acidosis (Winter's formula), in kPa.
  if (ph?.value != null && hco3?.value != null && paco2?.value != null && ph.value < 7.35 && hco3.value < 22) {
    const exp = (1.5 * hco3.value + 8) / 7.5;
    const lo = r(exp - 2 / 7.5, 1), hi = r(exp + 2 / 7.5, 1);
    acidBaseLines.push(`Expected PaCO₂ for this metabolic acidosis (Winter's formula): ${lo}–${hi} kPa. Measured ${paco2.shown}: ${paco2.value > hi ? 'higher — an added respiratory acidosis (tiring or hypoventilating)' : paco2.value < lo ? 'lower — an added respiratory alkalosis' : 'appropriate compensation'}.`);
  }
  // Anion gap and delta ratio.
  let agc: number | null = null;
  if (na?.value != null && cl?.value != null && hco3?.value != null) {
    const ag = na.value - (cl.value + hco3.value);
    agc = alb?.value != null ? ag + 0.25 * (40 - alb.value) : ag;
    if (agc > 12 && hco3.value < 24) {
      const delta = r((agc - 12) / (24 - hco3.value), 1);
      acidBaseLines.push(`Delta ratio ${delta}: ${delta < 0.4 ? 'normal anion-gap (hyperchloraemic) acidosis' : delta < 0.8 ? 'a combined high and normal anion-gap acidosis' : delta <= 2 ? 'a pure high anion-gap acidosis' : 'a high anion-gap acidosis with a metabolic alkalosis (or a compensated respiratory acidosis)'}.`);
    }
  } else if (ph?.value != null && ph.value < 7.35 && hco3?.value != null && hco3.value < 22) {
    c.needs.add('Sodium and chloride on the gas (or a same-day E/U/Cr) to work out the anion gap');
  }

  if (ph?.value != null && ph.value < 7.35) {
    const metabolic = hco3?.value != null && hco3.value < 22;
    const respiratory = paco2?.value != null && paco2.value > 6.0;
    out.push({
      id: 'abg-acidaemia', severity: ph.value < 7.2 ? 'critical' : 'warning', title: `Acidaemia: pH ${ph.shown}`,
      lines: [
        ...acidBaseLines,
        ...(metabolic ? [
          agc != null && agc > 16 ? 'High anion gap: lactate, ketones (check now), kidney failure, toxins (methanol, salicylate).' : 'Normal anion gap: diarrhoea, renal tubular acidosis, large volumes of 0.9% saline.',
          'Treat the cause; IV bicarbonate only on specialist advice (for example pH below 7.1 with kidney failure or a normal-gap acidosis).',
        ] : []),
        ...(respiratory ? [
          'Hypoventilation: check conscious level, opioids and sedatives, airway and chest.',
          'Controlled oxygen (target saturation 88–92% if at risk of carbon dioxide retention); consider non-invasive ventilation if the pH stays below 7.35 with a raised CO₂ despite treatment.',
        ] : []),
      ],
    });
  } else if (ph?.value != null && ph.value > 7.45) {
    const metabolic = hco3?.value != null && hco3.value > 29;
    out.push({
      id: 'abg-alkalaemia', severity: ph.value > 7.55 ? 'warning' : 'info', title: `Alkalaemia: pH ${ph.shown}`,
      lines: metabolic
        ? ['Metabolic alkalosis: vomiting or NG losses, diuretics, low potassium — correct volume, chloride and potassium.']
        : ['Respiratory alkalosis: pain, anxiety, fever, sepsis, hypoxia or pulmonary embolism — find and treat the cause.'],
    });
  }

  if (pao2?.value != null && pao2.status === 'low') {
    const type2 = paco2?.value != null && paco2.value > R.paco2Type2Above;
    const failure = pao2.value < R.pao2FailureBelow;
    out.push({
      id: 'abg-hypoxaemia', severity: failure ? 'critical' : 'warning',
      title: `${failure ? `Respiratory failure (type ${type2 ? 2 : 1})` : 'Low oxygen'}: PaO₂ ${pao2.shown} kPa`,
      lines: [
        'Note the oxygen the sample was taken on (FiO₂): the same PaO₂ means much worse lungs on high-flow oxygen.',
        type2 ? 'Type 2 (raised CO₂): controlled oxygen, target saturation 88–92%; repeat the gas in 30–60 minutes; consider non-invasive ventilation.' : 'Oxygen to a target saturation of 94–98% (88–92% if at risk of CO₂ retention); find the cause (pneumonia, fluid, embolism, collapse).',
      ],
    });
  }

  if (lac?.value != null && lac.value > R.lactateHighAbove) {
    const shock = lac.value >= R.lactateShockFrom;
    out.push({
      id: 'abg-lactate', severity: shock ? 'critical' : 'warning', title: `Raised lactate ${lac.shown} mmol/L`,
      lines: [
        'Sepsis screen and the sepsis bundle within the hour if infection is possible (cultures, antibiotics, fluids, lactate, urine output).',
        c.child ? 'Child: fluid boluses by weight with the paediatric sepsis protocol.' : `Fluid resuscitation (for example 500 mL crystalloid bolus, then reassess) if hypotensive${shock ? ` or lactate ${R.lactateShockFrom} or more` : ''}.`,
        'Look for poor perfusion: shock, gut or limb ischaemia, seizures; drugs (metformin, salbutamol, adrenaline).',
      ],
      monitoring: ['Repeat lactate within 2 hours: it should fall with treatment.'],
    });
  }

  for (const f of engine.filter(f => /cohb|methb/.test(f.id))) out.push({ id: `eng-${f.id}`, severity: sevOf(f), title: f.title, lines: [f.interpretation, ...guidanceLines(f, c.child)] });
  return out;
}

// ── The panels ─────────────────────────────────────────────────────────────

interface PanelSpec {
  panel: MorePanel;
  label: string;
  /** Keys shown as rows when present on the same investigation. */
  keys: string[];
  /** Keys that make an investigation this panel. */
  anchors: string[];
  actions: (rows: ParamRow[], c: Ctx) => ReviewAction[];
}

const SPECS: PanelSpec[] = [
  { panel: 'lft', label: 'Liver function tests', keys: ['bilirubinTotal', 'bilirubinDirect', 'alt', 'ast', 'alp', 'ggt', 'albumin', 'totalProtein'], anchors: ['bilirubinTotal', 'bilirubinDirect', 'alt', 'ast', 'alp', 'ggt'], actions: lftActions },
  { panel: 'coag', label: 'Clotting', keys: ['pt', 'inr', 'aptt', 'fibrinogen'], anchors: ['pt', 'inr', 'aptt', 'fibrinogen'], actions: coagActions },
  { panel: 'glucose', label: 'Glucose and HbA1c', keys: ['glucose', 'hba1c'], anchors: ['glucose', 'hba1c'], actions: glucoseActions },
  { panel: 'bone', label: 'Calcium, magnesium and phosphate', keys: ['calcium', 'magnesium', 'phosphate', 'albumin'], anchors: ['calcium', 'magnesium', 'phosphate'], actions: boneActions },
  { panel: 'abg', label: 'Blood gas', keys: ['ph', 'paco2', 'pao2', 'hco3', 'baseExcess', 'lactate', 'na', 'k', 'cl', 'glucose', 'albumin'], anchors: ['ph', 'paco2', 'pao2'], actions: abgActions },
];

/** The review of the latest result of each of the extra panels (owner-confirmed). */
export function reviewMorePanels(series: Series[], p: ReviewPatient): PanelReview[] {
  const out: PanelReview[] = [];
  for (const spec of SPECS) {
    const inv = latestInvestigation(series, s => spec.anchors.includes(s.key));
    if (!inv) continue;
    const { rows, needs: n } = rowsFor(series.filter(s => spec.keys.includes(s.key)), inv.id, p);
    // Glucose: bring in the latest HbA1c from the last 3 months when this result has none.
    if (spec.panel === 'glucose' && !rows.some(x => x.key === 'hba1c')) {
      const s = series.find(x => x.key === 'hba1c');
      const pt = [...(s?.points ?? [])].reverse().find(q => Math.abs(q.t - inv.t) <= LAB_REVIEW_MORE_RULES.hba1cNearDays * 24 * HOUR);
      if (s && pt) {
        const extra = rowsFor([s], pt.investigationId, p).rows.map(x => ({ ...x, label: `${x.label} (${new Date(pt.t).toLocaleDateString('en-GB')})` }));
        rows.push(...extra);
      }
    }
    if (!rows.length) continue;
    const needs = new Set(n);
    const interpretation: string[] = [];
    const ctx: Ctx = { series, invId: inv.id, at: inv.t, p, child: isChildAge(p), needs, interpretation };
    const actions = spec.actions(rows, ctx);
    const held = rows.filter(x => x.status === 'held');
    if (held.length) needs.add(`Correct ${held.map(h => h.label).join(', ')}: ${held.length === 1 ? 'it is' : 'they are'} not used until corrected`);
    if (ctx.child && actions.some(a => a.steps)) needs.add('Under 18 or age not recorded: no adult dose is shown; dose with the BNF for Children');
    out.push({
      panel: spec.panel, label: spec.label, investigationId: inv.id, at: new Date(inv.t).toISOString(),
      rows, actions, interpretation: [...new Set(interpretation)], needs: [...needs], isChild: ctx.child, draft: !LAB_REVIEW_MORE_CONFIRMED[spec.panel],
    });
  }
  return out;
}
