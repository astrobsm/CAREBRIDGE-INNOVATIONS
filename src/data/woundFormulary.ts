/**
 * The unit's wound formulary: the products this practice keeps and uses,
 * and when each is the right one (owner-confirmed, December 2026).
 *
 *   Wound-Clex spray        cleansing at every dressing change
 *   Wound-care honey gauze  primary dressing for slough, wet or infected beds
 *   Hera wound gel          primary dressing for dry beds
 *   Coban bandage           secondary (retention); no stretch over an ischaemic limb
 *   Stopain spray           analgesia before a painful change (pain 4/10 or more)
 *
 * Lavage in theatre stays normal saline.
 *
 * Every place that SUGGESTS or RECORDS a dressing reads this one list, so the
 * review, the wound monitor, the plan pick-lists and the care-plan advice name
 * the same products. Reference and teaching text that describes dressing
 * classes (alginate, foam, hydrocolloid…) is left as it is: it explains, it
 * does not recommend.
 *
 * Pure data and pure functions: no UI, no database.
 */

export type FormularyRole = 'cleansing' | 'primary' | 'secondary' | 'analgesia';

/** The state of the wound bed the dressing is chosen for. */
export type WoundBedState = 'dry' | 'slough' | 'wet' | 'infected';

export interface FormularyProduct {
  id: string;
  /** The product as it is named in the unit. */
  name: string;
  role: FormularyRole;
  /** For primary dressings: the bed states it is chosen for. */
  forBeds: WoundBedState[];
  /** When and how it is used, in one line. */
  use: string;
  /** For the patient's plan, in plain words. */
  plain: string;
  /** Shown with every suggestion of the product. */
  cautions: string[];
}

/** Pain score (0–10) at or above which Stopain is offered before the change. */
export const STOPAIN_PAIN_THRESHOLD = 4;

/** Theatre lavage is not a formulary product: it stays normal saline. */
export const THEATRE_LAVAGE = 'Normal saline';

export const COBAN_CAUTION = 'No stretch over an ischaemic limb: apply Coban without tension, or not at all, where perfusion is poor.';

export const WOUND_FORMULARY: readonly FormularyProduct[] = [
  {
    id: 'wound_clex',
    name: 'Wound-Clex spray',
    role: 'cleansing',
    forBeds: [],
    use: 'Cleanse the wound and surrounding skin at every dressing change.',
    plain: 'Wound-Clex cleaning spray',
    cautions: [],
  },
  {
    id: 'honey_gauze',
    name: 'Wound-care honey gauze',
    role: 'primary',
    forBeds: ['slough', 'wet', 'infected'],
    use: 'Primary dressing for a sloughy, wet or infected wound bed.',
    plain: 'a honey gauze dressing (Wound-care honey gauze)',
    cautions: [],
  },
  {
    id: 'hera_gel',
    name: 'Hera wound gel',
    role: 'primary',
    forBeds: ['dry'],
    use: 'Primary dressing for a dry wound bed.',
    plain: 'Hera wound gel',
    cautions: [],
  },
  {
    id: 'coban',
    name: 'Coban self-adherent bandage',
    role: 'secondary',
    forBeds: [],
    use: 'Secondary dressing to hold the primary dressing in place.',
    plain: 'a Coban stretch bandage over the dressing',
    cautions: [COBAN_CAUTION],
  },
  {
    id: 'stopain',
    name: 'Stopain spray',
    role: 'analgesia',
    forBeds: [],
    use: `Spray before a painful dressing change (pain ${STOPAIN_PAIN_THRESHOLD}/10 or more).`,
    plain: 'Stopain numbing spray before the dressing is changed',
    cautions: [],
  },
];

export const formularyProduct = (id: string): FormularyProduct | undefined => WOUND_FORMULARY.find(p => p.id === id);

/** The products of one role, in formulary order. */
export const formularyByRole = (role: FormularyRole): FormularyProduct[] => WOUND_FORMULARY.filter(p => p.role === role);

/** The products a dressing is recorded with (cleansing, primary, secondary): the quick picks. */
export const DRESSING_QUICK_PICKS: readonly FormularyProduct[] = WOUND_FORMULARY.filter(p => p.role !== 'analgesia');

// ── Bed state ───────────────────────────────────────────────────────────────

export interface BedFindings {
  /** Tissue in the bed, in the wound monitor's words (epithelial, granulation, slough, necrotic, eschar). */
  tissueTypes?: readonly string[] | null;
  /** Non-viable (slough + necrosis) percentage, when measured. */
  sloughPct?: number | null;
  necroticPct?: number | null;
  escharPct?: number | null;
  /** none / light / moderate / heavy. */
  exudateAmount?: string | null;
  /** Clinically infected (local, spreading or systemic signs). */
  infected?: boolean | null;
}

/**
 * The bed states the findings show. More than one can hold (a sloughy, wet,
 * infected bed). A bed with none of slough, wet or infected is dry — but only
 * when something was recorded: no findings give no state.
 */
export function bedStatesFrom(f: BedFindings): WoundBedState[] {
  const out: WoundBedState[] = [];
  const tissue = (f.tissueTypes ?? []).map(t => String(t).toLowerCase());
  const nonviable = tissue.some(t => t === 'slough' || t === 'necrotic' || t === 'eschar')
    || (f.sloughPct ?? 0) > 0 || (f.necroticPct ?? 0) > 0 || (f.escharPct ?? 0) > 0;
  if (f.infected) out.push('infected');
  if (nonviable) out.push('slough');
  const exudate = (f.exudateAmount ?? '').toLowerCase();
  if (exudate === 'moderate' || exudate === 'heavy') out.push('wet');
  const recorded = tissue.length > 0 || !!exudate || f.infected != null || f.sloughPct != null || f.necroticPct != null || f.escharPct != null;
  if (!out.length && recorded) out.push('dry');
  return out;
}

// ── Suggestion ──────────────────────────────────────────────────────────────

export interface DressingSuggestionInput {
  /** The bed states (see bedStatesFrom). Empty: no primary dressing is suggested. */
  beds: readonly WoundBedState[];
  /** Pain score 0–10 at this visit. */
  painScore?: number | null;
  /** Poor perfusion / arterial disease: Coban's caution is raised as a warning. */
  ischaemic?: boolean;
}

export interface SuggestedProduct {
  product: FormularyProduct;
  /** Why it is suggested here. */
  why: string;
}

export interface DressingSuggestion {
  cleanse: SuggestedProduct;
  primary: SuggestedProduct[];
  secondary: SuggestedProduct[];
  /** Stopain, when the pain score is at or above the threshold. */
  analgesia: SuggestedProduct[];
  /** Cautions for the suggested products; Coban's is first when the limb is ischaemic. */
  cautions: string[];
}

const BED_LABEL: Record<WoundBedState, string> = { dry: 'dry', slough: 'sloughy', wet: 'wet', infected: 'infected' };

/**
 * The formulary products for a wound: always Wound-Clex to cleanse; the
 * primary dressing by bed state (honey gauze for any slough, wet or infected
 * bed; Hera gel for a dry one); Coban to secure it; Stopain before the change
 * when pain is 4/10 or more.
 */
export function suggestDressings(input: DressingSuggestionInput): DressingSuggestion {
  const cleanse = formularyProduct('wound_clex')!;
  const honey = formularyProduct('honey_gauze')!;
  const gel = formularyProduct('hera_gel')!;
  const coban = formularyProduct('coban')!;
  const stopain = formularyProduct('stopain')!;
  const beds = [...new Set(input.beds)];

  const primary: SuggestedProduct[] = [];
  const honeyBeds = beds.filter(b => honey.forBeds.includes(b));
  if (honeyBeds.length) primary.push({ product: honey, why: `${honeyBeds.map(b => BED_LABEL[b]).join(', ')} bed` });
  else if (beds.includes('dry')) primary.push({ product: gel, why: 'dry bed' });

  const pain = typeof input.painScore === 'number' && Number.isFinite(input.painScore) ? input.painScore : null;
  const analgesia = pain !== null && pain >= STOPAIN_PAIN_THRESHOLD
    ? [{ product: stopain, why: `pain ${pain}/10 — spray before the change` }]
    : [];

  const cautions = input.ischaemic
    ? [`Ischaemic limb: ${COBAN_CAUTION}`]
    : [...coban.cautions];

  return {
    cleanse: { product: cleanse, why: 'every dressing change' },
    primary,
    secondary: [{ product: coban, why: 'to secure the primary dressing' }],
    analgesia,
    cautions,
  };
}

/** One line for a plan: "Cleanse with Wound-Clex spray; Wound-care honey gauze (sloughy bed); secure with Coban…". */
export function dressingPlanText(s: DressingSuggestion): string {
  const parts = [`Cleanse with ${s.cleanse.product.name}`];
  if (s.analgesia.length) parts.unshift(`${s.analgesia[0].product.name} before the change (${s.analgesia[0].why.split(' —')[0]})`);
  for (const p of s.primary) parts.push(`primary: ${p.product.name} (${p.why})`);
  for (const p of s.secondary) parts.push(`secure with ${p.product.name}`);
  return parts.join('; ');
}

/** Plain words for the patient's copy of the plan. */
export function dressingPlainText(s: DressingSuggestion): string {
  const parts: string[] = [];
  if (s.analgesia.length) parts.push(`${s.analgesia[0].product.plain}`);
  parts.push(`the wound is cleaned with ${s.cleanse.product.plain}`);
  for (const p of s.primary) parts.push(`covered with ${p.product.plain}`);
  for (const p of s.secondary) parts.push(`held with ${p.product.plain}`);
  return `${parts.join(', then ')}.`.replace(/^./, c => c.toUpperCase());
}

/**
 * Add a product to a free-text "dressing in use" value without repeating it:
 * "Hera wound gel" + Coban → "Hera wound gel + Coban self-adherent bandage".
 */
export function appendProduct(current: string | null | undefined, name: string): string {
  const text = (current ?? '').trim();
  if (!text) return name;
  if (text.toLowerCase().includes(name.toLowerCase())) return text;
  return `${text} + ${name}`;
}

/**
 * The whole formulary in one plan line, for advice given before the bed has
 * been described (e.g. a pressure-injury plan from its stage alone).
 */
export const FORMULARY_SUMMARY =
  `Unit wound formulary: cleanse with Wound-Clex spray; Wound-care honey gauze for a sloughy, wet or infected bed, Hera wound gel for a dry bed; secure with Coban (no stretch over an ischaemic limb); Stopain spray before the change when pain is ${STOPAIN_PAIN_THRESHOLD}/10 or more`;
