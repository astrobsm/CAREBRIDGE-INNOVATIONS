/**
 * What the sickle cell ulcer review adds to its clinician PDF, after the
 * protocol report: the APPROVED drafted plan (a draft that is not approved is
 * never printed) and the 7-day meal plan from the practice's meal planner,
 * each day checked against the targets. Pure.
 */
import type { ProtocolDraft, ProtocolReport, ProtocolReportSection } from '../../clinical/procedureReview/types';
import type { ScuResult } from './engine';
import { MEALS, scuMealPlan, shoppingList, weekGoals, type ScuMealPlan } from './mealDays';
import { CHEAPER_SWAPS } from './protocol';
import { HANDOUT_LANGUAGES, SCU_TASKS } from './draft';

const MEAL_HEAD = ['Day', 'Breakfast', 'Mid-morning', 'Lunch', 'Afternoon', 'Dinner', 'Day total'];

export function mealPlanSections(r: ScuResult, plan: ScuMealPlan | null = r.meals.sevenDayPlanAllowed ? scuMealPlan(r.meals) : null): ProtocolReportSection[] {
  if (!r.meals.sevenDayPlanAllowed) {
    return [{ title: '7-day meal plan', body: `No 7-day meal plan: ${r.meals.warnings[0] ?? 'the targets are not set yet.'}`, tone: 'info' }];
  }
  if (!plan) return [{ title: '7-day meal plan', body: 'The meal planner could not build a plan for these targets. Plan with a dietitian.', tone: 'warning' }];
  return [
    {
      title: '7-day meal plan',
      body: `Aimed at the middle of the energy target (${plan.aimKcal} kcal), with protein kept within ${plan.proteinRange[0]}–${plan.proteinRange[1]} g where the foods allow; each day is checked against the whole range. All figures are approximate.`,
      table: {
        headers: MEAL_HEAD,
        rows: plan.days.map((d, i) => [
          d.day,
          ...MEALS.map(k => d[k].items.map(it => `${it.name} (${it.qty})`).join(', ') || '-'),
          `${d.totalKcal} kcal, ${d.totalProtein} g protein. ${plan.checks[i].note}`,
        ]),
      },
    },
    {
      title: 'Shopping list, swaps and goals',
      bullets: [
        `Shopping list: ${shoppingList(plan).join(', ')}`,
        `Cheaper swaps: ${CHEAPER_SWAPS.join(', ')}`,
        ...weekGoals(r).map((g, i) => `Goal ${i + 1} this week: ${g}`),
      ],
    },
  ];
}

export function approvedDraftSections(d: ProtocolDraft | null | undefined): ProtocolReportSection[] {
  if (!d || d.status !== 'approved' || !d.approvedAt) return [];
  const task = SCU_TASKS.find(t => t.id === d.task);
  const lang = d.language ? HANDOUT_LANGUAGES.find(l => l.id === d.language)?.label : undefined;
  return [
    {
      title: `Drafted plan: ${task?.label ?? d.task}${lang ? ` (${lang})` : ''}`,
      body: `Drafted from the rules, edited and approved by ${d.approvedByName || 'the approving doctor'}${d.approvedRole ? ` (${d.approvedRole.replace(/_/g, ' ')})` : ''} on ${d.approvedAt.slice(0, 10)}.`,
      tone: 'ok',
    },
    ...d.sections.filter(s => s.text.trim()).map(s => ({ title: s.heading, body: s.text })),
  ];
}

/** The protocol report with the approved draft and the meal plan added. Pure. */
export function scuPdfProtocol(report: ProtocolReport, r: ScuResult, draft: ProtocolDraft | null | undefined, plan?: ScuMealPlan | null): ProtocolReport {
  return { ...report, sections: [...report.sections, ...approvedDraftSections(draft), ...mealPlanSections(r, plan)] };
}
