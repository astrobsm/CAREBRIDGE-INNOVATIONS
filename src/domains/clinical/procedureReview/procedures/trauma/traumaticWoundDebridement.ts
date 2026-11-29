/**
 * Traumatic wound debridement, degloving and delayed primary closure — the
 * contaminated, crushed, late, blast or avulsion wound taken to theatre.
 *
 * Formal debridement back to viable tissue (the four Cs for muscle), high-
 * volume irrigation, a second look for heavy contamination, the degloving
 * decision (replace defatted as a full-thickness graft, or NPWT then a split
 * graft), closed degloving (Morel-Lavallée), exposed tendon or bone needing a
 * flap, compartment syndrome, and delayed primary closure at 3–5 days.
 */
import { isOneOf } from '../../core/answers';
import { L, merge } from '../../ruleKit';
import { ns, readWound, regionRisk, structureRisk, traumaModule, type RegionOption, type TraumaModuleSpec } from './shared';

const ID = 'traumatic_wound_debridement';
const f = ns(ID);

const REGIONS: RegionOption[] = [
  { value: 'scalp', label: 'Scalp', sutureDay: 7 },
  { value: 'face', label: 'Face', sutureDay: 5, closesPrimarily: true },
  { value: 'upper_limb', label: 'Arm / forearm', sutureDay: 10 },
  { value: 'hand', label: 'Hand', sutureDay: 10, delayBites: true },
  { value: 'trunk', label: 'Trunk', sutureDay: 10 },
  { value: 'lower_limb', label: 'Thigh / leg', sutureDay: 10 },
  { value: 'foot', label: 'Foot', sutureDay: 14, delayBites: true },
  { value: 'perineum', label: 'Perineum / genitals', sutureDay: null },
  { value: 'several', label: 'Several sites', sutureDay: 10 },
];

const spec: TraumaModuleSpec = {
  id: ID,
  name: 'Traumatic wound debridement, degloving and delayed closure',
  summary: 'Contaminated, crushed, late or degloving wounds: formal debridement and washout, second look, degloved-skin decision, cover planning and delayed primary closure.',
  problemLabel: 'Traumatic wound needing debridement',
  regions: REGIONS,
  structures: [
    { value: 'open_degloving', label: 'Open degloving (skin avulsed off the fascia)', flag: 'amber', flagReason: 'Degloving: the avulsed skin often dies — assess dermal bleeding; excise, defat and replace as a graft, or NPWT then graft.' },
    { value: 'closed_degloving', label: 'Closed degloving (Morel-Lavallée: fluctuant, mobile skin)', flag: 'amber', flagReason: 'Closed degloving: drain and debride the cavity; compression; it recurs if left.' },
    { value: 'exposed', label: 'Exposed tendon, bone, joint or metalwork without paratenon / periosteum', flag: 'amber', flagReason: 'Exposed vital structure: needs a flap (or NPWT as a short bridge).' },
    { value: 'dead_muscle', label: 'Non-viable muscle (dark, mushy, does not contract or bleed)', flag: 'amber', flagReason: 'Dead muscle: excise back to contractile, bleeding muscle; second look.' },
    { value: 'compartment', label: 'Compartment syndrome features (pain on passive stretch, tense compartment)', flag: 'red', flagReason: 'Compartment syndrome: emergency fasciotomy (BOAST 10).' },
  ],
  assessFields: [
    { id: f('skin_viability'), label: 'Degloved / avulsed skin', kind: 'select',
      options: [
        { value: 'na', label: 'No degloving' },
        { value: 'bleeds', label: 'Dermis bleeds bright red when cut (viable)' },
        { value: 'dusky', label: 'Dusky, dark bleeding or slow refill (doubtful)', flag: 'amber', flagReason: 'Doubtful skin: debride or re-look at 48 hours.' },
        { value: 'dead', label: 'No dermal bleeding (non-viable)', flag: 'amber', flagReason: 'Non-viable skin: excise; defat and replace as a full-thickness graft if clean.' },
      ] },
    { id: f('area'), label: 'Wound area after debridement (estimate)', kind: 'number', unit: 'cm²', min: 0, max: 5000 },
    { id: f('second_look'), label: 'Second look planned', kind: 'boolean' },
  ],
  repairFields: [
    { id: f('npwt'), label: 'NPWT applied', kind: 'boolean' },
    { id: f('cultures'), label: 'Tissue sent for culture', kind: 'boolean' },
  ],
  basis: [
    'BOAST 4 open fractures (2017) and BOA / BAPRAS Standards for the management of open fractures (2020): debridement principles',
    'BOAST 10 compartment syndrome (2014, updated 2021)',
    'Latifi R et al. Traumatic degloving injuries. Scand J Trauma Resusc Emerg Med 2014',
    'Mast BA. Morel-Lavallée lesion. In: Grabb & Smith\'s Plastic Surgery',
  ],
  catalog: {
    educationId: 'WOUND-001',
    patientEducationIds: ['laceration'],
  },
  preOp: ctx => {
    if (ctx.phase !== 'pre_op') return null;
    const a = ctx.answers;
    const w = readWound(spec, ctx);
    const s = w.structures;
    return merge(
      { problem: { treatment: [L('Formal debridement in theatre: excise devitalised skin, fat, fascia and muscle (colour, consistency, contractility, capacity to bleed) back to bleeding tissue; high-volume, low-pressure irrigation; tissue for culture',
        'Traumatic wound needing debridement (BOA / BAPRAS standards)', 'urgent')] } },
      (w.heavy || s.includes('dead_muscle') || isOneOf(a, f('skin_viability'), 'dusky')) && { problem: { treatment: [L('Second look in theatre at 24–48 hours; close or cover only when the wound is clean and viable', 'Heavy contamination, crush or doubtful tissue')] } },
      (s.includes('open_degloving') || isOneOf(a, f('skin_viability'), 'dead')) && { problem: { treatment: [L('Degloved skin: excise the non-viable skin, defat it and replace it as a full-thickness graft on a clean bed, or NPWT then split-skin grafting (Skin graft / NPWT reviews)', 'Open degloving / non-viable avulsed skin')] } },
      s.includes('closed_degloving') && { problem: { treatment: [L('Closed degloving: drain and debride the cavity through small incisions, quilting or compression; drain for several days', 'Morel-Lavallée lesion')] } },
      s.includes('exposed') && { problem: { treatment: [L('Exposed tendon, bone or joint: plan flap cover (Local / regional or free flap review); NPWT only as a short bridge', 'Exposed vital structure')] } },
      s.includes('compartment') && { problem: { treatment: [L('Emergency fasciotomy of all compartments (two incisions for the leg); do not wait for loss of pulses', 'Compartment syndrome (BOAST 10)', 'urgent')] } },
      { problem: { treatment: [L('Delayed primary closure at 3–5 days once clean; skin graft for what will not close', 'Wound left open after debridement')] } },
    );
  },
  postOp: ctx => {
    if (ctx.phase !== 'post_op') return null;
    return ctx.answers[f('npwt')] === true
      ? { general: [{ heading: 'Wound care and dressings', items: [L('NPWT: change every 2–3 days; check the seal and the canister; stop and inspect for bleeding or a pain spike', 'NPWT in place')] }] }
      : null;
  },
  consent: {
    procedureName: 'Debridement (cleaning in theatre) of an injury, with closure now or later',
    risks: [
      { name: 'More than one operation', description: 'Badly contaminated or crushed wounds often need a second clean-out in theatre before they can be closed' },
      { name: 'The wound looks bigger', description: 'Removing dead tissue makes the wound larger before it heals' },
      { name: 'Skin graft or flap', description: 'Skin that is missing or dies is replaced with a skin graft (with a second wound where it is taken) or a flap' },
      { name: 'Loss of function', description: 'Muscle or skin that has to be removed can leave weakness, stiffness or a tight scar' },
    ],
    additionalProcedures: ['Second-look debridement', 'Skin graft or flap', 'Negative-pressure dressing (wound pump)', 'Fasciotomy (release of tight muscle compartments)'],
    counsellingTopics: ['The wound may be left open and closed at a second operation', 'Why more than one operation may be needed'],
    modifiers: [
      structureRisk(ID, 'degloving', ['open_degloving', 'closed_degloving'], 'Because the skin has been torn off the deeper tissues, part of it may not survive and need to be replaced with a skin graft; the area may stay numb.', 'Degloving injury'),
      structureRisk(ID, 'compartment', ['compartment'], 'Because the muscles are under pressure, long cuts are made to release them (fasciotomy); these are closed or grafted a few days later.', 'Compartment syndrome'),
      regionRisk(ID, 'limb', ['lower_limb', 'upper_limb', 'foot', 'hand'], 'In the most severe crush or degloving injuries of a limb, if the tissue cannot be saved, part of the limb may have to be removed; we will discuss this with you before any such decision.', 'Severe limb injury'),
    ],
  },
  visits: {
    pre_op: [{ when: 'At 24–48 hours', purpose: 'Second look in theatre when planned' }],
    post_op: [
      { when: '24–48 hours', schedule: { kind: 'once', startDay: 1, from: 'operation' }, purpose: 'Second look in theatre for contaminated, crush or blast wounds' },
      { when: 'Days 3–5', schedule: { kind: 'once', startDay: 3, from: 'operation' }, purpose: 'Delayed primary closure or grafting once clean' },
    ],
    follow_up: [
      { when: '2 weeks', schedule: { kind: 'once', startDay: 14, from: 'operation' }, purpose: 'Graft or closure check; dressing plan' },
      { when: '6 weeks', schedule: { kind: 'once', startDay: 42, from: 'operation' }, purpose: 'Healing, scar and function; therapy' },
    ],
  },
  handoffs: [
    { label: 'Skin graft review', moduleId: 'skin_graft', phases: ['pre_op'], when: 'Skin loss after debridement' },
    { label: 'NPWT review', moduleId: 'npwt', phases: ['pre_op'], when: 'Bridge to closure or graft' },
    { label: 'Local / regional flap review', moduleId: 'local_regional_flap', phases: ['pre_op'], when: 'Exposed tendon, bone or joint' },
  ],
};

export const traumaticWoundDebridement = traumaModule(spec);
