/**
 * The care plan summary: the short, structured PDF a procedure review exports
 * by default (owner 27 Dec: "the review is too cumbersome and makes too many
 * references"). The long record (every answer, every score with its source,
 * every plan line with its reason) stays available as "Full record"
 * (pdf.ts, generateProcedureReviewPDF), unchanged.
 *
 * In this order: presenting complaint, summary of findings, diagnosis,
 * investigations, medicines (the reviewer's edited prescriptions), nutrition
 * and the 7-day meal plan, hydration, DVT prophylaxis, pressure injury care,
 * wound care and the approved dressing protocol, the rest of the plan by
 * heading, then follow-up, red flags and the approval block.
 *
 * No references: a plan line's reason ("why") is never printed, and a
 * citation the line's own text carries ("(IWGDF 2023)") is cut out.
 * Declined lines are left out. Pure section model (testable without pixels),
 * drawn with the review PDF's own renderer.
 */
import type jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { ScribePlan, PlanLine } from '../scribe/scribePlan';
import { addBrandedFooter, addBrandedHeader, addPatientInfoBox, checkNewPage } from '../../../utils/pdfUtils';
import { PDF_FONTS, PDF_MARGINS } from '../../../utils/pdfConfig';
import { createSafePDF } from '../../../utils/pdfTextSafe';
import { SSKIN_BUNDLE } from '../../pressure-sore/data/clinicalProtocol';
import { catalogEntry } from '../../investigations/fieldRequests';
import { collectRequested } from '../../investigations/fieldStatus';
import { joinTests, singleTestId, splitTests } from './testIdentity';
import { renderFieldValue, isVisible } from '../services/templateEngine';
import type { EncounterAnswers } from '../data/encounterModel';
import type { DayPlan } from '../../../data/nigerianFoods';
import type { ReviewDocSection, ReviewDocument, ReviewDocumentInput } from './pdf';
import { phaseDefinition } from './phases';
import { ADDED_RX_HEADING, finalPrescriptions } from './prescriptions';
import { approvedDressingProtocol, type DressingProtocolRecord } from './dressingProtocol';
import { NO_ORAL_PLAN, type ConditionMeals } from './condition/nutrition';
import { MEAL_PLAN_DRAFT_NOTE, type ConditionTubePlan } from './condition/mealPlan';

export interface CarePlanSummaryInput extends ReviewDocumentInput {
  review: ReviewDocumentInput['review'] & { dressingProtocol?: DressingProtocolRecord | null };
  /** "Other" free text typed beside answers. */
  otherText?: Record<string, string>;
  /** A condition review's nutrition targets (condition/nutrition.ts). */
  meals?: ConditionMeals | null;
  /** The 7-day meal plan built from those targets (ConditionMealPlan's conditionMealPlan). */
  mealPlan?: { days: DayPlan[]; aimKcal: number; aimProtein: number; proteinRange?: [number, number]; tube?: ConditionTubePlan; childNote?: string } | null;
  /**
   * A condition review's latest reviewed results and corrections, as bullets
   * (latestResults.ts latestResultsBullets). Empty or absent: no section.
   */
  latestResults?: string[] | null;
  /** The key result trends of the last 30 days (recordPrefill resultTrends). Absent: no section. */
  resultTrends?: { head: string[]; rows: string[][]; transfusions: string[] } | null;
}

/** The care plan summary's result trends section. */
export const RESULT_TRENDS_SECTION = 'Result trends (last 30 days)';

/** The care plan summary's results section (latestResults.ts LATEST_RESULTS_TITLE). */
export const LATEST_RESULTS_SECTION = 'Latest results and corrections';

// ── Text helpers ────────────────────────────────────────────────────────────

/** A parenthesis that cites a guideline, a year or a decision record. */
const CITATION = /\s*\((?=[^()]*(?:\b(?:19|20)\d{2}\b|IWGDF|IDSA|NICE|\bNG\d|\bCG\d|NPIAP|EPUAP|KDIGO|JBDS|\bWHO\b|\bBSH\b|ESVS|\bSVS\b|Green Book|\bFPM\b|Surviving Sepsis|\bIWII\b|BAPEN|ESPEN|ASPEN|\bBNF\b|owner decision|practice protocol|guideline))[^()]*\)/gi;

/** The line's text with any citation it carries cut out (its reason is never used). */
export const withoutCitations = (text: string) => text.replace(CITATION, '').replace(/\s+([.,;:])/g, '$1').replace(/\s{2,}/g, ' ').trim();

const key = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const lineOut = (l: PlanLine) => `${l.priority === 'urgent' ? 'URGENT: ' : ''}${withoutCitations(l.text)}`;
const live = (l: PlanLine) => !l.declined;
const HELD = /\bwithheld\b|\bheld\b(?! in)|\bnot (?:to be )?given\b/i;

/** Parts of a sentence list that only say nothing is wrong ("Smoking: Never"). */
const EMPTY_PART = /:\s*(?:none|none known|never|not applicable|not known|normal \/ not known to be impaired|not tested)$/i;
const compress = (text: string) => text.replace(/\.$/, '').split('. ').filter(p => !EMPTY_PART.test(p.trim())).join('. ');

/** Core sections that become their own part of the summary, or are not findings. */
const NOT_FINDINGS = new Set(['psychology', 'social', 'vte', 'pressure', 'nutrition', 'wound_dressing']);
const NOT_FINDING_TITLE = /for the treatment plan|antibiotic risk|counsel|limb salvage or amputation|goal of care/i;
/** Core sections read in full (the wound itself); the others drop their "none" answers. */
const KEEP_IN_FULL = new Set(['wound_assessment', 'wound_infection']);

const COMPLAINT_FIELD = /^core\.wound_(?:chronicity|type_acute|type_chronic|aetiology|site)$|(?:^|\.)(?:duration|side|foot|region|site|presentation|mechanism|indication|complaint|onset)$/;

/** The presenting complaint, from the answers that name the problem, its site and how long. */
function presentingComplaint(i: CarePlanSummaryInput, a: EncounterAnswers): string {
  const parts: string[] = [];
  for (const s of i.reading.template.sections) {
    for (const f of s.fields) {
      if (!COMPLAINT_FIELD.test(f.id) || !isVisible(f, a)) continue;
      const v = renderFieldValue(f, a, i.otherText);
      if (v && !parts.includes(v)) parts.push(v);
    }
  }
  const lead = i.module.problemLabel ?? i.module.name.replace(/ review$/i, '');
  return parts.length ? `${lead}. ${parts.join('. ')}.` : `${lead}.`;
}

/**
 * Lines that differ only after the same lead-in become one line:
 * "Explain and give the leaflet: A", "... : B" -> "Explain and give the leaflet: A; B".
 */
export function joinSamePrefix(items: string[]): string[] {
  const out: string[] = [];
  const at = new Map<string, number>();
  for (const t of items) {
    const m = /^([^:]{8,60}):\s+(.+)$/.exec(t);
    const lead = m && !/^URGENT$/.test(m[1]) ? m[1] : null;
    if (lead && at.has(lead)) { out[at.get(lead)!] += `; ${m![2]}`; continue; }
    if (lead) at.set(lead, out.length);
    out.push(t);
  }
  return out;
}

// ── Plan walking ────────────────────────────────────────────────────────────

interface PlanPick { heading: string; line: PlanLine }

function allLines(plan: ScribePlan): PlanPick[] {
  const out: PlanPick[] = [];
  for (const p of plan.problems) {
    for (const k of ['goals', 'investigations', 'treatment', 'monitoring', 'referrals'] as const) {
      for (const line of p[k]) out.push({ heading: k === 'treatment' ? 'Treatment' : k.charAt(0).toUpperCase() + k.slice(1), line });
    }
  }
  for (const c of plan.comorbidities) for (const line of c.actions) out.push({ heading: c.condition, line });
  for (const g of plan.general) for (const line of g.items) out.push({ heading: g.heading, line });
  return out;
}

const inHeading = (picks: PlanPick[], re: RegExp) => picks.filter(p => re.test(p.heading) && live(p.line));

// ── The document ────────────────────────────────────────────────────────────

/** The care plan summary's section model. Pure. */
export function buildCarePlanSummary(i: CarePlanSummaryInput): ReviewDocument {
  const { module, phase, reading, review } = i;
  const plan = review.plan;
  const a = reading.planAnswers;
  const phaseLabel = phaseDefinition(phase).label;
  const sections: ReviewDocSection[] = [];
  const shown = new Set<string>();
  const show = (t: string) => { shown.add(key(t)); return t; };
  const picks = allLines(plan);

  // 1-2. Presenting complaint.
  const complaint = presentingComplaint(i, a);
  sections.push({ kind: 'summary', title: 'Presenting complaint', body: complaint });
  const said = new Set(complaint.replace(/\.$/, '').split('. ').map(key));
  const notSaid = (text: string) => text.replace(/\.$/, '').split('. ').filter(p => !said.has(key(p))).join('. ');

  // 3. Findings: the clinical sections, briefly; scores in one table; flags short.
  const findings = reading.narrative.sections
    .filter(s => !(s.coreId && NOT_FINDINGS.has(s.coreId)) && !NOT_FINDING_TITLE.test(s.title))
    .map(s => ({ title: s.title, text: notSaid(s.coreId && !KEEP_IN_FULL.has(s.coreId) ? compress(s.text) : s.text) }))
    .filter(s => s.text)
    .map(s => `${withoutCitations(s.title)}: ${withoutCitations(s.text)}.`);
  sections.push({ kind: 'assessment', title: 'Summary of clinical findings', bullets: findings.length ? findings : ['No findings recorded.'] });
  if (i.latestResults?.length) sections.push({ kind: 'assessment', title: LATEST_RESULTS_SECTION, bullets: i.latestResults });
  if (i.resultTrends?.rows.length) {
    sections.push({ kind: 'assessment', title: RESULT_TRENDS_SECTION, table: { headers: i.resultTrends.head, rows: i.resultTrends.rows } });
    if (i.resultTrends.transfusions.length) sections.push({ kind: 'assessment', title: 'Transfusions given', bullets: i.resultTrends.transfusions });
  }
  const scored = reading.scores.filter(s => s.total != null || s.band);
  if (scored.length) {
    sections.push({
      kind: 'scores', title: 'Scores',
      table: { headers: ['Score', 'Result', 'Band'], rows: scored.map(s => [s.abbreviation, s.total != null ? `${s.total}${s.max != null ? ` / ${s.max}` : ''}` : '-', s.band?.label ?? '-']) },
    });
  }
  const red = reading.flags.filter(f => f.level === 'red');
  const amber = reading.flags.filter(f => f.level !== 'red');
  if (red.length || amber.length) {
    sections.push({
      kind: 'flags', title: 'Alerts',
      bullets: [
        ...red.map(f => `RED: ${f.fieldLabel}: ${f.answerLabel}`),
        ...(amber.length ? [`Amber: ${[...new Set(amber.map(f => `${f.fieldLabel.replace(/\s*\(.*\)$/, '')} (${f.answerLabel.toLowerCase()})`))].join('; ')}`] : []),
      ],
    });
  }

  // 4. Diagnosis.
  const dx = [
    ...plan.problems.map(p => `${p.problem}${p.code ? ` (${p.code})` : ''}`),
    ...plan.comorbidities.map(c => c.condition),
  ];
  sections.push({ kind: 'plan', title: 'Diagnosis', bullets: dx.length ? [...new Set(dx)] : [module.problemLabel ?? module.name] });

  // 5. Investigations: tests requested with the chips, then the plan's.
  // Each test once: by name, and by test identity (HbA1c = glycated haemoglobin …),
  // so a test requested with the chips is not listed again as "To do".
  const invRows: string[][] = [];
  const seenTests = new Set<string>();
  const seenIds = new Set<string>();
  for (const r of collectRequested(a)) {
    const name = catalogEntry(r.code)?.item.name ?? r.code;
    const id = singleTestId(name);
    if (seenTests.has(key(name)) || (id && seenIds.has(id))) continue;
    seenTests.add(key(name));
    if (id) seenIds.add(id);
    invRows.push([name, 'Routine', 'Requested - result awaited']);
  }
  for (const p of picks.filter(x => (x.heading === 'Investigations' || /investigat/i.test(x.heading)) && live(x.line))) {
    const parts = splitTests(withoutCitations(p.line.text));
    const left = parts.filter(x => !x.id || !seenIds.has(x.id));
    if (!left.length) { show(p.line.text); continue; }
    const t = joinTests(left);
    if (seenTests.has(key(t))) continue;
    seenTests.add(key(t)); show(p.line.text);
    for (const x of left) if (x.id) seenIds.add(x.id);
    invRows.push([t, p.line.priority === 'urgent' ? 'URGENT' : 'Routine', 'To do']);
  }
  sections.push(invRows.length
    ? { kind: 'plan', title: 'Investigations', table: { headers: ['Test', 'Priority', 'Status'], rows: invRows } }
    : { kind: 'plan', title: 'Investigations', body: 'None requested.' });

  // 6. Medicines: the final prescriptions (after the reviewer's edits and additions).
  const rx = finalPrescriptions(plan);
  for (const p of picks) if (p.line.rx || p.line.continued) show(p.line.text);
  sections.push(rx.length
    ? {
      kind: 'plan', title: 'Medicines',
      table: {
        headers: ['Priority', 'Medicine', 'Route', 'Dose', 'Frequency', 'Duration', 'Note'],
        rows: rx.map(r => [
          r.urgent ? 'URGENT' : '', r.drug, r.route || '-', r.dose, r.frequency, r.duration || '-',
          [r.note, r.status === 'edited' ? 'edited at review' : r.status === 'added' ? 'added at review' : r.status === 'continued' ? 'continuing' : ''].filter(Boolean).join('; ') || '-',
        ]),
      },
    }
    : { kind: 'plan', title: 'Medicines', body: 'No medicines prescribed in this review.' });
  const held = picks.filter(p => live(p.line) && !p.line.rx && HELD.test(p.line.text));
  if (held.length) sections.push({ kind: 'plan', title: 'Medicines held', bullets: held.map(p => show(withoutCitations(p.line.text))) });

  // 7. Nutrition and the 7-day meal plan.
  const nutrition = inHeading(picks, /^nutrition/i).filter(p => !(i.mealPlan && /7-day (meal|tube feeding) plan/i.test(p.line.text)) && !(i.meals?.withheld && p.line.text === NO_ORAL_PLAN));
  const nutritionBullets = nutrition.map(p => { show(p.line.text); return lineOut(p.line); });
  if (i.meals?.allowed && i.meals.kcal && i.meals.proteinG) {
    nutritionBullets.unshift(`Targets: ${i.meals.kcal[0]}-${i.meals.kcal[1]} kcal and ${i.meals.proteinG[0]}-${i.meals.proteinG[1]} g protein a day${i.meals.diabetes ? '; planned for diabetes' : ''}${i.meals.ckd ? '; kidney disease: check potassium and salt with the dietitian' : ''}.`);
    for (const n of i.meals.conditionNotes ?? []) nutritionBullets.push(n);
  } else if (i.meals && !i.meals.allowed && i.meals.withheld) {
    nutritionBullets.push(i.meals.withheld === NO_ORAL_PLAN ? NO_ORAL_PLAN : `No 7-day meal plan: ${i.meals.withheld}`);
  }
  if (nutritionBullets.length || i.mealPlan) sections.push({ kind: 'plan', title: 'Nutrition', bullets: nutritionBullets.length ? nutritionBullets : undefined });
  if (i.mealPlan) {
    // The food and its amount, briefly: "Boiled yam, 225 g" (the household-measure gloss stays on the screen).
    const meal = (d: DayPlan, k: 'breakfast' | 'midMorningSnack' | 'lunch' | 'afternoonSnack' | 'dinner') =>
      d[k].items.map(it => `${it.name.replace(/\s*\([^)]*\)/g, '')}, ${String(it.qty).split(' — ')[0]}`).join('; ') || '-';
    // Draft until the review is signed: signing approves the meal plan (owner 30 Dec 2026).
    const signedPlan = i.review.status === 'signed';
    const mp = i.mealPlan;
    // A child's plan carries the child bands' DRAFT note even after signing (the bands await the owner).
    const body = [signedPlan ? null : MEAL_PLAN_DRAFT_NOTE, mp.childNote ?? null].filter(Boolean).join(' ');
    const about = `about ${mp.aimKcal} kcal, ${mp.proteinRange ? `${mp.proteinRange[0]}-${mp.proteinRange[1]}` : mp.aimProtein} g protein a day`;
    if (mp.tube) {
      const tube = mp.tube;
      const blended = (d: DayPlan) => (['breakfast', 'midMorningSnack', 'lunch', 'afternoonSnack', 'dinner'] as const)
        .flatMap(k => d[k].items.map(it => `${it.name.replace(/\s*\([^)]*\)/g, '')}, ${String(it.qty).split(' — ')[0]}`));
      sections.push({
        kind: 'plan', title: `7-day meal plan: ${tube.summary} (${about})`,
        ...(body ? { body } : {}),
        table: {
          headers: ['Day', 'What to give'],
          rows: mp.days.map((d, n) => [
            `${d.day}\n${d.totalKcal} kcal, ${d.totalProtein} g`,
            [...(/blended/.test(tube.summary) ? [`Food to blend for the day: ${blended(d).join('; ') || '-'}`] : []), ...(tube.dayLines[n] ?? [])].join('\n'),
          ]),
        },
      });
      for (const s of tube.sections) sections.push({ kind: 'plan', title: `Tube feeding: ${s.heading}`, bullets: s.lines });
    } else {
      sections.push({
        kind: 'plan', title: `7-day meal plan (${about})`,
        ...(body ? { body } : {}),
        table: {
          headers: ['Day', 'Breakfast', 'Mid-morning', 'Lunch', 'Afternoon', 'Dinner'],
          rows: mp.days.map(d => [`${d.day}\n${d.totalKcal} kcal, ${d.totalProtein} g`, meal(d, 'breakfast'), meal(d, 'midMorningSnack'), meal(d, 'lunch'), meal(d, 'afternoonSnack'), meal(d, 'dinner')]),
        },
      });
    }
  }

  // 8. Hydration.
  const hydration = inHeading(picks, /^hydration|fluid/i);
  if (hydration.length) sections.push({ kind: 'plan', title: 'Hydration', bullets: hydration.map(p => { show(p.line.text); return lineOut(p.line); }) });

  // 9. DVT prophylaxis.
  const caprini = reading.scoreMap.caprini;
  const vte = inHeading(picks, /\bVTE\b|thrombo|blood clot|DVT/i);
  const vteBullets = [
    ...(caprini?.total != null ? [`Caprini ${caprini.total}${caprini.band ? ` (${caprini.band.label})` : ''}.`] : []),
    ...vte.map(p => { show(p.line.text); return lineOut(p.line); }),
  ];
  if (vteBullets.length) sections.push({ kind: 'plan', title: 'DVT prophylaxis', bullets: vteBullets });

  // 10. Pressure injury care.
  const braden = reading.scoreMap.braden;
  const pressure = inHeading(picks, /^pressure care/i);
  const pressureBullets = [
    braden?.total != null ? `Braden ${braden.total}${braden.max != null ? `/${braden.max}` : ''}${braden.band ? ` (${braden.band.label})` : ''}.` : 'Braden not scored.',
    ...pressure.map(p => { show(p.line.text); return lineOut(p.line); }),
  ];
  const immobile = ['bedbound', 'wheelchair'].includes(String(a['core.mobility'] ?? ''));
  const atRisk = (braden?.total != null && braden.total <= 18) || immobile;
  const bundleInPlan = pressure.some(p => /^(Surface|Skin Inspection|Keep Moving)/.test(p.line.text));
  if (atRisk && !bundleInPlan) {
    for (const x of SSKIN_BUNDLE.filter(b => b.name !== 'Nutrition / Hydration')) pressureBullets.push(`${x.name}: ${x.actions.slice(0, 2).join('; ')}`);
  }
  sections.push({ kind: 'plan', title: 'Pressure injury care', bullets: pressureBullets });

  // 11. Wound care and the approved dressing protocol.
  const wound = inHeading(picks, /wound care|dressing/i).filter(p => !p.line.rx);
  const protocol = approvedDressingProtocol(review);
  if (wound.length) sections.push({ kind: 'plan', title: 'Wound care', bullets: wound.map(p => { show(p.line.text); return lineOut(p.line); }) });
  if (protocol) {
    sections.push({
      kind: 'protocol', title: `Dressing protocol: ${protocol.phaseLabel} (${protocol.frequency.toLowerCase()})`,
      bullets: [
        ...protocol.steps.filter(s => !s.startsWith('──')).map(s => s.replace(/^[•\s]+/, '')),
        ...protocol.draftSteps.filter(s => !s.startsWith('──')).map(s => `DRAFT (indolent wound): ${s.replace(/^[•\s]+/, '')}`),
      ],
    });
    sections.push({
      kind: 'protocol', title: `Dressing materials to provide (${protocol.days} days, ${protocol.changes} change${protocol.changes === 1 ? '' : 's'})`,
      table: { headers: ['Item', 'Quantity'], rows: protocol.materials.map(m => [m.name, `${m.quantity} ${m.unit}${m.quantity === 1 ? '' : 's'}`]) },
      body: `Approved by ${protocol.approvedBy}, ${protocol.approvedAt.slice(0, 16).replace('T', ' ')}.`,
    });
  } else if (module.phases.includes('wound_review')) {
    sections.push({ kind: 'protocol', title: 'Dressing protocol', body: 'Dressing protocol not yet approved: approve it on the Review & sign step.' });
  }

  // 12. The rest of the plan, by heading.
  const SKIP = /^red flags|^investigat|^nutrition|^hydration|fluid|^pressure care|wound care|dressing|\bVTE\b|thrombo|blood clot|DVT/i;
  const groups = new Map<string, string[]>();
  for (const p of picks) {
    if (!live(p.line) || p.line.rx || p.line.continued || p.heading === ADDED_RX_HEADING || SKIP.test(p.heading)) continue;
    if (shown.has(key(p.line.text))) continue;
    shown.add(key(p.line.text));
    const list = groups.get(p.heading) ?? [];
    list.push(lineOut(p.line));
    groups.set(p.heading, list);
  }
  for (const [heading, items] of groups) sections.push({ kind: 'plan', title: heading, bullets: joinSamePrefix(items) });

  // 13. Follow-up, red flags, approval.
  const followUp = [
    ...(review.followUp ?? []).map(f => `${f.when}: ${withoutCitations(f.purpose)}`),
    ...plan.followUp.map(withoutCitations),
  ];
  if (followUp.length) sections.push({ kind: 'follow_up', title: 'Follow-up', bullets: [...new Set(followUp)] });
  const redFlags = inHeading(picks, /^red flags/i).map(p => withoutCitations(p.line.text));
  if (redFlags.length) sections.push({ kind: 'warning_signs', title: 'Return immediately if', bullets: redFlags });
  const cautions = plan.cautions.filter(c => !/^RED FLAG|barriers to healing/i.test(c)).map(withoutCitations);
  if (cautions.length) sections.push({ kind: 'plan', title: 'Cautions', bullets: [...new Set(cautions)] });

  const signed = review.status === 'signed';
  const signedBy = signed ? `${review.signedByName || 'the clinician'}${review.signedAt ? ` on ${review.signedAt.slice(0, 10)}` : ''}` : null;
  sections.push({
    kind: 'declaration', title: 'Approval',
    body: signedBy ? `Reviewed and signed by ${signedBy}.` : 'Draft until approved by a consultant.',
    signatures: signed ? undefined : ['Approving clinician'],
  });

  const day = i.date.toISOString().slice(0, 10);
  const safeName = (i.patient.name || 'patient').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return {
    title: 'CARE PLAN SUMMARY',
    subtitle: `${module.name} - ${phaseLabel}`,
    hospitalName: i.hospitalName || 'AstroHEALTH',
    patient: i.patient,
    meta: {
      Review: module.name,
      Date: day,
      Clinician: review.createdByName || '',
      Status: signed ? 'Signed' : review.status.replace(/_/g, ' '),
    },
    sections,
    fileName: `${module.id}-${phase}-${safeName}-${day}-summary.pdf`,
    audience: 'clinician',
    footer: signedBy ? `Reviewed and signed by ${signedBy}.` : 'Care plan summary: a draft until approved by a consultant.',
  };
}

// ── Drawing ─────────────────────────────────────────────────────────────────

/**
 * Drawn more compactly than the full record (9.5 pt text, tighter gaps), with
 * the same branded header, patient box and footer: a summary is read at the
 * bedside and should stay a few pages long.
 */
const BODY_PT = 9.5;
const LINE_MM = 4.2;

function text(doc: jsPDF, s: string, y: number, width: number, bullet: boolean): number {
  doc.setFont(PDF_FONTS.primary, 'normal');
  doc.setFontSize(BODY_PT);
  doc.setTextColor(0, 0, 0);
  const lines = doc.splitTextToSize(s, bullet ? width - 4 : width) as string[];
  let yy = y;
  lines.forEach((line, n) => {
    yy = checkNewPage(doc, yy, 8);
    if (bullet && n === 0) doc.text('-', PDF_MARGINS.left, yy);
    doc.text(line, PDF_MARGINS.left + (bullet ? 3.5 : 0), yy);
    yy += LINE_MM;
  });
  return yy;
}

const TITLE_MM = 8.8;
const SIGN_GAP_MM = 5;
export const signOffLine = (label: string) => `${label}: Name ____________________  Signature ____________________  Date __________`;

/** The height a section with signatures needs, drawn whole (heading, text, sign-off lines). */
function blockHeight(doc: jsPDF, s: ReviewDocSection, width: number): number {
  doc.setFont(PDF_FONTS.primary, 'normal');
  doc.setFontSize(BODY_PT);
  const lines = (s.body ? (doc.splitTextToSize(s.body, width) as string[]).length : 0)
    + (s.bullets ?? []).reduce((n, b) => n + (doc.splitTextToSize(b, width - 4) as string[]).length, 0);
  return TITLE_MM + lines * LINE_MM + (s.signatures?.length ?? 0) * (SIGN_GAP_MM + LINE_MM) + 2;
}

export function renderCarePlanSummary(d: ReviewDocument): jsPDF {
  const doc = createSafePDF('p', 'mm', 'a4');
  const width = doc.internal.pageSize.getWidth() - PDF_MARGINS.left * 2;
  let y = addBrandedHeader(doc, { title: d.title, subtitle: d.subtitle, hospitalName: d.hospitalName });
  y = addPatientInfoBox(doc, y, d.patient, Object.fromEntries(Object.entries(d.meta).filter(([, v]) => v)));
  y += 1;
  for (const s of d.sections) {
    y = checkNewPage(doc, y, s.signatures ? blockHeight(doc, s, width) : 16);
    doc.setFont(PDF_FONTS.primary, 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(0, 0, 0);
    doc.text(s.title.toUpperCase(), PDF_MARGINS.left, y + 4);
    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.2);
    doc.line(PDF_MARGINS.left, y + 5.2, PDF_MARGINS.left + width, y + 5.2);
    y += TITLE_MM;
    if (s.table) {
      autoTable(doc, {
        startY: y - 2.5, head: [s.table.headers], body: s.table.rows, theme: 'grid',
        styles: { font: PDF_FONTS.primary, fontSize: 8, cellPadding: 1.2, overflow: 'linebreak', textColor: [0, 0, 0], lineColor: [0, 0, 0], lineWidth: 0.15 },
        headStyles: { fillColor: [240, 240, 240], textColor: [0, 0, 0], fontStyle: 'bold' },
        margin: { left: PDF_MARGINS.left, right: PDF_MARGINS.left, bottom: 20 },
      });
      y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 4;
    }
    if (s.body) y = text(doc, s.body, y, width, false);
    for (const b of s.bullets ?? []) y = text(doc, b, y, width, true);
    // One sign-off line per signature (label, name, signature and date in a
    // row). The block's height was checked before its heading was drawn, so
    // it is never split from its heading.
    for (const label of s.signatures ?? []) {
      y += SIGN_GAP_MM;
      doc.setFont(PDF_FONTS.primary, 'normal');
      doc.setFontSize(BODY_PT);
      doc.text(signOffLine(label), PDF_MARGINS.left, y);
      y += LINE_MM;
    }
    y += 1.5;
  }
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p);
    addBrandedFooter(doc, p, pages, d.footer);
  }
  return doc;
}

/** Build and draw (for tests and sharing). */
export const getCarePlanSummaryPDFDoc = (i: CarePlanSummaryInput) => renderCarePlanSummary(buildCarePlanSummary(i));

/** Build, draw and download. */
export function exportCarePlanSummaryPDF(i: CarePlanSummaryInput): void {
  const d = buildCarePlanSummary(i);
  renderCarePlanSummary(d).save(d.fileName);
}
