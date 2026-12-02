/**
 * History modules for general surgery, wounds and burns (specialty audit
 * batch 3, 30 Nov 2026): the acute abdomen (SOCRATES-plus, peritonism,
 * bowel function, enteric fever), the child with abdominal pain, GI bleeding,
 * colorectal red flags (NICE NG12), anorectal symptoms, dysphagia, jaundice,
 * hernia, thyroid, neck lump, stoma, the postoperative patient, the wound
 * history (previous dressings and traditional applications, exudate,
 * infection, nutrition, glycaemic control) and burn healing / scar history.
 *
 * Same contract as modules.ts: dropdowns with "Unknown" where it is a real
 * answer, red-flag answers highlighted. Question ids are new (never renamed),
 * so saved clerkings keep their answers. The burn, breast and wound_ulcer
 * modules in modules.ts were extended in place.
 *
 * Sources:
 *  - WSES Jerusalem guidelines on acute appendicitis (Di Saverio S et al.
 *    World J Emerg Surg 2020;15:27); WSES perforated peptic ulcer (Tarasconi A
 *    et al. 2020;15:3); WSES/Bologna adhesive small-bowel obstruction (Ten Broek
 *    RPG et al. 2018;13:24).
 *  - NICE NG12 Suspected cancer: recognition and referral (2015, updated 2023);
 *    NICE DG56 FIT for suspected colorectal cancer (2023).
 *  - NICE CG141 Acute upper GI bleeding in over 16s (2012, updated 2016);
 *    Blatchford O et al. Lancet 2000;356:1318 (Glasgow–Blatchford score).
 *  - Tokyo Guidelines 2018 (TG18) for acute cholangitis and cholecystitis.
 *  - HerniaSurge Group. International guidelines for groin hernia management.
 *    Hernia 2018;22:1-165.
 *  - British Thyroid Association guidelines (Perros P et al. Clin Endocrinol
 *    2014;81 Suppl 1:1-122); ATA 2015 (Haugen BR et al. Thyroid 2016;26:1-133).
 *  - International Wound Infection Institute. Wound infection in clinical
 *    practice: principles of best practice (IWII 2022); TIMERS (Atkin L et al.
 *    J Wound Care 2019;28 Suppl 3a).
 *  - ISBI Practice Guidelines for Burn Care (Burns 2016;42:953; 2018;44:1617):
 *    first aid (cool running water for 20 minutes within 3 h), inhalation,
 *    carbon monoxide; toxic shock syndrome in children with small burns.
 */
import type { QuestionModule } from './types';

const YNU = ['Yes', 'No', 'Unknown'];
const ABDO_SITES = ['Around the umbilicus (central)', 'Upper abdomen (epigastrium)', 'Right upper abdomen', 'Left upper abdomen', 'Right lower abdomen', 'Left lower abdomen',
  'Lower abdomen (suprapubic)', 'Loin / flank', 'Whole abdomen', 'Unknown'];

export const GENSURG_MODULES: Record<string, QuestionModule> = {
  acute_abdo: {
    id: 'acute_abdo',
    title: 'Abdominal pain — surgical history',
    questions: [
      { id: 'gs_pain_start', label: 'Where the pain started', type: 'select', options: ABDO_SITES },
      { id: 'gs_pain_now', label: 'Where the pain is now', type: 'select', options: ABDO_SITES },
      { id: 'gs_migration', label: 'Pain moved from around the umbilicus to the right lower abdomen', type: 'select', options: YNU },
      { id: 'gs_pain_onset', label: 'How the pain began', type: 'select', options: ['Sudden and severe (like a blow)', 'Built up over hours', 'Gradual over days', 'Unknown'],
        redFlags: ['Sudden and severe (like a blow)'] },
      { id: 'gs_peritonism_hx', label: 'Pain worse on moving, coughing or going over bumps; lies still', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'gs_pain_vs_signs', label: 'Pain severe but the abdomen soft (pain out of proportion to the signs)', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: 'Mesenteric ischaemia until proven otherwise in an older patient or one with AF.' },
      { id: 'gs_shoulder_tip', label: 'Shoulder-tip pain', type: 'select', options: YNU },
      { id: 'gs_back_radiation', label: 'Pain going straight through to the back', type: 'select', options: YNU },
      { id: 'gs_vomit_order', label: 'Vomiting and the pain', type: 'select', options: ['No vomiting', 'Pain first, then vomiting', 'Vomiting first, then pain', 'Repeated / persistent vomiting', 'Unknown'] },
      { id: 'gs_anorexia', label: 'Loss of appetite with the pain', type: 'select', options: YNU },
      { id: 'gs_last_stool', label: 'Bowels last opened', type: 'select', options: ['Today', '1–2 days ago', '3–5 days ago', 'Over 5 days ago', 'Unknown'] },
      { id: 'gs_flatus', label: 'Passing wind (flatus)', type: 'select', options: ['Yes', 'No — not since the pain started', 'Unknown'], redFlags: ['No — not since the pain started'] },
      { id: 'gs_distension', label: 'Abdomen swelling up', type: 'select', options: ['No', 'Gradually over days', 'Rapidly over hours', 'Unknown'] },
      { id: 'gs_fever_days', label: 'Fever before the pain', type: 'select', options: ['No fever', 'Fever for under 1 week', 'Fever for 1–2 weeks', 'Fever for over 2 weeks', 'Unknown'],
        hint: 'A week or more of fever, then sudden pain: typhoid (enteric) perforation.' },
      { id: 'gs_typhoid', label: 'Treated for typhoid ("malaria and typhoid") recently', type: 'select', options: ['No', 'Yes — oral treatment', 'Yes — injections / admitted', 'Unknown'] },
      { id: 'gs_enteric', label: 'Headache, diarrhoea or constipation with the fever (enteric fever)', type: 'select', options: YNU },
      { id: 'gs_prev_abdo_surgery', label: 'Previous abdominal operation', type: 'multiselect',
        options: ['None', 'Laparotomy', 'Caesarean section', 'Appendicectomy', 'Hernia repair', 'Laparoscopy', 'Other', 'Unknown'] },
      { id: 'gs_known_hernia', label: 'Known hernia (groin, umbilical, scar)', type: 'select', options: ['No', 'Yes — goes back', 'Yes — no longer goes back', 'Unknown'],
        redFlags: ['Yes — no longer goes back'] },
      { id: 'gs_nsaid', label: 'NSAIDs (diclofenac, ibuprofen, piroxicam), aspirin or steroids', type: 'select', options: YNU },
      { id: 'gs_alcohol_binge', label: 'Heavy drinking before the pain', type: 'select', options: YNU },
      { id: 'gs_gallstones', label: 'Known gallstones, or similar pain after fatty meals', type: 'select', options: YNU },
      { id: 'gs_af', label: 'Irregular heartbeat (AF), recent heart attack or a clotting tendency', type: 'select', options: YNU },
      { id: 'gs_trauma', label: 'Injury to the abdomen', type: 'select', options: ['None', 'Blunt (road crash, fall, blow)', 'Stab wound', 'Gunshot', 'Unknown'], redFlags: ['Stab wound', 'Gunshot'] },
      { id: 'gs_urinary', label: 'Urinary symptoms', type: 'select', options: ['None', 'Burning / frequency', 'Blood in the urine', 'Colicky loin-to-groin pain', 'Unknown'] },
      { id: 'gs_gynae', label: 'Women: missed period, vaginal bleeding or discharge', type: 'select',
        options: ['Not applicable', 'None', 'Missed / late period', 'Vaginal bleeding', 'Vaginal discharge', 'Unknown'], redFlags: ['Missed / late period', 'Vaginal bleeding'] },
    ],
  },

  child_abdo: {
    id: 'child_abdo',
    title: 'Child with abdominal pain or vomiting',
    questions: [
      { id: 'ca_screaming', label: 'Bouts of screaming and drawing up the legs, pale and quiet between bouts', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'ca_stool', label: 'Stool', type: 'select', options: ['Normal', 'Red-currant jelly (blood and mucus)', 'Blood-stained', 'Diarrhoea', 'Not passed', 'Unknown'],
        redFlags: ['Red-currant jelly (blood and mucus)'] },
      { id: 'ca_vomit', label: 'Vomiting', type: 'select', options: ['None', 'Milk / food', 'Green (bile)', 'Projectile, not green, after feeds', 'Unknown'], redFlags: ['Green (bile)'] },
      { id: 'ca_mass', label: 'Lump felt in the tummy by the parent', type: 'select', options: YNU },
      { id: 'ca_recent_illness', label: 'Recent cold, viral illness or diarrhoea', type: 'select', options: YNU },
      { id: 'ca_wet_nappies', label: 'Wet nappies / urine in the last 12 hours', type: 'select', options: ['Normal', 'Reduced', 'None'], redFlags: ['None'] },
      { id: 'ca_worms', label: 'Passed or vomited worms, or not dewormed', type: 'select', options: YNU },
      { id: 'ca_groin', label: 'Swelling in the groin or scrotum', type: 'select', options: YNU },
    ],
  },

  gi_bleed_hx: {
    id: 'gi_bleed_hx',
    title: 'GI bleeding',
    questions: [
      { id: 'gb_type', label: 'What was seen', type: 'multiselect',
        options: ['Fresh red blood in vomit (haematemesis)', 'Coffee-ground vomit', 'Black tarry stool (melaena)', 'Dark red blood / clots per rectum', 'Blood mixed with the stool', 'Bright red blood on the paper / dripping', 'Unknown'],
        redFlags: ['Fresh red blood in vomit (haematemesis)', 'Black tarry stool (melaena)', 'Dark red blood / clots per rectum'] },
      { id: 'gb_retching', label: 'Retching or vomiting before the blood appeared', type: 'select', options: YNU },
      { id: 'gb_syncope', label: 'Fainted or nearly fainted', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'gb_liver', label: 'Liver disease, hepatitis B / C, schistosomiasis or a big spleen (varices?)', type: 'select', options: YNU },
      { id: 'gb_drugs', label: 'Medicines', type: 'multiselect', options: ['None', 'NSAIDs (diclofenac, ibuprofen, piroxicam)', 'Aspirin / clopidogrel', 'Warfarin / DOAC / heparin', 'Steroids', 'Herbal remedies', 'Unknown'] },
      { id: 'gb_previous', label: 'Previous GI bleed or ulcer', type: 'select', options: YNU },
      { id: 'gb_cardiac', label: 'Heart failure or heart disease', type: 'select', options: YNU },
      { id: 'gb_urea', label: 'Blood urea (if known)', type: 'number', unit: 'mmol/L' },
      { id: 'gb_hb', label: 'Haemoglobin (if known)', type: 'number', unit: 'g/dL' },
      { id: 'gb_gbs', label: 'Glasgow–Blatchford score (if calculated)', type: 'number', unit: '' },
    ],
  },

  colorectal_hx: {
    id: 'colorectal_hx',
    title: 'Bowel habit and colorectal red flags (NICE NG12)',
    questions: [
      { id: 'cr_change', label: 'Change in bowel habit', type: 'select', options: ['None', 'Looser / more frequent for over 6 weeks', 'New constipation', 'Alternating', 'Unknown'] },
      { id: 'cr_bleed', label: 'Rectal bleeding', type: 'select', options: ['None', 'On the paper only, after straining', 'Dripping into the pan', 'Mixed with the stool', 'Dark blood / clots', 'Unknown'] },
      { id: 'cr_mucus', label: 'Mucus in the stool', type: 'select', options: YNU },
      { id: 'cr_tenesmus', label: 'Feeling of incomplete emptying (tenesmus)', type: 'select', options: YNU },
      { id: 'cr_weight', label: 'Unexplained weight loss', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cr_anaemia', label: 'Known iron-deficiency anaemia', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cr_family', label: 'Close relative with bowel cancer (especially under 50) or polyps', type: 'select', options: YNU },
      { id: 'cr_obstructive', label: 'Colicky pain with distension and difficulty passing wind', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'cr_fit', label: 'FIT (faecal immunochemical test), if done', type: 'select', options: ['Not done', 'Under 10 µg Hb/g', '10 µg Hb/g or more'], redFlags: ['10 µg Hb/g or more'] },
    ],
  },

  anorectal_hx: {
    id: 'anorectal_hx',
    title: 'Anorectal symptoms',
    questions: [
      { id: 'ar_pain_defecation', label: 'Tearing pain on opening the bowels, lasting minutes to hours', type: 'select', options: YNU },
      { id: 'ar_lump', label: 'Lump at the anus', type: 'select',
        options: ['None', 'Comes out and goes back by itself', 'Has to be pushed back', 'Stays out', 'Painful hard lump appeared suddenly', 'Unknown'] },
      { id: 'ar_discharge', label: 'Discharge', type: 'select', options: ['None', 'Pus from an opening near the anus', 'Mucus / wetness', 'Faecal soiling', 'Unknown'] },
      { id: 'ar_swelling', label: 'Painful swelling beside the anus with fever', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'ar_previous', label: 'Previous anal problems or surgery', type: 'multiselect', options: ['None', 'Abscess drained', 'Fistula surgery', 'Haemorrhoid surgery', 'Fissure treatment', 'Unknown'] },
      { id: 'ar_continence', label: 'Control of wind and stool', type: 'select', options: ['Normal', 'Soiling', 'Incontinent of wind', 'Incontinent of stool', 'Unknown'] },
      { id: 'ar_risk', label: 'Conditions that change anal disease', type: 'multiselect', options: ['None', 'HIV', 'Crohn disease / colitis', 'Tuberculosis', 'Diabetes', 'Pregnancy / recent childbirth', 'Unknown'] },
      { id: 'ar_straining', label: 'Straining / hard stools', type: 'select', options: YNU },
    ],
  },

  dysphagia_hx: {
    id: 'dysphagia_hx',
    title: 'Difficulty swallowing',
    questions: [
      { id: 'dy_level', label: 'Where food sticks', type: 'select', options: ['Throat (high)', 'Behind the breastbone', 'Lower chest / upper abdomen', 'Unknown'] },
      { id: 'dy_progression', label: 'Pattern', type: 'select', options: ['Solids first, now liquids too (progressive)', 'Solids and liquids from the start', 'Comes and goes', 'Unknown'],
        redFlags: ['Solids first, now liquids too (progressive)'] },
      { id: 'dy_caustic', label: 'Swallowed caustic soda, acid or bleach (at any age)', type: 'select', options: YNU },
      { id: 'dy_odynophagia', label: 'Pain on swallowing', type: 'select', options: YNU },
      { id: 'dy_regurgitation', label: 'Brings back undigested food / coughs at night', type: 'select', options: YNU },
      { id: 'dy_weight', label: 'Weight loss', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'dy_heartburn', label: 'Long-standing heartburn', type: 'select', options: YNU },
    ],
  },

  jaundice_hx: {
    id: 'jaundice_hx',
    title: 'Jaundice',
    questions: [
      { id: 'ja_pain', label: 'Pain with the jaundice', type: 'select', options: ['Painless', 'Right upper abdominal pain', 'Colicky pain', 'Unknown'] },
      { id: 'ja_itch', label: 'Itching', type: 'select', options: YNU },
      { id: 'ja_stool_urine', label: 'Pale stools and dark urine', type: 'select', options: YNU },
      { id: 'ja_rigors', label: 'Fever with rigors', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'ja_weight', label: 'Weight loss / loss of appetite', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'ja_course', label: 'Course', type: 'select', options: ['Getting deeper steadily', 'Comes and goes', 'Improving', 'Unknown'] },
      { id: 'ja_hepatitis', label: 'Hepatitis status', type: 'select', options: ['Hepatitis B', 'Hepatitis C', 'Negative', 'Never tested', 'Unknown'] },
      { id: 'ja_herbal', label: 'Herbal / traditional medicines recently', type: 'select', options: YNU },
      { id: 'ja_previous_biliary', label: 'Previous gallbladder or bile-duct surgery', type: 'select', options: YNU },
    ],
  },

  hernia_hx: {
    id: 'hernia_hx',
    title: 'Hernia',
    questions: [
      { id: 'he_site', label: 'Site', type: 'select',
        options: ['Groin (inguinal)', 'Upper thigh below the groin crease', 'Umbilicus / around the navel', 'Upper midline (epigastric)', 'Through a scar (incisional)', 'Beside a stoma', 'Scrotum', 'Other', 'Unknown'] },
      { id: 'he_reducible', label: 'Does it go back', type: 'select', options: ['Goes back by itself on lying', 'Pushed back by hand', 'Recently stopped going back', 'Never went back', 'Unknown'],
        redFlags: ['Recently stopped going back'] },
      { id: 'he_stuck_hours', label: 'Hours since it became painful or stuck', type: 'number', unit: 'h' },
      { id: 'he_pain', label: 'Pain', type: 'select', options: ['None / dragging only', 'Aching on activity', 'Severe and constant', 'Unknown'], redFlags: ['Severe and constant'] },
      { id: 'he_obstruction', label: 'Vomiting, distension or no stool / wind since it became stuck', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'he_skin', label: 'Skin over it red, purple or dark', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'he_previous_repair', label: 'Previous repair at this site (recurrent)', type: 'select', options: ['No', 'Once', 'More than once', 'Unknown'] },
      { id: 'he_straining', label: 'Straining factors', type: 'multiselect',
        options: ['None', 'Chronic cough', 'Constipation', 'Difficulty passing urine (prostate)', 'Heavy lifting at work', 'Pregnancy', 'Ascites', 'Unknown'] },
      { id: 'he_child', label: 'Child: born premature, or swelling in the groin when crying', type: 'select',
        options: ['Not applicable', 'Premature (under 37 weeks)', 'Swelling when crying', 'Both', 'Neither'] },
    ],
  },

  thyroid_hx: {
    id: 'thyroid_hx',
    title: 'Thyroid swelling',
    questions: [
      { id: 'th_duration', label: 'How long the swelling has been there', type: 'select', options: ['Under 3 months', '3–12 months', '1–5 years', 'Over 5 years', 'Unknown'] },
      { id: 'th_growth', label: 'Growth', type: 'select', options: ['Static', 'Slowly growing', 'Rapidly growing over weeks', 'Sudden painful enlargement (bleed into a cyst)', 'Unknown'],
        redFlags: ['Rapidly growing over weeks'] },
      { id: 'th_compression', label: 'Pressure symptoms', type: 'multiselect',
        options: ['None', 'Difficulty breathing / noisy breathing', 'Worse lying flat', 'Difficulty swallowing', 'Hoarse voice', 'Unknown'],
        redFlags: ['Difficulty breathing / noisy breathing', 'Hoarse voice'] },
      { id: 'th_toxic', label: 'Overactive thyroid symptoms', type: 'multiselect',
        options: ['None', 'Weight loss with a good appetite', 'Palpitations', 'Heat intolerance / sweating', 'Tremor', 'Eye symptoms (staring, grittiness, double vision)', 'Frequent stools', 'Unknown'] },
      { id: 'th_hypo', label: 'Underactive thyroid symptoms', type: 'multiselect', options: ['None', 'Weight gain', 'Cold intolerance', 'Constipation', 'Tiredness / slowness', 'Unknown'] },
      { id: 'th_risk', label: 'Risk factors', type: 'multiselect',
        options: ['None known', 'Radiation to the neck in childhood', 'Family history of thyroid cancer or MEN (phaeochromocytoma, high calcium)', 'Iodine-deficient area / others in the family with goitre', 'Unknown'],
        redFlags: ['Radiation to the neck in childhood', 'Family history of thyroid cancer or MEN (phaeochromocytoma, high calcium)'] },
      { id: 'th_pain', label: 'Pain or tenderness in the thyroid', type: 'select', options: YNU },
      { id: 'th_previous', label: 'Previous thyroid treatment', type: 'multiselect',
        options: ['None', 'Thyroid surgery', 'Antithyroid drugs (carbimazole / propylthiouracil)', 'Radio-iodine', 'Levothyroxine', 'Unknown'] },
    ],
  },

  neck_lump_hx: {
    id: 'neck_lump_hx',
    title: 'Neck lump',
    questions: [
      { id: 'nl_site', label: 'Where in the neck', type: 'select',
        options: ['Midline', 'Front of the neck (anterior triangle)', 'Back of the neck (posterior triangle)', 'Above the collarbone (supraclavicular)', 'Under the jaw', 'In front of the ear', 'Unknown'] },
      { id: 'nl_moves', label: 'Moves on swallowing', type: 'select', options: YNU },
      { id: 'nl_ent', label: 'Hoarse voice, difficulty swallowing, ear pain, blocked or bleeding nose, or a mouth ulcer', type: 'select', options: YNU, redFlags: ['Yes'],
        hint: 'A hard, painless neck node over 35–40 with these symptoms: metastatic head and neck cancer until proven otherwise.' },
    ],
  },

  stoma_hx: {
    id: 'stoma_hx',
    title: 'Stoma',
    questions: [
      { id: 'st_type', label: 'Type of stoma', type: 'select', options: ['End colostomy', 'Loop colostomy', 'End ileostomy', 'Loop ileostomy', 'Urostomy', 'Unknown'] },
      { id: 'st_reason', label: 'Why it was made', type: 'select',
        options: ['Typhoid perforation', 'Colorectal cancer', 'Volvulus / obstruction', 'Trauma', 'Anorectal malformation / Hirschsprung disease (child)', 'Other', 'Unknown'] },
      { id: 'st_weeks', label: 'Weeks since the stoma was made', type: 'number', unit: 'weeks' },
      { id: 'st_problem', label: 'Problem now', type: 'multiselect',
        options: ['None', 'Sore / broken skin around the stoma', 'Leaking bag', 'Stoma turning dark / black', 'Stoma sinking in (retraction)', 'Stoma coming out further (prolapse)',
          'Bulge around the stoma (parastomal hernia)', 'Very high output (over 1.5 L a day)', 'No output with pain / vomiting', 'Bleeding', 'Unknown'],
        redFlags: ['Stoma turning dark / black', 'Very high output (over 1.5 L a day)', 'No output with pain / vomiting'] },
      { id: 'st_supplies', label: 'Can get stoma bags and accessories', type: 'select', options: ['Yes', 'With difficulty', 'No (improvised bags)'] },
      { id: 'st_reversal', label: 'Reversal', type: 'select', options: ['Planned — date set', 'Planned — not yet booked', 'Permanent stoma', 'Unknown'] },
    ],
  },

  postop_hx: {
    id: 'postop_hx',
    title: 'After the operation',
    questions: [
      { id: 'po_operation', label: 'Operation (and where)', type: 'text' },
      { id: 'po_day', label: 'Days since the operation', type: 'number', unit: 'days' },
      { id: 'po_symptoms', label: 'Symptoms now', type: 'multiselect',
        options: ['Fever', 'Wound pain / redness / discharge', 'Abdominal pain worse than expected', 'Abdominal distension / vomiting', 'No bowel movement or wind', 'Cough / breathlessness',
          'Burning on passing urine', 'Painful swollen calf', 'Red painful drip site', 'Diarrhoea', 'New confusion', 'None'],
        redFlags: ['Abdominal pain worse than expected', 'New confusion', 'Painful swollen calf'] },
      { id: 'po_drain', label: 'Drain or wound fluid', type: 'select', options: ['No drain / no fluid', 'Serous', 'Blood', 'Pus', 'Bowel content / bile', 'Salmon-pink fluid from the wound'],
        redFlags: ['Bowel content / bile', 'Salmon-pink fluid from the wound'] },
      { id: 'po_anastomosis', label: 'Bowel joined (anastomosis) at the operation', type: 'select', options: YNU },
    ],
  },

  wound_hx: {
    id: 'wound_hx',
    title: 'Wound history (previous care, TIMERS)',
    questions: [
      { id: 'wh_duration', label: 'How long the wound has been open', type: 'select', options: ['Under 2 weeks', '2–4 weeks', '1–3 months', '3–12 months', '1–10 years', 'Over 10 years', 'Unknown'] },
      { id: 'wh_dressings', label: 'Dressings and treatments used so far', type: 'multiselect',
        options: ['None', 'Saline / gauze', 'Povidone-iodine / antiseptic', 'Honey', 'Silver dressing', 'Hydrogel / foam / alginate', 'NPWT (vacuum dressing)', 'Compression bandage', 'Antibiotic powder / crushed tablets', 'Unknown'] },
      { id: 'wh_traditional', label: 'Traditional or home applications', type: 'multiselect',
        options: ['None', 'Herbs / leaves', 'Hot water / hot compress', 'Kerosene / petrol', 'Battery acid / caustic', 'Palm oil / cow dung / soil', 'Toothpaste', 'Scarification / native incisions', 'Unknown'],
        redFlags: ['Kerosene / petrol', 'Battery acid / caustic', 'Palm oil / cow dung / soil'] },
      { id: 'wh_exudate', label: 'Amount of discharge', type: 'select', options: ['Dry', 'Light (dressing lasts 2–3 days)', 'Moderate (daily change)', 'Heavy (soaked more than once a day)', 'Unknown'] },
      { id: 'wh_infection', label: 'Signs of infection noticed', type: 'multiselect',
        options: ['None', 'Increasing pain', 'Spreading redness', 'Swelling / warmth', 'Pus', 'Bad smell', 'Fever / chills', 'Wound getting bigger', 'Unknown'],
        redFlags: ['Spreading redness', 'Fever / chills'] },
      { id: 'wh_nutrition', label: 'Eating', type: 'select', options: ['Eating well', 'Eating less than half of usual', 'Weight loss over 5% in 3 months', 'Unknown'],
        redFlags: ['Weight loss over 5% in 3 months'] },
      { id: 'wh_glucose', label: 'Diabetes control', type: 'select', options: ['Not diabetic', 'HbA1c under 7% / sugars normal', 'HbA1c 7–9%', 'HbA1c over 9% / sugars high', 'Not checked'] },
      // Follow-ups (smart clerking): patient-level, asked once for all the complaints.
      { id: 'wh_diabetes_meds', label: 'Diabetes treatment', type: 'multiselect', options: ['Diet only', 'Metformin', 'Sulfonylurea (glibenclamide, gliclazide)', 'Insulin', 'Other tablets', 'None / defaulted', 'Herbal', 'Unknown'],
        showIf: { q: 'wh_glucose', notIn: ['Not diabetic'] }, scope: 'patient' },
      { id: 'wh_dressing_allergy', label: 'Reactions to dressings, plasters or antiseptics', type: 'multiselect',
        options: ['None', 'Adhesive plaster / tape', 'Povidone-iodine', 'Chlorhexidine', 'Silver dressings', 'Latex', 'Honey', 'Unknown'], scope: 'patient' },
      { id: 'wound_tetanus', label: 'Tetanus immunisation up to date', type: 'select', options: YNU, scope: 'patient' },
      { id: 'wh_trismus', label: 'Jaw stiffness, neck stiffness or painful spasms since the wound', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'wh_surgery', label: 'Operations on this wound before', type: 'multiselect', options: ['None', 'Debridement', 'Skin graft', 'Flap', 'Amputation', 'Unknown'] },
    ],
  },

  burn_scar_hx: {
    id: 'burn_scar_hx',
    title: 'Burn healing and scar history',
    questions: [
      { id: 'bs_time', label: 'Time since the burn', type: 'select', options: ['Under 3 weeks', '3–6 weeks', '6 weeks–6 months', '6–12 months', '1–2 years', 'Over 2 years'] },
      { id: 'bs_healing', label: 'How the burn healed', type: 'select',
        options: ['Healed within 2 weeks', 'Healed in 2–3 weeks', 'Took over 3 weeks to heal', 'Skin grafted', 'Still not healed', 'Unknown'] },
      { id: 'bs_garments', label: 'Pressure garments / silicone / splints', type: 'select', options: ['Not offered', 'Offered, not used', 'Used partly', 'Used as advised'] },
      { id: 'bs_physio', label: 'Physiotherapy since the burn', type: 'select', options: ['None', 'Some', 'Regular'] },
      { id: 'bs_itch', label: 'Itch', type: 'select', options: ['None', 'Mild', 'Disturbs sleep'] },
      { id: 'bs_function', label: 'Effect on function', type: 'multiselect',
        options: ['None', 'Joint movement limited', 'Hand use limited', 'Walking limited', 'Neck / mouth / eyelid tight', 'Appearance / distress', 'School / work missed'] },
      { id: 'bs_breakdown', label: 'Scar keeps breaking down, or a sore in it will not heal', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },
};
