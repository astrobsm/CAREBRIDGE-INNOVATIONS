/**
 * Batch 4b differential rules, joined for differentials.ts, and the existing
 * rules strengthened for the remaining specialties (specialty audit batch 4b,
 * 30 Nov 2026).
 *
 * Existing rules keep their ids and labels (saved clerkings reference them).
 * An extension ADDS supporting / opposing findings; where it gives
 * investigations or management, those replace the earlier short lists with
 * the current-guidance version (which keeps their content).
 */
import type { DifferentialRule } from './types';
import { OBGYN_DIFFERENTIALS, PAEDIATRIC_DIFFERENTIALS } from './differentialsPaedsObs';
import { DERMATOLOGY_DIFFERENTIALS, PSYCHIATRY_DIFFERENTIALS, SKIN_MIND_EXTENSIONS } from './differentialsSkinMind';
import { ENT_DIFFERENTIALS, EYE_DIFFERENTIALS, HEAD_NECK_EXTENSIONS } from './differentialsHeadNeck';
import { ONCOLOGY_DIFFERENTIALS, UROLOGY_DIFFERENTIALS, URO_ONC_EXTENSIONS } from './differentialsUroOnc';
import { IMCI_DANGER } from './modulesSpecialties';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);

const PX = 'exam.paed_exam';
const OBX = 'exam.obs_exam';
const GYX = 'exam.gyn_exam';

export const SPECIALTY_DIFFERENTIALS: DifferentialRule[] = [
  ...PAEDIATRIC_DIFFERENTIALS,
  ...OBGYN_DIFFERENTIALS,
  ...DERMATOLOGY_DIFFERENTIALS,
  ...PSYCHIATRY_DIFFERENTIALS,
  ...ENT_DIFFERENTIALS,
  ...EYE_DIFFERENTIALS,
  ...UROLOGY_DIFFERENTIALS,
  ...ONCOLOGY_DIFFERENTIALS,
];

export interface RuleExtension { supports?: Sup[]; against?: Sup[]; investigations?: string[]; management?: string[] }

/** Several extension maps for the same rule are concatenated (supports / against), later lists win for investigations / management. */
function mergeExtensions(...maps: Record<string, RuleExtension>[]): Record<string, RuleExtension> {
  const out: Record<string, RuleExtension> = {};
  for (const m of maps) for (const [id, e] of Object.entries(m)) {
    const p = out[id] ?? {};
    out[id] = {
      supports: [...(p.supports ?? []), ...(e.supports ?? [])],
      against: [...(p.against ?? []), ...(e.against ?? [])],
      investigations: e.investigations ?? p.investigations,
      management: e.management ?? p.management,
    };
  }
  return out;
}

const CORE_EXTENSIONS: Record<string, RuleExtension> = {
  // ── Paediatrics: the malaria, meningitis and tetanus rules read the child's findings ──
  malaria: { supports: [s('c.pa_malaria_test', 'Positive', 4, 'Malaria test positive'), s('c.pa_net', 'No', 1, 'No treated bed net')] },
  severe_malaria: { supports: [
    s('c.pa_danger', IMCI_DANGER.slice(1), 2, 'IMCI danger sign with fever'),
    s('c.pa_malaria_test', 'Positive', 2, 'Malaria test positive'),
    s(`${PX}.px_pallor`, 'Severe pallor', 2, 'Severe pallor (severe anaemia)'),
  ] },
  meningitis: { supports: [
    s(`${PX}.px_meningeal`, ['Neck stiffness', 'Bulging fontanelle', 'Kernig / Brudzinski positive'], 4, 'Meningeal signs'),
    s('c.pa_meningism', 'Yes', 3, 'Neck stiffness / bulging fontanelle / irritable when handled'),
    s('exam.addon_paediatric_exam.paed_ex_fontanelle', 'Bulging', 3, 'Bulging fontanelle'),
  ] },
  tetanus: { supports: [
    s('c.nn_spasms', 'Yes', 5, 'Newborn stopped sucking, with stiffness or spasms (neonatal tetanus)'),
    s('c.nn_cord', 'Traditional substance (ash, dung, herbs, toothpaste)', 2, 'Traditional cord application'),
    s('c.nn_mother_td', 'No', 1, 'Mother not immunised against tetanus'),
  ] },
  // ── O&G: ectopic pregnancy and miscarriage (NICE NG126, 2023) ──
  ectopic_pregnancy: {
    supports: [
      s('c.oa_pain_site', ['One side of the lower abdomen', 'Shoulder-tip pain'], 3, 'One-sided or shoulder-tip pain'),
      s('c.oa_bleed_pain', 'With one-sided lower abdominal pain', 2, 'Bleeding with one-sided pain'),
      s(`${OBX}.obx_scan`, 'Empty uterus with an adnexal mass or free fluid', 5, 'Empty uterus with an adnexal mass / free fluid'),
      s(`${OBX}.obx_hcg`, 'Positive', 2, 'Positive pregnancy test'),
      s(`${GYX}.gyx_bimanual`, ['Cervical motion tenderness', 'Adnexal tenderness', 'Adnexal mass'], 2, 'Cervical motion / adnexal tenderness or mass'),
      s('c.ob_previous', 'Previous ectopic pregnancy', 1, 'Previous ectopic pregnancy'),
      s('c.gy_sti_risk', 'Previous STI / PID', 1, 'Previous PID'),
      d('tachycardia', 1, 'Tachycardia'),
    ],
    investigations: ['Urine pregnancy test in every woman of reproductive age with abdominal pain or bleeding; serum β-hCG (48-hour change) and transvaginal ultrasound (NICE NG126, 2023)', 'FBC, group and crossmatch, rhesus status'],
    management: ['Unstable or rupture suspected: resuscitate and emergency laparotomy / laparoscopy (salpingectomy) — do not wait for a scan', 'Stable: laparoscopic salpingectomy, or methotrexate if hCG under 1500 IU/L, no heartbeat, unruptured and able to attend follow-up (NICE NG126)', 'Anti-D for a rhesus-negative woman having surgery; urgent gynaecology referral'],
  },
  miscarriage: {
    supports: [
      s('c.oa_bleeding', ['Spotting', 'Lighter than a period', 'Heavier than a period / clots', 'Soaking a pad every hour / fainting'], 2, 'Bleeding in early pregnancy'),
      s('c.oa_tissue', 'Yes', 2, 'Passed tissue'),
      s(`${OBX}.obx_speculum`, ['Os open', 'Products in the os'], 3, 'Open os / products in the os'),
      s(`${OBX}.obx_scan`, ['Intrauterine sac — no heartbeat / empty sac', 'Retained products'], 3, 'Non-viable pregnancy / retained products'),
      s(`${OBX}.obx_hcg`, 'Positive', 1, 'Positive pregnancy test'),
    ],
    investigations: ['Urine / serum β-hCG and transvaginal ultrasound (viability, retained products, exclude ectopic); FBC, group and save, rhesus status (NICE NG126, 2023)'],
    management: ['Threatened (os closed, viable): reassure and rescan; vaginal progesterone if bleeding with a previous miscarriage (NICE NG126, 2023)', 'Incomplete or missed: expectant care, misoprostol or manual vacuum aspiration (WHO 2022); remove products from the os if bleeding heavily (cervical shock)', 'Anti-D if rhesus negative with surgical management or after 12 weeks; ask about fever and unsafe procedures (septic abortion)'],
  },
};

export const SPECIALTY_RULE_EXTENSIONS: Record<string, RuleExtension> = mergeExtensions(CORE_EXTENSIONS, SKIN_MIND_EXTENSIONS, HEAD_NECK_EXTENSIONS, URO_ONC_EXTENSIONS);

/** The rules with the extensions above applied (pure; ids and labels unchanged). */
export function withSpecialtyRuleExtensions(rules: Record<string, DifferentialRule>): Record<string, DifferentialRule> {
  const out: Record<string, DifferentialRule> = { ...rules };
  for (const [id, e] of Object.entries(SPECIALTY_RULE_EXTENSIONS)) {
    const r = out[id];
    if (!r) continue;
    out[id] = {
      ...r,
      supports: [...r.supports, ...(e.supports ?? [])],
      ...(e.against?.length || r.against ? { against: [...(r.against ?? []), ...(e.against ?? [])] } : {}),
      investigations: e.investigations ?? r.investigations,
      management: e.management ?? r.management,
    };
  }
  return out;
}
