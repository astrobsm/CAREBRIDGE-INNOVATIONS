/**
 * Orthopaedic and trauma procedures added in the specialty audit (batch 2,
 * 30 Nov 2026), for the surgical procedure catalogue (surgicalFees.ts
 * `surgicalProcedures`, category 'ortho_trauma'). Pure data.
 *
 * Only procedures the catalogue did not already contain were added: below-knee
 * amputation and its revision, ray amputations, fasciotomy, microsurgical limb
 * salvage and replantation were already in surgicalFees.ts; hand and wrist
 * fracture fixation (K-wires, ORIF, scaphoid screw), hand fasciotomy and ray
 * resection are batch 1's (plasticHandProcedures.ts); wound debridement,
 * delayed primary closure and tendon repairs of the hand are in
 * traumaRepairProcedures.ts.
 *
 * FEES ARE PROVISIONAL (feeToConfirm: true), as for batch 1: no new price
 * level was invented — every entry copies the min / max / default fee of an
 * existing entry of similar complexity (`feeMirrors`) for the owner to confirm
 * (stage5-inputs/ortho-trauma-procedure-fees-to-confirm.csv). The fee is the
 * surgeon's professional fee only; implants (plates, nails, prostheses) are
 * charged separately, as for every entry in the catalogue.
 */
import type { ProcedureComplexity, SurgicalProcedure } from './surgicalFees';

/** The groups the procedure picker shows them under. */
export const ORTHO_TRAUMA_GROUPS = [
  { id: 'fracture', label: 'Fractures, dislocations and tendons' },
  { id: 'infection', label: 'Bone and joint infection' },
  { id: 'joint', label: 'Joint replacement, arthroscopy and sports' },
  { id: 'spine', label: 'Spine' },
  { id: 'paediatric', label: 'Paediatric orthopaedics' },
  { id: 'limb', label: 'Amputation, limb reconstruction, tumours and implant removal' },
] as const;
export type OrthoTraumaGroup = typeof ORTHO_TRAUMA_GROUPS[number]['id'];

/**
 * Fee levels, each copied from an existing entry (`mirror`) of similar complexity. Owner to confirm.
 * CHECK: joint replacement mirrors the below-knee amputation level and spinal fusion the free-flap level —
 * these are price levels only, not similar operations.
 */
export const ORTHO_TRAUMA_FEE_TIERS = {
  injection: { mirror: 'minor-007', mirrorName: 'Keloid Steroid Injection', complexity: 'level1', minFee: 50000, maxFee: 80000, defaultFee: 65000 },
  minor: { mirror: 'minor-006', mirrorName: 'Incision & Drainage (Abscess)', complexity: 'level1', minFee: 60000, maxFee: 120000, defaultFee: 90000 },
  minorPlus: { mirror: 'minor-008', mirrorName: 'Minor Scar Revision', complexity: 'level1', minFee: 100000, maxFee: 200000, defaultFee: 150000 },
  intermediate: { mirror: 'intermediate-002', mirrorName: 'Debridement of Chronic Wound', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
  intermediateHigh: { mirror: 'intermediate-006', mirrorName: 'Carpal Tunnel Release', complexity: 'level2', minFee: 300000, maxFee: 500000, defaultFee: 400000 },
  tendon: { mirror: 'hand-001', mirrorName: 'Tendon Repair (Primary)', complexity: 'level2', minFee: 350000, maxFee: 700000, defaultFee: 525000 },
  majorLow: { mirror: 'major-006', mirrorName: 'Cleft Lip Repair', complexity: 'level3', minFee: 800000, maxFee: 1500000, defaultFee: 1150000 },
  contracture: { mirror: 'congenital-002', mirrorName: 'Contracture Release (Multiple Joint/Complex)', complexity: 'level3', minFee: 800000, maxFee: 1800000, defaultFee: 1300000 },
  major: { mirror: 'major-004', mirrorName: 'Local/Regional Flap Reconstruction', complexity: 'level3', minFee: 1200000, maxFee: 2500000, defaultFee: 1850000 },
  majorHigh: { mirror: 'diabetic-003', mirrorName: 'Below Knee Amputation (BKA)', complexity: 'level3', minFee: 1500000, maxFee: 3000000, defaultFee: 2000000 },
  complex: { mirror: 'diabetic-004', mirrorName: 'Below Knee Amputation (BKA) – Revision/Re-amputation', complexity: 'level3', minFee: 1800000, maxFee: 3500000, defaultFee: 2500000 },
  superMajor: { mirror: 'advanced-001', mirrorName: 'Free Flap Reconstruction (ALT, RFF)', complexity: 'level4', minFee: 4000000, maxFee: 7000000, defaultFee: 5500000 },
} as const satisfies Record<string, { mirror: string; mirrorName: string; complexity: ProcedureComplexity; minFee: number; maxFee: number; defaultFee: number }>;
type Tier = keyof typeof ORTHO_TRAUMA_FEE_TIERS;

const LABEL: Record<ProcedureComplexity, string> = { level1: 'Minor', level2: 'Intermediate', level3: 'Major', level4: 'Super Major' };

function o(id: string, name: string, group: OrthoTraumaGroup, tier: Tier, description: string, synonyms: string[]): SurgicalProcedure {
  const fee = ORTHO_TRAUMA_FEE_TIERS[tier];
  return {
    id, name, category: 'ortho_trauma', complexity: fee.complexity, complexityLabel: LABEL[fee.complexity],
    minFee: fee.minFee, maxFee: fee.maxFee, defaultFee: fee.defaultFee,
    description, region: group, synonyms, feeToConfirm: true, feeMirrors: fee.mirror,
    notes: `Fee provisional: copied from ${fee.mirror} (${fee.mirrorName}) for the owner to confirm. Implants are charged separately.`,
  };
}

export const ORTHO_TRAUMA_PROCEDURES: SurgicalProcedure[] = [
  // ── Fractures, dislocations and tendons ─────────────────────────────────
  o('orth-fx-001', 'Closed reduction of a fracture and cast application (MUA)', 'fracture', 'minorPlus', 'Manipulation under anaesthesia / sedation / haematoma block and plaster or backslab, with check X-ray (e.g. distal radius, forearm, ankle in a child).', ['MUA', 'manipulation under anaesthesia', 'closed reduction', 'POP', 'plaster cast']),
  o('orth-fx-002', 'Closed reduction of a dislocated joint under sedation / anaesthesia', 'fracture', 'minor', 'Reduction of a shoulder, elbow, hip, knee or patellar dislocation with neurovascular check and X-ray before and after.', ['reduce dislocation', 'shoulder reduction', 'hip reduction', 'relocation']),
  o('orth-fx-003', 'Closed reduction and percutaneous K-wire fixation (supracondylar, distal radius, other)', 'fracture', 'intermediateHigh', 'Image-intensifier guided reduction and percutaneous Kirschner wires (e.g. paediatric supracondylar humerus fracture, BOAST 11).', ['CRPP', 'K-wiring', 'percutaneous pinning', 'supracondylar fracture fixation']),
  o('orth-fx-004', 'Skeletal traction (tibial / femoral / calcaneal pin) or skin traction', 'fracture', 'minor', 'Insertion of a traction pin under local anaesthetic and set-up of balanced traction (Perkins / Thomas splint) where fixation is delayed or unavailable.', ['traction', 'Steinmann pin', 'Denham pin', 'Perkins traction', 'skin traction']),
  o('orth-fx-005', 'Clavicle fracture — open reduction and plate fixation', 'fracture', 'majorLow', 'ORIF of a displaced / shortened midshaft or lateral clavicle fracture.', ['clavicle ORIF', 'collarbone plate']),
  o('orth-fx-006', 'Proximal humerus fracture — ORIF (locking plate)', 'fracture', 'major', 'Open reduction and locking-plate fixation of a displaced proximal humerus fracture or fracture-dislocation.', ['PHILOS', 'proximal humerus plate', 'shoulder fracture fixation']),
  o('orth-fx-007', 'Humeral shaft fracture — ORIF or intramedullary nail (± radial nerve exploration)', 'fracture', 'major', 'Plate or nail fixation of a humeral shaft fracture; radial nerve explored when indicated.', ['humerus ORIF', 'humeral nail', 'humeral shaft plating']),
  o('orth-fx-008', 'Distal humerus / intercondylar fracture — ORIF (± olecranon osteotomy)', 'fracture', 'major', 'Bicolumnar plate fixation of an intra-articular distal humerus fracture.', ['distal humerus ORIF', 'intercondylar fracture', 'elbow fracture fixation']),
  o('orth-fx-009', 'Olecranon fracture — tension-band wiring or plate', 'fracture', 'majorLow', 'Tension-band wiring (simple transverse) or plate fixation (comminuted) of the olecranon.', ['TBW', 'tension band wiring', 'olecranon fixation']),
  o('orth-fx-010', 'Forearm shaft fractures — ORIF (radius / ulna plating; Monteggia / Galeazzi)', 'fracture', 'majorLow', 'Compression-plate fixation of one or both forearm bones with reduction of the radial head or DRUJ.', ['forearm ORIF', 'both bone forearm', 'Monteggia fixation', 'Galeazzi fixation']),
  o('orth-fx-011', 'Elastic stable intramedullary nailing (child: forearm / femur / tibia)', 'fracture', 'majorLow', 'Titanium elastic nails (ESIN / TENS) for unstable diaphyseal fractures in children.', ['ESIN', 'TENS', 'elastic nails', 'Nancy nails']),
  o('orth-fx-012', 'Distal radius fracture — ORIF (volar locking plate)', 'fracture', 'majorLow', 'Volar locking plate for an unstable, intra-articular or redisplaced distal radius fracture.', ['volar plate', 'distal radius ORIF', 'Colles fixation', 'Smith fracture fixation']),
  o('orth-fx-013', 'Patella fracture — tension-band wiring / fixation (± partial patellectomy)', 'fracture', 'majorLow', 'Fixation of a displaced patella fracture restoring the extensor mechanism.', ['patella TBW', 'kneecap fracture', 'patellectomy']),
  o('orth-fx-014', 'Femoral neck fracture — cannulated screws or sliding hip screw', 'fracture', 'major', 'Internal fixation of an undisplaced intracapsular or stable trochanteric hip fracture (DHS).', ['DHS', 'dynamic hip screw', 'cannulated screws', 'neck of femur fixation']),
  o('orth-fx-015', 'Trochanteric / subtrochanteric fracture — intramedullary hip nail', 'fracture', 'major', 'Cephalomedullary nail for unstable trochanteric, reverse-oblique or subtrochanteric fractures.', ['PFNA', 'gamma nail', 'cephalomedullary nail', 'intertrochanteric nail']),
  o('orth-fx-016', 'Femoral shaft fracture — reamed intramedullary nail', 'fracture', 'major', 'Locked intramedullary nailing of the femur (antegrade or retrograde), including SIGN nail.', ['femoral nail', 'IM nail femur', 'SIGN nail', 'K-nail']),
  o('orth-fx-017', 'Distal femur fracture — ORIF (locking plate) or retrograde nail', 'fracture', 'major', 'Fixation of a supracondylar / intercondylar femoral fracture.', ['distal femur ORIF', 'supracondylar femur fracture', 'DFLP']),
  o('orth-fx-018', 'Tibial plateau fracture — ORIF (± bone graft)', 'fracture', 'major', 'Elevation of the articular surface and plate fixation, usually staged after a spanning external fixator.', ['tibial plateau ORIF', 'Schatzker fixation']),
  o('orth-fx-019', 'Tibial shaft fracture — intramedullary nail', 'fracture', 'major', 'Reamed locked intramedullary nailing of the tibia (including SIGN nail).', ['tibial nail', 'IM nail tibia', 'SIGN nail tibia']),
  o('orth-fx-020', 'Pilon / distal tibial fracture — ORIF (staged)', 'fracture', 'major', 'Plate fixation of the distal tibial plafond after soft tissues settle (spanning external fixator first).', ['pilon fracture', 'plafond fracture', 'distal tibia ORIF']),
  o('orth-fx-021', 'Ankle fracture — ORIF (malleoli ± syndesmosis fixation)', 'fracture', 'majorLow', 'Open reduction and fixation of unstable malleolar fractures with syndesmotic screw / suture button as needed.', ['ankle ORIF', 'bimalleolar fracture', 'trimalleolar fracture', 'syndesmosis screw']),
  o('orth-fx-022', 'Calcaneal fracture — ORIF or percutaneous fixation', 'fracture', 'major', 'Fixation of a displaced intra-articular calcaneal fracture once the skin wrinkles.', ['calcaneus ORIF', 'heel fracture fixation']),
  o('orth-fx-023', 'Lisfranc / midfoot injury — ORIF or primary fusion', 'fracture', 'majorLow', 'Reduction and fixation (screws / bridge plates) or primary arthrodesis of an unstable tarsometatarsal injury.', ['Lisfranc fixation', 'tarsometatarsal fixation', 'midfoot fusion']),
  o('orth-fx-024', 'Metatarsal / toe fracture fixation (K-wire / screw)', 'fracture', 'intermediateHigh', 'Fixation of displaced metatarsal or phalangeal fractures of the foot (e.g. fifth metatarsal Jones fracture).', ['metatarsal fixation', 'Jones fracture screw', 'toe fracture K-wire']),
  o('orth-fx-025', 'Pelvic ring / acetabular fracture — open reduction and internal fixation', 'fracture', 'complex', 'Definitive fixation of an unstable pelvic ring injury or displaced acetabular fracture (pelvic surgeon).', ['pelvic fixation', 'acetabular ORIF', 'symphysis plate', 'SI screw']),
  o('orth-fx-026', 'Pelvic external fixator (damage control)', 'fracture', 'major', 'Anterior pelvic external fixator for haemorrhage control and temporary stabilisation.', ['pelvic ex-fix', 'pelvic external fixation']),
  o('orth-fx-027', 'External fixation — monolateral (spanning or definitive)', 'fracture', 'majorLow', 'Application of a monolateral external fixator for open fractures, damage control or soft-tissue protection.', ['ex-fix', 'external fixator', 'spanning fixator', 'AO fixator']),
  o('orth-fx-028', 'Ring (Ilizarov-type) external fixator — application', 'fracture', 'majorHigh', 'Circular frame for complex fractures, nonunion, deformity correction or bone transport.', ['Ilizarov', 'ring fixator', 'circular frame', 'TSF']),
  o('orth-fx-029', 'Removal of an external fixator / traction pins under anaesthesia', 'fracture', 'minorPlus', 'Frame removal with pin-site curettage; examination under anaesthesia of union.', ['frame removal', 'ex-fix removal', 'remove Ilizarov']),
  o('orth-fx-030', 'Open reduction of a neglected (old) dislocation', 'fracture', 'major', 'Open reduction of a dislocation presenting late (weeks–months), with soft-tissue release ± shortening osteotomy.', ['neglected dislocation', 'old dislocation', 'open reduction hip', 'open reduction elbow']),
  o('orth-fx-031', 'Achilles tendon repair (open or percutaneous)', 'fracture', 'tendon', 'Repair of an acute Achilles tendon rupture; reconstruction (e.g. V–Y, FHL transfer) for late ruptures is listed with tendon reconstruction.', ['Achilles repair', 'tendo-Achilles repair', 'TA repair', 'heel cord repair']),
  o('orth-fx-032', 'Quadriceps / patellar tendon repair', 'fracture', 'tendon', 'Repair of a ruptured quadriceps or patellar tendon (transosseous sutures / anchors).', ['quadriceps tendon repair', 'patellar tendon repair', 'extensor mechanism repair']),

  // ── Bone and joint infection ─────────────────────────────────────────────
  o('orth-inf-001', 'Joint aspiration (diagnostic or therapeutic)', 'infection', 'injection', 'Aseptic aspiration of a large joint (ultrasound-guided for the hip) for cell count, Gram stain, culture and crystals.', ['joint aspiration', 'arthrocentesis', 'knee tap', 'hip aspiration']),
  o('orth-inf-002', 'Washout of a septic joint (arthrotomy or arthroscopic)', 'infection', 'intermediateHigh', 'Arthrotomy or arthroscopic lavage of an infected joint, with samples for culture.', ['joint washout', 'arthrotomy', 'septic arthritis washout', 'septic hip arthrotomy']),
  o('orth-inf-003', 'Drainage of a subperiosteal abscess / cortical drilling (acute osteomyelitis)', 'infection', 'intermediate', 'Drainage of pus around the bone and drilling of the cortex for acute haematogenous osteomyelitis.', ['subperiosteal abscess', 'bone drilling', 'acute osteomyelitis drainage']),
  o('orth-inf-004', 'Sequestrectomy and saucerisation (chronic osteomyelitis)', 'infection', 'majorLow', 'Removal of the sequestrum and infected bone, saucerisation of the cavity, deep cultures and histology.', ['sequestrectomy', 'saucerisation', 'chronic osteomyelitis surgery']),
  o('orth-inf-005', 'Bone debridement with antibiotic-loaded beads / cement spacer', 'infection', 'major', 'Radical debridement of infected bone and dead-space management with antibiotic-loaded cement beads or spacer.', ['antibiotic beads', 'cement beads', 'gentamicin beads', 'cement spacer']),
  o('orth-inf-006', 'Fracture-related infection — debridement, implant removal or exchange, cultures', 'infection', 'major', 'Debridement of an infected fracture with retention, exchange or removal of the implant and stabilisation (external fixator).', ['infected implant', 'FRI debridement', 'infected plate removal', 'infected nail exchange']),
  o('orth-inf-007', 'DAIR for periprosthetic joint infection (debridement, antibiotics, implant retention)', 'infection', 'major', 'Debridement, exchange of modular parts and implant retention for acute periprosthetic infection.', ['DAIR', 'washout of joint replacement', 'infected knee replacement washout']),
  o('orth-inf-008', 'Pin-site debridement / re-siting of pins', 'infection', 'minorPlus', 'Curettage of a ring sequestrum and re-siting of loose or infected pins / wires.', ['pin site infection', 'pin re-site', 'ring sequestrum']),

  // ── Joint replacement, arthroscopy and sports ────────────────────────────
  o('orth-jt-001', 'Hip hemiarthroplasty (cemented)', 'joint', 'major', 'Replacement of the femoral head for a displaced intracapsular hip fracture (NICE CG124).', ['hemiarthroplasty', 'Austin Moore', 'Thompson', 'bipolar hip']),
  o('orth-jt-002', 'Total hip replacement', 'joint', 'majorHigh', 'Primary total hip arthroplasty for osteoarthritis, avascular necrosis (including sickle cell) or displaced hip fracture in a fit, independent patient.', ['THR', 'THA', 'hip replacement', 'total hip arthroplasty']),
  o('orth-jt-003', 'Total knee replacement', 'joint', 'majorHigh', 'Primary total knee arthroplasty for end-stage knee arthritis.', ['TKR', 'TKA', 'knee replacement', 'total knee arthroplasty']),
  o('orth-jt-004', 'Revision hip or knee replacement (single stage)', 'joint', 'complex', 'Revision of a loose, worn, unstable or fractured joint replacement (infection excluded).', ['revision arthroplasty', 'revision THR', 'revision TKR']),
  o('orth-jt-005', 'Two-stage revision — stage 1: implant removal and antibiotic spacer', 'joint', 'complex', 'Removal of an infected joint replacement, radical debridement, cultures and an antibiotic-loaded cement spacer.', ['first stage revision', 'spacer insertion', 'excision arthroplasty']),
  o('orth-jt-006', 'Two-stage revision — stage 2: reimplantation', 'joint', 'complex', 'Spacer removal, repeat cultures and reimplantation once infection is controlled.', ['second stage revision', 'reimplantation']),
  o('orth-jt-007', 'Knee arthroscopy (meniscal repair / partial meniscectomy, loose body)', 'joint', 'majorLow', 'Arthroscopic treatment of a locked knee or mechanical symptoms; not for degenerative knee arthritis.', ['knee arthroscopy', 'meniscectomy', 'meniscal repair', 'bucket handle tear']),
  o('orth-jt-008', 'Anterior cruciate ligament reconstruction', 'joint', 'major', 'Arthroscopic ACL reconstruction with hamstring or patellar-tendon autograft.', ['ACL reconstruction', 'ACLR', 'cruciate reconstruction']),
  o('orth-jt-009', 'Shoulder arthroscopy — subacromial decompression / rotator cuff repair', 'joint', 'major', 'Arthroscopic or mini-open rotator cuff repair (acute traumatic tear) or decompression.', ['rotator cuff repair', 'subacromial decompression', 'shoulder arthroscopy']),
  o('orth-jt-010', 'Shoulder stabilisation (Bankart repair / Latarjet)', 'joint', 'major', 'Soft-tissue (Bankart) or bony (Latarjet) stabilisation for recurrent anterior instability.', ['Bankart repair', 'Latarjet', 'shoulder stabilisation']),
  o('orth-jt-011', 'Large-joint or subacromial steroid injection', 'joint', 'injection', 'Intra-articular (knee, shoulder, hip under image guidance) or subacromial steroid injection.', ['knee injection', 'shoulder injection', 'subacromial injection', 'joint injection']),
  o('orth-jt-012', 'Arthrodesis (ankle, knee, wrist or hip)', 'joint', 'major', 'Joint fusion for a destroyed (infected, tuberculous or post-traumatic) joint.', ['fusion', 'arthrodesis', 'ankle fusion', 'knee fusion']),

  // ── Spine ────────────────────────────────────────────────────────────────
  o('orth-sp-001', 'Lumbar discectomy / microdiscectomy', 'spine', 'major', 'Removal of a prolapsed lumbar disc for persistent sciatica or cauda equina syndrome.', ['discectomy', 'microdiscectomy', 'slipped disc operation']),
  o('orth-sp-002', 'Lumbar decompression (laminectomy) for stenosis / cauda equina', 'spine', 'major', 'Laminectomy / laminotomy and foraminotomy for spinal stenosis or cauda equina compression.', ['laminectomy', 'spinal decompression', 'cauda equina decompression']),
  o('orth-sp-003', 'Spinal instrumented fusion / stabilisation (trauma, TB, spondylolisthesis)', 'spine', 'superMajor', 'Posterior pedicle-screw stabilisation ± fusion for unstable fractures, tuberculosis or spondylolisthesis.', ['spinal fusion', 'pedicle screws', 'spinal fixation', 'TLIF', 'PLIF']),
  o('orth-sp-004', "Anterior debridement and fusion for spinal tuberculosis (Pott's)", 'spine', 'superMajor', 'Anterior debridement of the tuberculous focus, strut graft and stabilisation for deficit, instability or kyphosis.', ["Pott's surgery", 'spinal TB surgery', 'anterior spinal fusion']),
  o('orth-sp-005', 'Anterior cervical discectomy and fusion (ACDF) / cervical decompression', 'spine', 'superMajor', 'Cervical decompression and fusion for myelopathy or radiculopathy not settling.', ['ACDF', 'cervical decompression', 'cervical fusion']),
  o('orth-sp-006', 'Cervical traction tongs / halo application', 'spine', 'intermediate', 'Gardner–Wells tongs or halo for reduction and immobilisation of a cervical spine injury.', ['Gardner Wells tongs', 'halo', 'skull traction']),

  // ── Paediatric orthopaedics ──────────────────────────────────────────────
  o('orth-paed-001', 'Ponseti clubfoot manipulation and cast (per cast)', 'paediatric', 'injection', 'Weekly manipulation and long-leg plaster by the Ponseti method.', ['Ponseti cast', 'clubfoot cast', 'serial casting']),
  o('orth-paed-002', 'Percutaneous Achilles tenotomy (Ponseti)', 'paediatric', 'minorPlus', 'Percutaneous Achilles tenotomy under local anaesthetic with a 3-week cast.', ['Achilles tenotomy', 'clubfoot tenotomy', 'TA tenotomy']),
  o('orth-paed-003', 'Clubfoot surgery — tibialis anterior transfer or posteromedial release', 'paediatric', 'majorLow', 'Tendon transfer for dynamic supination after Ponseti, or soft-tissue release for a resistant / late-presenting clubfoot.', ['tibialis anterior transfer', 'posteromedial release', 'PMR', 'resistant clubfoot']),
  o('orth-paed-004', 'DDH — closed reduction, arthrogram, adductor tenotomy and hip spica', 'paediatric', 'majorLow', 'Closed reduction of a dislocated hip under anaesthesia with spica cast.', ['DDH closed reduction', 'hip spica', 'arthrogram hip']),
  o('orth-paed-005', 'DDH — open reduction ± pelvic / femoral osteotomy', 'paediatric', 'major', 'Open reduction for late or irreducible DDH with Salter / Pemberton osteotomy or femoral shortening.', ['DDH open reduction', 'Salter osteotomy', 'Pemberton', 'femoral shortening']),
  o('orth-paed-006', 'SCFE — in situ screw fixation', 'paediatric', 'majorLow', 'Single cannulated screw fixation of a slipped capital femoral epiphysis.', ['SCFE pinning', 'SUFE fixation', 'slipped epiphysis screw']),
  o('orth-paed-007', "Proximal tibial osteotomy or guided growth (Blount's, rickets)", 'paediatric', 'majorLow', 'Valgus osteotomy or 8-plate guided growth for tibia vara / genu valgum after biochemical healing of rickets.', ['tibial osteotomy', "Blount's surgery", 'guided growth', '8-plate', 'hemiepiphysiodesis']),
  o('orth-paed-008', 'Hip spica application under anaesthesia', 'paediatric', 'minorPlus', 'Spica cast for femoral fractures in young children or after hip surgery.', ['hip spica', 'spica cast']),

  // ── Amputation, limb reconstruction, tumours and implant removal ─────────
  o('orth-limb-001', 'Above-knee (transfemoral) amputation', 'limb', 'majorHigh', 'Transfemoral amputation with myodesis, shaped for prosthetic fitting.', ['AKA', 'above knee amputation', 'transfemoral amputation']),
  o('orth-limb-002', 'Through-knee, Syme, Chopart or transmetatarsal amputation', 'limb', 'majorLow', 'Partial-foot or through-knee amputation preserving end-bearing where tissue allows.', ['Syme amputation', 'through knee amputation', 'transmetatarsal amputation', 'Chopart']),
  o('orth-limb-003', 'Upper-limb amputation (below or above elbow)', 'limb', 'major', 'Transradial or transhumeral amputation for a non-viable or unsalvageable upper limb.', ['below elbow amputation', 'above elbow amputation', 'arm amputation']),
  o('orth-limb-004', 'Guillotine (open) amputation for wet gangrene / sepsis', 'limb', 'majorLow', 'Emergency open amputation above the infection, with definitive stump formation in 48–72 h.', ['guillotine amputation', 'open amputation', 'bone-setter gangrene amputation']),
  o('orth-limb-005', 'Hip disarticulation, hindquarter or forequarter amputation', 'limb', 'complex', 'Major proximal amputation for tumour, gas gangrene or unsalvageable limb.', ['hip disarticulation', 'hemipelvectomy', 'forequarter amputation']),
  o('orth-limb-006', 'Corrective osteotomy for malunion (with fixation)', 'limb', 'major', 'Osteotomy and fixation (plate, nail or frame) for a symptomatic malunion, including after bone-setter treatment.', ['corrective osteotomy', 'malunion correction', 'deformity correction']),
  o('orth-limb-007', 'Nonunion — revision fixation with bone graft', 'limb', 'major', 'Excision of the nonunion, revision fixation and autologous bone graft.', ['nonunion surgery', 'revision fixation', 'bone grafting nonunion']),
  o('orth-limb-008', 'Autologous bone graft harvest (iliac crest)', 'limb', 'intermediate', 'Iliac crest or other autograft harvest, billed with the main procedure.', ['bone graft', 'iliac crest graft', 'ICBG']),
  o('orth-limb-009', 'Implant removal (plate, nail or screws)', 'limb', 'intermediate', 'Removal of internal fixation (symptomatic, infected or in a child).', ['implant removal', 'remove plate', 'remove nail', 'metalwork removal']),
  o('orth-limb-010', 'Removal of K-wires / screws (simple)', 'limb', 'minor', 'Removal of percutaneous wires or a superficial screw.', ['K-wire removal', 'remove wires']),
  o('orth-limb-011', 'Bone transport / limb lengthening (ring fixator)', 'limb', 'superMajor', 'Corticotomy and distraction osteogenesis for bone loss, shortening or infected nonunion.', ['bone transport', 'limb lengthening', 'distraction osteogenesis']),
  o('orth-limb-012', "Volkmann's ischaemic contracture release (muscle slide / tendon lengthening)", 'limb', 'contracture', 'Flexor-pronator slide, tendon lengthening and neurolysis for established Volkmann\'s contracture.', ["Volkmann's release", 'Max Page slide', 'flexor pronator slide']),
  o('orth-limb-013', 'Benign bone tumour — excision or curettage and bone graft', 'limb', 'majorLow', 'Excision of an osteochondroma or curettage and grafting of a benign lesion (e.g. bone cyst, giant cell tumour).', ['osteochondroma excision', 'curettage', 'bone cyst', 'exostosis excision']),
  o('orth-limb-014', 'Bone biopsy (needle or open)', 'limb', 'intermediate', 'Biopsy of a bone lesion — for a suspected primary sarcoma only at, or in agreement with, the treating sarcoma centre.', ['bone biopsy', 'core biopsy bone', 'trephine biopsy']),
  o('orth-limb-015', 'Prophylactic fixation of an impending pathological fracture', 'limb', 'major', 'Whole-bone fixation (long nail / arthroplasty) of a metastatic lesion at risk of fracture (Mirels score 9 or more).', ['prophylactic nailing', 'impending fracture', 'metastasis fixation']),
];
