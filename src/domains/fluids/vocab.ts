/**
 * Every dropdown on the fluid chart, in one place: what can be given, what
 * can come out, and how an output looks and smells. Ids are stored; labels
 * are shown. "Other" always allows free text.
 */
import type { FluidCategory, IntakeCategory, OutputCategory } from './types';

export interface Option { id: string; label: string }

const o = (id: string, label: string): Option => ({ id, label });

export const IV_FLUIDS: Option[] = [
  o('normal_saline', '0.9% sodium chloride (normal saline)'),
  o('ringers_lactate', "Ringer's lactate / Hartmann's"),
  o('dextrose_5', '5% dextrose'),
  o('dextrose_10', '10% dextrose'),
  o('dextrose_saline', 'Dextrose-saline (4.3% dextrose in 0.18% saline)'),
  o('dextrose_5_saline', '5% dextrose in 0.9% saline'),
  o('darrows', "Darrow's solution"),
  o('colloid', 'Colloid / gelatin (e.g. Gelofusine)'),
  o('whole_blood', 'Whole blood'),
  o('packed_cells', 'Packed red cells'),
  o('plasma_ffp', 'Plasma / FFP'),
  o('platelets', 'Platelets'),
  o('albumin', 'Albumin'),
  o('other', 'Other'),
];

export const IV_DRUG_TYPES: Option[] = [
  o('drug_infusion', 'IV drug in fluid'),
  o('flush', 'Flush'),
  o('other', 'Other'),
];

export const ORAL_FLUIDS: Option[] = [
  o('water', 'Water'),
  o('pap', 'Pap / akamu'),
  o('tea', 'Tea'),
  o('ors', 'ORS'),
  o('milk', 'Milk'),
  o('soup', 'Soup / broth'),
  o('juice', 'Juice'),
  o('soft_drink', 'Soft drink'),
  o('other', 'Other'),
];

export const ENTERAL_TYPES: Option[] = [
  o('ng_feed', 'NG feed'),
  o('peg_feed', 'PEG feed'),
  o('water_flush', 'Water flush'),
  o('other', 'Other'),
];

export const URINE_ROUTES: Option[] = [
  o('voided', 'Voided'),
  o('catheter', 'Catheter'),
  o('nephrostomy', 'Nephrostomy'),
];

export const URINE_COLOURS: Option[] = [
  o('clear', 'Clear'),
  o('pale_straw', 'Pale straw'),
  o('straw', 'Straw'),
  o('dark_yellow', 'Dark yellow'),
  o('amber', 'Amber'),
  o('orange', 'Orange'),
  o('brown_cola', 'Brown / cola'),
  o('pink', 'Pink'),
  o('red', 'Red (haematuria)'),
  o('cloudy', 'Cloudy'),
];

export const URINE_ODOURS: Option[] = [
  o('none', 'None / normal'),
  o('offensive', 'Offensive / foul'),
  o('sweet', 'Sweet / fruity'),
  o('ammonia', 'Ammonia'),
];

export const URINE_CHARACTER: Option[] = [
  o('none', 'Nothing seen'),
  o('clots', 'Clots'),
  o('sediment', 'Sediment'),
  o('debris', 'Debris'),
];

export const DRAIN_CHARACTER: Option[] = [
  o('serous', 'Serous'),
  o('serosanguineous', 'Serosanguineous'),
  o('haemoserous', 'Haemoserous'),
  o('frank_blood', 'Frank blood'),
  o('purulent', 'Purulent'),
  o('bilious', 'Bilious'),
  o('chylous', 'Chylous (milky)'),
  o('faeculent', 'Faeculent'),
];

export const SIMPLE_ODOURS: Option[] = [
  o('none', 'None'),
  o('offensive', 'Offensive'),
];

export const VOMIT_CHARACTER: Option[] = [
  o('clear', 'Clear'),
  o('bilious', 'Bilious'),
  o('coffee_ground', 'Coffee-ground'),
  o('bloody', 'Bloody'),
  o('faeculent', 'Faeculent'),
  o('food', 'Food'),
];

export const NG_CHARACTER: Option[] = [
  o('clear', 'Clear'),
  o('bilious', 'Bilious'),
  o('coffee_ground', 'Coffee-ground'),
  o('bloody', 'Bloody'),
  o('faeculent', 'Faeculent'),
];

export const STOOL_CHARACTER: Option[] = [
  o('formed', 'Formed'),
  o('soft', 'Soft'),
  o('loose', 'Loose'),
  o('watery', 'Watery'),
  o('melaena', 'Melaena'),
  o('bloody', 'Bloody'),
  o('rice_water', 'Rice-water'),
];

export const EXUDATE_CHARACTER: Option[] = [
  o('serous', 'Serous'),
  o('serosanguineous', 'Serosanguineous'),
  o('haemoserous', 'Haemoserous'),
  o('purulent', 'Purulent'),
];

export const BLOOD_LOSS_SOURCES: Option[] = [
  o('wound', 'Wound'),
  o('surgical', 'Surgical / theatre'),
  o('gi', 'Gastrointestinal'),
  o('other', 'Other'),
];

/** Which characteristic dropdowns an entry of this kind offers. */
export interface CharacteristicFields {
  colour?: Option[];
  odour?: Option[];
  character?: Option[];
  /** Offer a "clots" tick. */
  clots?: boolean;
}

export interface CategoryDef {
  id: FluidCategory;
  label: string;
  /** The "type" dropdown (fluid given, or source). */
  types?: Option[];
  typesLabel?: string;
  routes?: Option[];
  /** Ask for the drain / site name. */
  named?: boolean;
  /** Volumes are usually estimated. */
  estimated?: boolean;
  characteristics?: CharacteristicFields;
  /** Counted as an ongoing abnormal loss for the next day's replacement. */
  abnormalLoss?: boolean;
}

export const INTAKE_CATEGORIES: CategoryDef[] = [
  { id: 'iv_fluid', label: 'IV fluid', types: IV_FLUIDS, typesLabel: 'Fluid' },
  { id: 'iv_drug', label: 'IV drug / flush volume', types: IV_DRUG_TYPES, typesLabel: 'Type' },
  { id: 'oral', label: 'Oral', types: ORAL_FLUIDS, typesLabel: 'Drink' },
  { id: 'enteral', label: 'NG / PEG feed', types: ENTERAL_TYPES, typesLabel: 'Feed' },
  { id: 'other_in', label: 'Other intake' },
];

export const OUTPUT_CATEGORIES: CategoryDef[] = [
  { id: 'urine', label: 'Urine', routes: URINE_ROUTES, characteristics: { colour: URINE_COLOURS, odour: URINE_ODOURS, character: URINE_CHARACTER, clots: true } },
  { id: 'drain', label: 'Drain', named: true, abnormalLoss: true, characteristics: { character: DRAIN_CHARACTER, odour: SIMPLE_ODOURS } },
  { id: 'vomit', label: 'Vomit', abnormalLoss: true, characteristics: { character: VOMIT_CHARACTER } },
  { id: 'ng_aspirate', label: 'NG aspirate', abnormalLoss: true, characteristics: { character: NG_CHARACTER } },
  { id: 'stool', label: 'Stool', estimated: true, abnormalLoss: true, characteristics: { character: STOOL_CHARACTER, odour: SIMPLE_ODOURS } },
  { id: 'exudate', label: 'Wound / burn exudate', named: true, estimated: true, abnormalLoss: true, characteristics: { character: EXUDATE_CHARACTER, odour: SIMPLE_ODOURS } },
  { id: 'blood_loss', label: 'Blood loss', types: BLOOD_LOSS_SOURCES, typesLabel: 'Source', estimated: true },
  { id: 'other_out', label: 'Other output' },
];

export const ALL_CATEGORIES: CategoryDef[] = [...INTAKE_CATEGORIES, ...OUTPUT_CATEGORIES];

export const categoryDef = (id: FluidCategory | string): CategoryDef | undefined => ALL_CATEGORIES.find(c => c.id === id);

export const INTAKE_IDS = INTAKE_CATEGORIES.map(c => c.id) as IntakeCategory[];
export const OUTPUT_IDS = OUTPUT_CATEGORIES.map(c => c.id) as OutputCategory[];
/** Ongoing abnormal losses: replaced the next day (urine and blood loss are not). */
export const ABNORMAL_LOSS_IDS = OUTPUT_CATEGORIES.filter(c => c.abnormalLoss).map(c => c.id) as OutputCategory[];

export const QUICK_VOLUMES = [50, 100, 200, 250, 500, 1000] as const;
export const BAG_VOLUMES = [100, 250, 500, 1000] as const;

/** Label of a stored id within a list; free text comes back as it is. */
export function labelOf(list: Option[] | undefined, id?: string): string {
  if (!id) return '';
  return list?.find(x => x.id === id)?.label ?? id;
}

/** "IV fluid · Ringer's lactate / Hartmann's" or "Drain · Right thigh drain". */
export function entryLabel(e: { category: string; fluidType?: string; site?: string; route?: string }): string {
  const def = categoryDef(e.category);
  const parts = [def?.label ?? e.category];
  if (e.site) parts.push(e.site);
  if (e.fluidType) parts.push(labelOf(def?.types, e.fluidType));
  if (e.route) parts.push(labelOf(def?.routes, e.route).toLowerCase());
  return parts.filter(Boolean).join(' · ');
}

/** "Amber, offensive, clots" from an entry's characteristics. */
export function characteristicsText(e: { category: string; characteristics?: { colour?: string; odour?: string; character?: string; clots?: boolean; notes?: string } }): string {
  const c = e.characteristics;
  if (!c) return '';
  const f = categoryDef(e.category)?.characteristics;
  return [
    c.colour && labelOf(f?.colour, c.colour),
    c.character && c.character !== 'none' && labelOf(f?.character, c.character),
    c.odour && c.odour !== 'none' && `${labelOf(f?.odour, c.odour).toLowerCase()} odour`,
    c.clots && 'clots',
    c.notes,
  ].filter(Boolean).join(', ');
}
