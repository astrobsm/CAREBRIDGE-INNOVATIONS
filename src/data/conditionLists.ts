/**
 * Comorbidities and allergies: the one shared pick-list for every form that
 * records them (admission, discharge, patient registration). Pure data.
 *
 * STORED SHAPE: the forms store the option LABEL as a plain string (the same
 * string[] the comma-separated boxes used to store), so every existing reader
 * keeps working. A typed item that is not on the list is stored as typed.
 *
 * `match` recognises the same condition written differently (older records,
 * the patient record's Comorbidity.condition, free text) so the risk tools
 * can still read it. It never rewrites what is stored.
 *
 * Allergy wording is aligned with the prescribing safety check
 * (src/domains/medications/safety/safetyItems.ts): every drug-allergy label
 * with `safetyItem` is matched by that item's recordMatch, so the check's
 * pre-fill from patient.allergies still finds it (a test enforces this).
 */

export interface ConditionGroup { id: string; label: string }

export interface ConditionOption {
  id: string;
  /** Plain clinical British English; this is what is stored. */
  label: string;
  group: string;
  /** Recognises other spellings of the same condition (legacy free text, the patient record). */
  match?: RegExp;
  /** Selecting it clears every other item, and selecting any other item clears it (NKDA). */
  exclusive?: boolean;
  /** Allergies: the prescribing safety check item this allergy pre-fills. */
  safetyItem?: string;
  /** Mostly relevant to children (shown in the paediatric group). */
  paediatric?: boolean;
}

// ── Comorbidities ──────────────────────────────────────────────────────────

export const COMORBIDITY_GROUPS: ConditionGroup[] = [
  { id: 'cardiovascular', label: 'Heart and circulation' },
  { id: 'endocrine', label: 'Endocrine and metabolic' },
  { id: 'respiratory', label: 'Respiratory' },
  { id: 'renal', label: 'Kidney' },
  { id: 'liver', label: 'Liver' },
  { id: 'haematological', label: 'Blood' },
  { id: 'immune', label: 'Infection and immunity' },
  { id: 'neurological', label: 'Neurological' },
  { id: 'gastrointestinal', label: 'Gastrointestinal' },
  { id: 'oncology', label: 'Cancer' },
  { id: 'psychiatric', label: 'Mental health and substance use' },
  { id: 'mobility', label: 'Bones, mobility and continence' },
  { id: 'skin', label: 'Skin and wound healing' },
  { id: 'womens', label: "Pregnancy and women's health" },
  { id: 'lifestyle', label: 'Lifestyle, nutrition and medicines' },
  { id: 'paediatric', label: 'Children' },
];

export const COMORBIDITY_OPTIONS: ConditionOption[] = [
  // Heart and circulation
  { id: 'hypertension', group: 'cardiovascular', label: 'Hypertension', match: /hypertens|\bhtn\b|high blood pressure/i },
  { id: 'heart_failure', group: 'cardiovascular', label: 'Heart failure', match: /heart failure|cardiac failure|\bccf\b|\bchf\b|cardiomyopathy/i },
  { id: 'ihd', group: 'cardiovascular', label: 'Ischaemic heart disease (angina, previous heart attack)', match: /isch(a)?emic heart|\bihd\b|angina|coronary|myocardial infarction|heart attack/i },
  { id: 'arrhythmia', group: 'cardiovascular', label: 'Arrhythmia / atrial fibrillation', match: /arrhythm|atrial fib|\baf\b|palpitation/i },
  { id: 'valvular', group: 'cardiovascular', label: 'Valvular heart disease', match: /valv|rheumatic heart|mitral|aortic stenosis/i },
  { id: 'stroke_tia', group: 'cardiovascular', label: 'Previous stroke / TIA', match: /stroke|\bcva\b|\btia\b|transient isch/i },
  { id: 'pad', group: 'cardiovascular', label: 'Peripheral arterial disease', match: /peripheral (arterial|vascular)|\bpad\b|\bpvd\b|claudication/i },
  { id: 'vte_history', group: 'cardiovascular', label: 'Previous DVT / PE', match: /\bdvt\b|\bpe\b|pulmonary embol|thrombo ?embol|venous thrombo|deep vein/i },
  { id: 'varicose_veins', group: 'cardiovascular', label: 'Varicose veins', match: /varicose/i },
  { id: 'lymphoedema', group: 'cardiovascular', label: 'Lymphoedema / chronic leg swelling', match: /lymph(o)?edema|leg swelling|swollen leg/i },
  // Endocrine and metabolic
  { id: 'diabetes_t1', group: 'endocrine', label: 'Type 1 diabetes', match: /type ?1 diabet|diabetes.*type ?1|\bt1dm\b|\biddm\b/i },
  { id: 'diabetes_t2', group: 'endocrine', label: 'Type 2 diabetes', match: /type ?2 diabet|diabetes.*type ?2|\bt2dm\b|\bniddm\b|^\s*(diabetes( mellitus)?|\bdm\b)\s*$/i },
  { id: 'thyroid', group: 'endocrine', label: 'Thyroid disease (under- or overactive)', match: /thyro|goitre|goiter/i },
  { id: 'obesity', group: 'endocrine', label: 'Obesity', match: /obes|overweight/i },
  { id: 'dyslipidaemia', group: 'endocrine', label: 'Dyslipidaemia (high cholesterol)', match: /lipid|cholesterol/i },
  { id: 'gout', group: 'endocrine', label: 'Gout', match: /\bgout/i },
  // Respiratory
  { id: 'asthma', group: 'respiratory', label: 'Asthma', match: /asthma/i },
  { id: 'copd', group: 'respiratory', label: 'COPD', match: /\bcopd\b|chronic obstructive|emphysema|chronic bronchitis/i },
  { id: 'tb_current', group: 'respiratory', label: 'Tuberculosis — current', match: /(current|active|on treatment).*(tb|tubercul)|(tb|tubercul).*(current|active|on treatment)/i },
  { id: 'tb_previous', group: 'respiratory', label: 'Tuberculosis — previous, treated', match: /(previous|past|treated|old).*(tb|tubercul)|(tb|tubercul).*(previous|past|treated)|^\s*(tb|tuberculosis|ptb)\s*$/i },
  { id: 'osa', group: 'respiratory', label: 'Obstructive sleep apnoea', match: /sleep apn|\bosa\b/i },
  { id: 'ild', group: 'respiratory', label: 'Interstitial lung disease', match: /interstitial lung|pulmonary fibrosis|\bild\b/i },
  // Kidney
  { id: 'ckd', group: 'renal', label: 'Chronic kidney disease', match: /\bckd\b|chronic kidney|chronic renal|renal (failure|impairment|insufficiency)|kidney (disease|failure|impairment)|nephropathy/i },
  { id: 'dialysis', group: 'renal', label: 'Kidney failure on dialysis', match: /dialysis|haemodialysis|hemodialysis|\besrd\b|end[- ]stage renal/i },
  { id: 'nephrotic', group: 'renal', label: 'Nephrotic syndrome', match: /nephrotic/i },
  // Liver
  { id: 'chronic_liver', group: 'liver', label: 'Chronic liver disease / cirrhosis', match: /cirrhosis|chronic liver|liver (disease|failure)|hepatic (impairment|disease)/i },
  { id: 'hepatitis_b', group: 'liver', label: 'Hepatitis B', match: /hep(atitis)? ?b\b|\bhbv\b|hbsag/i },
  { id: 'hepatitis_c', group: 'liver', label: 'Hepatitis C', match: /hep(atitis)? ?c\b|\bhcv\b/i },
  // Blood
  { id: 'scd_ss', group: 'haematological', label: 'Sickle cell disease (HbSS)', match: /\bhbss\b|\bss\b|sickle cell (disease|anaemia|anemia)|^\s*(scd|sickle cell)\s*$/i },
  { id: 'scd_sc', group: 'haematological', label: 'Sickle cell disease (HbSC)', match: /\bhbsc\b|\bsc disease/i },
  { id: 'sickle_trait', group: 'haematological', label: 'Sickle cell trait (HbAS)', match: /sickle (cell )?trait|\bhbas\b/i },
  { id: 'g6pd', group: 'haematological', label: 'G6PD deficiency', match: /g6pd|g-6-pd|glucose[- ]6[- ]phosphate/i },
  { id: 'anaemia', group: 'haematological', label: 'Anaemia', match: /^(?!.*sickle).*an(a)?emi/i },
  { id: 'bleeding_disorder', group: 'haematological', label: 'Bleeding disorder (haemophilia, von Willebrand)', match: /h(a)?emophilia|von willebrand|bleeding disorder|coagulopathy|thrombocytopenia/i },
  { id: 'thrombophilia', group: 'haematological', label: 'Known thrombophilia (e.g. antiphospholipid syndrome)', match: /thrombophilia|antiphospholipid|factor v leiden|protein [cs] deficien|antithrombin/i },
  { id: 'anticoagulated', group: 'haematological', label: 'On anticoagulants (warfarin, rivaroxaban, enoxaparin)', match: /anticoagula|warfarin|rivaroxaban|apixaban|enoxaparin|dabigatran/i },
  // Infection and immunity
  { id: 'hiv', group: 'immune', label: 'HIV', match: /\bhiv\b|\baids\b|retroviral|\bpld?hiv\b/i },
  { id: 'immunosuppressed', group: 'immune', label: 'Immunosuppressed / long-term steroids', match: /immunosupp|steroid|prednisolon|transplant/i },
  { id: 'sle', group: 'immune', label: 'Systemic lupus erythematosus (SLE)', match: /lupus|\bsle\b/i },
  { id: 'rheumatoid', group: 'immune', label: 'Rheumatoid arthritis', match: /rheumatoid/i },
  { id: 'autoimmune_other', group: 'immune', label: 'Other autoimmune disease', match: /autoimmun|scleroderma|vasculitis|dermatomyositis/i },
  // Neurological
  { id: 'epilepsy', group: 'neurological', label: 'Epilepsy / seizures', match: /epilep|seizure|convulsi/i },
  { id: 'spinal_cord_injury', group: 'neurological', label: 'Spinal cord injury / paraplegia / quadriplegia', match: /spinal cord|parapleg|quadripleg|tetrapleg/i },
  { id: 'dementia', group: 'neurological', label: 'Dementia / cognitive impairment', match: /dementia|alzheimer|cognitive impair/i },
  { id: 'parkinsons', group: 'neurological', label: "Parkinson's disease", match: /parkinson/i },
  { id: 'neuropathy', group: 'neurological', label: 'Peripheral neuropathy', match: /neuropath/i },
  { id: 'cerebral_palsy', group: 'neurological', label: 'Cerebral palsy', match: /cerebral palsy/i },
  { id: 'visual_impairment', group: 'neurological', label: 'Visual impairment / blindness', match: /visual impair|blind|poor (vision|sight)/i },
  { id: 'myasthenia', group: 'neurological', label: 'Myasthenia gravis', match: /myasthenia/i },
  // Gastrointestinal
  { id: 'pud', group: 'gastrointestinal', label: 'Peptic ulcer disease', match: /peptic|gastric ulcer|duodenal ulcer|\bpud\b|ulcer disease/i },
  { id: 'gord', group: 'gastrointestinal', label: 'Gastro-oesophageal reflux disease (GORD)', match: /\bgord\b|\bgerd\b|reflux/i },
  { id: 'ibd', group: 'gastrointestinal', label: "Inflammatory bowel disease (Crohn's, ulcerative colitis)", match: /inflammatory bowel|\bibd\b|crohn|ulcerative colitis/i },
  { id: 'dysphagia', group: 'gastrointestinal', label: 'Dysphagia / swallowing difficulty', match: /dysphagia|swallow/i },
  // Cancer
  // (Remission first: recogniseCondition takes the first match, and "previous cancer" must not read as active.)
  { id: 'cancer_remission', group: 'oncology', label: 'Previous cancer, in remission', match: /(previous|past|treated|remission).*(cancer|malignan)|(cancer|malignan).*(remission|treated)/i },
  { id: 'active_cancer', group: 'oncology', label: 'Active cancer', match: /cancer|malignan|carcinoma|sarcoma|lymphoma|leuk(a)?emia|melanoma|tumou?r/i },
  { id: 'chemo_radio', group: 'oncology', label: 'On chemotherapy or radiotherapy', match: /chemo|radiotherap/i },
  // Mental health and substance use
  { id: 'depression', group: 'psychiatric', label: 'Depression / anxiety', match: /depress|anxiety/i },
  { id: 'psychosis', group: 'psychiatric', label: 'Psychotic illness (schizophrenia, bipolar disorder)', match: /psychos|psychotic|schizophren|bipolar/i },
  { id: 'substance_use', group: 'psychiatric', label: 'Substance use', match: /substance|drug (use|abuse|misuse)|cannabis|opioid (use|dependence)/i },
  { id: 'alcohol', group: 'psychiatric', label: 'Alcohol misuse', match: /alcohol/i },
  // Bones, mobility and continence
  { id: 'osteoarthritis', group: 'mobility', label: 'Osteoarthritis', match: /osteoarthr/i },
  { id: 'osteoporosis', group: 'mobility', label: 'Osteoporosis', match: /osteopor/i },
  { id: 'immobility', group: 'mobility', label: 'Reduced mobility / bed-bound', match: /immobil|bed[- ]?bound|bedridden|wheelchair/i },
  { id: 'falls_history', group: 'mobility', label: 'History of falls', match: /fall/i },
  { id: 'incontinence', group: 'mobility', label: 'Urinary or faecal incontinence', match: /incontinen/i },
  // Skin and wound healing
  { id: 'keloid', group: 'skin', label: 'Keloid / hypertrophic scar tendency', match: /keloid|hypertrophic scar/i },
  { id: 'pressure_injury_history', group: 'skin', label: 'Previous or current pressure injury', match: /pressure (sore|ulcer|injury)|bed ?sore|decubitus/i },
  // Pregnancy and women's health
  { id: 'pregnancy', group: 'womens', label: 'Pregnant', match: /pregnan/i },
  { id: 'postpartum', group: 'womens', label: 'Postpartum (within 6 weeks of delivery)', match: /post ?partum|puerper/i },
  { id: 'oestrogen', group: 'womens', label: 'Combined pill or oestrogen HRT', match: /oestrogen|estrogen|\bhrt\b|combined (oral )?(pill|contracept)|\bcocp?\b/i },
  { id: 'breastfeeding', group: 'womens', label: 'Breastfeeding', match: /breast ?feeding|lactating/i },
  // Lifestyle, nutrition and medicines
  { id: 'smoking', group: 'lifestyle', label: 'Current smoker', match: /smok|tobacco|cigarette/i },
  { id: 'malnutrition', group: 'lifestyle', label: 'Malnutrition / recent weight loss', match: /malnutri|undernutri|underweight|weight loss|wasting|cachex|marasmus|kwashiorkor/i },
  { id: 'sedating_medicines', group: 'lifestyle', label: 'On sedating medicines (opioids, benzodiazepines, sedating antihistamines)', match: /sedat|benzodiazep|diazepam|hypnotic/i },
  // Children
  { id: 'prematurity', group: 'paediatric', label: 'Born preterm (prematurity)', match: /premat|preterm/i, paediatric: true },
  { id: 'congenital_heart', group: 'paediatric', label: 'Congenital heart disease', match: /congenital heart|\bvsd\b|\basd\b|tetralogy|\bpda\b/i, paediatric: true },
  { id: 'developmental_delay', group: 'paediatric', label: 'Developmental delay / learning disability', match: /developmental delay|learning disab|global delay|autis/i, paediatric: true },
  { id: 'cleft_feeding', group: 'paediatric', label: 'Cleft lip / palate with feeding problems', match: /cleft/i, paediatric: true },
];

// ── Allergies ──────────────────────────────────────────────────────────────

export const NKDA_LABEL = 'No known drug allergies (NKDA)';

export const ALLERGY_GROUPS: ConditionGroup[] = [
  { id: 'none', label: 'None' },
  { id: 'drug', label: 'Medicines' },
  { id: 'material', label: 'Materials and skin preparations' },
  { id: 'food', label: 'Foods' },
  { id: 'environmental', label: 'Environmental' },
];

export const ALLERGY_OPTIONS: ConditionOption[] = [
  { id: 'nkda', group: 'none', label: NKDA_LABEL, exclusive: true, match: /^(nil|none|nkda|nka|no known)/i },
  // Medicines (wording matched by the prescribing safety check's recordMatch)
  { id: 'penicillin', group: 'drug', label: 'Penicillin (amoxicillin, Augmentin, Ampiclox)', safetyItem: 'allergy_penicillin', match: /penicil|amoxic|ampicil|ampiclox|cloxacil|augmentin|co-?amoxiclav|beta[- ]?lactam/i },
  { id: 'cephalosporin', group: 'drug', label: 'Cephalosporins (ceftriaxone, cefuroxime)', safetyItem: 'allergy_cephalosporin', match: /cephalospor|ceftriax|cefurox|cefalex|cephalex|ceftazid|cefotax|cefixim/i },
  { id: 'sulphonamide', group: 'drug', label: 'Sulphonamides — "sulpha" (Septrin, Fansidar)', safetyItem: 'allergy_sulfonamide', match: /\bsulf|\bsulph|septrin|bactrim|co-?trimoxazole|fansidar|sulphur|sulfur/i },
  { id: 'nsaid', group: 'drug', label: 'NSAIDs / aspirin (ibuprofen, diclofenac)', safetyItem: 'allergy_nsaid', match: /nsaid|aspirin|ibuprofen|diclofenac|brufen|voltaren|ketorolac|naproxen|piroxicam/i },
  { id: 'opioid', group: 'drug', label: 'Opioids (codeine, morphine, tramadol, pethidine)', safetyItem: 'allergy_opioid', match: /opioid|opiate|morphine|codeine|pethidine|tramadol|pentazocine/i },
  { id: 'macrolide', group: 'drug', label: 'Macrolides (erythromycin, azithromycin)', safetyItem: 'allergy_macrolide', match: /macrolide|erythromycin|clarithromycin|azithromycin/i },
  { id: 'quinolone', group: 'drug', label: 'Quinolones (ciprofloxacin, levofloxacin)', safetyItem: 'allergy_quinolone', match: /quinolone|ciproflox|levoflox|oflox|moxiflox/i },
  { id: 'tetracycline', group: 'drug', label: 'Tetracyclines (doxycycline)', safetyItem: 'allergy_other', match: /tetracycl|doxycycl|minocycl/i },
  { id: 'metronidazole', group: 'drug', label: 'Metronidazole (Flagyl)', safetyItem: 'allergy_other', match: /metronidazol|flagyl/i },
  { id: 'antimalarial', group: 'drug', label: 'Chloroquine / other antimalarials', safetyItem: 'allergy_other', match: /chloroquin|antimalarial|artemether|quinine|lonart|coartem/i },
  { id: 'local_anaesthetic', group: 'drug', label: 'Local anaesthetics (lidocaine, bupivacaine)', safetyItem: 'allergy_local_anaesthetic', match: /lidocaine|lignocaine|xylocaine|bupivacaine|marcaine|local an(a)?esthetic/i },
  { id: 'general_anaesthetic', group: 'drug', label: 'General anaesthetic agents / suxamethonium', safetyItem: 'allergy_other', match: /general an(a)?esthe|suxameth|succinylchol|propofol|ketamine|thiopent/i },
  { id: 'contrast', group: 'drug', label: 'Iodinated contrast / iodine', safetyItem: 'allergy_iodine', match: /contrast|iodine/i },
  { id: 'heparin', group: 'drug', label: 'Heparin / enoxaparin', safetyItem: 'allergy_other', match: /heparin|enoxaparin|clexane/i },
  { id: 'ace_inhibitor', group: 'drug', label: 'ACE inhibitors (lisinopril) — angio-oedema', safetyItem: 'allergy_other', match: /ace inhib|lisinopril|enalapril|ramipril|captopril|angio-?oedema/i },
  { id: 'anticonvulsant', group: 'drug', label: 'Anticonvulsants (carbamazepine, phenytoin)', safetyItem: 'allergy_other', match: /carbamazepin|phenytoin|tegretol|epanutin|anticonvulsant/i },
  // Materials and skin preparations
  { id: 'latex', group: 'material', label: 'Latex', safetyItem: 'allergy_latex', match: /latex/i },
  { id: 'adhesive', group: 'material', label: 'Adhesive tape / plaster', match: /adhesive|plaster|tape|elastoplast/i },
  { id: 'chlorhexidine', group: 'material', label: 'Chlorhexidine', match: /chlorhex|hibiscrub|savlon/i },
  { id: 'povidone_iodine', group: 'material', label: 'Povidone-iodine (Betadine)', safetyItem: 'allergy_iodine', match: /povidone|betadine/i },
  { id: 'nickel', group: 'material', label: 'Nickel / metal', match: /nickel|metal/i },
  { id: 'suture', group: 'material', label: 'Suture materials', match: /suture|catgut|vicryl/i },
  // Foods
  { id: 'peanut', group: 'food', label: 'Peanut (groundnut)', match: /peanut|groundnut/i },
  { id: 'tree_nut', group: 'food', label: 'Tree nuts (cashew, almond)', match: /tree nut|cashew|almond|walnut/i },
  { id: 'egg', group: 'food', label: 'Egg', match: /\begg/i },
  { id: 'milk', group: 'food', label: "Cow's milk", match: /milk|dairy|lactose/i },
  { id: 'fish_shellfish', group: 'food', label: 'Fish / shellfish (crayfish, prawns)', match: /fish|crayfish|prawn|shrimp|crab|seafood/i },
  { id: 'soy', group: 'food', label: 'Soya', match: /\bsoy/i },
  { id: 'wheat', group: 'food', label: 'Wheat / gluten', match: /wheat|gluten/i },
  // Environmental
  { id: 'insect_sting', group: 'environmental', label: 'Insect stings (bee, wasp)', match: /sting|\bbee\b|wasp/i },
  { id: 'dust', group: 'environmental', label: 'House dust / dust mite', match: /dust/i },
  { id: 'pollen', group: 'environmental', label: 'Pollen', match: /pollen|hay ?fever/i },
];

// ── Lookups ────────────────────────────────────────────────────────────────

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** The option whose label is exactly this text (case and spacing ignored). */
export function optionByLabel(options: ConditionOption[], text: string): ConditionOption | undefined {
  const n = norm(text);
  return options.find(o => norm(o.label) === n);
}

/**
 * The option this text means: the exact label first, then the first option
 * whose `match` recognises it. For reading only (risk mapping), never to
 * rewrite what was stored.
 */
export function recogniseCondition(options: ConditionOption[], text: string): ConditionOption | undefined {
  if (!text || !text.trim()) return undefined;
  return optionByLabel(options, text) ?? options.find(o => o.match?.test(text));
}

export const COMORBIDITY_BY_ID: Record<string, ConditionOption> = Object.fromEntries(COMORBIDITY_OPTIONS.map(o => [o.id, o]));
export const ALLERGY_BY_ID: Record<string, ConditionOption> = Object.fromEntries(ALLERGY_OPTIONS.map(o => [o.id, o]));
