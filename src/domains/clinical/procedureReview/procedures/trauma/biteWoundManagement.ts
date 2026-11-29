/**
 * Bite wound management — dog, other animal and human bites anywhere, and the
 * clenched-fist ("fight bite") injury over the knuckle.
 *
 * Irrigation and debridement; the closure decision (primary for low-risk
 * facial and limb dog bites; open or delayed for the hand and foot, human
 * bites, punctures and late bites); antibiotics; the rabies exposure category
 * (WHO 2018: vaccine, and rabies immunoglobulin for category III unless
 * previously vaccinated) and the blood-borne-virus assessment after a human
 * bite; fight bites explored in theatre.
 */
import { isOneOf } from '../../core/answers';
import { L, merge } from '../../ruleKit';
import { ns, readWound, regionRisk, structureRisk, traumaModule, type RegionOption, type TraumaModuleSpec } from './shared';

const ID = 'bite_wound_management';
const f = ns(ID);

const REGIONS: RegionOption[] = [
  { value: 'face', label: 'Face', sutureDay: 5, closesPrimarily: true, technique: 'Facial bite: thorough irrigation, minimal debridement and primary closure (the blood supply makes infection uncommon), with antibiotics' },
  { value: 'scalp', label: 'Scalp', sutureDay: 7, closesPrimarily: true, technique: 'Scalp bite: irrigate and close primarily after debridement' },
  { value: 'hand', label: 'Hand / fingers', sutureDay: 10, delayBites: true, technique: 'Hand bite: washout and leave open or loosely approximated; splint and elevate; review at 24–48 hours' },
  { value: 'arm', label: 'Arm / forearm', sutureDay: 10, technique: 'Limb bite (low risk, early, clean dog bite): irrigate, debride and close primarily; leave open if high risk' },
  { value: 'leg', label: 'Leg', sutureDay: 10, technique: 'Limb bite (low risk, early, clean dog bite): irrigate, debride and close primarily; leave open if high risk' },
  { value: 'foot', label: 'Foot', sutureDay: 14, delayBites: true, technique: 'Foot bite: washout, leave open or loosely approximated, elevate' },
  { value: 'trunk', label: 'Trunk', sutureDay: 10, technique: 'Trunk bite: irrigate, debride and close primarily if early and clean' },
  { value: 'genital', label: 'Genitals / perineum', sutureDay: null, technique: 'Genital bite: washout under anaesthesia; absorbable closure where viable; urology for deep injury' },
];

const spec: TraumaModuleSpec = {
  id: ID,
  name: 'Bite wound management (dog, animal, human, fight bite)',
  summary: 'Animal and human bites: irrigation, debridement, closure decision by site and risk, antibiotics, rabies category and post-exposure prophylaxis, blood-borne virus assessment, fight-bite exploration.',
  problemLabel: 'Bite wound',
  regions: REGIONS,
  allBites: true,
  structures: [
    { value: 'mcp_joint', label: 'Over the knuckle (MCP joint) after a punch to the teeth', flag: 'red', flagReason: 'Fight bite: penetrating joint injury until proven otherwise — explore and wash out in theatre; do not close.' },
    { value: 'tendon_sheath', label: 'Flexor sheath infection signs (Kanavel: fusiform swelling, flexed posture, pain on passive extension, sheath tenderness)', flag: 'red', flagReason: 'Flexor tenosynovitis: emergency washout of the sheath and IV antibiotics.' },
    { value: 'puncture', label: 'Deep puncture (cat, monkey teeth)', flag: 'amber', flagReason: 'Deep puncture bite: high infection risk — irrigate, leave open, antibiotics.' },
  ],
  assessFields: [
    { id: f('animal'), label: 'Biting animal / person', kind: 'select', important: true,
      options: [
        { value: 'dog_observable', label: 'Dog, vaccinated against rabies and can be observed for 10 days' },
        { value: 'dog_unknown', label: 'Dog, unvaccinated, stray or unknown', flag: 'red', flagReason: 'Rabies exposure: wash 15 minutes, start vaccine today, rabies immunoglobulin for category III (WHO 2018).' },
        { value: 'cat', label: 'Cat', flag: 'amber', flagReason: 'Cat bites are deep punctures with a high infection rate (Pasteurella); rabies assessment.' },
        { value: 'monkey', label: 'Monkey', flag: 'red', flagReason: 'Monkey bite: rabies (and herpes B for macaques) — post-exposure prophylaxis.' },
        { value: 'bat', label: 'Bat / wild animal', flag: 'red', flagReason: 'Bat or wild animal: always a category III rabies exposure (WHO 2018).' },
        { value: 'human', label: 'Human' },
        { value: 'other', label: 'Other (livestock, rodent)' },
      ] },
    { id: f('exposure'), label: 'WHO rabies exposure category', kind: 'select',
      options: [
        { value: 'I', label: 'I — touching or feeding, licks on intact skin' },
        { value: 'II', label: 'II — nibbling of uncovered skin, minor scratches without bleeding' },
        { value: 'III', label: 'III — bites or scratches through the skin, licks on broken skin or mucosa, bat contact', flag: 'red', flagReason: 'Category III: wound washing, vaccine and rabies immunoglobulin (unless previously fully vaccinated).' },
      ] },
    { id: f('previous_rabies'), label: 'Previous complete rabies vaccination (pre- or post-exposure)', kind: 'select',
      options: [{ value: 'no', label: 'No / unknown' }, { value: 'yes', label: 'Yes, documented' }] },
    { id: f('infected'), label: 'Established infection at presentation', kind: 'select',
      options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes (spreading redness, pus, lymphangitis)', flag: 'amber', flagReason: 'Infected bite: treatment course of antibiotics, culture, open and wash out.' }] },
  ],
  outcomeFields: [
    { id: f('rabies_course'), label: 'Rabies vaccine course', kind: 'select',
      options: [{ value: 'on_schedule', label: 'On schedule / complete' }, { value: 'missed', label: 'Dose missed', flag: 'red', flagReason: 'Missed rabies dose: give it now and continue the schedule — never restart from the beginning.' }, { value: 'not_needed', label: 'Not needed' }] },
  ],
  basis: [
    'WHO. Rabies vaccines: WHO position paper, April 2018 (exposure categories, PEP regimens)',
    'NCDC Nigeria: rabies post-exposure prophylaxis guidance',
    'UKHSA. Guidance on the management of human and animal bites (2020); NICE NG184 (2020)',
    'Rui-feng C et al. Emergency treatment of mammalian bites: primary closure. Ann Emerg Med 2013 (dog bite closure trial)',
  ],
  catalog: {
    educationId: 'TRAUMA-004',
    patientEducationIds: ['laceration', 'infected-wounds'],
  },
  preOp: ctx => {
    if (ctx.phase !== 'pre_op') return null;
    const a = ctx.answers;
    const w = readWound(spec, ctx);
    const animal = a[f('animal')];
    const rabiesRisk = isOneOf(a, f('animal'), 'dog_unknown', 'cat', 'monkey', 'bat', 'other', 'dog_observable');
    const cat3 = isOneOf(a, f('exposure'), 'III') || isOneOf(a, f('animal'), 'bat');
    const prior = isOneOf(a, f('previous_rabies'), 'yes');
    return merge(
      { problem: { treatment: [L('Wash the wound with soap and running water for 15 minutes, then irrigate with saline; debride devitalised tissue; photograph', 'First aid for every bite (WHO 2018)', 'urgent')] } },
      rabiesRisk && !isOneOf(a, f('exposure'), 'I') && { problem: { treatment: [L(prior
        ? 'Previously vaccinated: 2 rabies vaccine booster doses (days 0 and 3); no rabies immunoglobulin'
        : cat3
          ? 'Category III: rabies vaccine course started today AND rabies immunoglobulin infiltrated into and around the wound (rest IM away from the vaccine site)'
          : 'Category II: rabies vaccine course started today (no immunoglobulin)',
      `${animal ? String(animal).replace(/_/g, ' ') : 'Animal'} bite${isOneOf(a, f('animal'), 'dog_observable') ? ' — the vaccine may be stopped if the dog stays healthy through 10 days of observation' : ''} (WHO 2018)`, 'urgent')] } },
      isOneOf(a, f('animal'), 'monkey') && { problem: { referrals: [L('Infectious diseases advice on herpes B (macaques) post-exposure prophylaxis', 'Monkey bite')] } },
      w.structures.includes('mcp_joint') && { problem: {
        treatment: [L('Fight bite: exploration and washout of the MCP joint in theatre, extensor tendon inspected through the range; leave open; IV co-amoxiclav', 'Clenched-fist injury (BSSH; IDSA 2014)', 'urgent')],
        investigations: [L('X-ray of the hand: tooth fragment, metacarpal head fracture', 'Fight bite')],
      } },
      w.structures.includes('tendon_sheath') && { problem: { treatment: [L('Flexor sheath washout in theatre (proximal and distal incisions), IV antibiotics, early movement', 'Kanavel signs after a bite', 'urgent')] } },
      isOneOf(a, f('infected'), 'yes') && { problem: {
        treatment: [L('Infected bite: open and wash out; treatment course of co-amoxiclav 5–7 days (IV if spreading or systemic)', 'Established infection', 'urgent')],
        investigations: [L('Swab the wound (aerobic and anaerobic culture) before antibiotics', 'Infected bite')],
      } },
    );
  },
  followUp: ctx => {
    if (ctx.phase !== 'follow_up') return null;
    return isOneOf(ctx.answers, f('rabies_course'), 'missed')
      ? { problem: { treatment: [L('Give the missed rabies dose now and continue the schedule (do not restart)', 'Missed rabies vaccine dose (WHO 2018)', 'urgent')] } }
      : null;
  },
  consent: {
    procedureName: 'Cleaning and treatment of a bite wound',
    risks: [
      { name: 'Infection of the bite', description: 'Bites carry germs from the mouth; infection is more common than after other cuts, especially on the hand, and may need further washing out in theatre' },
      { name: 'Wound left open', description: 'To lower the risk of infection, a bite on the hand or foot, a human bite or a late bite may be left open and closed a few days later, or allowed to heal by itself' },
      { name: 'Rabies', description: 'Rabies is fatal once symptoms start; the vaccine (and sometimes an immunoglobulin injection into the wound) prevents it only if the whole course is completed' },
    ],
    alternatives: ['Dressings only, leaving the wound to heal by itself (larger scar)'],
    riskOfNotTreating: 'An uncleaned bite often becomes infected, and the infection can spread to joints, tendons, bone or the blood; without vaccine after an animal bite, rabies — which is fatal — can develop.',
    additionalProcedures: ['Washout of a joint or tendon sheath in theatre', 'Delayed closure or a skin graft'],
    counsellingTopics: ['Complete every rabies vaccine dose on the dates given', 'Report the animal and keep it observed for 10 days if possible', 'Come back the same day if the bite becomes red, swollen or painful'],
    modifiers: [
      regionRisk(ID, 'hand', ['hand'], 'Because the bite is on the hand, infection can spread quickly to the joints and tendons; the wound is usually left open and you must keep the hand raised.', 'Hand bite'),
      regionRisk(ID, 'face', ['face', 'scalp'], 'Because the bite is on the face, it is usually stitched straight away to give the best scar; antibiotics lower the infection risk.', 'Facial bite'),
      structureRisk(ID, 'fight', ['mcp_joint'], 'Because the tooth may have entered the knuckle joint, an operation to wash out the joint is needed; joint infection can cause lasting stiffness.', 'Fight bite'),
      { id: `${ID}_human`, when: c => isOneOf(c.answers, f('animal'), 'human') || isOneOf(c.answers, `${ID}.mechanism`, 'human_bite'), text: 'Because this is a human bite, blood tests (hepatitis B, hepatitis C, HIV) and preventive treatment may be offered.', why: 'Human bite' },
    ],
  },
  visits: {
    pre_op: [{ when: 'In 24–48 hours', purpose: 'Bite wound check for infection' }],
    post_op: [
      { when: '24–48 hours', schedule: { kind: 'once', startDay: 1, from: 'operation' }, purpose: 'Bite wound check for infection' },
      { when: 'Day 3', schedule: { kind: 'once', startDay: 3, from: 'operation' }, purpose: 'Delayed primary closure decision; rabies vaccine dose as scheduled' },
    ],
    follow_up: [
      { when: 'Day 7', schedule: { kind: 'once', startDay: 7, from: 'operation' }, purpose: 'Rabies vaccine dose as scheduled; wound review' },
      { when: 'Day 10–14', schedule: { kind: 'once', startDay: 10, from: 'operation' }, purpose: 'Suture removal; scar and function' },
    ],
  },
  handoffs: [
    { label: 'Hand wound repair review', moduleId: 'hand_wound_repair', phases: ['pre_op'], when: 'Bite to the hand with a structure injury' },
    { label: 'Facial laceration repair review', moduleId: 'facial_laceration_repair', phases: ['pre_op'], when: 'Facial bite needing landmark repair' },
  ],
};

export const biteWoundManagement = traumaModule(spec);
