/**
 * Wound classification: Acute or Chronic first, then the wound type.
 *
 * One list for every module that classifies a wound (the Wound Monitor, the
 * public wound tool, follow-up wound entries, NPWT, the clerking examination
 * and the procedure-review wound assessment). The type list shown depends on
 * the chronicity chosen, so an acute wound is picked from injuries and a
 * chronic wound from ulcers and non-healing wounds.
 *
 * Acute: a wound expected to heal in an orderly way and on time (most within
 * about 4-6 weeks): injuries, burns, surgical and acute infective wounds.
 * Chronic: a wound that has failed to progress through healing in that time,
 * usually because of an underlying disease (ulcers of the diabetic foot,
 * pressure, venous, arterial, haematological, neoplastic, infective and
 * inflammatory causes).
 *
 * Each type also carries a `code`, the coarse aetiology the older modules and
 * the decision rules already understand (venous, diabetic, pressure ...), so
 * those keep working whichever wording was picked.
 *
 * Sources: Nursing Standard and StatPearls definitions of acute and chronic
 * wounds; Dermatologic Therapy 2013 "Atypical ulcers" (PMID 23742283);
 * Wounds 2022 "Understanding zebras: atypical wounds"; NPIAP 2019 pressure
 * injury staging; IWGDF 2023 diabetic foot classification.
 */

import type { OptionGroup } from './anatomy';

export type WoundChronicity = 'acute' | 'chronic';

/** The coarse aetiology codes used by the decision rules (procedure review). */
export type WoundAetiologyCode =
  | 'traumatic' | 'surgical' | 'burn' | 'pressure' | 'venous' | 'arterial'
  | 'mixed' | 'diabetic' | 'infective' | 'malignant' | 'radiation' | 'atypical';

interface TypeGroup {
  label: string;
  /** Code for every option in the group unless overridden. */
  code: WoundAetiologyCode;
  options: string[];
  /** Per-option code overrides. */
  codes?: Record<string, WoundAetiologyCode>;
}

const ACUTE: TypeGroup[] = [
  {
    label: 'Mechanical trauma',
    code: 'traumatic',
    options: [
      'Abrasion / graze', 'Laceration', 'Incised wound (cut)', 'Machete / cut injury',
      'Stab / puncture wound', 'Crush injury', 'Avulsion injury', 'Degloving injury — open',
      'Closed degloving (Morel-Lavallée lesion)', 'Skin tear', 'Contusion with skin breakdown',
      'Open fracture wound', 'Traumatic amputation', 'Mangled extremity',
      'Road traffic injury (car / motorcycle)', 'Fall injury', 'Assault injury',
      'Industrial / machinery injury', 'Blast injury', 'Gunshot wound', 'Impalement injury',
      'Fingertip / nail-bed injury', 'Scalp injury',
    ],
  },
  {
    label: 'Bites and stings',
    code: 'traumatic',
    options: [
      'Dog bite', 'Human bite', 'Other animal bite', 'Snake bite (envenomation)',
      'Scorpion sting', 'Insect bite or sting',
    ],
  },
  {
    label: 'Burns and cold injury',
    code: 'burn',
    options: [
      'Flame burn', 'Scald', 'Contact burn', 'Chemical burn', 'Electrical burn',
      'Lightning injury', 'Friction burn', 'Petrol / fuel burn', 'Explosion burn',
      'Sunburn', 'Acute radiation burn', 'Frostbite / cold injury',
    ],
    codes: { 'Acute radiation burn': 'radiation', 'Frostbite / cold injury': 'traumatic' },
  },
  {
    label: 'Surgical and procedural',
    code: 'surgical',
    options: [
      'Clean surgical incision', 'Surgical wound healing by secondary intention',
      'Wound dehiscence', 'Surgical site infection', 'Skin graft donor site',
      'Skin graft recipient site', 'Flap donor site', 'Flap recipient site',
      'Post-debridement wound', 'Post-excision defect', 'Post-tumour excision defect',
      'Contracture release defect', 'Fasciotomy wound', 'Fresh amputation stump',
      'Open abdomen / laparostomy', 'Stoma or fistula wound', 'Drain site',
      'Pilonidal excision wound', 'Post incision and drainage of abscess',
    ],
    codes: { 'Surgical site infection': 'infective', 'Post incision and drainage of abscess': 'infective' },
  },
  {
    label: 'Acute infection',
    code: 'infective',
    options: [
      'Abscess', 'Necrotising fasciitis', "Fournier's gangrene", 'Gas gangrene',
      'Pyomyositis', 'Cellulitis with skin breakdown', 'Infected traumatic wound',
      'Post-injection abscess', 'Septic arthritis drainage wound',
    ],
  },
  {
    label: 'Other acute',
    code: 'traumatic',
    options: [
      'Extravasation injury', 'Injection injury', 'Device-related injury',
      'Tourniquet injury', 'Plaster or cast injury',
      'Traditional or native treatment injury', 'Self-inflicted injury',
      'Acute limb ischaemia skin loss', 'SJS / TEN skin loss', 'Purpura fulminans skin loss',
    ],
    codes: {
      'Acute limb ischaemia skin loss': 'arterial',
      'SJS / TEN skin loss': 'atypical',
      'Purpura fulminans skin loss': 'atypical',
    },
  },
];

const CHRONIC: TypeGroup[] = [
  {
    label: 'Diabetic foot',
    code: 'diabetic',
    options: [
      'Diabetic foot ulcer — neuropathic', 'Diabetic foot ulcer — ischaemic',
      'Diabetic foot ulcer — neuroischaemic', 'Diabetic foot — infected',
      'Diabetic foot — gangrene', 'Charcot foot ulcer', 'Diabetic foot post-amputation wound',
    ],
  },
  {
    label: 'Neuropathic (not diabetic)',
    // Managed like a pressure wound: offloading is the treatment.
    code: 'pressure',
    options: [
      'Leprosy (Hansen’s) neuropathic ulcer', 'Spinal cord injury neuropathic ulcer',
      'Spina bifida neuropathic ulcer', 'Alcohol-related neuropathic ulcer',
      'Other neuropathic ulcer',
    ],
  },
  {
    label: 'Pressure',
    code: 'pressure',
    options: [
      'Pressure injury — stage 1', 'Pressure injury — stage 2', 'Pressure injury — stage 3',
      'Pressure injury — stage 4', 'Pressure injury — unstageable',
      'Deep tissue pressure injury', 'Medical device–related pressure injury',
      'Mucosal pressure injury',
    ],
  },
  {
    label: 'Venous and lymphatic',
    code: 'venous',
    options: [
      'Venous leg ulcer', 'Post-traumatic venous ulcer', 'Post-thrombotic venous ulcer',
      'Lipodermatosclerosis ulcer', 'Lymphoedema-related ulcer', 'Lymphorrhoea wound',
    ],
  },
  {
    label: 'Arterial and mixed',
    code: 'arterial',
    options: [
      'Arterial (ischaemic) ulcer', 'Mixed arterial–venous ulcer',
      'Hypertensive ischaemic ulcer (Martorell)', 'Thromboangiitis obliterans (Buerger’s) ulcer',
      'Cholesterol embolism ulcer', 'Calciphylaxis', 'Chronic limb-threatening ischaemia — gangrene',
    ],
    codes: { 'Mixed arterial–venous ulcer': 'mixed', Calciphylaxis: 'atypical' },
  },
  {
    label: 'Haematological',
    code: 'atypical',
    options: [
      'Sickle cell leg ulcer', 'Thalassaemia ulcer', 'Hereditary spherocytosis ulcer',
      'Polycythaemia / thrombocythaemia ulcer', 'Cryoglobulinaemia ulcer',
    ],
  },
  {
    label: 'Post-traumatic and post-surgical',
    code: 'traumatic',
    options: [
      'Chronic non-healing traumatic wound', 'Non-healing surgical wound',
      'Unstable scar ulcer', 'Chronic unhealed burn wound', 'Post-burn contracture ulcer',
      'Wound over exposed bone, tendon or hardware', 'Chronic osteomyelitis sinus / ulcer',
      'Chronic amputation stump ulcer', 'Chronic pilonidal sinus', 'Chronic sinus or fistula',
    ],
    codes: {
      'Non-healing surgical wound': 'surgical',
      'Chronic unhealed burn wound': 'burn',
      'Post-burn contracture ulcer': 'burn',
      'Chronic osteomyelitis sinus / ulcer': 'infective',
      'Chronic pilonidal sinus': 'surgical',
      'Chronic sinus or fistula': 'surgical',
    },
  },
  {
    label: 'Neoplastic',
    code: 'malignant',
    options: [
      "Marjolin's ulcer", 'Squamous cell carcinoma ulcer', 'Basal cell carcinoma ulcer',
      'Melanoma ulcer', 'Kaposi sarcoma ulcer', 'Cutaneous lymphoma ulcer',
      'Dermatofibrosarcoma ulcer', 'Fungating breast cancer wound',
      'Fungating tumour / skin metastasis',
    ],
  },
  {
    label: 'Chronic infection',
    code: 'infective',
    options: [
      'Buruli ulcer', 'Tropical (phagedenic) ulcer', 'Tuberculous ulcer (scrofuloderma)',
      'Atypical mycobacterial ulcer', 'Mycetoma (Madura foot)', 'Chromoblastomycosis',
      'Deep fungal infection ulcer', 'Cutaneous leishmaniasis', 'Yaws ulcer',
      'Syphilitic ulcer (gumma)', 'Chronic infected wound',
    ],
  },
  {
    label: 'Inflammatory and autoimmune',
    code: 'atypical',
    options: [
      'Pyoderma gangrenosum', 'Vasculitic ulcer', 'Rheumatoid ulcer', 'Lupus (SLE) ulcer',
      'Systemic sclerosis / digital ulcer', 'Antiphospholipid syndrome ulcer',
      'Livedoid vasculopathy', 'Necrobiosis lipoidica ulcer', 'Hidradenitis suppurativa wound',
      'Panniculitis ulcer', 'Bullous disease erosion (pemphigus / pemphigoid)',
      'Epidermolysis bullosa wound',
    ],
  },
  {
    label: 'Other chronic',
    code: 'atypical',
    options: [
      'Chronic radiation ulcer', 'Drug-induced ulcer (e.g. hydroxyurea)', 'Warfarin skin necrosis',
      'Injecting drug use ulcer', 'Keloid ulceration', 'Factitious / self-inflicted wound',
      'Idiopathic non-healing ulcer',
    ],
    codes: { 'Chronic radiation ulcer': 'radiation' },
  },
];

const toOptionGroups = (g: TypeGroup[]): OptionGroup[] => g.map(x => ({ label: x.label, options: x.options }));

/** Acute wound types, grouped, for GroupedSelect. */
export const ACUTE_WOUND_TYPES: OptionGroup[] = toOptionGroups(ACUTE);
/** Chronic wound types, grouped, for GroupedSelect. */
export const CHRONIC_WOUND_TYPES: OptionGroup[] = toOptionGroups(CHRONIC);

export const WOUND_CHRONICITIES: { value: WoundChronicity; label: string; hint: string }[] = [
  { value: 'acute', label: 'Acute', hint: 'Injury, burn, surgical or acute infective wound, expected to heal in order and on time' },
  { value: 'chronic', label: 'Chronic', hint: 'Ulcer or wound failing to heal (about 4–6 weeks or more), usually from an underlying disease' },
];

/** The wound-type groups for a chronicity. */
export function woundTypesFor(chronicity: WoundChronicity | '' | undefined | null): OptionGroup[] {
  return chronicity === 'acute' ? ACUTE_WOUND_TYPES : chronicity === 'chronic' ? CHRONIC_WOUND_TYPES : [];
}

const INDEX = new Map<string, { chronicity: WoundChronicity; code: WoundAetiologyCode; group: string }>();
for (const [chronicity, groups] of [['acute', ACUTE], ['chronic', CHRONIC]] as const) {
  for (const g of groups) {
    for (const o of g.options) INDEX.set(o.toLowerCase(), { chronicity, code: g.codes?.[o] ?? g.code, group: g.label });
  }
}

/**
 * Older stored values (the previous wound-type lists, cause lists and codes),
 * so a wound recorded before this change still reads as acute or chronic.
 */
const LEGACY: Record<string, { chronicity: WoundChronicity; code: WoundAetiologyCode }> = {
  // Wound Monitor's former type list
  'burn': { chronicity: 'acute', code: 'burn' },
  'pressure injury': { chronicity: 'chronic', code: 'pressure' },
  'venous ulcer': { chronicity: 'chronic', code: 'venous' },
  'diabetic foot ulcer': { chronicity: 'chronic', code: 'diabetic' },
  'surgical wound': { chronicity: 'acute', code: 'surgical' },
  'traumatic wound': { chronicity: 'acute', code: 'traumatic' },
  'flap': { chronicity: 'acute', code: 'surgical' },
  'necrotizing fasciitis': { chronicity: 'acute', code: 'infective' },
  // Codes used by the follow-up, NPWT and review modules
  'surgical': { chronicity: 'acute', code: 'surgical' },
  'traumatic': { chronicity: 'acute', code: 'traumatic' },
  'acute_traumatic': { chronicity: 'acute', code: 'traumatic' },
  'surgical_dehiscence': { chronicity: 'acute', code: 'surgical' },
  'post_operative': { chronicity: 'acute', code: 'surgical' },
  'burn_wound': { chronicity: 'acute', code: 'burn' },
  'pressure_ulcer': { chronicity: 'chronic', code: 'pressure' },
  'pressure': { chronicity: 'chronic', code: 'pressure' },
  'diabetic_ulcer': { chronicity: 'chronic', code: 'diabetic' },
  'diabetic': { chronicity: 'chronic', code: 'diabetic' },
  'venous_ulcer': { chronicity: 'chronic', code: 'venous' },
  'venous': { chronicity: 'chronic', code: 'venous' },
  'arterial_ulcer': { chronicity: 'chronic', code: 'arterial' },
  'arterial': { chronicity: 'chronic', code: 'arterial' },
  'mixed': { chronicity: 'chronic', code: 'mixed' },
  'chronic_wound': { chronicity: 'chronic', code: 'atypical' },
  'malignant': { chronicity: 'chronic', code: 'malignant' },
};

export interface WoundTypeInfo {
  chronicity: WoundChronicity;
  code: WoundAetiologyCode;
  /** The group heading, for listed types. */
  group?: string;
}

/** What is known about a stored wound type (new list, or an older value), or null. */
export function woundTypeInfo(type: string | undefined | null): WoundTypeInfo | null {
  const k = String(type ?? '').trim().toLowerCase();
  if (!k) return null;
  return INDEX.get(k) ?? LEGACY[k] ?? null;
}

/** Acute or chronic for a stored type, or null when it cannot be told (free text). */
export function chronicityOf(type: string | undefined | null): WoundChronicity | null {
  return woundTypeInfo(type)?.chronicity ?? null;
}

/** The coarse aetiology code for a type; free text falls back to the chronicity's default. */
export function aetiologyCodeOf(type: string | undefined | null, chronicity?: WoundChronicity | null): WoundAetiologyCode {
  return woundTypeInfo(type)?.code ?? (chronicity === 'chronic' ? 'atypical' : 'traumatic');
}

/** The older app-wide WoundType enum (src/types), for records that still use it. */
export function legacyWoundType(code: WoundAetiologyCode):
  'surgical' | 'traumatic' | 'pressure_ulcer' | 'diabetic_ulcer' | 'venous_ulcer' | 'arterial_ulcer' | 'burn' | 'other' {
  switch (code) {
    case 'surgical': return 'surgical';
    case 'traumatic': return 'traumatic';
    case 'pressure': return 'pressure_ulcer';
    case 'diabetic': return 'diabetic_ulcer';
    case 'venous': case 'mixed': return 'venous_ulcer';
    case 'arterial': return 'arterial_ulcer';
    case 'burn': return 'burn';
    default: return 'other';
  }
}

/** "Chronic · Sickle cell leg ulcer", for lists and reports. */
export function woundClassLabel(chronicity: WoundChronicity | '' | null | undefined, type: string | null | undefined): string {
  const c = chronicity || chronicityOf(type);
  const head = c === 'acute' ? 'Acute' : c === 'chronic' ? 'Chronic' : '';
  return [head, type?.trim()].filter(Boolean).join(' · ');
}

/** Every listed type, both chronicities. */
export function allWoundTypes(): string[] {
  return [...ACUTE, ...CHRONIC].flatMap(g => g.options);
}
