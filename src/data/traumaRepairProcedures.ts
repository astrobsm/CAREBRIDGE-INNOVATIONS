/**
 * Trauma and wound repair procedures, every body region, for the surgical
 * procedure catalogue (surgicalFees.ts `surgicalProcedures`, category
 * 'trauma'). Pure data.
 *
 * Taxonomy: one entry per region and repair depth that changes the operation,
 * the consent or the fee — "simple" (single layer, up to 5 cm), "intermediate
 * / layered" (over 5 cm, or into fat / fascia / muscle), "complex"
 * (full-thickness, cartilage, lid margin, multiple layers, tissue loss) and
 * the named structure repairs (tendon by zone, nerve, vessel). Synonyms keep
 * the names searchable ("cut on the eyelid", "dog bite", "spaghetti wrist").
 *
 * FEES ARE PROVISIONAL (feeToConfirm: true). No new price level was invented:
 * every entry copies the min / max / default fee of an existing catalogue
 * entry of the same complexity, named in `feeMirrors`, for the owner to
 * confirm. The catalogue test checks that each mirror still matches.
 *
 * `reviewModuleId` is the procedure-review module (procedureReview/procedures)
 * whose consent and plan rules cover the entry; the module lists these ids in
 * its catalog.feeIds from this file, so the two cannot drift.
 */
import type { ProcedureComplexity, SurgicalProcedure } from './surgicalFees';

/** The body regions, in the order the procedure picker groups them. */
export const TRAUMA_REGIONS = [
  { id: 'scalp', label: 'Scalp' },
  { id: 'face', label: 'Face (forehead, brow, cheek, chin)' },
  { id: 'eyelid', label: 'Eyelid' },
  { id: 'nose', label: 'Nose' },
  { id: 'lip_mouth', label: 'Lip, mouth and tongue' },
  { id: 'ear', label: 'Ear' },
  { id: 'neck', label: 'Neck' },
  { id: 'trunk', label: 'Chest, abdomen, back and breast' },
  { id: 'upper_limb', label: 'Arm, forearm and wrist' },
  { id: 'hand', label: 'Hand, finger, fingertip and nail bed' },
  { id: 'structures', label: 'Tendon, nerve and vessel repair' },
  { id: 'lower_limb', label: 'Thigh, knee, leg, ankle and foot' },
  { id: 'perineum', label: 'Perineum and genitalia' },
  { id: 'any_site', label: 'Any site (bites, debridement, foreign body, degloving)' },
] as const;
export type TraumaRegion = typeof TRAUMA_REGIONS[number]['id'];

/**
 * The fee levels used, each copied from an existing entry (`mirror`) of the
 * same complexity. Owner to confirm.
 */
export const TRAUMA_FEE_TIERS = {
  simple: { mirror: 'minor-002', mirrorName: 'Excision of Small Skin Lesion', complexity: 'level1', minFee: 70000, maxFee: 120000, defaultFee: 95000 },
  layered: { mirror: 'minor-008', mirrorName: 'Minor Scar Revision', complexity: 'level1', minFee: 100000, maxFee: 200000, defaultFee: 150000 },
  drainage: { mirror: 'minor-006', mirrorName: 'Incision & Drainage (Abscess)', complexity: 'level1', minFee: 60000, maxFee: 120000, defaultFee: 90000 },
  complexDay: { mirror: 'intermediate-007', mirrorName: 'Trigger Finger Release', complexity: 'level2', minFee: 250000, maxFee: 400000, defaultFee: 325000 },
  debridement: { mirror: 'intermediate-002', mirrorName: 'Debridement of Chronic Wound', complexity: 'level2', minFee: 200000, maxFee: 400000, defaultFee: 300000 },
  tendon: { mirror: 'hand-001', mirrorName: 'Tendon Repair (Primary)', complexity: 'level2', minFee: 350000, maxFee: 700000, defaultFee: 525000 },
  ligation: { mirror: 'vascular-001', mirrorName: 'Venous Ligation and Stripping (Unilateral)', complexity: 'level2', minFee: 400000, maxFee: 800000, defaultFee: 600000 },
  wrist: { mirror: 'hand-002', mirrorName: 'Tendon Repair (Secondary/Reconstruction)', complexity: 'level3', minFee: 700000, maxFee: 1500000, defaultFee: 1100000 },
  micro: { mirror: 'hand-003', mirrorName: 'Nerve Repair (Primary)', complexity: 'level3', minFee: 600000, maxFee: 1200000, defaultFee: 900000 },
  degloving: { mirror: 'major-001', mirrorName: 'Extensive Skin Grafting', complexity: 'level3', minFee: 800000, maxFee: 1500000, defaultFee: 1150000 },
} as const satisfies Record<string, { mirror: string; mirrorName: string; complexity: ProcedureComplexity; minFee: number; maxFee: number; defaultFee: number }>;
type Tier = keyof typeof TRAUMA_FEE_TIERS;

/** The procedure-review modules the entries link to. */
export type TraumaReviewModule =
  | 'laceration_repair' | 'facial_laceration_repair' | 'hand_wound_repair' | 'bite_wound_management'
  | 'traumatic_wound_debridement' | 'tendon_repair' | 'nerve_repair_hand_trauma';

const LABEL: Record<ProcedureComplexity, string> = { level1: 'Minor', level2: 'Intermediate', level3: 'Major', level4: 'Super Major' };

function t(id: string, name: string, region: TraumaRegion, tier: Tier, reviewModuleId: TraumaReviewModule, description: string, synonyms: string[]): SurgicalProcedure {
  const fee = TRAUMA_FEE_TIERS[tier];
  return {
    id, name, category: 'trauma', complexity: fee.complexity, complexityLabel: LABEL[fee.complexity],
    minFee: fee.minFee, maxFee: fee.maxFee, defaultFee: fee.defaultFee,
    description, region, synonyms, reviewModuleId, feeToConfirm: true, feeMirrors: fee.mirror,
    notes: `Fee provisional: copied from ${fee.mirror} (${fee.mirrorName}) for the owner to confirm.`,
  };
}

const LAC = 'laceration_repair', FACE = 'facial_laceration_repair', HAND = 'hand_wound_repair', BITE = 'bite_wound_management',
  DEB = 'traumatic_wound_debridement', TENDON = 'tendon_repair', NERVE = 'nerve_repair_hand_trauma';

export const TRAUMA_REPAIR_PROCEDURES: SurgicalProcedure[] = [
  // ── Scalp ────────────────────────────────────────────────────────────────
  t('trauma-scalp-001', 'Scalp laceration repair — simple (up to 5 cm, galea intact)', 'scalp', 'simple', LAC,
    'Irrigation and single-layer closure (sutures, staples or hair apposition) of a scalp laceration up to 5 cm; no shaving needed',
    ['scalp laceration', 'scalp cut', 'scalp wound', 'head cut', 'head laceration', 'scalp stitches']),
  t('trauma-scalp-002', 'Scalp laceration repair — complex (galeal repair, over 5 cm or stellate)', 'scalp', 'layered', LAC,
    'Layered repair with galeal closure of a long, stellate or galea-breaching scalp laceration, with haemostasis of the scalp vessels',
    ['galea', 'galeal laceration', 'deep scalp laceration', 'stellate scalp wound']),
  t('trauma-scalp-003', 'Scalp avulsion / degloving — debridement and replacement, graft or flap cover', 'scalp', 'degloving', DEB,
    'Debridement of a partial or complete scalp avulsion; replacement of viable tissue, skin graft on pericranium or local flap; microsurgical replantation where the avulsed scalp is intact',
    ['scalp avulsion', 'scalping injury', 'degloved scalp']),

  // ── Face ─────────────────────────────────────────────────────────────────
  t('trauma-face-001', 'Forehead laceration repair — layered', 'face', 'layered', FACE,
    'Layered closure of a forehead laceration (frontalis, dermis, fine skin sutures) along the relaxed skin tension lines',
    ['forehead cut', 'forehead laceration', 'forehead wound']),
  t('trauma-face-002', 'Eyebrow laceration repair (no shaving, brow alignment)', 'face', 'layered', FACE,
    'Repair of an eyebrow laceration without shaving the brow; the first suture aligns the brow margins and the hair direction',
    ['eyebrow cut', 'eyebrow laceration', 'brow laceration', 'brow cut']),
  t('trauma-face-003', 'Cheek laceration repair (skin and muscle)', 'face', 'layered', FACE,
    'Layered repair of a cheek laceration after the facial nerve branches and the parotid duct have been checked',
    ['cheek cut', 'cheek laceration', 'face cut', 'facial laceration repair']),
  t('trauma-face-004', 'Cheek laceration — exploration and repair of parotid duct / facial nerve', 'face', 'micro', FACE,
    'Exploration under general anaesthesia with magnification: parotid (Stensen) duct repair over a stent and / or microsurgical repair of a facial nerve branch, within 72 hours',
    ['parotid duct injury', 'stensen duct', 'facial nerve injury', 'facial nerve repair', 'parotid laceration']),
  t('trauma-face-005', 'Chin laceration repair (with mentalis layer)', 'face', 'layered', FACE,
    'Layered repair of a chin laceration with the mentalis approximated; mandibular (symphyseal / condylar) fracture and dental injury excluded',
    ['chin cut', 'chin split', 'chin laceration']),
  t('trauma-face-006', 'Complex facial laceration repair (multiple, stellate or with tissue loss)', 'face', 'complexDay', FACE,
    'Repair of multiple or stellate facial lacerations, or with minor tissue loss: landmark alignment, conservative debridement and local tissue rearrangement',
    ['multiple facial lacerations', 'stellate facial laceration', 'complex facial wound', 'face wound repair']),

  // ── Eyelid ───────────────────────────────────────────────────────────────
  t('trauma-eyelid-001', 'Eyelid laceration repair — skin and orbicularis (lid margin intact)', 'eyelid', 'layered', FACE,
    'Fine repair of a partial-thickness eyelid laceration; the orbital septum is not sutured; globe examined first',
    ['eyelid laceration', 'eyelid cut', 'cut on the eyelid', 'lid laceration', 'eyelid wound']),
  t('trauma-eyelid-002', 'Eyelid laceration repair — full-thickness / lid margin (grey-line alignment)', 'eyelid', 'complexDay', FACE,
    'Layered repair of a full-thickness or lid-margin laceration: tarsal plate, grey line and lash line aligned first, knots kept off the cornea',
    ['lid margin laceration', 'eyelid margin laceration', 'full thickness eyelid laceration', 'tarsal plate']),
  t('trauma-eyelid-003', 'Eyelid laceration with canalicular injury — repair over a stent (oculoplastic / ophthalmology)', 'eyelid', 'micro', FACE,
    'Medial eyelid laceration through the lacrimal canaliculus: microsurgical canalicular repair over a silicone stent, ideally within 24–48 hours, with ophthalmology / oculoplastics',
    ['canalicular laceration', 'tear duct injury', 'lacrimal laceration', 'canaliculus']),

  // ── Nose ─────────────────────────────────────────────────────────────────
  t('trauma-nose-001', 'Nose laceration repair — skin', 'nose', 'layered', FACE,
    'Fine single-layer repair of a nasal skin laceration; septal haematoma and nasal fracture excluded',
    ['nose laceration', 'nose cut', 'nasal laceration']),
  t('trauma-nose-002', 'Nose laceration repair — full-thickness, alar rim or cartilage (lining, cartilage, skin)', 'nose', 'complexDay', FACE,
    'Three-layer repair of a through-and-through nasal or alar laceration: mucosal lining, cartilage framework, then skin with the alar rim aligned first',
    ['alar laceration', 'alar rim', 'nasal cartilage laceration', 'through and through nose']),
  t('trauma-nose-003', 'Nasal septal haematoma drainage', 'nose', 'drainage', FACE,
    'Incision and drainage of a septal haematoma with packing or quilting sutures, to prevent septal necrosis and a saddle nose',
    ['septal haematoma', 'septal hematoma', 'nasal septum haematoma']),

  // ── Lip, mouth and tongue ────────────────────────────────────────────────
  t('trauma-lip-001', 'Lip laceration repair — vermilion border alignment (skin / vermilion)', 'lip_mouth', 'layered', FACE,
    'Repair of a lip laceration crossing the vermilion: the first suture places the white roll exactly, then orbicularis, vermilion and skin',
    ['lip laceration', 'lip cut', 'vermilion', 'vermilion border', 'white roll']),
  t('trauma-lip-002', 'Lip laceration repair — full-thickness, through-and-through (mucosa, orbicularis, skin)', 'lip_mouth', 'complexDay', FACE,
    'Three-layer repair of a through-and-through lip laceration: mucosa, orbicularis oris (to prevent notching), vermilion and skin',
    ['through and through lip', 'full thickness lip laceration', 'split lip']),
  t('trauma-lip-003', 'Oral commissure laceration repair', 'lip_mouth', 'complexDay', FACE,
    'Layered repair of a laceration at the angle of the mouth, restoring the commissure shape and the orbicularis sling',
    ['commissure laceration', 'corner of the mouth', 'angle of mouth laceration']),
  t('trauma-oral-001', 'Intraoral / buccal mucosa / gum laceration repair', 'lip_mouth', 'simple', FACE,
    'Absorbable repair of a gaping intraoral laceration over 1–2 cm; small mucosal wounds heal without sutures',
    ['mouth laceration', 'intraoral laceration', 'buccal laceration', 'gum laceration', 'cut inside the mouth']),
  t('trauma-oral-002', 'Tongue laceration repair', 'lip_mouth', 'layered', FACE,
    'Absorbable full-depth repair of a gaping, bleeding or through-and-through tongue laceration (general anaesthesia for most children)',
    ['tongue laceration', 'tongue cut', 'bitten tongue']),

  // ── Ear ──────────────────────────────────────────────────────────────────
  t('trauma-ear-001', 'Ear (pinna) laceration repair — skin', 'ear', 'layered', FACE,
    'Repair of an ear laceration not involving cartilage, with a bolster dressing to prevent haematoma',
    ['ear laceration', 'ear cut', 'pinna laceration']),
  t('trauma-ear-002', 'Ear (pinna) laceration repair — with cartilage or through-and-through', 'ear', 'complexDay', FACE,
    'Layered repair of an ear laceration through cartilage: perichondrium approximated, skin closed on both sides, bolster dressing',
    ['ear cartilage laceration', 'torn ear', 'through and through ear', 'partial ear avulsion']),
  t('trauma-ear-003', 'Auricular haematoma drainage with bolster dressing', 'ear', 'drainage', FACE,
    'Incision or aspiration of an ear haematoma with a compressive bolster, to prevent a cauliflower ear',
    ['ear haematoma', 'ear hematoma', 'auricular haematoma', 'cauliflower ear']),
  t('trauma-ear-004', 'Torn / split earlobe repair (traumatic)', 'ear', 'layered', FACE,
    'Repair of a traumatic earlobe split (an earring pulled through) with a broken-line closure to avoid a notch',
    ['split earlobe', 'torn earlobe', 'earlobe tear']),

  // ── Neck ─────────────────────────────────────────────────────────────────
  t('trauma-neck-001', 'Neck laceration repair — superficial (platysma intact)', 'neck', 'layered', LAC,
    'Layered repair of a neck laceration that does not breach the platysma',
    ['neck laceration', 'neck cut', 'superficial neck wound']),
  t('trauma-neck-002', 'Neck wound exploration — platysma breached (penetrating neck injury)', 'neck', 'micro', LAC,
    'Penetrating neck wound breaching the platysma: ATLS assessment, CT angiography when stable, exploration in theatre with ENT / vascular surgeons for hard signs',
    ['penetrating neck injury', 'neck stab', 'platysma', 'cut throat', 'neck exploration']),

  // ── Trunk and breast ─────────────────────────────────────────────────────
  t('trauma-trunk-001', 'Trunk laceration repair — simple (up to 5 cm; chest, abdomen or back)', 'trunk', 'simple', LAC,
    'Irrigation and single-layer closure of a superficial trunk laceration up to 5 cm, once penetration beyond the fascia has been excluded',
    ['chest laceration', 'chest cut', 'abdominal laceration', 'abdomen cut', 'back laceration', 'back cut', 'trunk laceration']),
  t('trauma-trunk-002', 'Trunk laceration repair — intermediate / layered (over 5 cm or into fat / fascia)', 'trunk', 'layered', LAC,
    'Layered closure of a trunk laceration over 5 cm or into fat or fascia; a penetrating chest or abdominal injury goes to general / cardiothoracic surgery',
    ['deep chest laceration', 'deep back laceration', 'long trunk laceration']),
  t('trauma-trunk-003', 'Breast laceration repair', 'trunk', 'layered', LAC,
    'Layered repair of a breast laceration preserving the nipple–areola complex and the inframammary fold',
    ['breast laceration', 'breast cut', 'nipple laceration']),

  // ── Arm, forearm and wrist ───────────────────────────────────────────────
  t('trauma-ul-001', 'Arm / forearm laceration repair — simple (up to 5 cm)', 'upper_limb', 'simple', LAC,
    'Irrigation and single-layer closure of an arm or forearm laceration up to 5 cm with tendon, nerve and vessel function intact',
    ['arm laceration', 'arm cut', 'forearm laceration', 'forearm cut', 'elbow laceration']),
  t('trauma-ul-002', 'Arm / forearm laceration repair — intermediate / layered (over 5 cm or into fascia / muscle)', 'upper_limb', 'layered', LAC,
    'Layered repair of an arm or forearm laceration over 5 cm or into fascia or muscle, with muscle belly repair where divided',
    ['deep forearm laceration', 'muscle laceration', 'forearm muscle repair']),
  t('trauma-ul-003', 'Wrist laceration — exploration and repair of tendons, nerves and vessels ("spaghetti wrist")', 'upper_limb', 'wrist', TENDON,
    'Exploration of a volar wrist laceration with repair of the divided flexor tendons, median / ulnar nerves and radial / ulnar arteries',
    ['wrist laceration', 'wrist cut', 'spaghetti wrist', 'volar wrist laceration']),

  // ── Hand, finger, fingertip and nail bed ─────────────────────────────────
  t('trauma-hand-001', 'Hand laceration repair — dorsum or palm (tendons and nerves intact)', 'hand', 'simple', HAND,
    'Exploration, irrigation and closure of a hand laceration with tendon, nerve and vessel function intact',
    ['hand laceration', 'hand cut', 'palm laceration', 'palm cut', 'dorsum of hand laceration']),
  t('trauma-hand-002', 'Finger laceration repair (tendons and nerves intact)', 'hand', 'simple', HAND,
    'Exploration, irrigation and closure of a finger or thumb laceration under digital block with tendon and nerve function intact',
    ['finger laceration', 'finger cut', 'cut finger', 'thumb laceration', 'cut thumb']),
  t('trauma-hand-003', 'Nail bed repair (with nail replacement or splint under the fold)', 'hand', 'layered', HAND,
    'Nail removal, absorbable (6/0) or tissue-glue repair of the nail bed, and the nail or a splint replaced under the nail fold',
    ['nail bed repair', 'nail bed laceration', 'nail bed injury', 'subungual haematoma', 'nail avulsion', 'crushed fingertip']),
  t('trauma-hand-004', 'Fingertip injury — dressings or terminalisation (revision amputation)', 'hand', 'layered', HAND,
    'Allen zone 1–2 tip: dressings and healing by secondary intention; or terminalisation with bone shortening, nail-matrix ablation and tension-free closure',
    ['fingertip injury', 'fingertip amputation', 'terminalisation', 'terminalization', 'revision amputation', 'tip amputation']),
  t('trauma-hand-005', 'Fingertip injury — local flap cover (V-Y advancement, cross-finger, thenar or homodigital flap)', 'hand', 'complexDay', HAND,
    'Allen zone 2–4 tip with exposed bone: V-Y advancement (Atasoy / Kutler), cross-finger, thenar, homodigital or Moberg flap cover',
    ['V-Y flap', 'Atasoy flap', 'Kutler flap', 'cross-finger flap', 'thenar flap', 'homodigital flap', 'Moberg flap', 'fingertip flap']),

  // ── Tendon, nerve and vessel ─────────────────────────────────────────────
  t('trauma-tendon-001', 'Flexor tendon repair — zone I (FDP, including jersey finger)', 'structures', 'tendon', TENDON,
    'Repair or reinsertion of flexor digitorum profundus distal to the FDS insertion (zone I), including the avulsed FDP (jersey finger)',
    ['zone I flexor', 'zone 1 flexor', 'FDP repair', 'jersey finger', 'flexor tendon repair']),
  t('trauma-tendon-002', 'Flexor tendon repair — zone II (fibro-osseous sheath)', 'structures', 'tendon', TENDON,
    'Multistrand core and epitendinous repair of FDP ± FDS within the digital sheath (zone II), pulley venting as needed, early active motion protocol',
    ['zone II flexor', 'zone 2 flexor', "no man's land", 'flexor sheath tendon', 'FDS and FDP repair']),
  t('trauma-tendon-003', 'Flexor tendon repair — zones III–V (palm, carpal tunnel, forearm)', 'structures', 'tendon', TENDON,
    'Repair of flexor tendons in the palm, carpal tunnel or distal forearm (zones III–V), with the associated nerve injuries',
    ['zone III flexor', 'zone 3 flexor', 'zone 4 flexor', 'zone 5 flexor', 'forearm flexor tendon']),
  t('trauma-tendon-004', 'Flexor pollicis longus repair (thumb zones T1–T3)', 'structures', 'tendon', TENDON,
    'Repair of flexor pollicis longus in thumb zones T1–T3, with the oblique pulley preserved',
    ['FPL repair', 'flexor pollicis longus', 'thumb flexor tendon']),
  t('trauma-tendon-005', 'Extensor tendon repair — zones I–IV (finger: mallet, central slip)', 'structures', 'complexDay', TENDON,
    'Open repair of a finger extensor tendon over the DIP, middle phalanx or PIP (zones I–IV), with mallet or PIP extension splintage',
    ['zone I extensor', 'zone 1 extensor', 'open mallet', 'mallet finger repair', 'central slip repair', 'finger extensor tendon']),
  t('trauma-tendon-006', 'Extensor tendon repair — zones V–IX (knuckle, dorsum of hand, wrist, forearm; thumb TIV–TV)', 'structures', 'tendon', TENDON,
    'Repair of extensor tendons over the MCP joint, dorsum of the hand, wrist or forearm (zones V–IX; thumb TIV–TV), including EPL',
    ['extensor tendon repair', 'zone V extensor', 'zone 5 extensor', 'EPL repair', 'dorsal hand tendon']),
  t('trauma-nerve-001', 'Digital nerve repair (microsurgical)', 'structures', 'tendon', NERVE,
    'Microsurgical epineurial repair of a divided digital nerve under magnification; graft or conduit for a gap',
    ['digital nerve repair', 'digital nerve injury', 'finger nerve repair', 'numb finger after a cut']),
  t('trauma-nerve-002', 'Peripheral nerve repair — median, ulnar, radial or other major nerve (primary)', 'structures', 'micro', NERVE,
    'Primary microsurgical repair of a divided major peripheral nerve (median, ulnar, radial, common peroneal, tibial), graft for a gap',
    ['peripheral nerve repair', 'median nerve repair', 'ulnar nerve repair', 'radial nerve repair', 'nerve laceration']),
  t('trauma-vessel-001', 'Vessel repair (arterial or venous repair, or interposition vein graft)', 'structures', 'micro', LAC,
    'Direct repair or reversed interposition vein graft of an injured artery or major vein, with fasciotomy where ischaemia was prolonged',
    ['vessel repair', 'artery repair', 'arterial injury', 'vascular repair', 'vein graft', 'radial artery repair', 'ulnar artery repair']),
  t('trauma-vessel-002', 'Vessel ligation (bleeding vessel, collateral flow adequate)', 'structures', 'ligation', LAC,
    'Exploration and ligation of a bleeding vessel whose territory is supplied by collaterals (e.g. one forearm artery with a normal Allen test)',
    ['vessel ligation', 'ligation of bleeding vessel', 'arterial ligation']),

  // ── Thigh, knee, leg, ankle and foot ─────────────────────────────────────
  t('trauma-ll-001', 'Thigh / knee / leg laceration repair — simple (up to 5 cm)', 'lower_limb', 'simple', LAC,
    'Irrigation and single-layer closure of a thigh, knee or leg laceration up to 5 cm; knee joint breach excluded',
    ['leg laceration', 'leg cut', 'thigh laceration', 'thigh cut', 'knee laceration', 'shin cut']),
  t('trauma-ll-002', 'Thigh / knee / leg laceration repair — intermediate / layered (over 5 cm or into fascia / muscle)', 'lower_limb', 'layered', LAC,
    'Layered repair of a thigh, knee or leg laceration over 5 cm or into fascia or muscle',
    ['deep leg laceration', 'calf laceration', 'deep thigh laceration']),
  t('trauma-ll-003', 'Pretibial laceration / skin flap — debridement, strips or graft', 'lower_limb', 'layered', LAC,
    'Pretibial flap laceration (thin skin, older adults, anticoagulants): evacuate haematoma, trim non-viable flap, lay back with strips (no tension sutures) or graft',
    ['pretibial laceration', 'pretibial flap', 'shin flap laceration']),
  t('trauma-ll-004', 'Ankle / foot laceration repair (dorsum, heel)', 'lower_limb', 'simple', LAC,
    'Irrigation and closure of an ankle, dorsal foot or heel laceration with tendon (Achilles, extensors) and nerve function checked',
    ['ankle laceration', 'foot laceration', 'foot cut', 'heel laceration', 'heel cut']),
  t('trauma-ll-005', 'Sole of foot laceration repair', 'lower_limb', 'layered', LAC,
    'Repair of a plantar laceration after a foreign body has been excluded; weight-bearing protected until healed',
    ['sole laceration', 'sole cut', 'plantar laceration', 'cut on the sole']),
  t('trauma-ll-006', 'Toe laceration / toenail bed repair', 'lower_limb', 'simple', LAC,
    'Closure of a toe laceration or repair of the toenail bed under digital block',
    ['toe laceration', 'toe cut', 'toenail bed', 'toenail injury']),

  // ── Perineum and genitalia ───────────────────────────────────────────────
  t('trauma-perineum-001', 'Perineal laceration repair (non-obstetric)', 'perineum', 'layered', LAC,
    'Layered repair of a non-obstetric perineal laceration after the anal sphincter, rectum and urethra have been checked',
    ['perineal laceration', 'perineum laceration', 'straddle injury']),
  t('trauma-genital-001', 'Scrotal laceration repair (testis intact)', 'perineum', 'layered', LAC,
    'Layered absorbable repair of a scrotal laceration with the testes and tunica examined; urology if the tunica albuginea is breached',
    ['scrotal laceration', 'scrotum cut', 'scrotal wound']),
  t('trauma-genital-002', 'Penile skin laceration / degloving repair (corpora and urethra intact)', 'perineum', 'complexDay', LAC,
    'Repair of a penile skin laceration or skin degloving with the corpora and urethra intact; urology for blood at the meatus or a corporal breach',
    ['penile laceration', 'penile skin laceration', 'penile degloving', 'zipper injury']),
  t('trauma-genital-003', 'Vulval laceration repair (non-obstetric)', 'perineum', 'complexDay', LAC,
    'Layered absorbable repair of a non-obstetric vulval laceration, usually under general anaesthesia, with the vagina, urethra and anus examined',
    ['vulval laceration', 'vulva laceration', 'labial laceration']),

  // ── Any site ─────────────────────────────────────────────────────────────
  t('trauma-any-001', 'Traumatic wound debridement and washout (theatre)', 'any_site', 'debridement', DEB,
    'Formal debridement to viable tissue and high-volume irrigation of a contaminated, crushed or late traumatic wound, left open or closed by the findings',
    ['traumatic wound debridement', 'wound toilet', 'wound debridement', 'washout', 'wound wash out']),
  t('trauma-any-002', 'Delayed primary closure of a traumatic wound', 'any_site', 'layered', DEB,
    'Closure at 3–5 days of a wound left open after debridement, once it is clean',
    ['delayed primary closure', 'DPC', 'secondary closure of wound']),
  t('trauma-any-003', 'Degloving injury — debridement, defatting and replacement as a graft, or NPWT and grafting', 'any_site', 'degloving', DEB,
    'Debridement of a degloving / avulsion injury; the avulsed skin defatted and replaced as a full-thickness graft, or NPWT and split-skin grafting',
    ['degloving injury', 'degloving', 'avulsion injury', 'avulsed skin flap', 'Morel-Lavallee']),
  t('trauma-any-004', 'Bite wound management (dog, other animal or human) — irrigation, debridement and closure or open dressing', 'any_site', 'layered', BITE,
    'Irrigation, debridement and a closure decision for a bite (primary closure for low-risk facial and limb dog bites; open or delayed for hand, human and late bites), with rabies / blood-borne-virus assessment',
    ['bite wound', 'dog bite', 'animal bite', 'human bite', 'cat bite', 'monkey bite']),
  t('trauma-any-005', 'Fight bite (clenched-fist injury) — exploration and washout of the MCP joint', 'any_site', 'debridement', BITE,
    'Exploration in theatre of a wound over the knuckle from a punch to the teeth: joint and extensor tendon inspected, washed out and left open, IV antibiotics',
    ['fight bite', 'clenched fist injury', 'punch injury to the knuckle', 'knuckle bite']),
  t('trauma-any-006', 'Soft-tissue foreign body removal (glass, wood, metal, thorn)', 'any_site', 'drainage', LAC,
    'Localisation (X-ray for glass and metal, ultrasound for wood and plastic) and removal of a soft-tissue foreign body',
    ['foreign body removal', 'glass in the wound', 'retained foreign body', 'splinter', 'thorn', 'needle in the hand']),
  t('trauma-any-007', 'Complex multilayer laceration repair (over 5 cm, multiple layers, debridement or undermining)', 'any_site', 'complexDay', LAC,
    'Repair of an extensive laceration needing debridement of ragged edges, undermining, multiple layers or local tissue rearrangement',
    ['complex laceration', 'multilayer repair', 'complex wound closure', 'extensive laceration']),
  t('trauma-any-008', 'Aesthetic-standard repair of a laceration in a visible or hair-bearing area', 'any_site', 'layered', LAC,
    'Fine layered repair of a laceration in a visible or hair-bearing area: eversion, fine sutures, hair direction preserved, early suture removal',
    ['cosmetic laceration repair', 'plastic surgery stitches', 'fine stitching', 'hair-bearing laceration', 'visible area laceration']),
  t('trauma-any-009', 'Wound exploration and repair under general anaesthesia (child)', 'any_site', 'complexDay', LAC,
    'Exploration and repair of a laceration in a child who cannot co-operate with local anaesthetic, or with a suspected deep-structure injury',
    ['repair under general anaesthesia', 'exploration under anaesthesia', 'child laceration under GA', 'EUA wound']),
];

export const TRAUMA_REGION_LABEL: Record<string, string> = Object.fromEntries(TRAUMA_REGIONS.map(r => [r.id, r.label]));

/** Catalogue ids for a procedure-review module (its catalog.feeIds). */
export const traumaFeeIdsFor = (moduleId: TraumaReviewModule): string[] =>
  TRAUMA_REPAIR_PROCEDURES.filter(p => p.reviewModuleId === moduleId).map(p => p.id);

export const traumaProcedureById = (id: string): SurgicalProcedure | undefined => TRAUMA_REPAIR_PROCEDURES.find(p => p.id === id);
