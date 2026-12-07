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
places carry a `// CHECK:` comment in the code, and those 21 comments also
appear in the app under Settings → Owner sign-off (section E, dose auto-fill
checks), where they can be answered one by one.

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
| Oxycodone (oral, immediate release) | 5 mg 6 hourly (4–6 hourly), 3 days | none | Start lower, increase slowly; avoid in severe impairment | BNF, Oxycodone hydrochloride monograph | ⚠ CHECK renal and hepatic wording |
| Buprenorphine (sublingual) | 200 micrograms 8 hourly (200–400 micrograms 6–8 hourly), 3 days | none | none entered (hepatic: reduce/avoid in severe) | BNF, Buprenorphine monograph | Patches not covered (transdermal route left blank) |
| Nalbuphine (IV, IM, SC) | 10 mg 6 hourly (10–20 mg per 70 kg every 3–6 h), 2 days | none | none entered | BNF, Nalbuphine hydrochloride monograph | ⚠ CHECK: no renal/hepatic advice entered |
| Tapentadol (oral, immediate release) | 50 mg 6 hourly; max 700 mg day 1, then 600 mg/day | none | Avoid if eGFR < 30 | BNF, Tapentadol monograph; Palexia SmPC (hepatic) | ⚠ CHECK hepatic starting dose |
| Ketoprofen (oral) | 50 mg 8 hourly; max 200 mg/day | avoid (not licensed) | NSAID: avoid if eGFR < 30 | BNF, Ketoprofen monograph | |
| Ketoprofen (IM) | 100 mg 12 hourly; max 200 mg/day, ≤ 3 days | avoid | as above | BNF, Ketoprofen monograph | ⚠ CHECK the injection is still listed/available |
| Indometacin (oral) | 25 mg 8 hourly; max 200 mg/day | none | NSAID | BNF, Indometacin monograph | The obstetric "Indomethacin (Tocolytic)" line now shows this analgesic dose with a note that tocolysis is a specialist dose — ⚠ CHECK acceptable |
| Indometacin (rectal) | 100 mg at night; max 150–200 mg/day all routes | none | NSAID | BNF, Indometacin monograph | |
| Dexketoprofen (oral) | 25 mg 8 hourly; max 75 mg/day | avoid | NSAID | BNF, Dexketoprofen monograph; Keral SmPC | ⚠ CHECK older-person and hepatic 50 mg/day limit |
| Dexketoprofen (IV, IM) | 50 mg 8 hourly; max 150 mg/day, ≤ 2 days | avoid | NSAID | BNF, Dexketoprofen monograph | |
| Parecoxib (IV, IM) | 40 mg 12 hourly (40 mg then 20–40 mg 6–12 hourly); max 80 mg/day, 3 days | avoid | NSAID | BNF, Parecoxib monograph | Older person < 50 kg: 20 mg, max 40 mg/day |

### Antibiotics (`antiinfectives.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Cefazolin (IV) | **Surgical prophylaxis default:** 2 g once before incision; 3 g if ≥ 120 kg; re-dose after 4 h. Treatment 1–2 g 8 hourly offered | 30 mg/kg once, **max 2 g** | Single dose: no change; repeated doses: lengthen interval if eGFR < 55 | ASHP/IDSA/SIS/SHEA guideline on surgical antimicrobial prophylaxis (2013); cefazolin SmPC (treatment, renal) | ⚠ CHECK renal threshold; ⚠ child dose is from the ASHP guideline, not BNFc |
| Cefoxitin (IV) | **Prophylaxis default:** 2 g once; re-dose after 2 h. Treatment 1–2 g 6–8 hourly | 40 mg/kg once, **max 2 g** | as cefazolin, threshold eGFR < 50 | ASHP/IDSA/SIS/SHEA 2013; cefoxitin SmPC | ⚠ CHECK renal threshold and availability in Nigeria |
| Cefaclor (oral) | 250 mg 8 hourly, 7 days; max 4 g/day | By age: 1–11 months 62.5 mg; 1–4 y 125 mg; 5–11 y 250 mg; 12–15 y 250 mg; 8 hourly | none entered | BNF and BNFc, Cefaclor monograph | ⚠ CHECK BNFc age bands |
| Procaine benzylpenicillin (IM) | 1.2 g (1.2 million units) once daily, 10 days | 50 mg/kg (50,000 units/kg) once daily, **max 1.2 g** | β-lactam: reduce if eGFR < 30 | WHO Model Formulary; WHO Pocket Book of Hospital Care for Children | ⚠ CHECK both doses — not a BNF drug; course length depends on infection |
| Minocycline (oral) | 100 mg 12 hourly, 7 days; max 200 mg/day | 12–15 y: 100 mg 12 hourly; under 12: avoid (teeth) | Caution; avoid in severe | BNF and BNFc, Minocycline monograph | ⚠ CHECK renal wording. The skin (acne) line gets this infection dose; note says acne is 100 mg once daily |
| Teicoplanin (IV) | 400 mg once daily (≈ 6 mg/kg), after a 6 mg/kg 12-hourly load × 3 (in the note) | none | From day 4: eGFR 30–80 half dose; < 30 one third | BNF, Teicoplanin monograph | ⚠ CHECK: kept as a fixed 400 mg, not 6 mg/kg, because the BNF gives no cap for a mg/kg dose |

### Anticoagulants, blood pressure, lipids (`cardiovascular.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Dalteparin (SC) | **5000 units once daily** (high-risk surgical prophylaxis), 7 days; moderate risk 2500 units in the note; treatment 200 units/kg in the note | none | eGFR < 30: anti-Xa, reduce | BNF, Dalteparin sodium monograph | ⚠ Owner choice: default high-risk 5000 or moderate-risk 2500 units |
| Tinzaparin (SC) | 3500 units once daily (general surgery prophylaxis), 7 days | none | eGFR < 30: caution, anti-Xa | BNF, Tinzaparin sodium monograph | ⚠ CHECK renal threshold |
| Prasugrel (oral) | 10 mg once daily; **5 mg if < 60 kg** (weight band); 60 mg loading in the note | none | none (hepatic: avoid severe) | BNF, Prasugrel monograph | Older person ≥ 75 y: 5 mg (note only — the engine's older-person note shows from 65) |
| Nebivolol (oral) | 5 mg once daily; max 10 mg | none | Start 2.5 mg | BNF, Nebivolol monograph | |
| Lercanidipine (oral) | 10 mg once daily; max 20 mg | none | Avoid if eGFR < 30 | BNF, Lercanidipine hydrochloride monograph | ⚠ CHECK renal threshold |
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
| Canagliflozin (oral) | 100 mg each morning; max 300 mg | none | eGFR < 60: max 100 mg; do not start if < 30 | BNF, Canagliflozin monograph | ⚠ "Stop 3 days before major surgery" copies the existing SGLT2 entries; UK CPOC advice is to omit the day before and the day of surgery — owner to choose one rule for all SGLT2 drugs |
| Glucagon (SC, IM, IV) | 1 mg once | **< 25 kg: 500 micrograms; ≥ 25 kg: 1 mg** (by age if no weight: < 8 y 500 micrograms) | none | BNF and BNFc, Glucagon monograph | The anaesthesia "antidotes" line gets this hypoglycaemia dose; note says beta-blocker poisoning needs a different dose |

### Antiemetic and laxatives (`gi.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Droperidol (IV) | 625 micrograms once (625 micrograms–1.25 mg), repeat 6 hourly | 2–15 y: 20 micrograms/kg, **max 1.25 mg**; under 2: avoid | Max 625 micrograms a dose | BNF and BNFc, Droperidol monograph | ⚠ CHECK the 625-microgram limit (renal, hepatic, older person); default 625 vs 1.25 mg is an owner choice |
| Magnesium hydroxide (oral) | 30 mL at night (30–45 mL) | none | Avoid in severe | BNF, Magnesium hydroxide monograph | |
| Sodium picosulfate (oral) | 5 mg at night (5–10 mg) | none | none | BNF, Sodium picosulfate monograph | |
| Sodium citrate micro-enema (Microlax) | 1 enema (5 mL) once | 3–15 y: 1 enema (5 mL); under 3: avoid | none | BNF and BNFc, Sodium citrate (rectal) | ⚠ CHECK BNFc lower age |

### Anaesthesia, resuscitation, fluids (`emergency.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Plasma-Lyte 148 (IV) | 1000 mL 8 hourly (as Hartmann's) | 10 mL/kg bolus, **max 500 mL** | Contains K 5 mmol/L | NICE NG29 (children's IV fluids), NICE CG174 (adult IV fluids); mirrors the existing Ringer Lactate entry | |
| Rocuronium (IV) | 0.6 mg/kg once, **cap 100 mg** | 0.6 mg/kg, **cap 100 mg** | Longer action: monitor block | BNF and BNFc, Rocuronium bromide monograph | ⚠ CHECK: the 100 mg cap is a practical limit, not a BNF figure |
| Vecuronium (IV) | 0.1 mg/kg once, **cap 10 mg** | none | Longer action | BNF, Vecuronium bromide monograph | ⚠ CHECK: 10 mg cap is practical, not BNF |
| Sugammadex (IV) | 2 mg/kg once (routine reversal), **cap 400 mg**; 4 and 16 mg/kg in the note | 2–15 y: 2 mg/kg, cap 400 mg; under 2: avoid | Avoid if eGFR < 30 | BNF and BNFc, Sugammadex monograph | ⚠ CHECK: 400 mg cap is practical, not BNF; ⚠ CHECK the lower age limit for children |
| Ropivacaine (infiltration) | up to 3 mg/kg, **max 200 mg** | none | none | BNF, Ropivacaine hydrochloride monograph | ⚠ CHECK: 3 mg/kg is the commonly quoted maximum, not a BNF figure |
| Levobupivacaine (infiltration) | up to 2 mg/kg, **max 150 mg** single dose; 400 mg/24 h | none | none | BNF, Levobupivacaine monograph | ⚠ CHECK: 2 mg/kg mirrors the bupivacaine entry |
| Calcium chloride 10% (IV) | 10 mL of 10% (6.8 mmol) once | 0.2 mL/kg of 10%, **max 10 mL** | none | Resuscitation Council UK, Adult Advanced Life Support guidelines (2021); APLS (child) | ⚠ CHECK child dose |
| Hyoscine hydrobromide (IM, SC) | 200 micrograms once (200–600 micrograms premedication) | none | none (older person: avoid) | BNF, Hyoscine hydrobromide monograph | Formulary also lists IV; IV left blank |

### Sedative (`cns.ts`)

| Drug | Adult dose | Child dose | Renal note | Source | Uncertain |
|---|---|---|---|---|---|
| Temazepam (oral) | 10 mg at night, 7 days; max 40 mg; premedication 10–20 mg once in the note | none | Smaller dose in severe | BNF, Temazepam monograph | The "Temazepam Premed" line gets the night-time default; owner may prefer a "Once only" default there (not possible per line today) |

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
