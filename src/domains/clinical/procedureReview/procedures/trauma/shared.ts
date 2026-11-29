/**
 * The trauma and wound repair module family: what every laceration / acute
 * wound repair shares, written ONCE and namespaced per module.
 *
 *   - The injury, carried forward: region, mechanism, time since injury,
 *     contamination, length, depth, structures involved, foreign body.
 *   - The repair as done (post-op) and the healed result (follow-up).
 *   - The rules: wound toilet; the closure decision (primary vs delayed by
 *     bite, contamination and time; faces close primarily); antibiotics only
 *     for bites, contamination, late wounds and bone / joint involvement;
 *     the bite exposure line; foreign-body imaging; the structure repairs
 *     (tendon / nerve / vessel / joint / open fracture) handed to their own
 *     modules; suture removal by region (face 5 days, scalp 7–10, neck 7,
 *     trunk and limbs 10–14, hands and joints 10–14, sole 14); dressing;
 *     scar management at follow-up.
 *   - The consent: the generic laceration-repair risks; each module adds its
 *     own risks, and region-specific risks as RiskModifiers, so a patient with
 *     a lip wound reads the lip risks and not the eyelid ones.
 *
 * Tetanus is the core's (includeCore pre_op: ['tetanus']), never asked here.
 */
import type { EncounterField, EncounterSection, FieldOption } from '../../../data/encounterModel';
import type {
  ConsentRisk, ConsentSpec, PlanContext, PlanContribution, PlanRule, ProcedureModule, ReviewHandoff, RiskModifier,
} from '../../types';
import { chosen, hasAny, isOneOf, numOf } from '../../core/answers';
import { G, L, P, biteExposureLine, merge } from '../../ruleKit';
import { traumaFeeIdsFor, type TraumaReviewModule } from '../../../../../data/traumaRepairProcedures';

/** A region the module repairs, with its usual suture-removal day (null: absorbable, no removal). */
export interface RegionOption {
  value: string;
  label: string;
  sutureDay: number | null;
  /** The closure technique for this region, as a plan line. */
  technique?: string;
  /** Bites here are left open or loosely closed (the hand, the foot). */
  delayBites?: boolean;
  /** Wounds here close primarily even when bitten or late (the face). */
  closesPrimarily?: boolean;
}

export interface TraumaModuleSpec {
  id: TraumaReviewModule;
  name: string;
  summary: string;
  problemLabel: string;
  regions: RegionOption[];
  /** Structures involved, besides the shared tendon / nerve / vessel / bone / joint. */
  structures: FieldOption[];
  /** Module-specific pre-operative assessment fields (ids already namespaced). */
  assessFields: EncounterField[];
  repairFields?: EncounterField[];
  outcomeFields?: EncounterField[];
  /** Extra post-op problems (complication options) beyond the shared ones. */
  complications?: FieldOption[];
  basis: string[];
  catalog: Omit<ProcedureModule['catalog'], 'feeIds'>;
  preOp?: PlanRule;
  postOp?: PlanRule;
  followUp?: PlanRule;
  consent: Pick<ConsentSpec, 'procedureName' | 'additionalProcedures' | 'counsellingTopics'> & {
    benefits?: string[];
    risks: ConsentRisk[];
    alternatives?: string[];
    modifiers?: RiskModifier[];
    riskOfNotTreating?: string;
  };
  visits: ProcedureModule['followUp'];
  handoffs?: ReviewHandoff[];
  /** Closure defaults to primary even for bites and late wounds (the face). */
  faceRules?: boolean;
  /** Hand / tendon rehabilitation applies. */
  hand?: boolean;
  /** Every wound in this module is a bite (the bite module), whatever the mechanism field says. */
  allBites?: boolean;
  /** Extra fee ids (existing catalogue entries) the module also covers. */
  extraFeeIds?: string[];
}

export const ns = (id: string) => (field: string) => `${id}.${field}`;

// ── Shared fields ───────────────────────────────────────────────────────────

const MECHANISM_OPTIONS: FieldOption[] = [
  { value: 'sharp', label: 'Sharp (knife, glass, machete, metal edge)' },
  { value: 'blunt', label: 'Blunt / tear (fall, road traffic crash, blow)' },
  { value: 'crush', label: 'Crush', flag: 'amber', flagReason: 'Crush: more devitalised tissue, swelling and infection; debride and avoid closure under tension.' },
  { value: 'dog_bite', label: 'Dog bite', flag: 'red', flagReason: 'Dog bite: irrigation, debridement, antibiotics and a rabies risk assessment today (WHO 2018).' },
  { value: 'animal_bite', label: 'Other animal bite (cat, monkey, bat, other)', flag: 'red', flagReason: 'Animal bite: irrigation, antibiotics and a rabies risk assessment today (WHO 2018).' },
  { value: 'human_bite', label: 'Human bite / clenched-fist (punch to the teeth)', flag: 'red', flagReason: 'Human bite: high infection risk (Eikenella, anaerobes) — washout, antibiotics, leave open (except the face); blood-borne-virus assessment.' },
  { value: 'avulsion', label: 'Avulsion / degloving', flag: 'amber', flagReason: 'Avulsion or degloving: the skin may look viable and die later — assess perfusion, debride and plan cover.' },
  { value: 'gunshot', label: 'Gunshot / blast', flag: 'amber', flagReason: 'Gunshot or blast: contamination and tissue loss beyond the visible wound — formal debridement in theatre, delayed closure.' },
];
const HOURS_OPTIONS: FieldOption[] = [
  { value: 'under_6', label: 'Under 6 hours' },
  { value: '6_24', label: '6–24 hours' },
  { value: '24_72', label: '24–72 hours', flag: 'amber', flagReason: 'Late wound: infection is likelier; close the face primarily, elsewhere consider delayed closure.' },
  { value: 'over_72', label: 'Over 72 hours', flag: 'amber', flagReason: 'Over 72 hours: debride and leave for delayed closure or healing by secondary intention (except clean facial wounds).' },
];
const CONTAMINATION_OPTIONS: FieldOption[] = [
  { value: 'clean', label: 'Clean' },
  { value: 'soil', label: 'Soil / farm / manure / rusty metal', flag: 'amber', flagReason: 'Soil or manure: tetanus-prone; irrigate and debride thoroughly; antibiotics.' },
  { value: 'water', label: 'Sewage, river or stagnant water', flag: 'amber', flagReason: 'Water-borne contamination (Aeromonas, Gram-negatives): thorough washout; antibiotics.' },
  { value: 'heavy', label: 'Heavy contamination / devitalised tissue', flag: 'amber', flagReason: 'Heavy contamination: formal debridement in theatre; delayed closure.' },
];
const DEPTH_OPTIONS: FieldOption[] = [
  { value: 'skin', label: 'Skin only' },
  { value: 'fat', label: 'Into fat' },
  { value: 'fascia_muscle', label: 'Through fascia / into muscle' },
  { value: 'through', label: 'Full-thickness / through-and-through' },
  { value: 'tissue_loss', label: 'Tissue loss (cannot be closed directly)', flag: 'amber', flagReason: 'Tissue loss: closure needs a graft, a flap or healing by secondary intention.' },
];
const SHARED_STRUCTURES: FieldOption[] = [
  { value: 'tendon', label: 'Tendon (weak or absent movement beyond the wound)', flag: 'amber', flagReason: 'Tendon injury: repair in theatre within days (BSSH).' },
  { value: 'nerve', label: 'Nerve (numbness or weakness beyond the wound)', flag: 'amber', flagReason: 'Nerve injury: microsurgical repair, ideally primary (within days).' },
  { value: 'vessel', label: 'Vessel (pulsatile bleeding, expanding haematoma, absent pulse, pale part)', flag: 'red', flagReason: 'Vascular injury: direct pressure, urgent exploration and repair or ligation.' },
  { value: 'bone', label: 'Bone exposed / open fracture', flag: 'red', flagReason: 'Open fracture: IV antibiotics within 1 hour; orthoplastic debridement (BOAST 4).' },
  { value: 'joint', label: 'Joint capsule breached', flag: 'red', flagReason: 'Open joint: washout in theatre and IV antibiotics.' },
];
const FB_OPTIONS: FieldOption[] = [
  { value: 'no', label: 'No' },
  { value: 'suspected', label: 'Suspected (glass, wood, thorn, metal)', flag: 'amber', flagReason: 'Possible retained foreign body: X-ray (glass and metal show), ultrasound for wood and plastic.' },
  { value: 'seen', label: 'Seen or felt' },
];

/** The injury section, recorded once and carried forward. */
export function injurySection(spec: Pick<TraumaModuleSpec, 'id' | 'regions' | 'structures'>): EncounterSection {
  const f = ns(spec.id);
  return {
    id: f('injury'),
    title: 'The wound',
    intent: 'Recorded once and carried forward: region and structures decide the repair, the consent risks and when the stitches come out.',
    fields: [
      { id: f('region'), label: 'Region', kind: 'select', important: true, options: spec.regions.map(r => ({ value: r.value, label: r.label })) },
      { id: f('mechanism'), label: 'Mechanism', kind: 'select', important: true, options: MECHANISM_OPTIONS },
      { id: f('hours'), label: 'Time since injury', kind: 'select', important: true, options: HOURS_OPTIONS },
      { id: f('contamination'), label: 'Contamination', kind: 'select', options: CONTAMINATION_OPTIONS },
      { id: f('length'), label: 'Length', kind: 'number', unit: 'cm', min: 0, max: 100, help: 'Simple repair: up to 5 cm, single layer. Over 5 cm or more than one layer: intermediate / layered.' },
      { id: f('depth'), label: 'Depth', kind: 'select', important: true, options: DEPTH_OPTIONS },
      { id: f('structures'), label: 'Structures involved', kind: 'multiselect', important: true,
        options: [{ value: 'none', label: 'None — skin and fat only' }, ...SHARED_STRUCTURES, ...spec.structures] },
      { id: f('foreign_body'), label: 'Foreign body', kind: 'select', options: FB_OPTIONS },
      { id: f('keloid'), label: 'Keloid or hypertrophic scars before', kind: 'select',
        options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes', flag: 'amber', flagReason: 'Keloid-prone: tension-free closure, early silicone, consider early intralesional steroid.' }, { value: 'unknown', label: 'Not known' }] },
    ],
  };
}

const SHARED_COMPLICATIONS: FieldOption[] = [
  { value: 'none', label: 'None' },
  { value: 'infection', label: 'Wound infection (spreading redness, pus)', flag: 'red', flagReason: 'Wound infection: open the wound to drain, swab, antibiotics; washout in theatre if deep.' },
  { value: 'dehiscence', label: 'Wound edges separating', flag: 'amber', flagReason: 'Dehiscence: look for infection and tension; dress and heal by secondary intention or resuture once clean.' },
  { value: 'haematoma', label: 'Haematoma', flag: 'amber', flagReason: 'Haematoma: evacuate if tense or under a flap / cartilage.' },
  { value: 'edge_necrosis', label: 'Dark wound edge / flap tip', flag: 'amber', flagReason: 'Edge or flap necrosis: release tight sutures; debride once demarcated.' },
  { value: 'new_deficit', label: 'New numbness or weakness', flag: 'amber', flagReason: 'New deficit after repair: re-examine; explore for a missed or entrapped nerve or tendon.' },
];

export function repairSection(spec: Pick<TraumaModuleSpec, 'id' | 'repairFields' | 'complications'>): EncounterSection {
  const f = ns(spec.id);
  return {
    id: f('repair'),
    title: 'The repair as done',
    fields: [
      { id: f('closure'), label: 'Closure', kind: 'select', important: true,
        options: [
          { value: 'primary', label: 'Primary closure' },
          { value: 'delayed', label: 'Left open for delayed primary closure' },
          { value: 'secondary', label: 'Healing by secondary intention' },
          { value: 'graft', label: 'Skin graft' },
          { value: 'flap', label: 'Local flap' },
        ] },
      { id: f('method'), label: 'Closure method', kind: 'multiselect',
        options: [
          { value: 'nonabsorbable', label: 'Non-absorbable sutures' },
          { value: 'absorbable', label: 'Absorbable sutures' },
          { value: 'staples', label: 'Staples' },
          { value: 'adhesive', label: 'Tissue adhesive (glue)' },
          { value: 'strips', label: 'Adhesive strips' },
        ] },
      { id: f('layers'), label: 'Layers closed', kind: 'select',
        options: [{ value: 'single', label: 'Single layer' }, { value: 'layered', label: 'Layered (deep and skin)' }, { value: 'three', label: 'Three layers (lining, framework, skin)' }] },
      ...(spec.repairFields ?? []),
      { id: f('complication'), label: 'Problems since the repair', kind: 'multiselect', important: true,
        options: [...SHARED_COMPLICATIONS, ...(spec.complications ?? [])] },
    ],
  };
}

export function outcomeSection(spec: Pick<TraumaModuleSpec, 'id' | 'outcomeFields'>): EncounterSection {
  const f = ns(spec.id);
  return {
    id: f('outcome'),
    title: 'Healing and scar',
    fields: [
      { id: f('healing'), label: 'Wound', kind: 'select', important: true,
        options: [
          { value: 'healed', label: 'Healed' },
          { value: 'healing', label: 'Healing' },
          { value: 'infected', label: 'Infected', flag: 'red', flagReason: 'Infected wound: drain, swab and treat; look for a retained foreign body.' },
          { value: 'open', label: 'Open / dehisced', flag: 'amber', flagReason: 'Wound open: dress, find the cause (infection, tension, foreign body), consider resuture or graft.' },
        ] },
      { id: f('sutures'), label: 'Sutures', kind: 'select',
        options: [{ value: 'removed', label: 'Removed' }, { value: 'still_in', label: 'Still in' }, { value: 'absorbable', label: 'Absorbable / glue — nothing to remove' }] },
      { id: f('scar'), label: 'Scar', kind: 'select',
        options: [
          { value: 'flat', label: 'Flat, fading' },
          { value: 'hypertrophic', label: 'Red, raised, within the wound (hypertrophic)' },
          { value: 'keloid', label: 'Growing beyond the wound (keloid)', flag: 'amber', flagReason: 'Keloid: intralesional triamcinolone, silicone and pressure; Keloid management review.' },
          { value: 'widened', label: 'Widened / stretched' },
          { value: 'tethered', label: 'Tethered / contracted across a crease or joint', flag: 'amber', flagReason: 'Contracting scar across a crease or joint: splint, massage, consider Z-plasty after maturation.' },
        ] },
      ...(spec.outcomeFields ?? []),
      { id: f('weeks'), label: 'Weeks since the repair', kind: 'number', min: 0, max: 260 },
    ],
  };
}

// ── Reading the answers ─────────────────────────────────────────────────────

export interface Wound {
  region: RegionOption | undefined;
  bite: boolean; human: boolean; animal: boolean;
  contaminated: boolean; heavy: boolean; late: boolean; veryLate: boolean;
  structures: string[];
  length: number | null;
  depth: string | undefined;
}

export function readWound(spec: Pick<TraumaModuleSpec, 'id' | 'regions' | 'allBites'>, ctx: PlanContext): Wound {
  const f = ns(spec.id), a = ctx.answers;
  const regionValue = a[f('region')];
  const human = isOneOf(a, f('mechanism'), 'human_bite') || (!!spec.allBites && isOneOf(a, f('animal'), 'human'));
  const animal = isOneOf(a, f('mechanism'), 'dog_bite', 'animal_bite') || (!!spec.allBites && !human);
  return {
    region: spec.regions.find(r => r.value === regionValue),
    bite: human || animal, human, animal,
    contaminated: isOneOf(a, f('contamination'), 'soil', 'water', 'heavy') || isOneOf(a, f('mechanism'), 'gunshot'),
    heavy: isOneOf(a, f('contamination'), 'heavy') || isOneOf(a, f('mechanism'), 'gunshot', 'avulsion'),
    late: isOneOf(a, f('hours'), '24_72', 'over_72'),
    veryLate: isOneOf(a, f('hours'), 'over_72'),
    structures: chosen(a, f('structures')),
    length: numOf(a, f('length')),
    depth: typeof a[f('depth')] === 'string' ? String(a[f('depth')]) : undefined,
  };
}

/** "Day 5" / "Day 10–14": the usual removal window for a region. */
export function sutureWindow(day: number): string {
  return day >= 10 && day < 14 ? `Day ${day}–14` : day === 7 ? 'Day 7–10' : `Day ${day}`;
}

const SUTURE_RULE = 'Suture removal by region: face 5 days, scalp 7–10, neck 7, trunk and limbs 10–14, hands and over joints 10–14, sole 14 (Hollander & Singer 1999; BSSH)';

// ── Rules ───────────────────────────────────────────────────────────────────

function goals(spec: TraumaModuleSpec): PlanRule {
  return ctx => {
    const w = readWound(spec, ctx);
    return { problem: { goals: [
      L(`A healed ${w.region ? w.region.label.toLowerCase() : 'wound'} with no infection and the best possible scar`, 'Purpose of laceration repair (Hollander & Singer 1999)'),
      L('Every injured deep structure found and repaired, so function is kept', 'A missed tendon, nerve or vessel injury is the commonest avoidable harm after a laceration'),
    ] } };
  };
}

/** Pre-operative: the shared decisions. */
function preOpShared(spec: TraumaModuleSpec): PlanRule {
  return ctx => {
    if (ctx.phase !== 'pre_op') return null;
    const f = ns(spec.id), a = ctx.answers;
    const w = readWound(spec, ctx);
    const parts: (PlanContribution | null | false)[] = [];
    const child = ctx.patient.ageYears != null && ctx.patient.ageYears < 12;

    parts.push({ problem: { treatment: [L(
      'Explore under good light, adequate anaesthesia and a bloodless field; irrigate copiously (saline or drinkable tap water); remove foreign material; debride only devitalised tissue',
      'Wound toilet prevents infection and finds deep injuries (Hollander & Singer 1999)')] } });

    // The closure decision.
    const primaryRegion = !!spec.faceRules || !!w.region?.closesPrimarily;
    const delay = !primaryRegion && (w.human || (w.bite && (spec.hand || !!w.region?.delayBites || w.late)) || w.heavy || w.veryLate);
    if (isOneOf(a, f('depth'), 'tissue_loss')) {
      parts.push({ problem: { treatment: [L('Tissue loss: cover with a skin graft or local flap once clean, or allow healing by secondary intention where small and not over a joint or a functional structure',
        'Wound cannot be closed directly')] } });
    } else if (delay) {
      parts.push({ problem: { treatment: [L('Do not close now: leave open (or loosely approximate) after washout, dress and elevate; review at 48–72 hours for delayed primary closure, or heal by secondary intention',
        w.human ? 'Human bite' : w.bite ? 'Bite to the hand or a late bite' : w.veryLate ? 'Over 72 hours since injury' : 'Heavy contamination / devitalised tissue', 'urgent')] } });
    } else {
      parts.push({ problem: { treatment: [L(w.region?.technique ?? 'Primary closure: sutures, staples, tissue adhesive or strips by site and tension; deep dermal sutures where there is tension',
        `${w.region ? w.region.label : 'Region not recorded'}${primaryRegion && (w.bite || w.late) ? ' — facial wounds close primarily, even when bitten or late, given the blood supply' : ''}`)] } });
    }

    // Anaesthesia.
    if (child) {
      parts.push({ general: [G('Anaesthesia and theatre', L('A child who cannot keep still for local anaesthetic, or a deep or facial-landmark wound: repair under general anaesthesia (or sedation by a trained team); topical anaesthetic gel before any needle', `Age ${ctx.patient.ageYears} years`))] });
    } else {
      parts.push({ general: [G('Anaesthesia and theatre', L(
        spec.hand ? 'Digital or wrist block, or wide-awake local anaesthesia with adrenaline (WALANT); lidocaine with adrenaline up to 7 mg/kg (plain 3 mg/kg)'
          : 'Local infiltration or a regional block (supraorbital, infraorbital, mental, digital); lidocaine with adrenaline up to 7 mg/kg (plain 3 mg/kg)',
        'Local anaesthetic dose limits (BNF); adrenaline is safe in digits, nose and ears in healthy patients (Lalonde 2007)'))] });
    }

    // Antibiotics: bites, contamination, late wounds, bone or joint.
    const deep = w.structures.includes('bone') || w.structures.includes('joint');
    if (w.bite || w.contaminated || w.late || deep) {
      parts.push({ general: [G('Antibiotic prophylaxis and infection', L(
        deep ? 'IV antibiotics now (co-amoxiclav, or cefuroxime / clindamycin in penicillin allergy) — within 1 hour for an open fracture; washout in theatre'
          : `Co-amoxiclav (or the local alternative in penicillin allergy): ${w.bite ? '3 days as prophylaxis for a bite; 5 days if already infected' : '3 days for a contaminated or late wound'}`,
        deep ? 'Open fracture or open joint (BOAST 4)' : w.bite ? 'Bite: polymicrobial including anaerobes, Pasteurella, Eikenella (IDSA 2014; NICE NG184)' : 'Contaminated or late wound', deep ? 'urgent' : undefined))] });
    } else {
      parts.push({ general: [G('Antibiotic prophylaxis and infection', L('No antibiotics for a clean, early, well-irrigated wound',
        'Prophylaxis does not reduce infection in clean lacerations (Cochrane; Hollander & Singer 1999)'))] });
    }
    if (w.bite) parts.push({ problem: { treatment: [biteExposureLine(w.human ? 'Human bite' : 'Animal bite')] } });

    // Foreign body.
    if (isOneOf(a, f('foreign_body'), 'suspected', 'seen') || isOneOf(a, f('mechanism'), 'gunshot')) {
      parts.push({ problem: { investigations: [L('X-ray of the area (glass and metal show); ultrasound for wood, thorn or plastic', 'Possible retained foreign body')] } });
    }

    // Structures: each to its repair.
    if (w.structures.includes('vessel')) parts.push({ problem: { treatment: [L('Bleeding control by direct pressure (tourniquet for a limb if needed); urgent exploration: repair (or vein graft) a vessel whose territory depends on it, ligate one with good collateral flow',
      'Vascular injury', 'urgent')] } });
    if (w.structures.includes('tendon')) parts.push({ problem: { treatment: [L('Tendon repair in theatre within days (Tendon repair review); splint in the safe position meanwhile', 'Tendon injury (BSSH)')] } });
    if (w.structures.includes('nerve')) parts.push({ problem: { treatment: [L('Primary microsurgical nerve repair under magnification (Nerve repair review); document sensation and power before anaesthesia', 'Nerve injury')] } });
    if (w.structures.includes('bone')) parts.push({ problem: { referrals: [L('Orthoplastic care: debridement by senior orthopaedic and plastic surgeons, stabilisation and soft-tissue cover within 72 hours', 'Open fracture (BOAST 4)', 'urgent')] } });
    if (w.structures.includes('joint')) parts.push({ problem: { treatment: [L('Joint exploration and washout in theatre', 'Joint capsule breached', 'urgent')] } });

    // Keloid.
    if (isOneOf(a, f('keloid'), 'yes')) parts.push({ problem: { treatment: [L('Keloid-prone: tension-free layered closure; silicone from suture removal; consider intralesional triamcinolone early if the scar thickens', 'Keloid history')] } });

    // Suture removal and dressing.
    const day = w.region?.sutureDay;
    parts.push({
      general: [G('Wound care and dressings', L(
        primaryRegion
          ? 'Keep clean; thin layer of petroleum jelly (or the ointment given) twice a day; gentle washing from 24–48 hours; no soaking'
          : 'Non-adherent dressing; keep clean and dry for 48 hours, then gentle washing; elevate the injured part',
        'Moist wound healing and protection of the repair'))],
      counselling: [P('Stitches', day == null
        ? 'The stitches used dissolve by themselves; nothing needs removing.'
        : `The stitches come out at about day ${day}${day >= 10 ? ' to 14' : ''}; leaving them longer marks the skin, removing them too early lets the wound open.`,
      `${w.region ? w.region.label : 'Region not recorded'}. ${SUTURE_RULE}`),
      P('The scar', 'Every repaired cut leaves a scar. It is red at first and fades over 12–18 months; sun protection and massage once healed help it settle.', 'Scar maturation')],
      followUp: day == null ? [] : [{ when: sutureWindow(day), purpose: `Suture removal and wound check (${w.region!.label.toLowerCase()})`, why: SUTURE_RULE }],
    });
    return merge(...parts);
  };
}

function postOpShared(spec: TraumaModuleSpec): PlanRule {
  return ctx => {
    if (ctx.phase !== 'post_op') return null;
    const f = ns(spec.id), a = ctx.answers;
    const comp = chosen(a, f('complication'));
    const w = readWound(spec, ctx);
    return merge(
      comp.includes('infection') && { problem: { treatment: [L('Remove sutures over the infected part to drain; swab; co-amoxiclav (or the local alternative); washout in theatre if deep or near a joint or tendon sheath', 'Wound infection after repair', 'urgent')] } },
      comp.includes('dehiscence') && { problem: { treatment: [L('Wound opening: treat any infection; dress and let it heal by secondary intention, or resuture once clean', 'Dehiscence')] } },
      comp.includes('haematoma') && { problem: { treatment: [L('Evacuate the haematoma (and control the bleeding point) if tense, expanding or under a flap or cartilage', 'Haematoma')] } },
      comp.includes('edge_necrosis') && { problem: { treatment: [L('Release tight sutures; keep moist; debride once demarcated and cover if needed', 'Wound edge necrosis')] } },
      comp.includes('new_deficit') && { problem: { treatment: [L('Re-examine sensation and tendon function; early exploration for a missed or entrapped structure', 'New deficit after repair', 'urgent')] } },
      isOneOf(a, f('closure'), 'delayed') && { problem: { treatment: [L('Delayed primary closure at 3–5 days once the wound is clean (no pus, no spreading redness)', 'Wound left open')] } },
      w.region?.sutureDay != null && !isOneOf(a, f('closure'), 'delayed', 'secondary') && { general: [G('Wound care and dressings', L(`Suture removal at ${sutureWindow(w.region.sutureDay).toLowerCase()} (${w.region.label.toLowerCase()})`, SUTURE_RULE))] },
      { dischargeCriteria: [
        'Wound dressed; patient (or carer) knows how to keep it clean',
        'Suture-removal date given, and where to have it done',
        'Antibiotic, tetanus and (after a bite) rabies plans understood',
        'Knows the signs of infection and who to call',
      ] },
    );
  };
}

function followUpShared(spec: TraumaModuleSpec): PlanRule {
  return ctx => {
    if (ctx.phase !== 'follow_up') return null;
    const f = ns(spec.id), a = ctx.answers;
    const weeks = numOf(a, f('weeks'));
    return merge(
      isOneOf(a, f('healing'), 'infected') && { problem: { treatment: [L('Open and drain, swab, antibiotics; X-ray / ultrasound for a retained foreign body if the infection persists', 'Infected wound at follow-up', 'urgent')] } },
      isOneOf(a, f('healing'), 'open') && { problem: { treatment: [L('Dressings to heal by secondary intention; resuture or graft once clean if large', 'Wound open at follow-up')] } },
      isOneOf(a, f('sutures'), 'still_in') && { problem: { treatment: [L('Remove the sutures today if the wound is healed', 'Sutures still in')] } },
      isOneOf(a, f('scar'), 'hypertrophic') && { problem: { treatment: [L('Silicone gel or sheet for at least 2–3 months, massage and sun protection; intralesional triamcinolone if it stays thick after 3 months', 'Hypertrophic scar (International Clinical Recommendations on Scar Management 2014)')] } },
      isOneOf(a, f('scar'), 'keloid') && { problem: { treatment: [L('Keloid: intralesional triamcinolone every 4–6 weeks with silicone and pressure (Keloid management review)', 'Keloid after laceration')] } },
      isOneOf(a, f('scar'), 'widened', 'tethered') && { problem: { treatment: [L('Massage and silicone; consider scar revision (with Z-plasty for a contracting line) only after the scar has matured — usually 12 months', `Scar ${String(a[f('scar')])}`)] } },
      weeks != null && weeks < 52 && { counselling: [P('Scar revision', 'A scar keeps improving for 12–18 months; any revision is decided after that.', `${weeks} weeks since the repair`)] },
      isOneOf(a, f('healing'), 'healed') && { problem: { treatment: [L('Healed: sun protection for 6–12 months; discharge with a scar review if needed', 'Wound healed')] } },
    );
  };
}

// ── Consent ─────────────────────────────────────────────────────────────────

export const GENERIC_RISKS: ConsentRisk[] = [
  { name: 'Wound infection', description: 'Redness, swelling, pain or pus in the wound, treated with antibiotics and sometimes by opening the wound', frequency: '1-5%' },
  { name: 'Scar', description: 'Every repaired cut leaves a permanent scar; it is red at first and fades over 12–18 months' },
  { name: 'Thick or raised scar (hypertrophic scar or keloid)', description: 'The scar can become thick, raised or itchy, more often in darker skin and in people who have had keloids' },
  { name: 'Wound opening', description: 'The wound can open, especially if it becomes infected or is under tension' },
  { name: 'Bleeding or a blood collection (haematoma)', description: 'Bleeding after the repair may need pressure or drainage' },
  { name: 'Numbness around the scar', description: 'Small skin nerves are cut by the injury; numbness near the scar usually improves over months' },
  { name: 'Hidden injury or retained material', description: 'A small piece of glass, wood or dirt, or an injury underneath, can be missed and need a second procedure' },
];

const GENERIC_MODIFIERS = (spec: Pick<TraumaModuleSpec, 'id' | 'regions' | 'allBites'>): RiskModifier[] => {
  const f = ns(spec.id);
  return [
    { id: `${spec.id}_bite`, when: c => !spec.allBites && isOneOf(c.answers, f('mechanism'), 'dog_bite', 'animal_bite', 'human_bite'),
      text: 'Because this is a bite, infection is more likely; the wound may be left open for a few days before closing, and you need antibiotics and a rabies or blood-test assessment.', why: 'Bite wound' },
    { id: `${spec.id}_dirty`, when: c => isOneOf(c.answers, f('contamination'), 'soil', 'water', 'heavy') || isOneOf(c.answers, f('hours'), '24_72', 'over_72'),
      text: 'Because the wound is dirty or some time has passed since the injury, infection is more likely and the wound may need to be closed later.', why: 'Contaminated or late wound' },
    { id: `${spec.id}_keloid`, when: c => isOneOf(c.answers, f('keloid'), 'yes'),
      text: 'Because you have formed keloids before, a thick scar is more likely; we may add steroid injections or silicone early.', why: 'Keloid history' },
    { id: `${spec.id}_crush`, when: c => isOneOf(c.answers, f('mechanism'), 'crush', 'avulsion', 'gunshot'),
      text: 'Because the skin was crushed or torn, parts of it may not survive and the scar is likely to be wider; a second operation may be needed.', why: 'Crush / avulsion / blast mechanism' },
    { id: `${spec.id}_child_ga`, when: c => c.patient.ageYears != null && c.patient.ageYears < 12,
      text: 'For a child, the repair may be done under a general anaesthetic (asleep) so it can be done carefully and without distress.', why: 'Child' },
  ];
};

/** A region-specific risk, shown only when the wound is in one of these regions. */
export const regionRisk = (moduleId: string, id: string, regions: string[], text: string, why: string): RiskModifier => ({
  id: `${moduleId}_${id}`, when: c => hasAny(c.answers, `${moduleId}.region`, ...regions), text, why,
});
/** A structure-specific risk. */
export const structureRisk = (moduleId: string, id: string, structures: string[], text: string, why: string): RiskModifier => ({
  id: `${moduleId}_${id}`, when: c => hasAny(c.answers, `${moduleId}.structures`, ...structures), text, why,
});

// ── The module ──────────────────────────────────────────────────────────────

export const TRAUMA_BASIS = [
  'Hollander JE, Singer AJ. Laceration management. Ann Emerg Med 1999;34:356-67',
  'Stevens DL et al. IDSA practice guidelines for skin and soft tissue infections, 2014 (bites)',
  'NICE NG184 Human and animal bites: antimicrobial prescribing (2020); WHO rabies position paper 2018',
  'UK Green Book chapter 30 (tetanus, 2019); WHO tetanus position paper 2017',
  'BOA / BAPRAS BOAST 4: open fractures (2017)',
];

export function traumaModule(spec: TraumaModuleSpec): ProcedureModule {
  const f = ns(spec.id);
  const injury = injurySection(spec);
  const assess: EncounterSection = { id: f('assess'), title: 'Assessment before repair', fields: spec.assessFields };
  return {
    id: spec.id,
    name: spec.name,
    summary: spec.summary,
    group: 'trauma',
    phases: ['pre_op', 'post_op', 'follow_up'],
    problemLabel: spec.problemLabel,
    basis: [...spec.basis, ...TRAUMA_BASIS],
    catalog: { feeIds: [...traumaFeeIdsFor(spec.id), ...(spec.extraFeeIds ?? [])], ...spec.catalog },
    sections: {
      pre_op: spec.assessFields.length ? [injury, assess] : [injury],
      post_op: [injury, repairSection(spec)],
      follow_up: [injury, outcomeSection(spec)],
    },
    includeCore: { pre_op: ['tetanus'] },
    carryForward: [f('region'), f('mechanism'), f('hours'), f('contamination'), f('length'), f('depth'), f('structures'), f('foreign_body'), f('keloid')],
    planRules: [goals(spec), preOpShared(spec), ...(spec.preOp ? [spec.preOp] : []), postOpShared(spec), ...(spec.postOp ? [spec.postOp] : []), followUpShared(spec), ...(spec.followUp ? [spec.followUp] : [])],
    therapeuticAntibiotics: c => {
      const a = c.answers;
      if (spec.allBites || isOneOf(a, f('mechanism'), 'dog_bite', 'animal_bite', 'human_bite')) return 'Bite wound: antibiotic course (NICE NG184; IDSA 2014)';
      if (hasAny(a, f('structures'), 'bone', 'joint')) return 'Open fracture or open joint: antibiotics until debridement and cover (BOAST 4)';
      if (isOneOf(a, f('contamination'), 'soil', 'water', 'heavy')) return 'Contaminated wound: antibiotic course';
      return null;
    },
    consent: {
      procedureName: spec.consent.procedureName,
      phases: ['pre_op'],
      intendedBenefits: [
        'Clean the wound to lower the risk of infection',
        'Find and repair any injured deeper part (tendon, nerve, blood vessel, duct or cartilage)',
        'Close the wound neatly so it heals quickly with the best possible scar',
        ...(spec.consent.benefits ?? []),
      ],
      risks: [...GENERIC_RISKS, ...spec.consent.risks],
      alternatives: [
        'Healing by itself with dressings (secondary intention): slower, with a wider scar, but sometimes best for a dirty or late wound',
        'Cleaning now and closing the wound in a few days (delayed primary closure)',
        'Skin glue or adhesive strips for a small, clean, low-tension cut',
        ...(spec.consent.alternatives ?? []),
      ],
      riskOfNotTreating: spec.consent.riskOfNotTreating
        ?? 'An uncleaned, unrepaired wound is more likely to become infected, heals slowly with a wider scar, and an injured tendon, nerve or blood vessel underneath may be missed and lose function permanently.',
      anaesthesiaOptions: ['local', 'regional', 'general'],
      additionalProcedures: spec.consent.additionalProcedures,
      photography: true,
      bloodProducts: 'unlikely',
      specimen: false,
      counsellingTopics: [
        'Keep the wound clean and dry for 48 hours, then wash gently',
        'When and where the stitches come out',
        'Signs of infection and when to come back',
        'Tetanus (and after a bite, rabies) injections',
        'Sun protection and massage for the scar once healed',
        ...spec.consent.counsellingTopics,
      ],
      modifiers: [...GENERIC_MODIFIERS(spec), ...(spec.consent.modifiers ?? [])],
    },
    followUp: spec.visits,
    handoffs: [
      { label: 'Tendon repair review', moduleId: 'tendon_repair', phases: ['pre_op'], when: 'A tendon is divided' },
      { label: 'Nerve repair review', moduleId: 'nerve_repair_hand_trauma', phases: ['pre_op'], when: 'A nerve is divided' },
      ...(spec.handoffs ?? []),
      { label: 'Surgical cost estimate', route: '/billing/surgical-estimate', phases: ['pre_op'], when: 'Itemised estimate' },
    ],
  };
}
