/**
 * Which investigation-catalogue test a value field asks for, so the field can
 * offer "Request" beside "Not available" (owner, 25 Dec 2026: Request only
 * for fields that match a catalogue test; every value field gets "Not
 * available"; bedside measures such as ABPI, weight, pain and blood pressure
 * stay for the clinic and get no Request).
 *
 * Deliberately explicit, not a fuzzy match on the label: matching labels
 * against the whole catalogue (scribe/catalogMatch) sent "Tissue expander"
 * to a fungal culture and "Ankle pressure" to a soft-tissue ultrasound. A
 * field is requestable only when one rule below names it, by field id or by a
 * plain label. The test (fieldRequests.test.ts) checks every code exists in
 * the catalogue.
 */
import { INVESTIGATION_CATALOG, type CatalogItem } from '../../services/investigationRequestService';
import type { InvestigationCategory } from '../../types';

export interface RequestableField {
  id: string;
  label: string;
  /** 'number' | 'select' | … (encounter fields use `kind`, clerking questions `type`). */
  kind: string;
  unit?: string;
  /** Option labels (or values), to tell a test result from any other choice. */
  options?: string[];
}

export interface FieldTest {
  code: string;
  /** Extra detail for the request (e.g. the site of a scan). */
  modifiers?: Record<string, string>;
}

interface Rule {
  codes: Array<string | FieldTest>;
  /** The label names this test. */
  label: RegExp;
  /** …unless it also says this (usual / baseline values are history, not a test to order). */
  not?: RegExp;
  /** Number fields only (default), or choice fields too. */
  choice?: boolean;
}

/** Field ids (full id) that ask for a test, where the label alone is not specific enough. */
const BY_ID: Record<string, Array<string | FieldTest>> = {
  'core.wound_biopsy': ['histo_wound_edge'],
  'skin_graft.bioburden': ['wound_mcs'],
  'scalp_tumour_excision.ct': [{ code: 'ct_no_contrast', modifiers: { site: 'Head (bone windows)' } }],
  'scalp_tumour_excision.mri': [{ code: 'mri_gad', modifiers: { site: 'Head' } }],
  'scalp_reconstruction.bone_imaging': [{ code: 'ct_no_contrast', modifiers: { site: 'Head (bone windows)' } }],
  'soft_tissue_lesion_excision.ultrasound': ['us_soft_lump'],
  'soft_tissue_lesion_excision.mri': [{ code: 'mri_gad', modifiers: { site: 'Soft tissue lesion' } }],
  'vascular_anomaly.imaging': ['us_doppler'],
  'melanoma_wle.node_fna': ['fnac'],
  'melanoma_wle.nodal_us': ['us_lymph_nodes'],
  'breast_and_body_contouring.breast_imaging': ['us_breast'],
  // Clinical calculators (critical care), ids "calc.<calculator>.<field>"
  'calc.sicklecell.hbs': ['hb_genotype'],
  // Limb salvage (diabetic foot), ids "limb_salvage.<field>"
  'limb_salvage.fbs': ['fbg'],
  'limb_salvage.mri': ['mri_osteo'],
  'limb_salvage.bone_biopsy': ['bone_biopsy_culture'],
  'limb_salvage.xray': ['xr_foot_ap', 'xr_foot_lat', 'xr_foot_obl'],
  // Surgical fitness sheet results, ids "fitness.<LAB_META key>" (labels the rules do not name)
  'fitness.wbc': ['wbc'],
  'fitness.lymph': ['fbc'],
  'fitness.hbsPercent': ['hb_genotype'],
  'fitness.pt': ['pt'],
  'fitness.apttRatio': ['aptt'],
  'fitness.fibrinogen': ['fibrinogen'],
  'fitness.bleedingTime': ['bt'],
  'fitness.tc': ['tc'],
  'fitness.ldl': ['ldl'],
  'fitness.hdl': ['hdl'],
  'fitness.tg': ['tg'],
  // Encounter page guided history (diabetic foot): "Glycaemic control" is HbA1c bands, "Not known" asks for one
  'glycaemic_control': ['hba1c'],
  // Transfusion request (ids "transfusion.<field>")
  'transfusion.hb': ['hb'],
  'transfusion.platelets': ['platelets'],
  'transfusion.inr': ['inr'],
};

/** Field ids that never offer Request even when a label rule would match. */
const NEVER: RegExp = /(^|\.)(abpi|abpi_left|abpi_right|usual_hb|baseline_)|(^|\.)(ptControl|apttControl)$/;

/** A label about a past or usual value is history to record, not a test to order now. */
const HISTORY_LABEL = /\b(usual|baseline|steady[- ]state|previous|last known|at diagnosis)\b/i;

const RULES: Rule[] = [
  // Haematology
  { codes: ['hb'], label: /^(haemoglobin|hemoglobin|hb)\b/i, not: /usual|steady|baseline|a1c|carboxy|genotype|electrophoresis|\bhbs\b|\bhbf\b/i },
  { codes: ['hb_genotype'], label: /^hbf\b|fetal haemoglobin|haemoglobin f\b|genotype|electrophoresis/i },
  { codes: ['pcv'], label: /haematocrit|hematocrit|\bpcv\b/i },
  { codes: ['platelets'], label: /^platelets?\b/i },
  { codes: ['wbc'], label: /white (blood )?cell count|^wbc\b/i, not: /synovial|csf|urine|ascit|pleural/i },
  { codes: ['inr'], label: /^inr\b/i },
  { codes: ['aptt'], label: /\baptt\b/i },
  { codes: ['esr'], label: /^esr\b|erythrocyte sedimentation/i },
  { codes: ['crp'], label: /^crp\b|c-reactive/i },
  { codes: ['procalcitonin'], label: /procalcitonin/i },
  { codes: ['ferritin'], label: /^(serum )?ferritin\b/i },
  { codes: ['g6pd'], label: /\bg6pd\b/i },
  { codes: ['reticulocytes'], label: /reticulocyte|^retics?\b/i, not: /index/i },
  { codes: ['cohb'], label: /carboxy ?ha?emoglobin|\bcohb\b/i },
  { codes: ['ddimer', 'fibrinogen'], label: /d-?dimer.*fibrinogen|fibrinogen.*d-?dimer/i, choice: true },
  { codes: ['ddimer'], label: /^d-?dimer\b/i, choice: true },
  // Biochemistry
  { codes: ['hba1c'], label: /\bhba1c\b/i },
  { codes: ['fbg'], label: /fasting.*glucose/i },
  { codes: ['rbg'], label: /\bglucose\b/i, not: /urine|csf|tolerance|fasting|^capillary/i },
  { codes: ['prealbumin'], label: /prealbumin|transthyretin/i },
  { codes: ['albumin'], label: /^(serum )?albumin\b/i, not: /urine|creatinine|ratio/i },
  { codes: ['acr'], label: /^urine albumin|albuminuria|albumin.?(\/|to )?creatinine|\bacr\b/i, choice: true },
  { codes: ['total_protein'], label: /^total protein\b/i },
  { codes: ['creatinine'], label: /\bcreatinine\b/i, not: /clearance|ratio|\bacr\b|protein|urine/i },
  { codes: ['egfr'], label: /\begfr\b/i },
  { codes: ['urea'], label: /^(blood |serum )?urea\b/i, not: /nitrogen|urine/i },
  { codes: ['electrolytes'], label: /^(serum )?(sodium|potassium|chloride|bicarbonate)\b|^electrolytes\b/i },
  { codes: ['calcium'], label: /^(serum )?calcium\b/i, not: /ionised|ionized|urine|score/i },
  { codes: ['phosphate'], label: /^(serum )?phosphate\b/i },
  { codes: ['magnesium'], label: /^(serum )?magnesium\b/i },
  { codes: ['uric_acid'], label: /uric acid|^urate\b/i },
  { codes: ['tbil'], label: /bilirubin/i, not: /direct|conjugated|urine/i },
  { codes: ['alt'], label: /^alt\b/i },
  { codes: ['ast'], label: /^ast\b/i },
  { codes: ['alp'], label: /^alp\b|alkaline phosphatase/i },
  { codes: ['lactate'], label: /\blactate\b/i, not: /dehydrogenase/i },
  { codes: ['amylase'], label: /^(serum )?amylase\b/i },
  { codes: ['lipase'], label: /^(serum )?lipase\b/i },
  { codes: ['vitd'], label: /vitamin d\b|25-?oh/i },
  { codes: ['ldh'], label: /\bldh\b|lactate dehydrogenase/i },
  { codes: ['zinc'], label: /^(serum |plasma )?zinc\b/i, not: /dose|supplement|already|\bon\b/i },
  { codes: ['b12'], label: /\bb12\b/i },
  { codes: ['folate'], label: /^(serum |red cell )?folate\b/i },
  { codes: ['troponin'], label: /troponin/i },
  // Imaging and other tests recorded as a choice ("Not done" / "Not tested" among the options)
  { codes: ['duplex_ven'], label: /venous duplex|duplex.*vein|venous doppler/i, choice: true },
  { codes: ['duplex_art'], label: /arterial duplex|duplex.*arter/i, choice: true },
  { codes: ['xr_foot_ap', 'xr_foot_lat', 'xr_foot_obl'], label: /x-?ray (of )?the foot|foot x-?ray/i, choice: true },
  { codes: ['cxr_pa'], label: /chest x-?ray|^cxr\b/i, choice: true },
  { codes: ['ecg_12'], label: /^ecg\b|electrocardiogram/i, choice: true },
  { codes: ['tte'], label: /^echo(cardiogram|cardiography)?\b/i, choice: true },
  { codes: ['tbi'], label: /toe (systolic )?pressure|toe-brachial/i },
  { codes: ['tcpo2'], label: /tcpo2|transcutaneous oxygen/i },
  { codes: ['wound_mcs'], label: /wound swab|bed microbiology/i, choice: true },
  { codes: ['urinalysis'], label: /^urinalysis|urine dipstick/i, choice: true },
  { codes: ['hiv'], label: /^hiv\b/i, choice: true },
  { codes: ['hbsag'], label: /hbsag|hepatitis b surface/i, choice: true },
];

/** A choice field that records a test result offers among its options that it was not done or is awaited. */
const TEST_LIKE = /not done|not tested|not measured|not checked|not performed|pending|awaited|not yet done|needed, not done/i;

const norm = (t: string | FieldTest): FieldTest => (typeof t === 'string' ? { code: t } : t);

/** The catalogue tests this field asks for, or null when it offers no Request. */
export function requestTestsFor(field: RequestableField): FieldTest[] | null {
  if (NEVER.test(field.id)) return null;
  const explicit = BY_ID[field.id];
  if (explicit) return explicit.map(norm);
  const isNumber = field.kind === 'number';
  const isChoice = field.kind === 'select' || field.kind === 'multiselect';
  if (!isNumber && !isChoice) return null;
  if (isChoice && !(field.options ?? []).some(o => TEST_LIKE.test(o))) return null;
  const label = field.label.trim();
  if (HISTORY_LABEL.test(label)) return null;
  const rule = RULES.find(r => (isNumber || r.choice) && r.label.test(label) && !(r.not && r.not.test(label)));
  return rule ? rule.codes.map(norm) : null;
}

/** A value field: one whose answer is a measured or tested value (numbers, and test results recorded as a choice). */
export function isValueField(field: RequestableField): boolean {
  if (field.kind === 'number') return true;
  return !!requestTestsFor(field);
}

export interface CatalogEntry { category: InvestigationCategory; group: string; item: CatalogItem }

let INDEX: Map<string, CatalogEntry> | null = null;
/** The catalogue item for a code (first occurrence), or undefined. */
export function catalogEntry(code: string): CatalogEntry | undefined {
  if (!INDEX) {
    INDEX = new Map();
    for (const c of INVESTIGATION_CATALOG) for (const g of c.groups) for (const item of g.items) {
      if (!INDEX.has(item.code)) INDEX.set(item.code, { category: c.category, group: g.group, item });
    }
  }
  return INDEX.get(code);
}

/** Every code the rules can produce, for the catalogue test. */
export const ALL_RULE_CODES: string[] = [...new Set([
  ...Object.values(BY_ID).flat().map(t => norm(t).code),
  ...RULES.flatMap(r => r.codes.map(t => norm(t).code)),
])];

/** Modifiers a field records for a code (the site of a scan), by field id, for the request. */
export function modifiersFor(fieldId: string, code: string): Record<string, string> | undefined {
  return BY_ID[fieldId]?.map(norm).find(t => t.code === code)?.modifiers;
}
