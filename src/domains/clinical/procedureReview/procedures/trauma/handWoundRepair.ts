/**
 * Hand wound repair — lacerations of the dorsum, palm, fingers and thumb;
 * nail bed repair; fingertip injuries by Allen zone (dressings,
 * terminalisation, V-Y / cross-finger / thenar / homodigital flaps).
 *
 * Divided tendons and nerves go to the Tendon repair and Nerve repair reviews
 * (their own catalogue entries link there); this module covers the skin, the
 * nail and the tip, the screening examination that finds those injuries, and
 * the hand-specific rehabilitation and risks (stiffness, cold intolerance,
 * neuroma, nail deformity).
 */
import { chosen, isOneOf } from '../../core/answers';
import { G, L, merge } from '../../ruleKit';
import { ns, readWound, regionRisk, traumaModule, type RegionOption, type TraumaModuleSpec } from './shared';

const ID = 'hand_wound_repair';
const f = ns(ID);

const REGIONS: RegionOption[] = [
  { value: 'dorsum', label: 'Back of the hand (dorsum)', sutureDay: 10, technique: 'Dorsum of the hand: check every extensor (extensor lag against resistance) before closing; simple or mattress sutures' },
  { value: 'palm', label: 'Palm', sutureDay: 10, technique: 'Palm: check the flexors (FDS and FDP of each finger) and digital nerves before closing; simple sutures, avoid crossing creases at right angles' },
  { value: 'finger', label: 'Finger', sutureDay: 10, technique: 'Finger: digital block; check FDS, FDP, extensor and both digital nerves; close the skin only (no deep sutures)' },
  { value: 'thumb', label: 'Thumb', sutureDay: 10, technique: 'Thumb: check FPL, EPL and both digital nerves; close the skin' },
  { value: 'fingertip', label: 'Fingertip (pulp / tip loss)', sutureDay: 10, technique: 'Fingertip: by Allen zone — dressings (zone 1; zone 2 in a child), local flap (V-Y, cross-finger, thenar, homodigital) or terminalisation' },
  { value: 'nail_bed', label: 'Nail bed / nail', sutureDay: null, technique: 'Nail bed: remove the nail, repair the bed with 6/0 absorbable sutures or tissue glue, replace the nail (or a splint) under the nail fold' },
  { value: 'several', label: 'Several digits', sutureDay: 10, technique: 'Several digits: examine and record each digit separately; repair in order of priority (perfusion, tendon, nerve, skin)' },
];
const pick = (...values: string[]) => ({ field: f('region'), equals: values });

const spec: TraumaModuleSpec = {
  id: ID,
  name: 'Hand wound repair (hand, finger, fingertip, nail bed)',
  summary: 'Lacerations of the hand and fingers, nail bed repair and fingertip injuries by Allen zone; screening for tendon, nerve and vessel injury; hand therapy and hand-specific risks.',
  problemLabel: 'Hand wound',
  regions: REGIONS,
  hand: true,
  structures: [
    { value: 'devascularised', label: 'Digit pale, white, blue or without capillary refill', flag: 'red', flagReason: 'Devascularised digit: emergency exploration and revascularisation / replantation.' },
    { value: 'nail_bed', label: 'Nail bed laceration / nail avulsed / subungual haematoma over 50%' },
    { value: 'pulp_loss', label: 'Pulp / tip tissue loss' },
  ],
  assessFields: [
    { id: f('allen'), label: 'Fingertip injury level (Allen)', kind: 'select', showWhen: pick('fingertip', 'nail_bed', 'several'),
      options: [
        { value: '1', label: 'Zone 1 — pulp only, distal to the bone' },
        { value: '2', label: 'Zone 2 — distal phalanx exposed, nail bed involved' },
        { value: '3', label: 'Zone 3 — through the lunula / proximal nail bed' },
        { value: '4', label: 'Zone 4 — proximal to the nail fold', flag: 'amber', flagReason: 'Zone 4 amputation: consider replantation (thumb, multiple digits, child) — microsurgical opinion.' },
        { value: 'none', label: 'No amputation' },
      ] },
    { id: f('cascade'), label: 'Finger cascade at rest', kind: 'select',
      options: [{ value: 'normal', label: 'Normal cascade' }, { value: 'extended', label: 'A finger lies straighter than the others', flag: 'amber', flagReason: 'Broken cascade: flexor tendon division until proven otherwise.' }] },
    { id: f('sensation'), label: 'Sensation of each digit (two-point discrimination / light touch, radial and ulnar side)', kind: 'select',
      options: [{ value: 'normal', label: 'Normal' }, { value: 'reduced', label: 'Reduced on one side of a digit', flag: 'amber', flagReason: 'Reduced digital sensation: digital nerve injury — microsurgical repair.' }] },
    { id: f('xray'), label: 'X-ray of the hand / digit', kind: 'select',
      options: [{ value: 'not_done', label: 'Not done' }, { value: 'normal', label: 'Normal' }, { value: 'fracture', label: 'Fracture (tuft or other)' }, { value: 'foreign_body', label: 'Foreign body' }] },
    { id: f('rings'), label: 'Rings removed', kind: 'boolean' },
  ],
  repairFields: [
    { id: f('flap'), label: 'Flap used', kind: 'select', showWhen: { field: f('closure'), equals: ['flap'] },
      options: [
        { value: 'v_y', label: 'V-Y advancement (Atasoy / Kutler)' },
        { value: 'cross_finger', label: 'Cross-finger flap (division at 2–3 weeks)' },
        { value: 'thenar', label: 'Thenar flap (division at 2–3 weeks)' },
        { value: 'homodigital', label: 'Homodigital island flap' },
        { value: 'moberg', label: 'Moberg advancement (thumb)' },
      ] },
    { id: f('splint'), label: 'Splint applied', kind: 'boolean' },
  ],
  outcomeFields: [
    { id: f('stiffness'), label: 'Finger movement', kind: 'select',
      options: [{ value: 'full', label: 'Full fist and full extension' }, { value: 'reduced', label: 'Reduced', flag: 'amber', flagReason: 'Stiffness after a hand wound: hand therapy now; look for a missed tendon injury or adhesion.' }] },
    { id: f('tip'), label: 'Fingertip', kind: 'multiselect',
      options: [
        { value: 'none', label: 'No problem' },
        { value: 'hypersensitive', label: 'Tender / hypersensitive tip' },
        { value: 'cold', label: 'Cold intolerance' },
        { value: 'neuroma', label: 'Painful lump with tingling (neuroma)', flag: 'amber', flagReason: 'Painful neuroma: desensitisation; excision and burial if it persists.' },
        { value: 'nail', label: 'Split, ridged or hooked nail' },
      ] },
  ],
  complications: [
    { value: 'flap_congested', label: 'Flap dusky or congested', flag: 'amber', flagReason: 'Flap compromise: loosen the dressing and sutures, elevate; review in theatre if not improving.' },
  ],
  basis: [
    'Allen MJ. Conservative management of finger tip injuries in adults. Hand 1980;12:257-65',
    'British Society for Surgery of the Hand (BSSH): Standards of care in hand trauma (2021)',
    'Lalonde DH. Wide-awake hand surgery (WALANT); Lalonde D et al. J Hand Surg Am 2005 (adrenaline in fingers)',
    'Zook EG. Nail bed injuries. Hand Clin 1985; Strauch RJ et al. Tissue adhesive vs sutures for nail bed repair, J Hand Surg Am 2008',
  ],
  catalog: {
    educationId: 'TRAUMA-003',
    patientEducationIds: ['laceration', 'hand-surgery'],
  },
  preOp: ctx => {
    if (ctx.phase !== 'pre_op') return null;
    const a = ctx.answers;
    const w = readWound(spec, ctx);
    const zone = a[f('allen')];
    const tipOrNail = w.region?.value === 'fingertip' || w.region?.value === 'nail_bed' || w.structures.includes('nail_bed') || w.structures.includes('pulp_loss');
    return merge(
      w.structures.includes('devascularised') && { problem: { treatment: [L('Devascularised digit: emergency exploration with digital artery repair or vein graft; replantation for the thumb, several digits or a child (Nerve repair / replantation review)', 'Digit not perfused', 'urgent')] } },
      zone === '1' && { problem: { treatment: [L('Allen zone 1: dressings and healing by secondary intention (or a composite graft in a young child); a full-thickness graft only for a large pulp defect', 'Fingertip zone 1')] } },
      zone === '2' && { problem: { treatment: [L('Allen zone 2: V-Y advancement or cross-finger flap to keep length, or terminalisation with bone trimmed for a tension-free closure; nail-bed repair', 'Fingertip zone 2 (exposed distal phalanx)')] } },
      zone === '3' && { problem: { treatment: [L('Allen zone 3: terminalisation with ablation of the remaining nail matrix (to prevent a hook nail), or a flap to keep length for the thumb and index', 'Fingertip zone 3 (through the lunula)')] } },
      zone === '4' && { problem: { referrals: [L('Allen zone 4: replantation opinion (thumb, several digits, child) — keep the part wrapped in saline gauze in a bag on ice, never directly on ice; otherwise terminalisation', 'Amputation proximal to the nail fold', 'urgent')] } },
      (w.structures.includes('nail_bed') || w.region?.value === 'nail_bed') && { problem: { treatment: [L('Nail bed repair: remove the nail, repair with 6/0 absorbable sutures or tissue glue, splint the nail fold with the cleaned nail (or foil) for about 3 weeks', 'Nail bed injury (Zook; Strauch 2008)')] } },
      isOneOf(a, f('cascade'), 'extended') && !w.structures.includes('tendon') && { problem: { treatment: [L('Flexor tendon repair in theatre (Tendon repair review) — the broken cascade shows a division', 'Finger held straighter than the others')] } },
      isOneOf(a, f('sensation'), 'reduced') && !w.structures.includes('nerve') && { problem: { treatment: [L('Digital nerve exploration and microsurgical repair (Nerve repair review)', 'Reduced digital sensation')] } },
      (tipOrNail || isOneOf(a, f('mechanism'), 'crush')) && (!a[f('xray')] || isOneOf(a, f('xray'), 'not_done')) && { problem: { investigations: [L('X-ray of the digit (tuft fracture, foreign body); a nail-bed injury with a fracture is an open fracture', 'Fingertip / nail-bed or crush injury')] } },
      isOneOf(a, f('xray'), 'fracture') && tipOrNail && { general: [G('Antibiotic prophylaxis and infection', L('Open distal phalanx fracture under a nail-bed injury: a short course of oral antibiotics is reasonable; repair of the nail bed reduces the fracture', 'Tuft fracture with nail-bed injury'))] },
      a[f('rings')] !== true && { problem: { treatment: [L('Remove rings from the injured hand now (cut them off if needed) before swelling', 'Swelling makes a ring a tourniquet')] } },
      { general: [G('Rehabilitation (physiotherapy / OT)', L('Elevate in a high sling for 48 hours; move the uninjured joints from day 1; splint only the repaired part; hand therapy if stiff at the first review', 'Hand oedema and stiffness come quickly (BSSH)'))] },
    );
  },
  followUp: ctx => {
    if (ctx.phase !== 'follow_up') return null;
    const a = ctx.answers;
    const tip = chosen(a, f('tip'));
    return merge(
      isOneOf(a, f('stiffness'), 'reduced') && { general: [G('Rehabilitation (physiotherapy / OT)', L('Hand therapy: active and passive range, oedema control, scar massage; re-examine for a missed tendon injury', 'Finger stiffness'))] },
      (tip.includes('hypersensitive') || tip.includes('cold')) && { general: [G('Rehabilitation (physiotherapy / OT)', L('Desensitisation programme (textures, tapping, massage); cold intolerance usually improves over 1–2 years', 'Tender or cold-sensitive tip'))] },
      tip.includes('neuroma') && { problem: { treatment: [L('Neuroma: desensitisation; excision and burial of the nerve end in muscle or bone if it persists', 'Painful neuroma')] } },
      tip.includes('nail') && { problem: { treatment: [L('Nail deformity: wait for a full nail cycle (about 6 months); nail-bed revision or matrix ablation if troublesome', 'Nail deformity')] } },
    );
  },
  postOp: ctx => {
    if (ctx.phase !== 'post_op') return null;
    const a = ctx.answers;
    return merge(
      chosen(a, f('complication')).includes('flap_congested') && { problem: { treatment: [L('Loosen the dressing and any tight sutures, elevate; return to theatre if the flap does not pink up', 'Flap compromise', 'urgent')] } },
      isOneOf(a, f('flap'), 'cross_finger', 'thenar') && { problem: { treatment: [L('Plan flap division and inset at 2–3 weeks; move the uninvolved fingers meanwhile', 'Two-stage flap')] } },
    );
  },
  consent: {
    procedureName: 'Cleaning and repair of a hand or finger injury',
    risks: [
      { name: 'Stiffness', description: 'The finger or hand can become stiff, especially after a crush; exercises and hand therapy are part of the treatment' },
      { name: 'Cold sensitivity and tender fingertip', description: 'The finger can ache in the cold and the tip can be tender for a year or two' },
      { name: 'Painful nerve end (neuroma)', description: 'A small cut nerve can form a tender lump that tingles when knocked' },
      { name: 'Nail deformity', description: 'After a nail-bed or tip injury the nail can grow split, ridged or curved' },
      { name: 'Complex regional pain syndrome', description: 'Rarely, pain, swelling and stiffness out of proportion to the injury' },
    ],
    additionalProcedures: ['Repair of a tendon, nerve or artery found divided', 'A local flap or skin graft to cover the fingertip', 'Shortening of the finger bone to close the tip (terminalisation)'],
    counsellingTopics: ['Keep the hand raised above the heart for 48 hours', 'Move the fingers that are not injured from the first day', 'Remove rings'],
    modifiers: [
      regionRisk(ID, 'tip', ['fingertip'], 'Because the fingertip is injured, the finger may end up slightly shorter, and the tip can stay numb, tender or sensitive to cold.', 'Fingertip injury'),
      regionRisk(ID, 'nail', ['nail_bed'], 'Because the nail bed is injured, the new nail (which takes about 6 months to grow) may be split, ridged or curved.', 'Nail bed injury'),
      { id: `${ID}_flap2`, when: c => isOneOf(c.answers, f('flap'), 'cross_finger', 'thenar'), text: 'A cross-finger or thenar flap keeps two fingers (or the finger and palm) joined for 2–3 weeks; a second small operation separates them.', why: 'Two-stage flap' },
    ],
  },
  visits: {
    pre_op: [{ when: 'Within 3–5 days', purpose: 'Wound check and start of hand movement' }],
    post_op: [
      { when: 'Days 3–5', schedule: { kind: 'once', startDay: 3, from: 'operation' }, purpose: 'Wound check, dressing reduced, hand movement started' },
      { when: 'Day 10–14', schedule: { kind: 'once', startDay: 10, from: 'operation' }, purpose: 'Suture removal; hand therapy if stiff' },
    ],
    follow_up: [
      { when: '6 weeks', schedule: { kind: 'once', startDay: 42, from: 'operation' }, purpose: 'Range of motion, tip sensitivity, return to work' },
      { when: '6 months', schedule: { kind: 'once', startDay: 180, from: 'operation' }, purpose: 'Nail regrowth, cold intolerance and scar' },
    ],
  },
  handoffs: [
    { label: 'Local / regional flap review', moduleId: 'local_regional_flap', phases: ['pre_op'], when: 'Tip or dorsal skin loss needing a flap' },
  ],
};

export const handWoundRepair = traumaModule(spec);
