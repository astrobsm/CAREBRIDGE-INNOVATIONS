/**
 * Laceration repair — scalp, neck, trunk and breast, limbs, foot, perineum
 * and genitalia; vessel repair / ligation; foreign-body removal; complex,
 * aesthetic-standard and paediatric (general anaesthetic) repairs. The face
 * and the hand have their own modules (their landmarks and risks differ).
 *
 * Region-specific: the galea (scalp), the platysma and the hard signs of a
 * penetrating neck injury, penetration beyond the fascia (chest, abdomen,
 * back), joint breach over the knee, pretibial flaps on thin skin, the sole,
 * and the urethra, sphincter and testes in the perineum.
 */
import { chosen, hasAny, isOneOf } from '../../core/answers';
import { L, merge } from '../../ruleKit';
import { ns, readWound, regionRisk, structureRisk, traumaModule, type RegionOption, type TraumaModuleSpec } from './shared';

const ID = 'laceration_repair';
const f = ns(ID);

const TRUNK = 'Trunk: exclude penetration beyond the fascia first; layered closure with deep dermal sutures where there is tension';
const LIMB = 'Limb: check tendon, nerve and pulse function beyond the wound; layered closure if over 5 cm or into fascia';
const JOINT = 'Over a joint: exclude a joint breach (examine through the full range; saline load test if unsure); close; splint briefly';

const REGIONS: RegionOption[] = [
  { value: 'scalp', label: 'Scalp', sutureDay: 7, technique: 'Scalp: close the galea (absorbable) if breached, then skin with staples, sutures or hair apposition; no shaving; firm pressure for haemostasis' },
  { value: 'neck', label: 'Neck', sutureDay: 7, technique: 'Neck (platysma intact): layered closure along the skin creases with fine skin sutures' },
  { value: 'chest', label: 'Chest', sutureDay: 10, technique: TRUNK },
  { value: 'abdomen', label: 'Abdomen', sutureDay: 10, technique: TRUNK },
  { value: 'back', label: 'Back', sutureDay: 10, technique: TRUNK },
  { value: 'breast', label: 'Breast', sutureDay: 10, technique: 'Breast: layered closure preserving the nipple–areola complex and the inframammary fold' },
  { value: 'upper_arm', label: 'Upper arm / elbow', sutureDay: 10, technique: LIMB },
  { value: 'forearm', label: 'Forearm', sutureDay: 10, technique: LIMB },
  { value: 'wrist', label: 'Wrist', sutureDay: 10, technique: 'Wrist: explore every volar wrist wound for flexor tendon, median / ulnar nerve and artery injury before closing' },
  { value: 'thigh', label: 'Thigh', sutureDay: 10, technique: LIMB },
  { value: 'knee', label: 'Knee', sutureDay: 10, technique: JOINT },
  { value: 'leg', label: 'Leg (calf / shin)', sutureDay: 10, technique: LIMB },
  { value: 'pretibial', label: 'Pretibial flap (thin skin)', sutureDay: 14, technique: 'Pretibial flap: evacuate the haematoma, trim the non-viable tip, lay the flap back with adhesive strips (no tension sutures); graft if it will not reach; compression and elevation' },
  { value: 'ankle', label: 'Ankle', sutureDay: 10, technique: JOINT },
  { value: 'foot', label: 'Foot (dorsum)', sutureDay: 10, delayBites: true, technique: LIMB },
  { value: 'heel', label: 'Heel', sutureDay: 14, technique: 'Heel: check the Achilles tendon (Simmonds test); simple sutures; protect from weight-bearing' },
  { value: 'sole', label: 'Sole of the foot', sutureDay: 14, delayBites: true, technique: 'Sole: remove all foreign material; simple sutures, avoiding the weight-bearing pad where possible; protect from weight-bearing until healed' },
  { value: 'toe', label: 'Toe / toenail bed', sutureDay: 10, delayBites: true, technique: 'Toe: digital block; close the skin; repair the toenail bed with absorbable sutures and replace the nail' },
  { value: 'perineum', label: 'Perineum (non-obstetric)', sutureDay: null, technique: 'Perineum: absorbable layered repair after checking the anal sphincter, rectum, vagina and urethra (examination under anaesthesia if in any doubt)' },
  { value: 'scrotum', label: 'Scrotum', sutureDay: null, technique: 'Scrotum: absorbable layered repair (dartos, skin) after examining both testes; urology if the tunica albuginea is breached' },
  { value: 'penis', label: 'Penis', sutureDay: null, technique: 'Penis: absorbable repair of the skin and dartos; urology for blood at the meatus, haematuria or a corporal breach' },
  { value: 'vulva', label: 'Vulva (non-obstetric)', sutureDay: null, technique: 'Vulva: absorbable layered repair, usually under general anaesthesia, with the vagina, urethra and anus examined' },
  { value: 'multiple', label: 'Several sites', sutureDay: 10, technique: 'Several wounds: repair in order of priority (bleeding, deep structures, visible areas) and document each wound' },
];

const pick = (...values: string[]) => ({ field: f('region'), equals: values });

const spec: TraumaModuleSpec = {
  id: ID,
  name: 'Laceration repair (scalp, neck, trunk, limbs, foot, perineum)',
  summary: 'Simple, layered and complex laceration repair anywhere except the face and hand: wound toilet, closure decision, deep structures, region-specific checks, suture removal and scar.',
  problemLabel: 'Laceration',
  regions: REGIONS,
  structures: [
    { value: 'galea', label: 'Galea breached (scalp)' },
    { value: 'platysma', label: 'Platysma breached (neck)', flag: 'red', flagReason: 'Penetrating neck injury: do not probe; ATLS; CT angiography when stable; theatre for hard signs.' },
    { value: 'muscle', label: 'Muscle belly divided' },
    { value: 'urethra', label: 'Urethra / corpora (blood at the meatus, haematuria)', flag: 'red', flagReason: 'Possible urethral or corporal injury: no blind catheterisation; urology now.' },
    { value: 'sphincter', label: 'Anal sphincter / rectum', flag: 'red', flagReason: 'Possible sphincter or rectal injury: examination under anaesthesia; colorectal / general surgery.' },
    { value: 'testis', label: 'Testis / tunica albuginea', flag: 'red', flagReason: 'Possible testicular rupture: ultrasound and urology exploration.' },
  ],
  assessFields: [
    { id: f('distal'), label: 'Function beyond the wound (tendons and sensation)', kind: 'select', important: true,
      options: [{ value: 'normal', label: 'Normal' }, { value: 'deficit', label: 'Weak, painful or numb', flag: 'amber', flagReason: 'Deficit beyond the wound: a tendon or nerve is injured until proven otherwise — explore.' }] },
    { id: f('perfusion'), label: 'Distal pulses and perfusion', kind: 'select',
      options: [{ value: 'normal', label: 'Normal' }, { value: 'reduced', label: 'Reduced / absent', flag: 'red', flagReason: 'Reduced distal perfusion: vascular injury — urgent exploration.' }] },
    { id: f('neck_signs'), label: 'Neck: hard and soft signs', kind: 'multiselect', showWhen: pick('neck'),
      options: [
        { value: 'none', label: 'None' },
        { value: 'hard_vascular', label: 'Expanding / pulsatile haematoma, active bleeding, bruit or thrill', flag: 'red', flagReason: 'Hard sign of vascular injury in the neck: theatre now.' },
        { value: 'airway', label: 'Air bubbling, stridor, hoarseness or surgical emphysema', flag: 'red', flagReason: 'Airway injury: secure the airway; theatre.' },
        { value: 'digestive', label: 'Haemoptysis, haematemesis or painful swallowing', flag: 'red', flagReason: 'Possible pharyngo-oesophageal injury: imaging and ENT / surgical exploration.' },
        { value: 'neuro', label: 'New neurological deficit (stroke signs, Horner, hoarse voice)', flag: 'red', flagReason: 'Neurological deficit after a neck wound: carotid injury until proven otherwise.' },
      ] },
    { id: f('cavity'), label: 'Penetration beyond the fascia (chest, abdomen, back)', kind: 'select', showWhen: pick('chest', 'abdomen', 'back', 'breast'),
      options: [{ value: 'excluded', label: 'Excluded (base of the wound seen)' }, { value: 'possible', label: 'Possible / cannot see the base', flag: 'red', flagReason: 'Possible penetrating chest or abdominal injury: ATLS, chest X-ray / FAST, general or cardiothoracic surgery before closure.' }] },
    { id: f('anticoagulant'), label: 'Anticoagulant or antiplatelet medicine', kind: 'select',
      options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes (warfarin, DOAC, aspirin, clopidogrel)' }] },
  ],
  basis: [
    'ATLS 10th edition (2018): neck, chest and abdominal penetrating injury',
    'Inaba K et al. Western Trauma Association: penetrating neck trauma (2013); "no zone" approach',
    'Dunkin CS et al. Pretibial lacerations: a prospective randomised trial of adhesive strips. Br J Plast Surg 2003',
  ],
  catalog: {
    educationId: 'TRAUMA-001',
    patientEducationIds: ['laceration', 'puncture-wound'],
  },
  preOp: ctx => {
    if (ctx.phase !== 'pre_op') return null;
    const a = ctx.answers;
    const w = readWound(spec, ctx);
    const neck = chosen(a, f('neck_signs'));
    const r = w.region?.value;
    const child = ctx.patient.ageYears != null && ctx.patient.ageYears < 16;
    return merge(
      (w.length != null && w.length > 5) || isOneOf(a, f('depth'), 'fat', 'fascia_muscle') ? { problem: { treatment: [L('Layered closure: absorbable deep dermal sutures to take the tension, then the skin', `${w.length != null && w.length > 5 ? `${w.length} cm` : 'Deep wound'} — intermediate / layered repair`)] } } : null,
      w.structures.includes('galea') && { problem: { treatment: [L('Close the galea with absorbable sutures: prevents a subgaleal haematoma and keeps frontalis function', 'Galea breached')] } },
      (w.structures.includes('platysma') || neck.length > 0) && { problem: {
        treatment: [L(neck.length
          ? 'Hard signs of a penetrating neck injury: secure the airway, control bleeding by direct pressure, theatre now for exploration with ENT / vascular surgeons'
          : 'Platysma breached without hard signs: do not probe; CT angiography of the neck when stable; admit for observation; exploration if imaging or examination is positive',
        neck.length ? `Neck: ${neck.join(', ').replace(/_/g, ' ')}` : 'Platysma breached (Western Trauma Association 2013)', 'urgent')],
        referrals: [L('ENT and vascular surgery for the penetrating neck injury', 'Platysma breached', 'urgent')],
      } },
      isOneOf(a, f('cavity'), 'possible') && { problem: { referrals: [L('General / cardiothoracic surgery before any closure: chest X-ray, FAST; ATLS primary survey', 'Possible penetration of the chest or abdomen', 'urgent')] } },
      isOneOf(a, f('distal'), 'deficit') && !w.structures.includes('tendon') && !w.structures.includes('nerve') && { problem: { treatment: [L('Explore for a divided tendon or nerve before closing; repair in theatre if found', 'Weakness or numbness beyond the wound')] } },
      isOneOf(a, f('perfusion'), 'reduced') && !w.structures.includes('vessel') && { problem: { referrals: [L('Urgent vascular exploration (repair or vein graft); fasciotomy if ischaemia was prolonged', 'Reduced distal perfusion', 'urgent')] } },
      hasAny(a, f('structures'), 'urethra', 'testis') && { problem: { referrals: [L('Urology now: no blind urethral catheter; retrograde urethrogram or scrotal ultrasound; exploration', 'Possible urethral, corporal or testicular injury', 'urgent')] } },
      w.structures.includes('sphincter') && { problem: { referrals: [L('Examination under anaesthesia with colorectal / general surgery; sphincter repair; consider a defunctioning stoma for a rectal injury', 'Possible sphincter or rectal injury', 'urgent')] } },
      child && ['perineum', 'scrotum', 'penis', 'vulva'].includes(r ?? '') && { problem: { referrals: [L('Child with a genital or perineal injury: record the history and mechanism in the words given; follow the local safeguarding (child protection) procedure', 'Genital / perineal injury in a child')] } },
      r === 'pretibial' && { problem: { treatment: [L('Pretibial flap: no tension sutures; adhesive strips; compression and leg elevation; review at 5–7 days; graft if the flap dies', 'Thin pretibial skin (Dunkin 2003)')] } },
      isOneOf(a, f('anticoagulant'), 'yes') && { problem: { investigations: [L('INR if on warfarin; do not stop the anticoagulant for a laceration — local haemostasis and pressure', 'Anticoagulant or antiplatelet medicine')] } },
      r === 'sole' && { problem: { investigations: [L('X-ray (or ultrasound) of the foot: glass, thorns and nails are common in plantar wounds', 'Sole of the foot')] } },
      r === 'knee' && { problem: { investigations: [L('X-ray of the knee (air in the joint, patella fracture, foreign body)', 'Wound over the knee')] } },
    );
  },
  consent: {
    procedureName: 'Cleaning, exploration and repair of a cut (laceration)',
    risks: [
      { name: 'Further surgery', description: 'An injured tendon, nerve, blood vessel or organ found when the wound is explored may need a bigger operation, sometimes by another team' },
    ],
    additionalProcedures: ['Repair of a tendon, nerve or blood vessel found injured', 'Skin graft or local flap if skin is missing', 'Removal of a foreign body'],
    counsellingTopics: ['Raise the injured arm or leg for the first few days', 'Do not drive or use the limb hard until the wound has healed'],
    modifiers: [
      regionRisk(ID, 'scalp', ['scalp'], 'Because the cut is in the scalp, a thin line without hair may remain along the scar.', 'Scalp laceration'),
      regionRisk(ID, 'neck', ['neck'], 'Because the cut is in the neck, an injury to a large blood vessel, the airway, the food pipe or a nerve may be found and need a bigger operation.', 'Neck wound'),
      regionRisk(ID, 'breast', ['breast'], 'Because the cut is on the breast, the breast shape or nipple feeling may change.', 'Breast laceration'),
      regionRisk(ID, 'joint', ['knee', 'ankle', 'wrist', 'upper_arm'], 'Because the cut crosses a joint, the scar can tighten and limit movement for a while; exercises and sometimes a later scar release help.', 'Wound over a joint'),
      regionRisk(ID, 'sole', ['sole', 'heel'], 'Because the cut is on the sole or heel, the scar may be tender when you walk for some months.', 'Weight-bearing skin'),
      regionRisk(ID, 'pretibial', ['pretibial'], 'Because the skin on the shin is thin, part of the skin flap may die and a skin graft may be needed; healing can take several weeks.', 'Pretibial flap'),
      regionRisk(ID, 'perineum', ['perineum', 'scrotum', 'penis', 'vulva'], 'Because the wound is in the genital area, the bladder tube, back passage or testes are checked; a urinary catheter or a second operation may be needed.', 'Perineal / genital wound'),
      structureRisk(ID, 'vessel', ['vessel'], 'Because a blood vessel is injured, the repair can block or bleed again; if blood flow is poor for some time, the muscles can swell (compartment syndrome) and need an urgent operation to release them.', 'Vascular injury'),
      structureRisk(ID, 'platysma', ['platysma'], 'Because the cut goes deep in the neck, you may need a scan and an operation to explore the neck under general anaesthetic.', 'Platysma breached'),
    ],
  },
  visits: {
    pre_op: [{ when: 'In 2–3 days', purpose: 'Wound check (infection, haematoma); closure decision for a wound left open' }],
    post_op: [
      { when: 'Days 2–3', schedule: { kind: 'once', startDay: 2, from: 'operation' }, purpose: 'Wound check (infection, haematoma); delayed primary closure for a wound left open' },
      { when: 'Day 7–14 (by site: scalp and neck 7–10, trunk and limbs 10–14, sole 14)', schedule: { kind: 'once', startDay: 7, from: 'operation' }, purpose: 'Suture removal and wound check' },
    ],
    follow_up: [
      { when: '6 weeks', schedule: { kind: 'once', startDay: 42, from: 'operation' }, purpose: 'Scar and function review' },
      { when: '3 months', schedule: { kind: 'once', startDay: 90, from: 'operation' }, purpose: 'Scar review: silicone and massage; revision only after 12 months' },
    ],
  },
  handoffs: [
    { label: 'Skin graft review', moduleId: 'skin_graft', phases: ['pre_op'], when: 'Skin loss that will not close' },
    { label: 'Keloid management', moduleId: 'keloid_management', phases: ['follow_up'], when: 'Keloid in the scar' },
  ],
};

export const lacerationRepair = traumaModule(spec);
