/**
 * Internal medicine procedures added in the specialty audit (batch 4a,
 * 30 Nov 2026), for the surgical procedure catalogue (surgicalFees.ts
 * `surgicalProcedures`, category 'internal_medicine'). Pure data.
 *
 * Only procedures the catalogue did not already contain were added. Already
 * present and NOT duplicated: joint aspiration (orth-inf-001), large-joint /
 * subacromial steroid injection (orth-jt-011), thumb CMC / tendon-sheath
 * injections (ph-hand-012), bone biopsy (orth-limb-014), liver biopsy
 * (gs-hpb-006), liver abscess drainage (gs-hpb-004), ultrasound-guided FNA of a
 * neck lump (gs-end-005), lymph node excision biopsy (gs-lump-001), OGD and
 * colonoscopy (gs-abd-024 / 025). IV cannulation, urinary catheterisation,
 * NG tube and blood transfusion monitoring are nursing activities in
 * billingActivities.ts (NRS-IV-START, NRS-CATHETER, NRS-NGT, NRS-TRANSFUSION)
 * and are not repeated here.
 *
 * FEES ARE PROVISIONAL (feeToConfirm: true), as for batches 1–3: no new price
 * level was invented — every entry copies the min / max / default fee of an
 * existing entry (`feeMirrors`) for the owner to confirm
 * (stage5-inputs/internal-medicine-procedure-fees-to-confirm.csv). The fee is
 * the doctor's professional fee only; drains, central-line kits, albumin,
 * blood products, drugs and laboratory tests are charged separately.
 *
 * CHECK: the cheapest level in this catalogue is ₦50–80 k (minor-007). For the
 * bedside items (ECG, nebulisation, IV infusion session, blood gas) that is
 * likely too high; the owner may prefer to move them to billingActivities.ts
 * at a nursing-level fee.
 */
import type { ProcedureComplexity, SurgicalProcedure } from './surgicalFees';

/** The groups the procedure picker shows them under. */
export const INTERNAL_MEDICINE_GROUPS = [
  { id: 'chest', label: 'Chest (pleural procedures)' },
  { id: 'abdomen', label: 'Abdomen (paracentesis)' },
  { id: 'neuro', label: 'Neurology (lumbar puncture)' },
  { id: 'joints', label: 'Joints (rheumatology)' },
  { id: 'haematology', label: 'Haematology (marrow, exchange transfusion)' },
  { id: 'access', label: 'Vascular access and infusions' },
  { id: 'bedside', label: 'Bedside tests and treatments (ECG, BP monitoring, nebulisation, blood gas)' },
] as const;
export type InternalMedicineGroup = typeof INTERNAL_MEDICINE_GROUPS[number]['id'];

/** Fee levels, each copied from an existing entry (`mirror`). Owner to confirm. */
export const INTERNAL_MEDICINE_FEE_TIERS = {
  bedside: { mirror: 'minor-007', mirrorName: 'Keloid Steroid Injection', complexity: 'level1', minFee: 50000, maxFee: 80000, defaultFee: 65000 },
  tap: { mirror: 'minor-006', mirrorName: 'Incision & Drainage (Abscess)', complexity: 'level1', minFee: 60000, maxFee: 120000, defaultFee: 90000 },
  therapeutic: { mirror: 'minor-008', mirrorName: 'Minor Scar Revision', complexity: 'level1', minFee: 100000, maxFee: 200000, defaultFee: 150000 },
  intermediate: { mirror: 'intermediate-002', mirrorName: 'Debridement of Chronic Wound', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
} as const satisfies Record<string, { mirror: string; mirrorName: string; complexity: ProcedureComplexity; minFee: number; maxFee: number; defaultFee: number }>;
type Tier = keyof typeof INTERNAL_MEDICINE_FEE_TIERS;

const LABEL: Record<ProcedureComplexity, string> = { level1: 'Minor', level2: 'Intermediate', level3: 'Major', level4: 'Super Major' };

function m(id: string, name: string, group: InternalMedicineGroup, tier: Tier, description: string, synonyms: string[], icdCode?: string, extraNote?: string): SurgicalProcedure {
  const fee = INTERNAL_MEDICINE_FEE_TIERS[tier];
  return {
    id, name, category: 'internal_medicine', complexity: fee.complexity, complexityLabel: LABEL[fee.complexity],
    ...(icdCode ? { icdCode } : {}),
    minFee: fee.minFee, maxFee: fee.maxFee, defaultFee: fee.defaultFee,
    description, region: group, synonyms, feeToConfirm: true, feeMirrors: fee.mirror,
    notes: `Fee provisional: copied from ${fee.mirror} (${fee.mirrorName}) for the owner to confirm. Kits, drugs, blood products and laboratory tests are charged separately.${extraNote ? ` ${extraNote}` : ''}`,
  };
}

export const INTERNAL_MEDICINE_PROCEDURES: SurgicalProcedure[] = [
  // ── Chest (BTS pleural disease guideline 2023) ───────────────────────────
  m('im-chest-001', 'Diagnostic pleural aspiration (thoracentesis)', 'chest', 'tap', 'Ultrasound-guided aspiration of pleural fluid for protein, LDH, glucose, pH, cell count, Gram stain, culture, AFB / GeneXpert and cytology.',
    ['pleural tap', 'thoracentesis', 'thoracocentesis', 'diagnostic tap', 'pleural aspiration']),
  m('im-chest-002', 'Therapeutic pleural aspiration (large volume, up to 1.5 L)', 'chest', 'therapeutic', 'Ultrasound-guided drainage of a symptomatic effusion, stopping at 1.5 L or with chest tightness / cough (re-expansion oedema).',
    ['therapeutic thoracentesis', 'pleural tap', 'drain effusion', 'large volume pleural aspiration']),
  m('im-chest-003', 'Intercostal chest drain insertion (Seldinger or blunt dissection)', 'chest', 'intermediate', 'Chest drain for pneumothorax, a large or infected effusion / empyema, or haemothorax, in the safe triangle, ultrasound-guided for fluid; underwater seal.',
    ['chest drain', 'chest tube', 'thoracostomy', 'tube thoracostomy', 'ICD', 'underwater seal drain', 'empyema drain'], undefined, 'Chest tube and drainage bottle charged as consumables.'),
  m('im-chest-004', 'Needle / finger decompression of a tension pneumothorax', 'chest', 'bedside', 'Emergency decompression (2nd intercostal space mid-clavicular or 4th–5th space anterior axillary line), followed by a chest drain.',
    ['needle decompression', 'needle thoracocentesis', 'tension pneumothorax', 'finger thoracostomy']),
  // ── Abdomen (BSG / BASL ascites 2020; EASL 2018) ─────────────────────────
  m('im-abd-001', 'Diagnostic abdominal paracentesis (ascitic tap)', 'abdomen', 'tap', 'Aspiration of ascitic fluid for neutrophil count (SBP), albumin (SAAG), protein, culture in blood-culture bottles, AFB / GeneXpert and cytology.',
    ['ascitic tap', 'paracentesis', 'abdominal tap', 'diagnostic tap', 'SBP tap']),
  m('im-abd-002', 'Large-volume therapeutic paracentesis', 'abdomen', 'therapeutic', 'Drainage of tense or refractory ascites; with over 5 L removed, IV human albumin 8 g per litre drained (BSG / BASL 2020).',
    ['therapeutic paracentesis', 'LVP', 'ascitic drain', 'drain ascites', 'abdominal paracentesis'], undefined, 'Albumin charged separately.'),
  // ── Neurology ────────────────────────────────────────────────────────────
  m('im-neuro-001', 'Lumbar puncture (diagnostic, with opening pressure)', 'neuro', 'tap', 'LP after excluding contraindications (CT first if focal signs, reduced GCS, papilloedema, seizures); opening pressure, cell count, glucose (paired serum), protein, Gram stain, culture, cryptococcal antigen / India ink, AFB / GeneXpert.',
    ['LP', 'lumbar puncture', 'spinal tap', 'CSF tap', 'CSF analysis']),
  m('im-neuro-002', 'Therapeutic lumbar puncture (raised pressure in cryptococcal meningitis)', 'neuro', 'tap', 'Repeated CSF drainage (to a closing pressure under 20 cmH₂O or halving) for raised intracranial pressure in cryptococcal meningitis (WHO 2022).',
    ['therapeutic LP', 'cryptococcal meningitis LP', 'CSF drainage', 'repeat LP']),
  // ── Joints ───────────────────────────────────────────────────────────────
  m('im-jt-001', 'Small-joint intra-articular steroid injection (MCP / PIP / wrist, inflammatory arthritis)', 'joints', 'bedside', 'Corticosteroid injection of an inflamed small joint or wrist in rheumatoid or other inflammatory arthritis, after excluding infection.',
    ['small joint injection', 'MCP injection', 'PIP injection', 'wrist injection', 'intra-articular steroid', 'rheumatoid joint injection'], undefined, 'Large-joint injection is orth-jt-011; joint aspiration is orth-inf-001.'),
  // ── Haematology ──────────────────────────────────────────────────────────
  // CHECK: only if the practice performs and has the pathology support to report marrow samples.
  m('im-haem-001', 'Bone marrow aspirate and trephine biopsy (posterior iliac crest)', 'haematology', 'therapeutic', 'Marrow aspirate and trephine under local anaesthetic for unexplained cytopenias, suspected leukaemia, lymphoma staging, myeloma or pyrexia of unknown origin (culture).',
    ['BMA', 'bone marrow aspirate', 'trephine', 'bone marrow biopsy', 'BMAT']),
  // CHECK: needs a high-dependency setting and blood bank support.
  m('im-haem-002', 'Manual exchange transfusion (sickle cell disease)', 'haematology', 'intermediate', 'Manual (isovolaemic) red-cell exchange for acute chest syndrome, acute stroke, multi-organ failure or before high-risk surgery in sickle cell disease, to an HbS under 30% (BSH 2023 / NICE).',
    ['exchange transfusion', 'red cell exchange', 'sickle cell exchange', 'partial exchange transfusion'], undefined, 'Blood units charged separately; simple transfusion monitoring is NRS-TRANSFUSION.'),
  // ── Vascular access and infusions ────────────────────────────────────────
  // CHECK: only if an ultrasound and central-line kits are available; often done by the anaesthetist.
  m('im-acc-001', 'Central venous catheter insertion (ultrasound-guided)', 'access', 'intermediate', 'Internal jugular (or femoral) central line under ultrasound with full aseptic technique, chest X-ray to confirm position (NICE TA49).',
    ['CVC', 'central line', 'central venous line', 'IJ line', 'femoral line', 'central venous access']),
  m('im-acc-002', 'IV infusion administration (per session — e.g. iron, artesunate, antibiotics)', 'access', 'bedside', 'Doctor-supervised IV infusion session (e.g. iron infusion with observation for reaction, IV artesunate doses, outpatient antibiotics), excluding drug cost.',
    ['IV infusion', 'drip', 'iron infusion', 'IV artesunate', 'day-case infusion', 'outpatient IV antibiotics'], undefined, 'IV cannulation is NRS-IV-START.'),
  // ── Bedside tests and treatments ─────────────────────────────────────────
  m('im-bed-001', '12-lead ECG — recording and interpretation', 'bedside', 'bedside', 'Resting 12-lead ECG with a written report (rhythm, conduction, ischaemia, hypertrophy, QT).',
    ['ECG', 'EKG', 'electrocardiogram', '12 lead ECG', 'heart tracing']),
  // CHECK: only if the practice owns an ABPM device.
  m('im-bed-002', 'Ambulatory blood pressure monitoring (24 h, with report)', 'bedside', 'bedside', 'Fitting, download and report of a 24-hour ambulatory BP recording to confirm hypertension (NICE NG136).',
    ['ABPM', '24 hour BP', 'ambulatory BP', 'blood pressure monitoring']),
  m('im-bed-003', 'Nebulisation (per session)', 'bedside', 'bedside', 'Nebulised bronchodilator (salbutamol ± ipratropium) with oxygen or air for an asthma / COPD attack, with pre- and post-treatment assessment.',
    ['neb', 'nebulisation', 'nebulization', 'nebuliser', 'salbutamol neb']),
  m('im-bed-004', 'Arterial blood gas sampling and interpretation', 'bedside', 'bedside', 'Radial artery puncture (after a modified Allen test) for pH, gases, lactate and electrolytes.',
    ['ABG', 'arterial blood gas', 'blood gas', 'arterial puncture']),
];
