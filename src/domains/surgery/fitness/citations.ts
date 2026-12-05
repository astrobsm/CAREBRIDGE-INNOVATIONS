/**
 * Surgical Fitness Engine: every source a rule cites. Pure data.
 *
 * `verified` records how the rule was checked when the engine was written
 * (December 2026):
 *   primary    the guideline or paper text itself was read;
 *   secondary  a society summary, review, synopsis or calculator page was read
 *              (the primary text was paywalled or unreachable);
 *   knowledge  standard reference not re-read this time (owner to confirm);
 *   local      a unit / practice convention with no guideline number behind it
 *              (owner to confirm).
 */

export type Verification = 'primary' | 'secondary' | 'knowledge' | 'local';

export interface Citation {
  id: string;
  /** Short form shown beside a rule. */
  short: string;
  /** Full reference. */
  full: string;
  verified: Verification;
}

const C = (id: string, short: string, full: string, verified: Verification): Citation => ({ id, short, full, verified });

export const CITATIONS: Record<string, Citation> = Object.fromEntries([
  // ── Kidney ──
  C('ckdepi2021', 'CKD-EPI 2021 (Inker, NEJM 2021)', 'Inker LA et al. New creatinine- and cystatin C-based equations to estimate GFR without race. N Engl J Med 2021;385:1737–49 (race-free creatinine equation).', 'secondary'),
  C('kdigo2024', 'KDIGO 2024 CKD, Rec 1.2.4.1, PP 1.2.4.1–3', 'KDIGO 2024 Clinical Practice Guideline for the Evaluation and Management of CKD. Kidney Int 2024;105(4S):S117–S314. Rec 1.2.4.1 (use a validated eGFR equation), PP 1.2.4.2 (no race), PP 1.2.4.3 (validated paediatric equations); GFR categories G1–G5.', 'primary'),
  C('cockcroft1976', 'Cockcroft–Gault 1976', 'Cockcroft DW, Gault MH. Prediction of creatinine clearance from serum creatinine. Nephron 1976;16:31–41.', 'knowledge'),
  C('schwartz2009', 'Bedside Schwartz (Schwartz, JASN 2009)', 'Schwartz GJ et al. New equations to estimate GFR in children with CKD. J Am Soc Nephrol 2009;20:629–37 (eGFR = 0.413 × height cm / creatinine mg/dL; CKiD cohort 1–16 y, enzymatic creatinine).', 'primary'),
  C('kdigoAki2012', 'KDIGO AKI 2012, section 2.1', 'KDIGO Clinical Practice Guideline for Acute Kidney Injury. Kidney Int Suppl 2012;2:1–138. Staging: 1.5–1.9× / ≥0.3 mg/dL in 48 h; 2.0–2.9×; ≥3× or ≥4.0 mg/dL or RRT.', 'secondary'),
  // ── Cardiac ──
  C('esc2022', 'ESC 2022 non-cardiac surgery (Halvorsen)', 'Halvorsen S et al. 2022 ESC Guidelines on cardiovascular assessment and management of patients undergoing non-cardiac surgery. Eur Heart J 2022;43:3826–3924. Table 5 (surgical risk), ECG/biomarker/echo recommendations, Recommendation Table 23 (bradyarrhythmia), statins (continue I B; consider starting IIa C), ACEi/ARB withhold on the day (IIa B), β-blocker initiation not routine (III A), SGLT2i ≥3 days (IIa C), DAPT/PCI timing (6 months elective PCI, 12 months ACS; I A).', 'primary'),
  C('accaha2024', '2024 ACC/AHA perioperative (Thompson)', 'Thompson A et al. 2024 AHA/ACC/ACS/ASNC/HRS/SCA/SCCT/SCMR/SVM Guideline for Perioperative Cardiovascular Management for Noncardiac Surgery. Circulation 2024;150:e351–e442. Elevated risk ≥1% MACE; poor functional capacity <4 METs or DASI ≤34; BNP ≥92 / NT-proBNP ≥300 pg/mL; delay ≥60 days after MI; SGLT2i 3–4 days.', 'secondary'),
  C('lee1999', 'RCRI (Lee, Circulation 1999)', 'Lee TH et al. Derivation and prospective validation of a simple index for prediction of cardiac risk of major noncardiac surgery. Circulation 1999;100:1043–9.', 'knowledge'),
  C('drew2010', 'AHA/ACCF 2010 QT statement (Drew)', 'Drew BJ et al. Prevention of torsade de pointes in hospital settings. Circulation 2010;121:1047–60 (QTc >500 ms or rise >60 ms = high risk).', 'knowledge'),
  C('fda2012ondansetron', 'FDA 2012 ondansetron QT safety communication', 'US FDA Drug Safety Communication (June/Dec 2012): ondansetron dose-dependent QT prolongation; no single IV dose above 16 mg; avoid in congenital long QT; caution with electrolyte disturbance and other QT-prolonging drugs.', 'secondary'),
  C('escLipid2019', 'ESC/EAS 2019 dyslipidaemia', 'Mach F et al. 2019 ESC/EAS Guidelines for the management of dyslipidaemias. Eur Heart J 2020;41:111–88 (TG >10 mmol/L: pancreatitis risk).', 'knowledge'),
  C('friedewald1972', 'Friedewald 1972; Sampson (NIH) 2020', 'Friedewald WT et al. Clin Chem 1972;18:499–502 (invalid when TG ≥4.5 mmol/L). Sampson M et al. A new equation for calculation of LDL-C. JAMA Cardiol 2020;5:540–8 (valid to TG ~9 mmol/L).', 'knowledge'),
  // ── ASA ──
  C('asa2020', 'ASA Physical Status (examples amended 2020)', 'American Society of Anesthesiologists. Statement on ASA Physical Status Classification System (examples last amended 13 Dec 2020), reproduced in Can J Anesth 2025 Appendix 2.', 'primary'),
  // ── Bleeding / antithrombotics ──
  C('chest2022', 'CHEST 2022 perioperative antithrombotics (Douketis)', 'Douketis JD et al. Perioperative Management of Antithrombotic Therapy: An American College of Chest Physicians Clinical Practice Guideline. Chest 2022;162:e207–e243 (warfarin stop 5 days; DOAC 1–2 days, dabigatran 1–4 days by CrCl; no bridging for AF; continue aspirin; clopidogrel 5, ticagrelor 3–5, prasugrel 7 days).', 'secondary'),
  C('asra2018', 'ASRA antithrombotic guideline (4th ed. Horlocker 2018; 5th ed. Kopp 2025)', 'Horlocker TT et al. Regional anesthesia in the patient receiving antithrombotic or thrombolytic therapy: ASRA evidence-based guidelines (4th ed). Reg Anesth Pain Med 2018;43:263–309; Kopp SL et al. 5th ed., RAPM 2025 (doi 10.1136/rapm-2024-105766). INR normalised (≤1.4) before neuraxial; LMWH prophylactic 12 h / therapeutic 24 h; apixaban/rivaroxaban 72 h; dabigatran 72–120 h by CrCl; clopidogrel 5–7 d; ticagrelor 5–7 d; prasugrel 7–10 d.', 'secondary'),
  C('bsh2017plt', 'BSH 2017 platelet transfusion (Estcourt)', 'Estcourt LJ et al. Guidelines for the use of platelet transfusions. Br J Haematol 2017;176:365–94: major surgery >50 ×10⁹/L (1C); neurosurgery / posterior eye >100 (1C); epidural insertion or removal ≥80 (2C).', 'primary'),
  C('soap2021', 'SOAP 2021 neuraxial & thrombocytopenia (Bauer)', 'Bauer ME et al. Society for Obstetric Anesthesia and Perinatology interdisciplinary consensus statement on neuraxial procedures in obstetric patients with thrombocytopenia. Anesth Analg 2021;132:1531–44 (≥70 ×10⁹/L low risk).', 'secondary'),
  C('aabb2025plt', 'AABB/ICTMG 2025 platelets (Metcalf)', 'Metcalf RA et al. Platelet transfusion: 2025 AABB and ICTMG international clinical practice guidelines. JAMA 2025 (transfuse below 50 ×10⁹/L for major non-neuraxial surgery).', 'secondary'),
  C('isthBat2010', 'ISTH-BAT (Rodeghiero 2010)', 'Rodeghiero F et al. ISTH/SSC bleeding assessment tool. J Thromb Haemost 2010;8:2063–5 (structured bleeding history).', 'knowledge'),
  C('isthDic2001', 'ISTH overt DIC score (Taylor 2001)', 'Taylor FB et al. Towards definition, clinical and laboratory criteria, and a scoring system for DIC. Thromb Haemost 2001;86:1327–30. Platelets, fibrin marker, PT prolongation, fibrinogen; ≥5 = overt DIC.', 'secondary'),
  C('bshCoag2008', 'BCSH 2008 pre-operative bleeding assessment (Chee)', 'Chee YL et al. Guidelines on the assessment of bleeding risk prior to surgery or invasive procedures. Br J Haematol 2008;140:496–504 (bleeding history over routine screening; unexplained prolonged APTT needs investigation).', 'knowledge'),
  C('vitK', 'Warfarin reversal (BSH 2011 / CHEST 2012)', 'Keeling D et al. Guidelines on oral anticoagulation with warfarin, 4th ed. Br J Haematol 2011;154:311–24; Holbrook A et al. Chest 2012;141:e152S (oral vitamin K 1–5 mg for elective correction; PCC + IV vitamin K 5–10 mg for urgent reversal).', 'knowledge'),
  C('andrew1987', 'Neonatal coagulation (Andrew 1987/1988)', 'Andrew M et al. Development of the human coagulation system in the full-term infant. Blood 1987;70:165–72; healthy premature infant, Blood 1988;72:1651–7 (PT/APTT longer than adult values in early infancy).', 'knowledge'),
  // ── VTE ──
  C('caprini2005', 'Caprini 2005; ACCP 2012 (Gould)', 'Caprini JA. Thrombosis risk assessment as a guide to quality patient care. Dis Mon 2005;51:70–8; Gould MK et al. Prevention of VTE in nonorthopedic surgical patients. Chest 2012;141:e227S (0 very low, 1–2 low, 3–4 moderate, ≥5 high).', 'secondary'),
  C('ash2019', 'ASH 2019 surgical VTE prophylaxis (Anderson)', 'Anderson DR et al. American Society of Hematology 2019 guidelines for management of VTE: prevention of VTE in surgical hospitalized patients. Blood Adv 2019;3:3898–944 (Rec 1 pharmacological or mechanical; mechanical favoured when bleeding risk is high; Rec 17 LMWH or UFH in major general surgery).', 'primary'),
  C('nice89', 'NICE NG89 VTE (2018, updated 2019)', 'NICE NG89. Venous thromboembolism in over 16s: reducing the risk of hospital-acquired DVT or PE.', 'knowledge'),
  C('ashPaedProph2026', 'ASH/ISTH paediatric VTE prophylaxis guideline (2026)', 'ASH/ISTH guideline on prevention of VTE in hospitalised children (Blood Adv 2026): individual thrombosis and bleeding risk assessment for surgical children; against routine prophylaxis in several groups. The 2018 ASH paediatric guideline (Monagle) covers treatment only.', 'secondary'),
  C('ng158', 'NICE NG158 VTE diagnosis (2020, updated 2023)', 'NICE NG158. Venous thromboembolic diseases: diagnosis, management and thrombophilia testing. Two-level Wells (DVT likely ≥2; PE likely >4); D-dimer only when Wells "unlikely" (1.1.2, 1.1.21); consider age-adjusted threshold over 50 (1.1.14).', 'primary'),
  C('esc2019pe', 'ESC 2019 acute PE, age-adjusted D-dimer (IIa B)', 'Konstantinides SV et al. 2019 ESC Guidelines for acute pulmonary embolism. Eur Heart J 2020;41:543–603: age × 10 µg/L FEU above 50 (IIa B); Righini M et al. ADJUST-PE. JAMA 2014;311:1117–24.', 'secondary'),
  C('ddimerUnits', 'D-dimer units (FEU vs DDU)', 'FEU ≈ 1.74 × DDU (fibrinogen 340 kDa / D-dimer 195 kDa); "about 2×" is a rule of thumb. Use the assay\'s own validated cut-off where possible (CAP; ASH D-dimer FAQ).', 'secondary'),
  // ── Anaemia / blood ──
  C('who2024hb', 'WHO 2024 haemoglobin cut-offs', 'WHO guideline on haemoglobin cutoffs to define anaemia in individuals and populations. Geneva: WHO; 2024 (Tables 2–3).', 'primary'),
  C('munoz2017', 'International consensus on pre-op anaemia (Muñoz 2017)', 'Muñoz M et al. International consensus statement on the peri-operative management of anaemia and iron deficiency. Anaesthesia 2017;72:233–47 (investigate when expected blood loss >500 mL; ferritin <30 µg/L, or <100 with CRP >5 / TSAT <20%; treat to Hb ≥130 g/L; postpone major elective surgery to treat).', 'primary'),
  C('aabb2023rbc', 'AABB 2023 red cell transfusion', 'Carson JL et al. Red blood cell transfusion: 2023 AABB international guidelines. JAMA 2023;330:1892–902 (restrictive 7 g/dL; 8 g/dL in cardiovascular disease / orthopaedic surgery).', 'knowledge'),
  // ── Sickle cell ──
  C('bshScd2017', 'BSH 2016/17 transfusion in SCD Part II (Davis)', 'Davis BA et al. Guidelines on red cell transfusion in sickle cell disease Part II. Br J Haematol 2017;176:192–209 (transfuse SS before medium-risk surgery 1A; SC 1C; all genotypes before high-risk surgery 1C; simple transfusion if Hb <90 g/L to 100 g/L).', 'primary'),
  C('taps2013', 'TAPS trial (Howard, Lancet 2013)', 'Howard J et al. The Transfusion Alternatives Preoperatively in Sickle Cell Disease (TAPS) study. Lancet 2013;381:930–8 (HbSS/Sβ0, low/medium-risk surgery: simple transfusion if Hb <90 g/L, partial exchange if ≥90, target Hb 100 g/L).', 'secondary'),
  C('ash2020scd', 'ASH 2020 SCD transfusion (Chou)', 'Chou ST et al. ASH 2020 guidelines for sickle cell disease: transfusion support. Blood Adv 2020;4:327–55 (pre-op transfusion for GA >1 h, conditional; exchange if baseline Hb high; extended Rh C/E and K matching).', 'primary'),
  C('nhlbi2014', 'NHLBI 2014 SCD expert panel', 'Yawn BP et al. Management of sickle cell disease: summary of the 2014 evidence-based report by expert panel members. JAMA 2014;312:1033–48 (transfuse HbSS to Hb 10 g/dL before GA surgery; HbSC/Sβ+ individualised by a specialist).', 'secondary'),
  // ── HIV ──
  C('nysdohPeriop', 'NYSDOH AIDS Institute perioperative guideline', 'NYSDOH AIDS Institute Clinical Guidelines: Perioperative care in adults with HIV (hivguidelines.org): VL <200 and CD4 >200 → manage as without HIV (A2); elective surgery with VL ≥200 or CD4 ≤200 → consult HIV provider (A3); never delay emergency surgery; continue ART; Table 1 interactions.', 'primary'),
  C('liverpoolHiv', 'University of Liverpool HIV Drug Interactions', 'University of Liverpool HIV Drug Interactions database (hiv-druginteractions.org). Check every combination there; the engine flags only common peri-operative ones.', 'knowledge'),
  C('whoHiv2021', 'WHO consolidated HIV guidelines 2021', 'WHO. Consolidated guidelines on HIV prevention, testing, treatment, service delivery and monitoring, 2021 (PEP within 72 h).', 'knowledge'),
  C('ndpa2023', 'Nigeria Data Protection Act 2023', 'Nigeria Data Protection Act 2023, s.30 (health data is sensitive personal data).', 'knowledge'),
  // ── Diabetes / steroids ──
  C('cpoc2021dm', 'CPOC 2021 perioperative diabetes', 'Centre for Perioperative Care. Guideline for perioperative care for people with diabetes mellitus undergoing elective and emergency surgery, 2021 (HbA1c ≤69 mmol/mol (8.5%); CBG 6–10, up to 12 mmol/L; SGLT2i omit day before and day of surgery; metformin usually continued).', 'primary'),
  C('ada2025', 'ADA Standards of Care 2025/2026, section 16', 'American Diabetes Association. Diabetes Care in the Hospital: Standards of Care in Diabetes—2025. Diabetes Care 2025;48(Suppl 1):S321 (A1C <8% where possible; glucose 100–180 mg/dL; metformin held on the day; SGLT2i 3–4 days; basal insulin 75–80%).', 'primary'),
  C('sglt2uk2025', 'UK SGLT2i consensus 2025 (El-Boghdadly)', 'El-Boghdadly K et al. Perioperative management of SGLT2 inhibitors: multisociety consensus. Anaesthesia 2025 (omit day before and day of surgery; restart when eating normally, ketones <0.6 mmol/L).', 'primary'),
  C('woodcock2020', 'Peri-operative steroids (Woodcock, Anaesthesia 2020)', 'Woodcock T et al. Guidelines for the management of glucocorticoids during the peri-operative period for patients with adrenal insufficiency. Anaesthesia 2020;75:654–63 (≥5 mg prednisolone ≥4 weeks; hydrocortisone 100 mg at induction then 200 mg/24 h).', 'primary'),
  // ── Respiratory ──
  C('ariscat2010', 'ARISCAT (Canet, Anesthesiology 2010)', 'Canet J et al. Prediction of postoperative pulmonary complications in a population-based surgical cohort. Anesthesiology 2010;113:1338–50 (<26 low, 26–44 intermediate, ≥45 high).', 'secondary'),
  C('stopbang', 'STOP-Bang (Chung)', 'Chung F et al. STOP-Bang questionnaire (stopbang.ca): 0–2 low, 3–4 intermediate, 5–8 high OSA risk.', 'primary'),
  C('whoTobacco2020', 'WHO 2020 tobacco and surgery', 'WHO, University of Newcastle, FDI, ICN. Tobacco and postsurgical outcomes, 2020 (stop ≥4 weeks before; each extra smoke-free week improves outcomes).', 'secondary'),
  C('vonUngern2010', 'URTI and PRAE in children (von Ungern-Sternberg, Lancet 2010)', 'von Ungern-Sternberg BS et al. Risk assessment for respiratory complications in paediatric anaesthesia. Lancet 2010;376:773–83 (URTI within 2 weeks RR 2.34).', 'secondary'),
  C('cote1995', 'Post-op apnoea in ex-premature infants (Coté 1995)', 'Coté CJ et al. Postoperative apnea in former preterm infants after inguinal herniorrhaphy: a combined analysis. Anesthesiology 1995;82:809–22 (risk <1% only from ~54–56 weeks PCA; monitoring to 60 weeks is common consensus).', 'knowledge'),
  C('aha2021ie', 'AHA 2021 infective endocarditis prevention (Wilson)', 'Wilson WR et al. Prevention of viridans group streptococcal infective endocarditis: AHA scientific statement. Circulation 2021;143:e963 (Table 3 highest-risk conditions); 2007 AHA guidance on infected skin/musculoskeletal procedures.', 'primary'),
  // ── Fasting / ERAS / nutrition ──
  C('asaFasting2023', 'ASA 2023 fasting; ESPEN 2025 Rec 2', 'Joshi GP et al. 2023 ASA practice guidelines for preoperative fasting: carbohydrate-containing clear liquids. Anesthesiology 2023;138:132–51; ESPEN 2025 Rec 2 (clear fluids to 2 h, solids to 6 h).', 'secondary'),
  C('esaic2022paed', 'ESAIC 2022 paediatric fasting (Frykholm)', 'Frykholm P et al. Pre-operative fasting in children: a guideline from the ESAIC. Eur J Anaesthesiol 2022;39:4–25 (6-4-3-1: solids 6 h, formula/milk 4 h, breast milk 3 h, clear fluids 1 h).', 'secondary'),
  C('espen2025', 'ESPEN 2025 clinical nutrition in surgery (Weimann)', 'Weimann A et al. ESPEN practical guideline: Clinical nutrition in surgery — update 2025. Clin Nutr 2025;53:222–61 (Rec 9 start nutrition if not eating ≥5 days or intake <50% for >7 days; Rec 20 severe malnutrition → pre-op nutrition even if surgery is delayed, 10–14 days; Rec 19/25 immunonutrition; Rec 3 carbohydrate loading; Rec 28 early enteral; Rec 33 follow-up after discharge).', 'primary'),
  C('glim2019', 'GLIM 2019 (Cederholm)', 'Cederholm T et al. GLIM criteria for the diagnosis of malnutrition. Clin Nutr 2019;38:1–9.', 'secondary'),
  C('cg32', 'NICE CG32 nutrition support (2006, updated 2017)', 'NICE CG32. Nutrition support for adults. Box 1 refeeding risk; 1.4.7 start ≤10 kcal/kg/day (5 kcal/kg in extreme), thiamine 200–300 mg daily; daily K/PO4/Mg while at risk.', 'primary'),
  C('epuap2019', 'EPUAP/NPIAP/PPPIA 2019 nutrition', 'EPUAP/NPIAP/PPPIA. Prevention and Treatment of Pressure Ulcers/Injuries: Clinical Practice Guideline 2019 (30–35 kcal/kg/day; protein 1.2–1.5 g/kg/day; adequate fluid).', 'primary'),
  C('whoSam2023', 'WHO 2013/2023 acute malnutrition in children', 'WHO guideline on the prevention and management of wasting and nutritional oedema in infants and children under 5 years, 2023 (SAM: WHZ < −3, MUAC <115 mm or bilateral oedema; MAM: WHZ −3 to −2 or MUAC 115–124 mm).', 'secondary'),
  C('nice29', 'NICE NG29 IV fluids in children (2015, updated 2020)', 'NICE NG29. Intravenous fluid therapy in children and young people in hospital (Holliday–Segar maintenance; isotonic fluids).', 'knowledge'),
  C('bnfc', 'BNF for Children', 'BNF for Children (current edition): paracetamol 15 mg/kg 6-hourly (max 60 mg/kg/day, not over 4 g); ibuprofen 5–10 mg/kg 6–8-hourly (max 30 mg/kg/day) from 3 months.', 'knowledge'),
  // ── Frailty / elderly ──
  C('cpocFrailty2021', 'CPOC/BGS 2021 perioperative frailty', 'Centre for Perioperative Care & British Geriatrics Society. Guideline for perioperative care for people living with frailty undergoing elective and emergency surgery, 2021 (Rec 3 CFS for all over 65; Rec 4 CFS ≥5 → CGA and optimisation; Rec 5 cognition assessment; daily 4AT).', 'primary'),
  C('rockwoodCfs', 'Clinical Frailty Scale v2.0 (Rockwood)', 'Rockwood K, Theou O. Using the Clinical Frailty Scale in allocating scarce health care resources. Can Geriatr J 2020;23:210–5 (CFS 1–9; ≥5 frail by convention).', 'secondary'),
  C('cg103', 'NICE CG103 delirium (2010, updated 2023)', 'NICE CG103. Delirium: prevention, diagnosis and management in hospital and long-term care. Rec 1.2.1 risk: age ≥65, cognitive impairment/dementia, current hip fracture, severe illness.', 'primary'),
  C('esaic2024delirium', 'ESAIC 2024 postoperative delirium (Aldecoa)', 'Aldecoa C et al. Update of the ESAIC evidence-based and consensus-based guideline on postoperative delirium in adult patients. Eur J Anaesthesiol 2024;41:81–108 (screening, avoid benzodiazepines, multicomponent prevention). Text not reachable: recommendations unverified.', 'knowledge'),
  C('the4at', '4AT', '4AT rapid assessment test for delirium (the4at.com): ≥4 possible delirium; 1–3 possible cognitive impairment.', 'knowledge'),
  C('ng45', 'NICE NG45 routine pre-op tests (2016)', 'NICE NG45. Routine preoperative tests for elective surgery (FBC, kidney function and ECG by surgery grade and ASA; pregnancy: ask, test with consent if any doubt; HbA1c if none in 3 months).', 'primary'),
  // ── Wound / SSI ──
  C('who2018ssi', 'WHO 2016/2018 SSI guidelines', 'WHO. Global guidelines for the prevention of surgical site infection, 2nd ed. 2018 (no hair removal or clippers; antibiotic prophylaxis within 120 min; nutrition for underweight major surgery; glucose control; normothermia; do not stop immunosuppressants).', 'secondary'),
  C('ng125', 'NICE NG125 SSI (2019, updated 2020)', 'NICE NG125. Surgical site infections: prevention and treatment.', 'primary'),
  // ── Vascular / diabetic foot ──
  C('iwgdf2023', 'IWGDF/ESVS/SVS 2023 PAD in diabetes (Fitridge)', 'Fitridge R et al. Intersocietal guideline on the diagnosis, prognosis and management of PAD in people with diabetes and a foot ulcer (IWGDF/ESVS/SVS 2023). Rec 2/4 (ABI 0.9–1.3, TBI ≥0.70 and triphasic/biphasic waveforms make PAD less likely); Rec 6–8 (toe pressure ≥30, TcPO2 ≥25 mmHg predict healing); Rec 12–14 (urgent referral: ABI <0.4, ankle <50, toe <30 or TcPO2 <30 mmHg, monophasic/absent waveforms; infection with PAD).', 'primary'),
  C('wifi2014', 'SVS WIfI (Mills, J Vasc Surg 2014)', 'Mills JL et al. The SVS lower extremity threatened limb classification system: risk stratification based on Wound, Ischemia, and foot Infection (WIfI). J Vasc Surg 2014;59:220–34 (Tables 3–5).', 'primary'),
  C('esc2024pad', 'ESC 2024 peripheral arterial and aortic diseases', 'Mazzolai L et al. 2024 ESC Guidelines for the management of peripheral arterial and aortic diseases. Eur Heart J 2024;45:3538 (ABI ≤0.90 diagnostic; ≥1.40 non-compressible).', 'secondary'),
  C('iwgdfInfection2023', 'IWGDF/IDSA 2023 diabetic foot infection', 'Senneville É et al. IWGDF/IDSA guidelines on the diagnosis and treatment of diabetes-related foot infections 2023 (grades 1 uninfected – 4 severe; urgent surgery for severe infection, abscess, gangrene or necrotising infection).', 'knowledge'),
  C('kdigoProtein', 'KDIGO 2024 CKD Rec 3.3.1.1; KDOQI 2020 nutrition', 'KDIGO 2024 CKD guideline Rec 3.3.1.1 (protein 0.8 g/kg/day in G3–G5 not on dialysis); Ikizler TA et al. KDOQI clinical practice guideline for nutrition in CKD: 2020 update. Am J Kidney Dis 2020;76(3 Suppl 1):S1–S107 (maintenance dialysis 1.0–1.2 g/kg/day).', 'knowledge'),
  // ── Local conventions ──
  C('localElectrolytes', 'Accepted practice — no formal guideline', 'No formal guideline sets electrolyte thresholds for elective surgery (NICE NG45 has none). K⁺ <3.0 or >6.0 and Na⁺ <125 or >155 mmol/L to postpone are common practice; ESC 2022 asks for hypokalaemia/hypomagnesaemia to be corrected in good time. Thresholds confirmed by the practice on 5 Dec 2026.', 'local'),
  C('localStaleness', 'Practice convention: result windows', 'How old a result may be before it is called stale is the practice\'s convention (NICE NG45: HbA1c within 3 months, ECG within 12 months; NYSDOH: VL within 6 months, CD4 within 12). Routine bloods (FBC, clotting, U&E) within 14 days, confirmed by the practice on 5 Dec 2026.', 'local'),
  C('apls', 'APLS normal paediatric values', 'Advanced Paediatric Life Support (APLS, 6th ed., 2016): normal heart rate, respiratory rate and systolic BP by age.', 'knowledge'),
  C('hivPep', 'PEP after occupational exposure', 'WHO/UNAIDS: start post-exposure prophylaxis as soon as possible, ideally within 2 h and no later than 72 h.', 'knowledge'),
].map(c => [c.id, c]));

export function cite(id: string): Citation {
  return CITATIONS[id] ?? { id, short: id, full: `Unknown source ${id}`, verified: 'local' };
}

export const VERIFICATION_LABEL: Record<Verification, string> = {
  primary: 'checked against the guideline text',
  secondary: 'checked against a summary of the guideline',
  knowledge: 'standard reference, not re-read',
  local: 'practice convention: owner to confirm',
};
