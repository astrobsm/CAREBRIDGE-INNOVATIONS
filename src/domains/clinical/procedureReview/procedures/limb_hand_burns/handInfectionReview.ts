/**
 * Hand infection review — a condition review (owner-confirmed 27 Dec 2026). Opened from "Open with this patient"; the treatment plan builds
 * in the live panel as the review is filled in.
 *
 * Covers acute and chronic paronychia, felon, herpetic whitlow, cellulitis,
 * subcutaneous abscess, pyogenic flexor tenosynovitis (Kanavel's four signs),
 * deep space infection (thenar, midpalmar, hypothenar, web space, Parona),
 * septic arthritis, osteomyelitis, bites (human "fight bite", dog, cat) and
 * necrotising infection. The urgent decision is surgical: pus, Kanavel signs,
 * a deep space, a joint or a fight bite go to hand surgery the same day.
 *
 * The wound, the IWII infection continuum and tetanus are core sections;
 * the antibiotic engine is handInfectionAntibiotics.ts; condition/define.ts
 * adds the codes, VTE prophylaxis when admitted, hydration, the 7-day meal
 * plan and paracetamol. NSAIDs are blocked when diabetes is recorded
 * (extension of the owner's 26 Dec diabetic foot decision; to confirm).
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, chosen, hasAny, isOneOf, isYes, YES_NO } from '../../core/answers';
import { G, L, P, biteExposureLine } from '../../ruleKit';
import { iwiiStage } from '../../engine';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT, OSTEO_TYPE_OPTIONS, osteoTypeOf } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { HAND_BASIS, handAntibiotics, isDeep, type HandAbxInput, type HandInfectionType } from './handInfectionAntibiotics';

export const HAND_INFECTION_MODULE_ID = 'hand_infection_review';
const ID = HAND_INFECTION_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;

const KANAVEL = 'Kanavel AB. Infections of the hand (1912); Pang HN et al. J Bone Joint Surg Am 2007;89:1742-8';

export const HAND_TYPES: { value: HandInfectionType; label: string; flag?: 'amber' | 'red'; flagReason?: string }[] = [
  { value: 'paronychia_acute', label: 'Acute paronychia (nail fold)' },
  { value: 'paronychia_chronic', label: 'Chronic paronychia (over 6 weeks)' },
  { value: 'felon', label: 'Felon (pulp space abscess)' },
  { value: 'herpetic_whitlow', label: 'Herpetic whitlow (clear blisters, no pus)' },
  { value: 'cellulitis', label: 'Cellulitis of the hand or finger' },
  { value: 'abscess', label: 'Subcutaneous abscess' },
  { value: 'flexor_tenosynovitis', label: 'Flexor tendon sheath infection (tenosynovitis)', flag: 'red',
    flagReason: 'Flexor tenosynovitis: same-day hand surgery for sheath washout; IV antibiotics, splint and elevate.' },
  { value: 'deep_space', label: 'Deep space infection (thenar, midpalmar, hypothenar, web space, Parona)', flag: 'red',
    flagReason: 'Deep space infection: surgical drainage today.' },
  { value: 'septic_arthritis', label: 'Septic arthritis of a hand or wrist joint', flag: 'red',
    flagReason: 'Septic arthritis: joint washout today; cartilage is lost within days.' },
  { value: 'osteomyelitis', label: 'Osteomyelitis of a hand bone', flag: 'amber', flagReason: 'Osteomyelitis: debridement, bone culture and weeks of antibiotics.' },
  { value: 'bite', label: 'Bite wound (human or animal)', flag: 'amber', flagReason: 'Hand bites are high-risk: wash, explore, leave open, antibiotics.' },
  { value: 'necrotising', label: 'Necrotising infection', flag: 'red', flagReason: 'Necrotising infection: emergency surgical debridement.' },
];

const DIGITS = [
  { value: 'thumb', label: 'Thumb' }, { value: 'index', label: 'Index' }, { value: 'middle', label: 'Middle' },
  { value: 'ring', label: 'Ring' }, { value: 'little', label: 'Little' }, { value: 'palm', label: 'Palm / back of hand' }, { value: 'wrist', label: 'Wrist' },
];

// ── The infection (carried forward) ─────────────────────────────────────────

const INFECTION: EncounterSection = {
  id: f('infection'),
  title: 'The infection',
  intent: 'Type, hand and digit set the diagnosis code (ICD-10-CM) and the treatment. A blank answer is never taken as "no".',
  fields: [
    { id: f('side'), label: 'Hand', kind: 'select', important: true, options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
    { id: f('dominant'), label: 'Dominant hand', kind: 'select', options: YES_NO },
    { id: f('type'), label: 'Type of infection', kind: 'select', important: true, options: HAND_TYPES },
    {
      id: f('osteo_type'), label: 'Osteomyelitis: acute or chronic', kind: 'select', important: true,
      showWhen: { field: f('type'), equals: ['osteomyelitis'] }, options: OSTEO_TYPE_OPTIONS,
    },
    { id: f('digits'), label: 'Where (digit or part of the hand)', kind: 'multiselect', important: true, options: DIGITS },
    {
      id: f('deep_space'), label: 'Which deep space', kind: 'select', showWhen: { field: f('type'), equals: ['deep_space'] },
      options: [
        { value: 'thenar', label: 'Thenar' }, { value: 'midpalmar', label: 'Midpalmar' }, { value: 'hypothenar', label: 'Hypothenar' },
        { value: 'web', label: 'Web space (collar-stud)' }, { value: 'parona', label: "Parona's space (forearm)" },
      ],
    },
    { id: f('days'), label: 'Days since it started', kind: 'number', unit: 'days', min: 0, max: 365 },
    {
      id: f('cause'), label: 'How it started', kind: 'select', important: true,
      options: [
        { value: 'none_known', label: 'No injury known' },
        { value: 'puncture', label: 'Puncture, splinter or thorn' },
        { value: 'nail', label: 'Nail biting, manicure or ingrown nail' },
        { value: 'human_bite', label: 'Human bite or punch to a mouth ("fight bite")', flag: 'red',
          flagReason: 'Fight bite over a knuckle: assume the joint or tendon is breached — explore and wash out in theatre.' },
        { value: 'dog', label: 'Dog bite' },
        { value: 'cat', label: 'Cat bite', flag: 'amber', flagReason: 'Cat bites inoculate deep (Pasteurella): high infection risk.' },
        { value: 'other_animal', label: 'Other animal bite (monkey, bat, other)' },
        { value: 'injection', label: 'Injection or injecting drug use' },
      ],
    },
  ],
};

const EXAM: EncounterSection = {
  id: f('exam'),
  title: 'Examination: what needs surgery today',
  intent: "Kanavel's signs, pus, a joint or a deep space mean surgical drainage. Pain on passive extension is the earliest Kanavel sign.",
  fields: [
    {
      id: f('kanavel'), label: "Kanavel's signs of flexor sheath infection (tick each present)", kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'fusiform', label: 'Whole finger swollen like a sausage (fusiform)' },
        { value: 'flexed', label: 'Finger held slightly bent' },
        { value: 'sheath_tender', label: 'Tender along the flexor tendon sheath' },
        { value: 'passive_ext', label: 'Pain on passive straightening of the finger', flag: 'red', flagReason: 'Pain on passive extension: flexor sheath infection until proven otherwise.' },
      ],
    },
    { id: f('pus'), label: 'Pus or fluctuance', kind: 'select', important: true, options: YES_NO },
    { id: f('joint'), label: 'Joint hot, swollen, painful on any movement or axial loading', kind: 'select', options: YES_NO },
    {
      id: f('drained'), label: 'Drainage', kind: 'select',
      options: [
        { value: 'not_needed', label: 'Not needed (no pus)' },
        { value: 'needed', label: 'Needed, not done yet' },
        { value: 'bedside', label: 'Drained at the bedside / in clinic' },
        { value: 'theatre', label: 'Washed out in theatre' },
      ],
    },
    {
      id: f('xray'), label: 'X-ray of the hand', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'normal', label: 'Normal' },
        { value: 'foreign_body', label: 'Foreign body (tooth, glass, thorn)', flag: 'amber', flagReason: 'Foreign body: remove it at exploration.' },
        { value: 'fracture', label: 'Fracture (e.g. knuckle in a fight bite)' },
        { value: 'osteomyelitis', label: 'Bone changes of osteomyelitis' },
        { value: 'gas', label: 'Gas in the tissues', flag: 'red', flagReason: 'Gas in the soft tissue: necrotising infection until proven otherwise — emergency surgery.' },
      ],
    },
    { id: f('wbc'), label: 'White cell count (WBC)', kind: 'number', unit: 'x10^9/L', min: 0.1, max: 200 },
    { id: f('crp'), label: 'CRP', kind: 'number', unit: 'mg/L', min: 0, max: 600 },
  ],
};

const RISKS: EncounterSection = {
  id: f('risks'),
  title: 'Antibiotic risks',
  intent: 'For the choice of antibiotic. A blank answer is not taken as "no": the plan asks for it.',
  fields: [
    { id: f('mrsa_risk'), label: 'MRSA risk (MRSA before, hospital stay or dialysis in the last year, injecting drug use)', kind: 'select', important: true, options: YES_NO },
    { id: f('ivdu'), label: 'Injects drugs', kind: 'select', options: YES_NO },
  ],
};

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress',
  fields: [
    {
      id: f('trend'), label: 'Since the last review', kind: 'select', important: true,
      options: [
        { value: 'better', label: 'Swelling, redness and pain settling' },
        { value: 'same', label: 'No change', flag: 'amber', flagReason: 'Not improving after 48 hours of treatment: undrained pus, a deeper infection or the wrong antibiotic — re-examine and re-image.' },
        { value: 'worse', label: 'Worse', flag: 'red', flagReason: 'Worsening hand infection: same-day hand surgery review.' },
      ],
    },
    { id: f('stiffness'), label: 'Stiffness or loss of finger movement', kind: 'select', options: YES_NO },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

const typeOf = (ctx: PlanContext): HandInfectionType | null => {
  const t = ctx.answers[f('type')];
  return typeof t === 'string' && HAND_TYPES.some(x => x.value === t) ? t as HandInfectionType : null;
};
const kanavelCount = (ctx: PlanContext) => chosen(ctx.answers, f('kanavel')).length;
const fightBite = (ctx: PlanContext) => isOneOf(ctx.answers, f('cause'), 'human_bite');
const biteCause = (ctx: PlanContext) => isOneOf(ctx.answers, f('cause'), 'human_bite', 'dog', 'cat', 'other_animal') || typeOf(ctx) === 'bite';
const iwii = (ctx: PlanContext) => iwiiStage(ctx.answers).total ?? 0;
const necrotising = (ctx: PlanContext) => typeOf(ctx) === 'necrotising' || isYes(ctx.answers, 'core.nsti_concern') || isOneOf(ctx.answers, f('xray'), 'gas');
/** Kanavel: pain on passive extension, or two or more signs. */
export const kanavelPositive = (ctx: PlanContext) => hasAny(ctx.answers, f('kanavel'), 'passive_ext') || kanavelCount(ctx) >= 2;

/** Why this needs surgery today, or null. */
export function urgentSurgeryReason(ctx: PlanContext): string | null {
  const t = typeOf(ctx);
  if (necrotising(ctx)) return 'necrotising infection';
  if (t === 'flexor_tenosynovitis' || kanavelPositive(ctx)) return 'flexor tendon sheath infection (Kanavel signs)';
  if (t === 'deep_space') return 'deep space infection';
  if (t === 'septic_arthritis' || isYes(ctx.answers, f('joint'))) return 'possible septic arthritis';
  if (fightBite(ctx)) return 'fight bite: joint or tendon breach assumed';
  if (isYes(ctx.answers, f('pus')) && !isOneOf(ctx.answers, f('drained'), 'bedside', 'theatre')) return 'pus to drain';
  return null;
}

const sideWord = (ctx: PlanContext) => (isOneOf(ctx.answers, f('side'), 'right') ? 'right' : isOneOf(ctx.answers, f('side'), 'left') ? 'left' : null);
const onDigit = (ctx: PlanContext) => hasAny(ctx.answers, f('digits'), 'thumb', 'index', 'middle', 'ring', 'little');

/** The diagnoses with ICD-10-CM codes; a code is left out (and asked for) when an answer it needs is blank. */
export function handInfectionDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const t = typeOf(ctx);
  const side = sideWord(ctx);
  const s = side === 'right' ? '1' : side === 'left' ? '2' : null;
  const out: ConditionDiagnosis[] = [];
  const need = (what: string): ConditionDiagnosis => ({ problem: 'Hand infection', primary: true, why: what });
  if (!t) return [need('record the type of infection')];
  if (t === 'herpetic_whitlow') out.push({ problem: 'Herpetic whitlow', code: 'B00.89', primary: true, why: 'Herpes simplex infection of the finger' });
  else if (t === 'septic_arthritis') out.push({ problem: 'Septic arthritis of the hand', code: 'M00.9', primary: true, why: `${side ? `${side} hand` : 'Hand'}; organism not yet known` });
  else if (t === 'osteomyelitis') {
    const kind = osteoTypeOf(ctx.answers, f('osteo_type'));
    if (kind === 'unknown') out.push({ problem: 'Osteomyelitis of the hand', code: 'M86.9', primary: true, why: 'Acute or chronic not known: unspecified osteomyelitis' });
    else if (!kind) out.push(need('answer whether the osteomyelitis is acute or chronic to code it'));
    else if (!s) out.push(need('record the hand (right or left) to code it'));
    else out.push({ problem: 'Osteomyelitis of the hand', code: `M86.${kind === 'chronic' ? '6' : '1'}4${s}`, primary: true, why: `${side} hand, ${kind}` });
  } else if (!s) out.push(need('record the hand (right or left) to code it'));
  else if (t === 'flexor_tenosynovitis') out.push({ problem: 'Infective flexor tenosynovitis', code: `M65.14${s}`, primary: true, why: `${side} hand` });
  else if (t === 'necrotising') out.push({ problem: 'Necrotising fasciitis of the hand', code: 'M72.6', primary: true, why: `${side} hand` });
  else if (t === 'deep_space' || t === 'abscess') out.push({ problem: 'Abscess of the hand', code: `L02.51${s}`, primary: true, why: `${side} hand${t === 'deep_space' ? ', deep space' : ''}` });
  else if ((t === 'cellulitis' || t === 'bite') && !answered(ctx.answers, f('digits'))) out.push(need('record where it is (finger or hand) to code it'));
  else if (t === 'paronychia_acute' || t === 'paronychia_chronic' || t === 'felon' || ((t === 'cellulitis' || t === 'bite') && onDigit(ctx))) {
    out.push({ problem: t === 'felon' ? 'Felon (pulp abscess)' : t.startsWith('paronychia') ? 'Paronychia' : 'Cellulitis of the finger', code: `L03.01${s}`, primary: true, why: `${side} finger` });
  } else {
    out.push({ problem: 'Cellulitis of the hand', code: s === '1' ? 'L03.113' : 'L03.114', primary: true, why: `${side} hand (upper limb)` });
  }
  if (biteCause(ctx)) {
    const c = String(ctx.answers[f('cause')] ?? '');
    const ext = c === 'dog' ? 'W54.0XXA' : c === 'cat' ? 'W55.01XA' : c === 'human_bite' ? 'W50.3XXA' : undefined;
    out.push({ problem: 'Bite (external cause)', code: ext, why: ext ? c.replace('_', ' ') : 'record which animal or person bit',
      goal: L('Treat the bite: wash, explore, leave open, antibiotics, tetanus and rabies or blood-borne virus risk', 'Bite to the hand (NICE NG184)') });
  }
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Drain the pus and control the infection before it destroys tendon, joint or bone', `Hand infection (${HAND_BASIS})`),
  L('Keep the hand moving: splint in the safe position, then early hand therapy', `Function after hand infection (${HAND_BASIS})`),
] } } : ctx.phase === 'follow_up' ? { problem: { goals: [
  L('Infection gone, with no return of pain, swelling or pus', `Hand infection (${HAND_BASIS})`),
  L('Full movement and grip back; return to work', `Function after hand infection (${HAND_BASIS})`),
] } } : null);

const surgery: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const reason = urgentSurgeryReason(ctx);
  const t = typeOf(ctx);
  const lines: RuleLine[] = [];
  if (reason) {
    lines.push(L(necrotising(ctx)
      ? 'Emergency surgical debridement today (necrotising soft-tissue infection review)'
      : 'Same-day hand surgery: incision, drainage and washout in theatre', `${reason[0].toUpperCase()}${reason.slice(1)} (${KANAVEL}; ${HAND_BASIS})`, 'urgent'));
  }
  if (t === 'paronychia_acute') {
    lines.push(isYes(ctx.answers, f('pus'))
      ? L('Drain the paronychia under a digital block: lift the nail fold, or remove the side of the nail if pus is under it', `Acute paronychia with pus (${HAND_BASIS})`)
      : L('Warm soaks 3–4 times a day and elevation; drain if pus forms', `Acute paronychia without pus (${HAND_BASIS})`));
  }
  if (t === 'felon') lines.push(L('Drain the felon through a longitudinal mid-lateral or volar incision over the abscess (no fish-mouth incision); break the septa', `Felon (${HAND_BASIS})`, 'urgent'));
  if (t === 'herpetic_whitlow') lines.push(L('Do not incise; protective dressing', `Herpetic whitlow (${HAND_BASIS})`));
  if (biteCause(ctx)) {
    lines.push(L('Irrigate the bite with plenty of saline, debride dead tissue, remove any tooth fragment; leave the wound open (no primary closure on the hand)', 'Bite to the hand (NICE NG184)', 'urgent'));
  }
  return lines.length ? { problem: { treatment: lines } } : null;
};

const handCare: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const t = typeOf(ctx);
  const lines: RuleLine[] = [
    L('Elevate the hand above the heart (high arm sling by day, on pillows at night)', `Reduces swelling and pain (${HAND_BASIS})`),
  ];
  if (t !== 'paronychia_acute' && t !== 'paronychia_chronic' && t !== 'herpetic_whitlow') {
    lines.push(L('Splint in the safe position: wrist 30° extended, knuckles bent 70–90°, finger joints straight', `Prevents stiffness while the infection settles (${HAND_BASIS})`));
  }
  lines.push(L('Hand therapy once the infection is controlled (usually 24–48 hours after drainage): active movement exercises', `Early movement after hand infection (${HAND_BASIS})`));
  if (isYes(ctx.answers, f('stiffness'))) lines.push(L('Hand therapy referral now for stiffness', `Stiffness after hand infection (${HAND_BASIS})`));
  return { general: [G('Rehabilitation (physiotherapy / OT)', ...lines)] };
};

const bite: PlanRule = ctx => (ctx.phase === 'wound_review' && biteCause(ctx)
  ? { general: [G('Antibiotic prophylaxis and infection', biteExposureLine('Bite to the hand'))] } : null);

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  const t = typeOf(ctx);
  const minor = t === 'paronychia_acute' || t === 'paronychia_chronic' || t === 'herpetic_whitlow';
  if (!minor || iwii(ctx) >= 3) {
    const want = [answered(a, f('wbc')) ? '' : 'FBC', answered(a, f('crp')) ? '' : 'CRP', 'urea, electrolytes and creatinine', answered(a, 'core.glucose') ? '' : 'blood glucose'].filter(Boolean);
    lines.push(L(want.join(', '), `Hand infection needing more than local care (${HAND_BASIS})`));
  }
  if (!minor && (!answered(a, f('xray')) || isOneOf(a, f('xray'), 'not_done'))) {
    lines.push(L('X-ray of the hand: foreign body, gas, fracture, bone change', `${biteCause(ctx) ? 'Bite' : 'Hand infection'} (${HAND_BASIS})`));
  }
  if (urgentSurgeryReason(ctx) || isYes(a, f('pus'))) lines.push(L('Send pus or tissue for culture at drainage (before antibiotics where it does not delay them)', `Culture-directed antibiotics (${HAND_BASIS})`));
  if (iwii(ctx) >= 4) lines.push(L('Blood cultures', 'Systemic infection', 'urgent'));
  if (!answered(a, 'core.diabetes') || isOneOf(a, 'core.diabetes', 'not_screened')) lines.push(L('HbA1c: hand infections are often the first sign of diabetes', `Diabetes not known (${HAND_BASIS})`));
  return lines.length ? { problem: { investigations: lines } } : null;
};

const referrals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  const reason = urgentSurgeryReason(ctx);
  if (reason || isOneOf(ctx.answers, f('trend'), 'worse')) lines.push(L('Hand surgeon today', reason ?? 'Worsening hand infection', 'urgent'));
  lines.push(L('Hand therapist', `Movement and splinting (${HAND_BASIS})`));
  return { problem: { referrals: lines } };
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L('Mark the edge of the redness; review in 48 hours (daily when admitted): it should be settling', `Response to treatment (${HAND_BASIS})`),
  L('Check finger movement and sensation at each review', `Function (${HAND_BASIS})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Keep it up', 'Keep the hand raised above your heart as much as you can for the first days: it eases the pain and swelling.', HAND_BASIS),
  P('Move the fingers', 'When the therapist says so, move the fingers often: an infected hand stiffens quickly if it is kept still too long.', HAND_BASIS),
  P('Antibiotics', 'Take every dose of the antibiotic until the course is finished, even when it feels better.', HAND_BASIS),
  P('When to come back at once', 'Come the same day for fever, spreading redness or red streaks up the arm, more swelling, pain when you straighten the finger, or new numbness.', HAND_BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Hand infection review',
  summary: "Hand infection: paronychia, felon, tenosynovitis (Kanavel's signs), deep space, septic arthritis, bites — who needs surgery today, antibiotics, splinting and therapy, with the full treatment plan built as you go.",
  group: 'hand',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Hand infection',
  basis: [
    HAND_BASIS, KANAVEL,
    'International Wound Infection Institute. Wound infection in clinical practice (2022)',
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: 'TRAUMA-003', patientEducationIds: ['hand-surgery'] },
  sections: {
    wound_review: [INFECTION, EXAM, RISKS],
    follow_up: [INFECTION, PROGRESS],
  },
  includeCore: { wound_review: ['tetanus'], follow_up: ['wound_infection'] },
  carryForward: [f('side'), f('dominant'), f('type'), f('osteo_type'), f('digits'), f('cause')],
  planRules: [goals, surgery, handCare, bite, investigations, referrals, monitoring, counselling, diabetesNsaidBlock],
  // Owner's 26 Dec diabetic foot decision, extended to diabetes here (to confirm).
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: c => (typeOf(c) && typeOf(c) !== 'paronychia_chronic' ? 'Hand infection: treatment-course antibiotics' : null),
  emergencySurgery: c => (necrotising(c) ? 'Necrotising infection of the hand' : null),
  followUp: {
    wound_review: [
      { when: '48 hours', purpose: 'Is the infection settling? Drain any new pus; narrow the antibiotic by culture' },
      { when: '1 week', purpose: 'Hand therapy: movement and splint' },
    ],
    follow_up: [{ when: '1–2 weeks', schedule: { kind: 'once', startDay: 7, from: 'operation' }, purpose: 'Movement, strength and return to work' }],
  },
  handoffs: [
    { label: 'Necrotising soft-tissue infection', moduleId: 'necrotising_soft_tissue_infection', targetPhase: 'pre_op', phases: ['wound_review'], when: 'Necrotising features or gas on X-ray' },
  ],
};

export function handAbxInput(ctx: PlanContext): HandAbxInput {
  const a = ctx.answers;
  const t = typeOf(ctx);
  return {
    type: t,
    bite: biteCause(ctx),
    drained: isOneOf(a, f('drained'), 'bedside', 'theatre') || !!urgentSurgeryReason(ctx),
    cellulitis: iwii(ctx) >= 3 || t === 'cellulitis',
    systemic: iwii(ctx) >= 4,
    highRiskHost: diabetesRecorded(ctx) || chosen(a, 'core.immune').length > 0 || isYes(a, f('ivdu')),
    mrsaRisk: isYes(a, f('mrsa_risk')) || isYes(a, f('ivdu')),
    unanswered: answered(a, f('mrsa_risk')) ? [] : ['MRSA risk'],
  };
}

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Hand infection',
  phases: ['wound_review', 'follow_up'],
  diagnoses: handInfectionDiagnoses,
  medicines: (ctx, i) => (ctx.phase === 'wound_review' ? handAntibiotics(i, handAbxInput(ctx)) : null),
  largeOrDeepWound: ctx => isDeep(handAbxInput(ctx)) || necrotising(ctx),
  diabetes: diabetesRecorded,
  heavyExudate: ctx => isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const handInfectionReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['hand_infection_review']);
