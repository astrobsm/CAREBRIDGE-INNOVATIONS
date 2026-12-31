/**
 * The engine's result as the protocol's answer, in its section 13 order:
 *
 *   1 Red flags: present, absent, or cannot tell, and why
 *   2 Summary: 3 lines at most
 *   3 Main output for the task (evaluation, plan table, trend, meals, fluids)
 *   4 Missing information that would change the plan
 *   5 Uncertainties and evidence labels
 *   6 Next review date and who is responsible
 *   7 Sign-off line
 *
 * Plain data (title / body / bullets / table), drawn by the review form and
 * the clinician PDF alike.
 */
import type { ProtocolReport, ProtocolReportSection } from '../../clinical/procedureReview/types';
import {
  ABPI_BANDS, FLUID_TABLE_SOURCE, LOCAL_FOODS, MEAL_RULES, MONITORING_TABLE, SCU_BASIS_LABELS,
  SCU_PROTOCOL_LABEL, SCU_PROTOCOL_SOURCE, STATUS_TABLE,
} from './protocol';
import { AREA_METHOD_LABEL, type ScuResult } from './engine';

export interface ScuReportOptions {
  /** The red-flag question was answered (a finding ticked, or "none"), or a temperature was recorded. */
  redFlagsAsked: boolean;
  /** The ulcer has healed: show the after-healing plan (section 11). */
  healed: boolean;
}

const yn = (b: boolean | null) => (b == null ? '-' : b ? 'Yes' : 'No');
const n = (v: number) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 100) / 100));

export function scuProtocolReport(r: ScuResult, o: ScuReportOptions): ProtocolReport {
  const s: ProtocolReportSection[] = [];

  // 1. Red flags
  if (r.redFlags.length) {
    s.push({
      title: '1. Red flags: PRESENT',
      tone: 'danger',
      body: 'Routine planning is stopped until the clinician has responded.',
      table: { headers: ['Finding', 'Why', 'Action today'], rows: r.redFlags.map(f => [f.finding, f.why, f.action]) },
    });
  } else {
    s.push({
      title: o.redFlagsAsked ? '1. Red flags: absent' : '1. Red flags: cannot tell',
      tone: o.redFlagsAsked ? 'ok' : 'warning',
      body: o.redFlagsAsked
        ? 'None of the same-day findings was recorded, and no recorded value crosses a red-flag threshold.'
        : 'The red-flag findings were not asked and no temperature was recorded. Check them before anything else.',
    });
  }

  // 2. Summary
  s.push({ title: '2. Summary', bullets: r.summary.slice(0, 3) });

  // 3. Main output
  if (r.numbersWithheldReason) s.push({ title: 'Doses and targets', tone: 'warning', body: r.numbersWithheldReason });
  s.push({
    title: '3a. Evaluation pathway',
    table: { headers: ['Step', 'Result'], rows: r.evaluation.map(e => [e.step, e.result]) },
  });
  s.push({
    title: '3b. ABPI and compression',
    table: {
      headers: ['ABPI', 'Meaning for compression [General]'],
      rows: (Object.keys(ABPI_BANDS) as (keyof typeof ABPI_BANDS)[]).map(k => [`${k === r.abpi.band ? '> ' : ''}${ABPI_BANDS[k].range}`, ABPI_BANDS[k].meaning]),
    },
    bullets: [`Left leg: ${r.abpi.left.arithmetic}`, `Right leg: ${r.abpi.right.arithmetic}`],
  });
  s.push({ title: '3c. Problem list', bullets: r.problems });
  s.push({
    title: '3d. Tests',
    bullets: [
      `Today: ${r.tests.today.length ? r.tests.today.join('; ') : 'none'}`,
      `Within 2 weeks: ${r.tests.twoWeeks.join('; ')}`,
      `If available: ${r.tests.ifAvailable.join('; ')}`,
    ],
  });
  s.push({
    title: r.planningStopped ? '3e. Treatment plan (routine items on hold until the red flag is answered)' : '3e. Treatment plan',
    tone: r.planningStopped ? 'warning' : undefined,
    table: { headers: ['Problem', 'Action', 'Who', 'When', 'Basis'], rows: r.plan.map(p => [p.problem, p.action, p.who, p.when, `[${p.basis}]`]) },
  });

  // Trend (section 8)
  const t = r.trend;
  const trendBullets = [
    t.arithmeticFirst ? `From the first visit: ${t.arithmeticFirst}` : null,
    t.arithmeticPreviousFromFirst ? `Previous visit, from the first visit: ${t.arithmeticPreviousFromFirst}` : null,
    ...t.notes,
    t.status ? `Status ${t.status.toUpperCase()}: ${t.statusReasons.join('; ')}` : null,
  ].filter((x): x is string => !!x);
  s.push({
    title: '3f. Monitoring and trend',
    tone: t.status === 'red' ? 'danger' : t.status === 'amber' ? 'warning' : t.status === 'green' ? 'ok' : undefined,
    ...(t.rows.length ? {
      table: {
        headers: ['Date', 'Area cm²', 'Method', '% from first', 'Pain rest / dressing', 'Exudate', 'Infection', 'Compression', 'Weight', 'Protein / fluid met'],
        rows: t.rows.map(row => [
          row.date, n(row.areaCm2), AREA_METHOD_LABEL[row.method], row.pctFromFirst == null ? '-' : `${n(row.pctFromFirst)}%`,
          `${row.painRest ?? '-'} / ${row.painDressing ?? '-'}`, row.exudate ?? '-', yn(row.infection), yn(row.compressionWorn),
          row.weightKg == null ? '-' : `${n(row.weightKg)} kg`, `${yn(row.proteinTargetMet)} / ${yn(row.fluidTargetMet)}`,
        ]),
      },
    } : { body: 'No measurement yet. Measure on the wound monitor, or enter length × width.' }),
    bullets: [
      ...trendBullets,
      ...MONITORING_TABLE.map(m => `${m.when}: ${m.what}`),
      `Green: ${STATUS_TABLE.green.definition}. Amber: ${STATUS_TABLE.amber.definition}. Red: ${STATUS_TABLE.red.definition}.`,
    ],
  });

  // Meals (section 9)
  const m = r.meals;
  s.push({
    title: '3g. Meal targets',
    tone: m.gate === 'targets' ? undefined : 'warning',
    bullets: [
      ...m.warnings,
      ...m.arithmetic,
      ...m.lines,
      `Protein foods: ${LOCAL_FOODS.protein}`,
      `Energy foods: ${LOCAL_FOODS.energy}`,
      `Vegetables: ${LOCAL_FOODS.vegetables}`,
      `Fruit: ${LOCAL_FOODS.fruit}`,
      `Healthy fats: ${LOCAL_FOODS.fats}`,
      ...MEAL_RULES,
    ],
  });

  // Fluids (section 10)
  const f = r.fluids;
  s.push({
    title: '3h. Hydration plan',
    tone: f.gate === 'target' ? undefined : 'warning',
    bullets: [
      ...(f.gate === 'target' && f.litres ? [`Target: ${f.litres[0]}–${f.litres[1]} L a day (${FLUID_TABLE_SOURCE}).`] : []),
      ...f.reasons,
      ...f.arithmetic,
      ...(f.schedule.length ? [`Timed cups (lower end): ${f.schedule.join('; ')}`] : []),
      ...f.lines,
    ],
  });

  if (o.healed) s.push({ title: '3i. After healing', bullets: r.afterHealing });

  // 4–7
  s.push({ title: '4. Missing information', tone: r.missing.length ? 'warning' : 'ok', bullets: r.missing.length ? r.missing.map(x => `${x}: not provided`) : ['None of the starred items is missing.'] });
  s.push({
    title: '5. Uncertainties and evidence labels',
    bullets: [
      ...r.uncertainties,
      ...(Object.keys(SCU_BASIS_LABELS) as (keyof typeof SCU_BASIS_LABELS)[]).map(k => `[${k}] ${SCU_BASIS_LABELS[k]}`),
    ],
  });
  s.push({
    title: '6. Next review',
    body: `${r.nextReview.days === 0 ? 'Today' : r.nextReview.date} (${r.nextReview.why}). Responsible: ${r.nextReview.who}.`,
  });
  s.push({ title: '7. Sign-off', body: r.signOff });

  return { title: SCU_PROTOCOL_LABEL, source: SCU_PROTOCOL_SOURCE, sections: s, planningStopped: r.planningStopped, numbers: r.numbers };
}
