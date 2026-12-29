/**
 * Cellulitis / skin abscess review — a condition review (owner-confirmed
 * 27 Dec 2026; red flags start empirical IV antibiotics while surgery is
 * arranged, owner 27 Dec). Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * Severity by the Eron classification (CREST 2005) — it decides oral or IV
 * treatment and admission; abscess drainage (IDSA 2014: incision and
 * drainage is the treatment; antibiotics only with cellulitis, systemic
 * signs or immunosuppression); red flags for necrotising soft-tissue
 * infection, with a handoff to the necrotising soft-tissue infection review
 * (LRINEC) and emergency surgery; facial and orbital warning signs; bites.
 * Mark the edge, elevate, treat the portal of entry (tinea, a wound, an
 * ulcer) and lymphoedema to prevent recurrence (NICE NG141).
 *
 * The antibiotic engine is cellulitisAntibiotics.ts; condition/define.ts
 * adds the codes, VTE prophylaxis, hydration, the 7-day meal plan and
 * paracetamol. NSAIDs are blocked when diabetes is recorded (shared rule).
 * A hand or finger infection belongs in the hand infection review.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, chosen, hasAny, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { G, L, P, biteExposureLine } from '../../ruleKit';
import { iwiiStage } from '../../engine';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { CELLULITIS_BASIS, cellulitisAntibiotics, type CellulitisAbxInput, type CellulitisType, type EronClass } from './cellulitisAntibiotics';

export const CELLULITIS_MODULE_ID = 'cellulitis_abscess_review';
const ID = CELLULITIS_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;

const ERON = 'Eron LJ et al. Managing skin and soft tissue infections: expert panel recommendations (J Antimicrob Chemother 2003;52 Suppl 1:i3-17); CREST guidelines on cellulitis (2005)';

/** Sites, with the ICD-10-CM codes for cellulitis and abscess. `sided`: the code needs right or left. */
export const CELL_SITES = [
  { value: 'face', label: 'Face', cell: 'L03.211', abs: 'L02.01' },
  { value: 'periorbital', label: 'Around the eye (eyelids)', cell: 'L03.213', abs: 'L02.01' },
  { value: 'scalp', label: 'Scalp or head (not the face)', cell: 'L03.811', abs: 'L02.811' },
  { value: 'neck', label: 'Neck', cell: 'L03.221', abs: 'L02.11' },
  { value: 'axilla', label: 'Armpit', sided: true, cell: { right: 'L03.111', left: 'L03.112' }, abs: { right: 'L02.411', left: 'L02.412' } },
  { value: 'arm', label: 'Arm or forearm', sided: true, cell: { right: 'L03.113', left: 'L03.114' }, abs: { right: 'L02.413', left: 'L02.414' } },
  { value: 'chest', label: 'Chest wall or breast area', cell: 'L03.313', abs: 'L02.213' },
  { value: 'abdomen', label: 'Abdominal wall', cell: 'L03.311', abs: 'L02.211' },
  { value: 'back', label: 'Back', cell: 'L03.312', abs: 'L02.212' },
  { value: 'groin', label: 'Groin', cell: 'L03.314', abs: 'L02.214' },
  { value: 'perineum', label: 'Perineum', cell: 'L03.315', abs: 'L02.215' },
  { value: 'buttock', label: 'Buttock', cell: 'L03.317', abs: 'L02.31' },
  { value: 'leg', label: 'Thigh or leg', sided: true, cell: { right: 'L03.115', left: 'L03.116' }, abs: { right: 'L02.415', left: 'L02.416' } },
  { value: 'foot', label: 'Foot', sided: true, cell: { right: 'L03.115', left: 'L03.116' }, abs: { right: 'L02.611', left: 'L02.612' } },
  { value: 'toe', label: 'Toe', sided: true, cell: { right: 'L03.031', left: 'L03.032' }, abs: { right: 'L02.611', left: 'L02.612' } },
] as const;
type Site = typeof CELL_SITES[number]['value'];
const LEG_SITES: Site[] = ['leg', 'foot', 'toe'];

const ERON_OPTIONS: { value: EronClass; label: string; flag?: 'amber' | 'red'; flagReason?: string }[] = [
  { value: 'I', label: 'Class I — well, no fever or other signs of infection in the body, no uncontrolled illness' },
  { value: 'II', label: 'Class II — unwell (fever, feeling ill) or an illness that may slow recovery (diabetes, obesity, lymphoedema, kidney or liver disease)' },
  { value: 'III', label: 'Class III — very unwell (confusion, fast pulse, fast breathing, low blood pressure), unstable illness, or the limb is threatened', flag: 'red',
    flagReason: 'Eron III: admit for IV antibiotics.' },
  { value: 'IV', label: 'Class IV — sepsis, or a life-threatening infection such as necrotising fasciitis', flag: 'red',
    flagReason: 'Eron IV: sepsis or necrotising infection — sepsis bundle now; surgical review today.' },
];

// ── The infection (carried forward) ─────────────────────────────────────────

const INFECTION: EncounterSection = {
  id: f('infection'),
  title: 'The infection',
  intent: 'Type, site and side set the diagnosis code (ICD-10-CM). A blank answer is never taken as "no". A hand or finger infection: use the hand infection review.',
  fields: [
    {
      id: f('type'), label: 'Cellulitis or abscess', kind: 'select', important: true,
      options: [
        { value: 'cellulitis', label: 'Cellulitis (spreading redness, no pus collection)' },
        { value: 'abscess', label: 'Abscess (a collection of pus), little redness around it' },
        { value: 'abscess_cellulitis', label: 'Abscess with cellulitis around it' },
      ],
    },
    { id: f('site'), label: 'Site', kind: 'select', important: true, options: CELL_SITES.map(s => ({ value: s.value, label: s.label })) },
    {
      id: f('side'), label: 'Side', kind: 'select', important: true,
      showWhen: { field: f('site'), equals: CELL_SITES.filter(s => 'sided' in s).map(s => s.value) },
      options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }],
    },
    { id: f('days'), label: 'Days since it started', kind: 'number', unit: 'days', min: 0, max: 365 },
    {
      id: f('cause'), label: 'How it started', kind: 'select', important: true,
      options: [
        { value: 'none_known', label: 'No cause found' },
        { value: 'wound', label: 'A wound, ulcer, cut or surgical wound' },
        { value: 'skin', label: 'Broken skin: athlete\'s foot (tinea), eczema, scratching' },
        { value: 'injection', label: 'Injection or injecting drug use' },
        { value: 'insect', label: 'Insect bite' },
        { value: 'dog', label: 'Dog bite' },
        { value: 'cat', label: 'Cat bite', flag: 'amber', flagReason: 'Cat bites inoculate deep (Pasteurella): high infection risk.' },
        { value: 'human_bite', label: 'Human bite', flag: 'amber', flagReason: 'Human bite: high infection risk; blood-borne virus risk assessment.' },
        { value: 'other_animal', label: 'Other animal bite' },
      ],
    },
    {
      id: f('recurrence_risk'), label: 'Risks for coming back (tick all)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'previous', label: 'Cellulitis before in the same place' },
        { value: 'lymphoedema', label: 'Lymphoedema or chronic leg swelling' },
        { value: 'venous', label: 'Venous disease or leg ulcer' },
        { value: 'tinea', label: 'Athlete\'s foot (tinea pedis)' },
        { value: 'obesity', label: 'Obesity' },
      ],
    },
  ],
};

const SEVERITY: EncounterSection = {
  id: f('severity'),
  title: 'How severe: Eron class and red flags',
  intent: 'The Eron class decides tablets or a drip, and admission. Any red flag for necrotising infection means surgery today.',
  fields: [
    { id: f('eron'), label: 'Eron class', kind: 'select', important: true, options: ERON_OPTIONS },
    { id: f('extent_cm'), label: 'Size of the redness (longest length)', kind: 'number', unit: 'cm', min: 0, max: 200 },
    { id: f('edge_marked'), label: 'Edge of the redness marked with a pen, with date and time', kind: 'select', options: YES_NO },
    {
      id: f('nsti_flags'), label: 'Red flags for necrotising infection (tick each present)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'pain', label: 'Pain out of proportion to what is seen', flag: 'red', flagReason: 'Pain out of proportion: necrotising fasciitis until proven otherwise.' },
        { value: 'rapid', label: 'Spreading fast (hours) despite antibiotics', flag: 'red', flagReason: 'Rapid spread: necrotising infection — surgical review now.' },
        { value: 'bullae', label: 'Blisters, especially dark or blood-filled', flag: 'red', flagReason: 'Haemorrhagic bullae: necrotising infection.' },
        { value: 'necrosis', label: 'Grey or black skin', flag: 'red', flagReason: 'Skin necrosis: necrotising infection — emergency debridement.' },
        { value: 'crepitus', label: 'Crackling under the skin (gas)', flag: 'red', flagReason: 'Crepitus: gas-forming necrotising infection.' },
        { value: 'numb', label: 'Skin numb over the redness', flag: 'red', flagReason: 'Skin anaesthesia: nerve death in necrotising infection.' },
        { value: 'woody', label: 'Hard, woody swelling beyond the redness', flag: 'red', flagReason: 'Woody induration: necrotising fasciitis.' },
      ],
    },
    {
      id: f('orbital'), label: 'Eye signs (tick each present)', kind: 'multiselect', showWhen: { field: f('site'), equals: ['periorbital', 'face'] },
      options: [
        { value: 'none', label: 'None: eye moves freely, vision normal' },
        { value: 'proptosis', label: 'Eye pushed forward', flag: 'red', flagReason: 'Orbital cellulitis: same-day ophthalmology and ENT, CT of the orbits if available.' },
        { value: 'movement', label: 'Pain or double vision on moving the eye', flag: 'red', flagReason: 'Orbital cellulitis: same-day ophthalmology and ENT.' },
        { value: 'vision', label: 'Vision reduced or colours look washed out', flag: 'red', flagReason: 'Threat to sight: emergency ophthalmology.' },
      ],
    },
  ],
};

const ABSCESS: EncounterSection = {
  id: f('abscess'),
  title: 'The abscess',
  intent: 'An abscess is treated by drainage. Antibiotics are added only for cellulitis, systemic signs, immunosuppression or a bite.',
  fields: [
    { id: f('abscess_cm'), label: 'Abscess size', kind: 'number', unit: 'cm', min: 0, max: 50, showWhen: { field: f('type'), equals: ['abscess', 'abscess_cellulitis'] } },
    {
      id: f('ultrasound'), label: 'Ultrasound', kind: 'select', showWhen: { field: f('type'), equals: ['abscess', 'abscess_cellulitis', 'cellulitis'] },
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'collection', label: 'Shows a collection' },
        { value: 'no_collection', label: 'No collection' },
      ],
    },
    {
      id: f('drained'), label: 'Drainage', kind: 'select', showWhen: { field: f('type'), equals: ['abscess', 'abscess_cellulitis'] },
      options: [
        { value: 'needed', label: 'Needed, not done yet' },
        { value: 'bedside', label: 'Drained at the bedside / in clinic' },
        { value: 'theatre', label: 'Drained in theatre' },
        { value: 'spontaneous', label: 'Burst and drained by itself' },
      ],
    },
  ],
};

const RISKS: EncounterSection = {
  id: f('risks'),
  title: 'Antibiotic risks',
  intent: 'For the choice of antibiotic. A blank answer is not taken as "no": the plan asks for it.',
  fields: [
    { id: f('mrsa_risk'), label: 'MRSA risk (MRSA before, hospital stay or dialysis in the last year, injecting drug use, a pus-forming boil that keeps coming back)', kind: 'select', important: true, options: YES_NO },
    { id: f('wbc'), label: 'White cell count (WBC)', kind: 'number', unit: 'x10^9/L', min: 0.1, max: 200 },
    { id: f('crp'), label: 'CRP', kind: 'number', unit: 'mg/L', min: 0, max: 600 },
  ],
};

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress',
  fields: [
    {
      id: f('trend'), label: 'Redness compared with the marked edge', kind: 'select', important: true,
      options: [
        { value: 'better', label: 'Inside the edge and fading' },
        { value: 'same', label: 'At the edge, not spreading', flag: 'amber', flagReason: 'No better after 48–72 hours: look for pus, a deeper infection, a wrong diagnosis (DVT, gout, venous eczema) or resistance.' },
        { value: 'worse', label: 'Spreading beyond the edge', flag: 'red', flagReason: 'Spreading despite treatment: change to IV, look for pus or necrotising infection — surgical review today.' },
      ],
    },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

const typeOf = (ctx: PlanContext): CellulitisType | null => {
  const t = ctx.answers[f('type')];
  return t === 'cellulitis' || t === 'abscess' || t === 'abscess_cellulitis' ? t : null;
};
const siteOf = (ctx: PlanContext) => CELL_SITES.find(s => s.value === ctx.answers[f('site')]) ?? null;
const eronOf = (ctx: PlanContext): EronClass | null => {
  const e = ctx.answers[f('eron')];
  return e === 'I' || e === 'II' || e === 'III' || e === 'IV' ? e : null;
};
const biteCause = (ctx: PlanContext) => isOneOf(ctx.answers, f('cause'), 'dog', 'cat', 'human_bite', 'other_animal');
const iwii = (ctx: PlanContext) => iwiiStage(ctx.answers).total ?? 0;
export const nstiFlags = (ctx: PlanContext) => chosen(ctx.answers, f('nsti_flags')).filter(x => x !== 'none');
const necrotising = (ctx: PlanContext) => nstiFlags(ctx).length > 0 || isYes(ctx.answers, 'core.nsti_concern');
export const orbitalSigns = (ctx: PlanContext) => chosen(ctx.answers, f('orbital')).filter(x => x !== 'none').length > 0;
const drained = (ctx: PlanContext) => isOneOf(ctx.answers, f('drained'), 'bedside', 'theatre', 'spontaneous');
const hasAbscess = (ctx: PlanContext) => typeOf(ctx) === 'abscess' || typeOf(ctx) === 'abscess_cellulitis';
const onLeg = (ctx: PlanContext) => LEG_SITES.includes(String(ctx.answers[f('site')]) as Site);
const immunosuppressed = (ctx: PlanContext) => chosen(ctx.answers, 'core.immune').filter(x => x !== 'none').length > 0;
const systemic = (ctx: PlanContext) => iwii(ctx) >= 4 || eronOf(ctx) === 'IV';

/** The diagnoses with ICD-10-CM codes; a code is left out (and asked for) when an answer it needs is blank. */
export function cellulitisDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const t = typeOf(ctx);
  const s = siteOf(ctx);
  const side = isOneOf(ctx.answers, f('side'), 'right') ? 'right' : isOneOf(ctx.answers, f('side'), 'left') ? 'left' : null;
  const need = (what: string): ConditionDiagnosis => ({ problem: 'Cellulitis or skin abscess', primary: true, why: what });
  if (!t) return [need('record whether it is cellulitis, an abscess or both')];
  if (!s) return [need('record the site to code it')];
  if ('sided' in s && !side) return [need('record the side (right or left) to code it')];
  const pick = (c: string | { right: string; left: string }) => (typeof c === 'string' ? c : c[side as 'right' | 'left']);
  const where = `${side ? `${side} ` : ''}${s.label.toLowerCase()}`;
  const out: ConditionDiagnosis[] = [];
  if (t !== 'abscess') out.push({ problem: 'Cellulitis', code: pick(s.cell), primary: true, why: where });
  if (t !== 'cellulitis') out.push({ problem: 'Skin abscess', code: pick(s.abs), primary: true, why: where });
  if (biteCause(ctx)) {
    const c = String(ctx.answers[f('cause')] ?? '');
    const ext = c === 'dog' ? 'W54.0XXA' : c === 'cat' ? 'W55.01XA' : c === 'human_bite' ? 'W50.3XXA' : undefined;
    out.push({ problem: 'Bite (external cause)', code: ext, why: ext ? c.replace('_', ' ') : 'record which animal bit',
      goal: L('Treat the bite: wash, explore, leave open, antibiotics, tetanus and rabies or blood-borne virus risk', 'Bite (NICE NG184)') });
  }
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Stop the spread and clear the infection; drain any pus', `Cellulitis or abscess (${CELLULITIS_BASIS})`),
  L('Find and treat the way in (a wound, tinea, eczema, a bite) and the swelling that lets it come back', `Recurrence prevention (${CELLULITIS_BASIS})`),
] } } : ctx.phase === 'follow_up' ? { problem: { goals: [
  L('Redness gone, no pus, no fever', `Cellulitis or abscess (${CELLULITIS_BASIS})`),
  L('No return: skin care, treat tinea and leg swelling', `Recurrence prevention (${CELLULITIS_BASIS})`),
] } } : null);

const urgent: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  const flags = nstiFlags(ctx);
  if (necrotising(ctx)) {
    lines.push(L('Possible necrotising soft-tissue infection: surgical review now and emergency debridement; start the empirical IV antibiotics at once while surgery is arranged; complete the necrotising soft-tissue infection review (LRINEC)',
      `Red flags: ${flags.length ? flags.join(', ') : 'necrotising features recorded'} (${CELLULITIS_BASIS})`, 'urgent'));
  }
  if (orbitalSigns(ctx)) {
    lines.push(L('Orbital cellulitis suspected: same-day ophthalmology and ENT; CT of the orbits and sinuses if available', `Eye signs with cellulitis near the eye (${CELLULITIS_BASIS})`, 'urgent'));
  }
  if (eronOf(ctx) === 'III' || eronOf(ctx) === 'IV' || iwii(ctx) >= 4) {
    lines.push(L('Admit for IV antibiotics; sepsis screen (lactate, blood cultures before the first dose) and the sepsis bundle if criteria are met', `${eronOf(ctx) ? `Eron ${eronOf(ctx)}` : 'Systemic infection'} (${ERON})`, 'urgent'));
  }
  return lines.length ? { problem: { treatment: lines } } : null;
};

const localCare: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  if (hasAbscess(ctx) && !drained(ctx)) {
    lines.push(L('Incision and drainage of the abscess (local anaesthetic, or theatre if large, deep or near the face, hand, breast or perineum); break up the loculi; send pus for culture; pack only if large',
      `Abscess (${CELLULITIS_BASIS})`, 'urgent'));
  }
  if (biteCause(ctx)) lines.push(L('Irrigate the bite with plenty of saline, debride dead tissue; leave it open', 'Bite (NICE NG184)', 'urgent'));
  if (!isYes(ctx.answers, f('edge_marked'))) {
    lines.push(L('Mark the edge of the redness with a skin pen, with the date and time, to judge the response', `Cellulitis response (${CELLULITIS_BASIS})`));
  }
  lines.push(L(onLeg(ctx) ? 'Raise the leg above the hip when sitting or lying' : 'Raise the affected part where possible', `Reduces swelling and speeds recovery (${CELLULITIS_BASIS})`));
  if (hasAny(ctx.answers, f('recurrence_risk'), 'tinea') || isOneOf(ctx.answers, f('cause'), 'skin')) {
    lines.push(L('Treat athlete\'s foot or the broken skin (topical antifungal, emollient) — the way in for recurrence', `Portal of entry (${CELLULITIS_BASIS})`));
  }
  return { general: [G('Wound care and dressings', ...lines)] };
};

const bite: PlanRule = ctx => (ctx.phase === 'wound_review' && biteCause(ctx)
  ? { general: [G('Antibiotic prophylaxis and infection', biteExposureLine('Bite with cellulitis or abscess'))] } : null);

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  const e = eronOf(ctx);
  if (e !== 'I' || hasAbscess(ctx)) {
    const want = [answered(a, f('wbc')) ? '' : 'FBC', answered(a, f('crp')) ? '' : 'CRP', 'urea, electrolytes and creatinine', answered(a, 'core.glucose') ? '' : 'blood glucose'].filter(Boolean);
    lines.push(L(want.join(', '), `Cellulitis or abscess needing more than tablets at home (${CELLULITIS_BASIS})`));
  }
  if (e === 'III' || e === 'IV' || iwii(ctx) >= 4) lines.push(L('Blood cultures before the first IV dose; lactate', 'Systemic infection', 'urgent'));
  if (hasAbscess(ctx)) lines.push(L('Send pus for culture and sensitivity at drainage', `Abscess (${CELLULITIS_BASIS})`));
  if (typeOf(ctx) === 'cellulitis' && !answered(a, f('ultrasound'))) {
    lines.push(L('Bedside ultrasound if a hidden collection is possible (firm, tender lump)', `Occult abscess (${CELLULITIS_BASIS})`));
  }
  if (necrotising(ctx)) lines.push(L('LRINEC bloods (CRP, WBC, haemoglobin, sodium, creatinine, glucose); do not delay surgery for them', 'Necrotising infection suspected', 'urgent'));
  if (!answered(a, 'core.diabetes') || isOneOf(a, 'core.diabetes', 'not_screened')) lines.push(L('HbA1c: recurrent skin infection can be the first sign of diabetes', `Diabetes not known (${CELLULITIS_BASIS})`));
  if (onLeg(ctx) && typeOf(ctx) === 'cellulitis') {
    lines.push(L('If both legs are red, or there is no fever or raised CRP: think of venous eczema, DVT or gout before treating as cellulitis (Doppler for DVT if suspected)', `Cellulitis mimics (${CELLULITIS_BASIS})`));
  }
  return lines.length ? { problem: { investigations: lines } } : null;
};

const referrals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  if (necrotising(ctx) || isOneOf(ctx.answers, f('trend'), 'worse')) lines.push(L('Surgeon today', necrotising(ctx) ? 'Necrotising features' : 'Spreading despite treatment', 'urgent'));
  if (orbitalSigns(ctx)) lines.push(L('Ophthalmology and ENT today', 'Orbital signs', 'urgent'));
  if (hasAny(ctx.answers, f('recurrence_risk'), 'lymphoedema')) lines.push(L('Lymphoedema service once the infection has settled (compression, skin care)', `Lymphoedema and recurrent cellulitis (${CELLULITIS_BASIS})`));
  if (hasAny(ctx.answers, f('recurrence_risk'), 'venous')) lines.push(L('Assess the venous disease once settled (venous leg ulcer review)', `Venous disease (${CELLULITIS_BASIS})`));
  return lines.length ? { problem: { referrals: lines } } : null;
};

const recurrence: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up' && ctx.phase !== 'wound_review') return null;
  if (!hasAny(ctx.answers, f('recurrence_risk'), 'previous')) return null;
  return { problem: { treatment: [L('Two or more episodes in a year in the same place: discuss long-term preventive antibiotics with the consultant once the risk factors are treated',
    `Recurrent cellulitis (${CELLULITIS_BASIS})`)] } };
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L(`Review at 48 hours (daily when admitted): the redness should stay inside the marked edge${systemic(ctx) ? '; observations every 4 hours' : ''}`, `Response to treatment (${CELLULITIS_BASIS})`),
  L('Redness may look worse in the first 24 hours of antibiotics: judge spread against the marked edge, not colour alone', `Early course (${CELLULITIS_BASIS})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('The pen line', 'We drew a line around the redness. If the redness spreads past the line, come back the same day.', CELLULITIS_BASIS),
  P('Keep it up', onLeg(ctx) ? 'Raise your leg above your hip when you sit or lie down.' : 'Keep the area raised when you can.', CELLULITIS_BASIS),
  P('Antibiotics', 'Take every dose until the course is finished, even when it looks better.', CELLULITIS_BASIS),
  P('Skin care', 'Keep the skin clean and moisturised; treat athlete\'s foot between the toes; cover cuts.', CELLULITIS_BASIS),
  P('When to come back at once', 'Come the same day for fever or shivering, redness spreading past the line, blisters, grey or black skin, very bad pain, or feeling confused.', CELLULITIS_BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Cellulitis / abscess review',
  summary: 'Cellulitis and skin abscess: Eron class, drainage, red flags for necrotising infection, eye signs, bites, antibiotics by severity — with the full treatment plan built as you go.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Cellulitis / skin abscess',
  basis: [
    CELLULITIS_BASIS, ERON,
    'International Wound Infection Institute. Wound infection in clinical practice (2022)',
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'No cellulitis record in src/data/patientEducation.ts; counselling points are in this review.' },
  sections: {
    wound_review: [INFECTION, SEVERITY, ABSCESS, RISKS],
    follow_up: [INFECTION, PROGRESS, SEVERITY],
  },
  includeCore: { wound_review: ['tetanus'] },
  carryForward: [f('type'), f('site'), f('side'), f('cause'), f('recurrence_risk'), f('mrsa_risk')],
  planRules: [goals, urgent, localCare, bite, investigations, referrals, recurrence, monitoring, counselling, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: c => (typeOf(c) && !(typeOf(c) === 'abscess' && drained(c)) ? 'Cellulitis or abscess: treatment-course antibiotics' : null),
  emergencySurgery: c => (necrotising(c) ? 'Necrotising soft-tissue infection suspected' : null),
  followUp: {
    wound_review: [
      { when: '48 hours', purpose: 'Is the redness inside the marked edge? Drain any pus; narrow the antibiotic by culture' },
      { when: '5–7 days', purpose: 'Stop the antibiotic if settled; treat the way in and the swelling' },
    ],
    follow_up: [{ when: '1 week', schedule: { kind: 'once', startDay: 7, from: 'operation' }, purpose: 'Settled? Recurrence prevention' }],
  },
  handoffs: [
    { label: 'Necrotising soft-tissue infection (LRINEC)', moduleId: 'necrotising_soft_tissue_infection', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Any red flag for necrotising infection' },
    { label: 'Soft-tissue infection protocol', route: '/sti-protocol', phases: ['wound_review'], when: 'Necrotising infection suspected: the NSTI assessment form' },
    { label: 'Hand infection review', moduleId: 'hand_infection_review', phases: ['wound_review'], when: 'The infection is on the hand or a finger' },
  ],
};

export function cellulitisAbxInput(ctx: PlanContext): CellulitisAbxInput {
  const a = ctx.answers;
  const t = typeOf(ctx);
  const s = siteOf(ctx);
  return {
    type: t,
    eron: eronOf(ctx),
    drained: drained(ctx),
    facial: s?.value === 'face' || s?.value === 'periorbital',
    orbital: orbitalSigns(ctx),
    bite: biteCause(ctx),
    necrotising: necrotising(ctx),
    systemic: systemic(ctx),
    highRiskHost: diabetesRecorded(ctx) || immunosuppressed(ctx) || isOneOf(a, f('cause'), 'injection'),
    immunosuppressed: immunosuppressed(ctx),
    mrsaRisk: isYes(a, f('mrsa_risk')) || isOneOf(a, f('cause'), 'injection'),
    unanswered: answered(a, f('mrsa_risk')) ? [] : ['MRSA risk'],
  };
}

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Cellulitis / abscess',
  phases: ['wound_review', 'follow_up'],
  diagnoses: cellulitisDiagnoses,
  medicines: (ctx, i) => (ctx.phase === 'wound_review' ? cellulitisAntibiotics(i, cellulitisAbxInput(ctx)) : null),
  // NICE NG89: no anti-embolism stockings on an infected leg.
  stockingsUnsafe: ctx => (onLeg(ctx) ? 'cellulitis or abscess of the leg (NICE NG89)' : null),
  largeOrDeepWound: ctx => necrotising(ctx) || (numOf(ctx.answers, f('abscess_cm')) ?? 0) >= 5,
  diabetes: diabetesRecorded,
  heavyExudate: ctx => isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const cellulitisAbscessReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['cellulitis_abscess_review']);
