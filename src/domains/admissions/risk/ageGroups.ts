/**
 * Which risk tool fits the patient's age, and why. Pure.
 *
 *   VTE            under 18 → paediatric VTE risk factors; 18 and over → Caprini
 *                  (Caprini was derived and validated in adults. NICE NG89
 *                  covers 16 and over, so a 16–17-year-old can be switched to
 *                  Caprini with the override.)
 *   Pressure       under 21 days → neonatal skin check (no validated neonatal
 *                  score is built in: see tools.ts); 21 days to under 8 years →
 *                  Braden Q (Quigley & Curley 1996, validated 21 days–8 years);
 *                  8 and over → Braden (the app's BRADEN_FROM_YEARS)
 *   Nutrition      under 18 → STRONGkids (Hulst 2010, 1 month–18 years); 18
 *                  and over → MUST (BAPEN, adults); 65 and over → MUST plus
 *                  MNA-SF (Kaiser 2009, validated in people 65 and over)
 *   Falls          under 18 → Humpty Dumpty (Hill-Rodriguez 2009, paediatric
 *                  inpatients); 18 and over → Morse (Morse 1989, adults)
 *
 * An unknown age gets the adult tools, with the reason saying so.
 */

export type AgeGroup = 'neonate' | 'infant' | 'child' | 'adolescent' | 'adult' | 'older_adult' | 'unknown';

export const AGE_GROUP_LABEL: Record<AgeGroup, string> = {
  neonate: 'Neonate (under 28 days)',
  infant: 'Infant (28 days to under 1 year)',
  child: 'Child (1 to 12 years)',
  adolescent: 'Adolescent (13 to 17 years)',
  adult: 'Adult (18 to 64 years)',
  older_adult: 'Older adult (65 and over)',
  unknown: 'Age not recorded',
};

export interface PatientAge {
  days: number;
  /** Whole months. */
  months: number;
  /** Whole years (calendar, as on a birthday). */
  years: number;
}

/** Age from the date of birth, by the calendar (a birthday counts on the day). Null without a valid date. */
export function ageFromDob(dob: unknown, now: Date = new Date()): PatientAge | null {
  if (dob == null || dob === '') return null;
  const d = dob instanceof Date ? dob : new Date(String(dob));
  if (Number.isNaN(d.getTime()) || d.getTime() > now.getTime()) return null;
  const days = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000);
  let months = (now.getFullYear() - d.getFullYear()) * 12 + (now.getMonth() - d.getMonth());
  if (now.getDate() < d.getDate()) months -= 1;
  months = Math.max(0, months);
  return { days, months, years: Math.floor(months / 12) };
}

export function ageGroupOf(age: PatientAge | null): AgeGroup {
  if (!age) return 'unknown';
  if (age.days < 28) return 'neonate';
  if (age.years < 1) return 'infant';
  if (age.years < 13) return 'child';
  if (age.years < 18) return 'adolescent';
  if (age.years < 65) return 'adult';
  return 'older_adult';
}

/** "3 days", "5 months", "7 years". */
export function ageText(age: PatientAge | null): string {
  if (!age) return 'age not recorded';
  if (age.days < 28) return `${age.days} day${age.days === 1 ? '' : 's'}`;
  if (age.years < 2) return `${age.months} month${age.months === 1 ? '' : 's'}`;
  return `${age.years} years`;
}

export type VteTool = 'caprini' | 'paedVte';
export type PressureTool = 'braden' | 'bradenQ' | 'neonatalSkin';
export type NutritionTool = 'must' | 'strongKids';
export type FallsTool = 'morse' | 'humptyDumpty';

export interface ToolChoice<T extends string> { tool: T; reason: string }

export interface ToolSelection {
  ageGroup: AgeGroup;
  vte: ToolChoice<VteTool>;
  pressure: ToolChoice<PressureTool>;
  nutrition: ToolChoice<NutritionTool>;
  /** Added for older adults: MNA-SF alongside MUST. */
  nutritionExtra?: ToolChoice<'mnaSf'>;
  falls: ToolChoice<FallsTool>;
}

/** Braden Q from 21 days (Quigley & Curley 1996). */
export const BRADEN_Q_FROM_DAYS = 21;
/** Adult Braden from 8 years (src/domains/riskScores/planLines.ts BRADEN_FROM_YEARS). */
export const BRADEN_FROM_YEARS = 8;
export const ADULT_FROM_YEARS = 18;
export const MNA_SF_FROM_YEARS = 65;

export function selectTools(age: PatientAge | null): ToolSelection {
  const ageGroup = ageGroupOf(age);
  if (!age) {
    const why = 'Age not recorded: adult tool. Record the date of birth so the right tool is chosen.';
    return {
      ageGroup,
      vte: { tool: 'caprini', reason: why },
      pressure: { tool: 'braden', reason: why },
      nutrition: { tool: 'must', reason: why },
      falls: { tool: 'morse', reason: why },
    };
  }
  const t = ageText(age);
  const child = age.years < ADULT_FROM_YEARS;
  const vte: ToolChoice<VteTool> = child
    ? { tool: 'paedVte', reason: `${t}: Caprini is validated in adults only. Paediatric VTE risk factors instead (most children need early mobilisation and hydration only).` }
    : { tool: 'caprini', reason: `${t}: adult — Caprini.` };
  const pressure: ToolChoice<PressureTool> = age.days < BRADEN_Q_FROM_DAYS
    ? { tool: 'neonatalSkin', reason: `${t}: under 21 days — Braden Q is validated from 21 days. Neonatal skin and device check instead.` }
    : age.years < BRADEN_FROM_YEARS
      ? { tool: 'bradenQ', reason: `${t}: 21 days to 8 years — Braden Q (adds tissue perfusion and oxygenation).` }
      : { tool: 'braden', reason: `${t}: 8 years and over — Braden.` };
  const nutrition: ToolChoice<NutritionTool> = child
    ? { tool: 'strongKids', reason: `${t}: MUST is for adults. STRONGkids (1 month to 18 years)${age.months < 1 ? ' — not validated under 1 month: use with the neonatal team\'s judgement' : ''}.` }
    : { tool: 'must', reason: `${t}: adult — MUST.` };
  const nutritionExtra: ToolChoice<'mnaSf'> | undefined = age.years >= MNA_SF_FROM_YEARS
    ? { tool: 'mnaSf', reason: `${t}: 65 and over — MNA-SF as well (validated in older people).` }
    : undefined;
  const falls: ToolChoice<FallsTool> = child
    ? { tool: 'humptyDumpty', reason: `${t}: under 18 — Humpty Dumpty Falls Scale.` }
    : { tool: 'morse', reason: `${t}: adult — Morse Fall Scale.` };
  return { ageGroup, vte, pressure, nutrition, ...(nutritionExtra ? { nutritionExtra } : {}), falls };
}

/** The alternatives a clinician may switch to, per domain. */
export const TOOL_ALTERNATIVES = {
  vte: ['caprini', 'paedVte'] as VteTool[],
  pressure: ['braden', 'bradenQ', 'neonatalSkin'] as PressureTool[],
  nutrition: ['must', 'strongKids'] as NutritionTool[],
  falls: ['morse', 'humptyDumpty'] as FallsTool[],
};
