/**
 * Condition templates for dermatology, psychiatry, ENT, ophthalmology,
 * urology and oncology (specialty audit batch 4b, 30 Nov 2026): leprosy,
 * immediate suicide risk, depression, epistaxis, sore throat, chemical eye
 * injury, LUTS / benign prostatic enlargement, renal colic and cancer care
 * (staging, performance status, tumour board, oncological emergencies).
 *
 * Mental-health lines are clinician-facing: the patient copy never carries
 * them (procedureReview/pdf PATIENT_COPY_EXCLUDE), and their locale entries
 * use neutral words. Doses are adult doses from the cited guidance; children
 * by weight in the dosing engine. CHECK marks owner decisions.
 */
import type { ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exSel, followUp, FU, fuAsk, fuCheck, fuMeasure, fuScore, inv, med, monitor, numQ, P, problem, proc, refer, sel, YNU } from './kit';

const L = P.conditions;

// ── 1. Leprosy ───────────────────────────────────────────────────────────
export const LEPROSY_CARE: ConditionTemplate = {
  id: 'leprosy_care', label: 'Leprosy — multidrug therapy and disability prevention (WHO 2018)', group: 'Dermatology', prefix: 'lep_',
  synonyms: ['leprosy', 'Hansen disease', 'MDT leprosy', 'lepra reaction'],
  complaintIds: ['numb_patch'],
  history: { id: 'cond_leprosy_care', title: 'Leprosy — reaction', questions: [sel('lep_reaction', 'Reaction', ['None', 'Type 1 (red swollen patches, new nerve pain / weakness)', 'Type 2 / ENL (painful nodules, fever)'])] },
  exam: { id: 'cond_leprosy_care_exam', title: 'Leprosy — disability grade (WHO)', questions: [exSel('lep_ex_grade', 'Worst disability grade (eyes, hands, feet)', ['0 — no disability', '1 — loss of sensation', '2 — visible deformity or damage'], { redFlags: ['2 — visible deformity or damage'] })] },
  classification: { name: 'WHO: paucibacillary (1–5 lesions, smear negative) / multibacillary (6 or more or smear positive); disability grade 0–2', source: 'WHO Guidelines for the diagnosis, treatment and prevention of leprosy (2018).' },
  sources: ['WHO. Guidelines for the diagnosis, treatment and prevention of leprosy (2018).', 'Nigeria National Tuberculosis, Leprosy and Buruli Ulcer Control Programme guidance.'],
  hardRules: () => ['Leprosy multidrug therapy comes free from the national programme: notify and register; never treat with dapsone alone.'],
  plan: c => {
    const mb = c.is('dex_leprosy_count', '6 or more (multibacillary)') || c.is('dex_leprosy', 'Skin smear positive');
    const reaction = c.is('lep_reaction', 'Type 1 (red swollen patches, new nerve pain / weakness)', 'Type 2 / ENL (painful nodules, fever)');
    const out: TemplateLine[] = [
      problem('lep', `Leprosy — ${mb ? 'multibacillary' : 'paucibacillary'}${reaction ? ' with a reaction' : ''}`, { patient: L.leprosy_care.name, urgency: reaction ? 'urgent' : 'soon' }),
      med('lep_mdt', { drug: 'Rifampicin + Clofazimine + Dapsone (WHO MDT blister pack)', dose: 'adult: rifampicin 600 mg and clofazimine 300 mg once a month supervised; clofazimine 50 mg and dapsone 100 mg daily', route: 'oral', frequency: 'monthly supervised + daily', duration: mb ? '12 months (multibacillary)' : '6 months (paucibacillary)', cautions: ['Child blister packs by age / weight.', 'Clofazimine darkens the skin (fades after treatment); rifampicin colours urine red and reduces contraceptive pill effect.', 'Check G6PD / Hb with dapsone (haemolysis).'] }, { why: 'WHO 2018 MDT for all forms', patient: L.leprosy_care.options.mdt }),
      refer('lep_programme', 'Notify and register with the State TB / Leprosy programme; contact screening and single-dose rifampicin prophylaxis per programme', 'WHO 2018'),
      proc('lep_poid', 'Prevention of disability: daily self-care of anaesthetic hands and feet (soak, oil, inspect), protective footwear, eye protection if lagophthalmos; physiotherapy', 'WHO 2018'),
    ];
    if (reaction) out.push(med('lep_pred', { drug: 'Prednisolone', dose: '40 mg (0.5–1 mg/kg)', route: 'oral', frequency: 'once daily, tapering', duration: 'about 12–20 weeks per programme protocol', cautions: ['New nerve function loss within 6 months is an emergency for steroids.', 'Exclude strongyloides / TB before long steroid courses.'] }, { why: 'Leprosy reaction / neuritis (WHO)', urgency: 'urgent' }));
    if (c.is('lep_ex_grade', '2 — visible deformity or damage')) out.push(refer('lep_reconstruct', 'Reconstructive surgery (tendon transfer for claw hand / foot drop, eyelid surgery) once disease and reactions are quiet — this practice', 'WHO 2018'));
    out.push(...counselAll('lep', L.leprosy_care.counselling));
    out.push(followUp('lep_monthly', 'Monthly', 'Supervised MDT dose, nerve function (sensation, strength), reactions, wounds', 28));
    return out;
  },
  anticipatedComplications: [
    comp('lepra_reaction', 'Leprosy reaction / neuritis', 'urgent', 'during and up to years after MDT', ['New pain or tenderness of a nerve', 'New weakness or numbness', 'Red swollen patches or painful nodules'], 'Prednisolone per programme; rest the limb; urgent review'),
    comp('neuropathic_ulcer', 'Neuropathic ulcer / injury', 'routine', 'any time', ['Painless wound on the hand or sole', 'Burns'], 'Offload, wound care, footwear; daily self-inspection'),
  ],
  followUp: { items: [fuCheck('nerve_function', 'Nerve function (sensation and strength) compared with last visit', ['Stable', 'Worse']), fuCheck('mdt_doses', 'MDT monthly doses taken', ['Up to date', 'Missed']), fuAsk('lepra_reaction_now', 'Reaction symptoms', ['None', 'Present'])], reviewIntervalDays: 28, dischargeCriteria: ['MDT completed; no reaction; self-care established'] },
};

// ── 2. Immediate suicide risk ────────────────────────────────────────────
export const SUICIDE_SAFETY: ConditionTemplate = {
  id: 'suicide_safety', label: 'Self-harm or suicidal thoughts — safety, assessment and follow-up (NICE NG225)', group: 'Psychiatry', prefix: 'ssf_',
  synonyms: ['suicide risk', 'suicidal ideation', 'self-harm', 'overdose', 'safety plan'],
  complaintIds: ['self_harm'],
  suggestFor: ['depressed_mood', 'low_mood', 'postnatal_mood', 'strange_behaviour', 'poisoning'],
  history: { id: 'cond_suicide_safety', title: 'Safety plan', questions: [sel('ssf_plan_agreed', 'Safety plan agreed with the patient (and family)', YNU), sel('ssf_means_removed', 'Means at home removed / locked away (insecticide, tablets)', YNU)] },
  exam: { id: 'cond_suicide_safety_exam', title: 'Observation', questions: [exSel('ssf_ex_obs', 'Observation level', ['General', 'Intermittent (every 15 minutes)', 'Constant (within arm\'s reach)'])] },
  sources: ['NICE NG225. Self-harm: assessment, management and preventing recurrence (2022).', 'WHO mhGAP Intervention Guide 2.0 (2016): self-harm / suicide module.', 'Nigeria National Mental Health Act 2021.'],
  hardRules: () => ['Do not use a risk score or scale to decide care or discharge (NICE NG225); assess needs and agree a safety plan.', 'Treat the physical injury or poisoning first, then psychosocial assessment before discharge.'],
  plan: c => {
    const high = c.is('sr_thoughts', 'Intends to act on them') || c.is('sr_plan', 'Specific plan (method, time or place)', 'Preparations made / goodbye messages') || c.is('ms_risk', 'High — constant observation needed');
    const out: TemplateLine[] = [
      problem('ssf', `Suicidal thoughts / self-harm${high ? ' — HIGH immediate risk (clinical judgement)' : ''}`, { urgency: high ? 'urgent' : 'soon' }),
      monitor('ssf_obs', high ? 'Constant observation by a trained person; safe room, remove ligature points, sharps and medicines; search belongings with consent' : 'Observation per assessment; remove means from the bedside', { urgency: high ? 'urgent' : 'soon' }),
      refer('ssf_psych', 'Psychiatry / mental health assessment today (needs, triggers, mental illness, substance use, safeguarding of dependants)', 'NICE NG225', { urgency: high ? 'urgent' : 'soon' }),
      proc('ssf_safety_plan', 'Joint safety plan: warning signs, coping steps, people and places for support, emergency contacts, means restriction at home (lock away insecticide, tablets); involve family with consent', 'NICE NG225'),
      followUp('ssf_48h', 'Within 48 hours of discharge', 'Mental health follow-up: mood, safety plan, treatment', 2),
    ];
    if (c.is('sr_dependants', 'Yes')) out.push(refer('ssf_children', 'Children or dependants at risk: senior review and the child-protection procedure', 'NICE NG225', { urgency: 'urgent' }));
    out.push(...counselAll('ssf', L.suicide_safety.counselling));
    return out;
  },
  anticipatedComplications: [comp('repeat_self_harm', 'Repeat self-harm / suicide attempt', 'emergency', 'highest in the weeks after discharge', ['Hopelessness, withdrawal', 'Missed follow-up', 'New access to means'], 'Urgent mental health review; involve family; re-check the safety plan')],
  followUp: { items: [fuCheck('safety_plan', 'Safety plan in place and used', ['Yes', 'Partly', 'No']), fuCheck('suicidal_thoughts_now', 'Suicidal thoughts now', ['None', 'Passive', 'Active'])], reviewIntervalDays: 2, dischargeCriteria: ['Mental health team engaged; safety plan agreed; physical treatment complete'] },
};

// ── 3. Depression ────────────────────────────────────────────────────────
export const DEPRESSION_CARE: ConditionTemplate = {
  id: 'depression_care', label: 'Depression (PHQ-9, NICE NG222, WHO mhGAP)', group: 'Psychiatry', prefix: 'dpc_',
  synonyms: ['depression', 'depressive episode', 'low mood', 'PHQ-9'],
  complaintIds: ['depressed_mood'],
  suggestFor: ['low_mood', 'postnatal_mood'],
  history: { id: 'cond_depression_care', title: 'Depression — treatment so far', questions: [sel('dpc_antidepressant', 'Antidepressant', ['None', 'SSRI (sertraline / fluoxetine)', 'Amitriptyline', 'Other']), sel('dpc_bipolar', 'Past mania / hypomania', YNU)] },
  exam: { id: 'cond_depression_care_exam', title: 'Depression — severity', questions: [exSel('dpc_ex_severity', 'Severity (NICE NG222)', ['Less severe (PHQ-9 under 16)', 'More severe (PHQ-9 16 or more)', 'With psychotic features'])] },
  classification: { name: 'PHQ-9: 5 mild, 10 moderate, 15 moderately severe, 20 severe; NICE NG222 less severe (under 16) / more severe', source: 'Kroenke K et al. J Gen Intern Med 2001;16:606-613; NICE NG222 (2022).' },
  sources: ['NICE NG222. Depression in adults: treatment and management (2022).', 'WHO mhGAP Intervention Guide 2.0 (2016).', 'Chibanda D et al. Friendship Bench trial. JAMA 2016;316:2618-2626.'],
  hardRules: () => ['Ask about suicidal thoughts at every contact; a plan or intent changes the plan (Suicide safety template).', 'Before an antidepressant, ask about past mania (bipolar disorder) and pregnancy.'],
  plan: c => {
    const phq = c.num('ps_phq9');
    const severe = (phq != null && phq >= 16) || c.is('dpc_ex_severity', 'More severe (PHQ-9 16 or more)', 'With psychotic features');
    const bipolar = c.is('dpc_bipolar', 'Yes');
    const out: TemplateLine[] = [
      problem('dpc', `Depression${phq != null ? ` (PHQ-9 ${phq})` : ''} — ${severe ? 'more severe' : 'less severe'}`, { urgency: severe ? 'soon' : 'routine' }),
      inv('dpc_bloods', 'TFT, FBC, glucose; HIV test where indicated; review medicines (efavirenz, steroids, isotretinoin, beta-blockers)', 'Physical causes', { testId: 'thyroid' }),
      proc('dpc_psych', severe ? 'Psychological therapy (CBT / interpersonal) with medication' : 'Guided self-help, problem-solving or group CBT / interpersonal therapy (lay-health-worker delivered where available); activity scheduling and exercise', 'NICE NG222; WHO mhGAP'),
    ];
    if (severe && !bipolar) out.push(med('dpc_sertraline', { drug: 'Sertraline', dose: '50 mg', route: 'oral', frequency: 'once daily', duration: 'at least 6 months after recovery', cautions: ['Review at 2 weeks (1 week if under 25 — risk of agitation / suicidal thoughts early).', 'Under 18: only with psychiatry (fluoxetine first).', 'Bleeding risk with NSAIDs / anticoagulants; hyponatraemia in older people.'] }, { why: 'More severe depression (NICE NG222)' }));
    if (bipolar || c.is('dpc_ex_severity', 'With psychotic features')) out.push(refer('dpc_psychiatry', 'Psychiatry: bipolar depression or psychotic features need specialist treatment', 'NICE NG222', { urgency: 'soon' }));
    out.push(...counselAll('dpc', L.depression_care.counselling));
    out.push(followUp('dpc_review', 'In 2 weeks', 'PHQ-9, side effects, suicidal thoughts, adherence', 14));
    return out;
  },
  anticipatedComplications: [comp('suicidality_early_ssri', 'Agitation or suicidal thoughts early in treatment', 'urgent', 'first 2–4 weeks of an antidepressant', ['Restlessness, insomnia', 'New suicidal thoughts'], 'Review urgently; Suicide safety template'), comp('serotonin_syndrome', 'Serotonin syndrome', 'emergency', 'after starting / combining serotonergic drugs (tramadol)', ['Agitation, tremor, clonus, fever, sweating'], 'Stop the drugs; supportive care; admit')],
  followUp: { items: [fuScore('phq9', 'PHQ-9', '/27'), fuCheck('suicidal_thoughts_now', 'Suicidal thoughts now', ['None', 'Passive', 'Active'])], reviewIntervalDays: 14, dischargeCriteria: ['PHQ-9 under 5 for 6 months, plan to continue or taper treatment agreed'] },
};

// ── 4. Epistaxis ─────────────────────────────────────────────────────────
export const EPISTAXIS_CARE: ConditionTemplate = {
  id: 'epistaxis_care', label: 'Epistaxis — first aid, cautery, packing (ENT UK)', group: 'ENT', prefix: 'epx_',
  synonyms: ['epistaxis', 'nosebleed', 'nasal packing', 'silver nitrate cautery'],
  complaintIds: ['nosebleed'],
  history: { id: 'cond_epistaxis_care', title: 'Epistaxis — first aid', questions: [sel('epx_pressure', 'Firm pressure on the soft nose for 10–15 minutes done properly', YNU)] },
  exam: { id: 'cond_epistaxis_care_exam', title: 'Epistaxis — control', questions: [exSel('epx_ex_control', 'Control', ['Stopped with pressure', 'Stopped after cautery', 'Anterior pack needed', 'Still bleeding with a pack (posterior?)'], { redFlags: ['Still bleeding with a pack (posterior?)'] })] },
  sources: ['ENT UK. Epistaxis 2016: national audit and consensus management (2017).', 'NICE CKS. Epistaxis (nosebleeds) (2024).'],
  hardRules: () => ['Unilateral recurrent bleeding with nasal blockage in an adolescent boy: do not biopsy — image for angiofibroma.'],
  plan: c => {
    const posterior = c.is('epx_ex_control', 'Still bleeding with a pack (posterior?)') || c.is('et_epistaxis', 'Both sides / running down the throat (posterior?)');
    const out: TemplateLine[] = [
      problem('epx', `Epistaxis${posterior ? ' — posterior / uncontrolled' : ''}`, { patient: L.epistaxis_care.name, urgency: posterior ? 'urgent' : 'soon' }),
      proc('epx_first_aid', 'Sit forward, mouth open; firm pressure on the soft part of the nose for 10–15 minutes without releasing; ice to the mouth', 'ENT UK', { patient: L.epistaxis_care.options.first_aid }),
      proc('epx_cautery', 'Visible anterior point: topical anaesthetic / vasoconstrictor, then silver nitrate cautery (one side of the septum); antiseptic cream (Naseptin — not in peanut allergy) for 2 weeks', 'ENT UK'),
      monitor('epx_bp', 'Pulse, BP; FBC / clotting / INR if heavy, recurrent or anticoagulated'),
    ];
    if (posterior) out.push(refer('epx_ent', 'Anterior pack both sides; posterior pack or Foley balloon if still bleeding; admit; urgent ENT (sphenopalatine artery ligation / embolisation)', 'ENT UK', { urgency: 'urgent' }));
    out.push(...counselAll('epx', L.epistaxis_care.counselling));
    return out;
  },
  anticipatedComplications: [comp('rebleed_epistaxis', 'Rebleeding', 'urgent', 'first 48 hours / after pack removal', ['Fresh bleeding', 'Blood in the throat'], 'Pressure; repack; ENT'), comp('toxic_shock_pack', 'Infection / toxic shock with a nasal pack', 'emergency', 'pack in over 24–48 hours', ['Fever, rash, low BP'], 'Remove the pack; IV antibiotics')],
  followUp: { items: [fuAsk('nosebleed_recur', 'Further nosebleeds', ['None', 'Minor', 'Heavy']), fuMeasure('bp_systolic', 'Blood pressure (systolic)', 'mmHg')], reviewIntervalDays: 14, dischargeCriteria: ['No further bleeding; cause addressed'] },
};

// ── 5. Sore throat ───────────────────────────────────────────────────────
export const SORE_THROAT_CARE: ConditionTemplate = {
  id: 'sore_throat_care', label: 'Sore throat — FeverPAIN / Centor, quinsy (NICE NG84)', group: 'ENT', prefix: 'sth_',
  synonyms: ['tonsillitis', 'pharyngitis', 'sore throat', 'quinsy', 'FeverPAIN', 'Centor'],
  complaintIds: ['throat_pain'],
  history: { id: 'cond_sore_throat_care', title: 'Sore throat — allergy', questions: [sel('sth_penicillin_allergy', 'Penicillin allergy', YNU)] },
  exam: { id: 'cond_sore_throat_care_exam', title: 'Sore throat — swallowing', questions: [exSel('sth_ex_swallow', 'Swallowing', ['Normal', 'Painful but drinking', 'Cannot swallow fluids / saliva'], { redFlags: ['Cannot swallow fluids / saliva'] })] },
  classification: { name: 'FeverPAIN 0–5 (4–5: antibiotic); Centor 0–4 (3–4: antibiotic)', source: 'NICE NG84 (2018); Little P et al. BMJ 2013;347:f5806.' },
  sources: ['NICE NG84. Sore throat (acute): antimicrobial prescribing (2018).', 'WHO / Nigeria STG: rheumatic fever prevention with penicillin for streptococcal pharyngitis.'],
  hardRules: () => ['Trismus, drooling, unable to swallow saliva, stridor or a neck swelling: airway and abscess review now (quinsy / deep neck infection).'],
  plan: c => {
    const fp = c.num('etx_feverpain'), cz = c.num('etx_centor');
    const abx = (fp != null && fp >= 4) || (cz != null && cz >= 3);
    const danger = c.is('sth_ex_swallow', 'Cannot swallow fluids / saliva') || c.is('etx_throat', 'Peritonsillar bulge, uvula pushed across') || c.is('et_throat', 'Cannot open the mouth (trismus)', 'Cannot swallow saliva / drooling', 'Swelling under the jaw / floor of the mouth');
    const allergic = c.is('sth_penicillin_allergy', 'Yes') || c.facts.penicillinAllergy;
    const out: TemplateLine[] = [problem('sth', `Sore throat${fp != null ? ` (FeverPAIN ${fp})` : cz != null ? ` (Centor ${cz})` : ''}${danger ? ' — possible quinsy / deep infection' : ''}`, { patient: L.sore_throat_care.name, urgency: danger ? 'urgent' : 'routine' })];
    if (danger) out.push(refer('sth_ent', 'ENT today: aspiration / drainage of a quinsy; IV benzylpenicillin + metronidazole; airway watch', 'NICE NG84', { urgency: 'urgent' }));
    else if (abx) out.push(med('sth_pen', allergic
      ? { drug: 'Clarithromycin', dose: '250–500 mg', route: 'oral', frequency: 'twice daily', duration: '5 days', cautions: ['Penicillin allergy.'] }
      : { drug: 'Phenoxymethylpenicillin', dose: '500 mg', route: 'oral', frequency: 'four times daily (or 1 g twice daily)', duration: '5–10 days (CHECK: 10 days for rheumatic fever prevention)', cautions: ['Children by weight.'] }, { why: 'FeverPAIN 4–5 / Centor 3–4 (NICE NG84)', patient: L.sore_throat_care.options.antibiotic }));
    out.push(...counselAll('sth', L.sore_throat_care.counselling));
    return out;
  },
  anticipatedComplications: [comp('quinsy_cx', 'Quinsy / deep neck abscess', 'urgent', 'days 3–7', ['Worse one-sided pain, trismus, drooling', 'Muffled voice'], 'ENT drainage; IV antibiotics'), comp('rheumatic_fever', 'Acute rheumatic fever / glomerulonephritis', 'routine', '1–5 weeks after', ['Joint pains, breathlessness, new murmur', 'Dark urine, swelling'], 'Echo / urinalysis; penicillin prophylaxis per guideline')],
  followUp: { items: [fuAsk('throat_better', 'Throat better', ['Yes', 'Partly', 'No'])], reviewIntervalDays: 7, dischargeCriteria: ['Resolved'] },
};

// ── 6. Chemical eye injury ───────────────────────────────────────────────
export const CHEMICAL_EYE: ConditionTemplate = {
  id: 'chemical_eye_injury', label: 'Chemical eye injury — irrigate first (RCOphth)', group: 'Ophthalmology', prefix: 'cei_',
  synonyms: ['chemical eye injury', 'alkali burn eye', 'cement in the eye', 'acid in the eye', 'relaxer in the eye'],
  complaintIds: ['eye_injury'],
  history: { id: 'cond_chemical_eye_injury', title: 'Chemical eye — agent', questions: [sel('cei_agent', 'Agent', ['Alkali (cement, lime, relaxer, drain cleaner)', 'Acid (battery acid)', 'Unknown', 'Not a chemical injury'])] },
  exam: { id: 'cond_chemical_eye_injury_exam', title: 'Chemical eye — irrigation', questions: [numQ('cei_ex_litres', 'Volume irrigated so far', 'L')] },
  classification: { name: 'Roper-Hall / Dua grading of ocular chemical injury', source: 'Dua HS et al. Br J Ophthalmol 2001;85:1379-1383.' },
  sources: ['RCOphth. Ophthalmic emergencies: chemical injury guidance.', 'Dua HS et al. A new classification of ocular surface burns. Br J Ophthalmol 2001.'],
  hardRules: c => c.is('cei_agent', 'Not a chemical injury') ? [] : ['IRRIGATE FIRST — before history, acuity or referral: at least 1–2 L of saline / Ringer lactate (or clean water) after anaesthetic drops until the pH is 7–7.5 for 30 minutes.'],
  plan: c => {
    if (c.is('cei_agent', 'Not a chemical injury')) return [problem('cei', 'Eye injury (not chemical) — see the eye injury differentials')];
    const ph = c.num('eyx_ph');
    const out: TemplateLine[] = [
      problem('cei', `Chemical eye injury${c.is('cei_agent', 'Alkali (cement, lime, relaxer, drain cleaner)') ? ' (ALKALI)' : ''}${ph != null ? ` — pH ${ph}` : ''}`, { patient: L.chemical_eye_injury.name, urgency: 'urgent' }),
      proc('cei_irrigate', 'Irrigate now: topical anaesthetic, lid speculum, 1–2 L or more; check pH every 30 minutes; evert the lids and sweep the fornices for particles', 'RCOphth', { urgency: 'urgent', patient: L.chemical_eye_injury.options.irrigate }),
      med('cei_drops', { drug: 'Chloramphenicol eye ointment', dose: '1 application', route: 'topical (eye)', frequency: '4 times daily', duration: 'until reviewed', cautions: ['Plus cycloplegic for pain per ophthalmology; no patching of an alkali eye without advice.'] }, { why: 'Prevent infection of the damaged surface' }),
      refer('cei_ophth', 'Same-day ophthalmology (emergency for alkali or limbal whitening): grading, steroid / ascorbate / doxycycline, amniotic membrane', 'RCOphth', { urgency: 'urgent' }),
    ];
    out.push(...counselAll('cei', L.chemical_eye_injury.counselling));
    return out;
  },
  anticipatedComplications: [comp('symblepharon', 'Scarring / limbal stem cell failure', 'urgent', 'weeks', ['Lids sticking to the eye', 'Persistent epithelial defect, vessels on the cornea'], 'Ophthalmology; glass-rodding; surgery later'), comp('raised_iop_chemical', 'Raised eye pressure', 'urgent', 'days', ['Pain, haze, haloes'], 'IOP check; pressure-lowering drops')],
  followUp: { items: [fuMeasure('visual_acuity', 'Visual acuity (better eye / injured eye)'), fuCheck('epithelial_defect', 'Corneal epithelial defect', ['Healed', 'Healing', 'Persistent'])], reviewIntervalDays: 1, dischargeCriteria: ['Epithelium healed, pressure normal, ophthalmology follow-up arranged'] },
};

// ── 7. LUTS / BPH ────────────────────────────────────────────────────────
export const LUTS_BPH: ConditionTemplate = {
  id: 'luts_bph', label: 'Male LUTS / benign prostatic enlargement (IPSS, EAU 2024)', group: 'Urology', prefix: 'lbp_',
  synonyms: ['BPH', 'enlarged prostate', 'LUTS', 'prostatism', 'IPSS'],
  complaintIds: ['luts'],
  history: { id: 'cond_luts_bph', title: 'LUTS — treatment so far', questions: [sel('lbp_drugs', 'Medicines', ['None', 'Tamsulosin / alpha-blocker', 'Finasteride / dutasteride', 'Both', 'Herbal'])] },
  exam: { id: 'cond_luts_bph_exam', title: 'LUTS — kidneys', questions: [numQ('lbp_ex_creatinine', 'Creatinine', 'µmol/L')] },
  classification: { name: 'IPSS 0–7 mild, 8–19 moderate, 20–35 severe', source: 'AUA symptom index / IPSS (Barry MJ et al. J Urol 1992); EAU 2024.' },
  sources: ['EAU Guidelines on management of non-neurogenic male LUTS (2024).', 'NICE CG97. Lower urinary tract symptoms in men (2010, updated 2015); NICE NG12 (PSA referral).'],
  hardRules: () => ['Counsel before a PSA test; a hard or nodular prostate or a raised age-specific PSA goes on the urgent suspected cancer pathway (NICE NG12).'],
  plan: c => {
    const ipss = c.num('ur_ipss');
    const complicated = c.is('ur_retention', 'Episode of acute retention', 'Dribbling with a large bladder (overflow)') || (c.num('lbp_ex_creatinine') ?? 0) > 150 || (c.num('urx_pvr') ?? 0) > 300;
    const big = c.is('urx_dre', 'Smooth, enlarged, rubbery (benign)') || (c.num('ur_psa') ?? 0) > 1.5;
    const out: TemplateLine[] = [
      problem('lbp', `Lower urinary tract symptoms${ipss != null ? ` (IPSS ${ipss}${ipss >= 20 ? ', severe' : ipss >= 8 ? ', moderate' : ', mild'})` : ''}${complicated ? ' — complicated' : ''}`, { patient: L.luts_bph.name, urgency: complicated ? 'soon' : 'routine' }),
      inv('lbp_tests', 'Urinalysis, creatinine, frequency–volume chart, post-void residual; PSA after counselling', 'EAU 2024', { testId: 'urinalysis' }),
    ];
    if (c.is('urx_dre', 'Hard, nodular or craggy (cancer?)')) out.push(refer('lbp_cancer', 'Hard / nodular prostate: urgent suspected cancer referral (NICE NG12)', 'NICE NG12', { urgency: 'urgent' }));
    if (complicated) out.push(refer('lbp_urology', 'Retention, raised creatinine or large residual: catheter, renal ultrasound and urology for surgery (TURP / prostatectomy)', 'EAU 2024', { urgency: 'soon' }));
    if (ipss == null || ipss >= 8) out.push(med('lbp_tamsulosin', { drug: 'Tamsulosin', dose: '400 micrograms', route: 'oral', frequency: 'once daily after the same meal', duration: 'review at 4–6 weeks', cautions: ['Dizziness on standing; tell the eye surgeon before cataract surgery (floppy iris).'] }, { why: 'Moderate–severe LUTS (EAU 2024)', patient: L.luts_bph.options.tablets }));
    if (big) out.push(med('lbp_finasteride', { drug: 'Finasteride', dose: '5 mg', route: 'oral', frequency: 'once daily', duration: 'long term (effect after 6 months)', cautions: ['Halves the PSA — double the reading when interpreting.', 'Sexual side effects.'] }, { why: 'Enlarged prostate (over 30–40 mL / PSA over 1.5)' }));
    out.push(...counselAll('lbp', L.luts_bph.counselling));
    out.push(followUp('lbp_review', 'In 6 weeks', 'IPSS, side effects, residual', 42));
    return out;
  },
  anticipatedComplications: [comp('acute_retention_bph', 'Acute urinary retention', 'urgent', 'any time (often after alcohol, cold medicine, constipation)', ['Cannot pass urine, painful bladder'], 'Catheterise; trial without catheter on an alpha-blocker; urology')],
  followUp: { items: [fuScore('ipss', 'IPSS', '/35'), fuMeasure('post_void_residual', 'Post-void residual', 'mL')], reviewIntervalDays: 42, dischargeCriteria: ['Symptoms controlled on stable treatment, residual and creatinine normal'] },
};

// ── 8. Renal colic ───────────────────────────────────────────────────────
export const RENAL_COLIC_CARE: ConditionTemplate = {
  id: 'renal_colic_care', label: 'Renal / ureteric colic (NICE NG118, EAU 2024)', group: 'Urology', prefix: 'rcl_',
  synonyms: ['renal colic', 'ureteric colic', 'kidney stone', 'urolithiasis'],
  complaintIds: ['renal_colic'],
  history: { id: 'cond_renal_colic_care', title: 'Renal colic — kidneys', questions: [sel('rcl_single_kidney', 'Single kidney / transplant', YNU)] },
  exam: { id: 'cond_renal_colic_care_exam', title: 'Renal colic — stone', questions: [numQ('rcl_ex_size', 'Stone size on CT', 'mm')] },
  sources: ['NICE NG118. Renal and ureteric stones: assessment and management (2019).', 'EAU Guidelines on urolithiasis (2024).'],
  hardRules: () => ['A stone with fever, a single kidney, both sides blocked or kidney injury needs urgent decompression (stent / nephrostomy) — antibiotics alone are not enough.', 'In women of reproductive age, exclude pregnancy (ectopic) before imaging.'],
  plan: c => {
    const septic = c.is('ur_colic', 'Colic with fever or rigors') || c.facts.febrile;
    const urgentD = septic || c.is('ur_colic', 'Colic with a single kidney, both sides, or no urine') || c.is('rcl_single_kidney', 'Yes');
    const size = c.num('rcl_ex_size');
    const out: TemplateLine[] = [
      problem('rcl', `Renal colic${urgentD ? ' — NEEDS URGENT DECOMPRESSION' : ''}${size != null ? ` (${size} mm stone)` : ''}`, { patient: L.renal_colic_care.name, urgency: urgentD ? 'urgent' : 'soon' }),
      inv('rcl_ct', 'Non-contrast CT KUB within 24 hours (ultrasound first in pregnancy and in children); urinalysis, U&E, calcium, urate, FBC, CRP', 'NICE NG118', { testId: 'ct' }),
      med('rcl_nsaid', { drug: 'Diclofenac', dose: '75 mg', route: 'IM / 100 mg PR', frequency: 'once, then oral ibuprofen 400 mg 8-hourly', duration: 'up to 5 days', cautions: [c.facts.ckd ? 'CKD recorded: avoid NSAIDs — IV paracetamol / opioid instead.' : 'Avoid in kidney impairment, peptic ulcer, pregnancy from 20 weeks.'] }, { why: 'First-line analgesia (NICE NG118)', patient: L.renal_colic_care.options.painkiller }),
    ];
    if (urgentD) out.push(refer('rcl_decompress', 'Sepsis bundle and urgent urology: nephrostomy or ureteric stent today', 'EAU 2024', { urgency: 'urgent' }));
    else if (size == null || (size >= 5 && size <= 10)) out.push(med('rcl_tamsulosin', { drug: 'Tamsulosin', dose: '400 micrograms', route: 'oral', frequency: 'once daily', duration: 'up to 4 weeks', cautions: ['Medical expulsive therapy for distal ureteric stones 5–10 mm.'] }, { why: 'NICE NG118' }));
    if (size != null && size > 10) out.push(refer('rcl_intervention', 'Stone over 10 mm or not passing in 4 weeks: ureteroscopy / shock-wave lithotripsy', 'NICE NG118'));
    out.push(...counselAll('rcl', L.renal_colic_care.counselling));
    out.push(followUp('rcl_review', 'In 2–4 weeks', 'Stone passed? Repeat imaging; prevention (fluids 2.5–3 L/day, stone analysis)', 21));
    return out;
  },
  anticipatedComplications: [comp('infected_obstruction', 'Infected obstructed kidney', 'emergency', 'any time a stone is blocking', ['Fever, rigors, loin pain', 'Low BP'], 'Antibiotics and urgent decompression'), comp('aki_stone', 'Acute kidney injury', 'urgent', 'bilateral / single-kidney obstruction', ['Little urine', 'Rising creatinine'], 'Decompress; renal review')],
  followUp: { items: [FU.pain, fuCheck('stone_passed', 'Stone passed', ['Yes', 'No', 'Unknown'])], reviewIntervalDays: 21, dischargeCriteria: ['Stone passed or treated; prevention advice given'] },
};

// ── 9. Cancer care ───────────────────────────────────────────────────────
const ONC_EMERG = ['New back pain with leg weakness, numbness or bladder / bowel change', 'Thirst, confusion, constipation, vomiting', 'Fever or feeling unwell within 6 weeks of chemotherapy', 'Swelling of the face, neck or arm, headache, breathless lying flat', 'Little urine, cramps or palpitations after starting treatment'];

export const CANCER_CARE: ConditionTemplate = {
  id: 'cancer_care', label: 'Cancer — suspected or known: staging, ECOG, tumour board, emergencies (NICE NG12, ESMO)', group: 'Oncology', prefix: 'ocr_',
  synonyms: ['cancer', 'malignancy', 'oncology', 'tumour board', 'staging', 'oncological emergency', 'palliative care'],
  complaintIds: ['cancer_suspected', 'cancer_known', 'oncology_emergency', 'palliative'],
  history: { id: 'cond_cancer_care', title: 'Cancer — consent and support', questions: [sel('ocr_informed', 'Patient informed of the (possible) diagnosis', ['Yes', 'Partly', 'Family asked us not to tell (discuss)', 'Not yet']), sel('ocr_finance', 'Can afford investigations / treatment', ['Yes', 'Partly', 'No', 'NHIA / insurance'])] },
  exam: { id: 'cond_cancer_care_exam', title: 'Cancer — stage group', questions: [exSel('ocr_ex_stage', 'Stage group', ['I', 'II', 'III', 'IV', 'Not yet staged'])] },
  classification: { name: 'AJCC / UICC TNM 8th edition; ECOG performance status 0–4', source: 'Brierley JD et al. UICC TNM Classification (8th ed., 2017); Oken MM et al. Am J Clin Oncol 1982;5:649-655.' },
  sources: ['NICE NG12. Suspected cancer: recognition and referral (2015, updated 2023).', 'NICE NG234. Spinal metastases and metastatic spinal cord compression (2023); NICE NG151 neutropenic sepsis (2020).', 'ESMO Clinical Practice Guidelines; WHO cancer pain relief (analgesic ladder).', 'Nigeria National Cancer Control Plan (2018–2022).'],
  hardRules: c => {
    const out = ['Tissue diagnosis and staging before definitive treatment; every new cancer is discussed at the tumour board (MDT).'];
    if (c.is('oc_emergency', ONC_EMERG[0])) out.push('Suspected metastatic spinal cord compression: dexamethasone 16 mg now, lie flat if unstable pain, MRI whole spine within 24 hours (NICE NG234).');
    if (c.is('oc_emergency', ONC_EMERG[2])) out.push('Fever after chemotherapy: treat as neutropenic sepsis — IV antibiotics within 1 hour without waiting for the count.');
    return out;
  },
  plan: c => {
    const t = c.a('ocx_t'), n = c.a('ocx_n'), m = c.a('ocx_m');
    const ecog = String(c.a('ocx_ecog') ?? '');
    const tnm = [t, n, m].filter(x => x && !String(x).startsWith('Not')).join(' ');
    const out: TemplateLine[] = [
      problem('ocr', `${c.is('oc_histology', 'Confirmed on histology') ? 'Cancer' : 'Suspected cancer'}${c.a('oc_site') && !c.is('oc_site', 'Not known / suspected only') ? ` — ${c.a('oc_site')}` : ''}${tnm ? ` (c${tnm})` : ''}${ecog && ecog !== 'Not examined' ? `, ECOG ${ecog.split(' ')[0]}` : ''}`, { patient: L.cancer_care.name, urgency: 'soon' }),
    ];
    if (!c.is('oc_histology', 'Confirmed on histology')) out.push(inv('ocr_biopsy', 'Tissue diagnosis: core / incision biopsy planned with the treating team (no biopsy of a suspected sarcoma, angiofibroma or retinoblastoma outside the specialist centre)', 'NICE NG12', { testId: 'biopsy', urgency: 'soon' }));
    out.push(inv('ocr_staging', 'Staging by site: CT chest / abdomen / pelvis or site-specific imaging; FBC, U&E, LFT, calcium; tumour markers where relevant (PSA, CA-125, AFP / β-hCG, CEA)', 'AJCC / UICC 8th', { testId: 'ct' }));
    out.push(refer('ocr_board', 'Tumour board (MDT) discussion with pathology and imaging: curative vs palliative intent, sequence of surgery / chemotherapy / radiotherapy', 'NICE / ESMO', { urgency: 'soon' }));
    if (c.is('oc_emergency', ONC_EMERG[0])) out.push(med('ocr_dex', { drug: 'Dexamethasone', dose: '16 mg', route: 'oral / IV', frequency: 'once, then daily with PPI cover', duration: 'until definitive treatment, then taper', cautions: ['Glucose monitoring.', 'Lymphoma possible: discuss before steroids if no tissue diagnosis.'] }, { why: 'MSCC (NICE NG234)', urgency: 'urgent' }));
    if (c.is('oc_emergency', ONC_EMERG[2])) out.push(med('ocr_piptaz', { drug: 'Piperacillin-Tazobactam', dose: '4.5 g', route: 'IV', frequency: '6–8-hourly', duration: 'review at 48 hours with cultures', cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY recorded: use the local alternative (e.g. meropenem / aztreonam-based).' : 'Check allergies.'] }, { why: 'Neutropenic sepsis within 1 hour (NICE NG151)', urgency: 'urgent' }));
    if (c.is('oc_emergency', ONC_EMERG[1]) || (c.num('ocx_calcium') ?? 0) > 2.6) out.push(proc('ocr_calcium', 'Hypercalcaemia: IV 0.9% saline 3–4 L / 24 h, then zoledronic acid 4 mg IV (adjust to renal function); stop calcium / thiazides', 'ESMO', { urgency: 'urgent' }));
    if (c.is('oc_emergency', ONC_EMERG[3])) out.push(refer('ocr_svco', 'SVC obstruction: sit up, oxygen; CT with contrast; tissue diagnosis before steroids if lymphoma possible; stent / oncology', 'ESMO', { urgency: 'urgent' }));
    if (c.is('oc_emergency', ONC_EMERG[4])) out.push(proc('ocr_tls', 'Tumour lysis: IV fluids, U&E / urate / phosphate / calcium 6–8-hourly, treat hyperkalaemia, rasburicase / allopurinol, renal team', 'Cairo–Bishop', { urgency: 'urgent' }));
    if (c.is('oc_pain', 'Moderate — weak opioid', 'Severe — strong opioid needed')) out.push(med('ocr_morphine', { drug: 'Morphine (oral solution)', dose: '2.5–5 mg', route: 'oral', frequency: '4-hourly regularly and as needed', duration: 'titrate', cautions: ['Prescribe a laxative and antiemetic with it; lower dose in kidney impairment or the elderly.'] }, { why: 'WHO analgesic ladder', patient: L.cancer_care.options.pain }));
    if (c.is('oc_goals', 'Symptom control / end of life') || /^[34]/.test(ecog)) out.push(refer('ocr_palliative', 'Palliative care: symptom control, advance care planning, support for the family', 'WHO / ESMO'));
    out.push(...counselAll('ocr', L.cancer_care.counselling));
    out.push(followUp('ocr_results', 'In 1–2 weeks', 'Histology, staging and the tumour board plan', 14));
    return out;
  },
  anticipatedComplications: [
    comp('mscc', 'Metastatic spinal cord compression', 'emergency', 'any time with spinal metastases', ['New back pain, worse lying', 'Leg weakness, numbness, bladder / bowel change'], 'Dexamethasone 16 mg; MRI within 24 hours; radiotherapy / surgery'),
    comp('neutropenic_sepsis_cx', 'Neutropenic sepsis', 'emergency', 'days 7–14 after chemotherapy', ['Fever 38 °C or more, shivering, feeling unwell'], 'IV antibiotics within 1 hour'),
    comp('hypercalcaemia_cx', 'Hypercalcaemia', 'urgent', 'advanced disease', ['Thirst, confusion, constipation'], 'Calcium; IV saline and bisphosphonate'),
    CX.vte,
  ],
  followUp: { items: [fuCheck('ecog', 'ECOG performance status', ['0', '1', '2', '3', '4']), FU.pain, FU.weight, fuCheck('tumour_board', 'Tumour board plan', ['Agreed', 'Awaited'])], reviewIntervalDays: 14, dischargeCriteria: ['Under the oncology team with an agreed plan, or palliative care in place'] },
};

/** For the test of hard rules: the emergency options (kept equal to modulesSpecialties.ONC_EMERGENCY). */
export const CANCER_EMERGENCY_OPTIONS = ONC_EMERG;

export const OTHER_SPECIALTY_TEMPLATES: ConditionTemplate[] = [LEPROSY_CARE, SUICIDE_SAFETY, DEPRESSION_CARE, EPISTAXIS_CARE, SORE_THROAT_CARE, CHEMICAL_EYE, LUTS_BPH, RENAL_COLIC_CARE, CANCER_CARE];

