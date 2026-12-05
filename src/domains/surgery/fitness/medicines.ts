/**
 * Medicines that matter before surgery: a word-matching classifier over the
 * current medicine list, the peri-operative instruction for each class, and
 * the interaction rules the engine flags (HIV antiretrovirals, QT). Pure.
 *
 * The interaction table is NOT a substitute for an interaction checker: it
 * flags the common peri-operative combinations and tells the clinician to check
 * the University of Liverpool HIV Drug Interactions database.
 */

export type MedClass =
  | 'warfarin' | 'apixaban' | 'rivaroxaban' | 'edoxaban' | 'dabigatran' | 'lmwh' | 'ufh'
  | 'aspirin' | 'clopidogrel' | 'ticagrelor' | 'prasugrel' | 'nsaid'
  | 'sglt2i' | 'metformin' | 'insulin' | 'sulfonylurea' | 'glp1'
  | 'steroid' | 'aceiArb' | 'betaBlocker' | 'statin' | 'diuretic' | 'ocpHrt'
  | 'boostedPi' | 'cobicistat' | 'efavirenz' | 'nevirapine' | 'dolutegravir' | 'tdf' | 'rifampicin'
  | 'benzodiazepine' | 'anticholinergic' | 'opioid' | 'ondansetron' | 'qtDrug' | 'amiodarone' | 'simvastatin'
  | 'hydroxyurea' | 'cotrimoxazole' | 'immunosuppressant' | 'polyvalentCation' | 'midazolam' | 'fentanyl' | 'dexamethasone' | 'herbal';

const PATTERNS: Array<[MedClass, RegExp]> = [
  ['warfarin', /\b(warfarin|coumadin|acenocoumarol)\b/i],
  ['apixaban', /\b(apixaban|eliquis)\b/i],
  ['rivaroxaban', /\b(rivaroxaban|xarelto)\b/i],
  ['edoxaban', /\b(edoxaban|lixiana)\b/i],
  ['dabigatran', /\b(dabigatran|pradaxa)\b/i],
  ['lmwh', /\b(enoxaparin|clexane|dalteparin|fragmin|tinzaparin|lmwh)\b/i],
  ['ufh', /\b(unfractionated heparin|heparin sodium|^heparin\b|\bheparin \d)/i],
  ['aspirin', /\b(aspirin|acetylsalicylic|ecotrin|cardiprin)\b/i],
  ['clopidogrel', /\b(clopidogrel|plavix)\b/i],
  ['ticagrelor', /\b(ticagrelor|brilinta)\b/i],
  ['prasugrel', /\b(prasugrel|effient)\b/i],
  ['nsaid', /\b(ibuprofen|diclofenac|naproxen|ketorolac|piroxicam|meloxicam|celecoxib|etoricoxib|indomethacin|aceclofenac|ketoprofen)\b/i],
  ['sglt2i', /\b(dapagliflozin|empagliflozin|canagliflozin|ertugliflozin|sotagliflozin|forxiga|jardiance)\b/i],
  ['metformin', /\b(metformin|glucophage)\b/i],
  ['insulin', /\b(insulin|mixtard|actrapid|lantus|glargine|detemir|degludec|novorapid|aspart|lispro|humulin|nph)\b/i],
  ['sulfonylurea', /\b(glibenclamide|gliclazide|glimepiride|glipizide|daonil)\b/i],
  ['glp1', /\b(semaglutide|liraglutide|dulaglutide|exenatide|tirzepatide|ozempic|wegovy|victoza|trulicity|mounjaro)\b/i],
  ['steroid', /\b(prednisolone|prednisone|hydrocortisone|methylprednisolone|dexamethasone|betamethasone|deflazacort)\b/i],
  ['dexamethasone', /\bdexamethasone\b/i],
  ['aceiArb', /\b(lisinopril|enalapril|ramipril|perindopril|captopril|losartan|valsartan|irbesartan|telmisartan|candesartan|olmesartan|sacubitril)\b/i],
  ['betaBlocker', /\b(atenolol|bisoprolol|metoprolol|carvedilol|propranolol|nebivolol|labetalol)\b/i],
  ['statin', /\b(atorvastatin|rosuvastatin|simvastatin|pravastatin|lovastatin|fluvastatin)\b/i],
  ['simvastatin', /\b(simvastatin|lovastatin)\b/i],
  ['diuretic', /\b(furosemide|frusemide|lasix|bendroflumethiazide|hydrochlorothiazide|chlorthalidone|indapamide|spironolactone|torasemide|bumetanide)\b/i],
  ['ocpHrt', /\b(ethinyl ?estradiol|combined (oral )?contraceptive|ocp|microgynon|estradiol|hrt|hormone replacement|conjugated oestrogen)\b/i],
  ['boostedPi', /\b(ritonavir|lopinavir|kaletra|aluvia|atazanavir\/r|darunavir|atazanavir|\bLPV\/r|\bATV\/r|\bDRV\/r)\b/i],
  ['cobicistat', /\b(cobicistat|genvoya|stribild|evotaz|prezcobix|symtuza)\b/i],
  ['efavirenz', /\b(efavirenz|efv|atripla|tle\b)/i],
  ['nevirapine', /\b(nevirapine|nvp)\b/i],
  ['dolutegravir', /\b(dolutegravir|dtg|tld\b|tivicay|triumeq)/i],
  ['tdf', /\b(tenofovir disoproxil|tdf|tld\b|tle\b|truvada|atripla|viread|tenofovir(?! alafenamide))/i],
  ['rifampicin', /\b(rifampicin|rifampin|rhze|rhz|\brh\b|rifafour)/i],
  ['benzodiazepine', /\b(diazepam|lorazepam|midazolam|alprazolam|clonazepam|temazepam|bromazepam|nitrazepam)\b/i],
  ['midazolam', /\bmidazolam\b/i],
  ['anticholinergic', /\b(amitriptyline|oxybutynin|chlorphenamine|chlorpheniramine|promethazine|hyoscine|diphenhydramine|trihexyphenidyl|benzhexol)\b/i],
  ['opioid', /\b(morphine|tramadol|pentazocine|pethidine|codeine|oxycodone|fentanyl|methadone|dihydrocodeine)\b/i],
  ['fentanyl', /\bfentanyl\b/i],
  ['ondansetron', /\b(ondansetron|zofran|granisetron)\b/i],
  ['amiodarone', /\bamiodarone\b/i],
  ['qtDrug', /\b(haloperidol|chlorpromazine|erythromycin|clarithromycin|azithromycin|levofloxacin|moxifloxacin|ciprofloxacin|quinine|chloroquine|hydroxychloroquine|artemether|lumefantrine|halofantrine|methadone|domperidone|citalopram|escitalopram|fluconazole|ketoconazole|sotalol|bedaquiline|droperidol)\b/i],
  ['hydroxyurea', /\b(hydroxyurea|hydroxycarbamide)\b/i],
  ['cotrimoxazole', /\b(co-?trimoxazole|septrin|bactrim|sulfamethoxazole)\b/i],
  ['immunosuppressant', /\b(methotrexate|azathioprine|mycophenolate|tacrolimus|ciclosporin|cyclosporine|infliximab|adalimumab|etanercept|rituximab|tocilizumab|leflunomide|cyclophosphamide)\b/i],
  ['polyvalentCation', /\b(antacid|magnesium trisilicate|aluminium hydroxide|calcium carbonate|ferrous|iron (tablet|supplement)|zinc sulphate|zinc sulfate|sucralfate)\b/i],
  ['herbal', /\b(herbal|ginkgo|garlic|ginseng|fish oil|omega-?3|turmeric|ginger|agbo|bitters|vitamin e)\b/i],
];

export interface ClassifiedMeds { classes: Set<MedClass>; byClass: Partial<Record<MedClass, string[]>> }

export function classifyMeds(names: string[]): ClassifiedMeds {
  const classes = new Set<MedClass>();
  const byClass: Partial<Record<MedClass, string[]>> = {};
  for (const n of names) {
    for (const [c, re] of PATTERNS) {
      if (re.test(n)) { classes.add(c); (byClass[c] ??= []).push(n); }
    }
  }
  return { classes, byClass };
}

export const hasAnticoagulant = (m: ClassifiedMeds) => ['warfarin', 'apixaban', 'rivaroxaban', 'edoxaban', 'dabigatran', 'lmwh', 'ufh'].some(c => m.classes.has(c as MedClass));
export const hasAntiplatelet = (m: ClassifiedMeds) => ['aspirin', 'clopidogrel', 'ticagrelor', 'prasugrel'].some(c => m.classes.has(c as MedClass));
export const isBoosted = (m: ClassifiedMeds) => m.classes.has('boostedPi') || m.classes.has('cobicistat');

export interface Interaction { text: string; severity: 'avoid' | 'caution'; cites: string[] }

/**
 * Peri-operative interactions for antiretrovirals (the planned anaesthetic and
 * analgesic drugs are included as "planned" so a boosted regimen flags them
 * even when they are not yet prescribed).
 */
export function hivInteractions(m: ClassifiedMeds, ctx: { egfr: number | null; plannedGa: boolean }): Interaction[] {
  const out: Interaction[] = [];
  const C = ['liverpoolHiv', 'nysdohPeriop'];
  if (isBoosted(m)) {
    out.push({ severity: 'avoid', cites: C, text: 'Boosted regimen (ritonavir/cobicistat) + midazolam: ORAL midazolam is contraindicated; IV midazolam only as a single reduced dose with monitoring.' });
    out.push({ severity: 'caution', cites: C, text: 'Boosted regimen + fentanyl and other CYP3A4 opioids (oxycodone, tramadol, methadone): levels rise — reduce doses, monitor for respiratory depression.' });
    out.push({ severity: 'caution', cites: C, text: 'Boosted regimen + dexamethasone (e.g. antiemetic dose): steroid exposure rises; repeated doses can lower PI/cobicistat levels — prefer a single dose, check the Liverpool database.' });
    if (m.classes.has('amiodarone')) out.push({ severity: 'avoid', cites: C, text: 'Boosted regimen + amiodarone: do not co-administer.' });
    if (m.classes.has('simvastatin')) out.push({ severity: 'avoid', cites: C, text: 'Boosted regimen + simvastatin/lovastatin: contraindicated (rhabdomyolysis).' });
    if (m.classes.has('rivaroxaban') || m.classes.has('apixaban')) out.push({ severity: 'avoid', cites: C, text: 'Boosted regimen + rivaroxaban/apixaban: bleeding risk rises — avoid rivaroxaban; apixaban only with dose review.' });
    if (m.classes.has('ticagrelor') || m.classes.has('clopidogrel')) out.push({ severity: 'avoid', cites: C, text: 'Boosted regimen + ticagrelor (avoid) / clopidogrel (less antiplatelet effect).' });
    if (m.classes.has('steroid') && !m.classes.has('dexamethasone')) out.push({ severity: 'caution', cites: C, text: 'Boosted regimen + corticosteroid: risk of Cushing\'s and adrenal suppression (also inhaled/injected fluticasone, triamcinolone) — steroid cover may be needed.' });
  }
  if (m.classes.has('efavirenz')) out.push({ severity: 'caution', cites: C, text: 'Efavirenz: enzyme induction (lower levels of some opioids, e.g. methadone) and QT prolongation — caution with ondansetron and other QT drugs; avoid oral midazolam.' });
  if (m.classes.has('rifampicin') && m.classes.has('dolutegravir')) out.push({ severity: 'caution', cites: C, text: 'Rifampicin + dolutegravir: dolutegravir 50 mg TWICE daily (and for 2 weeks after rifampicin stops).' });
  if (m.classes.has('rifampicin')) out.push({ severity: 'caution', cites: C, text: 'Rifampicin: strong inducer — lowers opioids, warfarin, DOACs and steroids (steroid cover may need doubling); boosted PIs contraindicated.' });
  if (m.classes.has('dolutegravir') && m.classes.has('metformin')) out.push({ severity: 'caution', cites: C, text: 'Dolutegravir + metformin: metformin levels rise — keep metformin to about 1 g/day and watch renal function.' });
  if (m.classes.has('dolutegravir') && m.classes.has('polyvalentCation')) out.push({ severity: 'caution', cites: C, text: 'Dolutegravir + antacids/calcium/iron/zinc: give dolutegravir 2 h before or 6 h after (with food, calcium/iron may be taken together).' });
  if (m.classes.has('tdf') && (m.classes.has('nsaid') || ctx.plannedGa)) {
    const low = ctx.egfr != null && ctx.egfr < 60;
    out.push({ severity: low ? 'avoid' : 'caution', cites: C, text: `Tenofovir disoproxil (TDF) + NSAIDs: nephrotoxicity${low ? ` — eGFR ${ctx.egfr}: avoid NSAIDs and review the TDF dose (adjust if CrCl <50)` : ' — use NSAIDs short-course only, keep hydrated, recheck creatinine'}.` });
  }
  return out;
}

/** QT-prolonging medicines the patient is on (for a long QTc cross-check). */
export function qtDrugs(m: ClassifiedMeds): string[] {
  return [...new Set([...(m.byClass.qtDrug ?? []), ...(m.byClass.ondansetron ?? []), ...(m.byClass.amiodarone ?? []), ...(m.byClass.efavirenz ?? [])])];
}

/** Peri-operative instruction per class (CHEST 2022, CPOC 2021, ADA 2025, ESC 2022, Woodcock 2020). */
export function periopMedicineAdvice(m: ClassifiedMeds, ctx: { bleedingRisk: 'minimal' | 'low_moderate' | 'high'; crcl: number | null; neuraxial: boolean; grade: string }): { text: string; cites: string[] }[] {
  const out: { text: string; cites: string[] }[] = [];
  const high = ctx.bleedingRisk === 'high';
  const minimal = ctx.bleedingRisk === 'minimal';
  if (m.classes.has('warfarin')) out.push({ cites: ['chest2022', 'asra2018'], text: minimal ? 'Warfarin: minimal-bleeding procedure — usually continue; check INR is in range.' : 'Warfarin: stop 5 days before; check INR the day before (aim ≤1.4 for neuraxial, <1.5 for most surgery); restart 12–24 h after. No bridging for AF (CHEST 2022); bridging only for mechanical mitral valve / very high thrombotic risk after specialist advice.' });
  for (const d of ['apixaban', 'rivaroxaban', 'edoxaban'] as const) {
    if (m.classes.has(d)) out.push({ cites: ['chest2022', 'asra2018'], text: `${d[0].toUpperCase() + d.slice(1)}: ${minimal ? 'minimal-bleeding procedure — may continue or omit the morning dose' : `omit ${high ? '2 days' : '1 day'} before`}${ctx.neuraxial ? '; neuraxial block needs 72 h off (ASRA)' : ''}; restart about 24 h after low/moderate-risk and 48–72 h after high-risk surgery.` });
  }
  if (m.classes.has('dabigatran')) {
    const lowCrcl = ctx.crcl != null && ctx.crcl < 50;
    out.push({ cites: ['chest2022', 'asra2018'], text: `Dabigatran: omit ${lowCrcl ? (high ? '4' : '2') : (high ? '2' : '1')} day(s) before (CrCl ${ctx.crcl ?? 'unknown'} mL/min)${ctx.neuraxial ? '; neuraxial: 72 h if CrCl ≥80, 96 h if 50–79, 120 h if 30–49, avoid below 30 (ASRA)' : ''}.` });
  }
  if (m.classes.has('lmwh')) out.push({ cites: ['asra2018'], text: 'LMWH: last prophylactic dose ≥12 h and therapeutic dose ≥24 h before a neuraxial block or deep block.' });
  if (m.classes.has('aspirin')) out.push({ cites: ['chest2022', 'esc2022'], text: 'Aspirin: usually continue (CHEST 2022); stop ≥7 days only for intracranial, spinal or vitreoretinal surgery or very high bleeding risk after discussion (ESC 2022). Alone it does not bar neuraxial anaesthesia.' });
  if (m.classes.has('clopidogrel')) out.push({ cites: ['chest2022', 'asra2018', 'esc2022'], text: 'Clopidogrel: stop 5 days before (5–7 days for neuraxial) unless a recent stent — then discuss with cardiology first.' });
  if (m.classes.has('ticagrelor')) out.push({ cites: ['chest2022', 'asra2018'], text: 'Ticagrelor: stop 3–5 days before (5–7 days for neuraxial) unless a recent stent — discuss with cardiology.' });
  if (m.classes.has('prasugrel')) out.push({ cites: ['chest2022', 'asra2018'], text: 'Prasugrel: stop 7 days before (7–10 days for neuraxial) unless a recent stent — discuss with cardiology.' });
  if (m.classes.has('nsaid')) out.push({ cites: ['kdigo2024'], text: 'NSAIDs: avoid around surgery if eGFR <60, dehydration, sickle nephropathy, peptic ulcer, or on anticoagulants; otherwise short course only.' });
  if (m.classes.has('sglt2i')) out.push({ cites: ['cpoc2021dm', 'sglt2uk2025', 'ada2025', 'esc2022'], text: 'SGLT2 inhibitor: omit the day before and the day of surgery (UK CPOC / 2025 consensus); ADA and ESC advise 3 days (4 for ertugliflozin) before major surgery. Check ketones if unwell; restart when eating and drinking normally.' });
  if (m.classes.has('metformin')) out.push({ cites: ['cpoc2021dm', 'ada2025'], text: 'Metformin: CPOC — take as normal (omit lunchtime dose if three times daily; omit if contrast and eGFR <60); ADA — hold on the day of surgery. Follow the local protocol.' });
  if (m.classes.has('insulin')) out.push({ cites: ['cpoc2021dm', 'ada2025'], text: 'Insulin: give 75–80% of the usual long-acting basal dose the evening before/morning of surgery; omit short-acting while fasting; VRIII if more than one missed meal (CPOC).' });
  if (m.classes.has('sulfonylurea')) out.push({ cites: ['cpoc2021dm'], text: 'Sulfonylurea: omit on the morning of surgery (hypoglycaemia while fasting).' });
  if (m.classes.has('glp1')) out.push({ cites: ['sglt2uk2025', 'ada2025'], text: 'GLP-1 agonist: generally continue (UK 2025); delayed gastric emptying — consider a full-stomach precaution; ADA/ASA advise holding daily agents on the day and weekly agents a week before.' });
  if (m.classes.has('steroid')) out.push({ cites: ['woodcock2020'], text: 'Corticosteroid: ≥5 mg prednisolone (or equivalent) for ≥4 weeks → adrenal suppression risk: continue the usual dose; hydrocortisone 100 mg IV at induction then 200 mg/24 h for major surgery (Woodcock 2020).' });
  if (m.classes.has('aceiArb')) out.push({ cites: ['esc2022', 'accaha2024'], text: 'ACE inhibitor / ARB: withhold on the day of surgery when there is no heart failure (ESC 2022 IIa B); continue in heart failure with reduced EF.' });
  if (m.classes.has('betaBlocker')) out.push({ cites: ['esc2022'], text: 'Beta-blocker: continue (do not start one routinely before surgery — ESC 2022 III A).' });
  if (m.classes.has('statin')) out.push({ cites: ['esc2022'], text: 'Statin: continue through the peri-operative period (ESC 2022 I B).' });
  if (m.classes.has('diuretic')) out.push({ cites: ['esc2022'], text: 'Diuretic: usually omit on the morning of surgery; check potassium and volume status.' });
  if (m.classes.has('ocpHrt') && (ctx.grade === 'major' || ctx.grade === 'complex')) out.push({ cites: ['nice89'], text: 'Oestrogen-containing contraceptive / HRT: consider stopping 4 weeks before major surgery (VTE risk), with alternative contraception.' });
  if (m.classes.has('immunosuppressant')) out.push({ cites: ['who2018ssi'], text: 'Immunosuppressant: do not stop routinely for SSI prevention (WHO 2018); individual decision with the prescribing specialist (e.g. biologics timed to the dosing cycle).' });
  if (m.classes.has('herbal')) out.push({ cites: ['isthBat2010'], text: 'Herbal remedies / supplements (ginkgo, garlic, ginseng, fish oil, "agbo"): stop about 1–2 weeks before surgery — some increase bleeding.' });
  return out;
}
