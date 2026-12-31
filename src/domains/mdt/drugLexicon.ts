/**
 * Drug names → one generic key and its therapeutic classes, for the MDT
 * medication harmonisation (reconcile.ts). Pure.
 *
 * Keys are the BNF database ids (src/data/bnfDrugDatabase.ts) where that
 * database has the drug, so its renal / hepatic risk and interaction data can
 * be read for the same drug. Names include the brands commonly written in
 * Nigerian hospitals (Augmentin, Flagyl, Septrin, Voltaren, Clexane…).
 *
 * Classes drive therapeutic-duplication, interaction and allergy checks. The
 * 'qt' class marks drugs that prolong the QT interval.
 */

export type DrugClass =
  | 'nsaid' | 'antiplatelet' | 'anticoagulant' | 'vka' | 'lmwh' | 'doac'
  | 'acei' | 'arb' | 'loop' | 'thiazide' | 'k_sparing' | 'k_supplement'
  | 'aminoglycoside' | 'glycopeptide' | 'penicillin' | 'cephalosporin' | 'carbapenem' | 'sulfonamide'
  | 'macrolide' | 'quinolone' | 'nitroimidazole' | 'azole' | 'tetracycline' | 'lincosamide'
  | 'ssri' | 'snri' | 'tca' | 'maoi' | 'opioid' | 'serotonergic_opioid' | 'benzodiazepine' | 'gabapentinoid'
  | 'corticosteroid' | 'ppi' | 'h2' | 'metformin' | 'sulfonylurea' | 'insulin'
  | 'beta_blocker' | 'ccb' | 'statin' | 'digoxin' | 'amiodarone' | 'theophylline'
  | 'methotrexate' | 'thiopurine' | 'allopurinol' | 'enzyme_inducer' | 'antipsychotic'
  | 'nitrate' | 'pde5' | 'lithium' | 'contrast' | 'qt'
  | 'antitubercular' | 'hormonal_contraceptive' | 'antiretroviral' | 'calcium_iv';

export interface DrugDef {
  key: string;
  /** Display name. */
  label: string;
  /** Lower-case names and brands that mean this drug. */
  names: string[];
  classes: DrugClass[];
}

const d = (key: string, label: string, names: string[], classes: DrugClass[] = []): DrugDef =>
  ({ key, label, names: [label.toLowerCase(), ...names], classes });

export const DRUGS: DrugDef[] = [
  // Analgesics
  d('paracetamol', 'Paracetamol', ['acetaminophen', 'panadol', 'emzor paracetamol', 'calpol', 'tylenol', 'pcm', 'perfalgan']),
  d('ibuprofen', 'Ibuprofen', ['brufen', 'nurofen', 'advil'], ['nsaid']),
  d('diclofenac', 'Diclofenac', ['voltaren', 'voltarol', 'cataflam', 'olfen', 'diclofenac sodium', 'diclofenac potassium'], ['nsaid']),
  d('ketorolac', 'Ketorolac', ['toradol'], ['nsaid']),
  d('naproxen', 'Naproxen', ['naprosyn'], ['nsaid']),
  d('piroxicam', 'Piroxicam', ['feldene'], ['nsaid']),
  d('meloxicam', 'Meloxicam', ['mobic'], ['nsaid']),
  d('celecoxib', 'Celecoxib', ['celebrex'], ['nsaid']),
  d('aceclofenac', 'Aceclofenac', ['airtal'], ['nsaid']),
  d('tramadol', 'Tramadol', ['tramal', 'ultram', 'tramacet'], ['opioid', 'serotonergic_opioid']),
  d('morphine', 'Morphine', ['mst', 'oramorph', 'morphine sulphate', 'morphine sulfate'], ['opioid']),
  d('pethidine', 'Pethidine', ['meperidine', 'demerol'], ['opioid', 'serotonergic_opioid']),
  d('pentazocine', 'Pentazocine', ['fortwin', 'talwin'], ['opioid']),
  d('codeine', 'Codeine', ['codeine phosphate'], ['opioid']),
  d('dihydrocodeine', 'Dihydrocodeine', ['df118'], ['opioid']),
  d('fentanyl', 'Fentanyl', ['durogesic'], ['opioid', 'serotonergic_opioid']),
  d('methadone', 'Methadone', [], ['opioid', 'serotonergic_opioid', 'qt']),
  d('oxycodone', 'Oxycodone', ['oxycontin', 'oxynorm'], ['opioid']),
  d('buprenorphine', 'Buprenorphine', ['temgesic', 'subutex'], ['opioid']),
  // Antiplatelets and anticoagulants
  d('aspirin_antiplatelet', 'Aspirin', ['acetylsalicylic acid', 'asa', 'cardiprin', 'ecotrin', 'low dose aspirin', 'aspirin 75'], ['antiplatelet']),
  d('clopidogrel', 'Clopidogrel', ['plavix'], ['antiplatelet']),
  d('ticagrelor', 'Ticagrelor', ['brilinta'], ['antiplatelet']),
  d('warfarin', 'Warfarin', ['coumadin', 'marevan'], ['anticoagulant', 'vka']),
  d('heparin', 'Heparin', ['unfractionated heparin', 'ufh', 'heparin sodium'], ['anticoagulant']),
  d('enoxaparin', 'Enoxaparin', ['clexane', 'lovenox', 'lmwh', 'low molecular weight heparin'], ['anticoagulant', 'lmwh']),
  d('dalteparin', 'Dalteparin', ['fragmin'], ['anticoagulant', 'lmwh']),
  d('rivaroxaban', 'Rivaroxaban', ['xarelto'], ['anticoagulant', 'doac']),
  d('apixaban', 'Apixaban', ['eliquis'], ['anticoagulant', 'doac']),
  d('dabigatran', 'Dabigatran', ['pradaxa'], ['anticoagulant', 'doac']),
  // Renin–angiotensin, diuretics, potassium
  d('lisinopril', 'Lisinopril', ['zestril'], ['acei']),
  d('enalapril', 'Enalapril', ['renitec'], ['acei']),
  d('ramipril', 'Ramipril', ['tritace'], ['acei']),
  d('captopril', 'Captopril', ['capoten'], ['acei']),
  d('perindopril', 'Perindopril', ['coversyl'], ['acei']),
  d('losartan', 'Losartan', ['cozaar'], ['arb']),
  d('valsartan', 'Valsartan', ['diovan'], ['arb']),
  d('telmisartan', 'Telmisartan', ['micardis'], ['arb']),
  d('irbesartan', 'Irbesartan', ['aprovel'], ['arb']),
  d('candesartan', 'Candesartan', ['atacand'], ['arb']),
  d('furosemide', 'Furosemide', ['frusemide', 'lasix'], ['loop']),
  d('bumetanide', 'Bumetanide', ['burinex'], ['loop']),
  d('torasemide', 'Torasemide', [], ['loop']),
  d('hydrochlorothiazide', 'Hydrochlorothiazide', ['hctz', 'moduretic'], ['thiazide']),
  d('bendroflumethiazide', 'Bendroflumethiazide', ['bendrofluazide'], ['thiazide']),
  d('indapamide', 'Indapamide', ['natrilix'], ['thiazide']),
  d('spironolactone', 'Spironolactone', ['aldactone'], ['k_sparing']),
  d('amiloride', 'Amiloride', ['midamor'], ['k_sparing']),
  d('eplerenone', 'Eplerenone', ['inspra'], ['k_sparing']),
  d('triamterene', 'Triamterene', ['dyazide'], ['k_sparing']),
  d('potassium_chloride', 'Potassium chloride', ['kcl', 'slow-k', 'slow k', 'sando-k', 'sando k', 'potassium supplement', 'oral potassium'], ['k_supplement']),
  // Antibiotics
  d('gentamicin', 'Gentamicin', ['genticin', 'garamycin'], ['aminoglycoside']),
  d('amikacin', 'Amikacin', [], ['aminoglycoside']),
  d('streptomycin', 'Streptomycin', [], ['aminoglycoside']),
  d('vancomycin', 'Vancomycin', ['vancocin'], ['glycopeptide']),
  d('teicoplanin', 'Teicoplanin', ['targocid'], ['glycopeptide']),
  d('amoxicillin', 'Amoxicillin', ['amoxycillin', 'amoxil'], ['penicillin']),
  d('amoxicillin_clavulanate', 'Co-amoxiclav', ['amoxicillin clavulanate', 'amoxicillin-clavulanate', 'amoxicillin/clavulanate', 'amoxicillin clavulanic acid', 'amoxiclav', 'augmentin', 'clavulin'], ['penicillin']),
  d('ampicillin', 'Ampicillin', ['penbritin'], ['penicillin']),
  d('ampiclox', 'Ampicillin-cloxacillin', ['ampiclox', 'ampicillin cloxacillin', 'ampicillin/cloxacillin'], ['penicillin']),
  d('cloxacillin', 'Cloxacillin', ['orbenin'], ['penicillin']),
  d('flucloxacillin', 'Flucloxacillin', ['floxapen'], ['penicillin']),
  d('benzylpenicillin', 'Benzylpenicillin', ['penicillin g', 'crystalline penicillin', 'xpen', 'x-pen', 'benzyl penicillin'], ['penicillin']),
  d('phenoxymethylpenicillin', 'Phenoxymethylpenicillin', ['penicillin v', 'pen v'], ['penicillin']),
  d('piperacillin_tazobactam', 'Piperacillin-tazobactam', ['piperacillin', 'tazocin', 'pip-taz', 'piptaz'], ['penicillin']),
  d('ceftriaxone', 'Ceftriaxone', ['rocephin', 'rocephine'], ['cephalosporin']),
  d('cefuroxime', 'Cefuroxime', ['zinnat', 'zinacef', 'cefuroxime axetil'], ['cephalosporin']),
  d('ceftazidime', 'Ceftazidime', ['fortum'], ['cephalosporin']),
  d('cefotaxime', 'Cefotaxime', ['claforan'], ['cephalosporin']),
  d('cefixime', 'Cefixime', ['suprax'], ['cephalosporin']),
  d('cefalexin', 'Cefalexin', ['cephalexin', 'keflex'], ['cephalosporin']),
  d('cefazolin', 'Cefazolin', ['ancef'], ['cephalosporin']),
  d('cefepime', 'Cefepime', ['maxipime'], ['cephalosporin']),
  d('cefpodoxime', 'Cefpodoxime', ['orelox'], ['cephalosporin']),
  d('meropenem', 'Meropenem', ['meronem'], ['carbapenem']),
  d('imipenem', 'Imipenem', ['tienam', 'imipenem cilastatin'], ['carbapenem']),
  d('ertapenem', 'Ertapenem', ['invanz'], ['carbapenem']),
  d('cotrimoxazole', 'Co-trimoxazole', ['co trimoxazole', 'septrin', 'bactrim', 'trimethoprim-sulfamethoxazole', 'trimethoprim sulfamethoxazole', 'sulfamethoxazole'], ['sulfonamide']),
  d('erythromycin', 'Erythromycin', ['erythrocin'], ['macrolide', 'qt']),
  d('clarithromycin', 'Clarithromycin', ['klacid'], ['macrolide', 'qt']),
  d('azithromycin', 'Azithromycin', ['zithromax', 'azithral'], ['macrolide', 'qt']),
  d('ciprofloxacin', 'Ciprofloxacin', ['cipro', 'ciprotab', 'ciprobay', 'ciproxin'], ['quinolone', 'qt']),
  d('levofloxacin', 'Levofloxacin', ['tavanic', 'levoflox'], ['quinolone', 'qt']),
  d('ofloxacin', 'Ofloxacin', ['tarivid'], ['quinolone', 'qt']),
  d('moxifloxacin', 'Moxifloxacin', ['avelox'], ['quinolone', 'qt']),
  d('metronidazole', 'Metronidazole', ['flagyl', 'metrogyl'], ['nitroimidazole']),
  d('tinidazole', 'Tinidazole', ['fasigyn'], ['nitroimidazole']),
  d('fluconazole', 'Fluconazole', ['diflucan'], ['azole', 'qt']),
  d('ketoconazole', 'Ketoconazole', ['nizoral'], ['azole']),
  d('itraconazole', 'Itraconazole', ['sporanox'], ['azole']),
  d('voriconazole', 'Voriconazole', ['vfend'], ['azole', 'qt']),
  d('clindamycin', 'Clindamycin', ['dalacin'], ['lincosamide']),
  d('doxycycline', 'Doxycycline', ['vibramycin'], ['tetracycline']),
  d('linezolid', 'Linezolid', ['zyvox'], ['maoi']),
  d('nitrofurantoin', 'Nitrofurantoin', ['macrodantin'], []),
  d('rifampicin', 'Rifampicin', ['rifadin', 'rifampin'], ['enzyme_inducer']),
  d('isoniazid', 'Isoniazid', ['inh'], ['antitubercular']),
  d('pyrazinamide', 'Pyrazinamide', ['pza'], ['antitubercular']),
  d('ethambutol', 'Ethambutol', ['myambutol'], []),
  // Trimethoprim alone (co-trimoxazole above): raises potassium, adds to methotrexate toxicity.
  d('trimethoprim', 'Trimethoprim', ['monotrim'], []),
  // CNS
  d('fluoxetine', 'Fluoxetine', ['prozac'], ['ssri']),
  d('sertraline', 'Sertraline', ['zoloft', 'lustral'], ['ssri']),
  d('citalopram', 'Citalopram', ['cipramil'], ['ssri', 'qt']),
  d('escitalopram', 'Escitalopram', ['lexapro', 'cipralex'], ['ssri', 'qt']),
  d('paroxetine', 'Paroxetine', ['seroxat', 'paxil'], ['ssri']),
  d('venlafaxine', 'Venlafaxine', ['efexor'], ['snri']),
  d('duloxetine', 'Duloxetine', ['cymbalta'], ['snri']),
  d('amitriptyline', 'Amitriptyline', ['tryptizol', 'elavil'], ['tca', 'qt']),
  d('imipramine', 'Imipramine', ['tofranil'], ['tca']),
  d('nortriptyline', 'Nortriptyline', [], ['tca']),
  d('diazepam', 'Diazepam', ['valium'], ['benzodiazepine']),
  d('lorazepam', 'Lorazepam', ['ativan'], ['benzodiazepine']),
  d('midazolam', 'Midazolam', ['hypnovel', 'dormicum'], ['benzodiazepine']),
  d('bromazepam', 'Bromazepam', ['lexotan'], ['benzodiazepine']),
  d('alprazolam', 'Alprazolam', ['xanax'], ['benzodiazepine']),
  d('clonazepam', 'Clonazepam', ['rivotril'], ['benzodiazepine']),
  d('chlordiazepoxide', 'Chlordiazepoxide', ['librium'], ['benzodiazepine']),
  d('gabapentin', 'Gabapentin', ['neurontin'], ['gabapentinoid']),
  d('pregabalin', 'Pregabalin', ['lyrica'], ['gabapentinoid']),
  d('carbamazepine', 'Carbamazepine', ['tegretol'], ['enzyme_inducer']),
  d('phenytoin', 'Phenytoin', ['epanutin', 'dilantin'], ['enzyme_inducer']),
  d('phenobarbital', 'Phenobarbital', ['phenobarbitone', 'luminal'], ['enzyme_inducer']),
  d('sodium_valproate', 'Sodium valproate', ['valproate', 'epilim', 'depakine']),
  d('levetiracetam', 'Levetiracetam', ['keppra']),
  d('haloperidol', 'Haloperidol', ['haldol', 'serenace'], ['antipsychotic', 'qt']),
  d('chlorpromazine', 'Chlorpromazine', ['largactil'], ['antipsychotic', 'qt']),
  d('olanzapine', 'Olanzapine', ['zyprexa'], ['antipsychotic']),
  d('quetiapine', 'Quetiapine', ['seroquel'], ['antipsychotic', 'qt']),
  d('risperidone', 'Risperidone', ['risperdal'], ['antipsychotic']),
  d('lithium', 'Lithium', ['lithium carbonate', 'priadel', 'camcolit'], ['lithium']),
  // Steroids, gut
  d('prednisolone', 'Prednisolone', ['deltacortril'], ['corticosteroid']),
  d('prednisone', 'Prednisone', [], ['corticosteroid']),
  d('dexamethasone', 'Dexamethasone', ['decadron'], ['corticosteroid']),
  d('hydrocortisone', 'Hydrocortisone', ['solu-cortef', 'solucortef', 'efcortesol'], ['corticosteroid']),
  d('methylprednisolone', 'Methylprednisolone', ['solu-medrol', 'solumedrol', 'depo-medrol', 'medrol'], ['corticosteroid']),
  d('omeprazole', 'Omeprazole', ['losec', 'prilosec', 'omez'], ['ppi']),
  d('esomeprazole', 'Esomeprazole', ['nexium'], ['ppi']),
  d('pantoprazole', 'Pantoprazole', ['protonix', 'pantoloc', 'controloc'], ['ppi']),
  d('lansoprazole', 'Lansoprazole', ['zoton', 'prevacid'], ['ppi']),
  d('ranitidine', 'Ranitidine', ['zantac'], ['h2']),
  d('famotidine', 'Famotidine', ['pepcid'], ['h2']),
  d('cimetidine', 'Cimetidine', ['tagamet'], ['h2']),
  d('ondansetron', 'Ondansetron', ['zofran'], ['qt']),
  d('domperidone', 'Domperidone', ['motilium'], ['qt']),
  d('metoclopramide', 'Metoclopramide', ['maxolon', 'plasil', 'reglan']),
  // Diabetes
  d('metformin', 'Metformin', ['glucophage'], ['metformin']),
  d('glibenclamide', 'Glibenclamide', ['glyburide', 'daonil'], ['sulfonylurea']),
  d('gliclazide', 'Gliclazide', ['diamicron'], ['sulfonylurea']),
  d('glimepiride', 'Glimepiride', ['amaryl'], ['sulfonylurea']),
  d('insulin_soluble', 'Insulin', ['soluble insulin', 'actrapid', 'mixtard', 'humulin', 'lantus', 'insulin glargine', 'glargine', 'novorapid', 'insulin aspart', 'levemir', 'regular insulin', 'premixed insulin'], ['insulin']),
  // Cardiovascular
  d('amlodipine', 'Amlodipine', ['norvasc', 'amlovas', 'istin'], ['ccb']),
  d('nifedipine', 'Nifedipine', ['adalat'], ['ccb']),
  d('atenolol', 'Atenolol', ['tenormin'], ['beta_blocker']),
  d('propranolol', 'Propranolol', ['inderal'], ['beta_blocker']),
  d('metoprolol', 'Metoprolol', ['lopressor', 'betaloc'], ['beta_blocker']),
  d('bisoprolol', 'Bisoprolol', ['concor', 'cardicor'], ['beta_blocker']),
  d('carvedilol', 'Carvedilol', ['dilatrend'], ['beta_blocker']),
  d('methyldopa', 'Methyldopa', ['aldomet']),
  d('hydralazine', 'Hydralazine', ['apresoline']),
  d('atorvastatin', 'Atorvastatin', ['lipitor'], ['statin']),
  d('simvastatin', 'Simvastatin', ['zocor'], ['statin']),
  d('rosuvastatin', 'Rosuvastatin', ['crestor'], ['statin']),
  d('digoxin', 'Digoxin', ['lanoxin'], ['digoxin']),
  d('amiodarone', 'Amiodarone', ['cordarone'], ['amiodarone', 'qt']),
  d('glyceryl_trinitrate', 'Glyceryl trinitrate', ['gtn', 'nitroglycerin', 'nitroglycerine'], ['nitrate']),
  d('isosorbide_dinitrate', 'Isosorbide dinitrate', ['isosorbide mononitrate', 'isordil', 'imdur', 'isosorbide'], ['nitrate']),
  d('sildenafil', 'Sildenafil', ['viagra', 'revatio'], ['pde5']),
  d('tadalafil', 'Tadalafil', ['cialis'], ['pde5']),
  // Respiratory, immunology, other
  d('aminophylline', 'Aminophylline', [], ['theophylline']),
  d('theophylline', 'Theophylline', ['uniphyllin'], ['theophylline']),
  d('salbutamol', 'Salbutamol', ['ventolin', 'albuterol']),
  d('methotrexate', 'Methotrexate', ['maxtrex'], ['methotrexate']),
  d('azathioprine', 'Azathioprine', ['imuran'], ['thiopurine']),
  d('allopurinol', 'Allopurinol', ['zyloric'], ['allopurinol']),
  d('colchicine', 'Colchicine', []),
  d('quinine', 'Quinine', ['quinine sulphate', 'quinine dihydrochloride'], ['qt']),
  d('artemether_lumefantrine', 'Artemether-lumefantrine', ['artemether lumefantrine', 'coartem', 'lonart', 'lumartem', 'amatem'], ['qt']),
  d('artesunate', 'Artesunate', []),
  d('hydroxychloroquine', 'Hydroxychloroquine', ['plaquenil'], ['qt']),
  d('chloroquine', 'Chloroquine', ['nivaquine'], ['qt']),
  // Hormonal contraception (rifampicin makes pills and implants unreliable; the progestogen injection is not affected).
  d('combined_oral_contraceptive', 'Combined oral contraceptive', ['combined pill', 'combined oral contraceptive pill', 'coc', 'microgynon', 'ethinylestradiol', 'ethinyl estradiol', 'ethinyloestradiol', 'yasmin', 'marvelon', 'logynon'], ['hormonal_contraceptive']),
  d('progestogen_only_pill', 'Progestogen-only pill', ['mini pill', 'minipill', 'desogestrel', 'cerazette', 'norgeston', 'micronor'], ['hormonal_contraceptive']),
  d('levonorgestrel', 'Levonorgestrel', ['postinor', 'postinor-2', 'jadelle', 'levonorgestrel implant', 'emergency contraceptive pill'], ['hormonal_contraceptive']),
  d('etonogestrel_implant', 'Etonogestrel implant', ['implanon', 'nexplanon', 'etonogestrel', 'contraceptive implant'], ['hormonal_contraceptive']),
  // Antiretrovirals (rifampicin lowers their levels).
  d('tenofovir_lamivudine_dolutegravir', 'Tenofovir-lamivudine-dolutegravir', ['tld', 'tenofovir lamivudine dolutegravir', 'tenofovir/lamivudine/dolutegravir'], ['antiretroviral']),
  d('tenofovir', 'Tenofovir', ['tdf', 'tenofovir disoproxil', 'viread', 'truvada', 'tenofovir lamivudine'], ['antiretroviral']),
  d('lamivudine', 'Lamivudine', ['3tc', 'epivir'], ['antiretroviral']),
  d('dolutegravir', 'Dolutegravir', ['tivicay', 'dtg'], ['antiretroviral']),
  d('efavirenz', 'Efavirenz', ['stocrin', 'sustiva', 'efv', 'tenofovir lamivudine efavirenz', 'tle'], ['antiretroviral', 'qt']),
  d('nevirapine', 'Nevirapine', ['viramune', 'nvp'], ['antiretroviral']),
  d('lopinavir_ritonavir', 'Lopinavir-ritonavir', ['lopinavir', 'kaletra', 'aluvia', 'lpv/r', 'ritonavir'], ['antiretroviral', 'qt']),
  d('atazanavir', 'Atazanavir', ['reyataz', 'atazanavir ritonavir', 'atv/r'], ['antiretroviral']),
  d('zidovudine', 'Zidovudine', ['azt', 'retrovir'], ['antiretroviral']),
  d('abacavir', 'Abacavir', ['ziagen'], ['antiretroviral']),
  // IV calcium (ceftriaxone precipitates with calcium in neonates).
  d('calcium_gluconate', 'Calcium gluconate', ['calcium gluconate 10%', 'ca gluconate'], ['calcium_iv']),
  d('calcium_chloride', 'Calcium chloride', ['cacl2'], ['calcium_iv']),
  d('ringers_lactate', 'Ringer’s lactate', ['ringers lactate', "ringer's lactate", 'ringer lactate', 'hartmann', 'hartmanns', "hartmann's solution", 'compound sodium lactate'], ['calcium_iv']),
  d('iodinated_contrast', 'Iodinated contrast', ['contrast', 'contrast medium', 'iv contrast', 'omnipaque', 'iohexol', 'ultravist', 'ct contrast'], ['contrast']),
  d('tranexamic_acid', 'Tranexamic acid', ['cyklokapron', 'txa']),
  d('ferrous_sulfate', 'Ferrous sulphate', ['ferrous sulfate', 'iron tablets', 'fesolate']),
  d('folic_acid', 'Folic acid', ['folate']),
  d('ascorbic_acid', 'Vitamin C', ['ascorbic acid']),
  d('zinc_sulfate', 'Zinc', ['zinc sulphate', 'zinc sulfate']),
  d('multivitamin', 'Multivitamin', ['multivite', 'vitamin b complex']),
  d('lactulose', 'Lactulose', ['duphalac']),
  // Topical (allergy checks only: a local route takes no part in systemic checks)
  d('silver_sulfadiazine', 'Silver sulfadiazine', ['silver sulphadiazine', 'flamazine', 'dermazin', 'ssd cream'], ['sulfonamide']),
  d('mupirocin', 'Mupirocin', ['bactroban']),
  d('fusidic_acid_cream', 'Fusidic acid', ['fucidin', 'fusidic acid cream']),
];

export const DRUG_BY_KEY: Record<string, DrugDef> = Object.fromEntries(DRUGS.map(x => [x.key, x]));

/** Strength, form and route words removed before a name is matched. */
const NOISE = /\b(\d+(\.\d+)?\s*(mg|mcg|µg|ug|g|gm|ml|iu|units?|%)(\/\d*\s*(ml|kg|h))?|tabs?|tablets?|caps?|capsules?|inj(ection)?s?|syrup|susp(ension)?|suppos(itory|itories)?|cream|ointment|gel|drops?|iv|im|sc|po|oral|stat|nocte|mane|bd|tds|qds|od|prn|daily|sr|mr|xr|er|retard|forte|plus|elixir|infusion|vial|amp(oule)?s?)\b/g;

/** "Tab. Augmentin 625mg" → "augmentin". */
export function cleanName(raw: string): string {
  return (raw || '').toLowerCase()
    .replace(/[()[\]{},;:.+]/g, ' ')
    .replace(NOISE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Longest names first, so "amoxicillin clavulanate" wins over "amoxicillin".
const NAME_INDEX: Array<{ name: string; key: string; re: RegExp }> = DRUGS
  .flatMap(x => x.names.map(name => ({ name, key: x.key })))
  .sort((a, b) => b.name.length - a.name.length)
  .map(x => ({ ...x, re: new RegExp(`(^|[^a-z])${x.name.replace(/[.*+?^${}()|[\]\\/-]/g, m => (m === '-' || m === '/' ? '[-/ ]?' : `\\${m}`))}([^a-z]|$)`) }));

export interface ResolvedDrug {
  /** The lexicon key, or "unknown:<cleaned name>" for a drug the app does not know. */
  key: string;
  label: string;
  classes: DrugClass[];
  known: boolean;
}

/** One written drug name → its generic key and classes. Unknown names keep their own cleaned name as the key. */
export function resolveDrug(raw: string): ResolvedDrug {
  const lower = (raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  const cleaned = cleanName(raw);
  for (const n of NAME_INDEX) {
    if (n.re.test(lower) || (cleaned && n.re.test(cleaned))) {
      const def = DRUG_BY_KEY[n.key];
      return { key: def.key, label: def.label, classes: def.classes, known: true };
    }
  }
  const label = (raw || '').trim();
  return { key: `unknown:${cleaned || lower}`, label, classes: [], known: false };
}

/** Classes that apply to the whole body: a topical, eye or ear medicine does not take part in systemic checks. */
export const LOCAL_ROUTE = /\b(topical|cream|ointment|gel|eye|ophthalmic|ear|otic|nasal spray|mouthwash|dressing|skin|patch test)\b/i;
export const isSystemicRoute = (route?: string) => !route || !LOCAL_ROUTE.test(route);

export const CLASS_LABEL: Partial<Record<DrugClass, string>> = {
  nsaid: 'NSAID', antiplatelet: 'antiplatelet', anticoagulant: 'anticoagulant', acei: 'ACE inhibitor', arb: 'angiotensin receptor blocker',
  loop: 'loop diuretic', thiazide: 'thiazide diuretic', k_sparing: 'potassium-sparing diuretic', k_supplement: 'potassium supplement',
  aminoglycoside: 'aminoglycoside', penicillin: 'penicillin', cephalosporin: 'cephalosporin', carbapenem: 'carbapenem',
  sulfonamide: 'sulfonamide', macrolide: 'macrolide', quinolone: 'fluoroquinolone', nitroimidazole: 'nitroimidazole',
  ssri: 'SSRI', snri: 'SNRI', tca: 'tricyclic antidepressant', opioid: 'opioid', benzodiazepine: 'benzodiazepine',
  gabapentinoid: 'gabapentinoid', corticosteroid: 'systemic corticosteroid', ppi: 'proton pump inhibitor', h2: 'H2 blocker',
  sulfonylurea: 'sulfonylurea', insulin: 'insulin', beta_blocker: 'beta blocker', ccb: 'calcium channel blocker', statin: 'statin',
  antipsychotic: 'antipsychotic', glycopeptide: 'glycopeptide', azole: 'azole antifungal', tetracycline: 'tetracycline',
  lincosamide: 'lincosamide', antitubercular: 'anti-tuberculosis', hormonal_contraceptive: 'hormonal contraceptive',
  antiretroviral: 'antiretroviral', calcium_iv: 'IV calcium',
};
