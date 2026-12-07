# Dosing batch 2 — for the owner's review

**The owner checks every line below before this is merged.** Every dose is a
suggestion the prescriber can edit, but a wrong suggestion still gets used, so
each line needs a tick or a correction.

How these were written: the doses were entered from the references named in
the Source column, following the conventions of the existing dosing files and
of batch 1 (`docs/dosing-review/batch-1.md`). They were **written from the
named references and not checked line by line against a printed or online copy
of each reference** during this work — that check is this review. No page
numbers or URLs are given because none were verified. Lines marked **⚠** are
the ones most likely to need correcting; the open ones carry a `// CHECK:`
comment in the code, and those comments appear in the app under Settings →
Owner sign-off (section E, dose auto-fill checks; 142 → 151 items), where they
can be answered one by one.

## Decisions of 7 Dec 2026

The owner decided the ⚠ items. Each decided line says "Decided 7 Dec 2026 (owner accepted Claude's recommendation)". The 9 `// CHECK:` comments still in the code are the items kept on the sign-off list on purpose (kidney thresholds for Triumeq, ertugliflozin, eplerenone and entecavir; conservative kidney/liver wording for hydromorphone, Biktarvy, ranolazine, methylene blue and thiopental).

| # | Decision | What changed |
|---|---|---|
| 1 | Cefoperazone-sulbactam: the pharmacy stocks the 1:1 product; 2 g (combined) every 12 hours kept | Note says "1:1 product"; CHECK removed |
| 2 | Practice caps kept: cisatracurium 15 mg, methylene blue 100 mg, ferric derisomaltose 1000 mg | Ferric derisomaltose CHECK removed |
| 3 | Thiopental up to 4 mg/kg, max 500 mg kept | CHECK now covers only the kidney/liver wording |
| 4 | Children: etomidate from 1 month, neostigmine with glycopyrronium 0.02 mL/kg (max 2 mL), bilastine 10 mg at 6–11 years accepted; azelastine nasal spray from **6 years** | Azelastine child age 5 → 6 years; four CHECKs removed |
| 5 | Kidney thresholds kept (Triumeq eGFR 50, ertugliflozin 60/45, eplerenone 30–60 alternate days, entecavir general wording) | CHECKs kept so they stay on the sign-off list |
| 6 | Conservative wording accepted for hydromorphone, Biktarvy, ranolazine, methylene blue | CHECKs kept |
| 7 | Polyhexanide allowed for children (same topical use as adults) | Child dose added |
| 8 | Clobetasone not under 1 year kept | — |

## Standing conventions applied (the owner's batch-1 decisions)

- **Practice caps** are labelled "practice cap, not a BNF figure" in the note
  (cisatracurium 15 mg, methylthioninium chloride 100 mg, ferric derisomaltose
  1000 mg); weight-dosed anaesthesia drugs say to dose obese patients by
  ideal/adjusted body weight per local anaesthetic practice.
- **Kidney/liver wording is conservative** (reduce or avoid in severe
  impairment) where the exact BNF wording was not certain, with a `CHECK`
  comment so it stays on the sign-off list.
- **SGLT2 rule**: ertugliflozin says stop at least **4 days** before surgery
  (US FDA label), restart when eating, drinking and well hydrated, check ketones
  if unwell; CPOC's shorter rule is given as the alternative.
- **Children**: a dose only where the BNFc (or WHO) gives a standard one;
  otherwise blank. The adult dose is never used for a child.
- **Shared names**: a formulary line that would get a wrong dose from a shared
  record is unlinked (blank dose with a note), as batch 1 did for the
  tocolytic.

## Where this batch came from

The missing list was re-run on main after batch 1: **1,124** of the 1,843
formulary lines had no dosing (batch 1's table says 1,123; unlinking
"Indomethacin (Tocolytic)" added one back). After this batch: **1,047**.

| Formulary category | Missing before | Missing after |
|---|---|---|
| Gastro-intestinal | 26 of 74 | 24 |
| Cardiovascular | 40 of 112 | 33 |
| Respiratory | 35 of 73 | 31 |
| Central nervous system | 97 of 175 | 91 |
| Infections | 135 of 256 | 121 |
| Endocrine | 132 of 192 | 128 |
| Obstetrics, gynaecology & urinary | 76 of 120 | 73 |
| Malignant disease & immunosuppression | 168 of 169 | 168 |
| Nutrition & blood | 92 of 154 | 86 |
| Musculoskeletal & joint | 77 of 117 | 70 |
| Eye | 68 of 103 | 68 |
| Ear, nose & oropharynx | 27 of 57 | 24 |
| Skin | 67 of 112 | 52 |
| Immunological products & vaccines | 47 of 50 | 47 |
| Anaesthesia | 37 of 79 | 31 |
| **Total** | **1,124** | **1,047** |

77 formulary lines now find a dosing record: 57 new records, 2 name fixes and
the lines that share them. No line that already had a dose changed record
(checked by listing every line's record before and after).

The owner's priority list also named antiemetics, PPIs/H2 blockers, laxatives,
systemic steroids, gabapentinoids, amitriptyline, levothyroxine and the
standard IV fluids: these were **already covered** — none of them is on the
missing list.

## Selection rule

A drug was added in this batch if **all** of these held:

1. It is in one of the owner's priority groups for this practice: anaesthesia
   induction/relaxant/reversal items deferred from batch 1; perioperative and
   ward medicines (antispasmodics, antihistamines, mouthwash, dystonia
   treatment, anticoagulant reversal, IV iron); antibiotics/antifungals/
   antimalarials used for surgical or Nigerian infections; analgesic adjuncts
   (topical NSAIDs, capsaicin, an oral opioid); wound, burns and skin topicals
   (emollients, steroid creams, wound cleansers, debridement); or a chronic
   medicine patients arrive on (heart, diabetes, thyroid, epilepsy, bladder,
   antiretrovirals).
2. It has **one standard adult dose** for the formulary's route in the BNF /
   BNFc / WHO Model Formulary or WHO guideline (or, where named, the
   manufacturer's SPC or US label) that the dosing schema can hold — not a
   titrated infusion, not a regimen of different doses, not a dose that depends
   on an indication the quick-pick cannot tell apart. For chronic medicines
   with a titration (oxcarbazepine, lacosamide, ranolazine…), the BNF starting
   dose is entered and the note says to continue the patient's own dose.
   Antiretrovirals were added only where one fixed adult dose fits.
3. Adding it does not give a wrong dose to another formulary line that
   resolves to the same name.

## The doses

Adult dose is the default suggested (the record also offers the other strengths
and frequencies). "Child" is the default for 1 month to 15 years; "none" means a
child gets a blank dose; "avoid" means a blank dose with the reason shown.

### Anaesthesia, reversal, antidotes, urology (`emergency.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Thiopental (IV) | 100 mg once (100–150 mg, repeat 100–150 mg after 30–60 s by response; or up to 4 mg/kg, max 500 mg) | none | Reduce in severe kidney or liver impairment | BNF, Thiopental sodium monograph | 4 mg/kg, max 500 mg: Decided 7 Dec 2026 (owner accepted Claude's recommendation). ⚠ CHECK conservative kidney/liver wording (kept on the sign-off list) |
| Etomidate (IV) | 0.3 mg/kg once, **max 60 mg** (21 mg for 70 kg); older people 150–200 micrograms/kg | 0.3 mg/kg, max 60 mg, from 1 month | Liver: reduce in cirrhosis | BNF and BNFc, Etomidate monograph; Hypnomidate SPC (60 mg) | From 1 month: Decided 7 Dec 2026 (owner accepted Claude's recommendation) |
| Cisatracurium (IV) | 0.15 mg/kg once, **cap 15 mg** (practice cap) (10.5 mg for 70 kg) | 0.15 mg/kg, cap 15 mg, from 1 month | none (Hofmann elimination) | BNF and BNFc, Cisatracurium monograph | 15 mg practice cap kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) |
| Neostigmine with glycopyrronium (IV) | 0.02 mL/kg once, **max 2 mL** (1.4 mL for 70 kg; BNF adult 1–2 mL) | 0.02 mL/kg, max 2 mL | Neostigmine: use with care | BNF and BNFc, Neostigmine with glycopyrronium | Child dose: Decided 7 Dec 2026 (owner accepted Claude's recommendation). Adult entered by weight (in the BNF 1–2 mL range) to match the existing neostigmine record |
| Methylthioninium chloride / methylene blue (IV) | 1 mg/kg once (1–2 mg/kg over 5 min, repeat after 1 h; max 7 mg/kg total), **cap 100 mg** (practice cap) | none | Severe kidney impairment: use with care | BNF, Methylthioninium chloride monograph; Proveblue SPC (7 mg/kg) | 100 mg practice cap and conservative wording: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept on the sign-off list). G6PD warning in the instructions |
| Solifenacin (oral) | 5 mg once daily; max 10 mg | none | eGFR < 30: max 5 mg; liver moderate max 5 mg, avoid severe | BNF, Solifenacin monograph | |
| Mirabegron (oral) | 50 mg once daily | none | eGFR 15–29: 25 mg; < 15 avoid; liver moderate 25 mg, avoid severe | BNF, Mirabegron monograph | |

### Analgesic adjuncts and topical NSAIDs (`analgesics.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Hydromorphone (oral, IR) | 1.3 mg 4 hourly, 3 days | none | Start low; avoid severe kidney impairment; liver reduce, avoid severe | BNF, Hydromorphone hydrochloride monograph | Conservative wording: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept on the sign-off list); the formulary lists 2 mg tablets (UK capsules are 1.3/2.6 mg). IV/SC lines left blank |
| Capsaicin cream 0.025% / 0.075% | Apply sparingly 4 times a day (6 hourly); 0.075% 3–4 times a day, review 8 weeks | none | — | BNF, Capsaicin (Zacin, Axsain) | The 8% patch line stays blank (clinic-applied) |
| Diclofenac gel 1.16% ("Diclofenac Gel 1%", "Diclofenac Topical Gel") | 2–4 g 3–4 times a day (6 hourly), 14 days | none | — | BNF, Diclofenac (topical) — Voltarol Emulgel | |
| Diclofenac gel 2.32% | 2–4 g twice daily, 14 days | none | — | BNF, Voltarol 12 Hour Emulgel | |
| Ibuprofen gel 5% / 10% | 1 application up to 3 times a day (8 hourly), 14 days | none | — | BNF, Ibuprofen (topical) | |

### Antibiotics, antifungal (`antiinfectives.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Tedizolid (oral, IV) | 200 mg once daily, 6 days | none | — | BNF, Tedizolid monograph | |
| Tigecycline (IV) | 50 mg 12 hourly after a 100 mg first dose (in the note), 5–14 days | avoid (specialist only) | Liver Child-Pugh C: 25 mg 12 hourly after loading | BNF, Tigecycline monograph | Loading dose in the note (as teicoplanin in batch 1) |
| Fidaxomicin (oral) | 200 mg 12 hourly, 10 days | none | — | BNF, Fidaxomicin monograph | |
| Oxytetracycline (oral) | 500 mg 6 hourly (250–500 mg), 7 days; max 2 g/day | 12–15 y: 250 mg 6 hourly; under 12: avoid (teeth) | Avoid in kidney impairment (use doxycycline) | BNF and BNFc, Oxytetracycline monograph | Acne dose differs: the note says to enter it |
| Cefoperazone-sulbactam (IV, IM) | 2 g (1:1 powder) 12 hourly, 7 days; max 8 g/day (sulbactam max 4 g/day) | none | Sulbactam: CrCl 15–30 max 1 g 12 hourly; < 15 max 500 mg 12 hourly. Liver/biliary: cefoperazone max 2 g/day | Sulperazon SPC (Pfizer) — **not a BNF drug** | Decided 7 Dec 2026 (owner accepted Claude's recommendation): the pharmacy stocks the 1:1 product; 2 g (combined) 12 hourly kept |
| Caspofungin (IV) | 50 mg once daily (70 mg day 1; 70 mg daily if > 80 kg, in the note), 14 days | none (BNFc dose is per m²) | Liver moderate: 35 mg daily after loading | BNF, Caspofungin monograph | |

### Antimalarial and antivirals (`tropical.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Artesunate-mefloquine (ASMQ) | ≥ 30 kg: 2 tablets (100/220 mg) once daily, 3 days | by weight: 5–8 kg 1 × 25/55 mg; 9–17 kg 2 × 25/55 mg; 18–29 kg 1 × 100/220 mg; ≥ 30 kg 2 × 100/220 mg | — | WHO Guidelines for malaria (artesunate-mefloquine weight bands) | Not first-line in Nigeria (AL, ASAQ are); kept because it is on the formulary |
| Biktarvy (bictegravir/emtricitabine/TAF) | 1 tablet once daily | none | Avoid if eGFR < 30; avoid severe liver impairment | BNF, Bictegravir with emtricitabine and tenofovir alafenamide | Conservative wording: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept) |
| Triumeq (dolutegravir/abacavir/lamivudine) | 1 tablet once daily (HLA-B*5701 negative) | none | Avoid if eGFR < 50; avoid moderate–severe liver impairment | BNF, Dolutegravir with abacavir and lamivudine | eGFR 50 kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept on the sign-off list) |
| Delstrigo (doravirine/lamivudine/TDF) | 1 tablet once daily | none | TDF: avoid fixed-dose combinations if eGFR < 50 (existing wording) | BNF, Doravirine with lamivudine and tenofovir disoproxil | |
| Abacavir | 600 mg once daily (or 300 mg 12 hourly) | none | Liver: mild reduce; avoid moderate–severe | BNF, Abacavir monograph | |
| Emtricitabine | 200 mg once daily | none | eGFR 30–49 every 48 h; 15–29 every 72 h; < 15 every 96 h | BNF, Emtricitabine monograph | |
| Rilpivirine | 25 mg once daily with a meal | none | — | BNF, Rilpivirine monograph | Instructions: never with a PPI |
| Entecavir | 0.5 mg once daily (1 mg if lamivudine-refractory / decompensated, in the note) | none | eGFR < 50: reduce or lengthen interval (BNF table) | BNF, Entecavir monograph | General wording kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept on the sign-off list) |

### Heart, antiplatelet, reversal (`cardiovascular.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Eplerenone | 25 mg once daily, to 50 mg | none | eGFR 30–60 start 25 mg alternate days; < 30 avoid; liver severe avoid | BNF, Eplerenone monograph | Kidney wording kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept). **"Eplerenone (Aldosteronism)" is unlinked**: blank dose, "Primary aldosteronism dosing differs from the heart-failure dose — enter the dose yourself and check it." |
| Nicorandil | 10 mg 12 hourly (5 mg if headache-prone); max 30 mg 12 hourly | none | — | BNF, Nicorandil monograph | Note: nicorandil ulcers in non-healing wounds |
| Ivabradine | 5 mg 12 hourly; max 7.5 mg 12 hourly | none | eGFR < 15 caution; liver severe avoid; ≥ 75 y start 2.5 mg | BNF, Ivabradine monograph | |
| Ranolazine (MR) | 375 mg 12 hourly, to 750 mg 12 hourly | none | eGFR 30–80 titrate slowly, < 30 avoid; liver moderate–severe avoid | BNF, Ranolazine monograph | Conservative wording: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept) |
| Terazosin | 1 mg at night (both uses) | none | — | BNF, Terazosin monograph | "Terazosin (BPH)" shares the starting dose (BPH max 10 mg, hypertension max 20 mg, in the note) |
| Cilostazol | 100 mg 12 hourly | none | eGFR ≤ 25 avoid; liver moderate–severe avoid | BNF, Cilostazol monograph | |
| Dipyridamole with aspirin MR (Aggrenox / Asasantin Retard) | 1 capsule (200/25 mg) 12 hourly | none | Avoid in severe kidney or liver impairment | BNF, Dipyridamole with aspirin | |
| Idarucizumab (IV) | 5 g once (2 × 2.5 g) | none | — | BNF, Idarucizumab monograph | |

### Diabetes and thyroid (`endocrine.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Ertugliflozin | 5 mg each morning; max 15 mg. **Stop at least 4 days before surgery** | none | Do not start if eGFR < 60; stop if it stays < 45 | BNF, Ertugliflozin monograph; US FDA label (4 days) | Thresholds kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) (CHECK kept on the sign-off list) |
| Nateglinide | 60 mg three times a day before meals; max 180 mg a dose | none | Liver severe avoid | BNF, Nateglinide monograph | |
| Liothyronine (oral) | 10 micrograms once daily (10–20 initially, to 60 micrograms a day in 2–3 doses) | none | Older/heart disease: 5 micrograms | BNF, Liothyronine sodium monograph | IV (myxoedema coma) left blank |
| Glucagon nasal powder (Baqsimi) | 3 mg once (one device) | 4–15 y: 3 mg; under 4: avoid | — | BNF and BNFc, Glucagon (nasal) | |

### Antispasmodics (`gi.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Mebeverine | 135 mg 8 hourly (or 200 mg MR 12 hourly) | none | — | BNF, Mebeverine hydrochloride monograph | |
| Dicycloverine ("Dicyclomine") | 10 mg 8 hourly (10–20 mg) | none | — | BNF, Dicycloverine hydrochloride monograph | The IM line is not a BNF preparation: left blank |

### Nervous system (`cns.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Procyclidine (oral) | 2.5 mg 8 hourly; max 30 mg/day | none | Older: lowest dose | BNF, Procyclidine hydrochloride monograph | |
| Procyclidine (IM) | 5 mg once (5–10 mg; repeat after 20 min; max 20 mg/day) — acute dystonia | none | — | BNF, Procyclidine hydrochloride monograph | |
| Melatonin (MR) | 2 mg at night, up to 13 weeks (55 years and over) | none | Kidney: care; liver: avoid | BNF, Melatonin monograph (Circadin) | |
| Oxcarbazepine | 300 mg 12 hourly starting dose; max 2.4 g/day | none | eGFR < 30: start 300 mg once daily | BNF, Oxcarbazepine monograph | Patients already on it continue their own dose |
| Lacosamide (oral, IV) | 50 mg 12 hourly starting dose; max 300 mg 12 hourly | none | eGFR < 30: max 250 mg/day | BNF, Lacosamide monograph | As above |

### Antihistamines, nose and mouth (`respiratory.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Bilastine | 20 mg once daily | 6–11 y: 10 mg (only if ≥ 20 kg, in the note); 12–15 y: 20 mg | — | BNF and BNFc, Bilastine monograph | 6–11 years 10 mg: Decided 7 Dec 2026 (owner accepted Claude's recommendation) |
| Rupatadine | 10 mg once daily | 12–15 y: 10 mg; under 12: avoid (oral solution by weight not entered) | — | BNF and BNFc, Rupatadine monograph | |
| Mometasone nasal spray (nasal, intranasal lines) | 2 sprays (100 micrograms) each nostril once daily; max 400 micrograms/day | 3–11 y: 1 spray each nostril; 12–15 y: 2 sprays | — | BNF and BNFc, Mometasone furoate (nasal) | |
| Azelastine nasal spray | 1 spray each nostril 12 hourly | from 6 y: same; under 6: avoid | — | BNF and BNFc, Azelastine hydrochloride (nasal) | 6 years and over: Decided 7 Dec 2026 (owner accepted Claude's recommendation) |
| Benzydamine 0.15% mouthwash | 15 mL rinse and spit every 1.5–3 h as needed (PRN), up to 7 days | 13–15 y: same; under 13: avoid (spray dosed differently) | — | BNF and BNFc, Benzydamine hydrochloride | |

### Iron (`nutrition.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Ferric maltol | 30 mg 12 hourly, 12 weeks | none | — | BNF, Ferric maltol monograph | |
| Ferric derisomaltose (also "Iron Isomaltoside 1000", Monofer) | 20 mg/kg once, **cap 1000 mg** (practice cap); total need by table/Ganzoni, rest ≥ 1 week later | none | Liver: avoid in cirrhosis or hepatitis | BNF, Ferric derisomaltose monograph; US Monoferric label (1000 mg) | 1000 mg practice cap kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) |

### Wound and skin (`skinEye.ts`)

| Drug | Adult | Child | Renal / hepatic | Source | Uncertain (⚠) |
|---|---|---|---|---|---|
| Proprietary emollients (Cetomacrogol cream, Diprobase, Doublebase, Hydromol, Epaderm, Cetraben, E45, Aveeno) | 1 application 8 hourly, ongoing (liberally and often) | same | — | BNF, Emollients (general guidance) | One record for the brands (same use); Aveeno bath products not distinguished |
| Clobetasone butyrate 0.05% (Eumovate) | Apply thinly 12 hourly (1–2 times a day), 2 weeks | from 1 year: same; under 1: avoid (use hydrocortisone) | — | BNF and BNFc, Clobetasone butyrate | Under-1 limit kept: Decided 7 Dec 2026 (owner accepted Claude's recommendation) |
| Betamethasone dipropionate 0.05% (Diprosone) | Apply thinly 12 hourly, 2 weeks | none (potent) | — | BNF, Betamethasone dipropionate | |
| Retapamulin 1% ointment | 12 hourly, 5 days (up to 100 cm²) | from 9 months: same (2% body surface) | — | BNF and BNFc, Retapamulin | Check it is available (withdrawn in some markets) |
| Polyhexanide wound solution (Prontosan) | 1 application at each dressing change, once daily, 14 days | same | — | Manufacturer's instructions (no BNF dose) | Children allowed (same topical use): Decided 7 Dec 2026 (owner accepted Claude's recommendation) |
| Collagenase ointment (Santyl, Iruxol Mono) | 2 mm layer to the wound bed once daily until clean, 14 days | none | — | US prescribing information (Santyl); not a BNF product | |

### Name fixes only (no new dose)

| Formulary line | Now uses the existing record |
|---|---|
| Yellow Soft Paraffin | White Soft Paraffin |
| Betamethasone Valerate 0.025% (Betnovate RD) | Betamethasone Cream (already offered 0.025%; its note says "potent" — 0.025% is moderately potent, so the note is the more cautious) |

## Considered and skipped (and why)

| Drug | Why skipped |
|---|---|
| Fosphenytoin | Dosed in mg phenytoin sodium equivalent (PE); the app would show "mg" without "PE" — a 1.5-fold misreading risk. |
| Clobazam, trazodone, torasemide, hydroxychloroquine, famciclovir, rifaximin, ursodeoxycholic acid, cholestyramine, Pabrinex | Dose depends on the indication (e.g. clobazam epilepsy vs anxiety; Pabrinex prophylaxis vs Wernicke). |
| Micafungin | Dose depends on the indication (prophylaxis 50 mg, candidaemia 100 mg, oesophageal 150 mg). |
| Methylnaltrexone | Weight-banded on alternate days; "alternate days" is not a frequency the medication chart schedules. |
| GLP-1 agonists, insulin analogues, fixed-dose diabetes combinations (Steglujan, Synjardy…) | Titrated, or the dose depends on the strength stocked (as batch 1). |
| Fluid lines (0.45% saline, glucose 5% + 0.45% saline, glucose 5% + KCl, glucose 20%, hypertonic 7.5%) | The rate is set by fluid balance; the standard fluids already have records. 0.45%/glucose mixes are hypotonic for children (NICE NG29). |
| Sodium feredetate, magnesium glycerophosphate | Stepped doses / product-specific mmol; not confident enough of the BNF figures without a copy. |
| Octenidine solution | The listed product (Octenisan) is a body wash for decolonisation, not a wound irrigation: the use is unclear. |
| Fluocinolone, hydrocortisone butyrate, other steroid creams; dimeticone barrier cream; Cavilon film; Sudocrem | Lower priority than the steroid and wound items added; next batch. |
| Genvoya, Symtuza, doravirine alone, lamivudine alone, tenofovir alone | Lamivudine and tenofovir lines also serve hepatitis B (different dose); cobicistat-boosted tablets left for a batch with the HIV team's interaction checks. |
| Anidulafungin, peppermint oil, methylcellulose, felbinac, diclofenac plaster, gemfibrozil, fosinopril, sotalol and other antiarrhythmics | Lower priority for this practice; next batch. |
| Remaining anaesthesia items (dexmedetomidine, remifentanil, alfentanil, volatile agents, mivacurium, pancuronium, lipid emulsion, sodium nitrite/thiosulfate) | Titrated infusions, inhaled agents, or protocols — not a single prescribed dose. |
| Malignant disease, vaccines, eye preparations | Specialist or protocol-driven; not in this batch's priorities. |

## Tests

`src/data/dosing/__tests__/batch2.test.ts` checks, with fictional patients, that
every new record gives its adult dose, that each children's dose is worked out
and capped as entered, that every record without a children's dose gives a
child a blank dose (never the adult one), that the practice caps are labelled,
that ertugliflozin carries the 4-day rule, that each newly covered formulary
name gets a dose for an adult in the pharmacy quick-pick, that "Eplerenone
(Aldosteronism)" stays blank, and that look-alike lines (capsaicin patch,
azelastine eye drops, Dymista, diclofenac plaster, bictegravir alone,
Betmiga Plus, Steglujan, plain cefoperazone) stay blank.
