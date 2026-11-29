/**
 * Stage 5/6: the nutrition planner page's 7-day plan, preparation, shopping
 * list and PDF, all on the engine (docs/NUTRITION_ENGINE.md).
 *
 *   buildPlannerPrefill()     patient record → planner form
 *   generateWeek()            form → engine targets → optimiser week (refer / blocked / infeasible / draft)
 *   shoppingList(), recipeCards(), recipeIngredientsFor()
 *   buildMealPlanPdfModel()   the PDF as data; pdfRender.ts lays it out
 */

export * from './patientPrefill';
export * from './weeklyPlan';
export * from './shopping';
export * from './pdfModel';
