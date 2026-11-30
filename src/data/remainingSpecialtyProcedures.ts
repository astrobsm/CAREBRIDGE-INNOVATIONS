/**
 * Procedures for the remaining specialties added in the specialty audit
 * (batch 4b, 30 Nov 2026) — paediatrics / newborn, obstetrics and
 * gynaecology, skin, ENT, eye, urology and oncology — for the surgical
 * procedure catalogue (surgicalFees.ts `surgicalProcedures`, category
 * 'other_specialties'). Pure data.
 *
 * Only procedures the catalogue did not already contain were added. Already
 * present and NOT duplicated: skin / cervical / endometrial bedside biopsy
 * (billingActivities PROC-BIOPSY), excision and incisional biopsy of skin
 * lesions, intralesional steroid injection (minor-007, also used for alopecia
 * areata), hydrocelectomy, herniotomy and orchidopexy for an undescended
 * testis (batch 3), hypospadias and urethrocutaneous fistula repair (batch 1),
 * eyelid and ear / nose laceration repair, nasal septal haematoma drainage
 * (trauma repair), lumbar puncture, exchange transfusion for sickle cell
 * disease, bone marrow, chest drain and IV infusion sessions (batch 4a), core
 * biopsy and lymph node excision (batch 3). Simple urinary catheterisation
 * and IV cannulation are nursing activities (NRS-CATHETER, NRS-IV-START).
 *
 * FEES ARE PROVISIONAL (feeToConfirm: true), as in batches 1–4a: no new price
 * level was invented — every entry copies the min / max / default fee of an
 * existing entry (`feeMirrors`) for the owner to confirm
 * (stage5-inputs/remaining-specialties-procedure-fees-to-confirm.csv). The
 * fee is the doctor's professional fee only; consumables (packs, catheters,
 * implants, contraceptive devices, drugs, blood) are charged separately.
 *
 * CHECK: several entries are only right if the practice offers them (marked);
 * the owner may delete those rather than price them.
 */
import type { ProcedureComplexity, SurgicalProcedure } from './surgicalFees';

/** The groups the procedure picker shows them under. */
export const REMAINING_SPECIALTY_GROUPS = [
  { id: 'paediatric', label: 'Paediatrics and the newborn' },
  { id: 'obgyn', label: 'Obstetrics and gynaecology' },
  { id: 'skin', label: 'Skin (dermatology)' },
  { id: 'ent', label: 'Ear, nose and throat' },
  { id: 'eye', label: 'Eye' },
  { id: 'urology', label: 'Urology and the penis / scrotum' },
  { id: 'oncology', label: 'Oncology' },
] as const;
export type RemainingSpecialtyGroup = typeof REMAINING_SPECIALTY_GROUPS[number]['id'];

/** Fee levels, each copied from an existing entry (`mirror`). Owner to confirm. */
export const REMAINING_SPECIALTY_FEE_TIERS = {
  bedside: { mirror: 'minor-007', mirrorName: 'Keloid Steroid Injection', complexity: 'level1', minFee: 50000, maxFee: 80000, defaultFee: 65000 },
  minor: { mirror: 'minor-006', mirrorName: 'Incision & Drainage (Abscess)', complexity: 'level1', minFee: 60000, maxFee: 120000, defaultFee: 90000 },
  minorPlus: { mirror: 'minor-008', mirrorName: 'Minor Scar Revision', complexity: 'level1', minFee: 100000, maxFee: 200000, defaultFee: 150000 },
  intermediate: { mirror: 'intermediate-002', mirrorName: 'Debridement of Chronic Wound', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
  intermediateHigh: { mirror: 'intermediate-006', mirrorName: 'Carpal Tunnel Release', complexity: 'level2', minFee: 300000, maxFee: 500000, defaultFee: 400000 },
} as const satisfies Record<string, { mirror: string; mirrorName: string; complexity: ProcedureComplexity; minFee: number; maxFee: number; defaultFee: number }>;
type Tier = keyof typeof REMAINING_SPECIALTY_FEE_TIERS;

const LABEL: Record<ProcedureComplexity, string> = { level1: 'Minor', level2: 'Intermediate', level3: 'Major', level4: 'Super Major' };

function p(id: string, name: string, group: RemainingSpecialtyGroup, tier: Tier, description: string, synonyms: string[], extraNote?: string): SurgicalProcedure {
  const fee = REMAINING_SPECIALTY_FEE_TIERS[tier];
  return {
    id, name, category: 'other_specialties', complexity: fee.complexity, complexityLabel: LABEL[fee.complexity],
    minFee: fee.minFee, maxFee: fee.maxFee, defaultFee: fee.defaultFee,
    description, region: group, synonyms, feeToConfirm: true, feeMirrors: fee.mirror,
    notes: `Fee provisional: copied from ${fee.mirror} (${fee.mirrorName}) for the owner to confirm. Consumables, devices, drugs and blood are charged separately.${extraNote ? ` ${extraNote}` : ''}`,
  };
}

export const REMAINING_SPECIALTY_PROCEDURES: SurgicalProcedure[] = [
  // ── Paediatrics and the newborn ──────────────────────────────────────────
  // CHECK: only with neonatal nursing, blood bank and bilirubin monitoring.
  p('os-paed-001', 'Neonatal exchange transfusion (double-volume, hyperbilirubinaemia)', 'paediatric', 'intermediate', 'Double-volume exchange transfusion through an umbilical venous catheter for bilirubin at the NICE CG98 exchange threshold or with bilirubin encephalopathy.',
    ['exchange transfusion newborn', 'NNJ exchange', 'neonatal jaundice exchange', 'EBT'], 'CHECK: only if the practice has neonatal facilities.'),
  p('os-paed-002', 'Umbilical venous catheter insertion (newborn)', 'paediatric', 'minor', 'Sterile umbilical venous catheterisation for emergency access, exchange transfusion or fluids in a newborn.',
    ['UVC', 'umbilical catheter', 'umbilical line']),
  p('os-paed-003', 'Intraosseous access (child resuscitation)', 'paediatric', 'bedside', 'Intraosseous needle in the proximal tibia for fluids and drugs when IV access fails in a shocked child (ETAT / APLS).',
    ['IO', 'intraosseous', 'IO needle', 'bone access']),
  // ── Obstetrics and gynaecology ───────────────────────────────────────────
  p('os-og-001', 'Manual vacuum aspiration (MVA) — incomplete miscarriage / retained products', 'obgyn', 'minorPlus', 'Uterine evacuation with a manual vacuum aspirator under paracervical block and analgesia (WHO 2022), with tissue for histology.',
    ['MVA', 'evacuation of retained products', 'ERPC', 'uterine evacuation', 'D&C', 'post-abortal care']),
  p('os-og-002', 'Bartholin cyst / abscess — marsupialisation or Word catheter', 'obgyn', 'minorPlus', 'Drainage and marsupialisation (or Word catheter) of a Bartholin cyst or abscess.',
    ['Bartholin abscess', 'Bartholin cyst', 'marsupialisation']),
  p('os-og-003', 'Cervical screen-and-treat: HPV test / VIA with thermal ablation or cryotherapy', 'obgyn', 'minor', 'Visual inspection with acetic acid or HPV-based screening, with same-visit thermal ablation / cryotherapy of an eligible lesion (WHO 2021).',
    ['VIA', 'cervical screening', 'thermal ablation', 'cryotherapy cervix', 'pap smear', 'screen and treat']),
  p('os-og-004', 'Contraceptive implant insertion or removal', 'obgyn', 'bedside', 'Subdermal etonogestrel / levonorgestrel implant insertion or removal under local anaesthetic.',
    ['implant', 'Implanon', 'Jadelle', 'Nexplanon', 'family planning implant']),
  p('os-og-005', 'Intrauterine device (copper IUD / LNG-IUS) insertion or removal', 'obgyn', 'bedside', 'IUD insertion with sterile technique after excluding pregnancy and infection; removal / replacement.',
    ['IUD', 'IUCD', 'coil', 'Mirena', 'LNG-IUS', 'copper T']),
  // CHECK: obstetric procedure — only if the practice manages deliveries.
  p('os-og-006', 'Manual removal of the placenta (under anaesthesia)', 'obgyn', 'minorPlus', 'Manual removal of a retained placenta under regional / general anaesthesia with a single dose of antibiotic (WHO 2023).',
    ['retained placenta', 'MROP', 'manual removal of placenta'], 'CHECK: only if the practice manages deliveries.'),
  // ── Skin ─────────────────────────────────────────────────────────────────
  p('os-sk-001', 'Cryotherapy of skin lesions (warts, seborrhoeic keratoses, actinic keratoses)', 'skin', 'bedside', 'Liquid-nitrogen cryotherapy of benign or premalignant lesions, per session.',
    ['cryotherapy', 'liquid nitrogen', 'freeze warts', 'wart treatment']),
  p('os-sk-002', 'Electrocautery / curettage of warts, molluscum or skin tags (per session)', 'skin', 'minor', 'Curettage and cautery under local anaesthetic, with histology where the diagnosis is uncertain.',
    ['electrocautery', 'curettage', 'skin tags', 'molluscum', 'warts removal', 'DPN removal']),
  p('os-sk-003', 'Slit-skin smear and skin scraping (leprosy smear, KOH microscopy)', 'skin', 'bedside', 'Slit-skin smear for acid-fast bacilli (leprosy) or skin / nail / hair scraping for fungal microscopy and culture.',
    ['slit skin smear', 'KOH', 'skin scraping', 'fungal scraping', 'leprosy smear']),
  // ── ENT ──────────────────────────────────────────────────────────────────
  p('os-ent-001', 'Epistaxis — silver nitrate cautery or anterior nasal packing', 'ent', 'bedside', 'Topical anaesthetic / vasoconstrictor, silver nitrate cautery of a visible anterior point, or anterior pack (Rapid Rhino / Merocel) (ENT UK).',
    ['nasal cautery', 'nasal packing', 'nosebleed', 'epistaxis', 'anterior pack']),
  p('os-ent-002', 'Posterior nasal packing / balloon tamponade for epistaxis', 'ent', 'minor', 'Posterior pack or Foley / double-balloon tamponade for posterior epistaxis, with admission.',
    ['posterior pack', 'posterior epistaxis', 'Foley catheter nose', 'balloon tamponade nose']),
  p('os-ent-003', 'Removal of a foreign body from the ear or nose', 'ent', 'bedside', 'Removal under direct vision with hook, forceps or suction (positive-pressure "parent\'s kiss" for the nose first).',
    ['foreign body ear', 'foreign body nose', 'bead in the nose', 'insect in the ear', 'FB removal']),
  p('os-ent-004', 'Aural toilet / microsuction / wax removal', 'ent', 'bedside', 'Microsuction or dry mopping of a discharging ear or impacted wax, with drop instillation.',
    ['ear wax', 'microsuction', 'aural toilet', 'ear syringing', 'ear cleaning']),
  p('os-ent-005', 'Peritonsillar abscess (quinsy) — needle aspiration or incision and drainage', 'ent', 'minor', 'Aspiration or incision and drainage of a quinsy under local anaesthetic with the airway protected.',
    ['quinsy drainage', 'peritonsillar abscess', 'quinsy']),
  // CHECK: ENT surgery — only if an ENT surgeon operates here.
  p('os-ent-006', 'Adenotonsillectomy / tonsillectomy', 'ent', 'intermediateHigh', 'Tonsillectomy ± adenoidectomy for recurrent tonsillitis or obstructive sleep apnoea in children.',
    ['tonsillectomy', 'adenoidectomy', 'adenotonsillectomy', 'T&A'], 'CHECK: only if an ENT surgeon operates here.'),
  // CHECK: airway surgery — anaesthetic and ENT support needed.
  p('os-ent-007', 'Tracheostomy (surgical)', 'ent', 'intermediateHigh', 'Open surgical tracheostomy for upper airway obstruction, prolonged ventilation or head and neck surgery.',
    ['tracheostomy', 'trachy', 'surgical airway'], 'CHECK: airway surgery — anaesthetic and ENT support needed.'),
  // ── Eye ──────────────────────────────────────────────────────────────────
  p('os-eye-001', 'Eye irrigation for chemical injury (with pH monitoring)', 'eye', 'bedside', 'Topical anaesthetic, lid speculum, irrigation with 1–2 L or more until the pH is 7–7.5, fornix sweep for particles.',
    ['eye irrigation', 'chemical eye wash', 'eye wash', 'cement in the eye']),
  p('os-eye-002', 'Removal of a corneal or conjunctival foreign body', 'eye', 'bedside', 'Removal under topical anaesthetic with a needle / cotton bud and magnification; rust ring removal; fluorescein check.',
    ['corneal foreign body', 'something in the eye', 'rust ring', 'eye FB']),
  p('os-eye-003', 'Incision and curettage of a chalazion (meibomian cyst)', 'eye', 'minor', 'Chalazion clamp, incision and curettage under local anaesthetic; histology if recurrent or atypical.',
    ['chalazion', 'meibomian cyst', 'I&C', 'stye']),
  // ── Urology and the penis / scrotum ──────────────────────────────────────
  p('os-uro-001', 'Circumcision (child or adult)', 'urology', 'minorPlus', 'Circumcision under local / general anaesthetic for phimosis, lichen sclerosus, recurrent balanitis or on request, with haemostasis and absorbable sutures.',
    ['circumcision', 'circ', 'phimosis surgery', 'foreskin removal'], 'CHECK: price neonatal / infant and adult separately if wished.'),
  p('os-uro-002', 'Revision of a circumcision complication (bleeding control, skin bridges, excess foreskin, meatotomy)', 'urology', 'intermediate', 'Exploration and haemostasis, division of skin bridges, revision of an incomplete circumcision or correction of a buried penis.',
    ['circumcision revision', 'botched circumcision', 'circumcision bleeding', 'skin bridge']),
  p('os-uro-003', 'Reduction of paraphimosis / dorsal slit', 'urology', 'minor', 'Manual reduction under penile block, with dorsal slit if it fails.',
    ['paraphimosis', 'dorsal slit']),
  p('os-uro-004', 'Scrotal exploration for torsion with bilateral orchidopexy (± orchidectomy)', 'urology', 'intermediateHigh', 'Emergency scrotal exploration, detorsion and fixation of both testes; orchidectomy for a non-viable testis.',
    ['testicular torsion surgery', 'scrotal exploration', 'detorsion', 'fixation of testis']),
  p('os-uro-005', 'Suprapubic catheter insertion (percutaneous)', 'urology', 'minor', 'Ultrasound-guided percutaneous suprapubic catheterisation for retention when urethral catheterisation fails or a stricture is suspected.',
    ['suprapubic catheter', 'SPC', 'suprapubic cystostomy', 'SPC insertion']),
  p('os-uro-006', 'Difficult urethral catheterisation / urethral dilatation', 'urology', 'minor', 'Catheterisation needing a coudé catheter, introducer or gentle dilatation (stricture / prostate) by a doctor.',
    ['difficult catheter', 'urethral dilatation', 'stricture dilatation', 'bougie']),
  p('os-uro-007', 'Priapism — corporal aspiration, irrigation and phenylephrine', 'urology', 'minor', 'Penile block, corporal aspiration and saline irrigation with intracavernosal phenylephrine and cardiovascular monitoring (EAU).',
    ['priapism', 'corporal aspiration', 'phenylephrine injection penis']),
  p('os-uro-008', 'Varicocelectomy (inguinal / subinguinal)', 'urology', 'intermediateHigh', 'Ligation of the testicular veins for symptomatic varicocele, testicular atrophy in adolescents or subfertility.',
    ['varicocele surgery', 'varicocelectomy', 'Ivanissevich']),
  p('os-uro-009', 'Radical inguinal orchidectomy (testicular tumour)', 'urology', 'intermediateHigh', 'Inguinal orchidectomy with high cord ligation for a testicular tumour (never scrotal), with tumour markers before surgery.',
    ['radical orchidectomy', 'inguinal orchidectomy', 'testicular cancer surgery']),
  p('os-uro-010', 'Bilateral subcapsular orchidectomy (androgen deprivation for prostate cancer)', 'urology', 'intermediate', 'Surgical castration for metastatic prostate cancer — effective and affordable androgen deprivation.',
    ['orchidectomy prostate cancer', 'subcapsular orchidectomy', 'castration', 'bilateral orchidectomy']),
  p('os-uro-011', 'Meatotomy / meatoplasty', 'urology', 'minorPlus', 'Correction of meatal stenosis (after circumcision or lichen sclerosus).',
    ['meatotomy', 'meatoplasty', 'meatal stenosis']),
  // CHECK: microsurgical — only within the plastic surgery service.
  p('os-uro-012', 'Glans reattachment / reconstruction after circumcision injury', 'urology', 'intermediateHigh', 'Composite-graft reattachment of an amputated glans (within hours) or later glans / urethral reconstruction.',
    ['glans amputation', 'glans reattachment', 'circumcision injury repair'], 'CHECK: microsurgical — plastic surgery service.'),
  // ── Oncology ─────────────────────────────────────────────────────────────
  // CHECK: only with oncology pharmacy / nursing support.
  p('os-onc-001', 'Chemotherapy administration session (per cycle; drugs separate)', 'oncology', 'minorPlus', 'Doctor-supervised day-case chemotherapy: pre-treatment checks (FBC, U&E, LFT, ECOG), premedication, infusion and observation.',
    ['chemotherapy', 'chemo session', 'chemo cycle', 'cytotoxic infusion'], 'CHECK: only with oncology pharmacy and nursing support.'),
  p('os-onc-002', 'Implantable port / tunnelled central line insertion (chemotherapy access)', 'oncology', 'intermediate', 'Insertion of a totally implantable venous access port or tunnelled line under ultrasound and image guidance.',
    ['port-a-cath', 'chemo port', 'implantable port', 'Hickman line', 'tunnelled line'], 'CHECK: device cost separate.'),
];
