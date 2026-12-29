/**
 * Congenital hand difference review — a condition review (owner
 * request 28 Dec 2026, stage 3 of the 12). Opened from "Open with this
 * patient".
 *
 * Built from the clerking templates for syndactyly, polydactyly and
 * congenital hand differences (clerkingPlan/conditions/hand.ts: OMT, Wassel,
 * Temtamy–McKusick, simple / complex / complicated syndactyly) and the timing
 * the unit already uses there (border digits and tethering from about 6
 * months, central webs at 12–18 months, thumb duplication at 9–12 months).
 * New here (owner-confirmed 29 Dec 2026): radial longitudinal deficiency (Bayne, Blauth), cleft
 * hand, constriction band, trigger thumb, the syndrome screen, the codes, the
 * must-not-miss list and the governance items. A child's review: no adult
 * defaults.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { chosen, hasAny, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { ageInMonths } from '../../core/age';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis } from '../../condition/types';
import { infantDoseCaution } from '../../condition/paediatric';
import { withGovernance, type MustNotMiss } from '../../governance';

export const CONGENITAL_HAND_REVIEW_ID = 'congenital_hand_review';
const ID = CONGENITAL_HAND_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'OMT classification (IFSSH 2014/2020); Dao et al. JAAOS 2004; Wassel 1969; Bayne & Klug 1987; Blauth 1967; Manske & Halikis 1995';
const why = (t: string) => `${t} (${BASIS})`;

export type HandAnomaly = 'syndactyly' | 'poly_post' | 'poly_pre' | 'radial' | 'cleft_hand' | 'band' | 'transverse' | 'symbrachy' | 'campto_clino' | 'trigger_thumb' | 'other';
export const anomalyOf = (a: EncounterAnswers): HandAnomaly | null => {
  const v = a[f('anomaly')];
  return typeof v === 'string' ? v as HandAnomaly : null;
};

// ── Questions ───────────────────────────────────────────────────────────────

const ANOMALY: EncounterField = {
  id: f('anomaly'), label: 'The hand difference', kind: 'select', important: true,
  options: [
    { value: 'syndactyly', label: 'Syndactyly (joined / webbed fingers)' },
    { value: 'poly_post', label: 'Extra digit on the little-finger side (postaxial polydactyly)' },
    { value: 'poly_pre', label: 'Thumb duplication (preaxial polydactyly)' },
    { value: 'radial', label: 'Radial deficiency or small / absent thumb (radial longitudinal deficiency)', flag: 'amber', flagReason: 'Radial deficiency: screen for Fanconi anaemia, heart, kidney and spine anomalies (TAR, Holt-Oram, VACTERL).' },
    { value: 'cleft_hand', label: 'Cleft hand (central deficiency)' },
    { value: 'band', label: 'Constriction ring / amniotic band' },
    { value: 'transverse', label: 'Missing hand or fingers (transverse deficiency)' },
    { value: 'symbrachy', label: 'Short, stiff or small fingers (symbrachydactyly)' },
    { value: 'campto_clino', label: 'Bent finger (camptodactyly / clinodactyly)' },
    { value: 'trigger_thumb', label: 'Thumb locked bent (trigger thumb)' },
    { value: 'other', label: 'Other / not sure' },
  ],
};
const SIDE: EncounterField = {
  id: f('side'), label: 'Side', kind: 'select', important: true,
  options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }, { value: 'both', label: 'Both hands' }],
};
const AGE_MONTHS: EncounterField = {
  id: f('age_months'), label: 'Age', kind: 'number', unit: 'months', min: 0, max: 216,
  help: 'Left blank, the age from the date of birth is used; surgical timing is planned in months.',
};
const FUNCTION: EncounterField = {
  id: f('function'), label: 'Hand use for age', kind: 'select', important: true,
  options: [
    { value: 'normal', label: 'Uses the hand normally for age' },
    { value: 'limited', label: 'Grasp or pinch limited', flag: 'amber', flagReason: 'Limited function: hand therapy and earlier surgical planning.' },
    { value: 'not_assessable', label: 'Too young to assess' },
  ],
};
const ASSOCIATED: EncounterField = {
  id: f('associated'), label: 'Other differences or findings (tick all)', kind: 'multiselect', important: true,
  options: [
    { value: 'none', label: 'None found on a full examination' },
    { value: 'feet', label: 'Feet also affected' },
    { value: 'family', label: 'Family history of hand or foot differences' },
    { value: 'skull_face', label: 'Unusual skull or face shape (possible Apert / craniosynostosis)', flag: 'amber', flagReason: 'Possible Apert syndrome: craniofacial surgery and clinical genetics.' },
    { value: 'chest', label: 'Chest muscle missing on that side (possible Poland)', flag: 'amber', flagReason: 'Possible Poland syndrome: chest wall assessment.' },
    { value: 'murmur', label: 'Heart murmur, cyanosis or breathless feeding', flag: 'red', flagReason: 'Possible heart anomaly (Holt-Oram, VACTERL): echocardiogram before any anaesthetic.' },
    { value: 'vacterl', label: 'Spine, anus, kidney, windpipe / gullet problem', flag: 'red', flagReason: 'Possible VACTERL association: renal ultrasound, spine X-ray, echocardiogram, paediatrics.' },
    { value: 'blood', label: 'Pallor, bruising, small for age or café-au-lait patches', flag: 'red', flagReason: 'Possible Fanconi anaemia or TAR syndrome: full blood count and haematology.' },
    { value: 'delay', label: 'Developmental delay or other anomalies' },
  ],
};
const TETHER: EncounterField = {
  id: f('tethering'), label: 'Finger pulled crooked or bent as the child grows', kind: 'select', important: true,
  options: [
    { value: 'no', label: 'No' },
    { value: 'yes', label: 'Yes (tethering, flexion or angulation)', flag: 'amber', flagReason: 'Tethering: release earlier to prevent growth deformity.' },
    { value: 'na', label: 'Not applicable' },
  ],
};

const isA = (...v: HandAnomaly[]) => (a: EncounterAnswers) => v.includes(anomalyOf(a) as HandAnomaly);

const SPECIFIC: EncounterField[] = [
  { id: f('syn_webs'), label: 'Web spaces joined', kind: 'multiselect', visibleWhen: isA('syndactyly'),
    options: [{ value: 'first', label: 'Thumb–index (1st web)' }, { value: 'second', label: 'Index–middle (2nd)' }, { value: 'third', label: 'Middle–ring (3rd)' }, { value: 'fourth', label: 'Ring–little (4th web)' }] },
  { id: f('syn_extent'), label: 'Extent (worst web)', kind: 'select', visibleWhen: isA('syndactyly'),
    options: [{ value: 'complete', label: 'Complete — to the fingertips' }, { value: 'incomplete', label: 'Incomplete' }] },
  { id: f('syn_type'), label: 'Type', kind: 'select', visibleWhen: isA('syndactyly'),
    options: [{ value: 'simple', label: 'Simple — skin only' }, { value: 'complex', label: 'Complex — bones joined side to side' }, { value: 'complicated', label: 'Complicated — extra or abnormal bones (Apert type)', flag: 'amber', flagReason: 'Complicated syndactyly: staged reconstruction; look for Apert syndrome.' }, { value: 'unknown', label: 'Not yet known — X-ray needed' }] },
  { id: f('poly_type'), label: 'Extra digit type', kind: 'select', visibleWhen: isA('poly_post'),
    options: [{ value: 'b', label: 'Type B — small nubbin on a narrow skin stalk' }, { value: 'a', label: 'Type A — well-formed digit with bone' }] },
  { id: f('thread'), label: 'Thread tied around the extra digit', kind: 'select', visibleWhen: isA('poly_post', 'poly_pre'),
    options: [{ value: 'no', label: 'No' }, { value: 'fell_off', label: 'Yes — fell off' }, { value: 'attached', label: 'Yes — still attached, swollen, dusky or infected', flag: 'red', flagReason: 'Infected or ischaemic ligated digit: remove the thread, treat infection, excise.' }] },
  { id: f('wassel'), label: 'Thumb duplication (Wassel)', kind: 'select', visibleWhen: isA('poly_pre'),
    options: ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'].map(v => ({ value: v, label: `Wassel ${v}${v === 'IV' ? ' (commonest)' : v === 'VII' ? ' (triphalangeal)' : ''}` })) },
  { id: f('bayne'), label: 'Radius (Bayne)', kind: 'select', visibleWhen: isA('radial'),
    options: [{ value: '0', label: 'Normal radius, thumb only' }, { value: 'I', label: 'I — short distal radius' }, { value: 'II', label: 'II — hypoplastic radius' }, { value: 'III', label: 'III — partial absence' }, { value: 'IV', label: 'IV — total absence (radial club hand)' }] },
  { id: f('blauth'), label: 'Thumb (Blauth)', kind: 'select', visibleWhen: isA('radial'),
    options: [{ value: 'I', label: 'I — slightly small' }, { value: 'II', label: 'II — tight first web, unstable MCP' }, { value: 'IIIA', label: 'IIIA — stable base (CMC present)' }, { value: 'IIIB', label: 'IIIB — unstable base (no CMC joint)' }, { value: 'IV', label: 'IV — floating thumb' }, { value: 'V', label: 'V — absent thumb' }] },
  { id: f('band_severity'), label: 'Constriction ring', kind: 'select', visibleWhen: isA('band'),
    options: [{ value: 'groove', label: 'Groove only' }, { value: 'swelling', label: 'Swelling or colour change beyond the ring', flag: 'red', flagReason: 'Constriction ring with distal swelling or poor circulation: urgent release.' }, { value: 'acro', label: 'Fingertips fused (acrosyndactyly)' }, { value: 'amputation', label: 'Fingertip loss' }] },
  { id: f('first_web'), label: 'First web space (thumb–index)', kind: 'select', visibleWhen: isA('cleft_hand', 'radial', 'symbrachy'),
    options: [{ value: 'normal', label: 'Normal' }, { value: 'narrow', label: 'Narrow / tight', flag: 'amber', flagReason: 'Tight first web: release early for pinch.' }] },
];

const CORE: EncounterSection = {
  id: f('core'),
  title: 'The hand difference',
  intent: 'The short core: what it is, which side, how the child uses the hand, and a full examination for other differences. The details for each type appear when the type is chosen.',
  fields: [ANOMALY, SIDE, AGE_MONTHS, FUNCTION, TETHER, ASSOCIATED, ...SPECIFIC],
};

const MORE: EncounterSection = {
  id: f('more'), title: 'Tests, therapy and the family', detail: true,
  fields: [
    { id: f('xray'), label: 'X-ray of both hands (and feet if involved)', kind: 'select', options: [{ value: 'done', label: 'Done' }, { value: 'not_done', label: 'Not done' }, { value: 'not_needed', label: 'Not needed (soft-tissue nubbin only)' }] },
    { id: f('screen'), label: 'Syndrome screen done (tick all)', kind: 'multiselect', options: [{ value: 'none', label: 'None yet' }, { value: 'fbc', label: 'Full blood count' }, { value: 'chromosome', label: 'Chromosome breakage test (Fanconi)' }, { value: 'echo', label: 'Echocardiogram' }, { value: 'renal_us', label: 'Renal ultrasound' }, { value: 'spine', label: 'Spine X-ray' }] },
    { id: f('therapy'), label: 'Hand therapy / splinting', kind: 'select', options: [{ value: 'none', label: 'None' }, { value: 'stretching', label: 'Stretching taught to parents' }, { value: 'splint', label: 'Splint in use' }] },
    { id: f('previous'), label: 'Previous operation on this hand', kind: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }] },
    { id: f('concern'), label: 'Parents\' main concern', kind: 'select', options: [{ value: 'function', label: 'Function' }, { value: 'appearance', label: 'Appearance' }, { value: 'both', label: 'Both' }, { value: 'not_discussed', label: 'Not discussed' }] },
    { id: f('omt'), label: 'OMT group', kind: 'select', options: [{ value: 'malformation', label: 'Malformation (axis formation / differentiation)' }, { value: 'deformation', label: 'Deformation (e.g. constriction band, trigger thumb)' }, { value: 'dysplasia', label: 'Dysplasia (e.g. overgrowth, tumour)' }, { value: 'syndrome', label: 'Part of a syndrome' }] },
  ],
};

const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'Since the last review',
  fields: [
    ANOMALY, FUNCTION,
    { id: f('fu_stage'), label: 'Where the child is', kind: 'select', important: true, options: [{ value: 'before', label: 'Waiting for the operation' }, { value: 'after', label: 'After the operation' }, { value: 'no_surgery', label: 'No operation planned (therapy / watch)' }] },
    { id: f('fu_result'), label: 'After the operation (tick all)', kind: 'multiselect', visibleWhen: a => isOneOf(a, f('fu_stage'), 'after'),
      options: [
        { value: 'healed', label: 'Healed, good result' },
        { value: 'graft_problem', label: 'Graft loss or wound problem', flag: 'amber', flagReason: 'Graft or wound problem: dressing review; regraft if a tendon or joint is exposed.' },
        { value: 'web_creep', label: 'Web creep (web moving towards the fingertip)', flag: 'amber', flagReason: 'Web creep: plan web-deepening revision.' },
        { value: 'deviation', label: 'Finger drifting / bending', flag: 'amber', flagReason: 'Deviation after release: scar therapy, splint; revision if progressing.' },
        { value: 'unstable', label: 'Joint unstable or angulated (thumb)', flag: 'amber', flagReason: 'Unstable or angulated reconstructed thumb: splint; revision osteotomy or ligament repair.' },
        { value: 'stiff', label: 'Stiffness' },
      ] },
    TETHER,
  ],
};

// ── Rules ───────────────────────────────────────────────────────────────────

const months = (ctx: PlanContext): number | null => numOf(ctx.answers, f('age_months')) ?? ageInMonths(ctx.patient);

const timingLine = (ctx: PlanContext): RuleLine | null => {
  const a = ctx.answers;
  const t = anomalyOf(a);
  const tether = isOneOf(a, f('tethering'), 'yes');
  switch (t) {
    case 'syndactyly': {
      const border = hasAny(a, f('syn_webs'), 'first', 'fourth');
      return border || tether
        ? L('Syndactyly of a border web (thumb–index or ring–little) or with tethering: release from about 6 months to prevent growth deformity; one side of a finger at a time', why('Syndactyly timing'))
        : L('Central web syndactyly: release at about 12–18 months (zig-zag flaps, dorsal commissure flap, full-thickness skin graft); one side of a finger at a time', why('Syndactyly timing'));
    }
    case 'poly_post':
      return isOneOf(a, f('poly_type'), 'b')
        ? L('Type B nubbin: excision in clinic or theatre with the digital nerve stump buried (a tied thread can leave a painful neuroma); no urgency unless infected', why('Postaxial polydactyly type B'))
        : L('Type A extra digit: excision with collateral ligament reconstruction at about 9–12 months', why('Postaxial polydactyly type A'));
    case 'poly_pre':
      return L('Thumb duplication: reconstruction at about 9–12 months (before pinch develops): excise the lesser thumb, reconstruct the collateral ligament, realign tendons; osteotomy if angulated', why('Thumb duplication timing'));
    case 'radial':
      return L('Radial deficiency: stretching and splinting from birth; centralisation / radialisation at about 6–12 months if the wrist is deviated (Bayne II–IV); pollicisation at 9–18 months for Blauth IIIB–V; Blauth II–IIIA thumb reconstruction', why('Radial deficiency timing'));
    case 'cleft_hand':
      return L('Cleft hand: release a tight first web early (from about 6 months); close the cleft and transpose the index ray at about 12–24 months; function guides the plan', why('Cleft hand timing'));
    case 'band':
      return isOneOf(a, f('band_severity'), 'swelling')
        ? L('Constriction ring with distal swelling or poor circulation: urgent release (Z-plasty) now', why('Constriction band'), 'urgent')
        : L('Constriction ring: staged release with Z-plasty from about 6–12 months; separate fused fingertips early', why('Constriction band'));
    case 'trigger_thumb':
      return L('Trigger thumb: watch and passive stretching / splint; release of the A1 pulley if still locked at about 2–3 years', why('Trigger thumb'));
    case 'campto_clino':
      return L('Bent finger: stretching and splinting; surgery only for a fixed contracture that limits function', why('Camptodactyly / clinodactyly'));
    case 'transverse':
    case 'symbrachy':
      return L('Missing or short fingers: function-led plan — hand therapy, adaptive devices; web deepening, distraction or toe transfer where it would help; prosthesis advice', why('Transverse deficiency / symbrachydactyly'));
    default:
      return t ? L('Hand surgeon to examine and plan; record the type to guide timing', why('Other hand difference')) : null;
  }
};

const plan: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const t = anomalyOf(a);
  const m = months(ctx);
  const treat: RuleLine[] = [];
  const inv: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (!t) return { problem: { goals: [L('Record the type of hand difference: the timing and the screen depend on it', 'Type not recorded')] } };
  const line = timingLine(ctx);
  if (line) treat.push(line);
  if (m == null) inv.push(L('Record the age (date of birth): the operation is timed in months', 'Age not recorded'));
  const softNubbin = t === 'poly_post' && isOneOf(a, f('poly_type'), 'b');
  if (!softNubbin && !isOneOf(a, f('xray'), 'done') && t !== 'trigger_thumb') {
    inv.push(L('X-ray of both hands (and feet if involved) before planning', why('Bones and joints decide the operation')));
  }
  if (isOneOf(a, f('thread'), 'attached')) treat.push(L('Ligated digit swollen, dusky or infected: remove the thread, clean, treat infection, and excise formally', why('Ligated extra digit'), 'urgent'));
  if (isOneOf(a, f('first_web'), 'narrow')) treat.push(L('Tight first web: release (Z-plasty or local flap) early for pinch', why('First web')));
  if (isOneOf(a, f('function'), 'limited') || t === 'radial' || t === 'campto_clino' || t === 'trigger_thumb' || isOneOf(a, f('tethering'), 'yes')) {
    refs.push(L('Hand therapy: stretching taught to the parents, splint as needed, and function at each visit', why('Hand therapy')));
  }
  return { problem: { treatment: treat, investigations: inv, referrals: refs } };
};

const screen: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const t = anomalyOf(a);
  const as = chosen(a, f('associated'));
  const inv: RuleLine[] = [];
  const refs: RuleLine[] = [];
  const radial = t === 'radial';
  if (radial || as.includes('blood')) {
    inv.push(L('Full blood count and film now; chromosome breakage test for Fanconi anaemia (before any surgery); platelets for TAR syndrome', why('Radial deficiency / blood signs'), 'urgent'));
    refs.push(L('Paediatric haematology if the count or the breakage test is abnormal', why('Fanconi anaemia / TAR')));
  }
  if (radial || as.includes('murmur') || as.includes('vacterl')) {
    inv.push(L('Echocardiogram (Holt-Oram, VACTERL) before any anaesthetic', why('Heart anomaly screen'), as.includes('murmur') ? 'urgent' : undefined));
  }
  if (radial || as.includes('vacterl') || t === 'cleft_hand') {
    inv.push(L('Renal ultrasound and spine X-ray; check the anus (VACTERL)', why('VACTERL screen')));
  }
  if (as.includes('skull_face') || isOneOf(a, f('syn_type'), 'complicated')) refs.push(L('Craniofacial surgery and clinical genetics (possible Apert / craniosynostosis)', why('Apert syndrome'), 'urgent'));
  if (as.includes('chest')) refs.push(L('Poland syndrome: chest wall assessment; breast / chest reconstruction planning in adolescence', why('Poland syndrome')));
  if (as.includes('family') || as.includes('delay') || radial || as.includes('skull_face')) refs.push(L('Clinical genetics: diagnosis and counselling about future children', why('Familial or syndromic hand difference')));
  if (as.includes('delay')) refs.push(L('Paediatrics: developmental assessment', why('Developmental delay')));
  return inv.length || refs.length ? { problem: { investigations: inv, referrals: refs } } : null;
};

const preOpChild: PlanRule = ctx => (ctx.phase === 'wound_review' && anomalyOf(ctx.answers) && !isOneOf(ctx.answers, f('anomaly'), 'campto_clino', 'trigger_thumb') ? { general: [G('Anaesthesia and theatre',
  L('Before a general anaesthetic: haemoglobin and genotype (if not known), weight, immunisations, and no recent chest infection; paediatric anaesthetist', why('Child for hand surgery')),
)] } : null);

const followUpRules: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const r = chosen(a, f('fu_result'));
  const lines: RuleLine[] = [];
  if (isOneOf(a, f('fu_stage'), 'before')) {
    const t = timingLine(ctx);
    if (t) lines.push(t);
  }
  if (r.includes('graft_problem')) lines.push(L('Graft or wound problem: dressing review now; swab if infected; regraft if a tendon or joint is exposed', why('Graft problem')));
  if (r.includes('web_creep')) lines.push(L('Web creep: plan a web-deepening revision (local flaps ± graft)', why('Web creep')));
  if (r.includes('deviation')) lines.push(L('Finger drifting: scar massage and splint; revision (Z-plasty or osteotomy) if it progresses', why('Deviation')));
  if (r.includes('unstable')) lines.push(L('Unstable or angulated thumb: splint; revision with ligament reconstruction or osteotomy', why('Thumb instability')));
  if (r.includes('stiff')) lines.push(L('Stiffness: hand therapy', why('Stiffness')));
  return lines.length ? { problem: { treatment: lines } } : null;
};

const education: PlanRule = ctx => (ctx.phase === 'wound_review' ? {
  counselling: [
    P('Why it happened', 'Most hand differences form in the first weeks of pregnancy for no known reason; nothing the parents did caused it. Some run in families or come with other conditions, so the child is checked all over.', why('Parent information')),
    P('Surgery and growth', 'The operation is timed for the best function and growth; the hand keeps changing as the child grows, so reviews continue until growth ends.', why('Parent information')),
  ],
  general: [G('Psychology and wellbeing', L('Ask about the family\'s worries, stigma and how the child is treated; support and parent groups', why('Family wellbeing')))],
} : null);

// ── Must not miss ───────────────────────────────────────────────────────────

export const HAND_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'fanconi', diagnosis: 'Fanconi anaemia or TAR syndrome (with a radial deficiency or small thumb)', ask: 'a small or absent thumb or short forearm bone, with pallor, bruising, small size or café-au-lait patches — full blood count and breakage test done?',
    ifSuspected: 'Full blood count and film; chromosome breakage test; paediatric haematology before any operation' },
  { id: 'cardiac', diagnosis: 'Heart anomaly (Holt-Oram, VACTERL)', ask: 'a heart murmur, blue colour, sweating or breathlessness with feeds?',
    ifSuspected: 'Echocardiogram and cardiology before any anaesthetic' },
  { id: 'vacterl', diagnosis: 'Kidney or spine anomaly (VACTERL)', ask: 'a renal ultrasound and spine X-ray done for a radial deficiency or cleft hand; any spine, anus, windpipe or gullet problem?',
    ifSuspected: 'Renal ultrasound, spine X-ray, check the anus; paediatrics' },
  { id: 'band_ischaemia', diagnosis: 'Constriction ring cutting off the circulation', ask: 'swelling, a blue or pale colour, or slow capillary refill beyond a ring?',
    ifSuspected: 'Urgent release of the ring (Z-plasty) today' },
  { id: 'apert', diagnosis: 'Apert syndrome or craniosynostosis', ask: 'complicated syndactyly with an unusual skull or face shape, bulging eyes or a flat midface?',
    ifSuspected: 'Craniofacial surgery and clinical genetics; raised pressure in the head needs urgent review' },
];

// ── Diagnoses (ICD-10-CM) ───────────────────────────────────────────────────

const sideDigit = (a: EncounterAnswers): '1' | '2' | '3' | null => (isOneOf(a, f('side'), 'right') ? '1' : isOneOf(a, f('side'), 'left') ? '2' : isOneOf(a, f('side'), 'both') ? '3' : null);

export function congenitalHandCodes(a: EncounterAnswers): { code: string; why: string } | { code?: undefined; why: string } {
  const t = anomalyOf(a);
  const s = sideDigit(a);
  switch (t) {
    case 'syndactyly': {
      const fused = isOneOf(a, f('syn_type'), 'complex', 'complicated');
      return s ? { code: `Q70.${fused ? '0' : '1'}${s}`, why: fused ? 'Fused fingers (complex syndactyly)' : 'Webbed fingers (simple syndactyly)' } : { why: 'record the side' };
    }
    case 'poly_post': return { code: 'Q69.0', why: 'Accessory finger(s)' };
    case 'poly_pre': return { code: 'Q69.1', why: 'Accessory thumb(s)' };
    case 'radial': return s ? { code: `Q71.4${s}`, why: 'Longitudinal reduction defect of radius' } : { why: 'record the side' };
    case 'cleft_hand': return s ? { code: `Q71.6${s}`, why: 'Cleft hand (lobster-claw hand)' } : { why: 'record the side' };
    case 'transverse': return s ? { code: `Q71.3${s}`, why: 'Congenital absence of hand and finger' } : { why: 'record the side' };
    case 'symbrachy': return s ? { code: `Q71.89${s}`, why: 'Other reduction defect of upper limb (symbrachydactyly)' } : { why: 'record the side' };
    case 'band': return { code: 'Q79.8', why: 'Other congenital malformation of the musculoskeletal system (constriction band)' };
    case 'campto_clino': return { code: 'Q68.1', why: 'Congenital deformity of finger(s) and hand' };
    case 'trigger_thumb': return { code: 'Q74.0', why: 'Other congenital malformation of upper limb (congenital trigger thumb)' };
    case 'other': return { code: 'Q74.0', why: 'Other congenital malformation of upper limb' };
    default: return { why: 'record the type of hand difference' };
  }
}

export function congenitalHandDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const c = congenitalHandCodes(a);
  const out: ConditionDiagnosis[] = [c.code
    ? { problem: 'Congenital hand difference', code: c.code, primary: true, why: c.why }
    : { problem: 'Congenital hand difference', primary: true, why: c.why }];
  const as = chosen(a, f('associated'));
  if (as.includes('skull_face') && isOneOf(a, f('anomaly'), 'syndactyly')) out.push({ problem: 'Possible Apert syndrome', why: 'not coded until confirmed by genetics (Q87.0)', goal: L('Confirm or exclude Apert syndrome (craniofacial surgery, genetics)', why('Apert syndrome')) });
  if (as.includes('chest')) out.push({ problem: 'Possible Poland syndrome', code: 'Q79.8', why: 'Other congenital malformation of the musculoskeletal system (Poland)', goal: L('Chest wall assessment', why('Poland syndrome')) });
  return out;
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Congenital hand difference review',
  summary: 'A child with a congenital hand difference (syndactyly, polydactyly, thumb duplication, radial deficiency, cleft hand, constriction band, others): function, the syndrome screen, timing of the operation, therapy and growth.',
  group: 'hand',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Congenital hand difference',
  basis: [
    'Oberg-Manske-Tonkin (OMT) classification of congenital upper limb anomalies (IFSSH 2014, updated 2020)',
    'Dao KD et al. Surgical treatment of congenital syndactyly of the hand. J Am Acad Orthop Surg 2004',
    'Wassel HD 1969; Temtamy SA, McKusick VA 1978; Bayne LG, Klug MS 1987; Blauth W 1967; Manske PR, Halikis MN 1995',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  paediatric: true,
  sections: {
    wound_review: [CORE, MORE],
    follow_up: [FU_CORE, MORE],
  },
  excludeCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'wound_dressing', 'healing_barriers'],
  },
  detailCore: {
    wound_review: ['patient_factors', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('anomaly'), f('side'), f('syn_webs'), f('syn_type'), f('wassel'), f('bayne'), f('blauth'), f('associated')],
  scores: [],
  planRules: [
    ctx => ((ctx.phase === 'wound_review' || ctx.phase === 'follow_up') ? { problem: { goals: [L('A hand that works and grows well: the right operation at the right age, therapy, and every associated condition found', why('Goals of care'))] } } : null),
    plan, screen, preOpChild, followUpRules, education, infantDoseCaution,
  ],
  followUp: {
    wound_review: [{ when: 'At the planning age for the operation (or sooner for a tight ring or tethering)', purpose: 'Results of the screen; consent and listing' }],
    follow_up: [{ when: 'Every 3–6 months until the operation, then yearly through growth', schedule: { kind: 'next', startDay: 90, everyDays: 180, from: 'operation' }, purpose: 'Function, alignment, web position and growth' }],
  },
  handoffs: [
    { label: 'Skin graft (syndactyly release)', moduleId: 'skin_graft', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Full-thickness graft for the release' },
    { label: 'Contracture release', moduleId: 'contracture_release', targetPhase: 'pre_op', phases: ['follow_up'], when: 'Scar contracture or web creep after release' },
    { label: 'MDT', route: '/mdt', phases: ['wound_review', 'follow_up'], when: 'Syndromic or complex hand' },
  ],
};

export const congenitalHandReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Congenital hand difference',
  phases: ['wound_review', 'follow_up'],
  diagnoses: congenitalHandDiagnoses,
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('anomaly'), f('side'), f('function'), f('tethering'), f('associated'), f('care_setting')],
    follow_up: [f('anomaly'), f('function'), f('fu_stage'), f('care_setting')],
  },
  mustNotMiss: { wound_review: HAND_MUST_NOT_MISS, follow_up: HAND_MUST_NOT_MISS.filter(m => m.id === 'band_ischaemia') },
  wholePatient: true,
});

