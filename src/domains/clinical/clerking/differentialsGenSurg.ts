/**
 * Differential rules for general surgery, wounds and burns (specialty audit
 * batch 3, 30 Nov 2026): the acute abdomen by site, perforation (peptic and
 * typhoid), bowel obstruction (adhesions, strangulated hernia, sigmoid
 * volvulus, intussusception, worm bolus, obstructing cancer), hepatobiliary
 * disease, GI bleeding, anorectal disease, breast, thyroid and neck,
 * abdominal trauma, postoperative complications and stomas, chronic wounds,
 * the diabetic foot (osteomyelitis, Charcot, CLTI), tetanus, and burns
 * (carbon monoxide, circumferential burns, toxic shock in children,
 * non-accidental burns). Existing rules for appendicitis, hernias, breast,
 * thyroid, ulcers and burns were strengthened in place in differentials.ts /
 * differentialsMore.ts.
 *
 * Same contract as differentials.ts: weights only RANK suggestions (never a
 * probability); every support carries the reason shown to the clinician;
 * investigations and management follow the cited guidance, without
 * patient-specific doses. Items the owner must confirm are marked CHECK.
 *
 * Sources (short): WSES appendicitis 2020, perforated peptic ulcer 2020,
 * adhesive SBO (Bologna) 2017, obstructing left colon cancer 2018, NSTI 2018,
 * abdominal trauma (spleen 2017, liver 2020); ASCRS colonic volvulus 2016,
 * anal fissure 2017, anorectal abscess / fistula 2022, haemorrhoids 2018;
 * Tokyo Guidelines 2018; revised Atlanta 2012; NICE CG141 (upper GI bleed),
 * NG12 (suspected cancer), NG147 (diverticular disease), NG51 (sepsis), NG19
 * (diabetic foot), CG179 (pressure ulcers), NG125 (SSI); BSG 2019 lower GI
 * bleeding (Oakland); Baveno VII (2022); HerniaSurge 2018; BTA 2014 / ATA 2015
 * thyroid; IWGDF / IDSA 2023; Global Vascular Guidelines (CLTI) 2019; NPIAP
 * 2019; IWII 2022; ISBI 2016 / 2018; ABA sepsis criteria (Greenhalgh 2007);
 * ATLS 10th; WHO typhoid fever guidance and West African surgical series.
 */
import type { DifferentialRule } from './types';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const PERITONISM_GEN = 'Generalised (guarding everywhere, board-like rigidity)';
const PERITONISM_ANY = ['Localised (guarding / rebound in one area)', PERITONISM_GEN];
const FREE_GAS = 'Free gas under the diaphragm';
const PREV_ABDO = ['Laparotomy', 'Caesarean section', 'Appendicectomy', 'Hernia repair', 'Laparoscopy', 'Other'];
const FEVER_WEEK = ['Fever for 1–2 weeks', 'Fever for over 2 weeks'];
const ABDO_RESUS = 'Resuscitate (oxygen, IV access, crystalloid, catheter and hourly urine output); analgesia — do not withhold it; nil by mouth';

export const GENSURG_DIFFERENTIALS: DifferentialRule[] = [
  // ── Acute abdomen ─────────────────────────────────────────────────────────
  R('perforated_peptic_ulcer', 'Perforated peptic ulcer', [
    s('c.gs_pain_onset', 'Sudden and severe (like a blow)', 3, 'Sudden, severe onset'),
    s('c.gs_pain_start', 'Upper abdomen (epigastrium)', 1, 'Started in the epigastrium'),
    s('c.gs_nsaid', 'Yes', 2, 'NSAIDs / aspirin / steroids'),
    s('c.gs_shoulder_tip', 'Yes', 1, 'Shoulder-tip pain (diaphragmatic irritation)'),
    s('exam.abdo_surgical.as_peritonism', PERITONISM_GEN, 3, 'Generalised peritonism'),
    s('exam.abdo.abdo_tenderness', 'Board-like rigidity', 3, 'Board-like rigidity'),
    s('exam.abdo_surgical.as_erect_cxr', FREE_GAS, 4, 'Free gas under the diaphragm'),
    s('c.pain_character', ['Gnawing', 'Burning'], 1, 'Preceding dyspeptic pain'),
  ], ['Erect chest X-ray (free gas); CT abdomen if the X-ray is negative and the patient is stable', 'FBC, U&E, lactate, amylase / lipase, group and save, blood cultures'],
  [ABDO_RESUS, 'IV antibiotics and IV proton-pump inhibitor; nasogastric tube', 'Emergency laparotomy (or laparoscopy): omental (Graham) patch and peritoneal lavage, biopsy a gastric ulcer (WSES 2020); non-operative management only in a selected stable patient with a sealed perforation', 'Test and treat H. pylori after recovery'],
  { icd10: 'K27.5', dangerous: true }),

  // Typhoid (enteric) ileal perforation: common in Nigeria and West Africa, often in children and young adults, after 1–3 weeks of fever.
  R('typhoid_perforation', 'Typhoid (enteric) ileal perforation', [
    s('c.gs_fever_days', FEVER_WEEK, 3, 'A week or more of fever before the pain'),
    s('c.gs_typhoid', ['Yes — oral treatment', 'Yes — injections / admitted'], 2, 'Recently treated for typhoid'),
    s('c.gs_enteric', 'Yes', 1, 'Headache / diarrhoea / constipation with the fever'),
    s('c.gs_pain_onset', 'Sudden and severe (like a blow)', 1, 'Sudden worsening of pain'),
    s('exam.abdo_surgical.as_peritonism', PERITONISM_GEN, 3, 'Generalised peritonism'),
    s('exam.abdo.abdo_tenderness', ['Generalised tenderness', 'Rebound / peritonism', 'Board-like rigidity'], 2, 'Generalised tenderness / peritonism'),
    s('exam.abdo_surgical.as_erect_cxr', FREE_GAS, 3, 'Free gas under the diaphragm'),
    s('exam.abdo_surgical.as_distension', ['Mild', 'Central (small bowel)'], 1, 'Distension'),
    d('fever', 1, 'Fever'),
  ], ['Erect chest X-ray (free gas is often absent — a normal film does not exclude perforation); abdominal ultrasound for free fluid', 'FBC, U&E, electrolytes, glucose, blood culture (Widal is unreliable — do not use it to decide)', 'Group and cross-match; malaria test'],
  ['Resuscitate before theatre (fluids, electrolytes, catheter, nasogastric tube); IV antibiotics covering Salmonella Typhi and gut flora per local guideline (e.g. ceftriaxone + metronidazole) — CHECK local resistance', 'Laparotomy as soon as resuscitated: debride and close a single perforation in two layers; segmental resection for multiple / friable perforations; ileostomy when late, unstable or heavily contaminated; copious warm saline lavage', 'Leave the skin open (delayed primary closure) — wound infection is very common; watch for re-perforation, faecal fistula and burst abdomen', 'Notify; screen and treat household contacts; safe water advice'],
  { icd10: 'A01.0', dangerous: true }),

  R('strangulated_hernia', 'Incarcerated / strangulated hernia', [
    s('c.he_reducible', ['Recently stopped going back', 'Never went back'], 3, 'Hernia no longer goes back'),
    s('c.gs_known_hernia', 'Yes — no longer goes back', 3, 'Known hernia that no longer goes back'),
    s('c.he_pain', 'Severe and constant', 2, 'Severe, constant pain in the hernia'),
    s('c.he_obstruction', 'Yes', 3, 'Vomiting / distension / no stool since it became stuck'),
    s('c.he_skin', 'Yes', 3, 'Red / dark skin over the hernia'),
    s('exam.hernia_exam.hx_reducible', 'Irreducible, tender and tense', 4, 'Irreducible, tender, tense hernia'),
    s('exam.hernia_exam.hx_skin', 'Red / discoloured / oedematous', 3, 'Discoloured, oedematous skin over the hernia'),
    s('exam.abdo_surgical.as_hernia_orifices', 'Irreducible, tender (strangulation?)', 4, 'Irreducible, tender hernia on examination'),
    s('c.lump_reducible', 'No', 2, 'Lump not reducible'),
    s('c.lump_painful', ['Painful', 'Became painful recently'], 1, 'Painful lump'),
    s('exam.local_lump.lump_tender', 'Tender', 1, 'Tender lump'),
    s('c.gi_vomiting', ['Bile (green)', 'Faeculent'], 2, 'Bilious / faeculent vomiting'),
    s('c.gs_flatus', 'No — not since the pain started', 2, 'Not passing wind'),
  ], ['FBC, U&E, lactate (a raised lactate suggests ischaemic bowel), group and save', 'Clinical diagnosis — do not delay theatre for imaging; CT only if the diagnosis is genuinely uncertain'],
  ['EMERGENCY surgery: resuscitate, nasogastric tube, IV antibiotics; explore and repair, resecting non-viable bowel (WSES 2017 emergency hernia guideline)', 'Do not attempt forceful reduction (taxis) of a tender, tense hernia — it can reduce dead bowel into the abdomen', 'Mesh repair is acceptable in a clean field without bowel resection; suture repair if contaminated'],
  { icd10: 'K40.3', dangerous: true }),

  R('adhesional_obstruction', 'Adhesive small-bowel obstruction', [
    s('c.gs_prev_abdo_surgery', PREV_ABDO, 3, 'Previous abdominal operation'),
    s('c.gi_vomiting', 'Bile (green)', 2, 'Bilious vomiting'),
    s('c.gs_flatus', 'No — not since the pain started', 2, 'Not passing wind'),
    s('exam.abdo_surgical.as_distension', 'Central (small bowel)', 2, 'Central distension'),
    s('exam.abdo_surgical.as_axr', 'Dilated small bowel', 2, 'Dilated small bowel on X-ray'),
    s('c.pain_character', 'Colicky (comes in waves)', 1, 'Colicky pain'),
  ], ['Abdominal X-ray; CT with contrast if available (transition point, closed loop, ischaemia)', 'U&E, potassium, magnesium, lactate'],
  ['Drip and suck: nil by mouth, nasogastric decompression, IV fluids and electrolytes, catheter', 'No strangulation features: trial of non-operative management with water-soluble contrast (Gastrografin) — contrast in the colon by 24 h predicts resolution (WSES / Bologna 2017); operate if not resolving by about 72 h', 'Peritonism, fever, rising lactate or constant pain: surgery now'],
  { against: [s('c.gs_prev_abdo_surgery', 'None', 2, 'No previous abdominal surgery — look for a hernia, tumour, volvulus or TB')] }),

  // Sigmoid volvulus: the commonest cause of large-bowel obstruction in adult men in Nigeria and the "volvulus belt".
  R('sigmoid_volvulus', 'Sigmoid volvulus', [
    s('exam.abdo_surgical.as_distension', 'Gross, tympanitic, in the flanks (large bowel / volvulus)', 3, 'Gross tympanitic distension'),
    s('exam.abdo_surgical.as_axr', 'Coffee-bean loop (sigmoid volvulus)', 5, 'Coffee-bean loop on X-ray'),
    s('c.gs_flatus', 'No — not since the pain started', 2, 'Absolute constipation'),
    s('c.gs_last_stool', ['3–5 days ago', 'Over 5 days ago'], 1, 'No stool for days'),
    s('exam.abdo_surgical.as_dre', 'Ballooned empty rectum', 1, 'Empty rectum'),
    d('male', 1, 'Male'),
    d('age_over_40', 1, 'Adult over 40'),
  ], ['Abdominal X-ray; CT if uncertain', 'U&E, lactate, FBC'],
  ['Resuscitate; no peritonism or ischaemia: endoscopic (or rigid sigmoidoscopic) decompression with a flatus tube left for 24–48 h (ASCRS 2016)', 'Then elective sigmoid colectomy in the same admission — recurrence after decompression alone is high', 'Peritonism, gangrene seen at endoscopy or failed decompression: emergency laparotomy — Hartmann procedure if the bowel is gangrenous'],
  { icd10: 'K56.2', dangerous: true }),

  R('intussusception', 'Intussusception (child)', [
    s('c.ca_screaming', 'Yes', 3, 'Episodic screaming, drawing up the legs, pale between bouts'),
    s('c.ca_stool', 'Red-currant jelly (blood and mucus)', 4, 'Red-currant jelly stool'),
    s('c.ca_vomit', 'Green (bile)', 2, 'Bilious vomiting'),
    s('c.ca_recent_illness', 'Yes', 1, 'Recent viral illness'),
    s('exam.abdo_surgical.as_mass_site', 'Sausage-shaped mass (intussusception)', 4, 'Sausage-shaped mass'),
    s('exam.abdo_surgical.as_axr', 'Soft-tissue mass / target sign (intussusception)', 3, 'Soft-tissue mass on X-ray'),
    s('exam.abdo_surgical.as_ultrasound', 'Target sign (intussusception)', 5, 'Target sign on ultrasound'),
  ], ['Ultrasound (target / pseudokidney sign)', 'U&E, FBC, group and save'],
  ['Resuscitate (fluid boluses by weight), nasogastric tube, IV antibiotics if peritonitis or prolonged history', 'Stable, no peritonitis or perforation: image-guided air or hydrostatic (saline) reduction', 'Failed reduction, peritonitis, perforation or shock (common with late presentation in Nigeria): laparotomy — manual reduction, or resection of non-viable bowel'],
  { icd10: 'K56.1', dangerous: true, maxAgeYears: 12 }),

  R('ascaris_obstruction', 'Worm (Ascaris) bolus obstruction', [
    s('c.ca_worms', 'Yes', 3, 'Passed or vomited worms / not dewormed'),
    s('exam.abdo_surgical.as_mass_features', 'Mobile, rope-like or doughy (worm bolus)', 3, 'Rope-like, doughy mobile mass'),
    s('c.ca_vomit', 'Green (bile)', 1, 'Bilious vomiting'),
  ], ['Abdominal X-ray (whirlpool / worm shadows); ultrasound'],
  ['No peritonism: drip and suck, then an anthelmintic once the obstruction settles (not during complete obstruction)', 'Peritonism, volvulus or failure to settle: laparotomy — milk the bolus into the colon, enterotomy or resection if needed'],
  { maxAgeYears: 15 }),

  R('obstructing_colorectal_cancer', 'Obstructing colorectal cancer', [
    s('c.cr_change', ['New constipation', 'Alternating', 'Looser / more frequent for over 6 weeks'], 2, 'Change in bowel habit before the obstruction'),
    s('c.cr_weight', 'Yes', 2, 'Weight loss'),
    s('c.cr_obstructive', 'Yes', 3, 'Colicky pain, distension, difficulty passing wind'),
    s('exam.abdo_surgical.as_distension', 'Gross, tympanitic, in the flanks (large bowel / volvulus)', 2, 'Large-bowel distension'),
    s('exam.abdo_surgical.as_axr', 'Dilated large bowel', 2, 'Dilated large bowel'),
    s('exam.abdo_surgical.as_dre', 'Mass felt', 3, 'Rectal mass'),
    s('c.gs_flatus', 'No — not since the pain started', 1, 'Absolute constipation'),
    d('age_over_50', 1, 'Over 50'),
  ], ['CT abdomen and pelvis with contrast (level, perforation, metastases); chest CT for staging', 'FBC, U&E, LFT, CEA, group and save'],
  ['Resuscitate; caecal diameter over 10–12 cm or tenderness = impending perforation: urgent surgery', 'Right-sided: resection with primary anastomosis; left-sided: resection (Hartmann or anastomosis ± defunctioning stoma), a diverting stoma, or a stent as a bridge where available (WSES 2018)', 'Colorectal MDT after recovery; colonoscopy of the rest of the colon'],
  { icd10: 'C18.9', dangerous: true }),

  R('mesenteric_ischaemia', 'Acute mesenteric ischaemia', [
    s('c.gs_pain_vs_signs', 'Yes', 4, 'Pain out of proportion to the abdominal signs'),
    s('c.gs_af', 'Yes', 3, 'AF / recent MI / clotting tendency'),
    s('exam.cvs.pulse_character', 'Irregularly irregular', 2, 'Irregular pulse (AF)'),
    s('c.gi_bowels', 'Blood in stool', 1, 'Blood in the stool (late)'),
    d('age_over_60', 1, 'Older age'),
  ], ['Lactate (normal early does not exclude it), FBC, U&E, clotting, ECG', 'CT angiography without delay'],
  ['Resuscitate, IV heparin, antibiotics; urgent vascular / general surgery: revascularisation and resection of dead bowel, second look at 24–48 h'],
  { icd10: 'K55.0', dangerous: true }),

  R('appendix_mass_abscess', 'Appendix mass / appendiceal abscess', [
    s('exam.abdo_surgical.as_mass_site', 'Right iliac fossa', 3, 'Right iliac fossa mass'),
    s('exam.abdo_surgical.as_ultrasound', 'Inflamed appendix / right iliac fossa collection', 2, 'Collection in the right iliac fossa'),
    s('c.gs_migration', 'Yes', 1, 'Pain migrated to the right iliac fossa'),
    d('fever', 1, 'Fever'),
  ], ['Ultrasound or CT (abscess size)', 'FBC, CRP'],
  ['Abscess: antibiotics plus percutaneous (image-guided) drainage if over about 3–4 cm; phlegmon: antibiotics (WSES 2020)', 'Interval appendicectomy is not routine under 40; over 40, colonoscopy / CT to exclude caecal cancer (appendiceal neoplasm)']),

  R('acute_cholecystitis', 'Acute calculous cholecystitis', [
    s('exam.abdo_surgical.as_murphy', 'Positive', 4, 'Murphy sign'),
    s('exam.abdo_surgical.as_max_tender', 'Right upper quadrant', 2, 'Right upper quadrant tenderness'),
    s('c.gs_gallstones', 'Yes', 2, 'Known gallstones / fatty-meal pain'),
    s('c.gs_pain_now', 'Right upper abdomen', 1, 'Right upper abdominal pain'),
    s('exam.abdo_surgical.as_ultrasound', 'Gallstones with a thick wall / pericholecystic fluid', 4, 'Ultrasound features of cholecystitis'),
    d('fever', 1, 'Fever'),
  ], ['Ultrasound (stones, wall thickness, pericholecystic fluid, duct size)', 'FBC, CRP, LFT, amylase / lipase; grade severity (Tokyo 2018)'],
  ['Analgesia, IV fluids, antibiotics per local guideline', 'Early cholecystectomy (laparoscopic where available) in the same admission, ideally within 72 h–7 days of onset (TG18)', 'Unfit or grade III: percutaneous cholecystostomy where available'],
  { icd10: 'K80.0' }),

  R('cholangitis', 'Acute cholangitis', [
    s('c.ja_rigors', 'Yes', 3, 'Fever with rigors'),
    s('c.gi_jaundice', 'Yes', 2, 'Jaundice'),
    s('exam.general.jaundice', 'Icteric', 2, 'Icteric'),
    s('exam.abdo_surgical.as_max_tender', 'Right upper quadrant', 2, 'Right upper quadrant tenderness (Charcot triad)'),
    s('exam.abdo_surgical.as_ultrasound', 'Dilated bile ducts', 2, 'Dilated bile ducts'),
    d('fever', 2, 'Fever'),
    d('hypotension', 1, 'Hypotension (Reynolds pentad)'),
    d('altered_mentation', 1, 'Confusion (Reynolds pentad)'),
  ], ['Blood cultures, FBC, LFT, U&E, clotting, lactate', 'Ultrasound; MRCP / CT for the cause'],
  ['Sepsis pathway: IV antibiotics within 1 hour, fluids', 'Biliary drainage (ERCP, or percutaneous where ERCP is not available): urgently in severe (grade III) disease, early in moderate (TG18)', 'Correct clotting (vitamin K)'],
  { icd10: 'K83.0', dangerous: true }),

  R('choledocholithiasis', 'Common bile duct stones', [
    s('c.ja_pain', ['Right upper abdominal pain', 'Colicky pain'], 2, 'Painful jaundice'),
    s('c.gs_gallstones', 'Yes', 2, 'Known gallstones'),
    s('c.ja_course', 'Comes and goes', 2, 'Fluctuating jaundice'),
    s('exam.abdo_surgical.as_ultrasound', 'Dilated bile ducts', 2, 'Dilated ducts on ultrasound'),
  ], ['LFT, ultrasound; MRCP if available'], ['ERCP and duct clearance, then cholecystectomy; or cholecystectomy with bile-duct exploration']),

  R('malignant_biliary_obstruction', 'Pancreatic / periampullary cancer or cholangiocarcinoma (painless obstructive jaundice)', [
    s('c.ja_pain', 'Painless', 3, 'Painless jaundice'),
    s('c.ja_itch', 'Yes', 1, 'Itching'),
    s('c.ja_stool_urine', 'Yes', 2, 'Pale stools and dark urine'),
    s('c.ja_weight', 'Yes', 2, 'Weight loss'),
    s('c.ja_course', 'Getting deeper steadily', 1, 'Progressive jaundice'),
    s('exam.abdo_surgical.as_mass_features', 'Palpable gallbladder with jaundice (Courvoisier)', 4, 'Palpable gallbladder with jaundice (Courvoisier)'),
    d('age_over_50', 1, 'Over 50'),
  ], ['LFT, clotting, CA 19-9, ultrasound; contrast CT (pancreatic protocol) for staging', 'Hepatitis B / C serology'],
  ['Upper GI / hepatobiliary MDT (NICE NG12: CT within 2 weeks for painless jaundice over 40)', 'Vitamin K; keep well hydrated before procedures (renal failure in jaundice)', 'Resectable: Whipple; unresectable: stent or surgical bypass (biliary ± gastric), palliative care'],
  { icd10: 'C25.0', dangerous: true }),

  R('hepatocellular_carcinoma', 'Hepatocellular carcinoma', [
    s('c.ja_hepatitis', ['Hepatitis B', 'Hepatitis C'], 3, 'Chronic hepatitis B / C'),
    s('pmh.liver_disease', 'Yes', 1, 'Liver disease'),
    s('exam.abdo.abdo_organs', 'Hepatomegaly', 2, 'Hepatomegaly'),
    s('exam.abdo_surgical.as_mass_site', 'Right upper quadrant (liver / gallbladder)', 2, 'Right upper quadrant mass'),
    s('exam.abdo_surgical.as_mass_features', ['Hard', 'Irregular / nodular'], 2, 'Hard, nodular liver'),
    s('exam.abdo_surgical.as_ultrasound', 'Liver lesion', 3, 'Liver lesion on ultrasound'),
    s('c.gi_weight', 'Loss > 5 % in 6 months', 1, 'Weight loss'),
  ], ['Alpha-fetoprotein, LFT, clotting, hepatitis B / C serology', 'Triple-phase contrast CT or MRI (diagnostic without biopsy in cirrhosis)'],
  ['Hepatobiliary MDT: resection, ablation or transplant for early disease; TACE / systemic therapy; palliative care for advanced disease', 'Treat hepatitis B; screen the household'],
  { icd10: 'C22.0', dangerous: true }),

  R('liver_abscess', 'Liver abscess (amoebic or pyogenic)', [
    s('exam.abdo_surgical.as_max_tender', 'Right upper quadrant', 2, 'Tender right upper quadrant'),
    s('exam.abdo.abdo_organs', 'Hepatomegaly', 1, 'Tender hepatomegaly'),
    s('exam.abdo_surgical.as_ultrasound', 'Liver lesion', 2, 'Liver lesion on ultrasound'),
    s('c.gs_pain_now', 'Right upper abdomen', 1, 'Right upper abdominal pain'),
    s('c.gi_bowels', 'Diarrhoea', 1, 'Recent dysentery (amoebic)'),
    d('fever', 2, 'Fever'),
  ], ['Ultrasound; amoebic serology where available; blood cultures; FBC, LFT', 'Chest X-ray (raised right hemidiaphragm, effusion)'],
  ['Metronidazole (then a luminal agent) for amoebic abscess; antibiotics per culture for pyogenic', 'Aspiration / percutaneous drainage for a large (over 5–10 cm), left-lobe or non-responding abscess; laparotomy for rupture']),

  R('acute_pancreatitis', 'Acute pancreatitis', [
    s('c.gs_back_radiation', 'Yes', 3, 'Pain through to the back'),
    s('c.gs_pain_start', 'Upper abdomen (epigastrium)', 1, 'Epigastric pain'),
    s('c.gs_alcohol_binge', 'Yes', 2, 'Heavy drinking before the pain'),
    s('c.gs_gallstones', 'Yes', 2, 'Gallstones'),
    s('exam.abdo_surgical.as_bruising', 'Flank / periumbilical bruising (Grey Turner / Cullen)', 3, 'Grey Turner / Cullen sign'),
    s('exam.abdo_surgical.as_max_tender', 'Epigastrium', 1, 'Epigastric tenderness'),
    s('c.gs_vomit_order', 'Repeated / persistent vomiting', 1, 'Persistent vomiting'),
  ], ['Serum lipase or amylase over 3 times normal (revised Atlanta 2012)', 'Ultrasound for gallstones; CT only if the diagnosis is uncertain or after 72 h for complications', 'FBC, U&E, glucose, calcium, LFT, triglycerides, CRP at 48 h'],
  ['Goal-directed (moderate) IV fluids; early oral / enteral feeding; analgesia; no prophylactic antibiotics', 'Gallstone pancreatitis: cholecystectomy in the same admission once settled; ERCP only with cholangitis', 'Severe / organ failure: HDU / ICU']),

  R('gastric_cancer', 'Gastric cancer', [
    s('c.gi_weight', 'Loss > 5 % in 6 months', 2, 'Weight loss'),
    s('c.gs_vomit_order', 'Repeated / persistent vomiting', 1, 'Persistent vomiting (outlet obstruction)'),
    s('exam.abdo_surgical.as_succussion', 'Present', 2, 'Succussion splash (gastric outlet obstruction)'),
    s('exam.abdo_surgical.as_mass_site', 'Epigastric', 3, 'Epigastric mass'),
    s('c.gb_type', 'Coffee-ground vomit', 1, 'Coffee-ground vomiting'),
    d('age_over_50', 1, 'Over 50'),
  ], ['OGD and biopsy (NICE NG12: urgent endoscopy for dysphagia, or over 55 with weight loss and dyspepsia / reflux / epigastric pain)', 'CT chest, abdomen and pelvis for staging; FBC (anaemia)'],
  ['Upper GI MDT; nutrition support', 'Gastrectomy with lymphadenectomy where curable; palliative bypass / stent for obstruction'],
  { icd10: 'C16.9', dangerous: true }),

  R('diverticulitis', 'Acute diverticulitis', [
    s('exam.abdo_surgical.as_max_tender', 'Left iliac fossa', 3, 'Left iliac fossa tenderness'),
    s('c.gs_pain_now', 'Left lower abdomen', 2, 'Left lower abdominal pain'),
    d('fever', 1, 'Fever'),
    d('age_over_50', 1, 'Over 50'),
  ], ['CRP, FBC; CT abdomen to confirm and look for abscess or perforation (NICE NG147)'],
  ['Uncomplicated and well: analgesia, no routine antibiotics (NICE NG147); antibiotics if systemically unwell or immunosuppressed', 'Abscess: drainage; perforation with peritonitis: emergency surgery', 'Colonoscopy / CT colonography after recovery to exclude cancer']),

  R('ureteric_colic', 'Ureteric colic (stone)', [
    s('c.gs_urinary', 'Colicky loin-to-groin pain', 4, 'Colicky loin-to-groin pain'),
    s('c.gu_haematuria', 'Yes', 2, 'Haematuria'),
    s('c.pain_radiation', 'To the groin', 2, 'Radiates to the groin'),
    s('exam.abdo_surgical.as_max_tender', 'Loin / flank', 1, 'Loin tenderness'),
  ], ['Urinalysis, U&E, CT KUB (ultrasound in pregnancy / children)', 'Pregnancy test in women'],
  ['NSAID analgesia; obstructed infected kidney (fever + obstruction) is an emergency for drainage', 'Exclude a leaking aortic aneurysm in an older patient with "renal colic"']),

  // Female-only: ovarian torsion, ruptured cyst and PID mimic appendicitis (WSES 2020: pregnancy test and pelvic ultrasound in women).
  R('gynaecological_pain', 'Gynaecological cause of lower abdominal pain (ovarian torsion, ruptured cyst, PID)', [
    s('c.gs_gynae', ['Missed / late period', 'Vaginal bleeding', 'Vaginal discharge'], 2, 'Gynaecological symptoms'),
    s('c.gs_pain_now', ['Right lower abdomen', 'Left lower abdomen', 'Lower abdomen (suprapubic)'], 1, 'Lower abdominal pain'),
    s('c.gs_pain_onset', 'Sudden and severe (like a blow)', 1, 'Sudden onset (torsion / rupture)'),
    s('gyn.gyn_problems', ['Abnormal discharge', 'Painful periods'], 1, 'Gynaecological history'),
    s('exam.abdo_surgical.as_max_tender', 'Suprapubic', 1, 'Suprapubic tenderness'),
  ], ['Pregnancy test FIRST (exclude ectopic pregnancy)', 'Pelvic ultrasound with Doppler; high vaginal / endocervical swabs (NAAT)'],
  ['Gynaecology review; suspected ovarian torsion: emergency laparoscopy to untwist and conserve the ovary', 'PID: antibiotics per national guideline'],
  { sex: 'female', minAgeYears: 8, dangerous: true }),

  R('abdominal_tb', 'Abdominal tuberculosis', [
    s('pmh.tb', 'Yes', 2, 'TB history'),
    s('pmh.hiv', 'Yes', 1, 'HIV'),
    s('c.resp_tb_contact', 'Yes', 2, 'TB contact / night sweats / weight loss'),
    s('exam.abdo.abdo_percussion', 'Shifting dullness', 1, 'Ascites'),
    s('exam.abdo_surgical.as_mass_site', 'Right iliac fossa', 1, 'Right iliac fossa (ileocaecal) mass'),
    s('c.gs_fever_days', 'Fever for over 2 weeks', 1, 'Prolonged fever'),
    s('c.cr_change', 'Alternating', 1, 'Alternating bowel habit'),
  ], ['Chest X-ray, HIV test; ascitic tap (protein, lymphocytes, ADA, GeneXpert)', 'Ultrasound / CT; biopsy at laparoscopy if needed'],
  ['Anti-TB therapy with physicians; surgery for obstruction, perforation or strictures']),

  // ── Abdominal trauma (ATLS 10th; WSES spleen 2017, liver 2020) ─────────────
  R('solid_organ_injury', 'Splenic / liver injury (blunt abdominal trauma)', [
    s('c.gs_trauma', 'Blunt (road crash, fall, blow)', 3, 'Blunt abdominal injury'),
    s('exam.abdo_surgical.as_fast', 'Free fluid in the abdomen', 4, 'Free fluid on FAST'),
    s('exam.abdo_surgical.as_max_tender', ['Left upper quadrant', 'Right upper quadrant'], 2, 'Upper-quadrant tenderness'),
    s('exam.abdo_surgical.as_bruising', 'Seat-belt / tyre mark', 2, 'Seat-belt / tyre mark'),
    s('c.gs_shoulder_tip', 'Yes', 1, 'Shoulder-tip pain (Kehr sign)'),
    d('hypotension', 2, 'Hypotension'),
    d('tachycardia', 1, 'Tachycardia'),
  ], ['ATLS primary survey; FAST; CT with contrast only if haemodynamically stable', 'FBC, group and cross-match, lactate'],
  ['Unstable with free fluid: damage-control laparotomy (splenectomy / packing)', 'Stable: non-operative management with serial examination and Hb in a unit that can operate at once; angioembolisation where available (WSES)', 'After splenectomy: vaccines (pneumococcal, Hib, meningococcal) and antibiotic advice'],
  { dangerous: true }),

  R('penetrating_abdominal_injury', 'Penetrating abdominal injury (stab / gunshot)', [
    s('c.gs_trauma', ['Stab wound', 'Gunshot'], 4, 'Stab / gunshot wound to the abdomen'),
    s('exam.abdo_surgical.as_bruising', ['Penetrating wound', 'Evisceration'], 4, 'Penetrating wound / evisceration'),
    s('exam.abdo_surgical.as_peritonism', PERITONISM_ANY, 2, 'Peritonism'),
    d('hypotension', 2, 'Hypotension'),
  ], ['ATLS survey; chest X-ray, FAST; CT if stable and the stab is not clearly peritoneal'],
  ['Shock, peritonitis or evisceration: laparotomy now; abdominal gunshot wounds are explored', 'Stable stab without peritonitis: local wound exploration / CT and serial examination', 'Tetanus, antibiotics'],
  { dangerous: true }),

  // ── GI bleeding ──────────────────────────────────────────────────────────
  R('upper_gi_bleed', 'Upper GI bleeding', [
    s('c.gb_type', ['Fresh red blood in vomit (haematemesis)', 'Coffee-ground vomit', 'Black tarry stool (melaena)'], 4, 'Haematemesis / melaena'),
    s('c.gi_vomiting', 'Blood / coffee grounds', 3, 'Blood / coffee-ground vomiting'),
    s('c.gi_bowels', 'Black tarry stool', 3, 'Melaena'),
    s('exam.abdo_surgical.as_dre', 'Melaena on the glove', 4, 'Melaena on rectal examination'),
    s('c.gb_syncope', 'Yes', 2, 'Syncope'),
    s('c.gb_drugs', ['NSAIDs (diclofenac, ibuprofen, piroxicam)', 'Aspirin / clopidogrel', 'Warfarin / DOAC / heparin'], 1, 'NSAID / antiplatelet / anticoagulant'),
    d('hypotension', 1, 'Hypotension'),
    d('tachycardia', 1, 'Tachycardia'),
  ], ['Glasgow–Blatchford score at first assessment (NICE CG141); Rockall after endoscopy', 'FBC, U&E (urea), LFT, clotting, group and cross-match'],
  ['Resuscitate; restrictive transfusion (Hb under 7 g/dL, 8 with cardiovascular disease); platelets if under 50 and bleeding; FFP if INR / PT over 1.5 times normal', 'Endoscopy immediately after resuscitation if unstable, otherwise within 24 h; Glasgow–Blatchford 0: consider early discharge (NICE CG141)', 'Do not give a PPI before endoscopy; give it after endoscopic haemostasis of a non-variceal bleed (NICE CG141)', 'Do not use tranexamic acid (HALT-IT 2020)', 'Rebleeding: repeat endoscopy, interventional radiology or surgery (under-running the ulcer)'],
  { icd10: 'K92.2', dangerous: true }),

  R('variceal_bleed', 'Variceal bleeding (portal hypertension)', [
    s('c.gb_liver', 'Yes', 4, 'Liver disease / schistosomiasis / big spleen'),
    s('exam.abdo.abdo_organs', 'Splenomegaly', 2, 'Splenomegaly'),
    s('exam.abdo.abdo_percussion', 'Shifting dullness', 1, 'Ascites'),
    s('pmh.liver_disease', 'Yes', 1, 'Liver disease'),
    s('c.gb_type', 'Fresh red blood in vomit (haematemesis)', 1, 'Haematemesis'),
  ], ['FBC, clotting, LFT, U&E; urgent endoscopy'],
  ['Terlipressin and prophylactic antibiotics before endoscopy; endoscopic band ligation (Baveno VII, NICE CG141)', 'Uncontrolled: balloon tamponade (Sengstaken) as a bridge; TIPS where available', 'Schistosomal portal hypertension: praziquantel; secondary prophylaxis (beta-blocker + banding)'],
  { icd10: 'I85.0', dangerous: true }),

  R('mallory_weiss', 'Mallory–Weiss tear', [
    s('c.gb_retching', 'Yes', 4, 'Retching / vomiting before the blood'),
    s('c.gb_type', 'Fresh red blood in vomit (haematemesis)', 1, 'Fresh haematemesis'),
  ], ['Glasgow–Blatchford score; endoscopy if not settling'], ['Usually settles with supportive care; endoscopic therapy if actively bleeding']),

  R('lower_gi_bleed', 'Lower GI bleeding (diverticular, angiodysplasia, colitis, haemorrhoidal, cancer)', [
    s('c.gb_type', ['Dark red blood / clots per rectum', 'Blood mixed with the stool'], 3, 'Dark / mixed rectal blood'),
    s('c.cr_bleed', ['Mixed with the stool', 'Dark blood / clots'], 2, 'Blood mixed with the stool / clots'),
    s('c.bleed_site', 'Rectum / stool', 1, 'Rectal bleeding'),
    s('c.gb_syncope', 'Yes', 1, 'Syncope'),
    d('age_over_60', 1, 'Older age'),
  ], ['Oakland score (BSG 2019): 8 or under and no other indication — outpatient investigation', 'DRE and proctoscopy; FBC, U&E (a raised urea suggests an upper GI source), clotting', 'Colonoscopy; CT angiography if unstable'],
  ['Unstable: exclude an upper GI source (OGD), CT angiography and embolisation, surgery as a last resort (BSG 2019)']),

  // ── Anorectal (ASCRS 2017–2022; ACPGBI) ────────────────────────────────────
  R('anal_fissure', 'Anal fissure', [
    s('c.ar_pain_defecation', 'Yes', 4, 'Tearing pain on defecation lasting minutes to hours'),
    s('c.cr_bleed', 'On the paper only, after straining', 2, 'Bright blood on the paper'),
    s('exam.anorectal_exam.ax_inspection', ['Posterior midline fissure', 'Skin tag / sentinel pile'], 4, 'Posterior midline fissure / sentinel pile'),
    s('exam.anorectal_exam.ax_tone', 'High / spasm (fissure)', 2, 'Sphincter spasm'),
    s('c.ar_straining', 'Yes', 1, 'Hard stools / straining'),
  ], ['Inspection only when acute — no DRE / proctoscopy if too painful; EUA for an atypical (off-midline) or non-healing fissure (Crohn, TB, HIV, cancer, syphilis)'],
  ['Stool softeners, fibre, fluids, sitz baths, topical anaesthetic', 'Chronic (over 6 weeks): topical diltiazem 2% or GTN 0.2–0.4% for 6–8 weeks; then botulinum toxin or lateral internal sphincterotomy (ASCRS 2017)'],
  { icd10: 'K60.2' }),

  R('rectal_prolapse', 'Rectal prolapse', [
    s('exam.anorectal_exam.ax_inspection', ['Full-thickness rectal prolapse (concentric rings)', 'Mucosal prolapse (radial folds)'], 5, 'Rectal prolapse seen'),
    s('c.ar_lump', ['Has to be pushed back', 'Stays out'], 2, 'Prolapse needing reduction'),
    s('c.ar_continence', ['Soiling', 'Incontinent of wind', 'Incontinent of stool'], 1, 'Incontinence'),
  ], ['Examine straining on a commode; colonoscopy in adults', 'Child: stool microscopy (worms), nutrition, cystic fibrosis if recurrent'],
  ['Child: treat constipation, worms and malnutrition — most resolve', 'Adult: perineal (Delorme / Altemeier) or abdominal rectopexy; irreducible / strangulated: urgent reduction (sugar to reduce oedema) or surgery']),

  // ── Breast ─────────────────────────────────────────────────────────────────
  R('inflammatory_breast_cancer', 'Inflammatory breast cancer', [
    s('exam.local_breast.breast_skin_involvement', 'Inflammatory (erythema over a third or more)', 5, 'Erythema over a third or more of the breast'),
    s('c.breast_skin', ['Redness over a third or more of the breast', 'Orange-peel skin (peau d’orange)'], 3, 'Redness / peau d’orange'),
    s('exam.local_breast.breast_inspection', 'Peau d’orange', 2, 'Peau d’orange'),
  ], ['Triple assessment with punch biopsy of the skin and core biopsy; staging CT and bone scan'],
  ['Do not treat as mastitis for weeks: a "mastitis" that does not settle on one course of antibiotics, or in a woman not breastfeeding, needs a biopsy', 'Breast MDT: neoadjuvant chemotherapy, then mastectomy and radiotherapy'],
  { icd10: 'C50.9', dangerous: true, against: [s('c.breast_lactating', 'Yes', 2, 'Breastfeeding — lactational mastitis more likely (but biopsy if it does not settle)')] }),

  R('duct_papilloma', 'Intraductal papilloma', [
    s('c.breast_discharge_type', 'Blood-stained, one duct, spontaneous', 3, 'Spontaneous blood-stained single-duct discharge'),
    s('exam.local_breast.breast_discharge_exam', 'Single duct, blood-stained', 3, 'Blood-stained single-duct discharge on examination'),
  ], ['Triple assessment: ultrasound (± mammogram), discharge cytology; MRI / ductoscopy where available'], ['Microdochectomy (diagnostic and therapeutic) — exclude DCIS / carcinoma']),

  R('duct_ectasia', 'Duct ectasia / periductal mastitis', [
    s('c.breast_discharge_type', 'Green / multicoloured, several ducts', 4, 'Multicoloured multi-duct discharge'),
    s('exam.local_breast.breast_discharge_exam', 'Multiple ducts', 2, 'Discharge from several ducts'),
    s('social.smoking', 'Current smoker', 1, 'Smoking (periductal mastitis)'),
  ], ['Examination and imaging per age; exclude cancer if nipple retraction is new'], ['Reassurance; stop smoking; total duct excision for troublesome discharge or recurrent periareolar sepsis']),

  R('phyllodes_tumour', 'Phyllodes tumour', [
    s('c.breast_lump_growth', 'Rapidly growing', 3, 'Rapidly growing lump'),
    s('exam.local_breast.breast_mass_size', '>5', 2, 'Larger than 5 cm'),
    s('exam.local_breast.breast_mass_character', 'Mobile, smooth, rubbery', 1, 'Smooth, mobile (fibroadenoma-like)'),
    d('age_over_40', 1, 'Older than the usual fibroadenoma age'),
  ], ['Triple assessment with core biopsy (FNA cannot separate it from fibroadenoma)'], ['Wide excision with a clear margin (about 1 cm); mastectomy for a large tumour; MDT for borderline / malignant']),

  // ── Thyroid and neck (BTA 2014; ATA 2015; NICE NG12) ──────────────────────
  R('multinodular_goitre', 'Multinodular goitre (endemic / colloid)', [
    s('exam.neck_thyroid.nt_goitre', 'Multinodular goitre', 4, 'Multinodular goitre'),
    s('c.th_risk', 'Iodine-deficient area / others in the family with goitre', 2, 'Iodine-deficient area / family with goitre'),
    s('c.th_duration', ['1–5 years', 'Over 5 years'], 1, 'Long-standing'),
    s('exam.neck_thyroid.nt_who_grade', '2 — visible with the neck normal', 1, 'Visible goitre'),
  ], ['TFTs; ultrasound with FNA of a dominant or suspicious nodule', 'Chest X-ray / CT thoracic inlet if retrosternal; laryngoscopy before surgery'],
  ['Observe if small, euthyroid and benign', 'Surgery (usually total thyroidectomy) for compression, retrosternal extension, suspicion of cancer, toxicity or cosmesis; iodised salt in the community']),

  R('thyroid_cancer', 'Thyroid cancer (differentiated or medullary)', [
    s('exam.neck_thyroid.nt_consistency', 'Hard', 3, 'Hard thyroid nodule'),
    s('exam.neck_thyroid.nt_fixed', 'Fixed to surrounding structures', 3, 'Fixed thyroid mass'),
    s('exam.neck_thyroid.nt_nodes', ['Same side (levels II–VI)', 'Both sides', 'Supraclavicular'], 3, 'Cervical lymphadenopathy'),
    s('c.th_growth', 'Rapidly growing over weeks', 2, 'Growing nodule'),
    s('c.th_compression', 'Hoarse voice', 2, 'Hoarse voice'),
    s('exam.neck_thyroid.nt_voice', 'Hoarse', 2, 'Hoarse voice (recurrent laryngeal nerve)'),
    s('c.th_risk', ['Radiation to the neck in childhood', 'Family history of thyroid cancer or MEN (phaeochromocytoma, high calcium)'], 2, 'Neck radiation / family history (medullary: MEN 2)'),
    s('exam.neck_thyroid.nt_us', 'U4–U5 (suspicious / malignant)', 4, 'Suspicious ultrasound (U4–U5)'),
    s('exam.neck_thyroid.nt_fna', ['Thy4 / Bethesda V (suspicious)', 'Thy5 / Bethesda VI (malignant)'], 4, 'Suspicious / malignant cytology'),
    s('exam.neck_thyroid.nt_goitre', 'Solitary nodule', 1, 'Solitary nodule'),
  ], ['TFTs; ultrasound (U grade) and ultrasound-guided FNA (Thy / Bethesda)', 'Calcitonin and CEA if medullary is suspected — exclude phaeochromocytoma (plasma metanephrines) before any surgery', 'Laryngoscopy (vocal cords) before surgery'],
  ['Thyroid cancer MDT (NICE NG12: unexplained thyroid lump — urgent referral; stridor — same day)', 'Hemithyroidectomy or total thyroidectomy by risk (BTA / ATA), neck dissection for nodal disease; radio-iodine for selected differentiated cancer', 'Post-operative calcium / PTH, voice check, levothyroxine'],
  { icd10: 'C73', dangerous: true }),

  R('anaplastic_thyroid_cancer', 'Anaplastic thyroid cancer / thyroid lymphoma', [
    s('c.th_growth', 'Rapidly growing over weeks', 3, 'Rapidly enlarging over weeks'),
    s('exam.neck_thyroid.nt_consistency', 'Hard', 2, 'Hard'),
    s('exam.neck_thyroid.nt_fixed', 'Fixed to surrounding structures', 2, 'Fixed'),
    s('exam.neck_thyroid.nt_trachea', 'Compressed / stridor', 3, 'Stridor / tracheal compression'),
    s('c.th_compression', ['Difficulty breathing / noisy breathing', 'Hoarse voice'], 2, 'Breathing difficulty / hoarseness'),
    d('age_over_60', 1, 'Older age'),
  ], ['Urgent core biopsy (lymphoma vs anaplastic); CT neck and chest; airway assessment'],
  ['Same-day referral for stridor (NICE NG12); secure the airway; MDT — lymphoma is very treatable, anaplastic needs urgent palliative / systemic therapy'],
  { icd10: 'C73', dangerous: true, minAgeYears: 50 }),

  R('retrosternal_goitre', 'Retrosternal / compressive goitre', [
    s('exam.neck_thyroid.nt_retrosternal', ['Lower border not felt (retrosternal)', 'Pemberton sign positive (plethora on raising the arms)'], 4, 'Retrosternal extension / Pemberton sign'),
    s('c.th_compression', ['Difficulty breathing / noisy breathing', 'Worse lying flat', 'Difficulty swallowing'], 3, 'Compressive symptoms'),
    s('exam.neck_thyroid.nt_trachea', ['Deviated', 'Compressed / stridor'], 2, 'Tracheal deviation / compression'),
  ], ['CT neck and thoracic inlet (non-contrast if iodine would worsen toxicity)', 'Flow-volume loop / anaesthetic airway assessment; laryngoscopy'],
  ['Total thyroidectomy (cervical approach, sternotomy rarely); senior anaesthetist for a difficult airway', 'Stridor: emergency — airway first'],
  { dangerous: true }),

  R('subacute_thyroiditis', 'Subacute (de Quervain) thyroiditis', [
    s('c.th_pain', 'Yes', 3, 'Painful, tender thyroid'),
    s('c.th_toxic', ['Palpitations', 'Heat intolerance / sweating', 'Tremor'], 1, 'Transient thyrotoxic symptoms'),
    d('fever', 1, 'Fever'),
  ], ['TFTs, ESR / CRP; ultrasound'], ['NSAIDs or a short course of steroids; beta-blocker for symptoms; recheck TFTs (hypothyroid phase)']),

  R('metastatic_neck_node', 'Metastatic cervical lymph node (head and neck cancer)', [
    s('c.nl_ent', 'Yes', 3, 'Hoarseness / dysphagia / ear pain / nasal symptoms / mouth ulcer'),
    s('exam.lymph.nodes_finding', 'Palpable — hard, fixed', 3, 'Hard, fixed node'),
    s('exam.local_lump.lump_consistency', 'Hard', 2, 'Hard lump'),
    s('exam.neck_thyroid.nt_neck_site', ['Anterior triangle', 'Posterior triangle', 'Supraclavicular'], 1, 'Lateral / supraclavicular neck'),
    s('social.smoking', ['Current smoker', 'Ex-smoker'], 1, 'Smoking'),
    s('social.alcohol', 'Heavy', 1, 'Heavy alcohol'),
  ], ['ENT examination (nasendoscopy) for a primary; ultrasound-guided FNA / core biopsy', 'Do not excise the node before ENT / head and neck assessment (it compromises later surgery)', 'CT / MRI neck; chest imaging; HIV, EBV (nasopharyngeal carcinoma)'],
  ['Head and neck MDT (NICE NG12: unexplained neck lump at 45 or over — urgent referral)'],
  { dangerous: true, minAgeYears: 35 }),

  // ── Hernias and paediatric groin ──────────────────────────────────────────
  R('epigastric_hernia', 'Epigastric hernia', [
    s('c.he_site', 'Upper midline (epigastric)', 4, 'Upper midline swelling'),
    s('exam.hernia_exam.hx_site', 'Epigastric', 4, 'Epigastric hernia on examination'),
  ], ['Clinical; ultrasound if uncertain (fat-containing defects)'], ['Repair (suture or mesh) if symptomatic; check for divarication and other defects']),

  R('undescended_testis', 'Undescended testis', [
    s('exam.hernia_exam.hx_testes', ['Undescended — palpable in the groin', 'Undescended — impalpable'], 5, 'Undescended testis'),
    s('exam.genital.gen_testes', 'Undescended', 5, 'Undescended testis'),
  ], ['Examine warm and relaxed (exclude retractile); ultrasound is not needed to locate it (EAU / BAPU)', 'Bilateral impalpable: DSD / endocrine assessment'],
  ['Orchidopexy between 6 and 18 months of age (EAU paediatric urology 2021); laparoscopy for an impalpable testis', 'Late (adult) undescended testis: orchidopexy or orchidectomy, counselling about cancer and fertility'],
  { sex: 'male' }),

  // ── Postoperative ─────────────────────────────────────────────────────────
  R('anastomotic_leak', 'Anastomotic leak', [
    s('c.po_anastomosis', 'Yes', 2, 'Bowel anastomosis at the operation'),
    s('c.po_day', '>2', 1, 'Day 3 or later after surgery'),
    s('c.po_symptoms', 'Abdominal pain worse than expected', 3, 'Abdominal pain worse than expected'),
    s('c.po_drain', 'Bowel content / bile', 4, 'Bowel content / bile in the drain or wound'),
    s('exam.abdo_surgical.as_peritonism', PERITONISM_ANY, 2, 'Peritonism'),
    d('tachycardia', 1, 'Tachycardia (often the first sign)'),
    d('fever', 1, 'Fever'),
  ], ['CRP (rising after day 3), FBC, U&E, lactate; CT with oral / rectal contrast'],
  ['Resuscitate, antibiotics; return to theatre — washout and stoma (exteriorise or defunction) for a significant leak; percutaneous drainage for a small contained collection'],
  { dangerous: true }),

  R('postop_ileus', 'Postoperative ileus', [
    s('c.po_symptoms', ['Abdominal distension / vomiting', 'No bowel movement or wind'], 3, 'Distension / vomiting / no bowel movement after surgery'),
    s('exam.abdo.bowel_sounds', ['Reduced', 'Absent'], 1, 'Reduced bowel sounds'),
  ], ['U&E, potassium, magnesium; CT if over 5 days or any doubt (exclude leak, collection, obstruction)'],
  ['Nasogastric tube if vomiting, IV fluids, correct electrolytes, minimise opioids, mobilise'],
  { against: [s('exam.abdo_surgical.as_peritonism', PERITONISM_ANY, 3, 'Peritonism — not simple ileus: look for a leak')] }),

  R('burst_abdomen', 'Burst abdomen (fascial dehiscence)', [
    s('c.po_drain', 'Salmon-pink fluid from the wound', 5, 'Salmon-pink discharge from the wound'),
    s('c.po_day', '>3', 1, 'Days 4–14 after laparotomy'),
    s('c.wound_start', 'After surgery (wound breakdown)', 1, 'Surgical wound breaking down'),
  ], ['FBC, albumin, glucose; look for a leak or collection (CT)'],
  ['Cover bowel with warm saline-soaked packs, reassure, analgesia; return to theatre for mass closure (or temporary abdominal closure / NPWT if contaminated)', 'Correct nutrition, anaemia and infection'],
  { dangerous: true }),

  R('enterocutaneous_fistula', 'Enterocutaneous fistula', [
    s('c.po_drain', 'Bowel content / bile', 3, 'Bowel content from the wound or drain'),
    s('c.st_reason', 'Typhoid perforation', 1, 'After typhoid perforation surgery'),
  ], ['Fistulogram / CT (anatomy, collection, distal obstruction); U&E, magnesium, albumin'],
  ['SNAP: Sepsis control, Nutrition (enteral or parenteral), Anatomy, Protect the skin (stoma bag / NPWT fistula adaptor) and Plan — most low-output fistulae close; definitive surgery after 3–6 months']),

  R('postop_atelectasis', 'Postoperative atelectasis / chest infection', [
    s('c.po_symptoms', 'Cough / breathlessness', 2, 'Cough / breathlessness after surgery'),
    s('c.po_day', '<3', 1, 'First 2 days after surgery'),
    d('hypoxia', 1, 'Low saturation'),
  ], ['Chest examination, SpO₂; chest X-ray if not settling'], ['Analgesia, early mobilisation, chest physiotherapy; antibiotics if pneumonia']),

  R('cannula_phlebitis', 'IV cannula phlebitis / line infection', [
    s('c.po_symptoms', 'Red painful drip site', 4, 'Red, painful drip site'),
    s('c.fever_source', 'IV line site', 3, 'IV line site'),
  ], ['Blood cultures (peripheral and through the line)'], ['Remove the cannula; resite only if needed; antibiotics if spreading cellulitis or bacteraemia']),

  R('stoma_necrosis', 'Stoma ischaemia / necrosis', [
    s('exam.stoma_exam.sx_colour', ['Dusky', 'Black / necrotic'], 5, 'Dusky / black stoma'),
    s('c.st_problem', 'Stoma turning dark / black', 4, 'Stoma turning dark'),
  ], ['Test-tube (glass tube and torch) check of the depth of necrosis; CT if deep'], ['Necrosis below the fascia: urgent refashioning in theatre; superficial: observe'], { dangerous: true }),

  R('stoma_complication', 'Stoma complication (retraction, prolapse, parastomal hernia, stenosis, skin)', [
    s('c.st_problem', ['Sore / broken skin around the stoma', 'Leaking bag', 'Stoma sinking in (retraction)', 'Stoma coming out further (prolapse)', 'Bulge around the stoma (parastomal hernia)', 'Bleeding'], 3, 'Stoma problem reported'),
    s('exam.stoma_exam.sx_complications', ['Prolapse', 'Parastomal hernia', 'Stenosis', 'Mucocutaneous separation', 'Peristomal skin excoriation', 'Peristomal abscess / fistula', 'Bleeding / varices'], 4, 'Stoma complication on examination'),
    s('exam.stoma_exam.sx_height', 'Retracted below the skin', 2, 'Retracted stoma'),
  ], ['Stoma nurse / therapist review; CT for a parastomal hernia'], ['Appliance refit, convexity, barrier products; surgical refashioning or reversal for persistent problems']),

  R('high_output_stoma', 'High-output stoma (dehydration risk)', [
    s('c.st_problem', 'Very high output (over 1.5 L a day)', 4, 'Output over 1.5 L a day'),
    s('exam.stoma_exam.sx_output', 'High output (over 1.5 L a day)', 4, 'High output'),
    s('c.st_type', ['End ileostomy', 'Loop ileostomy'], 1, 'Ileostomy'),
  ], ['U&E, magnesium, urine sodium; exclude infection (C. difficile) and obstruction'],
  ['Restrict hypotonic drinks, oral rehydration solution (St Mark’s), loperamide before meals, PPI; IV fluids if dehydrated; early reversal if feasible']),

  // ── Wounds and the diabetic foot ──────────────────────────────────────────
  R('diabetic_foot_osteomyelitis', 'Diabetic foot osteomyelitis', [
    s('pmh.diabetes', 'Yes', 3, 'Diabetes'),
    s('exam.local_wound.wound_ptb', 'Positive', 5, 'Probe-to-bone positive'),
    s('exam.cond_diabetic_foot_exam.df_ex_probe', 'Positive', 5, 'Probe-to-bone positive'),
    s('exam.local_wound.wound_base', 'Bone palpable (probe-to-bone)', 4, 'Bone palpable in the wound'),
    s('exam.local_wound.wound_floor', 'Exposed bone', 3, 'Exposed bone'),
    s('exam.cond_diabetic_foot_exam.df_ex_xray', 'Bone erosion / periosteal reaction / destruction', 3, 'X-ray changes of osteomyelitis'),
    s('c.wound_site', ['Foot (sole / heel)', 'Foot (dorsum)', 'Toe(s)'], 1, 'Foot ulcer'),
  ], ['Plain X-ray (repeat at 2–4 weeks if normal); MRI if available', 'ESR / CRP; bone biopsy (percutaneous or at surgery) for culture and histology before or off antibiotics (IWGDF / IDSA 2023)'],
  ['Surgical resection of infected bone (e.g. toe / ray amputation) with a culture of the margin, or antibiotics alone for selected forefoot disease', 'Antibiotics about 6 weeks without resection; about 3 weeks after minor amputation with a positive bone margin (IWGDF / IDSA 2023)', 'Off-loading, vascular assessment, glycaemic control'],
  { icd10: 'M86.17' }),

  R('charcot_foot', 'Active Charcot neuro-osteoarthropathy', [
    s('exam.cond_diabetic_foot_exam.df_ex_charcot', 'Yes', 5, 'Hot, swollen, deformed foot'),
    s('exam.limb_neuro.ln_foot_deformity', 'Present', 2, 'Foot deformity'),
    s('exam.limb_neuro.ln_sensation', 'Monofilament not felt (protective sensation lost)', 2, 'Neuropathy'),
    s('pmh.diabetes', 'Yes', 2, 'Diabetes'),
  ], ['Foot X-ray (MRI if normal); skin temperature difference to the other foot (over 2 °C)', 'Exclude infection (no ulcer, normal CRP) and DVT'],
  ['Immobilise at once in a non-removable knee-high cast / device and keep non-weight-bearing until remission — do not wait for imaging (IWGDF 2023)', 'Specialist foot team; custom footwear after remission'],
  { against: [s('exam.local_wound.wound_iwii', ['Local overt (erythema, warmth, swelling, pus, new pain, odour)', 'Spreading (extending erythema, lymphangitis, crepitus)'], 2, 'Ulcer with infection — exclude osteomyelitis / abscess')] }),

  R('clti', 'Chronic limb-threatening ischaemia', [
    s('exam.cond_diabetic_foot_exam.df_ex_toe_pressure', '<30', 4, 'Toe pressure under 30 mmHg'),
    s('exam.limb_vascular.lv_abpi', '<0.4', 3, 'ABPI under 0.4'),
    s('c.pain_night', 'Yes', 2, 'Rest / night pain'),
    s('exam.limb_vascular.lv_pulses', ['Absent — Doppler signal present', 'Absent — no Doppler signal'], 2, 'Absent foot pulses'),
    s('exam.limb_vascular.lv_colour', 'Black (gangrene)', 2, 'Gangrene'),
    s('exam.local_wound.wound_aetiology', ['Arterial', 'Diabetic neuro-ischaemic', 'Mixed arterial–venous'], 1, 'Ischaemic ulcer'),
  ], ['ABPI with toe pressures / TBI (ABPI is falsely high in diabetes and CKD); arterial duplex, CT or angiography', 'WIfI stage (Wound, Ischaemia, foot Infection)'],
  ['Urgent vascular referral for revascularisation (Global Vascular Guidelines 2019); no compression; no sharp debridement of dry ischaemic tissue before vascular assessment', 'Best medical therapy: antiplatelet, statin, stop smoking, glycaemic control; analgesia'],
  { icd10: 'I70.22', dangerous: true }),

  R('stalled_wound', 'Hard-to-heal (stalled) wound — look for the cause', [
    s('exam.local_wound.wound_area_change', ['Reduced by under 40%', 'Same or larger'], 4, 'Area reduced by under 40% in 4 weeks'),
    s('exam.local_wound.wound_biofilm', 'Yes', 2, 'Biofilm suspected'),
    s('exam.local_wound.wound_edge_advancing', 'Static / rolled, not advancing', 2, 'Edge not advancing'),
    s('c.wh_duration', ['1–3 months', '3–12 months', '1–10 years'], 1, 'Open for over a month'),
    s('c.wh_nutrition', ['Eating less than half of usual', 'Weight loss over 5% in 3 months'], 1, 'Poor nutrition'),
    s('c.wh_glucose', ['HbA1c 7–9%', 'HbA1c over 9% / sugars high'], 1, 'Poor glycaemic control'),
  ], ['Reassess the cause (ABPI / toe pressure, duplex, glucose, nutrition, HIV, sickle cell); biopsy the edge if open over 3 months or atypical (Marjolin, pyoderma, vasculitis)', 'Tissue culture if infection is suspected (IWII 2022)'],
  ['Therapeutic cleansing and debridement to disrupt biofilm, then a topical antimicrobial (silver, iodine, PHMB or honey) for 2 weeks and review (the "2-week challenge")', 'Treat the cause: compression for venous, revascularisation for arterial, off-loading for pressure / diabetic', 'Advanced therapies (NPWT, skin graft) once the bed is clean']),

  R('tropical_ulcer', 'Tropical (phagedenic) ulcer', [
    s('c.wound_size_change', 'Rapidly increasing', 2, 'Rapidly enlarging ulcer'),
    s('c.wound_site', ['Leg (shin / calf)', 'Ankle', 'Foot (dorsum)'], 1, 'Lower leg'),
    s('c.wound_odour', 'Yes', 1, 'Foul smell'),
    s('exam.general.nutrition', ['Underweight', 'Wasted / cachectic'], 2, 'Malnourished'),
  ], ['Swab, FBC, HIV test; biopsy if chronic (SCC can arise)'], ['Cleansing, debridement, penicillin + metronidazole per guideline; nutrition; skin graft once clean']),

  R('traditional_application_injury', 'Wound harmed by a traditional / caustic application', [
    s('c.wh_traditional', ['Kerosene / petrol', 'Battery acid / caustic', 'Palm oil / cow dung / soil', 'Herbs / leaves', 'Hot water / hot compress', 'Scarification / native incisions'], 4, 'Traditional / home application to the wound'),
    s('c.burn_first_aid', ['Kerosene / petrol', 'Cow dung / soil', 'Herbs / leaves', 'Raw egg / palm oil / native application', 'Toothpaste'], 3, 'Harmful application to the burn'),
  ], ['Wound swab / tissue culture (soil contamination: Clostridia, Gram-negatives)'], ['Remove all applied material with copious irrigation; debride; tetanus prophylaxis (tetanus-prone); treat chemical injury as a burn', 'Explain kindly why these applications delay healing']),

  R('tetanus', 'Tetanus', [
    s('c.wh_trismus', 'Yes', 5, 'Trismus / neck stiffness / spasms after a wound'),
    s('c.wh_traditional', 'Palm oil / cow dung / soil', 1, 'Soil / dung contamination'),
    s('c.injury_tetanus', 'No', 1, 'Tetanus immunisation not up to date'),
    s('c.burn_tetanus', 'No', 1, 'Tetanus immunisation not up to date'),
    // Specialty audit batch 4a (WHO 2019 tetanus; Ablett grading): the tetanus history and examination.
    s('c.tet_trismus', 'Yes', 5, 'Trismus'),
    s('c.tet_spasms', 'Yes', 4, 'Painful spasms set off by touch or noise'),
    s('c.tet_swallow', 'Yes', 2, 'Spasms affecting swallowing / breathing'),
    s('exam.infect_exam.ifx_tetanus', ['Trismus', 'Risus sardonicus', 'Neck / back rigidity, opisthotonus', 'Board-like abdomen', 'Generalised spasms', 'Spatula test positive (bites the spatula)', 'Autonomic instability (labile BP / HR, sweating)'], 5, 'Tetanus signs'),
    s('c.tet_vaccine', ['Incomplete / over 10 years', 'Never / unknown'], 1, 'Not fully vaccinated'),
    s('c.tet_onset_period', 'Under 48 hours', 1, 'Short period of onset (severe)'),
  ], ['Clinical diagnosis (spatula test); no test excludes it', 'Grade severity (Ablett); incubation under 7 days and onset under 48 hours predict severe disease'],
  ['EMERGENCY: quiet dark room, airway, human tetanus immunoglobulin (or equine antitoxin), metronidazole, wound debridement; diazepam / magnesium for spasms; ICU / tracheostomy for severe tetanus; autonomic instability: magnesium, avoid abrupt beta-blockade (WHO)', 'Start the tetanus vaccine course (the disease does not give immunity)'],
  { icd10: 'A35', dangerous: true }),

  R('masd', 'Moisture-associated skin damage (incontinence dermatitis), not a pressure injury', [
    s('exam.pressure_area.pa_moisture', 'Yes', 4, 'Diffuse, shiny damage in skin folds / perianal area, not over a bony point'),
    s('exam.pressure_area.pa_continence', ['Urinary incontinence', 'Faecal incontinence', 'Both'], 2, 'Incontinence'),
    s('exam.local_wound.wound_moisture', 'Wet / macerated edges', 1, 'Wet, macerated skin'),
  ], ['Inspect for candida (satellite lesions)'], ['Continence care, pH-balanced cleanser, barrier film / cream; treat candida; reposition as for pressure risk']),

  // ── Burns (ISBI 2016 / 2018; ABA; ATLS 10th) ──────────────────────────────
  R('carbon_monoxide_poisoning', 'Carbon monoxide (± cyanide) poisoning', [
    s('c.burn_enclosed', 'Yes', 2, 'Enclosed-space fire / smoke'),
    s('c.burn_co_symptoms', 'Yes', 4, 'Headache, confusion, vomiting or collapse after smoke'),
    s('exam.airway_inhalation.airway_cohb', '>10', 4, 'Carboxyhaemoglobin over 10%'),
    s('exam.airway_inhalation.airway_co_signs', ['Headache / nausea', 'Confusion / reduced GCS', 'Cherry-red colour (late, unreliable)'], 3, 'Carbon monoxide features'),
    s('c.burn_loc', 'Yes', 2, 'Loss of consciousness'),
    d('altered_mentation', 1, 'Altered consciousness'),
  ], ['Blood gas with carboxyhaemoglobin and lactate — pulse oximetry reads falsely normal', 'ECG; lactate over 8 mmol/L in smoke inhalation suggests cyanide'],
  ['100% oxygen by non-rebreathing mask (or intubation) until carboxyhaemoglobin is under 5% and symptoms resolve', 'Hydroxocobalamin for suspected cyanide toxicity where available', 'Pregnant women: longer oxygen; hyperbaric oxygen is rarely available — do not delay burn care for it'],
  { icd10: 'T58', dangerous: true }),

  R('circumferential_burn', 'Circumferential deep burn needing escharotomy', [
    s('exam.local_burn.burn_areas', ['Circumferential limb', 'Circumferential chest'], 3, 'Circumferential burn'),
    s('exam.local_burn.burn_circumferential_perfusion', 'Compromised', 4, 'Distal perfusion compromised'),
    s('exam.local_burn.burn_escharotomy', 'Needed — not yet done', 4, 'Escharotomy needed'),
    s('exam.local_burn.burn_depth', ['Full thickness', 'Deep partial thickness'], 1, 'Deep burn'),
    s('exam.local_burn.burn_compartment', 'Tense / pain on passive stretch', 2, 'Tense compartments'),
  ], ['Hourly distal perfusion (capillary refill, Doppler, pulse oximetry on a digit); ventilation pressures for a chest burn'],
  ['Escharotomy without delay: mid-axial incisions through the full depth of the eschar (limbs, digits, chest / abdomen) with diathermy — do not wait for loss of pulses', 'Fasciotomy if compartments remain tight (electrical, crush, late presentation)'],
  { dangerous: true }),

  R('toxic_shock_burn', 'Toxic shock syndrome after a burn (child)', [
    s('c.burn_child_illness', 'Yes', 5, 'Fever, rash, vomiting / diarrhoea or irritability days after the burn'),
    s('c.burn_mechanism', 'Scald (hot liquid)', 1, 'Scald'),
    d('fever', 2, 'Fever'),
    d('tachycardia', 1, 'Tachycardia'),
    d('hypotension', 2, 'Hypotension'),
  ], ['FBC, U&E, LFT, clotting, CK, blood cultures, wound swab (toxin-producing Staphylococcus aureus / Streptococcus)'],
  ['Emergency: fluid resuscitation, IV anti-staphylococcal antibiotic plus clindamycin (toxin suppression) per local guideline, wound care; consider fresh frozen plasma or IV immunoglobulin with paediatric intensive care', 'Can follow even a small burn (often under 10% TBSA, 2–4 days after the burn, under 5 years)'],
  { dangerous: true, maxAgeYears: 16 }),

  R('burn_nai', 'Non-accidental burn (child)', [
    s('c.burn_nai_concern', 'Yes', 4, 'Story inconsistent with the injury'),
    s('exam.cond_acute_burn_exam.ab_ex_pattern', 'Inconsistent (glove / stocking scald, sharp tide-lines, spared flexures, cigarette marks, delay)', 4, 'Burn pattern inconsistent with the account'),
    s('c.ab_circumstances', 'Account unclear or inconsistent', 3, 'Account unclear or inconsistent'),
    s('c.burn_delay', ['1–3 days', 'Over 3 days'], 1, 'Delay in seeking care'),
    s('c.burn_mechanism', ['Scald (hot liquid)', 'Contact (hot object)'], 1, 'Scald / contact burn'),
  ], ['Senior review; full skin examination with a body map and photographs; skeletal survey per local child protection policy for young children'],
  ['Admit for safety; document the account verbatim; follow the local child protection procedure before discharge'],
  { dangerous: true, maxAgeYears: 16 }),
];
