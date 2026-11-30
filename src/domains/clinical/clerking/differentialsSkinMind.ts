/**
 * Differential rules for dermatology and psychiatry (specialty audit batch
 * 4b, 30 Nov 2026).
 *
 * Dermatology: psoriasis, tinea, pityriasis versicolor, impetigo, seborrhoeic
 * dermatitis, DRESS, fixed drug eruption, vitiligo, skin-bleaching
 * complications, acne, alopecia areata, traction alopecia, leprosy,
 * onchocerciasis, Kaposi sarcoma, papular pruritic eruption and herpes
 * zoster. SJS / TEN, scabies, eczema, urticaria and drug eruption keep their
 * ids and are strengthened in differentialsSpecialties.ts.
 *
 * Psychiatry: depression, high immediate suicide risk, generalised anxiety,
 * panic disorder, PTSD, acute psychosis, substance-induced psychosis, mania,
 * postpartum psychosis and depression, dementia, alcohol and drug use
 * disorders. Delirium (batch 4a) and body dysmorphic disorder (batch 1) keep
 * their rules; delirium gains the mental-state findings.
 *
 * Sources (short): BAD guidelines (psoriasis 2020 biologics / NICE CG153,
 * tinea capitis 2014, impetigo NICE NG153, vitiligo 2021, alopecia areata
 * 2012, acne NICE NG198); Creamer 2016 (SJS/TEN), RegiSCAR (DRESS); WHO
 * leprosy guidelines (2018) and MDT; WHO onchocerciasis (ivermectin MDA);
 * WHO / BHIVA Kaposi sarcoma; NICE NG222 (depression, 2022), NG225
 * (self-harm, 2022), CG113 (anxiety), NG116 (PTSD), CG178 (psychosis), CG185
 * (bipolar), CG192 (perinatal mental health), NG97 (dementia), CG115 (alcohol
 * dependence), NG58 (coexisting substance misuse); WHO mhGAP 2.0 (2016);
 * Nigeria Mental Health Act 2021.
 */
import type { DifferentialRule } from './types';
import {
  ACNE_GRADE, ANXIETY_SX, BLEACHING, DEPRESSION_SX, DRUG_CULPRITS, MANIA_SX, PSYCHOSIS_SX, SUBSTANCES, SUICIDE_MEANS,
} from './modulesSpecialties';
import { BLEACH_SIGNS, ONCHO_SIGNS } from './examinationSpecialties';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const DX = 'exam.derm_exam';
const MS = 'exam.mse_exam';
const HIV_POS = ['Positive, on ART', 'Positive, not on ART'];
const PSYCHOTIC = PSYCHOSIS_SX.slice(1, 4);
const STIMULANTS = ['Methamphetamine (mkpuru mmiri / "ice")', 'Cannabis (igbo / "skunk")', 'Cocaine / heroin'];

export const DERMATOLOGY_DIFFERENTIALS: DifferentialRule[] = [
  R('psoriasis', 'Psoriasis', [
    s('c.de_morphology', 'Thick plaques with silvery scale', 4, 'Plaques with silvery scale'),
    s(`${DX}.dex_psoriasis`, 'Well-demarcated plaques with silvery scale', 4, 'Well-demarcated scaly plaques'),
    s(`${DX}.dex_psoriasis`, 'Nail pitting / onycholysis', 2, 'Nail pitting / onycholysis'),
    s('c.de_distribution', ['Extensors (elbows, knees)', 'Scalp'], 2, 'Extensor / scalp distribution'),
    s('c.de_duration', ['6 weeks to 6 months', 'Over 6 months', 'Comes and goes'], 1, 'Chronic, relapsing'),
  ], ['Clinical; biopsy if atypical; HIV test (sudden severe psoriasis); screen for psoriatic arthritis (PEST), lipids, BMI'],
  ['Emollients; potent topical steroid with a vitamin D analogue (calcipotriol) for plaques; scalp preparations (NICE CG153)', 'Extensive (over 10% BSA, DLQI over 10), erythrodermic or pustular: dermatology for phototherapy / methotrexate; never systemic steroids (rebound pustular flare)', 'Treat joint disease; cardiovascular risk review'],
  { icd10: 'L40.9' }),
  R('tinea', 'Tinea (dermatophyte) — corporis, cruris, pedis, capitis', [
    s('c.de_morphology', 'Ring with a scaly active edge', 4, 'Annular lesion with an active scaly edge'),
    s(`${DX}.dex_koh`, 'Fungal hyphae (dermatophyte)', 5, 'Hyphae on KOH'),
    s(`${DX}.dex_alopecia`, 'Scaly patches with broken hairs and nodes (tinea capitis)', 4, 'Scaly scalp patches with broken hairs'),
    s('c.de_hair', 'Scaly patches with broken hairs (child)', 3, 'Child with scaly patchy hair loss'),
    s('c.de_otc_steroid', 'Yes', 1, 'Steroid cream use (tinea incognito)'),
    s('c.de_distribution', ['Groin / genitals', 'Feet / toe webs'], 1, 'Groin / feet'),
  ], ['Skin scraping / hair pluck for KOH and culture where available'],
  ['Topical azole or terbinafine for 2–4 weeks for body, groin and feet; stop steroid-combination creams', 'Tinea capitis (children): ORAL griseofulvin or terbinafine for 4–8 weeks — topical alone fails (BAD 2014); treat siblings; ketoconazole shampoo', 'Extensive or recurrent: check glucose and HIV'],
  { icd10: 'B35.9' }),
  R('pityriasis_versicolor', 'Pityriasis versicolor', [
    s('c.de_morphology', 'Fine-scaled pale or dark patches on the trunk', 5, 'Fine-scaled hypo- / hyperpigmented patches on the trunk'),
    s(`${DX}.dex_koh`, 'Spaghetti and meatballs (Malassezia)', 4, 'Malassezia on KOH'),
    s('c.de_distribution', 'Trunk', 1, 'Trunk'),
  ], ['Clinical; KOH ("spaghetti and meatballs") if unsure'],
  ['Ketoconazole 2% shampoo as a body wash or topical azole for 2 weeks; oral fluconazole for extensive disease', 'Colour takes months to even out; recurrence is common in hot humid weather (monthly prophylactic wash)'],
  { icd10: 'B36.0' }),
  R('impetigo', 'Impetigo / ecthyma', [
    s('c.de_morphology', 'Honey-coloured crusts', 5, 'Honey-coloured crusts'),
    s(`${DX}.dex_impetigo`, ['Honey-coloured crusts', 'Flaccid blisters (bullous impetigo)', 'Punched-out ulcers (ecthyma)'], 4, 'Impetigo / ecthyma on examination'),
    s('c.de_contacts', 'Yes', 1, 'Contacts affected'),
    d('age_under_16', 1, 'Child'),
  ], ['Swab if extensive or recurrent; look for underlying scabies or eczema'],
  ['Localised: hydrogen peroxide 1% cream, or topical fusidic acid for 5 days; widespread / bullous / ecthyma: oral flucloxacillin for 5–7 days (NICE NG153)', 'School exclusion until crusted or 48 h of antibiotics; treat scabies if present', 'Post-streptococcal glomerulonephritis: check urine for blood / protein if facial swelling or dark urine'],
  { icd10: 'L01.0' }),
  R('seborrhoeic_dermatitis', 'Seborrhoeic dermatitis (severe or new in an adult: test for HIV)', [
    s(`${DX}.dex_hiv`, 'Seborrhoeic dermatitis', 4, 'Seborrhoeic dermatitis'),
    s('c.de_distribution', ['Scalp', 'Face'], 1, 'Scalp / face'),
    s('c.de_morphology', 'Itchy, scaly, weeping patches (eczematous)', 1, 'Greasy scaling'),
  ], ['HIV test if extensive or new in an adult'],
  ['Ketoconazole 2% shampoo and cream; short mild steroid for flares'],
  { icd10: 'L21.9' }),
  R('dress', 'DRESS (drug reaction with eosinophilia and systemic symptoms)', [
    s('c.de_drug_timing', '2–8 weeks before the rash (DRESS window)', 4, 'Drug started 2–8 weeks before'),
    s('c.de_drug_class', ['Carbamazepine / phenytoin / lamotrigine / phenobarbital', 'Allopurinol', 'Co-trimoxazole / other sulfonamide', 'Nevirapine / other antiretroviral', 'Anti-TB drugs'], 2, 'High-risk drug'),
    s('c.de_systemic', 'Face swollen', 3, 'Facial oedema'),
    s('c.de_systemic', ['Fever', 'Swollen glands'], 2, 'Fever / lymphadenopathy'),
    s('c.de_systemic', 'Yellow eyes / dark urine', 2, 'Liver involvement'),
    s(`${DX}.dex_eosinophils`, ['Eosinophils raised', 'ALT raised', 'Both raised'], 3, 'Eosinophilia / raised ALT'),
    s('c.de_distribution', 'Widespread', 1, 'Widespread rash'),
  ], ['FBC with eosinophils and atypical lymphocytes, LFT, U&E, urinalysis, TFT; troponin / ECG if chest symptoms; RegiSCAR score'],
  ['Stop the culprit drug at once and record it as an allergy (never rechallenge)', 'Admit; dermatology; systemic corticosteroids for organ involvement (liver, kidney, lung, heart)', 'Monitor LFT and renal function for weeks; late thyroiditis and autoimmunity can follow'],
  { icd10: 'D72.1', dangerous: true }),
  R('fixed_drug_eruption', 'Fixed drug eruption', [
    s('c.previous_episodes', ['Once before', 'Several times before'], 2, 'Recurs at the same site'),
    s('c.de_drug_class', ['Co-trimoxazole / other sulfonamide', 'NSAID', 'Sulfadoxine–pyrimethamine (SP / Fansidar)'], 2, 'Typical culprit (sulfonamide, NSAID)'),
    s('c.de_morphology', 'Flat patches (macules)', 1, 'Dusky round patch'),
    s('c.de_distribution', ['Groin / genitals', 'Face'], 1, 'Lips / genitals'),
  ], ['Clinical; drug history (including over-the-counter analgesics and SP)'],
  ['Stop and avoid the culprit; potent topical steroid; the patch leaves dark pigmentation that fades slowly'],
  { icd10: 'L27.1' }),
  R('vitiligo', 'Vitiligo', [
    s('c.de_morphology', 'Milk-white patches', 4, 'Milk-white patches'),
    s(`${DX}.dex_vitiligo`, ['Symmetric milk-white patches', 'Segmental (one side)', 'Bright white under a Wood\'s lamp'], 4, 'Depigmentation on examination'),
  ], ['Clinical (Wood\'s lamp); TFT (autoimmune thyroid disease); check sensation — a numb pale patch is leprosy, not vitiligo'],
  ['Potent topical steroid or tacrolimus for limited disease; phototherapy for spreading disease (BAD 2021)', 'Sun protection; camouflage; psychological support — stigma is high in Nigeria'],
  { icd10: 'L80', against: [s('c.de_numb', 'Yes', 4, 'Numb patch — leprosy')] }),
  R('bleaching_complications', 'Complications of skin bleaching (exogenous ochronosis, steroid damage, mercury)', [
    s('c.de_bleaching', BLEACHING.slice(1), 3, 'Uses skin-lightening products'),
    s(`${DX}.dex_bleaching`, BLEACH_SIGNS.slice(1), 4, 'Signs of bleaching damage'),
    s('c.de_otc_steroid', 'Yes', 2, 'Over-the-counter steroid creams'),
  ], ['Clinical; glucose and BP (systemic steroid absorption); urine / blood mercury and renal function if mercury soap; check wound healing before any surgery'],
  ['Stop the products (taper strong steroids to avoid rebound); treat fungal infection and acne', 'Exogenous ochronosis is hard to reverse — sun protection; dermatology', 'Before surgery: thin skin heals poorly and scars badly (CHECK: owner may want a pre-surgical bleaching checklist)'],
  { icd10: 'L81.8' }),
  R('acne_vulgaris', 'Acne vulgaris', [
    s('c.de_acne', ACNE_GRADE.slice(1, 4), 4, 'Acne'),
    s('c.de_morphology', 'Blackheads / whiteheads (comedones)', 3, 'Comedones'),
    s('c.de_acne', 'Acne with irregular periods or excess hair', 2, 'With menstrual / androgen features (PCOS?)'),
  ], ['Clinical; menstrual history and androgen signs (PCOS) in women; ask about steroid / bleaching creams and oily cosmetics'],
  ['Mild–moderate: topical benzoyl peroxide with adapalene or clindamycin for 12 weeks (NICE NG198)', 'Moderate–severe: add oral doxycycline or lymecycline (with topical, max 6 months); nodular / scarring: dermatology for isotretinoin (pregnancy prevention programme)', 'Post-inflammatory hyperpigmentation is common on dark skin: treat early, sun protection'],
  { icd10: 'L70.0' }),
  R('alopecia_areata', 'Alopecia areata', [
    s('c.de_hair', 'Smooth round bald patches', 4, 'Smooth round bald patches'),
    s(`${DX}.dex_alopecia`, 'Non-scarring patches (exclamation-mark hairs)', 4, 'Exclamation-mark hairs'),
  ], ['Clinical; TFT and vitamin D if indicated; exclude tinea capitis in a child'],
  ['Potent topical or intralesional steroid; often regrows; wigs and support (BAD 2012)'],
  { icd10: 'L63.9' }),
  R('traction_alopecia', 'Traction alopecia / central centrifugal cicatricial alopecia', [
    s('c.de_hair', ['Thinning at the hairline (braids, weaves, relaxer)', 'Thinning at the crown with scarring'], 4, 'Hairline / crown thinning with tight styles or relaxers'),
    s(`${DX}.dex_alopecia`, ['Traction pattern at the hairline', 'Scarring (no follicle openings)'], 3, 'Traction / scarring pattern'),
  ], ['Clinical; scalp biopsy if scarring is suspected'],
  ['Loosen hairstyles, avoid heat and chemical relaxers; early treatment can regrow hair, scarring cannot — dermatology for scarring alopecia'],
  { icd10: 'L65.8' }),
  R('leprosy', 'Leprosy (Hansen disease) — WHO cardinal signs', [
    s('c.de_numb', 'Yes', 3, 'Numb patch / weakness / painless injuries'),
    s('c.de_morphology', 'Pale or reddish numb patch', 4, 'Hypopigmented / red anaesthetic patch'),
    s('exam.derm_exam.dex_leprosy', ['Pale or reddish patch with definite loss of sensation', 'Thickened peripheral nerve(s)', 'Skin smear positive'], 5, 'WHO cardinal sign'),
    s('exam.derm_exam.dex_leprosy', 'Claw hand, foot drop or eye cannot close (disability)', 2, 'Grade 2 disability'),
  ], ['Test sensation in every patch (cotton wisp); palpate the ulnar, common peroneal and great auricular nerves; slit-skin smear where available', 'Count the lesions (1–5 paucibacillary, 6 or more multibacillary); disability grading of eyes, hands and feet'],
  ['Multidrug therapy free from the national TB and leprosy programme: rifampicin + dapsone + clofazimine for 6 months (PB) or 12 months (MB) — WHO 2018', 'Reactions or new nerve damage: prednisolone per programme; protect anaesthetic hands, feet and eyes; refer for reconstructive surgery when stable', 'Notify; single-dose rifampicin prophylaxis for contacts per programme'],
  { icd10: 'A30.9', against: [s(`${DX}.dex_vitiligo`, 'Symmetric milk-white patches', 2, 'Milk-white sensate patches — vitiligo')] }),
  R('onchocerciasis', 'Onchocerciasis (river blindness) skin disease', [
    s('c.de_river', 'Yes', 2, 'Lives / farms near fast-flowing rivers'),
    s('c.de_itch', ['Severe', 'Severe, worse at night'], 1, 'Severe itch'),
    s(`${DX}.dex_oncho`, ONCHO_SIGNS.slice(1), 4, 'Onchodermatitis / nodules / leopard skin'),
    s('c.de_distribution', 'Shins', 1, 'Shins'),
  ], ['Skin snips for microfilariae; eye examination (slit lamp — anterior chamber microfilariae); exclude Loa loa co-infection before ivermectin where it is endemic'],
  ['Ivermectin (community MDA via the national programme; repeat 6–12-monthly) — CHECK local NTD programme supply', 'Doxycycline for 6 weeks kills the adult worms (Wolbachia) where suitable; nodulectomy for head nodules', 'Ophthalmology review'],
  { icd10: 'B73' }),
  R('kaposi_sarcoma', 'Kaposi sarcoma (HIV-associated)', [
    s('c.de_morphology', 'Purple-black nodules or plaques', 4, 'Purple-black nodules / plaques'),
    s(`${DX}.dex_hiv`, 'Purple-black plaques / nodules or palate lesions (Kaposi sarcoma?)', 5, 'Kaposi-type lesions / palate lesions'),
    s('c.de_hiv', HIV_POS, 2, 'HIV'),
    s('pmh.hiv', 'Yes', 1, 'HIV'),
  ], ['HIV test, CD4, viral load; biopsy of a lesion; chest X-ray (pulmonary KS), stool occult blood; look for oral and visceral disease'],
  ['Start / optimise ART (the main treatment); chemotherapy (paclitaxel or liposomal doxorubicin) for advanced or visceral disease — oncology / tumour board', 'Do not excise widely; compression and care for lymphoedema'],
  { icd10: 'C46.9', dangerous: true }),
  R('papular_pruritic_eruption', 'Papular pruritic eruption of HIV', [
    s(`${DX}.dex_hiv`, 'Papular pruritic eruption', 5, 'Papular pruritic eruption'),
    s('c.de_hiv', HIV_POS, 2, 'HIV'),
    s('c.de_itch', ['Severe', 'Severe, worse at night'], 1, 'Severe itch'),
  ], ['HIV test, CD4 (marker of advanced disease); exclude scabies'],
  ['ART; antihistamines and topical steroid; insect-bite avoidance'],
  { icd10: 'L28.2' }),
  R('herpes_zoster', 'Herpes zoster (shingles) — in a young adult, test for HIV', [
    s(`${DX}.dex_hiv`, 'Herpes zoster (several dermatomes / scarring)', 4, 'Zoster (several dermatomes / scarring)'),
    s('c.de_morphology', 'Blisters', 1, 'Grouped blisters'),
    s('c.fv_rash', 'Vesicles (chickenpox / zoster)', 2, 'Vesicles'),
    s('c.de_systemic', 'Skin painful / burning', 1, 'Painful, burning skin'),
  ], ['HIV test (zoster under 50 is a WHO stage 2 marker); eye examination if the nose tip or forehead is involved (ophthalmic zoster)'],
  ['Aciclovir or valaciclovir within 72 hours of the rash (any time if immunosuppressed or eye involved); analgesia; urgent ophthalmology for ophthalmic zoster', 'Post-herpetic neuralgia: amitriptyline / gabapentin'],
  { icd10: 'B02.9' }),
];

export const PSYCHIATRY_DIFFERENTIALS: DifferentialRule[] = [
  R('high_suicide_risk', 'Suicidal ideation with a plan or intent — high immediate risk', [
    s('c.sr_thoughts', 'Intends to act on them', 5, 'Intends to act on suicidal thoughts'),
    s('c.sr_thoughts', 'Thoughts of killing themself', 2, 'Suicidal thoughts'),
    s('c.sr_plan', ['Specific plan (method, time or place)', 'Preparations made / goodbye messages'], 5, 'Specific plan / preparations'),
    s('c.sr_means', SUICIDE_MEANS.slice(1), 2, 'Access to lethal means (insecticide, tablets, rope, firearm)'),
    s('c.sr_previous', ['More than once', 'Within the last month'], 2, 'Repeated / recent self-harm'),
    s('c.sr_this_act', ['Planned / hidden from others', 'Regrets surviving / would do it again'], 3, 'Planned act / regrets surviving'),
    s('c.sr_hopeless', 'Yes', 2, 'Hopelessness'),
    s(`${'exam.mse_exam'}.ms_thought`, 'Suicidal ideation', 2, 'Suicidal ideation on mental state'),
    s(`${MS}.ms_risk`, 'High — constant observation needed', 3, 'Clinical judgement: high immediate risk'),
    s('ros.Low mood', 'present', 1, 'Low mood'),
  ], ['Psychosocial assessment by a mental health professional (needs, triggers, mental illness, substances, safeguarding) — not a risk score (NICE NG225)', 'After self-poisoning / injury: treat the physical harm first (paracetamol level, organophosphate, wounds)'],
  ['Do not leave alone: constant observation by a trained person, remove means (insecticide, tablets, sharps, ligatures), safe room', 'Urgent psychiatry review today; admission if risk cannot be managed safely (Nigeria Mental Health Act 2021 for involuntary care)', 'Joint safety plan with the patient and family: warning signs, coping, who to call, means restriction at home; check dependants\' safety', 'Treat depression / psychosis / substance use; follow up within 48 hours of discharge'],
  { icd10: 'R45.851', dangerous: true }),
  R('depression', 'Depressive episode (ICD-11; NICE NG222)', [
    s('c.ps_depression', ['Low mood most days', 'Loss of interest or pleasure'], 3, 'Core symptom (low mood / anhedonia) for 2 weeks or more'),
    s('c.ps_depression', DEPRESSION_SX.slice(3), 1, 'Other depressive symptoms'),
    s('c.ps_phq9', '>9', 3, 'PHQ-9 10 or more'),
    s(`${MS}.ms_mood`, 'Depressed', 2, 'Depressed mood on examination'),
    s('ros.Low mood', 'present', 1, 'Low mood'),
    s('c.ps_stressors', ['Bereavement', 'Money / job loss', 'Relationship problems / domestic violence', 'Chronic illness, disfigurement or burns', 'Infertility', 'Insecurity / displacement / kidnapping'], 1, 'Stressor'),
  ], ['PHQ-9 for severity and to monitor; ask about suicide every time; TFT, FBC, glucose, HIV test where indicated; medication review (efavirenz, steroids, isotretinoin)', 'Screen for bipolar disorder (past mania) before an antidepressant'],
  ['Less severe (PHQ-9 under 16): guided self-help, problem-solving or group CBT / interpersonal therapy (WHO mhGAP: Friendship Bench style psychological interventions); exercise', 'More severe: CBT plus an SSRI (sertraline or fluoxetine) — review at 2 weeks (4 weeks if over 25), warn about early agitation; under 18: fluoxetine only with psychiatry', 'Suicidal thoughts with a plan: manage as high suicide risk; refer to psychiatry for psychotic depression or no response'],
  { icd10: 'F32.9' }),
  R('generalised_anxiety', 'Generalised anxiety disorder (GAD-7)', [
    s('c.ps_anxiety', 'Uncontrollable worry most days for 6 months', 4, 'Uncontrollable worry for 6 months'),
    s('c.ps_gad7', '>9', 3, 'GAD-7 10 or more'),
    s(`${MS}.ms_mood`, 'Anxious', 1, 'Anxious on examination'),
    s('ros.Anxiety', 'present', 1, 'Anxiety'),
  ], ['Exclude thyrotoxicosis, caffeine / stimulants, alcohol withdrawal, arrhythmia; GAD-7 to monitor'],
  ['Psychoeducation and self-help, then CBT or applied relaxation (NICE CG113 stepped care)', 'SSRI (sertraline) if severe or not improving; avoid long-term benzodiazepines'],
  { icd10: 'F41.1' }),
  R('panic_disorder', 'Panic disorder', [
    s('c.ps_anxiety', 'Sudden attacks of fear with palpitations / breathlessness (panic)', 4, 'Recurrent panic attacks'),
    s('c.ps_anxiety', 'Avoids places or situations', 1, 'Avoidance'),
  ], ['ECG, glucose, TFT once to exclude a physical cause (arrhythmia, thyrotoxicosis, hypoglycaemia); do not repeat tests endlessly'],
  ['Explain the physiology; CBT; SSRI if persistent (NICE CG113); avoid benzodiazepines'],
  { icd10: 'F41.0' }),
  R('ptsd', 'Post-traumatic stress disorder (after injury, burns, violence, kidnapping)', [
    s('c.ps_anxiety', 'Flashbacks / nightmares after a trauma', 4, 'Flashbacks / nightmares after a trauma'),
    s('c.ps_stressors', 'Insecurity / displacement / kidnapping', 2, 'Violence / kidnapping / displacement'),
    s('c.precipitant', ['Trauma / injury', 'Burn'], 1, 'Physical trauma or burn'),
  ], ['Screen with the PC-PTSD-5 / PCL-5; ask about depression, substances and suicide'],
  ['Trauma-focused CBT or EMDR (NICE NG116); sertraline or venlafaxine if therapy is unavailable or declined', 'Common after burns, gunshot and road injuries: screen survivors at follow-up'],
  { icd10: 'F43.1' }),
  R('acute_psychosis', 'Acute psychosis (schizophrenia spectrum / brief psychotic disorder) — exclude an organic cause', [
    s('c.ps_psychosis', PSYCHOTIC, 4, 'Hallucinations / delusions / disorganisation'),
    s(`${MS}.ms_perception`, 'Auditory hallucinations', 3, 'Auditory hallucinations'),
    s(`${MS}.ms_thought`, ['Delusions', 'Thought disorder'], 3, 'Delusions / thought disorder'),
    s(`${MS}.ms_behaviour`, 'Responding to unseen stimuli', 2, 'Responding to unseen stimuli'),
    s('c.ps_previous', ['Previous psychosis / mania', 'Known schizophrenia or bipolar disorder'], 1, 'Previous psychosis'),
  ], ['Organic screen first: glucose, malaria test, FBC, U&E, LFT, TFT, HIV and syphilis tests, urine drug screen; CT / LP if fever, focal signs, confusion or first episode over 40', 'Collateral history; risk to self and others'],
  ['Antipsychotic (e.g. risperidone or olanzapine, low dose; haloperidol where only that is available) with side-effect monitoring (NICE CG178, mhGAP)', 'Acute agitation: de-escalate first; rapid tranquillisation per protocol (IM lorazepam / haloperidol with an anticholinergic)', 'Psychiatry referral; family psychoeducation; never chaining or restraint camps — refer to a psychiatric service'],
  { icd10: 'F23', against: [s(`${MS}.ms_cognition`, 'Inattentive / fluctuating (delirium?)', 4, 'Inattention / fluctuation — delirium, not primary psychosis')] }),
  R('substance_induced_psychosis', 'Substance-induced psychosis (methamphetamine "mkpuru mmiri", cannabis, cocaine)', [
    s('c.ps_substance', STIMULANTS, 3, 'Methamphetamine / cannabis / cocaine use'),
    s('c.ps_psychosis', PSYCHOTIC, 2, 'Psychotic symptoms'),
    s(`${MS}.ms_behaviour`, ['Agitated / restless', 'Aggressive'], 1, 'Agitation / aggression'),
  ], ['Urine drug screen; organic screen as for psychosis; ECG and temperature (stimulant toxicity)'],
  ['Calm environment; benzodiazepine for agitation; short-term antipsychotic if psychosis persists', 'Treat the substance use (link to the substance-use module); psychosis that persists beyond a month after abstinence needs psychiatric review'],
  { icd10: 'F19.5' }),
  R('mania', 'Manic episode (bipolar disorder)', [
    s('c.ps_mania', ['Elated or irritable mood for a week or more', 'Little need for sleep'], 3, 'Elevated / irritable mood with little sleep'),
    s('c.ps_mania', MANIA_SX.slice(3), 2, 'Pressured speech, grandiosity or risky behaviour'),
    s(`${MS}.ms_speech`, 'Pressured / rapid', 2, 'Pressured speech'),
    s(`${MS}.ms_mood`, 'Elated', 2, 'Elated mood'),
    s(`${MS}.ms_thought`, 'Flight of ideas', 2, 'Flight of ideas'),
  ], ['Organic screen (thyroid, steroids, stimulants, HIV); pregnancy test before mood stabilisers (valproate is teratogenic)'],
  ['Stop antidepressants; antipsychotic (olanzapine, risperidone, haloperidol) for acute mania (NICE CG185); psychiatry referral', 'Long term: lithium or another mood stabiliser with monitoring; avoid valproate in women who could become pregnant'],
  { icd10: 'F30.9' }),
  R('postpartum_psychosis', 'Postpartum (puerperal) psychosis — psychiatric emergency', [
    s('c.pn_mood', 'Confused, strange beliefs or behaviour, not sleeping at all', 5, 'Confusion, strange beliefs, no sleep after birth'),
    s('c.pn_mood', 'Thoughts of harming herself or the baby', 3, 'Thoughts of harming herself or the baby'),
    s('c.ps_medical', 'Within a year of childbirth', 2, 'Within a year of childbirth'),
    s('c.ps_psychosis', PSYCHOTIC, 2, 'Psychotic symptoms'),
    s('c.ps_previous', ['Previous psychosis / mania', 'Known schizophrenia or bipolar disorder'], 2, 'Bipolar / previous psychosis'),
  ], ['Exclude infection (puerperal sepsis, malaria), eclampsia, thyroid disease, anaemia, drugs'],
  ['Same-day psychiatric assessment; admit (ideally with the baby, supervised); never leave mother and baby alone', 'Antipsychotic ± mood stabiliser (NICE CG192); consider breastfeeding safety of each drug'],
  { icd10: 'F53.1', dangerous: true, ...{ sex: 'female' as const, minAgeYears: 10, maxAgeYears: 55 } }),
  R('postnatal_depression', 'Postnatal depression', [
    s('c.pn_mood', 'Low mood most days for over 2 weeks', 4, 'Low mood for over 2 weeks after birth'),
    s('c.pn_mood', 'Anxious, cannot sleep even when the baby sleeps', 2, 'Anxiety / insomnia'),
    s('c.ps_medical', 'Within a year of childbirth', 1, 'Within a year of childbirth'),
    s('c.ps_phq9', '>9', 2, 'PHQ-9 10 or more (or EPDS)'),
  ], ['Edinburgh Postnatal Depression Scale / PHQ-9; ask about thoughts of harm to self or the baby; TFT, FBC'],
  ['Psychological therapy; sertraline is compatible with breastfeeding (NICE CG192); family support; follow up the baby\'s growth and immunisation', '"Baby blues" in the first 2 weeks settle with support — reassess if persisting'],
  { icd10: 'F53.0', sex: 'female', minAgeYears: 10, maxAgeYears: 55 }),
  R('dementia', 'Dementia (major neurocognitive disorder)', [
    s('c.ps_cognition', ['Forgets recent events (gradual, over months or years)', 'Gets lost / does not recognise people', 'Personality change'], 3, 'Progressive memory / functional decline'),
    s(`${MS}.ms_cog_score`, '<24', 3, 'Low cognitive score'),
    s(`${MS}.ms_cognition`, 'Disorientated / memory impaired', 2, 'Disorientated'),
    d('age_over_60', 1, 'Over 60'),
  ], ['Reversible causes: FBC, U&E, calcium, glucose, TFT, B12 / folate, HIV and syphilis tests; CT head (tumour, subdural, normal-pressure hydrocephalus) (NICE NG97)', 'Collateral history from family; depression screen'],
  ['Memory clinic / old-age psychiatry or neurology; cholinesterase inhibitor (donepezil) for Alzheimer disease', 'Support carers; safety (cooking, wandering, driving); advance care planning while capacity allows', 'Delirium on top of dementia is common — sudden worsening needs a medical review'],
  { icd10: 'F03', minAgeYears: 40, against: [s('c.ps_cognition', 'Sudden confusion over hours to days (delirium?)', 3, 'Sudden onset — delirium')] }),
  R('alcohol_use_disorder', 'Alcohol use disorder (AUDIT)', [
    s('c.ps_substance', 'Alcohol most days or binges', 3, 'Daily / binge drinking'),
    s('c.ps_audit_c', '>4', 3, 'AUDIT-C 5 or more'),
    s('c.ps_cage', '>1', 2, 'CAGE 2 or more'),
    s('social.alcohol', 'Heavy', 2, 'Heavy drinking (social history)'),
  ], ['Full AUDIT (20 or more: possible dependence); LFT, GGT, MCV, glucose; methanol risk with local gin (ogogoro)'],
  ['Brief intervention; refer to the substance-use service (link the substance-use module)', 'Dependence: planned withdrawal with chlordiazepoxide (CIWA-Ar) and thiamine before glucose; relapse prevention (acamprosate / naltrexone where available) (NICE CG115)'],
  { icd10: 'F10.2' }),
  R('substance_use_disorder', 'Drug use disorder (cannabis, tramadol / codeine, methamphetamine, cocaine)', [
    s('c.ps_substance', SUBSTANCES.slice(2), 3, 'Drug use'),
    s('social.substances', ['Cannabis', 'Tramadol / codeine misuse', 'Other drugs'], 2, 'Drug use (social history)'),
  ], ['Urine drug screen; HIV, hepatitis B / C tests if injecting; ASSIST screen; mental state and suicide risk'],
  ['Motivational interviewing; refer to the substance-use service (link the substance-use module); treat withdrawal; harm reduction', 'Tramadol / codeine dependence: supervised taper; watch for seizures with tramadol'],
  { icd10: 'F19.2' }),
];

/** Batch 4b additions to the existing dermatology and delirium rules (applied in differentialsSpecialties.ts). */
export const SKIN_MIND_EXTENSIONS = {
  sjs_ten: {
    supports: [
      s('c.de_distribution', 'Mouth, eyes or genitals (mucosa)', 4, 'Mucosal involvement'),
      s('c.de_drug_timing', '4–28 days before the rash', 3, 'Drug started 4–28 days before'),
      s('c.de_drug_class', DRUG_CULPRITS.slice(1, 7), 2, 'High-risk drug (sulfonamide, SP, nevirapine, anticonvulsant, allopurinol)'),
      s('c.de_systemic', 'Skin painful / burning', 2, 'Painful skin'),
      s(`${DX}.dex_nikolsky`, 'Positive', 3, 'Nikolsky positive'),
      s(`${DX}.dex_targets`, 'Atypical flat targets / dusky macules (SJS?)', 3, 'Atypical targets / dusky macules'),
      s(`${DX}.dex_detached`, '>0', 3, 'Epidermal detachment'),
    ],
    investigations: ['SCORTEN within 24 hours and on day 3 (age 40+, cancer, HR 120+, detachment over 10%, urea over 10, bicarbonate under 20, glucose over 14 mmol/L)', 'FBC, U&E, LFT, glucose, bicarbonate, CRP; skin biopsy; swabs of eroded skin; HIV test', 'Drug timeline for the 8 weeks before onset (ALDEN)'],
    management: ['Stop every non-essential drug and the likely culprit NOW; record it as an allergy', 'Admit to burns / high-dependency care (SCORTEN 3 or more: high mortality): barrier nursing, warm room, non-adherent dressings (do not strip detached skin), fluids by urine output, nutrition, analgesia, thromboprophylaxis (UK guideline 2016)', 'Daily ophthalmology (lubricants, prevent symblepharon), oral and genital care; urinary catheter if genital erosions', 'Systemic therapy (e.g. ciclosporin) only on specialist advice'],
  },
  scabies: { supports: [
    s(`${'exam.derm_exam'}.dex_scabies`, ['Burrows in finger webs / wrists', 'Itchy nodules on the genitals / axillae', 'Crusted (thick scaling on hands / feet)'], 4, 'Burrows / nodules / crusted scabies'),
    s('c.de_contacts', 'Yes', 3, 'Household / school contacts itch'),
    s('c.de_itch', 'Severe, worse at night', 2, 'Itch worse at night'),
    s('c.de_distribution', 'Hands / finger webs / wrists', 1, 'Finger webs / wrists'),
  ] },
  eczema: { supports: [
    s('c.de_morphology', 'Itchy, scaly, weeping patches (eczematous)', 3, 'Eczematous patches'),
    s('c.de_atopy', 'Yes', 2, 'Atopy'),
    s('c.de_distribution', 'Flexures (elbow and knee creases, neck)', 2, 'Flexural'),
  ] },
  urticaria: { supports: [
    s('c.de_morphology', 'Wheals that come and go within 24 hours', 4, 'Wheals lasting under 24 hours'),
    s('c.de_systemic', 'Lip / tongue swelling or wheeze', 2, 'Angioedema / wheeze — anaphylaxis risk'),
  ] },
  drug_eruption: { supports: [
    s('c.de_drug_timing', ['4–28 days before the rash', '2–8 weeks before the rash (DRESS window)'], 3, 'New drug in the typical window'),
    s('c.de_drug_class', DRUG_CULPRITS.slice(1), 1, 'Recognised culprit drug'),
  ] },
  delirium: { supports: [
    s(`${MS}.ms_cognition`, 'Inattentive / fluctuating (delirium?)', 4, 'Inattention / fluctuating course'),
    s(`${MS}.ms_4at`, '>3', 3, '4AT 4 or more'),
    s('c.ps_cognition', 'Sudden confusion over hours to days (delirium?)', 3, 'Acute onset confusion'),
    s(`${MS}.ms_perception`, 'Visual hallucinations (think organic / delirium / substances)', 1, 'Visual hallucinations'),
  ] },
  body_dysmorphic_disorder: { supports: [
    s('c.ps_depression', ['Low mood most days', 'Worthless or guilty'], 1, 'Depressive symptoms'),
  ] },
};
