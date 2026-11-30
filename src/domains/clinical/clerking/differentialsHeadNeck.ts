/**
 * Differential rules for ENT and ophthalmology (specialty audit batch 4b,
 * 30 Nov 2026).
 *
 * ENT: anterior and posterior epistaxis, juvenile angiofibroma, sinonasal /
 * nasopharyngeal tumour, tonsillitis (Centor / FeverPAIN), quinsy, deep neck
 * space infection, acute otitis media, otitis media with effusion, chronic
 * suppurative otitis media / cholesteatoma, otitis externa and necrotising
 * otitis externa, mastoiditis, sudden sensorineural hearing loss, chronic
 * hearing loss, ear / nose foreign body, button battery and magnets, inhaled
 * (airway) and oesophageal foreign body, rhinosinusitis, allergic rhinitis,
 * nasal polyps, adenoid hypertrophy, BPPV and vestibular neuritis. Upper
 * airway obstruction, laryngeal pathology, metastatic neck node, stroke,
 * nasal fracture and Ramsay Hunt keep their rules (extended where useful).
 *
 * Ophthalmology: conjunctivitis, acute angle-closure glaucoma, microbial
 * keratitis, anterior uveitis, chemical injury, open globe, hyphaema, corneal
 * abrasion / foreign body, orbital and preseptal cellulitis, retinal
 * detachment, central retinal artery occlusion, vitreous haemorrhage, optic
 * neuritis, cataract, primary open-angle glaucoma, diabetic and hypertensive
 * retinopathy, ophthalmia neonatorum and retinoblastoma. Ptosis, ectropion,
 * orbital floor fracture and giant cell arteritis keep their rules.
 *
 * Sources (short): ENT UK epistaxis and sudden SNHL (2018) consensus; NICE
 * NG84 (sore throat), NG91 (otitis media), CG60 (OME), NG79 (sinusitis), NG12
 * (head and neck); AAO-HNSF guidelines (otitis externa 2014, sudden hearing
 * loss 2019, BPPV 2017); NAPS / RCEM button battery alert; Resuscitation
 * Council choking algorithm; RCOphth / AAO Preferred Practice Patterns;
 * NICE NG81 (glaucoma); RCOphth diabetic retinopathy; WHO ophthalmia
 * neonatorum; RCOphth / NICE retinoblastoma referral.
 */
import type { DifferentialRule } from './types';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const d = (flag: string, weight: number, reason: string) => s(`d.${flag}`, 'yes', weight, reason);
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[]; sex?: 'male' | 'female'; minAgeYears?: number; maxAgeYears?: number } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const ET = 'exam.ent_exam';
const EY = 'exam.eye_exam';
const POOR_VA = ['Counts fingers / hand movements', 'Perception of light only', 'No perception of light'];
const VA_EITHER = (weight: number, reason: string) => [s(`${EY}.eyx_va_right`, POOR_VA, weight, reason), s(`${EY}.eyx_va_left`, POOR_VA, weight, reason)];

export const ENT_DIFFERENTIALS: DifferentialRule[] = [
  // ── Nose ──────────────────────────────────────────────────────────────────
  R('anterior_epistaxis', 'Anterior epistaxis (Little\'s area)', [
    s('c.et_epistaxis', ['One side, stops with pressure', 'One side, still bleeding', 'Recurrent'], 3, 'One-sided nosebleed'),
    s(`${ET}.etx_nose`, 'Bleeding point in Little\'s area', 4, 'Bleeding point in Little\'s area'),
    s('c.et_epistaxis_cause', 'Nose picking / dry harmattan air', 1, 'Nose picking / dry air'),
    s('c.bleed_site', 'Nose', 1, 'Bleeding from the nose'),
  ], ['BP, pulse; FBC and clotting / INR only if heavy, recurrent, anticoagulated or a bleeding disorder is suspected'],
  ['First aid: sit forward, mouth open, pinch the soft part of the nose firmly for 10–15 minutes without letting go; ice on the neck or sucking ice (ENT UK)', 'Persisting: topical vasoconstrictor and local anaesthetic, then silver nitrate cautery of a visible point (one side of the septum only)', 'Still bleeding: anterior nasal pack (e.g. Rapid Rhino / Merocel) for 24–48 h; antiseptic cream (Naseptin) after cautery', 'Review anticoagulants with the prescriber; treat high BP once bleeding is controlled'],
  { icd10: 'R04.0' }),
  R('posterior_epistaxis', 'Posterior epistaxis (heavy, both sides or down the throat)', [
    s('c.et_epistaxis', 'Both sides / running down the throat (posterior?)', 4, 'Bleeding from both sides / down the throat'),
    s(`${ET}.etx_nose`, 'Bleeding not visible anteriorly (posterior?)', 3, 'No anterior source'),
    s('c.et_epistaxis_cause', ['High blood pressure', 'Anticoagulant / antiplatelet', 'Bleeding disorder / liver disease'], 2, 'Hypertension / anticoagulation / coagulopathy'),
    d('age_over_50', 1, 'Older adult'),
    d('hypotension', 2, 'Hypotension'), d('tachycardia', 1, 'Tachycardia'),
  ], ['FBC, group and save / crossmatch, clotting / INR, U&E', 'Malaria and Lassa fever assessment if febrile with bleeding elsewhere'],
  ['Resuscitate (IV access, fluids, blood); sit up; suction', 'Anterior pack both sides, then posterior pack or a Foley catheter balloon if bleeding continues; admit; tranexamic acid (topical or IV) is reasonable', 'Urgent ENT: endoscopic sphenopalatine artery ligation / embolisation if packing fails; reverse anticoagulation with the prescriber'],
  { icd10: 'R04.0', dangerous: true }),
  R('angiofibroma', 'Juvenile nasopharyngeal angiofibroma (adolescent boy — recurrent nosebleeds and one-sided blockage)', [
    s('c.et_epistaxis_cause', 'Adolescent boy with one-sided blockage (angiofibroma?)', 4, 'Adolescent boy, one-sided blockage with bleeding'),
    s('c.et_epistaxis', ['Recurrent', 'One side, still bleeding'], 2, 'Recurrent heavy one-sided bleeding'),
    s('c.et_nose', 'Blocked one side', 2, 'One-sided obstruction'),
    s(`${ET}.etx_nose`, 'One-sided mass', 3, 'One-sided nasal mass'),
  ], ['Contrast CT / MRI — NEVER biopsy a suspected angiofibroma (torrential bleeding)'],
  ['Urgent ENT referral; pre-operative embolisation and endoscopic excision'],
  { icd10: 'D10.6', dangerous: true, sex: 'male', minAgeYears: 8, maxAgeYears: 25 }),
  R('sinonasal_tumour', 'Sinonasal / nasopharyngeal tumour (one-sided bloody discharge, obstruction, neck node)', [
    s('c.et_nose', 'One-sided bloody or foul discharge', 4, 'One-sided bloody / foul discharge'),
    s('c.et_nose', 'Blocked one side', 1, 'One-sided blockage'),
    s(`${ET}.etx_nose`, 'One-sided mass', 4, 'One-sided nasal mass'),
    s(`${ET}.etx_neck`, 'Hard, fixed node or mass', 2, 'Hard neck node'),
    s('c.et_ear', 'Blocked / full feeling', 1, 'One-sided ear blockage (nasopharyngeal mass?)'),
    d('age_over_40', 1, 'Over 40'),
  ], ['Nasendoscopy and biopsy (not of a suspected angiofibroma); CT / MRI sinuses and skull base; EBV serology for nasopharyngeal carcinoma'],
  ['Urgent suspected head and neck cancer referral (NICE NG12) and the head and neck tumour board'],
  { icd10: 'C30.0', dangerous: true }),
  R('acute_rhinosinusitis', 'Acute rhinosinusitis', [
    s('c.et_nose', 'Thick discoloured discharge with facial pain', 3, 'Discoloured discharge with facial pain'),
    s('c.et_nose', 'Blocked both sides', 1, 'Nasal blockage'),
    s('c.et_sinus_days', ['Under 10 days', '10 days or more, or worse after improving'], 1, 'Acute course'),
  ], ['Clinical; no X-ray; CT only if complications suspected (periorbital swelling, severe headache, neurological signs)'],
  ['Most are viral and settle in 2–3 weeks: analgesia, saline rinses; intranasal steroid if over 10 days (NICE NG79)', 'Antibiotic (phenoxymethylpenicillin or amoxicillin) only if systemically very unwell or high risk', 'Periorbital swelling, double vision, reduced vision, severe frontal headache or confusion: same-day ENT / ophthalmology (orbital or intracranial spread)'],
  { icd10: 'J01.9' }),
  R('allergic_rhinitis', 'Allergic rhinitis', [
    s('c.et_nose', 'Clear runny nose, sneezing, itch', 4, 'Clear rhinorrhoea, sneezing, itch'),
    s('c.pr_atopy', 'Yes', 1, 'Atopy'), s('c.de_atopy', 'Yes', 1, 'Atopy'),
  ], ['Clinical; skin-prick tests if uncertain'],
  ['Allergen avoidance; intranasal steroid daily; non-sedating antihistamine; treat co-existing asthma'],
  { icd10: 'J30.4' }),
  R('nasal_polyps', 'Nasal polyps (chronic rhinosinusitis with polyps)', [
    s(`${ET}.etx_nose`, 'Pale polyps', 4, 'Pale polyps'),
    s('c.et_nose', ['Loss of smell', 'Blocked both sides'], 2, 'Bilateral blockage / loss of smell'),
    s('c.et_sinus_days', 'Over 12 weeks (chronic)', 1, 'Over 12 weeks'),
  ], ['Nasendoscopy; CT sinuses before surgery; a one-sided polyp needs biopsy'],
  ['Intranasal steroid drops / spray; short course of oral steroid; endoscopic sinus surgery if failing; check for asthma / aspirin sensitivity'],
  { icd10: 'J33.9', against: [s('c.et_nose', 'One-sided bloody or foul discharge', 3, 'One-sided bloody discharge — exclude a tumour')] }),
  R('adenoid_hypertrophy', 'Adenotonsillar hypertrophy (snoring, mouth breathing, sleep apnoea in a child)', [
    s('c.et_nose', 'Snoring / mouth breathing (child)', 4, 'Snoring and mouth breathing'),
    s('c.et_ear', 'Blocked / full feeling', 1, 'Glue ear'),
    d('age_under_16', 1, 'Child'),
  ], ['Clinical; sleep study / overnight oximetry where available; lateral neck X-ray'],
  ['ENT referral: adenotonsillectomy for obstructive sleep apnoea; intranasal steroid trial'],
  { icd10: 'J35.3', maxAgeYears: 15 }),

  // ── Throat and neck ───────────────────────────────────────────────────────
  R('acute_tonsillitis', 'Acute tonsillitis / pharyngitis (Centor / FeverPAIN)', [
    s('c.et_throat', 'Sore throat', 2, 'Sore throat'),
    s(`${ET}.etx_throat`, ['Red tonsils', 'Tonsillar exudate'], 2, 'Inflamed tonsils / exudate'),
    s(`${ET}.etx_centor`, '>2', 2, 'Centor 3 or more'),
    s(`${ET}.etx_feverpain`, '>3', 2, 'FeverPAIN 4 or more'),
    s(`${ET}.etx_neck`, 'Tender anterior cervical nodes', 1, 'Tender anterior nodes'),
    d('fever', 1, 'Fever'),
  ], ['Clinical (Centor / FeverPAIN); malaria test if febrile; consider Lassa fever with a sore throat and fever not responding to treatment, and diphtheria with a membrane'],
  ['Analgesia (paracetamol / ibuprofen), fluids; most are viral (NICE NG84)', 'FeverPAIN 4–5 or Centor 3–4: phenoxymethylpenicillin for 5–10 days (clarithromycin if allergic) — benefit includes preventing rheumatic fever, still seen in Nigeria (CHECK: owner may prefer 10 days for all children)', 'Return if unable to swallow fluids, trismus or drooling (quinsy / deep neck infection)'],
  { icd10: 'J03.9' }),
  R('quinsy', 'Peritonsillar abscess (quinsy)', [
    s(`${ET}.etx_throat`, 'Peritonsillar bulge, uvula pushed across', 5, 'Peritonsillar bulge, uvula deviated'),
    s('c.et_throat', ['Cannot open the mouth (trismus)', 'Muffled "hot potato" voice'], 3, 'Trismus / hot-potato voice'),
    s('c.et_throat', 'Cannot swallow saliva / drooling', 2, 'Drooling'),
    d('fever', 1, 'Fever'),
  ], ['Clinical; FBC, glucose; CT neck if deep spread is suspected'],
  ['Needle aspiration or incision and drainage under local anaesthetic (ENT); IV benzylpenicillin + metronidazole (or co-amoxiclav), analgesia, fluids', 'Watch the airway; admit if dehydrated or airway concern'],
  { icd10: 'J36', dangerous: true }),
  R('deep_neck_infection', 'Deep neck space infection / Ludwig angina (airway threat)', [
    s(`${ET}.etx_neck`, 'Floor-of-mouth / submandibular swelling', 5, 'Floor-of-mouth / submandibular swelling'),
    s('c.et_throat', 'Swelling under the jaw / floor of the mouth', 4, 'Swelling under the jaw'),
    s('c.et_throat', ['Cannot swallow saliva / drooling', 'Cannot open the mouth (trismus)'], 2, 'Drooling / trismus'),
    s(`${ET}.etx_airway`, ['Inspiratory stridor', 'Drooling / tripod position'], 3, 'Airway compromise'),
    d('fever', 1, 'Fever'),
  ], ['Contrast CT neck only once the airway is safe; FBC, glucose (diabetes), HIV test'],
  ['AIRWAY FIRST: senior anaesthetist and ENT / maxillofacial — awake fibreoptic intubation or surgical airway in theatre', 'IV co-amoxiclav or ceftriaxone + metronidazole; surgical drainage; remove the dental source'],
  { icd10: 'K12.2', dangerous: true }),

  // ── Ear ───────────────────────────────────────────────────────────────────
  R('acute_otitis_media', 'Acute otitis media', [
    s(`${ET}.etx_otoscopy`, 'Red, bulging eardrum', 4, 'Red, bulging eardrum'),
    s('c.et_ear', 'Ear pain', 2, 'Ear pain'),
    s('c.et_ear', 'Discharge under 2 weeks', 1, 'Recent discharge'),
    s(`${'exam.paed_exam'}.px_ear_throat`, 'Red bulging eardrum', 3, 'Red bulging eardrum'),
    d('fever', 1, 'Fever'), d('age_under_5', 1, 'Young child'),
  ], ['Otoscopy; malaria test if febrile'],
  ['Analgesia; most settle in 3 days (NICE NG91)', 'Amoxicillin for 5–7 days if under 2 with both ears affected, discharge (perforation), systemically unwell or not improving', 'Mastoid swelling, facial weakness or meningism: emergency'],
  { icd10: 'H66.9' }),
  R('otitis_media_effusion', 'Otitis media with effusion (glue ear)', [
    s(`${ET}.etx_otoscopy`, 'Dull drum with fluid or bubbles (effusion)', 4, 'Dull drum with fluid'),
    s('c.et_hearing', 'Child not responding to sound / speech delay', 3, 'Hearing / speech concern in a child'),
    s(`${ET}.etx_tuning`, 'Weber to the deaf ear (conductive)', 1, 'Conductive pattern'),
    s('c.et_nose', 'Snoring / mouth breathing (child)', 1, 'Adenoid symptoms'),
  ], ['Audiometry / tympanometry; repeat after 3 months (NICE CG60)'],
  ['Active observation for 3 months; grommets (± adenoidectomy) if persistent bilateral hearing loss affecting speech or school; hearing aids an alternative'],
  { icd10: 'H65.9', maxAgeYears: 15 }),
  R('csom', 'Chronic suppurative otitis media / cholesteatoma', [
    s('c.et_ear', ['Discharge over 2 weeks', 'Foul-smelling discharge'], 3, 'Chronic or foul discharge'),
    s(`${ET}.etx_otoscopy`, 'Perforation with discharge', 3, 'Perforation with discharge'),
    s(`${ET}.etx_otoscopy`, 'Retraction pocket / white debris (cholesteatoma?)', 4, 'Cholesteatoma'),
    s('c.et_hearing', 'Gradual loss', 1, 'Hearing loss'),
  ], ['Swab, audiometry; CT temporal bone if cholesteatoma or complications'],
  ['Aural toilet (dry mopping) and topical quinolone drops (ciprofloxacin) for 2 weeks (WHO); keep the ear dry', 'ENT referral: tympanoplasty; cholesteatoma needs mastoid surgery', 'Complications (facial palsy, mastoiditis, meningitis, brain abscess): emergency'],
  { icd10: 'H66.3' }),
  R('otitis_externa', 'Otitis externa', [
    s('c.et_ear', 'Itchy ear / pain when the ear is pulled', 4, 'Pain on pulling the ear / itch'),
    s(`${ET}.etx_otoscopy`, 'Swollen canal with debris (otitis externa)', 4, 'Swollen canal with debris'),
  ], ['Swab if recurrent or failing; glucose if recurrent'],
  ['Aural toilet; topical antibiotic + steroid drops (e.g. ciprofloxacin–dexamethasone) for 7 days; wick if the canal is closed (AAO-HNSF 2014)', 'Keep dry; no cotton buds; antifungal drops for otomycosis'],
  { icd10: 'H60.9' }),
  R('necrotising_otitis_externa', 'Necrotising (malignant) otitis externa (diabetic / immunosuppressed)', [
    s('c.et_ear_danger', 'Diabetic or immunosuppressed with severe ear pain', 4, 'Severe ear pain with diabetes / immunosuppression'),
    s(`${ET}.etx_otoscopy`, 'Granulation tissue in the canal floor (necrotising otitis externa?)', 4, 'Granulation in the canal floor'),
    s('c.et_ear_danger', 'Facial weakness', 2, 'Cranial nerve palsy'),
    s('pmh.diabetes', 'Yes', 1, 'Diabetes'),
  ], ['CRP / ESR, glucose, swab (Pseudomonas); CT / MRI skull base'],
  ['Admit; prolonged IV antipseudomonal antibiotic (e.g. ciprofloxacin / ceftazidime / piperacillin-tazobactam) for 6 weeks or more; tight glucose control; ENT'],
  { icd10: 'H60.2', dangerous: true }),
  R('mastoiditis', 'Acute mastoiditis', [
    s(`${ET}.etx_mastoid`, 'Tender, swollen, ear pushed forward', 5, 'Tender mastoid swelling, ear pushed forward'),
    s('c.et_ear_danger', 'Swelling / tenderness behind the ear', 4, 'Swelling behind the ear'),
    s('c.et_ear_danger', 'Severe headache, drowsiness or neck stiffness', 2, 'Intracranial warning signs'),
    d('fever', 1, 'Fever'),
  ], ['FBC, CRP, blood cultures; CT temporal bone and head with contrast (abscess, sinus thrombosis)'],
  ['Admit; IV ceftriaxone (± metronidazole); urgent ENT — myringotomy / grommet or mastoidectomy for an abscess'],
  { icd10: 'H70.0', dangerous: true }),
  R('sudden_snhl', 'Sudden sensorineural hearing loss (ENT emergency)', [
    s('c.et_hearing', 'Sudden loss in one ear (over hours to 3 days)', 5, 'Sudden one-sided hearing loss'),
    s(`${ET}.etx_tuning`, 'Weber away from the deaf ear (sensorineural)', 3, 'Sensorineural pattern'),
    s(`${ET}.etx_otoscopy`, 'Normal', 1, 'Normal eardrum'),
    s('c.et_ear', 'Ringing (tinnitus)', 1, 'Tinnitus'),
  ], ['Tuning forks now (exclude wax / effusion); urgent audiometry; MRI internal auditory meatus (vestibular schwannoma); glucose, FBC, syphilis and HIV tests'],
  ['Same-day ENT: oral prednisolone 1 mg/kg (max 60 mg) for 7 days started within 2 weeks, ideally within 72 h; intratympanic steroid as salvage (ENT UK 2018, AAO-HNSF 2019)', 'With vertigo plus neurological signs, or HINTS central: treat as a posterior circulation stroke'],
  { icd10: 'H91.2', dangerous: true }),
  R('chronic_hearing_loss', 'Hearing loss (age-related, noise, ototoxic, congenital)', [
    s('c.et_hearing', ['Gradual loss', 'Child not responding to sound / speech delay'], 3, 'Gradual hearing loss / child not hearing'),
    s(`${ET}.etx_tuning`, ['Weber away from the deaf ear (sensorineural)', 'Weber to the deaf ear (conductive)'], 1, 'Tuning-fork pattern'),
    d('age_over_60', 1, 'Older age'),
  ], ['Audiometry; in a child, formal hearing assessment and speech assessment (meningitis, kernicterus and congenital infection are common causes)'],
  ['Hearing aids; remove ototoxic drugs (aminoglycosides, quinine) where possible; noise protection', 'Child: urgent audiology and ENT — hearing aids or cochlear implant assessment, school support'],
  { icd10: 'H91.9' }),

  // ── Foreign bodies ────────────────────────────────────────────────────────
  R('airway_foreign_body', 'Inhaled (airway) foreign body', [
    s('c.et_fb', 'Peanut / nut / seed inhaled', 4, 'Peanut / nut / seed inhaled'),
    s('c.et_choking', 'Yes — still coughing, wheezing or noisy breathing', 4, 'Witnessed choking with ongoing symptoms'),
    s('c.et_choking', 'Yes — symptoms settled', 2, 'Witnessed choking (symptoms may settle — the object stays)'),
    s('c.pr_onset', 'Sudden choking or coughing fit while eating or playing', 4, 'Sudden choking onset'),
    s('exam.resp.added_sounds', 'Stridor', 2, 'Stridor'),
    s(`${ET}.etx_airway`, ['Inspiratory stridor', 'Biphasic stridor', 'One-sided wheeze or reduced breath sounds (bronchial foreign body?)'], 3, 'Stridor / one-sided wheeze'),
    s(`${ET}.etx_xray`, ['One side hyperinflated (air trapping)', 'One side collapsed / consolidated', 'Radio-opaque foreign body'], 4, 'Air trapping / collapse / radio-opaque object'),
    s('exam.paed_exam.px_chest', 'Stridor when calm', 2, 'Stridor at rest'),
  ], ['Chest X-ray (inspiratory and expiratory, or lateral decubitus in a small child) — most foreign bodies are not radio-opaque, a normal film does not exclude one', 'Do not attempt a blind finger sweep'],
  ['Complete obstruction / ineffective cough: choking algorithm now — back blows and chest thrusts (infant) or abdominal thrusts (child over 1 year / adult); basic life support if unconscious', 'Partial obstruction with an effective cough: encourage coughing, keep calm, oxygen; urgent rigid bronchoscopy (ENT / thoracic) — do not delay for a normal X-ray when the history is suggestive', 'Peanuts and seeds swell and cause chemical pneumonitis: remove within 24 hours'],
  { icd10: 'T17.9', dangerous: true }),
  R('button_battery', 'Button battery or magnets — in the oesophagus, nose or ear (emergency)', [
    s('c.et_fb', ['Button battery', 'Magnets (two or more)'], 6, 'Button battery / magnets'),
    s(`${ET}.etx_xray`, 'Double-ring disc (button battery)', 5, 'Double-ring disc on X-ray'),
  ], ['X-ray neck, chest and abdomen at once (double-ring sign); do not wait for symptoms'],
  ['Battery in the oesophagus: EMERGENCY endoscopic removal within 2 hours; honey 10 mL every 10 minutes (up to 6 doses) on the way if over 1 year and swallowed within 12 hours (NAPS / RCEM)', 'Battery in the nose or ear: remove the same day (tissue necrosis within hours); no drops in the ear', 'Two or more magnets: surgical / gastroenterology review (bowel perforation)'],
  { icd10: 'T18.1', dangerous: true }),
  R('oesophageal_fb', 'Oesophageal foreign body (coin, food bolus, fish or chicken bone)', [
    s('c.et_fb', ['Coin or other object swallowed', 'Fish or chicken bone stuck in the throat'], 4, 'Swallowed object / bone'),
    s('c.et_throat', 'Cannot swallow saliva / drooling', 3, 'Cannot swallow saliva'),
    s(`${ET}.etx_xray`, 'Radio-opaque foreign body', 3, 'Radio-opaque foreign body'),
  ], ['X-ray neck (lateral) and chest; CT if a bone is suspected and the X-ray is negative'],
  ['Drooling / cannot swallow saliva: urgent endoscopic removal (within 24 h, sooner if sharp)', 'Coin in the stomach: usually passes — follow up; sharp objects or button batteries: emergency'],
  { icd10: 'T18.1', dangerous: true }),
  R('ear_nose_fb', 'Foreign body in the ear or nose', [
    s('c.et_fb', ['Bead, stone or seed in the ear or nose', 'Insect in the ear'], 4, 'Object or insect in the ear or nose'),
    s(`${ET}.etx_otoscopy`, 'Foreign body seen', 4, 'Foreign body in the ear canal'),
    s(`${ET}.etx_nose`, 'Foreign body', 4, 'Foreign body in the nose'),
    s('c.et_nose', 'One-sided bloody or foul discharge', 2, 'One-sided foul nasal discharge in a child'),
  ], ['Inspect both ears and nostrils (often more than one object)'],
  ['Nose: "parent\'s kiss" (positive pressure) first, then hook / forceps; ear: drown a live insect in oil first, then remove under direct vision — never push it deeper; one attempt only before referral to ENT (general anaesthetic if uncooperative)', 'Batteries: emergency (see button battery)'],
  { icd10: 'T16' }),

  // ── Vertigo ───────────────────────────────────────────────────────────────
  R('bppv', 'Benign paroxysmal positional vertigo', [
    s('c.et_vertigo', 'Brief spins on turning the head (seconds)', 4, 'Brief positional vertigo'),
    s(`${ET}.etx_dix_hallpike`, 'Positive (BPPV)', 5, 'Positive Dix–Hallpike'),
  ], ['Dix–Hallpike test; no imaging needed when typical (AAO-HNSF 2017)'],
  ['Epley manoeuvre; avoid long-term vestibular sedatives; vestibular rehabilitation'],
  { icd10: 'H81.1', against: [s('c.et_vertigo', 'With headache, weakness, double vision, slurred speech or cannot walk', 4, 'Neurological features — exclude stroke')] }),
  R('vestibular_neuritis', 'Vestibular neuritis / labyrinthitis', [
    s('c.et_vertigo', 'Constant spinning for days after a cold', 4, 'Continuous vertigo after a viral illness'),
    s(`${ET}.etx_hints`, 'Peripheral (abnormal head impulse, one-way nystagmus, no skew)', 4, 'Peripheral HINTS'),
  ], ['HINTS examination (if central, or any neurological sign: urgent stroke imaging)'],
  ['Short course of a vestibular sedative (prochlorperazine) for up to 3 days, then vestibular rehabilitation; hearing test if hearing is affected (labyrinthitis)'],
  { icd10: 'H81.2', against: [s(`${ET}.etx_hints`, 'Central (normal head impulse, direction-changing nystagmus or skew) — stroke?', 5, 'Central HINTS — stroke')] }),
];

export const EYE_DIFFERENTIALS: DifferentialRule[] = [
  R('conjunctivitis', 'Conjunctivitis (bacterial, viral "Apollo" or allergic / vernal)', [
    s('c.ey_symptoms', ['Gritty / itchy', 'Sticky / purulent discharge', 'Watery discharge'], 3, 'Gritty / itchy with discharge'),
    s(`${EY}.eyx_redness`, 'Diffuse conjunctival', 3, 'Diffuse conjunctival redness'),
    s('c.ey_contacts', 'Yes', 2, 'Contacts with red eyes'),
    s(`${EY}.eyx_cornea`, 'Clear', 1, 'Clear cornea'),
  ], ['Clinical; swab if severe, neonatal or not settling; check acuity and the cornea'],
  ['Bacterial: chloramphenicol drops / ointment if not settling; viral ("Apollo"): hygiene, cool compresses, no steroid drops; allergic / vernal (common in African children): antihistamine / mast-cell stabiliser drops, ophthalmology for vernal disease', 'Never steroid drops without slit-lamp examination; avoid traditional eye medicines', 'Red flags (pain, photophobia, reduced vision, ciliary flush, hazy cornea): same-day ophthalmology'],
  { icd10: 'H10.9', against: [
    s(`${EY}.eyx_pupil`, 'Fixed, mid-dilated, oval', 4, 'Fixed mid-dilated pupil — angle closure'),
    s(`${EY}.eyx_redness`, 'Around the cornea (ciliary flush)', 2, 'Ciliary flush — keratitis / uveitis / glaucoma'),
    s('c.ey_symptoms', 'Haloes around lights', 2, 'Haloes — angle closure'),
  ] }),
  R('acute_angle_closure', 'Acute angle-closure glaucoma (emergency — sight lost within hours)', [
    s('c.ey_symptoms', 'Haloes around lights', 3, 'Haloes around lights'),
    s('c.ey_symptoms', 'Headache with nausea / vomiting', 3, 'Headache with nausea / vomiting'),
    s('c.ey_symptoms', 'Pain (more than gritty)', 1, 'Severe eye pain'),
    s(`${EY}.eyx_pupil`, 'Fixed, mid-dilated, oval', 5, 'Fixed, mid-dilated pupil'),
    s(`${EY}.eyx_cornea`, 'Hazy / cloudy', 2, 'Hazy (oedematous) cornea'),
    s(`${EY}.eyx_ac`, 'Shallow', 3, 'Shallow anterior chamber'),
    s(`${EY}.eyx_iop`, '>29', 4, 'IOP 30 mmHg or more'),
    s(`${EY}.eyx_iop_digital`, 'Rock hard', 3, 'Rock-hard eye'),
    s(`${EY}.eyx_redness`, 'Around the cornea (ciliary flush)', 1, 'Ciliary flush'),
    s('c.ey_vision_onset', 'Sudden (seconds to hours)', 1, 'Sudden blurring'),
    d('age_over_40', 1, 'Over 40'),
  ], ['Intraocular pressure (tonometry); gonioscopy by ophthalmology'],
  ['Same-day / immediate ophthalmology; lie flat; IV or oral acetazolamide 500 mg, topical timolol and pilocarpine 2% (once the pressure is falling), apraclonidine; analgesia and antiemetic', 'Laser peripheral iridotomy to both eyes once settled', 'Avoid dilating drops and anticholinergics'],
  { icd10: 'H40.2', dangerous: true }),
  R('keratitis', 'Microbial keratitis / corneal ulcer (contact lenses, trauma, traditional eye medicine)', [
    s(`${EY}.eyx_cornea`, ['Ulcer / white infiltrate', 'Dendritic ulcer'], 5, 'Corneal ulcer / infiltrate / dendrite'),
    s('c.ey_tem', 'Yes', 2, 'Traditional eye medicine'),
    s('c.ey_contact_lens', 'Yes', 2, 'Contact lens wear'),
    s('c.ey_steroid_drops', 'Yes', 2, 'Steroid drops'),
    s('c.ey_symptoms', ['Pain (more than gritty)', 'Light hurts (photophobia)'], 1, 'Pain / photophobia'),
    s(`${EY}.eyx_ac`, 'Hypopyon', 3, 'Hypopyon'),
    s('c.ey_trauma', 'Blunt (fist, ball, whip, catapult)', 1, 'Vegetable / blunt trauma (fungal risk)'),
  ], ['Same-day ophthalmology: corneal scrape for Gram stain, KOH (fungal keratitis is common in Nigeria) and culture'],
  ['Intensive topical antibiotic (e.g. ofloxacin hourly) or natamycin for fungal; aciclovir ointment for a dendrite; NO steroid drops; stop contact lenses', 'Stop traditional eye remedies; urgent ophthalmology — perforation risk'],
  { icd10: 'H16.0', dangerous: true }),
  R('anterior_uveitis', 'Anterior uveitis (iritis)', [
    s('c.ey_symptoms', 'Light hurts (photophobia)', 2, 'Photophobia'),
    s(`${EY}.eyx_redness`, 'Around the cornea (ciliary flush)', 3, 'Ciliary flush'),
    s(`${EY}.eyx_ac`, ['Cells / flare', 'Hypopyon'], 4, 'Cells / flare in the anterior chamber'),
    s(`${EY}.eyx_pupil`, 'Small, irregular', 2, 'Small irregular pupil'),
    s('c.ey_risk', 'HIV', 1, 'HIV'),
  ], ['Slit lamp; investigate recurrent / bilateral disease (HLA-B27, syphilis, TB, HIV, sarcoidosis, onchocerciasis)'],
  ['Same-day ophthalmology: topical steroid and cycloplegic under specialist care; treat the cause'],
  { icd10: 'H20.0', dangerous: true }),
  R('chemical_eye_injury', 'Chemical eye injury (alkali worse than acid) — irrigate first', [
    s('c.ey_trauma', ['Chemical — alkali (cement, lime, relaxer, drain cleaner)', 'Chemical — acid (battery acid)'], 6, 'Chemical splash'),
    s(`${EY}.eyx_cornea`, 'Porcelain-white with limbal ischaemia (severe chemical)', 4, 'Limbal ischaemia'),
    s('c.ey_irrigated', ['Brief rinse only', 'Not irrigated'], 2, 'Not adequately irrigated'),
    s(`${EY}.eyx_ph`, '>7.5', 2, 'pH still raised'),
  ], ['Check the pH with litmus BEFORE and after irrigation; acuity after irrigation; evert the lids and sweep the fornices for particles (cement, lime)'],
  ['IRRIGATE IMMEDIATELY — before history or acuity — with at least 1–2 L of saline / Ringer lactate (or clean tap water) after topical anaesthetic, until the pH is 7–7.5 and stable for 30 minutes', 'Remove particles; then topical antibiotic, cycloplegic, and same-day ophthalmology (Roper-Hall / Dua grading)', 'Alkali (cement, lime, hair relaxer) and limbal whitening: emergency ophthalmology'],
  { icd10: 'T26.5', dangerous: true }),
  R('open_globe_injury', 'Open globe injury / intraocular foreign body', [
    s('c.ey_trauma', ['Sharp / penetrating', 'Hammering metal on metal / high-speed fragment'], 4, 'Penetrating or high-velocity injury'),
    s(`${EY}.eyx_open_globe`, 'Possible', 5, 'Open globe signs'),
    s(`${EY}.eyx_pupil`, 'Irregular / peaked (penetrating injury?)', 4, 'Peaked pupil'),
    ...VA_EITHER(1, 'Poor vision'),
  ], ['CT orbits (NOT MRI if metal is possible); do not measure the pressure or press on the eye'],
  ['Rigid shield (no pad, no pressure), nil by mouth, antiemetic, IV antibiotics (e.g. ciprofloxacin), tetanus prophylaxis; emergency ophthalmology for primary repair'],
  { icd10: 'S05.6', dangerous: true }),
  R('hyphaema', 'Traumatic hyphaema', [
    s(`${EY}.eyx_ac`, 'Hyphaema', 5, 'Blood in the anterior chamber'),
    s('c.ey_trauma', 'Blunt (fist, ball, whip, catapult)', 2, 'Blunt injury'),
    s('pmh.sickle_cell', 'Yes', 1, 'Sickle cell disease (pressure rises dangerously)'),
  ], ['Acuity, IOP, exclude open globe; sickle test in Black patients (raised-pressure risk)'],
  ['Ophthalmology the same day; rest with the head up, shield, topical steroid / cycloplegic per ophthalmology; avoid NSAIDs and aspirin; watch for rebleeding and raised pressure'],
  { icd10: 'H21.0', dangerous: true }),
  R('corneal_abrasion_fb', 'Corneal abrasion / corneal foreign body', [
    s(`${EY}.eyx_cornea`, ['Abrasion (stains with fluorescein)', 'Foreign body / rust ring'], 5, 'Fluorescein-staining abrasion / foreign body'),
    s('c.ey_symptoms', 'Gritty / itchy', 1, 'Foreign-body sensation'),
  ], ['Fluorescein; evert the upper lid; if a high-speed fragment is possible, exclude an intraocular foreign body (X-ray / CT)'],
  ['Remove a superficial foreign body (needle / cotton bud under anaesthetic drops); chloramphenicol ointment; review in 24–48 h; no repeated anaesthetic drops'],
  { icd10: 'S05.0' }),
  R('orbital_cellulitis', 'Orbital (post-septal) cellulitis — emergency', [
    s('c.ey_lids', 'Swollen lids with painful or restricted eye movement, or a bulging eye', 5, 'Painful / restricted movement or proptosis'),
    s(`${EY}.eyx_orbit`, ['Proptosis', 'Painful or restricted eye movement', 'Reduced vision or RAPD with lid swelling'], 5, 'Proptosis / ophthalmoplegia / reduced vision'),
    s('c.et_nose', 'Thick discoloured discharge with facial pain', 1, 'Sinusitis (the usual source)'),
    d('fever', 1, 'Fever'),
  ], ['Urgent CT orbits and sinuses with contrast (abscess, cavernous sinus thrombosis); FBC, blood cultures; check acuity, colour vision and pupils every few hours'],
  ['Admit; IV ceftriaxone + metronidazole (± vancomycin / flucloxacillin per guideline); same-day ophthalmology and ENT for drainage of a subperiosteal abscess or sinus'],
  { icd10: 'H05.0', dangerous: true }),
  R('preseptal_cellulitis', 'Preseptal (periorbital) cellulitis', [
    s('c.ey_lids', 'Swollen red lids, eye moves freely and painlessly', 4, 'Lid swelling with full painless eye movement'),
    s(`${EY}.eyx_orbit`, 'Lid swelling only, full painless movement', 4, 'Lid swelling only'),
  ], ['Check acuity, pupils and eye movements; CT if any orbital sign or no improvement in 24–48 h'],
  ['Oral co-amoxiclav; review in 24–48 hours; young children or unwell: IV antibiotics and admission'],
  { icd10: 'L03.213', against: [s(`${EY}.eyx_orbit`, ['Proptosis', 'Painful or restricted eye movement', 'Reduced vision or RAPD with lid swelling'], 5, 'Orbital signs — orbital cellulitis')] }),
  R('retinal_detachment', 'Retinal detachment', [
    s('c.ey_symptoms', 'Curtain or shadow over the vision', 5, 'Curtain / shadow'),
    s('c.ey_symptoms', 'Flashes / floaters', 2, 'New flashes / floaters'),
    s(`${EY}.eyx_fundus`, 'Retinal detachment', 5, 'Detachment seen'),
    s('c.ey_risk', 'Short sight (myopia)', 1, 'Myopia'),
  ], ['Dilated fundoscopy / ultrasound B-scan'],
  ['Same-day ophthalmology / vitreoretinal surgery (macula-on detachment is most urgent)'],
  { icd10: 'H33.0', dangerous: true }),
  R('crao', 'Central retinal artery occlusion ("eye stroke")', [
    s('c.ey_vision_onset', 'Sudden (seconds to hours)', 2, 'Sudden painless loss'),
    s(`${EY}.eyx_fundus`, 'Pale retina with a cherry-red spot', 5, 'Pale retina with a cherry-red spot'),
    s(`${EY}.eyx_pupil`, 'Relative afferent pupillary defect (RAPD)', 3, 'RAPD'),
    ...VA_EITHER(2, 'Vision counting fingers or worse'),
    d('age_over_50', 1, 'Over 50'),
  ], ['ESR / CRP at once (giant cell arteritis), BP, glucose, lipids, ECG (AF), carotid Doppler, echocardiogram — treat as a stroke'],
  ['Immediate ophthalmology and stroke pathway (thrombolysis within 4.5 h at stroke centres); high-dose steroid if giant cell arteritis is possible'],
  { icd10: 'H34.1', dangerous: true }),
  R('vitreous_haemorrhage', 'Vitreous haemorrhage (proliferative diabetic retinopathy, sickle retinopathy, trauma)', [
    s(`${EY}.eyx_fundus`, 'Vitreous haemorrhage (no view)', 5, 'No fundal view (vitreous haemorrhage)'),
    s('c.ey_symptoms', 'Flashes / floaters', 1, 'Shower of floaters'),
    s('c.ey_risk', ['Diabetes', 'Sickle cell disease'], 2, 'Diabetes / sickle cell disease'),
  ], ['B-scan ultrasound to exclude a retinal detachment'],
  ['Urgent ophthalmology: laser / anti-VEGF / vitrectomy; control glucose and BP'],
  { icd10: 'H43.1' }),
  R('optic_neuritis', 'Optic neuritis', [
    s('c.ey_vision_onset', 'Over days', 2, 'Vision loss over days'),
    s(`${EY}.eyx_pupil`, 'Relative afferent pupillary defect (RAPD)', 3, 'RAPD'),
    s('c.ey_symptoms', 'Pain (more than gritty)', 1, 'Pain on eye movement'),
    d('age_under_40', 1, 'Young adult'),
  ], ['MRI brain and orbits; colour vision; syphilis, HIV and TB tests; consider neuromyelitis optica (AQP4)'],
  ['Neuro-ophthalmology; IV methylprednisolone in selected cases'],
  { icd10: 'H46' }),
  R('cataract', 'Cataract', [
    s('c.ey_vision_onset', 'Gradual over months or years', 2, 'Gradual blurring'),
    s(`${EY}.eyx_lens`, 'Cataract', 5, 'Lens opacity'),
    s(`${EY}.eyx_fundus`, 'Absent / white red reflex', 2, 'Poor red reflex'),
    d('age_over_50', 1, 'Older age'),
  ], ['Acuity, red reflex, fundus (if visible); B-scan if no view; in a child: urgent paediatric ophthalmology (amblyopia)'],
  ['Small-incision cataract surgery with a lens implant when vision limits daily life (outreach programmes); child: urgent referral'],
  { icd10: 'H26.9' }),
  R('poag', 'Primary open-angle glaucoma (commoner and earlier in people of African descent)', [
    s(`${EY}.eyx_fundus`, 'Cup:disc 0.7 or more / notching (glaucoma?)', 4, 'Cupped / notched disc'),
    s(`${EY}.eyx_iop`, '>21', 3, 'IOP over 21 mmHg'),
    s('c.ey_risk', 'Glaucoma in the family', 2, 'Family history'),
    s(`${EY}.eyx_fields`, 'Defect', 2, 'Field defect'),
    d('age_over_40', 1, 'Over 40'),
  ], ['Tonometry, gonioscopy, optic disc assessment and visual fields (NICE NG81); screen first-degree relatives'],
  ['Ophthalmology: prostaglandin analogue drops (latanoprost) first line; laser (SLT) or trabeculectomy; adherence is critical — vision lost cannot be restored'],
  { icd10: 'H40.1' }),
  R('diabetic_retinopathy', 'Diabetic retinopathy / maculopathy', [
    s(`${EY}.eyx_fundus`, ['Diabetic retinopathy — non-proliferative', 'Diabetic retinopathy — proliferative / maculopathy'], 5, 'Diabetic retinopathy'),
    s('c.ey_risk', 'Diabetes', 2, 'Diabetes'),
    s('pmh.diabetes', 'Yes', 1, 'Diabetes'),
  ], ['Dilated fundoscopy / retinal photography yearly in all people with diabetes; HbA1c, BP, lipids, urine ACR'],
  ['Proliferative or maculopathy: urgent ophthalmology (laser, anti-VEGF); control glucose, BP and lipids'],
  { icd10: 'E11.3' }),
  R('hypertensive_retinopathy', 'Hypertensive retinopathy', [
    s(`${EY}.eyx_fundus`, 'Hypertensive retinopathy (haemorrhages, cotton-wool spots)', 4, 'Haemorrhages / cotton-wool spots'),
    s(`${EY}.eyx_fundus`, 'Papilloedema', 3, 'Papilloedema'),
    d('severe_hypertension', 2, 'BP 180/120 or more'),
  ], ['BP, U&E, urinalysis, ECG; papilloedema or haemorrhages with BP 180/120: hypertensive emergency work-up'],
  ['Retinal haemorrhages or papilloedema with severe hypertension: treat as a hypertensive emergency (controlled reduction, not abrupt)'],
  { icd10: 'H35.0' }),
  R('ophthalmia_neonatorum', 'Ophthalmia neonatorum (gonococcal / chlamydial conjunctivitis of the newborn)', [
    s('c.ey_newborn', 'Yes', 5, 'Newborn with eye discharge / swollen lids'),
    s('c.ey_symptoms', 'Sticky / purulent discharge', 2, 'Purulent discharge'),
  ], ['Gram stain and culture (gonococcus), chlamydia NAAT; test and treat the mother and partner'],
  ['Gonococcal: single dose of IM ceftriaxone by weight (cefotaxime if jaundiced / preterm) and frequent saline irrigation; chlamydial: oral erythromycin / azithromycin; same-day ophthalmology (corneal perforation risk)'],
  { icd10: 'P39.1', dangerous: true, maxAgeYears: 0 }),
  R('retinoblastoma', 'Retinoblastoma (white pupil / new squint in a young child)', [
    s('c.ey_white_pupil', 'Yes', 5, 'White pupil / squint reported'),
    s(`${EY}.eyx_pupil`, 'White pupil (leukocoria)', 5, 'Leukocoria'),
    s(`${EY}.eyx_fundus`, 'Absent / white red reflex', 3, 'Absent / white red reflex'),
  ], ['Red reflex test; dilated examination under anaesthesia and ultrasound / MRI by ophthalmology — no biopsy'],
  ['Urgent referral (within 2 weeks — sooner if a white reflex) to paediatric ophthalmology / oncology and the tumour board; late presentation with proptosis is common in Nigeria and still treatable'],
  { icd10: 'C69.2', dangerous: true, maxAgeYears: 6 }),
];

/** Batch 4b additions to existing ENT / neuro rules (applied in differentialsSpecialties.ts). */
export const HEAD_NECK_EXTENSIONS = {
  laryngeal_pathology: { supports: [
    s('c.et_hoarse', ['Over 3 weeks', 'With swallowing difficulty, neck lump or coughing blood'], 4, 'Hoarseness over 3 weeks (urgent laryngoscopy)'),
    s('c.et_smoke_alcohol', 'Yes', 1, 'Smoking / alcohol'),
  ], investigations: ['Laryngoscopy (nasendoscopy) for hoarseness over 3 weeks — urgent suspected cancer pathway if 45 or over (NICE NG12); chest X-ray (lung cancer, TB, recurrent laryngeal nerve)'] },
  upper_airway_obstruction: { supports: [
    s('exam.ent_exam.etx_airway', ['Inspiratory stridor', 'Biphasic stridor', 'Drooling / tripod position'], 4, 'Stridor / drooling / tripod'),
  ] },
  metastatic_neck_node: { supports: [
    s('c.et_neck_lump', ['Over 3 weeks', 'Hard, fixed or growing'], 3, 'Neck lump over 3 weeks / hard and fixed'),
    s('exam.ent_exam.etx_neck', 'Hard, fixed node or mass', 3, 'Hard fixed node'),
    s('c.et_hoarse', ['Over 3 weeks', 'With swallowing difficulty, neck lump or coughing blood'], 2, 'Persistent hoarseness'),
  ] },
  stroke: { supports: [
    s('exam.ent_exam.etx_hints', 'Central (normal head impulse, direction-changing nystagmus or skew) — stroke?', 4, 'Central HINTS'),
    s('c.et_vertigo', 'With headache, weakness, double vision, slurred speech or cannot walk', 3, 'Vertigo with neurological features'),
  ] },
  giant_cell_arteritis: { supports: [
    s('exam.eye_exam.eyx_pupil', 'Relative afferent pupillary defect (RAPD)', 2, 'RAPD'),
    s('c.ey_vision_onset', 'Sudden (seconds to hours)', 2, 'Sudden visual loss'),
  ] },
  meningitis: { supports: [s('c.et_ear_danger', 'Severe headache, drowsiness or neck stiffness', 2, 'Ear infection with meningeal symptoms')] },
};

