/**
 * Plastic, reconstructive and hand surgery procedures added in the specialty
 * audit (batch 1, 30 Nov 2026), for the surgical procedure catalogue
 * (surgicalFees.ts `surgicalProcedures`, category 'plastic_hand'). Pure data.
 *
 * Only procedures the catalogue did not already contain were added: flexor /
 * extensor tendon repair by zone, nail-bed repair, fingertip V-Y / cross-finger
 * flaps, fight-bite washout and the other acute repairs are in
 * traumaRepairProcedures.ts; carpal tunnel and trigger finger release,
 * ganglion excision, syndactyly, keloid excision, STSG, local / free flaps,
 * replantation, breast reduction, abdominoplasty and cleft lip / palate repair
 * were already in surgicalFees.ts.
 *
 * FEES ARE PROVISIONAL (feeToConfirm: true), exactly as for the trauma
 * repairs: no new price level was invented — every entry copies the min / max
 * / default fee of an existing entry of similar complexity (`feeMirrors`) for
 * the owner to confirm (stage5-inputs/plastic-hand-procedure-fees-to-confirm.csv).
 */
import type { ProcedureComplexity, SurgicalProcedure } from './surgicalFees';

/** The groups the procedure picker shows them under. */
export const PLASTIC_HAND_GROUPS = [
  { id: 'hand', label: 'Hand and upper limb' },
  { id: 'congenital', label: 'Congenital (hand, cleft, ear, genital)' },
  { id: 'skin_oncology', label: 'Skin cancer and lymph nodes' },
  { id: 'reconstruction', label: 'Reconstruction, face and eyelid' },
  { id: 'breast_body', label: 'Breast and body contouring' },
] as const;
export type PlasticHandGroup = typeof PLASTIC_HAND_GROUPS[number]['id'];

/** Fee levels, each copied from an existing entry (`mirror`) of similar complexity. Owner to confirm. */
export const PLASTIC_HAND_FEE_TIERS = {
  injection: { mirror: 'minor-007', mirrorName: 'Keloid Steroid Injection', complexity: 'level1', minFee: 50000, maxFee: 80000, defaultFee: 65000 },
  minorExcision: { mirror: 'minor-002', mirrorName: 'Excision of Small Skin Lesion', complexity: 'level1', minFee: 70000, maxFee: 120000, defaultFee: 95000 },
  drainage: { mirror: 'minor-006', mirrorName: 'Incision & Drainage (Abscess)', complexity: 'level1', minFee: 60000, maxFee: 120000, defaultFee: 90000 },
  minorRevision: { mirror: 'minor-008', mirrorName: 'Minor Scar Revision', complexity: 'level1', minFee: 100000, maxFee: 200000, defaultFee: 150000 },
  ganglion: { mirror: 'soft-005', mirrorName: 'Ganglion Cyst Excision', complexity: 'level1', minFee: 80000, maxFee: 150000, defaultFee: 115000 },
  dayHand: { mirror: 'intermediate-007', mirrorName: 'Trigger Finger Release', complexity: 'level2', minFee: 250000, maxFee: 400000, defaultFee: 325000 },
  nerveRelease: { mirror: 'intermediate-006', mirrorName: 'Carpal Tunnel Release', complexity: 'level2', minFee: 300000, maxFee: 500000, defaultFee: 400000 },
  graft: { mirror: 'intermediate-001', mirrorName: 'Split-Thickness Skin Graft (Small–Moderate)', complexity: 'level2', minFee: 250000, maxFee: 400000, defaultFee: 325000 },
  debridement: { mirror: 'intermediate-002', mirrorName: 'Debridement of Chronic Wound', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
  wideExcision: { mirror: 'soft-004', mirrorName: 'Lipoma Excision (Large/Deep)', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
  tendon: { mirror: 'hand-001', mirrorName: 'Tendon Repair (Primary)', complexity: 'level2', minFee: 350000, maxFee: 700000, defaultFee: 525000 },
  ray: { mirror: 'diabetic-001', mirrorName: 'Ray Amputation (Single)', complexity: 'level2', minFee: 300000, maxFee: 600000, defaultFee: 450000 },
  congenitalSimple: { mirror: 'intermediate-009', mirrorName: 'Syndactyly Release (Simple)', complexity: 'level2', minFee: 400000, maxFee: 700000, defaultFee: 550000 },
  intermediateMajor: { mirror: 'intermediate-008', mirrorName: 'Gynecomastia (Unilateral/Simple)', complexity: 'level2', minFee: 500000, maxFee: 800000, defaultFee: 650000 },
  fasciotomy: { mirror: 'burns-002', mirrorName: 'Fasciotomy', complexity: 'level2', minFee: 400000, maxFee: 800000, defaultFee: 600000 },
  handRecon: { mirror: 'hand-002', mirrorName: 'Tendon Repair (Secondary/Reconstruction)', complexity: 'level3', minFee: 700000, maxFee: 1500000, defaultFee: 1100000 },
  micro: { mirror: 'hand-003', mirrorName: 'Nerve Repair (Primary)', complexity: 'level3', minFee: 600000, maxFee: 1200000, defaultFee: 900000 },
  majorLow: { mirror: 'major-006', mirrorName: 'Cleft Lip Repair', complexity: 'level3', minFee: 800000, maxFee: 1500000, defaultFee: 1150000 },
  palate: { mirror: 'major-007', mirrorName: 'Cleft Palate Repair', complexity: 'level3', minFee: 1200000, maxFee: 2500000, defaultFee: 1850000 },
  congenitalComplex: { mirror: 'congenital-001', mirrorName: 'Syndactyly Release (Complex)', complexity: 'level3', minFee: 700000, maxFee: 1500000, defaultFee: 1100000 },
  tumourGraft: { mirror: 'soft-007', mirrorName: 'Tumor Excision with Skin Grafting', complexity: 'level3', minFee: 800000, maxFee: 1800000, defaultFee: 1300000 },
  localFlap: { mirror: 'major-004', mirrorName: 'Local/Regional Flap Reconstruction', complexity: 'level3', minFee: 1200000, maxFee: 2500000, defaultFee: 1850000 },
  oncoMajor: { mirror: 'major-011', mirrorName: 'Post-Tumour Soft Tissue Reconstruction', complexity: 'level3', minFee: 1200000, maxFee: 3000000, defaultFee: 2100000 },
  extensiveGraft: { mirror: 'major-001', mirrorName: 'Extensive Skin Grafting', complexity: 'level3', minFee: 800000, maxFee: 1500000, defaultFee: 1150000 },
  eyelid: { mirror: 'aesthetic-004', mirrorName: 'Blepharoplasty', complexity: 'level3', minFee: 1200000, maxFee: 2500000, defaultFee: 1850000 },
  breastMajor: { mirror: 'major-008', mirrorName: 'Breast Reduction', complexity: 'level3', minFee: 1500000, maxFee: 3000000, defaultFee: 2250000 },
  bodyMajor: { mirror: 'major-009', mirrorName: 'Abdominoplasty', complexity: 'level3', minFee: 2000000, maxFee: 3500000, defaultFee: 2750000 },
  superMicro: { mirror: 'hand-004', mirrorName: 'Nerve Repair (Graft/Reconstruction)', complexity: 'level4', minFee: 1500000, maxFee: 3500000, defaultFee: 2500000 },
  headNeck: { mirror: 'advanced-002', mirrorName: 'Complex Head & Neck Reconstruction', complexity: 'level4', minFee: 4000000, maxFee: 8000000, defaultFee: 6000000 },
} as const satisfies Record<string, { mirror: string; mirrorName: string; complexity: ProcedureComplexity; minFee: number; maxFee: number; defaultFee: number }>;
type Tier = keyof typeof PLASTIC_HAND_FEE_TIERS;

const LABEL: Record<ProcedureComplexity, string> = { level1: 'Minor', level2: 'Intermediate', level3: 'Major', level4: 'Super Major' };

function p(id: string, name: string, group: PlasticHandGroup, tier: Tier, description: string, synonyms: string[]): SurgicalProcedure {
  const fee = PLASTIC_HAND_FEE_TIERS[tier];
  return {
    id, name, category: 'plastic_hand', complexity: fee.complexity, complexityLabel: LABEL[fee.complexity],
    minFee: fee.minFee, maxFee: fee.maxFee, defaultFee: fee.defaultFee,
    description, region: group, synonyms, feeToConfirm: true, feeMirrors: fee.mirror,
    notes: `Fee provisional: copied from ${fee.mirror} (${fee.mirrorName}) for the owner to confirm.`,
  };
}

export const PLASTIC_HAND_PROCEDURES: SurgicalProcedure[] = [
  // ── Hand and upper limb ──────────────────────────────────────────────────
  p('ph-hand-001', 'Flexor tenolysis', 'hand', 'tendon', 'Release of flexor tendon adhesions after repair or injury, usually under WALANT so active movement can be checked on the table; hand therapy from day 1.', ['tenolysis', 'tendon adhesions', 'stiff finger after tendon repair']),
  p('ph-hand-002', 'Extensor tenolysis / dorsal capsulotomy', 'hand', 'tendon', 'Release of extensor adhesions and joint capsule for loss of flexion after dorsal hand injury or fracture fixation.', ['extensor tenolysis', 'capsulotomy', 'stiff knuckle']),
  p('ph-hand-003', 'Two-stage flexor tendon reconstruction — stage 1 (silicone / Hunter rod and pulley reconstruction)', 'hand', 'handRecon', 'Excision of the scarred flexor tendon, insertion of a silicone rod and pulley reconstruction to form a new sheath; stage 2 after about 3 months.', ['Hunter rod', 'staged tendon reconstruction', 'tendon rod']),
  p('ph-hand-004', 'Two-stage flexor tendon reconstruction — stage 2 (tendon graft)', 'hand', 'handRecon', 'Removal of the silicone rod and passage of a tendon graft (palmaris longus / plantaris) through the new sheath.', ['tendon graft', 'Hunter rod stage 2']),
  p('ph-hand-005', 'Tendon transfer (radial nerve palsy, EIP to EPL, opponensplasty, ulnar claw correction)', 'hand', 'handRecon', 'Transfer of a working tendon to restore a lost function after nerve palsy or tendon loss.', ['tendon transfer', 'wrist drop', 'opponensplasty', 'EIP to EPL']),
  p('ph-hand-006', 'Mallet finger — fixation of bony mallet (extension-block K-wire)', 'hand', 'dayHand', 'Closed / percutaneous K-wire fixation of a bony mallet with a large fragment or volar subluxation of the distal phalanx.', ['bony mallet', 'mallet fracture', 'K-wire mallet']),
  p('ph-hand-007', 'Boutonnière / central slip reconstruction', 'hand', 'tendon', 'Repair or reconstruction of the central slip for an established boutonnière deformity that is passively correctable.', ['boutonniere', 'central slip', 'buttonhole deformity']),
  p('ph-hand-008', "Dupuytren's — percutaneous needle fasciotomy", 'hand', 'minorRevision', 'Division of a palpable Dupuytren cord with a needle under local anaesthetic (mainly MCP contractures).', ['needle fasciotomy', 'dupuytren needle', 'PNF']),
  p('ph-hand-009', "Dupuytren's — limited fasciectomy (per ray)", 'hand', 'tendon', 'Excision of diseased fascia through zig-zag incisions with protection of the neurovascular bundles.', ['fasciectomy', 'dupuytren surgery']),
  p('ph-hand-010', "Dupuytren's — dermofasciectomy with full-thickness skin graft", 'hand', 'handRecon', 'Excision of diseased fascia and overlying skin with a full-thickness graft for recurrent or skin-involved disease.', ['dermofasciectomy', 'recurrent dupuytren']),
  p('ph-hand-011', "De Quervain's release (first dorsal compartment)", 'hand', 'dayHand', 'Release of the first dorsal compartment including any separate EPB sub-compartment, protecting the superficial radial nerve.', ['de quervain release', 'first dorsal compartment release']),
  p('ph-hand-012', 'Steroid injection — trigger digit, de Quervain, carpal tunnel or thumb CMC joint', 'hand', 'injection', 'Corticosteroid injection with local anaesthetic into a tendon sheath, compartment, the carpal tunnel or the thumb base joint.', ['hand injection', 'trigger finger injection', 'carpal tunnel injection', 'thumb joint injection']),
  p('ph-hand-013', 'Cubital tunnel release (in situ ulnar nerve decompression)', 'hand', 'nerveRelease', 'Decompression of the ulnar nerve at the elbow for cubital tunnel syndrome.', ['cubital tunnel release', 'ulnar nerve decompression']),
  p('ph-hand-014', 'Ulnar nerve anterior transposition', 'hand', 'micro', 'Anterior subcutaneous or submuscular transposition of the ulnar nerve for a subluxing nerve or revision surgery.', ['ulnar transposition', 'anterior transposition']),
  p('ph-hand-015', 'Radial tunnel / posterior interosseous nerve decompression', 'hand', 'nerveRelease', 'Decompression of the posterior interosseous nerve at the arcade of Frohse.', ['radial tunnel release', 'PIN decompression']),
  p('ph-hand-016', 'Mucous cyst excision with DIP joint osteophyte debridement', 'hand', 'ganglion', 'Excision of a digital mucous cyst with removal of the underlying osteophyte; local flap if the skin is thin.', ['mucous cyst', 'digital myxoid cyst']),
  p('ph-hand-017', 'Paronychia / felon drainage (digital block)', 'hand', 'drainage', 'Drainage of a nail-fold or pulp-space abscess under digital block, with nail-fold elevation or partial nail removal as needed.', ['paronychia drainage', 'felon drainage', 'whitlow drainage']),
  p('ph-hand-018', 'Flexor sheath infection — sheath irrigation (open or catheter)', 'hand', 'tendon', 'Emergency drainage of pyogenic flexor tenosynovitis through proximal and distal incisions with catheter irrigation of the sheath.', ['flexor sheath washout', 'pyogenic tenosynovitis', 'Kanavel']),
  p('ph-hand-019', 'Deep space hand infection drainage (web space, thenar, midpalmar)', 'hand', 'debridement', 'Drainage of a collar-stud, thenar or midpalmar space abscess through dorsal and volar incisions.', ['collar stud abscess', 'web space abscess', 'palmar space infection']),
  p('ph-hand-020', 'High-pressure injection injury — emergency decompression and debridement', 'hand', 'fasciotomy', 'Emergency wide exploration, decompression and debridement of injected paint / grease / solvent, with second-look surgery.', ['injection injury', 'grease gun injury', 'paint gun injury']),
  p('ph-hand-021', 'Hand / forearm fasciotomy (compartment syndrome)', 'hand', 'fasciotomy', 'Release of the hand compartments (interossei, thenar, hypothenar, carpal tunnel) and / or forearm compartments.', ['hand fasciotomy', 'forearm fasciotomy', 'compartment syndrome hand']),
  p('ph-hand-022', 'Moberg volar advancement flap (thumb tip)', 'hand', 'dayHand', 'Volar advancement flap for a thumb-tip defect with exposed bone, preserving sensation and length.', ['Moberg flap', 'thumb tip flap']),
  p('ph-hand-023', 'Neurovascular island / first dorsal metacarpal artery (kite) flap', 'hand', 'handRecon', 'Pedicled sensate flap for thumb or finger pulp / dorsal defects.', ['kite flap', 'FDMA flap', 'island flap', 'Littler flap']),
  p('ph-hand-024', 'Digital revascularisation (microvascular, per digit)', 'hand', 'superMicro', 'Microvascular repair of digital arteries (± vein grafts) for an incompletely amputated, devascularised digit.', ['revascularisation', 'devascularised finger']),
  p('ph-hand-025', 'Ray amputation / ray resection of a finger', 'hand', 'ray', 'Ray amputation for a non-salvageable or useless painful digit, tumour or infection, with transposition / closure of the gap as needed.', ['ray amputation finger', 'finger amputation']),
  p('ph-hand-026', 'Phalangeal / metacarpal fracture — closed reduction and K-wire fixation', 'hand', 'tendon', "Reduction and percutaneous K-wire fixation of an unstable or malrotated hand fracture (including boxer's fracture with malrotation).", ['K-wire hand fracture', "boxer's fracture fixation", 'metacarpal fracture']),
  p('ph-hand-027', 'Hand fracture — open reduction and internal fixation (incl. Bennett / Rolando)', 'hand', 'handRecon', 'ORIF of intra-articular or unstable phalangeal / metacarpal fractures, including thumb metacarpal base fractures.', ['ORIF hand', 'Bennett fracture', 'Rolando fracture']),
  p('ph-hand-028', 'Scaphoid fracture — screw fixation (percutaneous or open)', 'hand', 'handRecon', 'Compression screw fixation of a displaced, proximal-pole or delayed-union scaphoid fracture.', ['scaphoid fixation', 'Herbert screw']),
  p('ph-hand-029', 'Thumb CMC osteoarthritis — trapeziectomy (± ligament reconstruction)', 'hand', 'handRecon', 'Excision of the trapezium with or without ligament reconstruction / tendon interposition for basal thumb arthritis.', ['trapeziectomy', 'LRTI', 'thumb base arthritis surgery']),
  p('ph-hand-030', 'Painful neuroma — excision and burial / nerve reconstruction', 'hand', 'dayHand', 'Excision of a symptomatic neuroma with burial in muscle or bone, or reconstruction.', ['neuroma excision', 'painful amputation stump']),
  p('ph-hand-031', 'Thumb ulnar collateral ligament repair (Stener lesion)', 'hand', 'tendon', 'Open repair / reattachment of a complete thumb MCP ulnar collateral ligament rupture.', ["skier's thumb repair", "gamekeeper's thumb", 'UCL repair']),
  p('ph-hand-032', 'Brachial plexus exploration, nerve grafting or nerve transfer', 'hand', 'superMicro', 'Exploration of the brachial plexus with nerve grafts and / or distal nerve transfers (e.g. Oberlin, spinal accessory to suprascapular).', ['brachial plexus surgery', 'nerve transfer', "Erb's palsy surgery"]),

  // ── Congenital ───────────────────────────────────────────────────────────
  p('ph-cong-001', 'Polydactyly — formal excision of a type B nubbin', 'congenital', 'minorExcision', 'Formal excision of a pedunculated postaxial nubbin with the digital nerve stump buried (instead of suture ligation).', ['extra finger removal', 'polydactyly nubbin', 'sixth finger']),
  p('ph-cong-002', 'Polydactyly — postaxial type A excision with ligament repair', 'congenital', 'dayHand', 'Excision of a well-formed extra little-finger-side digit with collateral ligament / abductor reconstruction.', ['postaxial polydactyly', 'extra little finger']),
  p('ph-cong-003', 'Thumb duplication (Wassel) reconstruction', 'congenital', 'congenitalComplex', 'Excision of the lesser thumb with ligament reconstruction, tendon realignment and osteotomy as needed.', ['thumb duplication', 'Wassel', 'preaxial polydactyly']),
  p('ph-cong-004', 'Constriction band release (staged Z-plasty)', 'congenital', 'congenitalSimple', 'Excision of amniotic constriction rings with Z-plasty closure (staged around the circumference) and acrosyndactyly release.', ['amniotic band release', 'constriction ring']),
  p('ph-cong-005', 'Radial longitudinal deficiency — centralisation / radialisation', 'congenital', 'congenitalComplex', 'Realignment of the hand on the ulna for radial club hand after soft-tissue stretching.', ['radial club hand', 'centralisation']),
  p('ph-cong-006', 'Pollicisation (index to thumb)', 'congenital', 'superMicro', 'Construction of a thumb from the index finger for an absent or unstable hypoplastic thumb.', ['pollicisation', 'absent thumb']),
  p('ph-cong-007', 'Secondary cleft lip and nose revision', 'congenital', 'majorLow', 'Revision of a repaired cleft lip (scar, vermilion, muscle) with or without cleft rhinoplasty.', ['cleft lip revision', 'cleft rhinoplasty']),
  p('ph-cong-008', 'Alveolar bone graft (cleft)', 'congenital', 'majorLow', 'Iliac crest cancellous bone graft to the cleft alveolus at 8–11 years, with fistula closure.', ['alveolar bone graft', 'ABG']),
  p('ph-cong-009', 'Palatal fistula repair / velopharyngeal surgery (palate re-repair, pharyngoplasty)', 'congenital', 'palate', 'Closure of an oronasal fistula or surgery for velopharyngeal insufficiency (Furlow re-repair, sphincter pharyngoplasty, pharyngeal flap).', ['palatal fistula', 'VPI surgery', 'pharyngoplasty']),
  p('ph-cong-010', 'Otoplasty (prominent ears)', 'congenital', 'majorLow', 'Correction of prominent ears (antihelical fold creation, conchal setback), usually bilateral.', ['otoplasty', 'bat ears', 'pinnaplasty']),
  p('ph-cong-011', 'Hypospadias repair — distal, single stage', 'congenital', 'majorLow', 'Tubularised incised plate (TIP) or equivalent repair of distal hypospadias.', ['hypospadias repair', 'TIP repair', 'Snodgrass']),
  p('ph-cong-012', 'Hypospadias repair — proximal / staged', 'congenital', 'palate', 'Two-stage or proximal hypospadias repair with chordee correction and graft.', ['proximal hypospadias', 'staged hypospadias', 'Bracka']),
  p('ph-cong-013', 'Urethrocutaneous fistula repair', 'congenital', 'congenitalSimple', 'Layered closure of a urethrocutaneous fistula after hypospadias repair, correcting any distal obstruction.', ['urethral fistula', 'hypospadias fistula']),

  // ── Skin cancer and lymph nodes ──────────────────────────────────────────
  p('ph-onc-001', 'Wide local excision of melanoma (margin by Breslow thickness), direct closure', 'skin_oncology', 'wideExcision', 'Re-excision of a melanoma scar with the margin set by Breslow thickness (NICE NG14), closed directly.', ['WLE melanoma', 'wide local excision']),
  p('ph-onc-002', 'Excision of BCC / cSCC with margins and local flap reconstruction (face)', 'skin_oncology', 'localFlap', 'Excision of a facial skin cancer with margins per BAD guidance and reconstruction with a local flap.', ['facial skin cancer', 'BCC excision flap', 'SCC excision flap']),
  p('ph-onc-003', 'Sentinel lymph node biopsy (with lymphoscintigraphy where available)', 'skin_oncology', 'intermediateMajor', 'Staging biopsy of the first draining node(s) for melanoma (pT1b or thicker) or high-risk cSCC, where nuclear medicine is available.', ['SLNB', 'sentinel node']),
  p('ph-onc-004', 'Axillary lymph node dissection (skin cancer)', 'skin_oncology', 'oncoMajor', 'Therapeutic axillary dissection for nodal melanoma / cSCC.', ['axillary dissection', 'ALND']),
  p('ph-onc-005', 'Inguinal / ilioinguinal lymph node dissection', 'skin_oncology', 'oncoMajor', 'Therapeutic groin dissection for nodal melanoma / Marjolin cSCC of the lower limb.', ['groin dissection', 'inguinal block dissection']),
  p('ph-onc-006', 'Neck dissection for skin cancer', 'skin_oncology', 'oncoMajor', 'Selective / modified radical neck dissection for nodal head and neck skin cancer (± parotidectomy).', ['neck dissection']),
  p('ph-onc-007', 'DFSP — margin-controlled wide excision with delayed reconstruction', 'skin_oncology', 'tumourGraft', 'Wide excision of dermatofibrosarcoma protuberans including deep fascia, with reconstruction delayed until margins are clear.', ['DFSP excision', 'dermatofibrosarcoma']),
  p('ph-onc-008', 'Nail-unit biopsy / excision (subungual pigmented lesion)', 'skin_oncology', 'minorRevision', 'Full-thickness nail-matrix biopsy or nail-unit excision for longitudinal melanonychia / suspected subungual melanoma.', ['nail biopsy', 'nail matrix biopsy', 'melanonychia']),
  p('ph-onc-009', 'Amputation for subungual melanoma (DIP / IP level)', 'skin_oncology', 'ray', 'Digital amputation at the DIP (thumb IP) level for invasive subungual melanoma.', ['subungual melanoma amputation']),

  // ── Reconstruction, face and eyelid ──────────────────────────────────────
  p('ph-rec-001', 'Full-thickness skin graft', 'reconstruction', 'graft', 'Full-thickness skin graft (groin, supraclavicular, post-auricular) for face, hand or contracture release.', ['FTSG', 'full thickness graft']),
  p('ph-rec-002', 'Tissue expander insertion (stage 1)', 'reconstruction', 'localFlap', 'Insertion of a tissue expander for staged reconstruction (scalp, burn alopecia, giant naevus, breast).', ['tissue expander', 'tissue expansion']),
  p('ph-rec-003', 'Tissue expander removal and expanded flap advancement (stage 2)', 'reconstruction', 'localFlap', 'Removal of the expander and advancement of the expanded flap.', ['expander removal', 'expanded flap']),
  p('ph-rec-004', 'Facial reanimation — nerve transfer, cross-facial nerve graft or static sling', 'reconstruction', 'superMicro', 'Dynamic or static reanimation of the paralysed face.', ['facial reanimation', 'masseteric nerve transfer', 'cross facial nerve graft']),
  p('ph-rec-005', 'Upper-lid loading (gold / platinum weight) for lagophthalmos', 'reconstruction', 'dayHand', 'Insertion of an eyelid weight to improve eye closure in facial palsy.', ['gold weight', 'lid loading', 'lagophthalmos']),
  p('ph-rec-006', 'Ectropion correction (lateral tarsal strip ± full-thickness graft)', 'reconstruction', 'dayHand', 'Lower-lid tightening and / or release with full-thickness skin graft for paralytic or cicatricial ectropion.', ['ectropion repair', 'lateral tarsal strip']),
  p('ph-rec-007', 'Ptosis correction (levator advancement or frontalis sling)', 'reconstruction', 'eyelid', 'Levator advancement for good levator function, frontalis (brow) suspension for poor function.', ['ptosis repair', 'brow suspension', 'levator advancement']),
  p('ph-rec-008', 'Lymphoedema — excisional debulking (staged)', 'reconstruction', 'oncoMajor', 'Staged excision of lymphoedematous tissue (e.g. modified Charles / Homans) for advanced podoconiosis / filarial lymphoedema.', ['lymphoedema surgery', 'debulking', 'Charles procedure']),
  p('ph-rec-009', 'Noma reconstruction (staged local / regional / free flap, trismus release)', 'reconstruction', 'headNeck', 'Reconstruction of noma defects once inactive, with release of trismus.', ['noma reconstruction', 'cancrum oris']),
  p('ph-rec-010', 'Pilonidal sinus excision with off-midline flap closure (Limberg / Karydakis / cleft lift)', 'reconstruction', 'congenitalSimple', 'Excision of pilonidal disease with off-midline closure to reduce recurrence.', ['pilonidal sinus', 'Limberg flap', 'Karydakis', 'Bascom']),
  p('ph-rec-011', 'Hidradenitis suppurativa — wide excision (per site) with graft or flap', 'reconstruction', 'extensiveGraft', 'Wide excision of chronic hidradenitis (axilla / groin / perineum) with grafting, flap or secondary healing.', ['hidradenitis excision']),
  p('ph-rec-012', 'Earlobe repair (torn / split earlobe)', 'reconstruction', 'minorRevision', 'Repair of a split earlobe with Z-plasty or notch-preserving technique.', ['split earlobe', 'torn earlobe repair']),

  // ── Breast and body contouring ───────────────────────────────────────────
  p('ph-bb-001', 'Gynaecomastia — bilateral (liposuction ± subareolar excision)', 'breast_body', 'majorLow', 'Bilateral correction of gynaecomastia with liposuction and / or subcutaneous mastectomy.', ['bilateral gynaecomastia', 'gynecomastia both sides']),
  p('ph-bb-002', 'Mastopexy (breast uplift)', 'breast_body', 'breastMajor', 'Breast uplift with nipple repositioning (± implant).', ['breast lift', 'mastopexy']),
  p('ph-bb-003', 'Augmentation mammaplasty (implants)', 'breast_body', 'breastMajor', 'Breast augmentation with implants.', ['breast augmentation', 'breast implants']),
  p('ph-bb-004', 'Breast implant removal / capsulectomy (± exchange)', 'breast_body', 'localFlap', 'Removal of implants with capsulectomy for capsular contracture, rupture, infection or BIA-ALCL (total capsulectomy).', ['capsulectomy', 'implant removal', 'implant exchange']),
  p('ph-bb-005', 'Breast reconstruction — implant-based (expander / implant)', 'breast_body', 'breastMajor', 'Immediate or delayed implant / expander-based breast reconstruction.', ['implant breast reconstruction', 'expander reconstruction']),
  p('ph-bb-006', 'Breast reconstruction — latissimus dorsi flap (± implant)', 'breast_body', 'oncoMajor', 'Pedicled latissimus dorsi myocutaneous flap breast reconstruction.', ['LD flap', 'latissimus dorsi']),
  p('ph-bb-007', 'Nipple–areola reconstruction', 'breast_body', 'dayHand', 'Local flap nipple reconstruction (± graft / tattoo) after breast reconstruction.', ['nipple reconstruction']),
  p('ph-bb-008', 'Breast asymmetry / tuberous breast correction', 'breast_body', 'breastMajor', 'Correction of asymmetry or tuberous deformity (release, reduction, mastopexy, implant or fat grafting).', ['tuberous breast', 'breast asymmetry']),
  p('ph-bb-009', 'Brachioplasty (arm lift)', 'breast_body', 'breastMajor', 'Excision of excess arm skin and fat after weight loss.', ['arm lift', 'brachioplasty']),
  p('ph-bb-010', 'Thigh lift / lower body lift', 'breast_body', 'bodyMajor', 'Medial thigh lift or circumferential lower body lift after massive weight loss.', ['thigh lift', 'body lift']),
  p('ph-bb-011', 'Mini-abdominoplasty', 'breast_body', 'breastMajor', 'Infra-umbilical skin excision without umbilical transposition (Matarasso II).', ['mini tummy tuck']),
];

export const PLASTIC_HAND_GROUP_LABEL: Record<string, string> = Object.fromEntries(PLASTIC_HAND_GROUPS.map(g => [g.id, g.label]));
