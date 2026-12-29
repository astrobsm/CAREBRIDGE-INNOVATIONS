/**
 * Open fracture review — a condition review (owner request 28 Dec
 * 2026; owner-confirmed 29 Dec 2026). Opened from "Open with this patient".
 *
 * Reused, not copied: the BOAST 4 antibiotic engine of the tendon reviews
 * (limb_hand_burns/tendonAntibiotics.ts — co-amoxiclav IV within 1 hour,
 * clindamycin for a penicillin allergy, until cover, no longer than 72
 * hours; owner-confirmed doses), the core tetanus question, the shared
 * condition outputs (Caprini with lower-limb immobilisation, fluids,
 * nutrition, paracetamol), the debridement, flap, NPWT and amputation
 * modules (handoffs) and the review governance. New here (owner-confirmed 29 Dec 2026): the
 * Gustilo-Anderson grade, the BOAST first-aid and timing lines (debridement
 * immediately / 12 / 24 hours, cover within 72 hours, revascularisation),
 * the fracture-related infection follow-up, MESS (Johansen 1990) as a guide
 * only, the codes and the must-not-miss list.
 */
import type { EncounterAnswers, EncounterSection } from '../../../data/encounterModel';
import type { ComputedScore, PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { chosen, isOneOf, numOf } from '../../core/answers';
import { G, L, P, merge } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis } from '../../condition/types';
import type { ConditionInputs } from '../../condition/inputs';
import { withGovernance, type MustNotMiss } from '../../governance';
import { theatrePlannedField } from '../../core/diabeticWoundBundle';
import { tendonAbxReason, tendonAntibiotics } from '../limb_hand_burns/tendonAntibiotics';

export const OPEN_FRACTURE_REVIEW_ID = 'open_fracture_review';
const ID = OPEN_FRACTURE_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'BOAST 4 open fractures (BOA/BAPRAS 2017); NICE NG37 fractures (complex) 2016; Gustilo & Anderson 1976/1984';
const why = (t: string) => `${t} (${BASIS})`;

// ── Questions ───────────────────────────────────────────────────────────────

export type Bone = 'femur' | 'tibia' | 'fibula' | 'ankle' | 'humerus' | 'radius' | 'ulna' | 'radius_ulna' | 'hand' | 'foot' | 'other';
export type Gustilo = 'I' | 'II' | 'IIIA' | 'IIIB' | 'IIIC';
const LOWER: Bone[] = ['femur', 'tibia', 'fibula', 'ankle', 'foot'];

const boneOf = (a: EncounterAnswers): Bone | null => {
  const v = a[f('bone')];
  return typeof v === 'string' && ['femur', 'tibia', 'fibula', 'ankle', 'humerus', 'radius', 'ulna', 'radius_ulna', 'hand', 'foot', 'other'].includes(v) ? v as Bone : null;
};
export const gustiloOf = (a: EncounterAnswers): Gustilo | null => {
  const v = a[f('gustilo')];
  return v === 'I' || v === 'II' || v === 'IIIA' || v === 'IIIB' || v === 'IIIC' ? v : null;
};

export type FractureStage = 'awaiting_debridement' | 'awaiting_cover' | 'covered' | 'outpatient';
const stageOf = (a: EncounterAnswers): FractureStage | null => {
  const v = a[f('stage')];
  return v === 'awaiting_debridement' || v === 'awaiting_cover' || v === 'covered' || v === 'outpatient' ? v : null;
};
/** Before debridement: the stage says so, or (first review) it is not yet recorded — the urgent steps show. */
const acute = (ctx: PlanContext) => stageOf(ctx.answers) === 'awaiting_debridement' || (ctx.phase === 'wound_review' && stageOf(ctx.answers) == null);

const STAGE_FIELD = {
  id: f('stage'), label: 'Where the patient is', kind: 'select' as const, important: true,
  options: [
    { value: 'awaiting_debridement', label: 'Not yet debrided (presenting now)', flag: 'red' as const, flagReason: 'Open fracture: antibiotics within 1 hour, debridement within 12–24 hours.' },
    { value: 'awaiting_cover', label: 'Debrided and stabilised, awaiting soft-tissue cover' },
    { value: 'covered', label: 'Covered (closed, grafted or flap), in hospital' },
    { value: 'outpatient', label: 'Healing, seen in clinic' },
  ],
};

const INJURY: EncounterSection = {
  id: f('injury'),
  title: 'The open fracture',
  intent: 'Life before limb (ATLS). Photograph the wound once, cover it and splint the limb; do not irrigate or probe it in the emergency department.',
  fields: [
    STAGE_FIELD,
    // Owner 29 Dec 2026: pentoxifylline (diabetic set) is held only when theatre is planned.
    theatrePlannedField(ID, a => {
      const s = stageOf(a as EncounterAnswers);
      return s === 'awaiting_debridement' || s === 'awaiting_cover' ? 'yes' : s === 'covered' || s === 'outpatient' ? 'no' : undefined;
    }),
    {
      id: f('bone'), label: 'Bone', kind: 'select', important: true,
      options: [
        { value: 'femur', label: 'Femur (shaft)' }, { value: 'tibia', label: 'Tibia (shaft, with or without the fibula)' }, { value: 'fibula', label: 'Fibula only' },
        { value: 'ankle', label: 'Ankle' }, { value: 'humerus', label: 'Humerus (shaft)' }, { value: 'radius', label: 'Radius' }, { value: 'ulna', label: 'Ulna' },
        { value: 'radius_ulna', label: 'Radius and ulna' }, { value: 'hand', label: 'Hand (metacarpal or finger)' }, { value: 'foot', label: 'Foot (metatarsal)' }, { value: 'other', label: 'Other bone' },
      ],
    },
    { id: f('side'), label: 'Side', kind: 'select', important: true, options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
    { id: f('hours_since'), label: 'Hours since the injury', kind: 'number', unit: 'hours', min: 0, max: 2000, important: true },
    {
      id: f('abx_status'), label: 'First antibiotic dose', kind: 'select', important: true,
      options: [
        { value: 'within_1h', label: 'Given within 1 hour of injury' },
        { value: 'later', label: 'Given, but later than 1 hour', flag: 'amber', flagReason: 'Antibiotic later than 1 hour: infection risk is higher.' },
        { value: 'not_yet', label: 'Not given yet', flag: 'red', flagReason: 'No antibiotic yet: give it now.' },
      ],
    },
    { id: f('mechanism'), label: 'Energy of the injury', kind: 'select', important: true, options: [{ value: 'low', label: 'Low energy (simple fall, twist)' }, { value: 'high', label: 'High energy (road traffic, fall from height, crush, gunshot)', flag: 'amber', flagReason: 'High-energy injury: debridement within 12 hours.' }] },
    {
      id: f('contamination'), label: 'Contamination', kind: 'select', important: true,
      options: [
        { value: 'clean', label: 'Clean' }, { value: 'moderate', label: 'Some dirt' },
        { value: 'gross', label: 'Gross: farmyard, marine, sewage or soil', flag: 'red', flagReason: 'Gross contamination: immediate debridement.' },
      ],
    },
    {
      id: f('gustilo'), label: 'Gustilo-Anderson grade (provisional until debridement)', kind: 'select', important: true,
      options: [
        { value: 'I', label: 'I: wound under 1 cm, clean' }, { value: 'II', label: 'II: wound 1–10 cm, little soft-tissue damage' },
        { value: 'IIIA', label: 'IIIA: extensive soft-tissue damage, bone still covered', flag: 'amber', flagReason: 'Gustilo III.' },
        { value: 'IIIB', label: 'IIIB: bone exposed, needs a flap', flag: 'red', flagReason: 'Gustilo IIIB: flap cover within 72 hours (orthoplastic).' },
        { value: 'IIIC', label: 'IIIC: arterial injury needing repair', flag: 'red', flagReason: 'Gustilo IIIC: vascular surgery now.' },
        { value: 'provisional', label: 'Not yet graded (graded at debridement)' },
      ],
    },
    { id: f('pulses'), label: 'Pulses beyond the fracture', kind: 'select', important: true, options: [{ value: 'present', label: 'Present' }, { value: 'reduced', label: 'Reduced or Doppler only', flag: 'amber', flagReason: 'Reduced pulse: re-check after realignment; vascular opinion.' }, { value: 'absent', label: 'Absent', flag: 'red', flagReason: 'Absent pulse: vascular surgery now; revascularise within 3–4 hours.' }] },
    { id: f('sensation'), label: 'Sensation and movement beyond the fracture', kind: 'select', important: true, options: [{ value: 'normal', label: 'Normal' }, { value: 'reduced', label: 'Reduced', flag: 'amber', flagReason: 'Nerve deficit: record it before any surgery.' }, { value: 'absent', label: 'Absent', flag: 'red', flagReason: 'Absent sensation: nerve injury or ischaemia.' }] },
    { id: f('compartment'), label: 'Compartment syndrome signs (pain on passive stretch, tense, pain out of proportion)', kind: 'select', important: true, options: [{ value: 'none', label: 'None' }, { value: 'signs', label: 'Present', flag: 'red', flagReason: 'Compartment syndrome: fasciotomy now.' }] },
    {
      id: f('first_aid'), label: 'Done already (tick all)', kind: 'multiselect',
      options: [{ value: 'none', label: 'None yet' }, { value: 'photographed', label: 'Wound photographed' }, { value: 'saline_dressing', label: 'Saline-soaked gauze and a film dressing' }, { value: 'splinted', label: 'Limb splinted and realigned' }, { value: 'xray', label: 'X-rays (joint above and below)' }],
    },
    { id: f('other_injuries'), label: 'Other injuries (primary survey)', kind: 'select', important: true, options: [{ value: 'none_found', label: 'Primary survey done: none found' }, { value: 'present', label: 'Other injuries found', flag: 'red', flagReason: 'Other injuries: trauma team; life before limb.' }, { value: 'not_assessed', label: 'Not yet assessed', flag: 'amber', flagReason: 'Primary survey first.' }] },
    { id: f('joint'), label: 'Wound into a joint (open joint)', kind: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes', flag: 'amber', flagReason: 'Open joint: washout in theatre; CT for the joint surface.' }, { value: 'unsure', label: 'Not sure' }] },
  ],
};

const MESS: EncounterSection = {
  id: f('mess'),
  title: 'Mangled limb (MESS) and the plan',
  detail: true,
  intent: 'MESS is a guide for a mangled limb, never the decision: salvage or amputation is decided by two senior surgeons (orthopaedic and plastic) together, with the patient.',
  fields: [
    { id: f('mess_energy'), label: 'Skeletal / soft-tissue injury', kind: 'select', options: [{ value: '1', label: 'Low energy (stab, simple fracture)' }, { value: '2', label: 'Medium (open or multiple fractures)' }, { value: '3', label: 'High (shotgun, crush)' }, { value: '4', label: 'Very high (as 3 with gross contamination)' }] },
    { id: f('mess_ischaemia'), label: 'Limb ischaemia', kind: 'select', options: [{ value: '0', label: 'None' }, { value: '1', label: 'Pulse reduced, perfusion normal' }, { value: '2', label: 'Pulseless, paraesthesia, slow capillary refill' }, { value: '3', label: 'Cool, paralysed, numb' }] },
    { id: f('mess_ischaemia_6h'), label: 'Ischaemia for more than 6 hours', kind: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }] },
    { id: f('mess_shock'), label: 'Shock', kind: 'select', options: [{ value: '0', label: 'Systolic BP always over 90' }, { value: '1', label: 'Hypotension that responded to fluids' }, { value: '2', label: 'Persistent hypotension' }] },
    { id: f('fixation'), label: 'Fixation plan', kind: 'select', options: [{ value: 'temporary', label: 'Temporary external fixator' }, { value: 'definitive', label: 'Definitive fixation (nail, plate, frame)' }, { value: 'undecided', label: 'Not decided' }] },
    { id: f('cover'), label: 'Soft-tissue cover plan', kind: 'select', options: [{ value: 'direct', label: 'Direct closure' }, { value: 'graft', label: 'Skin graft' }, { value: 'local_flap', label: 'Local flap' }, { value: 'free_flap', label: 'Free flap' }, { value: 'undecided', label: 'Not decided' }] },
    { id: f('centre'), label: 'Orthoplastic care', kind: 'select', options: [{ value: 'here', label: 'Available here (orthopaedics and plastics together)' }, { value: 'transfer', label: 'Not here: transfer needed', flag: 'amber', flagReason: 'Transfer to an orthoplastic centre within 24 hours, before definitive fixation.' }] },
  ],
};

const FU: EncounterSection = {
  id: f('fu'),
  title: 'Since the injury',
  fields: [
    STAGE_FIELD,
    { id: f('days_since'), label: 'Days since the injury', kind: 'number', unit: 'days', min: 0, max: 3650, important: true },
    {
      id: f('fri_signs'), label: 'Signs of fracture-related infection (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'sinus', label: 'Sinus, fistula or wound breakdown over the implant or bone', flag: 'red', flagReason: 'Confirmatory sign of fracture-related infection.' },
        { value: 'pus', label: 'Pus from the wound', flag: 'red', flagReason: 'Confirmatory sign of fracture-related infection.' },
        { value: 'drainage', label: 'New or persistent wound drainage', flag: 'amber', flagReason: 'Suggestive of fracture-related infection.' },
        { value: 'redness_pain', label: 'New redness, swelling, warmth or pain', flag: 'amber', flagReason: 'Suggestive of fracture-related infection.' },
        { value: 'fever', label: 'Fever or rising CRP', flag: 'amber', flagReason: 'Suggestive of fracture-related infection.' },
      ],
    },
    { id: f('cover_status'), label: 'Skin cover (closure, graft or flap)', kind: 'select', options: [{ value: 'healed', label: 'Healed' }, { value: 'healing', label: 'Healing' }, { value: 'partial_loss', label: 'Partial loss', flag: 'amber', flagReason: 'Partial loss of cover: plastic surgery review.' }, { value: 'failed', label: 'Failed: bone or plate exposed', flag: 'red', flagReason: 'Exposed bone or metal: plastic surgery review this week.' }, { value: 'not_yet', label: 'Not covered yet' }] },
    { id: f('union'), label: 'Bone healing (X-ray)', kind: 'select', options: [{ value: 'too_early', label: 'Too early to say' }, { value: 'progressing', label: 'Progressing' }, { value: 'delayed', label: 'Delayed', flag: 'amber', flagReason: 'Delayed union: look for infection and instability.' }, { value: 'nonunion', label: 'Not uniting (nonunion)', flag: 'red', flagReason: 'Nonunion: exclude infection before any revision.' }] },
    { id: f('weight_bearing'), label: 'Weight bearing / use', kind: 'select', options: [{ value: 'none', label: 'Not yet' }, { value: 'partial', label: 'Partial' }, { value: 'full', label: 'Full' }] },
  ],
};

// ── MESS (Johansen 1990) — a guide only ────────────────────────────────────

export function messPoints(a: EncounterAnswers, age: number | null): { total: number | null; missing: string[] } {
  const missing: string[] = [];
  const n = (id: string, label: string) => { const v = a[f(id)]; if (typeof v !== 'string' || v === '') { missing.push(label); return 0; } return Number(v); };
  const energy = n('mess_energy', 'Skeletal / soft-tissue injury');
  const isch = n('mess_ischaemia', 'Limb ischaemia');
  const shock = n('mess_shock', 'Shock');
  if (age == null) missing.push('Age (record the date of birth)');
  if (isch > 0 && !isOneOf(a, f('mess_ischaemia_6h'), 'yes', 'no')) missing.push('Ischaemia for more than 6 hours');
  if (missing.length) return { total: null, missing };
  const ageP = age! < 30 ? 0 : age! <= 50 ? 1 : 2;
  return { total: energy + isch * (isOneOf(a, f('mess_ischaemia_6h'), 'yes') ? 2 : 1) + shock + ageP, missing: [] };
}

const mangled = (a: EncounterAnswers) => isOneOf(a, f('gustilo'), 'IIIB', 'IIIC') || isOneOf(a, f('pulses'), 'absent');

export const messScore: ScoreRule = ({ phase, answers, patient }): ComputedScore | null => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  if (!mangled(answers) && !['mess_energy', 'mess_ischaemia', 'mess_shock'].some(x => typeof answers[f(x)] === 'string')) return null;
  const r = messPoints(answers, patient.ageYears);
  const base = { id: f('mess_score'), name: 'Mangled Extremity Severity Score', abbreviation: 'MESS', max: 14, source: 'Johansen K et al. J Trauma 1990;30:568-573 (a guide, not a decision)' };
  if (r.total == null) return { ...base, total: null, band: null, incomplete: r.missing };
  const high = r.total >= 7;
  return {
    ...base, total: r.total, incomplete: [],
    band: { label: `MESS ${r.total}${high ? ' (7 or more)' : ''}`, level: high ? 'high' : 'moderate', interpretation: 'In the original series 7 or more predicted amputation, but MESS has poor accuracy in later studies: the decision to salvage or amputate is made by two senior surgeons (orthopaedic and plastic) with the patient (BOAST 4).' },
  };
};

// ── Codes (ICD-10-CM, by bone, side and grade) ──────────────────────────────

const GUSTILO_CODES: Partial<Record<Bone, string>> = { femur: 'S72.30', tibia: 'S82.20', fibula: 'S82.40', ankle: 'S82.89', radius: 'S52.30', ulna: 'S52.20' };
const OPEN_ONLY_CODES: Partial<Record<Bone, (side: '1' | '2') => string>> = {
  humerus: s => `S42.30${s}`, hand: s => `S62.9${s}X`, foot: s => `S92.30${s}`,
};

/** The open-fracture codes: initial encounter B (I–II) / C (III); follow-up E / F (routine healing). Bones without a Gustilo split use B / D. */
export function openFractureCodes(bone: Bone | null, side: string | null, gustilo: Gustilo | null, followUp: boolean): string[] | null {
  if (!bone || bone === 'other' || (side !== 'right' && side !== 'left')) return null;
  const s = side === 'right' ? '1' : '2';
  const bones: Bone[] = bone === 'radius_ulna' ? ['radius', 'ulna'] : [bone];
  const out: string[] = [];
  for (const b of bones) {
    const g = GUSTILO_CODES[b];
    if (g) {
      if (!gustilo) return null;
      const iii = gustilo.startsWith('III');
      out.push(`${g}${s}${followUp ? (iii ? 'F' : 'E') : (iii ? 'C' : 'B')}`);
    } else {
      const o = OPEN_ONLY_CODES[b];
      if (!o) return null;
      out.push(`${o(s)}${followUp ? 'D' : 'B'}`);
    }
  }
  return out;
}

export function openFractureDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const bone = boneOf(a);
  const codes = openFractureCodes(bone, typeof a[f('side')] === 'string' ? String(a[f('side')]) : null, gustiloOf(a), ctx.phase === 'follow_up');
  if (codes) return codes.map(code => ({ problem: 'Open fracture', code, primary: true, why: `Open fracture, ${bone?.replace('_', ' and ')}${gustiloOf(a) ? `, Gustilo ${gustiloOf(a)}` : ''}` }));
  const need = !bone ? 'record the bone' : bone === 'other' ? 'code the bone from the full ICD-10-CM list' : !a[f('side')] ? 'record the side' : 'record the Gustilo grade (provisional is fine; it is confirmed at debridement)';
  return [{ problem: 'Open fracture', primary: true, why: need }];
}

// ── Rules ───────────────────────────────────────────────────────────────────

const debridementTiming = (a: EncounterAnswers): { when: string; hours: number | null; immediate: boolean } => {
  if (isOneOf(a, f('contamination'), 'gross') || isOneOf(a, f('pulses'), 'absent') || isOneOf(a, f('gustilo'), 'IIIC')) {
    return { when: 'immediately (gross contamination or vascular compromise)', hours: 0, immediate: true };
  }
  if (isOneOf(a, f('mechanism'), 'high') || isOneOf(a, f('gustilo'), 'IIIA', 'IIIB')) return { when: 'within 12 hours of injury (high-energy injury)', hours: 12, immediate: false };
  return { when: 'within 24 hours of injury', hours: 24, immediate: false };
};

const firstSteps: PlanRule = ctx => {
  if (!acute(ctx)) return null;
  const a = ctx.answers;
  const done = chosen(a, f('first_aid'));
  const treat: RuleLine[] = [];
  const refs: RuleLine[] = [];
  const inv: RuleLine[] = [];
  const mon: RuleLine[] = [];
  const goals: RuleLine[] = [];
  if (ctx.phase === 'wound_review' && stageOf(a) == null) goals.push(L('Record where the patient is (not yet debrided, awaiting cover, covered, clinic): the urgent steps below assume not yet debrided', 'Stage not recorded', 'urgent'));
  if (!isOneOf(a, f('other_injuries'), 'none_found')) treat.push(L('Primary survey (ATLS) first: life before limb; trauma team for other injuries', why('Other injuries'), 'urgent'));
  if (!done.includes('photographed')) treat.push(L('Photograph the wound once (for the record and the receiving team), so the dressing is not lifted again', why('BOAST 4 first aid')));
  if (!done.includes('saline_dressing')) treat.push(L('Remove gross contamination only; cover with saline-soaked gauze and an occlusive film; no irrigation or probing outside theatre', why('BOAST 4 first aid'), 'urgent'));
  if (!done.includes('splinted')) treat.push(L('Realign and splint the limb; re-check pulses and sensation after realignment', why('BOAST 4 first aid'), 'urgent'));
  if (!done.includes('xray')) inv.push(L('X-rays of the whole bone with the joints above and below; CT if the joint surface is involved', why('Imaging')));
  mon.push(L('Neurovascular observations and compartment checks every hour for 24 hours (pain, passive stretch, pulses, sensation)', why('Neurovascular monitoring')));
  const t = debridementTiming(a);
  const h = numOf(a, f('hours_since'));
  const left = t.hours != null && h != null && !t.immediate ? (h >= t.hours ? ' — now overdue' : ` — about ${Math.max(0, Math.round(t.hours - h))} hours left`) : '';
  refs.push(L(`Debridement in theatre by senior orthopaedic and plastic surgeons together, ${t.when}${left}`, why('Debridement timing'), 'urgent'));
  refs.push(L('Definitive soft-tissue cover within 72 hours of injury (a flap for Gustilo IIIB), ideally at the same sitting as definitive fixation', why('Cover within 72 hours'), isOneOf(a, f('gustilo'), 'IIIB') ? 'urgent' : undefined));
  if (isOneOf(a, f('centre'), 'transfer')) refs.push(L('No orthoplastic service here: transfer to an orthoplastic centre within 24 hours, before definitive fixation (temporary fixation and dressing only)', why('Orthoplastic care'), 'urgent'));
  treat.push(L('At debridement and at definitive fixation, add gentamicin 1.5 mg/kg IV to the antibiotic (and vancomycin or teicoplanin at implant insertion), as BOAST 4 sets out; the theatre team confirms the doses', why('Antibiotics in theatre')));
  treat.push(L('NPWT only as a short bridge (under 72 hours) to cover, never instead of it', why('NPWT and open fractures')));
  return { problem: { goals, treatment: treat, referrals: refs, investigations: inv, monitoring: mon } };
};

const threats: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const refs: RuleLine[] = [];
  if (isOneOf(a, f('pulses'), 'absent') || isOneOf(a, f('gustilo'), 'IIIC')) refs.push(L('Vascular injury: vascular surgery now; restore flow (temporary shunt) within 3–4 hours of warm ischaemia, before or with skeletal stabilisation; fasciotomy after revascularisation', why('Vascular injury'), 'urgent'));
  if (isOneOf(a, f('compartment'), 'signs')) refs.push(L('Compartment syndrome: split the splint and dressing to the skin, limb at heart level, measure the pressure if possible, and fasciotomy within 1 hour of the decision', why('Compartment syndrome'), 'urgent'));
  if (isOneOf(a, f('joint'), 'yes')) refs.push(L('Open joint: washout in theatre; CT for the joint surface', why('Open joint')));
  if (mangled(a)) refs.push(L('Mangled limb: salvage or primary amputation decided by two senior surgeons (orthopaedic and plastic) together, documented with photographs and discussed with the patient; MESS is a guide only', why('Mangled limb'), 'urgent'));
  return refs.length ? { problem: { referrals: refs } } : null;
};

const antibiotics = (ctx: PlanContext, i: ConditionInputs): PlanContribution | null => {
  const a = ctx.answers;
  const s = stageOf(a);
  if (!(acute(ctx) || s === 'awaiting_cover')) return null;
  const out = tendonAntibiotics(i, { wound: 'contaminated', openFracture: true });
  // The tendon engine's wash-out line is for a laceration; an open fracture is washed out in theatre only (BOAST 4).
  const pruned = out?.general ? { ...out, general: out.general.map(g => ({ ...g, items: g.items.filter(l => !/^Wash out the wound/.test(l.text)) })) } : out;
  const timing: RuleLine[] = [];
  if (isOneOf(a, f('abx_status'), 'not_yet')) timing.push(L('Give the first antibiotic dose now: it is due within 1 hour of injury', why('Antibiotic timing'), 'urgent'));
  else if (!a[f('abx_status')]) timing.push(L('Record when the first antibiotic dose was given (due within 1 hour of injury)', 'Antibiotic timing not recorded', 'urgent'));
  return merge(pruned, timing.length ? { general: [G('Antibiotic prophylaxis and infection', ...timing)] } : null);
};

const laterCare: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const fri = chosen(a, f('fri_signs')).filter(x => x !== 'none');
  const confirm = fri.includes('sinus') || fri.includes('pus');
  const lines: RuleLine[] = [];
  const inv: RuleLine[] = [];
  if (fri.length) {
    lines.push(L(`${confirm ? 'Fracture-related infection (confirmatory sign)' : 'Possible fracture-related infection'}: orthoplastic review ${confirm ? 'this week' : 'soon'}; no antibiotics before deep samples unless the patient is septic`, why('Fracture-related infection (FRI consensus 2018)'), confirm ? 'urgent' : undefined));
    inv.push(L('FBC, CRP, ESR; X-ray; at surgery 5 or more deep tissue samples with separate instruments, and the implant sent for culture', why('FRI diagnosis')));
  }
  if (isOneOf(a, f('cover_status'), 'partial_loss', 'failed')) lines.push(L('Loss of skin cover over bone or metal: plastic surgery review for debridement and a new flap or graft', why('Failed cover'), isOneOf(a, f('cover_status'), 'failed') ? 'urgent' : undefined));
  if (isOneOf(a, f('union'), 'delayed', 'nonunion')) lines.push(L('Delayed or nonunion: exclude infection (CRP, ESR, and deep samples at any revision), check fixation stability, smoking and nutrition', why('Delayed union')));
  return { problem: { treatment: lines, investigations: inv }, general: [G('Rehabilitation (physiotherapy / OT)', L('Physiotherapy for joint movement and weight bearing as the surgeon allows; return-to-work plan', why('Rehabilitation')))] };
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' ? { counselling: [
  P('Open fracture', 'The broken bone has come through the skin, so there is a high risk of infection. You need antibiotics straight away and an operation to clean the wound and fix the bone, and often a second operation to cover the bone with skin or a flap within 3 days.', why('Patient information')),
] } : null);

// ── Must not miss ─────────────────────────────────────────────────────────

export const OPEN_FRACTURE_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'compartment', diagnosis: 'Compartment syndrome', ask: 'pain out of proportion, pain on passive stretch of the toes or fingers, a tense compartment (an open wound does not prevent it)?',
    ifSuspected: 'Split dressings to the skin; compartment pressure if possible; fasciotomy within 1 hour of the decision' },
  { id: 'vascular', diagnosis: 'Arterial injury', ask: 'absent or weak pulses after realignment, a cold pale limb, expanding haematoma or an ankle-brachial index under 0.9?',
    ifSuspected: 'Vascular surgery now; CT angiography only if it does not delay surgery; shunt within 3–4 hours' },
  { id: 'nerve', diagnosis: 'Nerve injury', ask: 'sensation and power beyond the fracture recorded nerve by nerve before any anaesthetic?',
    ifSuspected: 'Document the deficit before surgery; explore the nerve at debridement' },
  { id: 'joint', diagnosis: 'Open joint (traumatic arthrotomy)', ask: 'a wound near a joint with air in the joint on X-ray, or fat or synovial fluid in the wound?',
    ifSuspected: 'Washout in theatre; CT for the joint surface' },
  { id: 'other_injuries', diagnosis: 'Other life- or limb-threatening injuries', ask: 'head, chest, abdomen, pelvis and spine checked in the primary and secondary surveys?',
    ifSuspected: 'Trauma team; life before limb' },
];

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Open fracture review',
  summary: 'Open fractures: primary survey, IV antibiotics within 1 hour (BOAST 4 engine), first aid (photograph, saline dressing, splint), Gustilo grade, debridement immediately / within 12 / 24 hours, cover within 72 hours, vascular injury and compartment syndrome, mangled limb (MESS as a guide), tetanus, and fracture-related infection at follow-up.',
  group: 'trauma',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Open fracture',
  basis: [
    'BOAST 4: The management of severe open lower limb fractures (BOA/BAPRAS 2017)',
    'NICE NG37 Fractures (complex): assessment and management (2016)',
    'Gustilo RB, Anderson JT 1976; Gustilo RB et al. 1984',
    'Johansen K et al. MESS. J Trauma 1990; FRI consensus definition (Metsemakers WJ et al. Injury 2018)',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [INJURY, MESS],
    follow_up: [FU, MESS],
  },
  includeCore: { wound_review: ['tetanus'] },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('bone'), f('side'), f('gustilo'), f('mechanism'), f('contamination'), f('fixation'), f('cover')],
  avoidNsaids: () => 'Fresh open fracture: NSAIDs can mask the pain of compartment syndrome',
  scores: [messScore],
  planRules: [
    ctx => ((ctx.phase === 'wound_review' || ctx.phase === 'follow_up') ? { problem: { goals: [L('Prevent infection and keep a working limb: antibiotics within 1 hour, debridement on time, stable fixation and soft-tissue cover within 72 hours', why('Goals of care'))] } } : null),
    firstSteps, threats, laterCare, counselling],
  emergencySurgery: ctx => (acute(ctx) ? `Open fracture — debridement ${debridementTiming(ctx.answers).when}` : null),
  therapeuticAntibiotics: ctx => (acute(ctx) || stageOf(ctx.answers) === 'awaiting_cover' ? tendonAbxReason({ wound: 'contaminated', openFracture: true }) : null),
  followUp: {
    wound_review: [{ when: 'Every hour for 24 hours (neurovascular), then daily', purpose: 'Compartments, pulses, the dressing and the timing of debridement and cover' }],
    follow_up: [
      { when: 'Daily', schedule: { kind: 'ward' }, purpose: 'Flap or graft, wound, infection and the fixation while admitted' },
      { when: '2 weeks after discharge, then 6 weeks, 3 and 6 months', schedule: { kind: 'multi', days: [14, 42, 90, 180], from: 'discharge' }, purpose: 'Wound, cover, infection, union and function' },
    ],
  },
  handoffs: [
    { label: 'Traumatic wound debridement (operation)', moduleId: 'traumatic_wound_debridement', targetPhase: 'pre_op', phases: ['wound_review'], when: 'Record the debridement' },
    { label: 'Local / regional flap', moduleId: 'local_regional_flap', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Cover within 72 hours' },
    { label: 'Free flap', moduleId: 'free_flap', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Gustilo IIIB with no local option' },
    { label: 'Lower limb amputation', moduleId: 'lower_limb_amputation', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'When two senior surgeons decide on amputation' },
    { label: 'NPWT', route: '/npwt', phases: ['wound_review', 'follow_up'], when: 'A short bridge to cover' },
    { label: 'Limb salvage', route: '/limb-salvage', phases: ['wound_review'], when: 'Mangled limb' },
  ],
};

export const openFractureReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Open fracture',
  phases: ['wound_review', 'follow_up'],
  diagnoses: openFractureDiagnoses,
  medicines: antibiotics,
  largeOrDeepWound: ctx => isOneOf(ctx.answers, f('gustilo'), 'IIIA', 'IIIB', 'IIIC') || isOneOf(ctx.answers, f('mechanism'), 'high'),
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
  immobilisation: ctx => { const b = boneOf(ctx.answers); return b && LOWER.includes(b) ? 'Lower-limb fracture in a splint, cast or frame' : null; },
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('stage'), f('theatre_planned'), f('bone'), f('side'), f('hours_since'), f('abx_status'), f('mechanism'), f('contamination'), f('gustilo'), f('pulses'), f('sensation'), f('compartment'), f('other_injuries'), f('care_setting'), f('antibiotic_allergy')],
    follow_up: [f('stage'), f('days_since'), f('fri_signs'), f('cover_status'), f('union'), f('care_setting')],
  },
  mustNotMiss: { wound_review: OPEN_FRACTURE_MUST_NOT_MISS, follow_up: OPEN_FRACTURE_MUST_NOT_MISS.filter(m => m.id === 'compartment' || m.id === 'vascular') },
  wholePatient: true,
  tetanus: true,
});
