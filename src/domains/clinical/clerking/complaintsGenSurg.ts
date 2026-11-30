/**
 * General surgery, wound and burn presenting complaints (specialty audit
 * batch 3, 30 Nov 2026). Joined to the catalogue in complaints.ts (before the
 * condition templates add their fields), searchable by the lay terms,
 * abbreviations and Nigerian usage clinicians type ("typhoid perforation",
 * "red currant jelly", "gas cylinder explosion", "hot water burn").
 *
 * The existing "Abdominal pain", "Blood in vomit or stool", "Hernia",
 * "Anal pain / swelling", "Breast lump", "Thyroid", "Neck lump", wound and
 * burn complaints are kept (saved clerkings use their ids) and extended in
 * complaints.ts; these add the site- and condition-specific presentations a
 * consultant general surgeon triages by.
 */
import type { Complaint } from './types';

const c = (
  id: string, label: string, system: string, modules: string[], exams: string[],
  differentials: string[] = [], synonyms: string[] = [],
): Complaint => ({ id, label, system, modules, exams, differentials, synonyms });

const GI = 'Gastrointestinal';
const AB = ['pain', 'gastrointestinal', 'acute_abdo'];
const AB_EX = ['abdo_surgical', 'general_extra'];

export const GENSURG_COMPLAINTS: Complaint[] = [
  // ── Acute abdomen ─────────────────────────────────────────────────────────
  c('acute_abdomen', 'Acute abdomen — severe abdominal pain', GI, [...AB, 'fever'], [...AB_EX, 'hernia_exam', 'genital'],
    ['peritonitis', 'perforated_peptic_ulcer', 'typhoid_perforation', 'appendicitis', 'intestinal_obstruction', 'strangulated_hernia', 'acute_pancreatitis', 'acute_cholecystitis',
      'mesenteric_ischaemia', 'sigmoid_volvulus', 'aaa', 'ectopic_pregnancy', 'gynaecological_pain', 'ureteric_colic', 'diverticulitis', 'sepsis'],
    ['acute abdomen', 'peritonitis', 'severe tummy pain', 'surgical abdomen', 'perforation', 'burst ulcer', 'perforated ulcer']),
  c('rif_pain', 'Right lower abdominal pain (appendicitis?)', GI, [...AB, 'fever'], [...AB_EX, 'hernia_exam', 'genital'],
    ['appendicitis', 'appendix_mass_abscess', 'gynaecological_pain', 'ectopic_pregnancy', 'ureteric_colic', 'typhoid_perforation', 'abdominal_tb', 'intussusception', 'uti'],
    ['appendicitis', 'appendix', 'RIF pain', 'right iliac fossa pain', 'McBurney', 'appendix mass']),
  c('ruq_pain', 'Right upper abdominal pain (gallbladder / liver)', GI, [...AB, 'jaundice_hx', 'fever'], AB_EX,
    ['biliary_colic', 'acute_cholecystitis', 'cholangitis', 'choledocholithiasis', 'liver_abscess', 'hepatocellular_carcinoma', 'peptic_ulcer', 'acute_pancreatitis', 'pneumonia'],
    ['gallstones', 'cholecystitis', 'biliary colic', 'RUQ pain', 'liver abscess', 'amoebic liver abscess']),
  c('epigastric_pain', 'Upper abdominal (epigastric) pain — ulcer, pancreatitis', GI, AB, AB_EX,
    ['peptic_ulcer', 'perforated_peptic_ulcer', 'acute_pancreatitis', 'biliary_colic', 'acute_cholecystitis', 'gastric_cancer', 'acs'],
    ['ulcer pain', 'PUD', 'gastritis', 'pancreatitis', 'dyspepsia', 'epigastric pain', 'stomach ulcer']),
  c('lif_pain', 'Left lower abdominal pain', GI, AB, [...AB_EX, 'anorectal_exam'],
    ['diverticulitis', 'colorectal_cancer', 'ureteric_colic', 'gynaecological_pain', 'ectopic_pregnancy', 'sigmoid_volvulus'],
    ['diverticulitis', 'LIF pain', 'left iliac fossa pain']),
  c('bowel_obstruction', 'Distended abdomen, vomiting and no stool or wind (bowel obstruction)', GI, AB, [...AB_EX, 'hernia_exam', 'anorectal_exam'],
    ['intestinal_obstruction', 'adhesional_obstruction', 'strangulated_hernia', 'sigmoid_volvulus', 'obstructing_colorectal_cancer', 'intussusception', 'abdominal_tb', 'postop_ileus', 'ascaris_obstruction'],
    ['intestinal obstruction', 'bowel obstruction', 'volvulus', 'sigmoid volvulus', 'absolute constipation', 'adhesions', 'IO', 'not passing stool']),
  c('typhoid_perforation', 'Fever for days, then sudden severe abdominal pain (typhoid perforation?)', GI, [...AB, 'fever'], AB_EX,
    ['typhoid_perforation', 'peritonitis', 'perforated_peptic_ulcer', 'appendicitis', 'sepsis', 'malaria'],
    ['typhoid perforation', 'enteric perforation', 'ileal perforation', 'typhoid', 'enteric fever', 'typhoid ileal perforation']),
  c('child_abdomen', 'Child with abdominal pain, vomiting or blood in the stool', GI, [...AB, 'child_abdo'], [...AB_EX, 'hernia_exam', 'genital'],
    ['intussusception', 'appendicitis', 'ascaris_obstruction', 'strangulated_hernia', 'gastroenteritis', 'testicular_torsion', 'intestinal_obstruction', 'typhoid_perforation', 'uti'],
    ['intussusception', 'red currant jelly stool', 'vomiting baby', 'green vomit', 'worm obstruction', 'ascaris', 'child tummy pain']),
  c('abdominal_lump', 'Lump or mass in the abdomen', GI, ['swelling_lump', 'gastrointestinal', 'jaundice_hx'], AB_EX,
    ['abdominal_mass', 'hepatocellular_carcinoma', 'liver_abscess', 'obstructing_colorectal_cancer', 'gastric_cancer', 'appendix_mass_abscess', 'abdominal_tb', 'aaa', 'malignant_biliary_obstruction'],
    ['abdominal mass', 'tummy lump', 'liver mass', 'hepatoma', 'big liver', 'big spleen', 'pulsatile mass']),

  // ── GI bleeding and colorectal ───────────────────────────────────────────
  c('upper_gi_bleed', 'Vomiting blood or black stool (upper GI bleed)', GI, ['gastrointestinal', 'bleeding', 'gi_bleed_hx'], AB_EX,
    ['upper_gi_bleed', 'variceal_bleed', 'peptic_ulcer', 'mallory_weiss', 'gastric_cancer', 'oesophageal_cancer', 'hypovolaemia'],
    ['haematemesis', 'hematemesis', 'melaena', 'melena', 'vomiting blood', 'black stool', 'UGIB', 'coffee ground vomit']),
  c('rectal_bleeding', 'Bleeding from the back passage / change in bowel habit', GI, ['gastrointestinal', 'bleeding', 'colorectal_hx', 'anorectal_hx', 'gi_bleed_hx'], [...AB_EX, 'anorectal_exam'],
    ['colorectal_cancer', 'haemorrhoids', 'anal_fissure', 'lower_gi_bleed', 'obstructing_colorectal_cancer', 'rectal_prolapse', 'upper_gi_bleed'],
    ['rectal bleeding', 'PR bleeding', 'blood in stool', 'change in bowel habit', 'bowel cancer', 'colon cancer', 'rectal cancer']),
  c('anal_pain', 'Pain on opening the bowels, anal lump or prolapse', GI, ['pain', 'anorectal_hx', 'colorectal_hx'], ['anorectal_exam'],
    ['anal_fissure', 'haemorrhoids', 'perianal_abscess', 'fistula_in_ano', 'rectal_prolapse', 'colorectal_cancer', 'pilonidal_sinus'],
    ['fissure', 'anal fissure', 'piles', 'haemorrhoids', 'hemorrhoids', 'rectal prolapse', 'thrombosed pile']),

  // ── Hernia and groin ─────────────────────────────────────────────────────
  c('irreducible_hernia', 'Painful hernia that will not go back (irreducible / strangulated)', GI, ['swelling_lump', 'hernia_hx', 'gastrointestinal', 'acute_abdo'], ['hernia_exam', 'local_lump', 'abdo_surgical', 'genital'],
    ['strangulated_hernia', 'inguinal_hernia', 'femoral_hernia', 'umbilical_hernia', 'incisional_hernia', 'intestinal_obstruction', 'testicular_torsion', 'lymphadenopathy'],
    ['strangulated hernia', 'obstructed hernia', 'incarcerated hernia', 'irreducible hernia', 'stuck hernia']),
  c('child_groin', 'Groin or scrotal swelling in a child (hernia, hydrocele, undescended testis)', 'Paediatric surgery', ['swelling_lump', 'hernia_hx'], ['hernia_exam', 'genital', 'local_lump'],
    ['inguinal_hernia', 'hydrocele', 'undescended_testis', 'strangulated_hernia', 'testicular_torsion', 'lymphadenopathy'],
    ['hydrocele', 'undescended testis', 'UDT', 'herniotomy', 'groin swelling in a child', 'empty scrotum']),

  // ── Abdominal trauma ─────────────────────────────────────────────────────
  c('abdominal_trauma', 'Abdominal injury (blunt or penetrating)', 'Trauma', ['injury', 'acute_abdo', 'ortho_trauma'], ['atls_primary', 'abdo_surgical', 'local_wound', 'resp'],
    ['solid_organ_injury', 'penetrating_abdominal_injury', 'traumatic_haemorrhagic_shock', 'peritonitis', 'pelvic_fracture', 'polytrauma'],
    ['abdominal trauma', 'stab abdomen', 'gunshot abdomen', 'ruptured spleen', 'liver injury', 'blunt abdominal trauma', 'evisceration']),

  // ── Breast ───────────────────────────────────────────────────────────────
  c('breast_discharge', 'Nipple discharge or nipple change', 'Breast & body', ['breast'], ['local_breast', 'lymph'],
    ['duct_papilloma', 'duct_ectasia', 'breast_cancer', 'mastitis'],
    ['nipple discharge', 'bloody nipple discharge', 'nipple retraction', 'inverted nipple']),
  c('breast_infection', 'Painful red breast swelling (breast abscess / mastitis)', 'Breast & body', ['breast', 'fever', 'pain'], ['local_breast', 'lymph'],
    ['breast_abscess', 'mastitis', 'inflammatory_breast_cancer', 'breast_cancer'],
    ['breast abscess', 'mastitis', 'breast infection', 'lactational abscess']),
  c('advanced_breast', 'Breast wound, ulcer or fungating breast mass', 'Breast & body', ['breast', 'wound_ulcer'], ['local_breast', 'lymph', 'local_wound'],
    ['breast_cancer', 'inflammatory_breast_cancer', 'breast_abscess', 'phyllodes_tumour'],
    ['fungating breast', 'breast ulcer', 'advanced breast cancer', 'locally advanced breast cancer', 'breast wound']),

  // ── Postoperative and stoma ──────────────────────────────────────────────
  c('postop_fever', 'Fever after an operation', 'Postoperative', ['fever', 'postop_hx'], ['local_wound', 'abdo_surgical', 'resp', 'limb_vascular'],
    ['surgical_site_infection', 'anastomotic_leak', 'pneumonia', 'postop_atelectasis', 'uti', 'dvt', 'cannula_phlebitis', 'sepsis', 'malaria', 'c_difficile'],
    ['post-op fever', 'postoperative fever', 'postoperative pyrexia', 'fever after surgery']),
  c('postop_abdomen', 'Abdominal pain, distension or leak after an abdominal operation', 'Postoperative', ['pain', 'gastrointestinal', 'postop_hx', 'acute_abdo'], ['abdo_surgical', 'local_wound'],
    ['anastomotic_leak', 'postop_ileus', 'adhesional_obstruction', 'burst_abdomen', 'enterocutaneous_fistula', 'surgical_site_infection', 'peritonitis'],
    ['anastomotic leak', 'burst abdomen', 'abdominal wound dehiscence', 'post-op ileus', 'faecal fistula', 'enterocutaneous fistula']),
  c('stoma_problem', 'Stoma problem (colostomy / ileostomy)', 'Postoperative', ['stoma_hx'], ['stoma_exam', 'abdo_surgical'],
    ['stoma_necrosis', 'stoma_complication', 'high_output_stoma', 'hypovolaemia', 'aki'],
    ['stoma', 'colostomy', 'ileostomy', 'stoma prolapse', 'parastomal hernia', 'stoma reversal']),

  // ── Wounds ───────────────────────────────────────────────────────────────
  c('hot_diabetic_foot', 'Hot, swollen foot in a person with diabetes (infection or Charcot)', 'Wounds & skin', ['wound_ulcer', 'pain', 'limb_vascular', 'wound_hx'], ['local_wound', 'limb_vascular', 'limb_neuro'],
    ['charcot_foot', 'diabetic_foot_infection', 'diabetic_foot_osteomyelitis', 'cellulitis', 'dvt', 'gout', 'necrotising_fasciitis'],
    ['Charcot foot', 'hot foot', 'swollen diabetic foot', 'diabetic foot infection']),
  c('npwt_problem', 'Problem with a negative-pressure (vacuum) dressing', 'Wounds & skin', ['wound_ulcer', 'wound_hx'], ['local_wound'],
    ['infected_wound', 'haematoma', 'stalled_wound'],
    ['NPWT', 'VAC dressing', 'vacuum dressing', 'negative pressure wound therapy', 'wound vac']),

  // ── Burns ────────────────────────────────────────────────────────────────
  c('child_burn', 'Scald or burn in a child', 'Burns', ['burn', 'pain'], ['local_burn', 'airway_inhalation'],
    ['burn_partial', 'burn_full', 'burn_nai', 'toxic_shock_burn', 'burn_sepsis', 'circumferential_burn'],
    ['child scald', 'hot water burn in a child', 'pap burn', 'hot tea burn', 'scalded child']),
  c('flame_burn', 'Flame burn or explosion (kerosene, gas cylinder, petrol)', 'Burns', ['burn', 'pain'], ['local_burn', 'airway_inhalation', 'atls_primary'],
    ['burn_partial', 'burn_full', 'inhalation_injury', 'carbon_monoxide_poisoning', 'circumferential_burn', 'burn_sepsis', 'polytrauma'],
    ['kerosene explosion', 'gas cylinder explosion', 'gas explosion burn', 'petrol fire', 'tanker explosion', 'fuel scooping fire', 'kerosene burn']),
  c('smoke_inhalation', 'Smoke inhalation / burn in an enclosed space', 'Burns', ['burn', 'respiratory'], ['airway_inhalation', 'local_burn', 'resp'],
    ['inhalation_injury', 'carbon_monoxide_poisoning', 'burn_partial', 'upper_airway_obstruction', 'pneumonia'],
    ['smoke inhalation', 'house fire', 'enclosed space fire', 'carbon monoxide', 'CO poisoning', 'airway burn']),
  c('burn_review', 'Burn wound review / dressing (healing burn)', 'Burns', ['burn', 'burn_scar_hx', 'wound_hx'], ['local_burn', 'local_wound'],
    ['burn_sepsis', 'infected_wound', 'graft_failure', 'hypertrophic_scar', 'burn_contracture', 'burn_partial', 'burn_full'],
    ['burn dressing', 'burn review', 'healing burn', 'burn follow-up', 'donor site']),
  c('burn_scar_itch', 'Raised, itchy or tight burn scar', 'Burns', ['scar_keloid', 'burn_scar_hx'], ['local_scar', 'msk'],
    ['hypertrophic_scar', 'keloid', 'burn_contracture', 'marjolin_ulcer'],
    ['hypertrophic burn scar', 'itchy burn scar', 'pressure garment', 'thick burn scar']),
];
