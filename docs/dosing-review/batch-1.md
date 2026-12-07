# Dosing batch 1 — for the owner's review

**The owner checks every line below before this is merged.** Every dose is a
suggestion the prescriber can edit, but a wrong suggestion still gets used, so
each line needs a tick or a correction.

How these were written: the doses were entered from the references named in
the Source column, following the conventions of the existing dosing files
(`src/data/dosing/*.ts`). They were **not** checked line by line against a
printed or online copy of each reference during this work — that check is this
review. No page numbers or URLs are given because none were verified. Lines
marked **⚠ CHECK** are the ones most likely to need correcting; the same
places carry a `// CHECK:` comment in the code, and those comments also
appear in the app under Settings → Owner sign-off (section E, dose auto-fill
checks), where they can be answered one by one.

## Decisions of 7 Dec 2026

The owner asked for the ⚠ items to be decided. Each decided line below says
"Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation)". The 12 `// CHECK:` comments still in the code are the items left open
(kidney/liver wording kept on the sign-off list on purpose, cefazolin/cefoxitin
kidney thresholds, droperidol's 625-microgram limit, the micro-enema lower age,
and the children's use of Daktacort and Canesten HC).

| # | Decision | What changed |
|---|---|---|
| 1 | Rocuronium, vecuronium, sugammadex caps kept | Each note now says the cap is a practice cap, not a BNF figure; rocuronium and vecuronium: dose obese patients by ideal/adjusted body weight per local anaesthetic practice; sugammadex: actual body weight per the SPC |
| 2 | Ropivacaine 3 mg/kg, max 200 mg kept | Note cites the BNF 200 mg surgical-infiltration maximum |
| 3 | Levobupivacaine 2 mg/kg, absolute cap 150 mg | Already 150 mg; no dose change |
| 4 | Dalteparin 5000 units default kept | Note cites NICE NG89 as the standard prophylactic dose; 2500 units stays in the note |
| 5 | One SGLT2 rule | Canagliflozin, empagliflozin and dapagliflozin all say: stop at least 3 days before surgery (ertugliflozin 4 days), restart when eating and drinking normally and well hydrated, check ketones if unwell (US FDA labels); each note gives CPOC's shorter rule as the alternative |
| 6 | Teicoplanin by weight | The data format holds an adult mg/kg dose with a cap, so it is now **6 mg/kg once daily, capped at 800 mg a dose** (400 mg for 70 kg); the 12-hourly loading × 3 is in the note |
| 7 | Procaine benzylpenicillin (WHO), cefazolin/cefoxitin child doses (ASHP), calcium chloride child dose (APLS), cefaclor BNFc bands accepted | ⚠ removed; CHECK comments removed |
| 8 | Droperidol default 625 micrograms | Note now says 1.25 mg is the maximum single dose; QT caution kept |
| 9 | Shared-record lines | **Indomethacin (Tocolytic)** no longer finds the NSAID record anywhere in the app: blank dose with "Obstetric dosing — prescribe per obstetric protocol." **Minocycline on the skin (acne) list** is blank in the pharmacy quick-pick with "Acne dosing differs from the infection dose — enter the dose yourself and check it." (the prescribing form's free search, which does not know the list, still shows the infection dose with the acne note). **Temazepam Premed** keeps the record, note "Premedication: 10–20 mg 1 hour before surgery" |
| 10 | Conservative kidney/liver wording | Oxycodone, tapentadol, dexketoprofen, lercanidipine, tinzaparin (caution under eGFR 30 with anti-Xa monitoring), minocycline (liver line added): reduce/avoid in severe impairment; CHECK comments kept so they stay on the owner sign-off list |

## Where this batch came from

Of the 1,843 drug lines in the pharmacy formulary (`src/data/bnfMedicationDatabase.ts`),
1,185 had no dosing entry, so the pharmacy quick-pick left the dose blank
("Not in the dosing list"). By formulary category, before → after this batch:

| Formulary category | Missing before | Missing after |
|---|---|---|
| Gastro-intestinal | 29 of 74 | 26 |
| Cardiovascular | 49 of 112 | 40 |
| Respiratory | 35 of 73 | 35 |
| Central nervous system | 104 of 175 | 97 |
| Infections | 141 of 256 | 135 |
| Endocrine | 140 of 192 | 132 |
| Obstetrics, gynaecology & urinary | 77 of 120 | 75 |
| Malignant disease & immunosuppression | 168 of 169 | 168 |
| Nutrition & blood | 97 of 154 | 92 |
| Musculoskeletal & joint | 82 of 117 | 77 |
| Eye | 68 of 103 | 68 |
| Ear, nose & oropharynx | 28 of 57 | 27 |
| Skin | 73 of 112 | 67 |
| Immunological products & vaccines | 47 of 50 | 47 |
| Anaesthesia | 47 of 79 | 37 |
| **Total** | **1,185** | **1,123** |

62 formulary lines now find a dosing record (one medicine is often listed in
several categories). One of them, *Ketoprofen Gel*, finds the ketoprofen record
but the record has no topical dose, so that line still shows "Not in the dosing
list".

## Selection rule

A drug was added in this batch if **all** of these held:

1. It is used in a plastic / reconstructive or general surgical practice in
   Nigeria: perioperative analgesia, surgical antibiotic prophylaxis and
   skin/soft-tissue infection, VTE prophylaxis and antiplatelets, antiemetics,
   anaesthesia adjuncts and reversal, wound and peri-wound skin care, IV
   fluids, or a common chronic medicine patients arrive on (blood pressure,
   lipids, diabetes, sleep).
2. It has one standard adult dose in the BNF / BNFc / WHO Model Formulary (or,
   for surgical prophylaxis, the ASHP/IDSA/SIS/SHEA guideline) that the dosing
   schema can hold for the formulary's route — not a titrated infusion, not a
   regimen of different doses, not a dose that depends on an indication the
   quick-pick cannot tell apart.
3. Adding it does not give a wrong dose to another formulary line that resolves
   to the same name (for example, "Sodium Citrate" would also catch the
   urology "Sodium Citrate (Stones)" line).

A children's dose was entered only where the BNFc (or WHO / APLS) gives a
standard one; otherwise the child gets a blank dose, as before. The adult dose
is never used for a child.

## The doses

Adult dose is the default suggested (the record also offers the other strengths
and frequencies). "Child" is the default for 1 month to 15 years; "none" means a
child gets a blank dose. "Avoid" means a child gets a blank dose with the
reason shown.

### Analgesics and NSAIDs (`analgesics.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Oxycodone (oral, immediate release) | 5 mg 6 hourly (4–6 hourly), 3 days | none | Reduce the starting dose, increase slowly; avoid in severe impairment (liver: avoid moderate–severe) | BNF, Oxycodone hydrochloride monograph | Conservative wording decided 7 Dec; kept on the sign-off list |
| Buprenorphine (sublingual) | 200 micrograms 8 hourly (200–400 micrograms 6–8 hourly), 3 days | none | none entered (hepatic: reduce/avoid in severe) | BNF, Buprenorphine monograph | Patches not covered (transdermal route left blank) |
| Nalbuphine (IV, IM, SC) | 10 mg 6 hourly (10–20 mg per 70 kg every 3–6 h), 2 days | none | none entered | BNF, Nalbuphine hydrochloride monograph | ⚠ CHECK: no renal/hepatic advice entered |
| Tapentadol (oral, immediate release) | 50 mg 6 hourly; max 700 mg day 1, then 600 mg/day | none | Avoid in severe impairment (eGFR < 30) | BNF, Tapentadol monograph; Palexia SmPC (hepatic) | Conservative wording decided 7 Dec; kept on the sign-off list |
| Ketoprofen (oral) | 50 mg 8 hourly; max 200 mg/day | avoid (not licensed) | NSAID: avoid if eGFR < 30 | BNF, Ketoprofen monograph | |
| Ketoprofen (IM) | 100 mg 12 hourly; max 200 mg/day, ≤ 3 days | avoid | as above | BNF, Ketoprofen monograph | ⚠ CHECK the injection is still listed/available |
| Indometacin (oral) | 25 mg 8 hourly; max 200 mg/day | none | NSAID | BNF, Indometacin monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): the obstetric "Indomethacin (Tocolytic)" line is unlinked — blank dose, "Obstetric dosing — prescribe per obstetric protocol." |
| Indometacin (rectal) | 100 mg at night; max 150–200 mg/day all routes | none | NSAID | BNF, Indometacin monograph | |
| Dexketoprofen (oral) | 25 mg 8 hourly; max 75 mg/day | avoid | NSAID | BNF, Dexketoprofen monograph; Keral SmPC | Conservative kidney/liver wording decided 7 Dec; kept on the sign-off list with the 50 mg/day starting limit |
| Dexketoprofen (IV, IM) | 50 mg 8 hourly; max 150 mg/day, ≤ 2 days | avoid | NSAID | BNF, Dexketoprofen monograph | |
| Parecoxib (IV, IM) | 40 mg 12 hourly (40 mg then 20–40 mg 6–12 hourly); max 80 mg/day, 3 days | avoid | NSAID | BNF, Parecoxib monograph | Older person < 50 kg: 20 mg, max 40 mg/day |

### Antibiotics (`antiinfectives.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Cefazolin (IV) | **Surgical prophylaxis default:** 2 g once before incision; 3 g if ≥ 120 kg; re-dose after 4 h. Treatment 1–2 g 8 hourly offered | 30 mg/kg once, **max 2 g** | Single dose: no change; repeated doses: lengthen interval if eGFR < 55 | ASHP/IDSA/SIS/SHEA guideline on surgical antimicrobial prophylaxis (2013); cefazolin SmPC (treatment, renal) | Child dose (ASHP): Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation). ⚠ CHECK renal threshold (still open) |
| Cefoxitin (IV) | **Prophylaxis default:** 2 g once; re-dose after 2 h. Treatment 1–2 g 6–8 hourly | 40 mg/kg once, **max 2 g** | as cefazolin, threshold eGFR < 50 | ASHP/IDSA/SIS/SHEA 2013; cefoxitin SmPC | Child dose (ASHP): Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation). ⚠ CHECK renal threshold and availability in Nigeria (still open) |
| Cefaclor (oral) | 250 mg 8 hourly, 7 days; max 4 g/day | By age: 1–11 months 62.5 mg; 1–4 y 125 mg; 5–11 y 250 mg; 12–15 y 250 mg; 8 hourly | none entered | BNF and BNFc, Cefaclor monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): accepted |
| Procaine benzylpenicillin (IM) | 1.2 g (1.2 million units) once daily, 10 days | 50 mg/kg (50,000 units/kg) once daily, **max 1.2 g** | β-lactam: reduce if eGFR < 30 | WHO Model Formulary; WHO Pocket Book of Hospital Care for Children | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): accepted (WHO; not a BNF drug); course length depends on infection |
| Minocycline (oral) | 100 mg 12 hourly, 7 days; max 200 mg/day | 12–15 y: 100 mg 12 hourly; under 12: avoid (teeth) | Caution; avoid in severe (liver: same) | BNF and BNFc, Minocycline monograph | Conservative wording decided 7 Dec; kept on the sign-off list. Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): the skin (acne) line is blank in the quick-pick (acne dosing differs) |
| Teicoplanin (IV) | **6 mg/kg once daily, cap 800 mg a dose** (practice cap; 400 mg for 70 kg); loading 6 mg/kg 12-hourly × 3 in the note | none | From day 4: eGFR 30–80 half dose; < 30 one third | BNF, Teicoplanin monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation) |

### Anticoagulants, blood pressure, lipids (`cardiovascular.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Dalteparin (SC) | **5000 units once daily** (high-risk surgical prophylaxis), 7 days; moderate risk 2500 units in the note; treatment 200 units/kg in the note | none | eGFR < 30: anti-Xa, reduce | BNF, Dalteparin sodium monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 5000 units default (NICE NG89 standard prophylactic dose); 2500 units in the note |
| Tinzaparin (SC) | 3500 units once daily (general surgery prophylaxis), 7 days | none | eGFR < 30: caution, monitor anti-Xa | BNF, Tinzaparin sodium monograph | Conservative wording decided 7 Dec; kept on the sign-off list |
| Prasugrel (oral) | 10 mg once daily; **5 mg if < 60 kg** (weight band); 60 mg loading in the note | none | none (hepatic: avoid severe) | BNF, Prasugrel monograph | Older person ≥ 75 y: 5 mg (note only — the engine's older-person note shows from 65) |
| Nebivolol (oral) | 5 mg once daily; max 10 mg | none | Start 2.5 mg | BNF, Nebivolol monograph | |
| Lercanidipine (oral) | 10 mg once daily; max 20 mg | none | Avoid in severe impairment (eGFR < 30) | BNF, Lercanidipine hydrochloride monograph | Conservative wording decided 7 Dec; kept on the sign-off list |
| Clonidine (oral) | 50 micrograms 8 hourly; max 1.2 mg/day | none | Caution; start low | BNF, Clonidine hydrochloride monograph | |
| Prazosin (oral) | 500 micrograms 12 hourly; max 20 mg/day | none | Moderate–severe: start 500 micrograms once daily | BNF, Prazosin monograph | The urology "Prazosin (BPH)" line shares this starting dose (BPH: 500 micrograms twice daily) |
| Pravastatin (oral) | 40 mg at night | none | Moderate–severe: start 10 mg | BNF, Pravastatin sodium monograph | |
| Ezetimibe (oral) | 10 mg once daily | none | none | BNF, Ezetimibe monograph | |

### Diabetes and hypoglycaemia (`endocrine.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Repaglinide (oral) | 500 micrograms before each main meal; max 4 mg a dose, 16 mg/day | none | Titrate carefully | BNF, Repaglinide monograph | |
| Saxagliptin (oral) | 5 mg once daily | none | eGFR < 45: 2.5 mg; avoid on dialysis | BNF, Saxagliptin monograph | |
| Alogliptin (oral) | 25 mg once daily | none | eGFR 30–50: 12.5 mg; < 30: 6.25 mg | BNF, Alogliptin monograph | |
| Canagliflozin (oral) | 100 mg each morning; max 300 mg | none | eGFR < 60: max 100 mg; do not start if < 30 | BNF, Canagliflozin monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): one rule for all SGLT2 drugs — stop at least 3 days before surgery (US FDA labels), restart when eating, drinking and well hydrated, check ketones if unwell; CPOC's shorter rule in the note |
| Glucagon (SC, IM, IV) | 1 mg once | **< 25 kg: 500 micrograms; ≥ 25 kg: 1 mg** (by age if no weight: < 8 y 500 micrograms) | none | BNF and BNFc, Glucagon monograph | The anaesthesia "antidotes" line gets this hypoglycaemia dose; note says beta-blocker poisoning needs a different dose |

### Antiemetic and laxatives (`gi.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Droperidol (IV) | 625 micrograms once (625 micrograms–1.25 mg), repeat 6 hourly | 2–15 y: 20 micrograms/kg, **max 1.25 mg**; under 2: avoid | Max 625 micrograms a dose | BNF and BNFc, Droperidol monograph | Default 625 micrograms, 1.25 mg max single dose in the note, QT caution kept: Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation). ⚠ CHECK the 625-microgram limit for kidney, liver and older patients (still open) |
| Magnesium hydroxide (oral) | 30 mL at night (30–45 mL) | none | Avoid in severe | BNF, Magnesium hydroxide monograph | |
| Sodium picosulfate (oral) | 5 mg at night (5–10 mg) | none | none | BNF, Sodium picosulfate monograph | |
| Sodium citrate micro-enema (Microlax) | 1 enema (5 mL) once | 3–15 y: 1 enema (5 mL); under 3: avoid | none | BNF and BNFc, Sodium citrate (rectal) | ⚠ CHECK BNFc lower age |

### Anaesthesia, resuscitation, fluids (`emergency.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Plasma-Lyte 148 (IV) | 1000 mL 8 hourly (as Hartmann's) | 10 mL/kg bolus, **max 500 mL** | Contains K 5 mmol/L | NICE NG29 (children's IV fluids), NICE CG174 (adult IV fluids); mirrors the existing Ringer Lactate entry | |
| Rocuronium (IV) | 0.6 mg/kg once, **cap 100 mg** | 0.6 mg/kg, **cap 100 mg** | Longer action: monitor block | BNF and BNFc, Rocuronium bromide monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): cap kept, labelled "practice cap, not a BNF figure"; obese patients by ideal/adjusted body weight |
| Vecuronium (IV) | 0.1 mg/kg once, **cap 10 mg** | none | Longer action | BNF, Vecuronium bromide monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): cap kept, labelled as a practice cap; obese patients by ideal/adjusted body weight |
| Sugammadex (IV) | 2 mg/kg once (routine reversal), **cap 400 mg**; 4 and 16 mg/kg in the note | 2–15 y: 2 mg/kg, cap 400 mg; under 2: avoid | Avoid if eGFR < 30 | BNF and BNFc, Sugammadex monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): cap kept, labelled as a practice cap; actual body weight per the SPC. ⚠ The children's lower age limit was not decided |
| Ropivacaine (infiltration) | up to 3 mg/kg, **max 200 mg** | none | none | BNF, Ropivacaine hydrochloride monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 3 mg/kg, max 200 mg (BNF surgical-infiltration maximum) |
| Levobupivacaine (infiltration) | up to 2 mg/kg, **max 150 mg** single dose; 400 mg/24 h | none | none | BNF, Levobupivacaine monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): 2 mg/kg, absolute cap 150 mg single dose (BNF) |
| Calcium chloride 10% (IV) | 10 mL of 10% (6.8 mmol) once | 0.2 mL/kg of 10%, **max 10 mL** | none | Resuscitation Council UK, Adult Advanced Life Support guidelines (2021); APLS (child) | Child dose (APLS): Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation) |
| Hyoscine hydrobromide (IM, SC) | 200 micrograms once (200–600 micrograms premedication) | none | none (older person: avoid) | BNF, Hyoscine hydrobromide monograph | Formulary also lists IV; IV left blank |

### Sedative (`cns.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Temazepam (oral) | 10 mg at night, 7 days; max 40 mg; premedication 10–20 mg once in the note | none | Smaller dose in severe | BNF, Temazepam monograph | Decided 7 Dec 2026 (on the owner's instruction, by Claude's recommendation): "Temazepam Premed" keeps the record, with the note "Premedication: 10–20 mg 1 hour before surgery" |

### Wound and skin (`skinEye.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Sodium chloride 0.9% irrigation | 1 application (irrigate the wound) once daily, 7 days | same | — | Practice convention (no BNF dose) | |
| Betamethasone + fusidic acid cream (Fucicort) | Apply thinly 12 hourly, 2 weeks max | none (potent steroid) | — | BNF, Betamethasone with fusidic acid | |
| Hydrocortisone + miconazole cream (Daktacort) | Apply thinly 12 hourly (2–3 times a day), 7 days max | same | — | BNF and BNFc, Hydrocortisone with miconazole | ⚠ CHECK BNFc child use |
| Hydrocortisone + clotrimazole cream (Canesten HC) | Apply thinly 12 hourly, 7 days max | same | — | BNF and BNFc, Clotrimazole with hydrocortisone | ⚠ CHECK BNFc child use |

### Name fixes only (no new dose)

These formulary lines already had a dosing record under another name; an alias
was added so the quick-pick finds it. The doses are the existing ones.

| Formulary line | Now uses the existing record |
|---|---|
| Regular Insulin | Insulin Regular |
| Biphasic Isophane 30/70 | Mixed Insulin 30/70 |
| Zinc/Castor Oil Cream | Zinc Oxide Ointment (already listed "Zinc and Castor Oil") |
| Fluticasone Propionate Nasal Spray | Fluticasone Nasal Spray |

"Albumin 20-25%" was **not** aliased to Human Albumin 20%: 25% is a different
concentration, so the volume would be wrong.

## Considered and skipped (and why)

| Drug | Why skipped |
|---|---|
| Aprepitant | Two different regimens: chemotherapy (125 mg, then 80 mg) vs post-operative nausea (40 mg, a strength the formulary does not list). The quick-pick cannot tell which is meant. |
| Desmopressin (3 lines) | Dose depends on the indication (diabetes insipidus, nocturia, bleeding 0.3 micrograms/kg). |
| Nortriptyline, Nortriptyline (Pain) | Both lines resolve to one record but the doses differ (neuropathic pain vs depression). |
| Sodium citrate 0.3 M (pre-induction antacid) | The same name would also catch the urology "Sodium Citrate (Stones)" lines and show them an antacid dose. |
| Lipid emulsion 20% (local anaesthetic toxicity) | A protocol (bolus, infusion, repeat boluses), not a single prescribed dose. |
| Dexmedetomidine, remifentanil, alfentanil | Titrated infusions by the anaesthetist. |
| Thiopental, etomidate, cisatracurium | Anaesthetist-only induction/relaxant drugs; lower priority than the ones added — next batch. |
| Phenylephrine, metaraminol, esmolol, vasopressin, adenosine | Titrated boluses/infusions; adenosine's dose sequence differs between the BNF and the Resuscitation Council. |
| Etamsylate | Licensed for heavy periods; no established surgical-bleeding dose. |
| Fresh frozen plasma, cryoprecipitate | Blood products, ordered through transfusion. |
| Insulin analogues (degludec, glulisine, lispro mixes, combinations) | Individually titrated; next batch, with the diabetes team's pattern. |
| Fixed-dose diabetes combinations (Synjardy, Xigduo, Jentadueto…) | Dose depends on which strength is stocked. |
| Fenofibrate | Dose depends on the formulation (micronised 200/267 mg, 160 mg tablets). |
| Tobramycin, piperacillin alone, oral neomycin | Level-guided, never used alone, or a bowel-prep regimen; rare in this practice. |
| Oxycodone, nalbuphine and others for children | BNFc doses exist but are for the pain team; left blank on purpose. |

## Tests

`src/data/dosing/__tests__/batch1.test.ts` checks, with fictional patients, that
every new record gives its adult dose, that each children's dose is worked out
and capped as entered, that every record without a children's dose gives a
child a blank dose (never the adult one), and that each newly covered formulary
name gets a dose for an adult in the pharmacy quick-pick.
