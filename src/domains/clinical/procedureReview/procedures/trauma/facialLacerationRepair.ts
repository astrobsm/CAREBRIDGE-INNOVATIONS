/**
 * Facial laceration repair — forehead, eyebrow, eyelid, nose, lip and
 * commissure, inside the mouth and the tongue, ear, cheek and chin.
 *
 * Faces close primarily, even bitten or late, given the blood supply.
 * Landmarks are aligned first (vermilion white roll, brow margin, lid grey
 * line, alar rim, helical rim); the facial nerve is tested before any local
 * anaesthetic; the parotid duct, lacrimal canaliculus, globe, septal and
 * auricular haematomas and facial fractures are looked for. Region-specific
 * consent risks: ectropion / notching / epiphora / lagophthalmos (eyelid),
 * vermilion step and notching (lip), alar notching and collapse (nose),
 * cauliflower ear and chondritis (ear), facial weakness and parotid fistula
 * (cheek).
 */
import { chosen, isOneOf } from '../../core/answers';
import { L, merge } from '../../ruleKit';
import { ns, readWound, regionRisk, structureRisk, traumaModule, type RegionOption, type TraumaModuleSpec } from './shared';

const ID = 'facial_laceration_repair';
const f = ns(ID);

const REGIONS: RegionOption[] = [
  { value: 'forehead', label: 'Forehead', sutureDay: 5, technique: 'Forehead: layered closure (frontalis, dermis, 6/0 skin) along the relaxed skin tension lines' },
  { value: 'eyebrow', label: 'Eyebrow', sutureDay: 5, technique: 'Eyebrow: never shave; the first suture aligns the brow margins; incisions bevelled parallel to the hair shafts' },
  { value: 'eyelid', label: 'Eyelid', sutureDay: 5, technique: 'Eyelid (margin intact): fine 6/0–7/0 skin sutures; do not suture the orbital septum' },
  { value: 'nose', label: 'Nose', sutureDay: 5, technique: 'Nose: fine skin sutures; a full-thickness wound in three layers (lining, cartilage, skin), aligning the alar rim first' },
  { value: 'lip', label: 'Lip', sutureDay: 5, technique: 'Lip: the first suture places the vermilion border (white roll) exactly; then orbicularis oris, vermilion and skin; absorbable to the mucosa' },
  { value: 'commissure', label: 'Corner of the mouth (commissure)', sutureDay: 5, technique: 'Commissure: layered repair restoring the orbicularis sling and the angle of the mouth' },
  { value: 'intraoral', label: 'Inside the mouth (buccal mucosa, gum)', sutureDay: null, technique: 'Intraoral: absorbable sutures only for gaping wounds over 1–2 cm or flaps; small wounds heal without sutures' },
  { value: 'tongue', label: 'Tongue', sutureDay: null, technique: 'Tongue: absorbable full-depth sutures for gaping, bleeding or through-and-through wounds; general anaesthesia for most children' },
  { value: 'ear', label: 'Ear (pinna / earlobe)', sutureDay: 7, technique: 'Ear: perichondrium approximated over the cartilage, skin closed on both sides, bolster dressing to prevent a haematoma' },
  { value: 'cheek', label: 'Cheek', sutureDay: 5, technique: 'Cheek: layered closure after testing the facial nerve branches and checking the parotid duct' },
  { value: 'chin', label: 'Chin', sutureDay: 5, technique: 'Chin: re-approximate the mentalis, then the skin; look inside the mouth and at the teeth' },
  { value: 'several', label: 'Several facial sites / stellate', sutureDay: 5, technique: 'Several or stellate facial wounds: align the landmarks first, conservative debridement, local tissue rearrangement where needed' },
];
const pick = (...values: string[]) => ({ field: f('region'), equals: values });

const spec: TraumaModuleSpec = {
  id: ID,
  name: 'Facial laceration repair (eyelid, nose, lip, ear, cheek, brow, mouth)',
  summary: 'Facial wounds by region: landmark alignment, facial nerve, parotid duct, canaliculus, globe, septal and ear haematomas; region-specific consent and scar care.',
  problemLabel: 'Facial laceration',
  regions: REGIONS,
  faceRules: true,
  structures: [
    { value: 'facial_nerve', label: 'Facial nerve branch (weakness)', flag: 'red', flagReason: 'Facial nerve branch injury lateral to the lateral canthus: exploration and microsurgical repair within 72 hours.' },
    { value: 'parotid_duct', label: 'Parotid duct (saliva in the wound; on the tragus–mid upper lip line)', flag: 'red', flagReason: 'Parotid duct injury: repair over a stent; untreated it leaks (fistula / sialocele).' },
    { value: 'canaliculus', label: 'Lacrimal canaliculus (medial eyelid wound)', flag: 'red', flagReason: 'Canalicular laceration: oculoplastic repair over a stent within 24–48 hours.' },
    { value: 'lid_margin', label: 'Eyelid margin / full-thickness lid', flag: 'amber', flagReason: 'Lid-margin laceration: grey-line alignment to avoid notching.' },
    { value: 'levator', label: 'Upper-lid ptosis (levator) / fat in the wound', flag: 'amber', flagReason: 'Orbital fat in an upper-lid wound means the septum is breached: levator injury likely — repair.' },
    { value: 'globe', label: 'Possible globe injury (reduced vision, pain, irregular pupil)', flag: 'red', flagReason: 'Possible open globe: shield the eye, no pressure, ophthalmology now — before the lid repair.' },
    { value: 'vermilion', label: 'Crosses the vermilion border' },
    { value: 'orbicularis_oris', label: 'Through-and-through lip (orbicularis divided)' },
    { value: 'nasal_cartilage', label: 'Nasal cartilage / alar rim / through-and-through nose' },
    { value: 'septal_haematoma', label: 'Septal haematoma (boggy swelling of the septum)', flag: 'red', flagReason: 'Septal haematoma: drain today — untreated it destroys the septal cartilage (saddle nose).' },
    { value: 'ear_cartilage', label: 'Ear cartilage exposed or divided' },
    { value: 'ear_haematoma', label: 'Ear haematoma', flag: 'amber', flagReason: 'Auricular haematoma: drain and bolster within days to prevent a cauliflower ear.' },
    { value: 'facial_fracture', label: 'Facial fracture suspected (step, malocclusion, numb cheek, double vision)', flag: 'amber', flagReason: 'Suspected facial fracture: CT face; maxillofacial team.' },
    { value: 'teeth', label: 'Missing tooth or fragment', flag: 'amber', flagReason: 'Missing tooth or fragment: search the wound; chest X-ray if not found (aspiration).' },
  ],
  assessFields: [
    { id: f('facial_nerve_exam'), label: 'Facial nerve: raise the brows, close the eyes tightly, smile, show the teeth (before any local anaesthetic)', kind: 'select', important: true,
      options: [{ value: 'intact', label: 'All branches intact' }, { value: 'weak', label: 'Weakness of a branch', flag: 'red', flagReason: 'Facial weakness after a facial wound: explore the branch within 72 hours (a nerve stimulator works only for about 72 hours).' }] },
    { id: f('vision'), label: 'Visual acuity and globe', kind: 'select', showWhen: pick('eyelid', 'eyebrow', 'forehead', 'nose', 'several'),
      options: [{ value: 'normal', label: 'Normal' }, { value: 'concern', label: 'Reduced vision, eye pain or globe concern', flag: 'red', flagReason: 'Eye concern: ophthalmology before the repair.' }] },
    { id: f('head'), label: 'Head injury or neck pain (loss of consciousness, vomiting, confusion)', kind: 'select',
      options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes', flag: 'red', flagReason: 'Head or cervical spine injury: ATLS assessment before the face.' }] },
  ],
  repairFields: [
    { id: f('stent'), label: 'Stent placed (canalicular or parotid duct)', kind: 'boolean' },
    { id: f('bolster'), label: 'Bolster / quilting (ear or septum)', kind: 'boolean' },
  ],
  outcomeFields: [
    { id: f('deformity'), label: 'Landmark problems', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None' },
        { value: 'ectropion', label: 'Lower lid pulled down (ectropion)', flag: 'amber', flagReason: 'Ectropion: massage and taping; revision if it persists after maturation.' },
        { value: 'lid_notch', label: 'Notch at the lid margin' },
        { value: 'epiphora', label: 'Watering eye (epiphora)', flag: 'amber', flagReason: 'Epiphora after a medial lid wound: ophthalmology — canalicular patency.' },
        { value: 'lagophthalmos', label: 'Eye does not close fully (lagophthalmos)', flag: 'red', flagReason: 'Lagophthalmos: corneal exposure — lubricants, taping at night, ophthalmology.' },
        { value: 'vermilion_step', label: 'Step at the vermilion border' },
        { value: 'lip_notch', label: 'Notch in the lip' },
        { value: 'alar_notch', label: 'Notched or collapsed nostril rim' },
        { value: 'cauliflower', label: 'Thickened ear (cauliflower ear)' },
        { value: 'facial_weakness', label: 'Facial weakness', flag: 'amber', flagReason: 'Persisting facial weakness: eye protection; nerve conduction / facial nerve review.' },
        { value: 'sialocele', label: 'Swelling or clear fluid from the cheek (sialocele / fistula)', flag: 'amber', flagReason: 'Sialocele or salivary fistula: aspiration and pressure; anticholinergic or botulinum toxin; duct review.' },
      ] },
  ],
  complications: [
    { value: 'chondritis', label: 'Red, hot, painful ear (chondritis)', flag: 'red', flagReason: 'Auricular chondritis: anti-pseudomonal antibiotics, drain any abscess; cartilage can be lost.' },
    { value: 'reaccumulation', label: 'Ear or septal haematoma re-collecting', flag: 'amber', flagReason: 'Re-collection: re-drain and re-bolster.' },
  ],
  basis: [
    'Lee TS et al. Facial laceration management. Facial Plast Surg Clin North Am 2013',
    'Chiang E et al. Eyelid and canalicular lacerations. American Academy of Ophthalmology EyeWiki / Ophthalmology 2016',
    'Lazaridou M et al. Salivary gland trauma: a review. Craniomaxillofac Trauma Reconstr 2012',
    'Greywoode JD et al. Management of auricular hematoma and the cauliflower ear. Facial Plast Surg 2010',
  ],
  catalog: {
    educationId: 'TRAUMA-002',
    patientEducationIds: ['laceration'],
  },
  preOp: ctx => {
    if (ctx.phase !== 'pre_op') return null;
    const a = ctx.answers;
    const w = readWound(spec, ctx);
    const s = w.structures;
    const r = w.region?.value;
    const nerve = s.includes('facial_nerve') || isOneOf(a, f('facial_nerve_exam'), 'weak');
    return merge(
      nerve && { problem: { treatment: [L('Facial nerve branch injury lateral to the lateral canthus: exploration under magnification and microsurgical repair (or graft) within 72 hours; medial to the canthus, observe — branches arborise', 'Facial weakness after a facial wound', 'urgent')] } },
      s.includes('parotid_duct') && { problem: { treatment: [L('Parotid duct: cannulate from the mouth (opening opposite the upper second molar), repair over a stent, drain; pressure dressing', 'Parotid duct injury', 'urgent')] } },
      s.includes('canaliculus') && { problem: { referrals: [L('Oculoplastic / ophthalmology: canalicular repair over a silicone stent within 24–48 hours', 'Canalicular laceration', 'urgent')] } },
      (s.includes('globe') || isOneOf(a, f('vision'), 'concern')) && { problem: { referrals: [L('Ophthalmology now: shield the eye, no pressure on the globe; globe examination before the lid repair', 'Possible globe injury', 'urgent')] } },
      r === 'eyelid' && !s.includes('globe') && !isOneOf(a, f('vision'), 'concern') && { problem: { investigations: [L('Visual acuity, pupils and fluorescein before the repair; ophthalmology if any doubt', 'Eyelid wound')] } },
      s.includes('lid_margin') && { problem: { treatment: [L('Lid margin: align the grey line and lash line first (vertical mattress), repair the tarsal plate, keep the knots away from the cornea', 'Full-thickness / lid-margin laceration')] } },
      s.includes('levator') && { problem: { treatment: [L('Repair the levator aponeurosis (upper-lid ptosis or fat in the wound means the septum is breached)', 'Levator injury')] } },
      s.includes('vermilion') && { problem: { treatment: [L('Mark the vermilion border (white roll) before injecting local anaesthetic — adrenaline blanching hides it; first suture at the border; infraorbital or mental nerve block avoids distortion', 'Laceration crossing the vermilion')] } },
      s.includes('orbicularis_oris') && { problem: { treatment: [L('Through-and-through lip: three-layer repair — mucosa, orbicularis oris (to prevent a notch), then vermilion and skin', 'Full-thickness lip laceration')] } },
      s.includes('nasal_cartilage') && { problem: { treatment: [L('Nose: three-layer repair — lining, cartilage framework, skin; align the alar rim first', 'Cartilage / full-thickness nasal wound')] } },
      s.includes('septal_haematoma') && { problem: { treatment: [L('Drain the septal haematoma today (incision, suction), quilting sutures or packing; antibiotics', 'Septal haematoma', 'urgent')] } },
      s.includes('ear_cartilage') && { problem: { treatment: [L('Ear cartilage: trim only frayed cartilage; perichondrium-to-perichondrium sutures; cover the cartilage completely with skin; bolster dressing', 'Ear cartilage involved')] } },
      s.includes('ear_haematoma') && { problem: { treatment: [L('Drain the ear haematoma (incision or aspiration) and apply a bolster or quilting sutures; review in 24 hours', 'Auricular haematoma', 'urgent')] } },
      s.includes('facial_fracture') && { problem: { investigations: [L('CT of the facial bones', 'Suspected facial fracture')], referrals: [L('Maxillofacial surgery for the fracture', 'Suspected facial fracture')] } },
      s.includes('teeth') && { problem: { investigations: [L('Chest X-ray if a missing tooth or fragment is not found in the wound (aspiration); dental review', 'Missing tooth or fragment')] } },
      isOneOf(a, f('head'), 'yes') && { problem: { referrals: [L('Head injury / cervical spine assessment first (ATLS; NICE NG232 head injury)', 'Head injury or neck pain', 'urgent')] } },
      (r === 'tongue' || r === 'intraoral') && ctx.patient.ageYears != null && ctx.patient.ageYears < 12 && { general: [{ heading: 'Anaesthesia and theatre', items: [L('Most children need a general anaesthetic for a tongue or intraoral repair that needs sutures', 'Child with an intraoral wound')] }] },
    );
  },
  followUp: ctx => {
    if (ctx.phase !== 'follow_up') return null;
    const d = chosen(ctx.answers, f('deformity'));
    return merge(
      d.includes('ectropion') && { problem: { treatment: [L('Upward massage and taping of the lower lid; lubricants; revision (lateral canthal tightening / graft) if it persists after maturation', 'Ectropion')] } },
      d.includes('lagophthalmos') && { problem: { treatment: [L('Protect the cornea: lubricants by day, ointment and taping at night; ophthalmology', 'Lagophthalmos', 'urgent')] } },
      d.includes('epiphora') && { problem: { referrals: [L('Ophthalmology: canalicular patency (syringing); late repair or dacryocystorhinostomy', 'Epiphora')] } },
      (d.includes('lid_notch') || d.includes('lip_notch') || d.includes('vermilion_step') || d.includes('alar_notch')) && { problem: { treatment: [L('Scar massage now; landmark revision (wedge excision, Z-plasty) after the scar matures — about 12 months', `Landmark problem: ${d.join(', ').replace(/_/g, ' ')}`)] } },
      d.includes('cauliflower') && { problem: { treatment: [L('Cauliflower ear: excision of the fibrosed cartilage and reshaping once settled', 'Cauliflower ear')] } },
      d.includes('facial_weakness') && { problem: { referrals: [L('Facial nerve review: eye protection meanwhile; electrophysiology; late nerve graft or reanimation if no recovery by 12 months', 'Persisting facial weakness')] } },
      d.includes('sialocele') && { problem: { treatment: [L('Sialocele / fistula: repeated aspiration and pressure dressing; anticholinergic or botulinum toxin to the gland; duct exploration if it persists', 'Salivary leak')] } },
    );
  },
  postOp: ctx => {
    if (ctx.phase !== 'post_op') return null;
    const c = chosen(ctx.answers, f('complication'));
    return merge(
      c.includes('chondritis') && { problem: { treatment: [L('Auricular chondritis: anti-pseudomonal antibiotic (ciprofloxacin, per local guideline), drain any abscess, debride dead cartilage', 'Ear cartilage infection', 'urgent')] } },
      c.includes('reaccumulation') && { problem: { treatment: [L('Re-drain the haematoma and re-apply the bolster; review in 24 hours', 'Haematoma re-collecting', 'urgent')] } },
    );
  },
  consent: {
    procedureName: 'Cleaning and repair of a cut on the face',
    risks: [
      { name: 'A visible scar on the face', description: 'The scar is placed along the natural lines where possible; it is red for months and usually fades and softens over 12–18 months' },
      { name: 'Asymmetry or a step at a landmark', description: 'A small step or notch can remain where the cut crosses the edge of the lip, eyelid, nostril or eyebrow; it can often be improved later' },
    ],
    additionalProcedures: ['Repair of a facial nerve branch, saliva duct or tear duct found injured', 'Drainage of a blood collection in the ear or nose', 'A later scar revision'],
    counsellingTopics: ['Facial stitches come out at about day 5', 'Protect the scar from the sun for at least 6 months'],
    modifiers: [
      regionRisk(ID, 'eyelid', ['eyelid'], 'Because the cut is on the eyelid, the lid can turn out (ectropion) or not close fully, a notch can remain at the lid edge, the eye can water, and the upper lid can droop; a later operation may be needed.', 'Eyelid laceration'),
      regionRisk(ID, 'lip', ['lip', 'commissure'], 'Because the cut crosses the lip, a small step at the lip border or a notch in the lip can remain; the lip may feel tight or numb for a while.', 'Lip laceration'),
      regionRisk(ID, 'nose', ['nose'], 'Because the cut is on the nose, the nostril rim can heal with a notch or the nostril can narrow or collapse, affecting breathing; a later correction may be needed.', 'Nose laceration'),
      regionRisk(ID, 'ear', ['ear'], 'Because the cut is on the ear, blood can collect under the skin and the ear can thicken (cauliflower ear), or the cartilage can become infected (chondritis) and lose its shape.', 'Ear laceration'),
      regionRisk(ID, 'brow', ['eyebrow', 'forehead'], 'Because the cut is on the brow or forehead, the brow can heal slightly uneven or with a gap in the hair, and the forehead may feel numb above the scar for months.', 'Brow / forehead laceration'),
      regionRisk(ID, 'cheek', ['cheek'], 'Because the cut is on the cheek, a branch of the nerve that moves the face or the saliva duct may be injured: weakness of part of the face, or saliva leaking through the skin, can follow and may need further surgery.', 'Cheek laceration'),
      regionRisk(ID, 'mouth', ['intraoral', 'tongue'], 'Because the cut is inside the mouth, eating and speaking may be uncomfortable for a few days; the stitches dissolve by themselves.', 'Intraoral / tongue laceration'),
      structureRisk(ID, 'nerve', ['facial_nerve'], 'Because a nerve that moves the face is injured, movement may not recover fully even after repair, and some movements can become linked (synkinesis).', 'Facial nerve injury'),
      structureRisk(ID, 'duct', ['parotid_duct'], 'Because the saliva duct is injured, saliva can collect under the cheek or leak through the skin (fistula) for some weeks after the repair.', 'Parotid duct injury'),
      structureRisk(ID, 'canaliculus', ['canaliculus'], 'Because the tear duct is cut, the eye may keep watering even after repair; a small tube is left in the duct for some months.', 'Canalicular injury'),
    ],
  },
  visits: {
    pre_op: [{ when: 'At day 5', purpose: 'Suture removal and wound check' }],
    post_op: [
      { when: 'Days 1–2', schedule: { kind: 'once', startDay: 1, from: 'operation' }, purpose: 'Bolster and haematoma check (ear, septum) when used; wound check' },
      { when: 'Day 5', schedule: { kind: 'once', startDay: 5, from: 'operation' }, purpose: 'Suture removal (face) and wound check' },
    ],
    follow_up: [
      { when: '3 months', schedule: { kind: 'once', startDay: 90, from: 'operation' }, purpose: 'Scar review: massage, silicone, sun protection; landmark check' },
      { when: '12 months', schedule: { kind: 'once', startDay: 360, from: 'operation' }, purpose: 'Scar maturity; decision on revision' },
    ],
  },
  handoffs: [
    { label: 'Keloid management', moduleId: 'keloid_management', phases: ['follow_up'], when: 'Keloid in the scar' },
    { label: 'Local / regional flap review', moduleId: 'local_regional_flap', phases: ['pre_op'], when: 'Facial tissue loss needing a flap' },
  ],
};

export const facialLacerationRepair = traumaModule(spec);
