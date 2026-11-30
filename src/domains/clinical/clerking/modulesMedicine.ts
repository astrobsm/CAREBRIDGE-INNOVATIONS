/**
 * History modules for adult internal medicine (specialty audit batch 4a,
 * 30 Nov 2026): cardiology (chest pain, dissection, syncope, palpitations,
 * heart failure, cardiovascular risk), respiratory (asthma / COPD, biomass
 * smoke, TB contact, PE probability), fever in Nigeria (malaria first, enteric
 * fever, Lassa fever exposure, meningitis), neurology (headache red flags,
 * stroke timing, seizures), liver and medical GI, diarrhoea, kidney, diabetes,
 * thyroid function, haematology and sickle cell disease, HIV and TB, inflammatory
 * joint disease, poisoning, rabies exposure, systemic snakebite envenoming,
 * tetanus, anaphylaxis, and the medical review before surgery.
 *
 * Same contract as modules.ts: dropdowns with "Unknown" where it is a real
 * answer, red-flag answers highlighted; ids are new (never renamed), so saved
 * clerkings keep their answers. Every id carries its module's prefix (hrt_,
 * rs_, fv_, nm_, hp_, dr_, rn_, en_, th_, hm_, sk_, hv_, rh_, tox_, rb_, sb_,
 * tet_, an_, pm_), so answers never collide with the surgical modules.
 *
 * Sources (short): NICE CG95 (chest pain), NG185 (ACS), NG106 (heart failure),
 * NG136 (hypertension), CG109 (TLoC / syncope), NG158 (VTE: Wells, PERC), NG80
 * (asthma), NG115 (COPD), CG191 (pneumonia), NG51 (sepsis), NG128 (stroke),
 * NG217 (epilepsies), NG28 / NG17 (diabetes), NG148 (AKI), NG203 (CKD);
 * ESC 2024 (chronic coronary syndromes), ESC 2022 (syncope / pericardial
 * disease 2015), ESC 2023 (ACS), GINA 2024, GOLD 2025; WHO guidelines for
 * malaria (2023), WHO TB consolidated guidelines (2022) and the 4-symptom
 * screen, WHO HIV consolidated guidelines (2021) and advanced HIV disease
 * package; NCDC Lassa fever case definition and guidelines (2018 / 2023
 * update); WHO rabies position paper (2018) and exposure categories; WHO
 * guidelines for the management of snakebites (2nd ed., 2016) and Nigerian
 * EchiTAb experience; WHO tetanus guidance (2019); Resuscitation Council UK
 * anaphylaxis (2021); ACR/EULAR RA 2010 and SLE 2019 criteria; ASAS axial
 * spondyloarthritis; NICE CG56 / UK TOXBASE poisoning principles; ESAIC /
 * ESC 2022 non-cardiac surgery, CPOC perioperative diabetes (2021, updated
 * 2023), BSH sickle cell perioperative guidance; Nigeria Standard Treatment
 * Guidelines (2022).
 */
import type { QuestionModule } from './types';

const YNU = ['Yes', 'No', 'Unknown'];

export const MEDICINE_MODULES: Record<string, QuestionModule> = {
  // ── Cardiology ────────────────────────────────────────────────────────────
  cardio_hx: {
    id: 'cardio_hx',
    title: 'Cardiovascular — consultant history',
    questions: [
      { id: 'hrt_chest_site', label: 'Where the chest pain is', type: 'select', options: ['No chest pain', 'Central / retrosternal', 'Left chest', 'Right chest', 'Back between the shoulder blades', 'Epigastric', 'Localised spot (can point with one finger)', 'Unknown'] },
      { id: 'hrt_pain_onset', label: 'How the chest pain began', type: 'select', options: ['Not applicable', 'Abrupt, maximal at onset', 'Built up over minutes', 'Gradual over hours / days', 'Unknown'], redFlags: ['Abrupt, maximal at onset'] },
      { id: 'hrt_pain_duration', label: 'Duration of the worst episode', type: 'select', options: ['Not applicable', 'Seconds', 'Under 20 minutes', 'Over 20 minutes at rest', 'Hours / constant', 'Unknown'], redFlags: ['Over 20 minutes at rest'] },
      { id: 'hrt_angina_type', label: 'Angina features (NICE CG95: constricting; brought on by exertion; relieved by rest or GTN within 5 min)', type: 'select', options: ['No chest pain', '3 of 3 (typical angina)', '2 of 3 (atypical)', '1 or none (non-anginal)', 'Unknown'] },
      { id: 'hrt_dissection', label: 'Tearing / ripping pain through to the back, or pain that moves', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'hrt_dissection_neuro', label: 'Stroke symptoms, limb weakness or a cold limb with the chest pain', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'hrt_pleuritic', label: 'Sharp pain worse on breathing in or lying flat, better sitting forward', type: 'select', options: ['No', 'Worse on breathing in', 'Worse lying flat, better sitting forward (pericardial)', 'Unknown'] },
      { id: 'hrt_recent_viral', label: 'Flu-like illness in the last 2–3 weeks', type: 'select', options: YNU },
      { id: 'hrt_reflux', label: 'Burning after meals or lying down, acid taste, relieved by antacids', type: 'select', options: YNU },
      { id: 'hrt_nyha', label: 'Breathlessness — NYHA class', type: 'select', options: ['I — no limitation', 'II — breathless on ordinary activity', 'III — breathless on less than ordinary activity', 'IV — breathless at rest', 'Unknown'], redFlags: ['IV — breathless at rest'] },
      { id: 'hrt_pnd', label: 'Wakes at night gasping (PND); pillows needed to sleep', type: 'select', options: ['No', 'Orthopnoea (needs extra pillows)', 'Paroxysmal nocturnal dyspnoea', 'Both', 'Unknown'] },
      { id: 'hrt_oedema_course', label: 'Swelling of the legs / abdomen', type: 'select', options: ['None', 'Ankles, worse in the evening', 'To the knees or thighs', 'Abdomen swollen too', 'Unknown'] },
      { id: 'hrt_syncope_type', label: 'If blacked out: what happened', type: 'select',
        options: ['No blackout', 'Prodrome (hot, sweaty, nauseated) on standing / pain / emotion — quick recovery', 'On standing up (postural)', 'During exertion', 'While lying down or without warning', 'With palpitations first', 'Shaking, tongue bitten, confused after (seizure?)', 'Unknown'],
        redFlags: ['During exertion', 'While lying down or without warning', 'With palpitations first'] },
      { id: 'hrt_syncope_injury', label: 'Injured in the fall / no warning', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'hrt_palp_pattern', label: 'Palpitations', type: 'select', options: ['None', 'Fast and regular, starts and stops suddenly', 'Irregular', 'Missed / extra beats', 'Slow heart / pauses', 'Unknown'] },
      { id: 'hrt_family_sudden', label: 'Family member died suddenly under 40 / known inherited heart disease', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'hrt_risk', label: 'Cardiovascular risk factors', type: 'multiselect',
        options: ['None known', 'Hypertension', 'Diabetes', 'Smoking', 'High cholesterol', 'Obesity', 'Chronic kidney disease', 'Family history of premature heart disease (under 55 M / 65 F)', 'Previous MI / stent / bypass', 'Previous stroke / TIA', 'Peripheral arterial disease', 'HIV on long-term ART', 'Unknown'] },
      { id: 'hrt_known_cardiac', label: 'Known heart condition', type: 'multiselect',
        options: ['None', 'Ischaemic heart disease', 'Heart failure', 'Rheumatic valve disease', 'Prosthetic valve', 'Atrial fibrillation', 'Pacemaker / ICD', 'Cardiomyopathy (incl. peripartum)', 'Congenital heart disease', 'Unknown'] },
      { id: 'hrt_bp_known', label: 'Highest blood pressure known / home or pharmacy readings', type: 'select', options: ['Never measured', 'Normal', 'Raised once', 'Raised on several occasions', 'Over 180/120', 'Unknown'] },
      { id: 'hrt_htn_symptoms', label: 'With high BP: headache, blurred vision, chest pain, breathlessness, confusion or fits', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'hrt_htn_adherence', label: 'Antihypertensives', type: 'select', options: ['Not prescribed', 'Taking as prescribed', 'Missing doses', 'Stopped (cost / side effects / herbal instead)', 'Unknown'] },
      { id: 'hrt_salt_herbal', label: 'High salt intake, bitter kola / liquorice / herbal mixtures, NSAIDs or decongestants', type: 'select', options: YNU },
      { id: 'hrt_fever_murmur', label: 'Fever for over a week with a known heart valve problem or recent dental work', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  // ── Respiratory ───────────────────────────────────────────────────────────
  resp_med_hx: {
    id: 'resp_med_hx',
    title: 'Respiratory — consultant history',
    questions: [
      { id: 'rs_onset', label: 'Breathlessness came on', type: 'select', options: ['Not breathless', 'Suddenly (minutes)', 'Over hours', 'Over days', 'Over weeks–months', 'Unknown'], redFlags: ['Suddenly (minutes)'] },
      { id: 'rs_cough_duration', label: 'Cough duration', type: 'select', options: ['No cough', 'Under 3 weeks', '3–8 weeks', 'Over 8 weeks', 'Unknown'] },
      { id: 'rs_haemoptysis', label: 'Coughing blood', type: 'select', options: ['None', 'Streaks', 'Over a teaspoon / clots', 'Large (over a cupful in 24 h)', 'Unknown'], redFlags: ['Large (over a cupful in 24 h)'] },
      { id: 'rs_who_tb4', label: 'WHO 4-symptom TB screen (cough, fever, night sweats, weight loss)', type: 'multiselect', options: ['None', 'Cough', 'Fever', 'Night sweats', 'Weight loss', 'Unknown'] },
      { id: 'rs_tb_contact', label: 'Household / close contact with TB', type: 'select', options: ['No', 'Yes — in the last 2 years', 'Yes — longer ago', 'Unknown'] },
      { id: 'rs_tb_previous', label: 'Treated for TB before', type: 'select', options: ['Never', 'Completed treatment', 'Defaulted / incomplete', 'Treatment failed / drug-resistant TB', 'Unknown'], redFlags: ['Treatment failed / drug-resistant TB'] },
      { id: 'rs_biomass', label: 'Cooking-fuel / smoke exposure', type: 'select', options: ['None', 'Firewood / charcoal indoors', 'Kerosene stove', 'Generator fumes indoors', 'Gas / electric only', 'Unknown'] },
      { id: 'rs_occupation', label: 'Dust / fume exposure at work', type: 'select', options: ['None', 'Mining / quarry / cement', 'Welding / spraying', 'Farming (grain, birds)', 'Textile', 'Other', 'Unknown'] },
      { id: 'rs_asthma_triggers', label: 'Wheeze worse with', type: 'multiselect', options: ['Not applicable', 'Night / early morning', 'Exercise', 'Dust / harmattan', 'Smoke', 'Cold', 'Colds / chest infections', 'Aspirin / NSAIDs', 'Pets / animals'] },
      { id: 'rs_reliever_use', label: 'Reliever (salbutamol) use', type: 'select', options: ['None / not on inhalers', 'Under twice a week', 'Most days', 'Several times a day', 'Not helping now'], redFlags: ['Not helping now'] },
      { id: 'rs_controller', label: 'Preventer (inhaled steroid) use', type: 'select', options: ['Not prescribed', 'Daily as prescribed', 'Irregular', 'Stopped / cannot afford', 'Unknown'] },
      { id: 'rs_severe_history', label: 'Ever admitted to ICU, intubated, or needed oral steroids twice in the last year', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'rs_copd_exac', label: 'COPD: flare-ups in the last year', type: 'select', options: ['Not COPD', 'None', '1 (not admitted)', '2 or more, or 1 admitted', 'Unknown'] },
      { id: 'rs_home_oxygen', label: 'Home oxygen / known CO₂ retention', type: 'select', options: YNU },
      { id: 'rs_vte_risk', label: 'PE risk factors (Wells / PERC)', type: 'multiselect',
        options: ['None', 'Previous DVT / PE', 'Surgery or bed-bound in the last 4 weeks', 'Active cancer', 'One leg swollen', 'Oestrogen pill / HRT / pregnancy / postpartum', 'Long journey (over 4 h)', 'Haemoptysis'] },
      { id: 'rs_choking', label: 'Choking / inhaled object / vomited then breathless', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'rs_hiv_pcp', label: 'HIV with a dry cough and breathlessness on exertion over weeks', type: 'select', options: ['Not applicable', 'No', 'Yes'], redFlags: ['Yes'] },
      { id: 'rs_vaccines', label: 'Vaccines', type: 'multiselect', options: ['None', 'Influenza (this season)', 'Pneumococcal', 'COVID-19', 'BCG scar', 'Unknown'] },
    ],
  },

  // ── Fever (malaria first in Nigeria) ──────────────────────────────────────
  fever_med_hx: {
    id: 'fever_med_hx',
    title: 'Fever — tropical and infectious history',
    questions: [
      { id: 'fv_duration', label: 'Fever duration', type: 'select', options: ['Under 3 days', '3–7 days', '1–2 weeks', '2–3 weeks', 'Over 3 weeks', 'Unknown'] },
      { id: 'fv_malaria_test', label: 'Malaria test (RDT / blood film)', type: 'select', options: ['Not done', 'Positive', 'Negative', 'Unknown'] },
      { id: 'fv_antimalarial', label: 'Antimalarial already taken', type: 'select', options: ['None', 'ACT (artemether–lumefantrine, artesunate–amodiaquine) — full course', 'ACT — incomplete', 'Chloroquine / SP / herbal only', 'Injection (artemether / quinine / artesunate)', 'Unknown'] },
      { id: 'fv_severe', label: 'Danger signs (WHO severe malaria / sepsis)', type: 'multiselect',
        options: ['None', 'Cannot sit / stand / walk (prostration)', 'Confusion / drowsiness', 'Convulsions', 'Vomiting everything', 'Breathing fast / deep', 'Dark (Coca-Cola) urine', 'Passing little urine', 'Yellow eyes', 'Bleeding', 'Collapse'],
        redFlags: ['Cannot sit / stand / walk (prostration)', 'Confusion / drowsiness', 'Convulsions', 'Vomiting everything', 'Breathing fast / deep', 'Dark (Coca-Cola) urine', 'Passing little urine', 'Bleeding', 'Collapse'] },
      { id: 'fv_bleeding', label: 'Bleeding with the fever (gums, nose, vomit, stool, urine, injection sites, vagina)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'fv_lassa_exposure', label: 'Lassa fever exposure in the 21 days before illness', type: 'multiselect',
        options: ['None', 'Rats / rodents in the home or food store', 'Contact with a suspected or confirmed Lassa case', 'Health worker caring for a febrile patient without PPE', 'Lives in / travelled from a high-burden state (e.g. Edo, Ondo, Ebonyi, Bauchi, Taraba, Plateau)', 'Attended a burial / washed a body', 'Unknown'],
        redFlags: ['Contact with a suspected or confirmed Lassa case', 'Health worker caring for a febrile patient without PPE'] },
      { id: 'fv_lassa_features', label: 'Lassa-type features', type: 'multiselect',
        options: ['None', 'Sore throat with white patches', 'Retrosternal / chest pain', 'Facial swelling', 'Red eyes (conjunctival injection)', 'Persistent vomiting / diarrhoea', 'Hearing loss', 'Not improving on antimalarials and antibiotics'],
        redFlags: ['Facial swelling', 'Not improving on antimalarials and antibiotics'] },
      { id: 'fv_enteric', label: 'Enteric (typhoid) features', type: 'multiselect',
        options: ['None', 'Step-ladder fever over days', 'Abdominal pain', 'Constipation or diarrhoea', 'Headache', 'Relative bradycardia', 'Untreated / unsafe drinking water', 'Close contact with typhoid'] },
      { id: 'fv_meningism', label: 'Headache with neck stiffness, light hurts the eyes, or a rash that does not blanch', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'fv_rash', label: 'Rash', type: 'select',
        options: ['None', 'Non-blanching (petechiae / purpura)', 'Blistering / peeling', 'Maculopapular (measles-like)', 'Vesicles (chickenpox / zoster)', 'Eschar (black crust at a bite)', 'Rose spots on the trunk', 'Unknown'],
        redFlags: ['Non-blanching (petechiae / purpura)', 'Blistering / peeling'] },
      { id: 'fv_focus', label: 'Source found on history', type: 'multiselect',
        options: ['None obvious', 'Chest', 'Urine', 'Abdomen', 'Skin / wound', 'Throat / ear / sinus', 'Bone / joint', 'Line / catheter', 'Recent procedure / delivery / abortion'] },
      { id: 'fv_exposures', label: 'Other exposures', type: 'multiselect',
        options: ['None', 'Rural / farm work', 'Fresh-water swimming / farming (schistosomiasis, leptospirosis)', 'Animal contact / unpasteurised milk (brucellosis)', 'Sexual risk', 'Travel outside Nigeria', 'Recent hospital stay', 'Sick contacts at home', 'Meningitis season / outbreak (dry season, north)'] },
      { id: 'fv_immune', label: 'Immune status', type: 'select', options: ['Not known to be immunosuppressed', 'HIV', 'Diabetes', 'Sickle cell disease / no spleen', 'Steroids / chemotherapy', 'Pregnant', 'Unknown'] },
    ],
  },

  // ── Neurology ─────────────────────────────────────────────────────────────
  neuro_med_hx: {
    id: 'neuro_med_hx',
    title: 'Neurology — headache, stroke, seizure, consciousness',
    questions: [
      { id: 'nm_headache_onset', label: 'Headache onset', type: 'select', options: ['No headache', 'Thunderclap — worst ever, maximal within a minute', 'Over hours', 'Over days–weeks, progressive', 'Recurrent, familiar pattern', 'Unknown'], redFlags: ['Thunderclap — worst ever, maximal within a minute', 'Over days–weeks, progressive'] },
      { id: 'nm_headache_red', label: 'Headache red flags', type: 'multiselect',
        options: ['None', 'Worse lying down / coughing / straining, morning vomiting', 'Fever and neck stiffness', 'New headache over 50 with scalp tenderness or jaw pain on chewing', 'New headache in HIV / cancer / immunosuppression', 'With fits, confusion or weakness', 'Pregnant or after delivery', 'After a head injury', 'Collapse at onset'],
        redFlags: ['Worse lying down / coughing / straining, morning vomiting', 'Fever and neck stiffness', 'New headache over 50 with scalp tenderness or jaw pain on chewing', 'New headache in HIV / cancer / immunosuppression', 'With fits, confusion or weakness', 'Pregnant or after delivery', 'Collapse at onset'] },
      { id: 'nm_last_well', label: 'Time last known well (stroke symptoms)', type: 'select', options: ['Not applicable', 'Under 4.5 hours', '4.5–6 hours', '6–24 hours', 'Over 24 hours', 'Woke up with it / unknown'], redFlags: ['Under 4.5 hours', '4.5–6 hours'] },
      { id: 'nm_fast', label: 'FAST / BE-FAST features', type: 'multiselect', options: ['None', 'Face drooping', 'Arm / leg weakness', 'Speech slurred / wrong words', 'Balance lost', 'Eyes — sudden loss of vision / double vision'],
        redFlags: ['Face drooping', 'Arm / leg weakness', 'Speech slurred / wrong words', 'Balance lost', 'Eyes — sudden loss of vision / double vision'] },
      { id: 'nm_tia_resolved', label: 'Symptoms fully resolved within 24 h (TIA)', type: 'select', options: ['Not applicable', 'Yes — resolved', 'No — still present', 'Unknown'] },
      { id: 'nm_anticoag', label: 'On anticoagulant (warfarin / DOAC) or bleeding tendency', type: 'select', options: YNU },
      { id: 'nm_seizure_type', label: 'The fit', type: 'select', options: ['No fit', 'Generalised shaking with loss of consciousness', 'Started in one limb / side (focal)', 'Absence / staring', 'Unwitnessed', 'Unknown'] },
      { id: 'nm_seizure_duration', label: 'Fit duration / recovery', type: 'select', options: ['Not applicable', 'Under 5 minutes, recovered', 'Over 5 minutes', 'Repeated without recovering in between', 'Still fitting', 'Unknown'], redFlags: ['Over 5 minutes', 'Repeated without recovering in between', 'Still fitting'] },
      { id: 'nm_seizure_features', label: 'Seizure features', type: 'multiselect', options: ['None', 'Tongue bitten (side)', 'Incontinence', 'Confused / sleepy after', 'Weakness after (Todd)', 'Aura before'] },
      { id: 'nm_seizure_context', label: 'Context of the fit', type: 'multiselect',
        options: ['First ever fit', 'Known epilepsy — missed doses', 'Known epilepsy — on treatment', 'Alcohol withdrawal', 'Fever', 'Low sugar', 'Head injury', 'Pregnant / postpartum (eclampsia)', 'New drug (tramadol, ciprofloxacin, antimalarial)', 'Poisoning'],
        redFlags: ['First ever fit', 'Pregnant / postpartum (eclampsia)'] },
      { id: 'nm_consciousness_course', label: 'Altered consciousness developed', type: 'select', options: ['Not applicable', 'Suddenly', 'Over hours', 'Over days', 'Fluctuating (delirium)', 'Unknown'] },
      { id: 'nm_weakness_pattern', label: 'Weakness pattern', type: 'select',
        options: ['No weakness', 'One side of the body', 'Both legs (± sensory level, bladder)', 'Ascending from the feet over days (GBS?)', 'Fatigable (worse as the day goes on)', 'Proximal (cannot rise from a chair)', 'Unknown'],
        redFlags: ['Both legs (± sensory level, bladder)', 'Ascending from the feet over days (GBS?)'] },
      { id: 'nm_swallow_breath', label: 'Difficulty swallowing or breathing with the weakness', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  // ── Liver and medical GI ──────────────────────────────────────────────────
  liver_gi_hx: {
    id: 'liver_gi_hx',
    title: 'Liver and medical gastroenterology',
    questions: [
      { id: 'hp_jaundice_course', label: 'Jaundice', type: 'select', options: ['No jaundice', 'Under 2 weeks', '2–4 weeks', 'Over 4 weeks', 'Recurrent', 'Unknown'] },
      { id: 'hp_urine_stool', label: 'Urine and stool colour', type: 'select', options: ['Normal', 'Dark urine, normal stool', 'Dark urine and pale stool (obstructive)', 'Dark (Coca-Cola) urine with fever (haemolysis / blackwater)', 'Unknown'] },
      { id: 'hp_prodrome', label: 'Before the jaundice', type: 'multiselect', options: ['None', 'Fever, joint aches, nausea (viral hepatitis prodrome)', 'Fever with rigors (malaria / cholangitis)', 'Right upper pain', 'Itching', 'Weight loss'] },
      { id: 'hp_hbv', label: 'Hepatitis B / C status', type: 'select', options: ['Never tested', 'HBsAg positive', 'Anti-HCV positive', 'Both', 'Tested negative', 'Vaccinated against hepatitis B', 'Unknown'] },
      { id: 'hp_risk', label: 'Liver risk factors', type: 'multiselect',
        options: ['None', 'Alcohol (palm wine / spirits / beer) most days', 'Herbal / traditional medicines', 'Paracetamol overdose / high doses', 'TB treatment / other new drugs', 'Blood transfusion', 'Scarification / tattoos / shared razors', 'Mother or family with hepatitis B / liver cancer', 'Sexual risk', 'Obesity / diabetes (fatty liver)'] },
      { id: 'hp_alcohol_units', label: 'Alcohol, units a week (1 unit = 10 mL alcohol; a bottle of beer ≈ 2.5–3)', type: 'number', unit: 'units/week' },
      { id: 'hp_decompensation', label: 'Signs of liver failure', type: 'multiselect',
        options: ['None', 'Abdomen swelling (ascites)', 'Confusion / sleep reversed / drowsy (encephalopathy)', 'Vomiting blood / black stool', 'Bruising / bleeding', 'Fever with a tense abdomen', 'Passing little urine'],
        redFlags: ['Confusion / sleep reversed / drowsy (encephalopathy)', 'Vomiting blood / black stool', 'Fever with a tense abdomen', 'Passing little urine'] },
      { id: 'hp_dyspepsia', label: 'Dyspepsia / upper abdominal pain', type: 'select', options: ['None', 'Burning after meals', 'Pain at night relieved by food', 'With weight loss / vomiting / anaemia / swallowing difficulty', 'Unknown'], redFlags: ['With weight loss / vomiting / anaemia / swallowing difficulty'] },
    ],
  },
  diarrhoea_hx: {
    id: 'diarrhoea_hx',
    title: 'Diarrhoea',
    questions: [
      { id: 'dr_frequency', label: 'Stools a day', type: 'select', options: ['Under 3', '3–6', '7–10', 'Over 10', 'Unknown'] },
      { id: 'dr_type', label: 'Stool', type: 'select', options: ['Watery', 'Rice-water, profuse (cholera?)', 'Blood and mucus (dysentery)', 'Fatty / pale, floats', 'Unknown'], redFlags: ['Rice-water, profuse (cholera?)', 'Blood and mucus (dysentery)'] },
      { id: 'dr_duration', label: 'Duration', type: 'select', options: ['Under 1 week', '1–2 weeks', '2–4 weeks', 'Over 4 weeks (chronic)', 'Unknown'] },
      { id: 'dr_dehydration', label: 'Thirst, dizziness on standing, little urine', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'dr_context', label: 'Context', type: 'multiselect', options: ['None', 'Others ill with the same (outbreak)', 'Unsafe water / food', 'Recent antibiotics', 'HIV', 'Recent travel', 'New drug (metformin, magnesium, laxative)'] },
    ],
  },

  // ── Kidney ────────────────────────────────────────────────────────────────
  renal_hx: {
    id: 'renal_hx',
    title: 'Kidney — AKI and CKD history',
    questions: [
      { id: 'rn_output', label: 'Urine in the last 24 h', type: 'select', options: ['Normal', 'Less than usual', 'Very little (under 400 mL)', 'None', 'Unknown'], redFlags: ['Very little (under 400 mL)', 'None'] },
      { id: 'rn_causes', label: 'Possible causes (prerenal / renal / postrenal)', type: 'multiselect',
        options: ['None identified', 'Vomiting / diarrhoea / bleeding', 'Sepsis', 'Severe malaria / blackwater', 'NSAIDs', 'Herbal / traditional medicine', 'Contrast / aminoglycoside / other nephrotoxin', 'ACE inhibitor / ARB / diuretic', 'Snakebite', 'Crush / rhabdomyolysis', 'Poor urine stream / prostate / pelvic mass', 'Pregnancy-related'] },
      { id: 'rn_urine', label: 'Urine looks', type: 'multiselect', options: ['Normal', 'Frothy (protein)', 'Red / cola (blood or pigment)', 'Cloudy / offensive'] },
      { id: 'rn_swelling', label: 'Face / leg swelling', type: 'select', options: ['None', 'Face in the morning (nephrotic / nephritic)', 'Legs', 'Generalised', 'Unknown'] },
      { id: 'rn_uraemia', label: 'Uraemic symptoms', type: 'multiselect', options: ['None', 'Nausea / vomiting', 'Itch', 'Hiccups', 'Confusion / drowsiness', 'Breathless / chest pain (pericarditis)', 'Muscle twitching'],
        redFlags: ['Confusion / drowsiness', 'Breathless / chest pain (pericarditis)'] },
      { id: 'rn_ckd_stage', label: 'Known CKD stage (KDIGO, eGFR)', type: 'select', options: ['No known CKD', 'G1–G2 (eGFR 60 or more with damage)', 'G3a (45–59)', 'G3b (30–44)', 'G4 (15–29)', 'G5 (under 15)', 'On dialysis', 'Kidney transplant', 'Unknown'] },
      { id: 'rn_previous_creat', label: 'Baseline creatinine known', type: 'select', options: ['Yes — recorded in results', 'No', 'Unknown'] },
    ],
  },

  // ── Diabetes and endocrine ────────────────────────────────────────────────
  diabetes_hx: {
    id: 'diabetes_hx',
    title: 'Diabetes — control, crises and complications',
    questions: [
      { id: 'en_osmotic', label: 'Thirst, passing lots of urine, weight loss', type: 'select', options: ['None', 'Days', 'Weeks', 'Months', 'Unknown'] },
      { id: 'en_dka_features', label: 'Crisis features', type: 'multiselect', options: ['None', 'Vomiting', 'Abdominal pain', 'Deep, sighing breathing', 'Drowsy / confused', 'Fruity breath', 'Very dry, dizzy on standing'],
        redFlags: ['Vomiting', 'Deep, sighing breathing', 'Drowsy / confused'] },
      { id: 'en_ketones', label: 'Ketones (capillary or urine)', type: 'select', options: ['Not checked', 'Blood under 0.6 / urine negative', 'Blood 0.6–2.9 / urine + to ++', 'Blood 3.0 or more / urine +++ or more'], redFlags: ['Blood 3.0 or more / urine +++ or more'] },
      { id: 'en_trigger', label: 'Trigger', type: 'multiselect', options: ['None found', 'Missed insulin / ran out', 'Infection (foot, chest, urine, wound)', 'New diagnosis', 'Steroids', 'SGLT2 inhibitor', 'Myocardial infarction / stroke', 'Alcohol'] },
      { id: 'en_hypo', label: 'Hypoglycaemia', type: 'select', options: ['None', 'Occasional, aware', 'Frequent', 'Unaware of hypos', 'Severe (needed help) in the last year'], redFlags: ['Unaware of hypos', 'Severe (needed help) in the last year'] },
      { id: 'en_regimen', label: 'Current treatment', type: 'multiselect', options: ['Diet only', 'Metformin', 'Sulfonylurea (glibenclamide, gliclazide)', 'DPP-4 inhibitor', 'SGLT2 inhibitor', 'GLP-1 agonist', 'Basal insulin', 'Premixed insulin (Mixtard)', 'Basal-bolus insulin', 'Herbal', 'None / defaulted'] },
      { id: 'en_hba1c', label: 'Last HbA1c', type: 'select', options: ['Not done / unknown', 'Under 7% (53 mmol/mol)', '7–8.5% (53–69)', '8.6–10% (70–86)', 'Over 10% (86)'] },
      { id: 'en_monitoring', label: 'Glucose monitoring', type: 'select', options: ['None', 'Clinic only', 'Home meter', 'Continuous monitor'] },
      { id: 'en_complications', label: 'Complications', type: 'multiselect', options: ['None known', 'Eyes (retinopathy)', 'Kidneys (protein / raised creatinine)', 'Feet (numbness, ulcer, amputation)', 'Heart / stroke', 'Erectile dysfunction', 'Gastroparesis / postural dizziness'] },
      { id: 'en_foot_check', label: 'Feet examined in the last year', type: 'select', options: YNU },
    ],
  },
  thyroid_fn_hx: {
    id: 'thyroid_fn_hx',
    title: 'Thyroid function and other endocrine symptoms',
    questions: [
      { id: 'th_hyper', label: 'Overactive symptoms', type: 'multiselect', options: ['None', 'Weight loss with good appetite', 'Heat intolerance / sweating', 'Palpitations', 'Tremor', 'Anxiety / irritability', 'Diarrhoea', 'Eyes bulging / gritty / double vision', 'Irregular / scanty periods'] },
      // 'th_hypo_sx', not 'th_hypo': batch 3's thyroid swelling history already uses th_hypo / th_toxic (modulesGenSurg.ts); the rules read both.
      { id: 'th_hypo_sx', label: 'Underactive symptoms', type: 'multiselect', options: ['None', 'Weight gain', 'Cold intolerance', 'Tiredness / slowness', 'Constipation', 'Dry skin / hair loss', 'Hoarse voice', 'Heavy periods'] },
      { id: 'th_storm', label: 'High fever, confusion, very fast heart or vomiting with known overactive thyroid', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'th_treatment', label: 'Thyroid treatment', type: 'select', options: ['None', 'Carbimazole / methimazole', 'Propylthiouracil', 'Levothyroxine', 'Radioiodine / surgery before', 'Stopped', 'Unknown'] },
      { id: 'th_adrenal', label: 'Long-term steroids stopped suddenly, or weakness, vomiting, low BP and darkening skin', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },

  // ── Haematology and sickle cell disease ───────────────────────────────────
  haem_hx: {
    id: 'haem_hx',
    title: 'Haematology — anaemia and bleeding',
    questions: [
      { id: 'hm_anaemia_sx', label: 'Anaemia symptoms', type: 'multiselect', options: ['None', 'Tiredness', 'Breathless on exertion', 'Palpitations', 'Dizziness / fainting', 'Chest pain on exertion', 'Pica (eating clay / ice)'], redFlags: ['Chest pain on exertion', 'Dizziness / fainting'] },
      { id: 'hm_losses', label: 'Blood loss', type: 'multiselect', options: ['None known', 'Heavy periods', 'Black stool / vomiting blood', 'Rectal bleeding', 'Blood in urine', 'Recent delivery / surgery', 'Frequent blood donation'] },
      { id: 'hm_diet_worms', label: 'Diet / worms', type: 'multiselect', options: ['Adequate', 'Little meat / fish / beans', 'Barefoot farming (hookworm)', 'Not dewormed in the last year', 'Pregnant / breastfeeding'] },
      { id: 'hm_haemolysis', label: 'Haemolysis clues', type: 'multiselect', options: ['None', 'Yellow eyes with dark urine', 'After a drug or fava beans (G6PD)', 'Known sickle cell / G6PD deficiency', 'After transfusion'] },
      { id: 'hm_bleeding_pattern', label: 'Bleeding pattern', type: 'multiselect', options: ['None', 'Bruises easily', 'Pinpoint spots (petechiae)', 'Gum / nose bleeding', 'Bleeding after dental extraction / surgery', 'Bleeding into joints / muscles', 'Bleeding from injection sites'],
        redFlags: ['Pinpoint spots (petechiae)', 'Bleeding into joints / muscles', 'Bleeding from injection sites'] },
      { id: 'hm_family_bleed', label: 'Family history of bleeding (male relatives: haemophilia)', type: 'select', options: YNU },
      { id: 'hm_b_symptoms', label: 'Fever, drenching night sweats, weight loss, itch, bone pain, recurrent infections', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'hm_transfusions', label: 'Transfusions', type: 'select', options: ['Never', '1–2 in life', 'Several / regular', 'Reaction to a transfusion before', 'Unknown'] },
    ],
  },
  sickle_hx: {
    id: 'sickle_hx',
    title: 'Sickle cell disease — crisis history',
    questions: [
      { id: 'sk_genotype', label: 'Haemoglobin genotype', type: 'select', options: ['HbSS', 'HbSC', 'HbS β-thalassaemia', 'HbAS (trait — not disease)', 'HbAA', 'Not known'] },
      { id: 'sk_crisis_type', label: 'This episode', type: 'multiselect',
        options: ['Bone / joint pain (vaso-occlusive)', 'Chest pain / cough / breathless', 'Abdominal pain', 'Left upper abdominal swelling (spleen)', 'Sudden weakness / speech / fits', 'Painful prolonged erection', 'Sudden severe pallor / tiredness', 'Fever', 'Yellow eyes deeper than usual', 'Leg ulcer', 'Hip pain on walking'],
        redFlags: ['Chest pain / cough / breathless', 'Left upper abdominal swelling (spleen)', 'Sudden weakness / speech / fits', 'Painful prolonged erection', 'Sudden severe pallor / tiredness'] },
      { id: 'sk_steady_hb', label: 'Steady-state haemoglobin', type: 'select', options: ['Not known', 'Under 6 g/dL', '6–8 g/dL', '8–10 g/dL', 'Over 10 g/dL'] },
      { id: 'sk_frequency', label: 'Painful crises needing hospital in the last year', type: 'select', options: ['None', '1–2', '3 or more', 'Unknown'] },
      { id: 'sk_complications', label: 'Previous complications', type: 'multiselect', options: ['None', 'Acute chest syndrome', 'Stroke / abnormal TCD', 'Splenic sequestration', 'Avascular necrosis', 'Leg ulcers', 'Priapism', 'Kidney disease', 'Gallstones', 'Pulmonary hypertension', 'Osteomyelitis'] },
      { id: 'sk_treatment', label: 'Regular treatment', type: 'multiselect', options: ['Folic acid', 'Hydroxyurea', 'Penicillin prophylaxis', 'Antimalarial prophylaxis (proguanil)', 'Regular transfusion', 'None'] },
      { id: 'sk_analgesia', label: 'Pain relief taken at home for this episode', type: 'select', options: ['None', 'Paracetamol / ibuprofen', 'Tramadol / codeine', 'Injection elsewhere (pentazocine / pethidine / morphine)', 'Unknown'] },
    ],
  },

  // ── HIV and TB ────────────────────────────────────────────────────────────
  hiv_tb_hx: {
    id: 'hiv_tb_hx',
    title: 'HIV and TB — status, treatment and opportunistic infection',
    questions: [
      { id: 'hv_status', label: 'HIV status', type: 'select', options: ['Never tested', 'Tested negative (date in notes)', 'Positive — on ART', 'Positive — not on ART / defaulted', 'Declined test', 'Unknown'], redFlags: ['Positive — not on ART / defaulted'] },
      { id: 'hv_art', label: 'ART regimen', type: 'select', options: ['Not applicable', 'TLD (tenofovir–lamivudine–dolutegravir)', 'TLE (efavirenz-based)', 'Second line (protease inhibitor)', 'Other / unknown'] },
      { id: 'hv_adherence', label: 'ART adherence', type: 'select', options: ['Not applicable', 'Good (misses under 1 dose a month)', 'Misses doses most weeks', 'Stopped', 'Unknown'] },
      { id: 'hv_vl', label: 'Last viral load', type: 'select', options: ['Not applicable / never done', 'Suppressed (under 50 / undetectable)', 'Low-level (50–1000)', 'Unsuppressed (over 1000)', 'Unknown'], redFlags: ['Unsuppressed (over 1000)'] },
      { id: 'hv_cd4', label: 'Last CD4 count', type: 'select', options: ['Not done / unknown', 'Over 350', '200–350', '100–199', 'Under 100'], redFlags: ['Under 100'] },
      { id: 'hv_prophylaxis', label: 'Prophylaxis', type: 'multiselect', options: ['None', 'Cotrimoxazole', 'Isoniazid / 3HP (TB preventive therapy)', 'Fluconazole'] },
      { id: 'hv_oi_symptoms', label: 'Opportunistic-infection symptoms', type: 'multiselect',
        options: ['None', 'Headache with fever / confusion (cryptococcus, TB, toxoplasma)', 'Dry cough, breathless on exertion, falling SpO₂ on walking (PCP)', 'Pain on swallowing (oesophageal candida)', 'Chronic diarrhoea', 'Visual loss (CMV)', 'Skin / mouth purple lesions (Kaposi)', 'Weight loss over 10%'],
        redFlags: ['Headache with fever / confusion (cryptococcus, TB, toxoplasma)', 'Dry cough, breathless on exertion, falling SpO₂ on walking (PCP)', 'Visual loss (CMV)'] },
      { id: 'hv_tb_treatment', label: 'TB treatment now', type: 'select', options: ['Not on TB treatment', 'Intensive phase (2RHZE)', 'Continuation phase (4RH)', 'Drug-resistant TB regimen', 'Unknown'] },
      { id: 'hv_started_recently', label: 'Started ART in the last 3 months and now worse (IRIS?)', type: 'select', options: ['Not applicable', 'No', 'Yes'], redFlags: ['Yes'] },
    ],
  },

  // ── Rheumatology ──────────────────────────────────────────────────────────
  rheum_hx: {
    id: 'rheum_hx',
    title: 'Rheumatology — inflammatory joint and connective-tissue disease',
    questions: [
      { id: 'rh_pattern', label: 'Joint pattern', type: 'select', options: ['One joint', '2–4 joints (oligo)', '5 or more joints (poly)', 'Back / buttocks (axial)', 'Migratory (moves joint to joint)', 'Unknown'] },
      { id: 'rh_distribution', label: 'Which joints', type: 'multiselect', options: ['Small joints of the hands (MCP / PIP)', 'Wrists', 'Feet (MTP)', 'Big toe', 'Knees', 'Ankles', 'Shoulders / hips', 'Distal finger joints (DIP)', 'Spine / sacroiliac', 'Symmetrical'] },
      { id: 'rh_stiffness', label: 'Morning stiffness', type: 'select', options: ['None', 'Under 30 minutes', '30–60 minutes', 'Over 1 hour', 'Unknown'] },
      { id: 'rh_duration', label: 'Joint symptoms for', type: 'select', options: ['Under 6 weeks', '6 weeks–3 months', 'Over 3 months', 'Unknown'] },
      { id: 'rh_inflammatory_back', label: 'Back pain under 45, better with exercise not rest, wakes in the second half of the night', type: 'select', options: YNU },
      { id: 'rh_extra', label: 'Features beyond the joints', type: 'multiselect',
        options: ['None', 'Rash on the face in the sun', 'Mouth ulcers', 'Hair loss', 'Fingers white / blue in the cold (Raynaud)', 'Dry eyes / mouth', 'Psoriasis', 'Red painful eye', 'Diarrhoea / urethritis in the month before', 'Frothy urine / leg swelling', 'Chest pain on breathing', 'Miscarriages / clots', 'Tight skin', 'Muscle weakness'] },
      { id: 'rh_gout_trigger', label: 'Gout clues', type: 'multiselect', options: ['None', 'Previous attacks in the big toe', 'Alcohol / red meat / sugary drinks', 'Diuretic', 'Kidney disease', 'Tophi (chalky lumps)'] },
      { id: 'rh_dmards', label: 'Treatment so far', type: 'multiselect', options: ['None', 'NSAIDs', 'Steroids', 'Methotrexate', 'Hydroxychloroquine', 'Sulfasalazine', 'Allopurinol / febuxostat', 'Colchicine', 'Biologic', 'Herbal'] },
    ],
  },

  // ── Poisoning, bites, tetanus, anaphylaxis ────────────────────────────────
  tox_hx: {
    id: 'tox_hx',
    title: 'Poisoning / overdose',
    questions: [
      { id: 'tox_agent', label: 'What was taken', type: 'multiselect',
        options: ['Organophosphate / carbamate insecticide ("Sniper", DDVP, Otapiapia)', 'Paracetamol', 'Tramadol / codeine / opioid', 'Benzodiazepine / sleeping tablets', 'Antidepressant (amitriptyline)', 'Alcohol', 'Methanol / local gin (ogogoro) — blurred vision', 'Kerosene / petrol', 'Caustic (soda, acid)', 'Herbal / native preparation', 'Rat poison (anticoagulant)', 'Iron / antimalarial overdose', 'Unknown'],
        redFlags: ['Organophosphate / carbamate insecticide ("Sniper", DDVP, Otapiapia)', 'Methanol / local gin (ogogoro) — blurred vision'] },
      { id: 'tox_time', label: 'Time since ingestion', type: 'select', options: ['Under 1 hour', '1–4 hours', '4–8 hours', '8–24 hours', 'Over 24 hours', 'Staggered over hours', 'Unknown'] },
      { id: 'tox_amount', label: 'Amount (tablets × strength, or volume)', type: 'text' },
      { id: 'tox_intent', label: 'Intent', type: 'select', options: ['Accidental', 'Deliberate self-harm', 'Recreational', 'Therapeutic error', 'Unknown'], redFlags: ['Deliberate self-harm'] },
      { id: 'tox_features', label: 'Features since', type: 'multiselect',
        options: ['None', 'Salivation, sweating, vomiting, diarrhoea, small pupils (cholinergic)', 'Drowsy, slow breathing, pinpoint pupils (opioid)', 'Agitation, fast heart, dilated pupils, hot (anticholinergic / sympathomimetic)', 'Fits', 'Cough / breathless after kerosene', 'Burns in the mouth / drooling', 'Bleeding', 'Visual blurring'],
        redFlags: ['Salivation, sweating, vomiting, diarrhoea, small pupils (cholinergic)', 'Drowsy, slow breathing, pinpoint pupils (opioid)', 'Fits', 'Burns in the mouth / drooling', 'Bleeding', 'Visual blurring'] },
      { id: 'tox_container', label: 'Container / tablets brought', type: 'select', options: YNU },
      { id: 'tox_previous', label: 'Previous self-harm / current suicidal thoughts', type: 'select', options: YNU, redFlags: ['Yes'] },
    ],
  },
  rabies_hx: {
    id: 'rabies_hx',
    title: 'Animal bite — rabies exposure (WHO 2018)',
    questions: [
      { id: 'rb_animal', label: 'Animal', type: 'select', options: ['Dog', 'Cat', 'Monkey', 'Bat', 'Other wild animal', 'Livestock', 'Human', 'Unknown'] },
      { id: 'rb_category', label: 'WHO exposure category', type: 'select', options: ['I — touched / fed, intact skin', 'II — nibbled, minor scratch, no bleeding', 'III — bite or scratch through skin, lick on broken skin or mucosa, any bat contact'], redFlags: ['III — bite or scratch through skin, lick on broken skin or mucosa, any bat contact'] },
      { id: 'rb_animal_status', label: 'Animal now', type: 'select', options: ['Vaccinated, healthy, can be observed 10 days', 'Unvaccinated / stray / unknown', 'Sick, died or killed', 'Escaped / not traceable'], redFlags: ['Sick, died or killed'] },
      { id: 'rb_site', label: 'Bite site', type: 'select', options: ['Head / face / neck', 'Hands / fingers', 'Trunk', 'Legs', 'Several'] },
      { id: 'rb_previous_vaccine', label: 'Previous rabies vaccination', type: 'select', options: ['Never', 'Full pre- or post-exposure course before', 'Incomplete', 'Unknown'] },
      { id: 'rb_symptoms', label: 'Symptoms now', type: 'multiselect', options: ['None', 'Tingling / pain at the healed bite', 'Fever, anxiety, agitation', 'Fear of water / spasms on swallowing', 'Spasms with a draught of air', 'Weakness spreading up'],
        redFlags: ['Tingling / pain at the healed bite', 'Fear of water / spasms on swallowing', 'Spasms with a draught of air', 'Weakness spreading up'] },
    ],
  },
  snake_systemic_hx: {
    id: 'snake_systemic_hx',
    title: 'Snakebite — systemic envenoming (WHO 2016)',
    questions: [
      { id: 'sb_time', label: 'Time since the bite', type: 'select', options: ['Under 1 hour', '1–6 hours', '6–24 hours', 'Over 24 hours', 'Unknown'] },
      { id: 'sb_snake', label: 'Snake', type: 'select', options: ['Carpet / saw-scaled viper (Echis)', 'Puff adder', 'Cobra / spitting cobra', 'Mamba', 'Not seen / unknown', 'Brought (dead) for identification'] },
      { id: 'sb_bleeding', label: 'Bleeding (gums, bite site, old wounds, urine, vomit)', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sb_neuro', label: 'Neurotoxic features', type: 'multiselect', options: ['None', 'Drooping eyelids', 'Double vision', 'Difficulty swallowing / speaking', 'Breathless / weak neck', 'Drowsy'],
        redFlags: ['Drooping eyelids', 'Double vision', 'Difficulty swallowing / speaking', 'Breathless / weak neck'] },
      { id: 'sb_local_spread', label: 'Swelling spreading', type: 'select', options: ['None', 'Local only', 'Beyond the wrist / ankle', 'Over half the limb', 'Whole limb / trunk'], redFlags: ['Over half the limb', 'Whole limb / trunk'] },
      { id: 'sb_spit_eye', label: 'Venom spat into the eyes', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'sb_first_aid', label: 'First aid / treatment before arrival', type: 'multiselect', options: ['None', 'Immobilised', 'Tourniquet', 'Incisions / suction / black stone', 'Herbal', 'Antivenom elsewhere'] },
      { id: 'sb_20wbct', label: '20-minute whole-blood clotting test', type: 'select', options: ['Not done', 'Clotted (normal)', 'Not clotted (coagulopathy)'], redFlags: ['Not clotted (coagulopathy)'] },
    ],
  },
  tetanus_hx: {
    id: 'tetanus_hx',
    title: 'Tetanus',
    questions: [
      { id: 'tet_trismus', label: 'Jaw stiffness / cannot open the mouth', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'tet_spasms', label: 'Painful spasms (neck, back arching, abdomen) set off by touch or noise', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'tet_swallow', label: 'Difficulty swallowing / breathing in spasms', type: 'select', options: YNU, redFlags: ['Yes'] },
      { id: 'tet_portal', label: 'Possible entry wound', type: 'select', options: ['Puncture / nail / thorn', 'Chronic ulcer / wound', 'Burn', 'Injection / scarification', 'Ear infection / dental', 'Postpartum / post-abortion', 'Umbilical (neonate)', 'None found'] },
      { id: 'tet_incubation', label: 'Wound to first symptom', type: 'select', options: ['Under 7 days', '7–14 days', 'Over 14 days', 'Unknown'] },
      { id: 'tet_onset_period', label: 'First symptom to first spasm', type: 'select', options: ['Under 48 hours', '48 hours or more', 'No spasms yet', 'Unknown'], redFlags: ['Under 48 hours'] },
      { id: 'tet_vaccine', label: 'Tetanus vaccination', type: 'select', options: ['Full course + booster within 10 years', 'Incomplete / over 10 years', 'Never / unknown'] },
    ],
  },
  anaphylaxis_hx: {
    id: 'anaphylaxis_hx',
    title: 'Allergic reaction / anaphylaxis (Resuscitation Council UK 2021)',
    questions: [
      { id: 'an_trigger', label: 'Suspected trigger', type: 'select', options: ['Antibiotic (penicillin, ceftriaxone)', 'NSAID / aspirin', 'Anaesthetic / muscle relaxant', 'IV iron / contrast', 'Antivenom / serum', 'Food (groundnut, seafood)', 'Insect sting', 'Latex', 'Unknown'] },
      { id: 'an_onset', label: 'Minutes from exposure to symptoms', type: 'select', options: ['Under 5', '5–30', '30–120', 'Over 2 hours', 'Unknown'] },
      { id: 'an_features', label: 'Features', type: 'multiselect',
        options: ['Itchy rash / hives', 'Lip / tongue / throat swelling', 'Hoarse voice / stridor', 'Wheeze / breathless', 'Faint / collapse / low BP', 'Vomiting / abdominal cramps'],
        redFlags: ['Lip / tongue / throat swelling', 'Hoarse voice / stridor', 'Wheeze / breathless', 'Faint / collapse / low BP'] },
      { id: 'an_adrenaline', label: 'Adrenaline already given', type: 'select', options: ['None', 'IM once', 'IM twice or more', 'IV infusion', 'Unknown'] },
      { id: 'an_previous', label: 'Previous reaction to the same thing / known allergy', type: 'select', options: YNU },
      { id: 'an_asthma_bb', label: 'Asthma, beta-blocker or ACE inhibitor (worse reactions)', type: 'select', options: YNU },
    ],
  },

  // ── Medical review before surgery ─────────────────────────────────────────
  periop_med_hx: {
    id: 'periop_med_hx',
    title: 'Medical review before surgery',
    questions: [
      { id: 'pm_operation_risk', label: 'Planned operation (surgical risk)', type: 'select',
        options: ['Low risk (superficial, breast, minor plastic, eye, dental)', 'Intermediate (intraperitoneal, orthopaedic, head and neck, most reconstructive)', 'High (major vascular, major abdominal / oesophageal, long free-flap surgery)', 'Not yet decided'] },
      { id: 'pm_urgency', label: 'Urgency', type: 'select', options: ['Elective', 'Expedited (days–weeks)', 'Urgent (hours–days)', 'Emergency'] },
      { id: 'pm_mets', label: 'Can climb 2 flights of stairs or walk uphill without stopping (4 METs)', type: 'select', options: ['Yes', 'No', 'Cannot assess (pain / immobility)'], redFlags: ['No'] },
      { id: 'pm_cardiac_active', label: 'Active cardiac condition', type: 'multiselect',
        options: ['None', 'Chest pain at rest / recent MI (under 60 days)', 'Decompensated heart failure', 'Fast / slow / irregular rhythm untreated', 'Severe aortic stenosis (exertional syncope / angina)', 'Coronary stent in the last 12 months'],
        redFlags: ['Chest pain at rest / recent MI (under 60 days)', 'Decompensated heart failure', 'Fast / slow / irregular rhythm untreated', 'Severe aortic stenosis (exertional syncope / angina)', 'Coronary stent in the last 12 months'] },
      { id: 'pm_rcri', label: 'Revised Cardiac Risk Index items', type: 'multiselect',
        options: ['High-risk surgery', 'Ischaemic heart disease', 'Heart failure', 'Stroke / TIA', 'Diabetes on insulin', 'Creatinine over 177 µmol/L (2 mg/dL)'] },
      { id: 'pm_osa', label: 'Snores loudly, stops breathing at night, sleepy by day (OSA)', type: 'select', options: YNU },
      { id: 'pm_anticoag_reason', label: 'Anticoagulant / antiplatelet and why', type: 'multiselect',
        options: ['None', 'Warfarin — AF', 'Warfarin — mechanical heart valve', 'Warfarin — VTE', 'DOAC (rivaroxaban / apixaban / dabigatran)', 'Aspirin — secondary prevention', 'Clopidogrel / ticagrelor (stent)', 'Aspirin — no clear indication'],
        redFlags: ['Warfarin — mechanical heart valve', 'Clopidogrel / ticagrelor (stent)'] },
      { id: 'pm_last_dose', label: 'Last dose of anticoagulant / antiplatelet', type: 'select', options: ['Not applicable', 'Today', 'Yesterday', '2–3 days ago', '4–7 days ago', 'Over 7 days ago', 'Unknown'] },
      { id: 'pm_steroids', label: 'Steroids (prednisolone 5 mg or more a day) in the last 3 months', type: 'select', options: YNU },
      { id: 'pm_meds_to_adjust', label: 'Medicines to adjust', type: 'multiselect',
        options: ['None', 'Metformin', 'Sulfonylurea', 'SGLT2 inhibitor (stop 3 days before)', 'Insulin', 'ACE inhibitor / ARB', 'Diuretic', 'Antiepileptic (do not miss doses)', 'Antiretrovirals (do not miss doses)', 'Levothyroxine / antithyroid', 'Oral contraceptive / HRT', 'Herbal medicines', 'MAOI / lithium'] },
      { id: 'pm_previous_anaes', label: 'Previous anaesthetic problems', type: 'select', options: ['None', 'Difficult airway', 'Severe nausea and vomiting', 'Malignant hyperthermia (self / family)', 'Suxamethonium apnoea', 'Unknown'], redFlags: ['Difficult airway', 'Malignant hyperthermia (self / family)', 'Suxamethonium apnoea'] },
    ],
  },
};
