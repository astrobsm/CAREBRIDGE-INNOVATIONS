/**
 * Pressure sore (pressure injury) review — a condition review
 * (owner-confirmed 27 Dec 2026). Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * Follows the NPIAP / EPUAP / PPPIA 2019 international guideline: stage
 * (1–4, unstageable, deep tissue injury, medical-device related, mucosal),
 * site, the Braden risk (core pressure section), the wound itself (core
 * TIMERS assessment, measured in the WoundProgress Monitor), infection on
 * the IWII continuum (core) and osteomyelitis, the support surface and
 * repositioning, continence and moisture, spinal cord injury with autonomic
 * dysreflexia, nutrition (condition/nutrition.ts: 30–35 kcal/kg, protein
 * 1.25–1.5 g/kg) and when to refer for surgery (debridement, flap:
 * pressure_sore_flap).
 *
 * Antibiotics only for spreading or systemic infection, or confirmed
 * osteomyelitis, through the shared antibiotic engine (dfuAntibiotics.ts):
 * spreading infection is treated like a moderate, systemic like a severe
 * polymicrobial soft-tissue infection. condition/define.ts adds the codes,
 * VTE prophylaxis, hydration, the 7-day meal plan and paracetamol.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, hasAny, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { iwiiStage } from '../../engine';
import { G, L, P, merge } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import type { ConditionDiagnosis } from '../../condition/types';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT, OSTEO_TYPE_OPTIONS, osteoTypeOf } from '../../condition/shared';
import { dfuAntibiotics } from '../limb_hand_burns/dfuAntibiotics';

export const PRESSURE_SORE_MODULE_ID = 'pressure_sore_review';
const ID = PRESSURE_SORE_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;

const NPIAP = 'NPIAP / EPUAP / PPPIA. Prevention and Treatment of Pressure Ulcers / Injuries: Clinical Practice Guideline (2019)';
const PVA = 'Consortium for Spinal Cord Medicine. Pressure ulcer prevention and treatment following spinal cord injury (2nd ed., PVA 2014); Autonomic dysreflexia (PVA 2020)';
const IWII = 'International Wound Infection Institute. Wound infection in clinical practice (2022)';

// ── The injury (carried forward) ────────────────────────────────────────────

export const PS_SITES = [
  { value: 'sacral', label: 'Sacrum / coccyx' },
  { value: 'ischial', label: 'Ischial tuberosity (buttock)' },
  { value: 'buttock', label: 'Buttock (other)' },
  { value: 'trochanteric', label: 'Greater trochanter (hip)' },
  { value: 'heel', label: 'Heel' },
  { value: 'ankle', label: 'Ankle / malleolus' },
  { value: 'elbow', label: 'Elbow' },
  { value: 'upper_back', label: 'Upper back (scapula, spine)' },
  { value: 'lower_back', label: 'Lower back' },
  { value: 'occiput', label: 'Occiput / head' },
  { value: 'other', label: 'Other site (ear, nose, foot, under a device…)' },
] as const;

const STAGES = [
  { value: 'stage_1', label: 'Stage 1 — non-blanchable redness, skin intact' },
  { value: 'stage_2', label: 'Stage 2 — partial-thickness loss, dermis exposed' },
  { value: 'stage_3', label: 'Stage 3 — full-thickness skin loss, fat visible' },
  { value: 'stage_4', label: 'Stage 4 — full-thickness loss with bone, tendon or muscle exposed', flag: 'amber' as const,
    flagReason: 'Stage 4: assess for osteomyelitis (probe to bone, imaging) and refer to plastic surgery (NPIAP/EPUAP 2019).' },
  { value: 'unstageable', label: 'Unstageable — base hidden by slough or eschar' },
  { value: 'dtpi', label: 'Deep tissue pressure injury — purple / maroon, intact or blood blister' },
  { value: 'mucosal', label: 'Mucosal membrane pressure injury (from a device)' },
];

const DETAILS: EncounterSection = {
  id: f('details'),
  title: 'The pressure injury',
  intent: 'Recorded once and carried forward. Site, side and stage set the diagnosis code (ICD-10-CM L89).',
  fields: [
    { id: f('site'), label: 'Site', kind: 'select', important: true, options: PS_SITES.map(s => ({ value: s.value, label: s.label })) },
    {
      id: f('side'), label: 'Side', kind: 'select', important: true,
      options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }, { value: 'midline', label: 'Midline' }, { value: 'bilateral', label: 'Both sides' }],
    },
    { id: f('stage'), label: 'Stage (NPIAP / EPUAP 2019)', kind: 'select', important: true, options: STAGES },
    {
      id: f('device'), label: 'Caused by a medical device (cast, splint, tube, collar, mask, catheter)', kind: 'boolean',
      flagWhenTrue: { level: 'amber', reason: 'Device-related pressure injury: remove, reposition or pad the device and check under it every shift (NPIAP/EPUAP 2019).' },
    },
    { id: f('device_what'), label: 'Which device', kind: 'text', showWhen: { field: f('device'), equals: ['true'] } },
    { id: f('weeks'), label: 'How long it has been present', kind: 'number', unit: 'weeks', min: 0, max: 520 },
    {
      id: f('immobility_cause'), label: 'Why the patient cannot move or feel the pressure', kind: 'select', important: true,
      options: [
        { value: 'sci', label: 'Spinal cord injury' },
        { value: 'neuro', label: 'Other neurological (stroke, MS, spina bifida, transverse myelitis)' },
        { value: 'frailty', label: 'Frailty, dementia or chronic illness' },
        { value: 'acute', label: 'Acute illness, surgery or ICU stay' },
        { value: 'other', label: 'Other' },
      ],
    },
    {
      id: f('sci_level'), label: 'Neurological level', kind: 'select',
      showWhen: { field: f('immobility_cause'), equals: ['sci', 'neuro'] },
      options: [
        { value: 't6_above', label: 'T6 or above (including cervical)', flag: 'amber',
          flagReason: 'Injury at T6 or above: risk of autonomic dysreflexia — a written dysreflexia plan on the ward (PVA 2020).' },
        { value: 'below_t6', label: 'Below T6' },
      ],
    },
    {
      id: f('dysreflexia_now'), label: 'Autonomic dysreflexia now (sudden high BP, pounding headache, flushing or sweating above the injury)', kind: 'boolean',
      showWhen: { field: f('sci_level'), equals: ['t6_above'] },
      flagWhenTrue: { level: 'red', reason: 'Autonomic dysreflexia is an emergency: sit the patient up, loosen clothing, check the bladder, bowel and the wound, and treat the blood pressure by the ward protocol (PVA 2020).' },
    },
  ],
};

// ── Why it happened, and is it controlled? ──────────────────────────────────

const CAUSES: EncounterSection = {
  id: f('causes'),
  title: 'Pressure, moisture and positioning',
  intent: 'The injury heals only when pressure, shear and moisture are controlled (NPIAP/EPUAP 2019). A blank answer is not taken as "controlled".',
  fields: [
    {
      id: f('surface'), label: 'Support surface now', kind: 'select', important: true,
      options: [
        { value: 'standard', label: 'Standard mattress only', flag: 'amber', flagReason: 'No pressure-redistributing surface: a high-specification surface is needed now (NPIAP/EPUAP 2019).' },
        { value: 'foam', label: 'High-specification foam (reactive)' },
        { value: 'active', label: 'Alternating-pressure or low-air-loss (active) mattress' },
        { value: 'air_fluidised', label: 'Air-fluidised bed' },
      ],
    },
    {
      id: f('turning'), label: 'Repositioning now', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'Not being turned / lies on the injury', flag: 'red', flagReason: 'Not repositioned: the injury cannot heal while it is loaded — start a turning schedule now.' },
        { value: 'irregular', label: 'Irregular' },
        { value: 'scheduled', label: 'Turned on a schedule, charted' },
        { value: 'independent', label: 'Moves independently' },
      ],
    },
    {
      id: f('sits'), label: 'Sits out in a chair or wheelchair', kind: 'select',
      options: [
        { value: 'no', label: 'No (in bed)' },
        { value: 'cushion', label: 'Yes, on a pressure-redistributing cushion' },
        { value: 'no_cushion', label: 'Yes, without a pressure cushion', flag: 'amber', flagReason: 'Sitting without a pressure cushion loads ischial and sacral injuries: seating assessment and a cushion.' },
      ],
    },
    {
      id: f('urine'), label: 'Urinary continence', kind: 'select', important: true,
      options: [
        { value: 'continent', label: 'Continent' },
        { value: 'catheter', label: 'Catheter (urethral or suprapubic)' },
        { value: 'incontinent', label: 'Incontinent', flag: 'amber', flagReason: 'Urinary incontinence: containment and skin protection (NPIAP/EPUAP 2019).' },
      ],
    },
    {
      id: f('faeces'), label: 'Faecal continence', kind: 'select', important: true,
      options: [
        { value: 'continent', label: 'Continent' },
        { value: 'occasional', label: 'Occasional soiling' },
        { value: 'frequent', label: 'Frequent soiling or diarrhoea', flag: 'amber', flagReason: 'Faecal soiling of a sacral or ischial injury: bowel programme and containment; discuss diversion with the surgeon if it continues.' },
      ],
    },
    { id: f('masd'), label: 'Moisture-associated skin damage around it (incontinence dermatitis, maceration)', kind: 'boolean' },
    {
      id: f('spasticity'), label: 'Spasms or spasticity that drag or shear the skin', kind: 'select',
      options: [{ value: 'none', label: 'None' }, { value: 'controlled', label: 'Present, controlled' }, { value: 'uncontrolled', label: 'Uncontrolled', flag: 'amber', flagReason: 'Uncontrolled spasms shear the wound: antispasticity treatment review.' }],
    },
    { id: f('contractures'), label: 'Contractures that prevent positioning off the injury', kind: 'boolean' },
  ],
};

// ── Infection and bone ──────────────────────────────────────────────────────

const BONE: EncounterSection = {
  id: f('bone'),
  title: 'Osteomyelitis and the tests',
  intent: 'Osteomyelitis under a stage 4 injury stops it healing and changes the plan (antibiotics for weeks, bone removal at surgery).',
  fields: [
    { id: f('probe_to_bone'), label: 'Probe reaches bone', kind: 'select', options: YES_NO },
    {
      id: f('imaging'), label: 'Imaging of the bone', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'xray_normal', label: 'X-ray: no bone change' },
        { value: 'xray_osteo', label: 'X-ray: bone destruction / periosteal reaction', flag: 'amber', flagReason: 'X-ray changes of osteomyelitis: confirm with bone biopsy where possible.' },
        { value: 'mri_normal', label: 'MRI: no osteomyelitis' },
        { value: 'mri_osteo', label: 'MRI: osteomyelitis', flag: 'amber', flagReason: 'Osteomyelitis on MRI: bone biopsy for culture and histology, surgical opinion.' },
      ],
    },
    {
      id: f('bone_biopsy'), label: 'Bone biopsy', kind: 'select',
      options: [{ value: 'not_done', label: 'Not done' }, { value: 'positive', label: 'Osteomyelitis (histology or culture)' }, { value: 'negative', label: 'No osteomyelitis' }],
    },
    {
      id: f('osteo_type'), label: 'If osteomyelitis is found: acute or chronic', kind: 'select', options: OSTEO_TYPE_OPTIONS,
      help: 'Sets the diagnosis code. Asked directly (owner decision 26 Dec), not inferred from how long the sore has been there.',
    },
    { id: f('crp'), label: 'CRP', kind: 'number', unit: 'mg/L', min: 0, max: 600 },
    { id: f('esr'), label: 'ESR', kind: 'number', unit: 'mm/h', min: 0, max: 150 },
    { id: f('wbc'), label: 'White cell count (WBC)', kind: 'number', unit: 'x10^9/L', min: 0.1, max: 200 },
    { id: f('recent_antibiotics'), label: 'Antibiotics in the last 3 months', kind: 'select', options: YES_NO },
    { id: f('mrsa_risk'), label: 'MRSA risk (MRSA before, hospital stay or dialysis in the last year, nursing home)', kind: 'select', options: YES_NO },
  ],
};

// ── Progress (follow-up) ────────────────────────────────────────────────────

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress since the last review',
  fields: [
    {
      id: f('trend'), label: 'Compared with 2 weeks ago (area in the Monitor, PUSH)', kind: 'select', important: true,
      options: [
        { value: 'smaller', label: 'Smaller, healing' },
        { value: 'same', label: 'No real change', flag: 'amber', flagReason: 'No progress in 2 weeks of good care: re-assess the cause, infection, osteomyelitis and nutrition (NPIAP/EPUAP 2019).' },
        { value: 'worse', label: 'Larger or deeper', flag: 'red', flagReason: 'Deteriorating pressure injury: look for infection, osteomyelitis and unrelieved pressure today.' },
      ],
    },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

type Stage = 'stage_1' | 'stage_2' | 'stage_3' | 'stage_4' | 'unstageable' | 'dtpi' | 'mucosal';
const stageOf = (ctx: PlanContext): Stage | null => {
  const s = ctx.answers[f('stage')];
  return typeof s === 'string' && STAGES.some(x => x.value === s) ? s as Stage : null;
};
const deep = (ctx: PlanContext) => ['stage_3', 'stage_4', 'unstageable'].includes(stageOf(ctx) ?? '');
/** IWII stage 0–4 from the core infection answers (0 when none were answered). */
const iwii = (ctx: PlanContext) => iwiiStage(ctx.answers).total ?? 0;
export const psOsteoConfirmed = (ctx: PlanContext) =>
  isOneOf(ctx.answers, f('bone_biopsy'), 'positive') || isOneOf(ctx.answers, f('imaging'), 'mri_osteo', 'xray_osteo');
const osteoSuspected = (ctx: PlanContext) =>
  psOsteoConfirmed(ctx) || isYes(ctx.answers, f('probe_to_bone')) || stageOf(ctx) === 'stage_4'
  || hasAny(ctx.answers, 'core.wound_exposed', 'bone') || (numOf(ctx.answers, f('esr')) ?? 0) > 70;
const site = (ctx: PlanContext) => String(ctx.answers[f('site')] ?? '');
const sci = (ctx: PlanContext) => isOneOf(ctx.answers, f('immobility_cause'), 'sci', 'neuro');
const highSci = (ctx: PlanContext) => isOneOf(ctx.answers, f('sci_level'), 't6_above');

/** ICD-10-CM L89 final character by stage. */
const STAGE_CHAR: Partial<Record<Stage, string>> = { unstageable: '0', stage_1: '1', stage_2: '2', stage_3: '3', stage_4: '4', dtpi: '6' };

/** The L89 codes for a site, side and stage (several for "both sides"), or the reason there is none. */
export function pressureUlcerCodes(siteV: string, side: string | null, stage: Stage | null): { codes: string[]; missing?: string } {
  if (stage === 'mucosal') return { codes: [], missing: 'mucosal pressure injuries are not staged and are coded by site, not L89: code it by the site' };
  const st = stage ? STAGE_CHAR[stage] : undefined;
  if (!st) return { codes: [], missing: 'record the stage' };
  if (!siteV) return { codes: [], missing: 'record the site' };
  const lateral: Record<string, string> = { elbow: '0', trochanteric: '2', ischial: '3', buttock: '3', ankle: '5', heel: '6' };
  if (siteV in lateral) {
    const c = lateral[siteV];
    if (!side) return { codes: [], missing: 'record the side' };
    const sides = side === 'bilateral' ? ['1', '2'] : side === 'right' ? ['1'] : side === 'left' ? ['2'] : ['0'];
    return { codes: sides.map(s => `L89.${c}${s}${st}`) };
  }
  if (siteV === 'sacral') return { codes: [`L89.15${st}`] };
  if (siteV === 'occiput') return { codes: [`L89.81${st}`] };
  if (siteV === 'other') return { codes: [`L89.89${st}`] };
  if (siteV === 'upper_back' || siteV === 'lower_back') {
    if (!side) return { codes: [], missing: 'record the side' };
    if (side === 'midline') return { codes: [`L89.10${st}`] };
    const up = siteV === 'upper_back';
    const sides = side === 'bilateral' ? ['right', 'left'] : [side];
    return { codes: sides.map(s => `L89.1${up ? (s === 'right' ? '1' : '2') : (s === 'right' ? '3' : '4')}${st}`) };
  }
  return { codes: [], missing: 'record the site' };
}

/**
 * The osteomyelitis code for the bone under the injury, by the acute / chronic
 * answer (asked directly), or null with the reason. Sacral: vertebral
 * osteomyelitis (M46.28, no acute / chronic split). Not known: M86.9.
 */
export function pressureOsteoCode(siteV: string, side: string | null, kind: 'acute' | 'chronic' | 'unknown' | null): { code: string | null; missing?: string } {
  if (siteV === 'sacral') return { code: 'M46.28' };
  if (kind == null) return { code: null, missing: 'answer whether the osteomyelitis is acute or chronic to code it' };
  if (kind === 'unknown') return { code: 'M86.9' };
  const k = kind === 'chronic' ? '6' : '1';
  if (siteV === 'ischial' || siteV === 'buttock') return { code: `M86.${k}8` };
  const s = side === 'right' ? '1' : side === 'left' ? '2' : null;
  if (siteV === 'trochanteric') return s ? { code: `M86.${k}5${s}` } : { code: null, missing: 'record the side to code it' };
  if (siteV === 'heel' || siteV === 'ankle') return s ? { code: `M86.${k}7${s}` } : { code: null, missing: 'record the side to code it' };
  return { code: null, missing: 'code it by the bone involved' };
}

export function pressureSoreDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const side = answered(a, f('side')) ? String(a[f('side')]) : null;
  const stage = stageOf(ctx);
  const { codes, missing } = pressureUlcerCodes(site(ctx), side, stage);
  const label = STAGES.find(s => s.value === stage)?.label.split(' — ')[0];
  const out: ConditionDiagnosis[] = [codes.length
    ? { problem: 'Pressure injury', code: codes.join(', '), primary: true, why: `${PS_SITES.find(s => s.value === site(ctx))?.label ?? ''}, ${label}${isYes(a, f('device')) ? ', device-related' : ''}` }
    : { problem: 'Pressure injury', primary: true, why: missing ?? 'record the site, side and stage' }];
  if (psOsteoConfirmed(ctx)) {
    const kind = osteoTypeOf(a, f('osteo_type'));
    const { code, missing: why2 } = pressureOsteoCode(site(ctx), side, kind);
    out.push({ problem: 'Osteomyelitis under the pressure injury', code: code ?? undefined,
      why: `${isOneOf(a, f('bone_biopsy'), 'positive') ? 'Bone biopsy' : 'Imaging'}${kind ? `, ${kind === 'unknown' ? 'acute or chronic not known' : kind}` : ''}${why2 ? `; ${why2}` : ''}`,
      goal: L('Treat the osteomyelitis: bone biopsy for culture, culture-directed antibiotics and removal of infected bone at surgery', `Osteomyelitis (${NPIAP})`) });
  }
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Take all pressure off the injury and keep it off: surface, repositioning, seating', `Pressure redistribution (${NPIAP})`),
  L('Heal the injury: clean, moist wound bed, dead tissue removed, infection treated, nutrition met', `Wound bed preparation (${NPIAP})`),
  L('Prevent new pressure injuries elsewhere', `Braden-guided prevention (${NPIAP})`),
] } } : ctx.phase === 'follow_up' ? { problem: { goals: [
  L('Keep pressure off the injury until it has healed, then keep the scar off-loaded', `Pressure redistribution (${NPIAP})`),
  L('Prevent recurrence: surface, seating, skin checks and Braden at every visit', `Braden-guided prevention (${NPIAP})`),
] } } : null);

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const want = [
    answered(a, f('wbc')) ? '' : 'FBC',
    answered(a, f('crp')) ? '' : 'CRP',
    'urea, electrolytes and creatinine',
    answered(a, 'core.albumin') ? '' : 'albumin',
    answered(a, 'core.glucose') ? '' : 'blood glucose',
  ].filter(Boolean);
  const lines: RuleLine[] = [L(want.join(', '), `Baseline for a pressure injury (${NPIAP})`)];
  if (iwii(ctx) >= 3) lines.push(L('Tissue sample for culture after cleansing and debridement; blood cultures if febrile', `Spreading or systemic infection (${IWII})`, 'urgent'));
  if (osteoSuspected(ctx) && !psOsteoConfirmed(ctx)) {
    if (!answered(a, f('esr'))) lines.push(L('ESR (above 70 mm/h supports osteomyelitis)', 'Possible osteomyelitis'));
    if (!answered(a, f('imaging')) || isOneOf(a, f('imaging'), 'not_done', 'xray_normal')) {
      lines.push(L('MRI of the underlying bone (X-ray where MRI is not available)', `Possible osteomyelitis: stage 4, bone probed or exposed (${NPIAP})`));
    }
  }
  if (psOsteoConfirmed(ctx) && !isOneOf(a, f('bone_biopsy'), 'positive', 'negative')) {
    lines.push(L('Bone biopsy for culture and histology (at debridement, before antibiotics where the patient is stable)', `Osteomyelitis to confirm and culture (${NPIAP})`));
  }
  return { problem: { investigations: lines } };
};

function woundCare(ctx: PlanContext): RuleLine[] {
  const s = stageOf(ctx);
  const heel = site(ctx) === 'heel';
  const lines: RuleLine[] = [];
  if (s === 'stage_1' || s === 'dtpi') {
    lines.push(L('Keep all pressure off the area; protect the skin with a film or a silicone foam dressing; do not massage', `${s === 'dtpi' ? 'Deep tissue injury' : 'Stage 1'} (${NPIAP})`));
    if (s === 'dtpi') lines.push(L('Watch daily: a deep tissue injury can open into a stage 3 or 4 wound over days', `Deep tissue injury (${NPIAP})`));
  } else if (s === 'stage_2') {
    lines.push(L('Moist wound healing: hydrocolloid, hydrogel or foam dressing; protect the edges', `Stage 2 (${NPIAP})`));
  } else if (s === 'stage_3' || s === 'stage_4') {
    lines.push(L('Remove dead tissue (sharp or autolytic debridement); fill the cavity loosely; absorbent dressing (alginate or foam) for the exudate', `${s === 'stage_3' ? 'Stage 3' : 'Stage 4'} (${NPIAP})`));
    lines.push(L('Consider negative-pressure wound therapy once the wound is clean and there is no untreated osteomyelitis', `Stage 3–4 (${NPIAP})`));
  } else if (s === 'unstageable') {
    lines.push(heel
      ? L('Stable, dry eschar on the heel: leave it intact and offload the heel; debride only if it becomes soft, wet or infected', `Unstageable heel injury (${NPIAP})`)
      : L('Debride the slough or eschar to see the base and stage it', `Unstageable injury (${NPIAP})`));
  } else if (s === 'mucosal') {
    lines.push(L('Move or pad the device; keep the mucosa moist and clean', `Mucosal pressure injury (${NPIAP})`));
  }
  if (isYes(ctx.answers, f('device'))) lines.push(L('Remove, reposition or pad the device; check the skin under it every shift', `Device-related injury (${NPIAP})`));
  if (iwii(ctx) >= 1 && iwii(ctx) <= 2) lines.push(L('Antiseptic dressing (povidone-iodine, cadexomer iodine, PHMB or honey) for 2 weeks, then review', `Local infection (${IWII})`));
  lines.push(L('Measure and photograph the injury at each dressing change, at least weekly, in the WoundProgress Monitor', `Healing tracked by area (${NPIAP})`));
  return lines;
}

const wound: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up'
  ? { general: [G('Wound care and dressings', ...woundCare(ctx))] } : null);

const pressureCare: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const s = stageOf(ctx);
  const braden = ctx.scores.braden?.total ?? null;
  const highRisk = (braden != null && braden <= 12) || deep(ctx);
  const lines: RuleLine[] = [];
  lines.push(highRisk
    ? L('Active support surface (alternating-pressure or low-air-loss mattress); air-fluidised bed for several stage 3–4 injuries', `${deep(ctx) ? 'Stage 3, 4 or unstageable injury' : `Braden ${braden}`} (${NPIAP})`)
    : L('High-specification reactive foam mattress at least', `${s ? STAGES.find(x => x.value === s)?.label.split(' — ')[0] : 'Pressure injury'}${braden != null ? `, Braden ${braden}` : ''} (${NPIAP})`));
  if (braden == null) lines.push(L('Complete the Braden score to set the surface and turning plan', 'Braden not recorded', 'urgent'));
  lines.push(L(`Reposition every ${highRisk && !isOneOf(a, f('surface'), 'active', 'air_fluidised') ? '2' : '2–4'} hours, charted; 30° side-lying tilt; never lie on the injury; head of the bed no higher than 30° unless needed`, `Repositioning (${NPIAP})`, isOneOf(a, f('turning'), 'none') ? 'urgent' : 'routine'));
  if (site(ctx) === 'heel' || site(ctx) === 'ankle') lines.push(L('Float the heels: a pillow under the calves or a heel-offloading boot, knees slightly bent', `Heel injury (${NPIAP})`));
  if (['sacral', 'ischial', 'buttock'].includes(site(ctx)) && !isOneOf(a, f('sits'), 'no')) {
    lines.push(L(deep(ctx)
      ? 'Limit sitting: no more than 60 minutes at a time, up to 3 times a day, on a pressure-redistributing cushion, with pressure relief every 15 minutes'
      : 'Sit on a pressure-redistributing cushion; relieve pressure every 15 minutes', `Sitting with a ${site(ctx)} injury (${NPIAP}; ${PVA})`));
  }
  if (isOneOf(a, f('urine'), 'incontinent') || isOneOf(a, f('faeces'), 'occasional', 'frequent') || isYes(a, f('masd'))) {
    lines.push(L('Clean soiling promptly with a pH-balanced cleanser; barrier cream or film; absorbent pads that wick moisture', `Incontinence and moisture (${NPIAP})`));
  }
  if (isOneOf(a, f('faeces'), 'frequent') && ['sacral', 'ischial', 'buttock'].includes(site(ctx))) {
    lines.push(L('Bowel programme; faecal containment device if diarrhoea; discuss temporary diversion with the surgeon if soiling continues', `Faecal soiling of a ${site(ctx)} injury (${PVA})`, 'urgent'));
  }
  if (!answered(a, f('urine')) || !answered(a, f('faeces'))) lines.push(L('Record urinary and faecal continence', 'Continence not recorded'));
  if (isOneOf(a, f('spasticity'), 'uncontrolled')) lines.push(L('Review antispasticity treatment with the doctor (baclofen, tizanidine)', `Spasms shear the wound (${PVA})`));
  if (isYes(a, f('contractures'))) lines.push(L('Physiotherapy for contractures so the patient can lie off the injury', `Contractures (${NPIAP})`));
  return { general: [G('Pressure care', ...lines)] };
};

const sciRule: PlanRule = ctx => {
  if (!highSci(ctx)) return null;
  const now = isYes(ctx.answers, f('dysreflexia_now'));
  return merge(
    { general: [G('Red flags — return immediately if',
      L('Autonomic dysreflexia: sudden high blood pressure with pounding headache, flushing or sweating — sit up, loosen clothing, check the bladder and bowel, treat by the ward protocol', `Spinal injury at T6 or above (${PVA})`, now ? 'urgent' : 'routine'))] },
    now ? { cautions: ['Autonomic dysreflexia now: sit up, remove the trigger (bladder, bowel, the wound, tight clothing) and treat the blood pressure by protocol before anything else.'] } : null,
  );
};

const infection: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const lines: RuleLine[] = [];
  if (iwii(ctx) >= 4) lines.push(L('Sepsis screen and resuscitation now (sepsis bundle); urgent surgical debridement of infected tissue', `Systemic infection from a pressure injury (${IWII})`, 'urgent'));
  if (isYes(ctx.answers, 'core.nsti_concern')) lines.push(L('Possible necrotising infection: emergency surgical exploration today', 'Necrotising features recorded', 'urgent'));
  return lines.length ? { problem: { treatment: lines } } : null;
};

const referrals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  const stuck = isOneOf(a, f('trend'), 'same', 'worse') || (numOf(a, f('weeks')) ?? 0) >= 6;
  if ((stageOf(ctx) === 'stage_4' || (deep(ctx) && stuck)) || psOsteoConfirmed(ctx) || hasAny(a, 'core.wound_exposed', 'bone', 'joint')) {
    lines.push(L('Plastic surgery: debridement, bone biopsy and flap closure once the causes are controlled', `${psOsteoConfirmed(ctx) ? 'Osteomyelitis' : stageOf(ctx) === 'stage_4' ? 'Stage 4' : 'Deep injury not healing'} (${NPIAP})`));
  }
  if (sci(ctx)) lines.push(L('Spinal injury / rehabilitation team: seating, bladder and bowel programmes', `Spinal cord or neurological injury (${PVA})`));
  if (!isOneOf(a, f('sits'), 'no')) lines.push(L('Physiotherapy / occupational therapy: seating assessment and a pressure-redistributing cushion', `Sitting with a pressure injury (${NPIAP})`));
  lines.push(L('Dietitian: nutrition assessment and supplements to meet protein and energy targets', `Pressure injury (${NPIAP})`));
  return { problem: { referrals: lines } };
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L('Inspect the skin over every bony prominence at least daily; Braden on admission, at each change and weekly', `Prevention (${NPIAP})`),
  L('Expect a smaller wound within 2 weeks of good care; if not, re-assess the cause, infection, bone and nutrition', `Healing trajectory (${NPIAP})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Pressure off', 'The sore heals only when nothing presses on it. Turn as planned, day and night, and never lie or sit on the sore.', NPIAP),
  P('Skin checks', 'Check the skin over the bones (back, hips, heels) every day; tell us of any red area that does not fade.', NPIAP),
  P('Food and drink', 'Eat the protein foods in the meal plan at every meal and drink as advised: the body needs them to rebuild the skin.', NPIAP),
  P('Keeping clean and dry', 'Clean the skin soon after any soiling and keep it dry; use the barrier cream as shown.', NPIAP),
  P('When to come back at once', 'Come the same day for fever, a bad smell, spreading redness, more pain, or the sore getting bigger or darker.', IWII),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Pressure sore review',
  summary: 'Pressure injury: stage and site (ICD-10 L89), Braden, wound bed, infection and osteomyelitis, surface and repositioning, continence, spinal injury — with the full treatment plan built as you go.',
  group: 'pressure',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Pressure injury',
  basis: [
    NPIAP, PVA, IWII,
    'NICE CG179 Pressure ulcers: prevention and management (2014)',
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: 'WOUND-003', patientEducationIds: ['pressure-sores'] },
  sections: {
    wound_review: [DETAILS, CAUSES, BONE],
    follow_up: [DETAILS, PROGRESS, CAUSES],
  },
  includeCore: { follow_up: ['wound_assessment', 'wound_infection', 'pressure'] },
  carryForward: [f('site'), f('side'), f('stage'), f('device'), f('immobility_cause'), f('sci_level'), f('osteo_type')],
  planRules: [goals, investigations, infection, wound, pressureCare, sciRule, referrals, monitoring, counselling, diabetesNsaidBlock],
  // Owner's 26 Dec diabetic foot decision, extended to diabetes here (to confirm).
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: c => (iwii(c) >= 3 || psOsteoConfirmed(c) ? 'Spreading or systemic infection, or osteomyelitis, of a pressure injury: treatment-course antibiotics' : null),
  followUp: {
    wound_review: [
      { when: 'Weekly', purpose: 'Measure, photograph and re-stage the injury; check the surface and turning chart' },
      { when: '2 weeks', purpose: 'Is it smaller? If not, re-assess cause, infection, bone and nutrition' },
    ],
    follow_up: [{ when: '1 week, then weekly until healed', schedule: { kind: 'next', startDay: 7, everyDays: 7, from: 'operation' }, purpose: 'Measure and photograph; Braden; surface and seating' }],
  },
  handoffs: [
    { label: 'Pressure injury reconstruction (flap)', moduleId: 'pressure_sore_flap', targetPhase: 'pre_op', when: 'Stage 3–4 not healing, or osteomyelitis' },
    { label: 'NPWT', route: '/npwt', when: 'A clean stage 3–4 wound' },
  ],
};

/** Spreading → moderate, systemic → severe; osteomyelitis alone → culture-directed, with microbiology. */
const medicines = (ctx: PlanContext, i: Parameters<typeof dfuAntibiotics>[1]) => {
  if (ctx.phase !== 'wound_review') return null;
  const level = iwii(ctx);
  const osteo = psOsteoConfirmed(ctx);
  if (level < 3) {
    return osteo
      ? { general: [G('Antibiotic prophylaxis and infection', L('Osteomyelitis without spreading infection: antibiotics by the bone biopsy culture, with microbiology, for about 6 weeks unless the infected bone is removed', `Osteomyelitis under a pressure injury (${NPIAP})`))] }
      : null;
  }
  const blank = (id: string) => !answered(ctx.answers, f(id));
  return dfuAntibiotics(ctx, i, {
    grade: level >= 4 ? '4' : '3',
    recentAntibiotics: isYes(ctx.answers, f('recent_antibiotics')),
    mrsaRisk: isYes(ctx.answers, f('mrsa_risk')),
    pseudomonasRisk: false,
    osteomyelitis: osteo,
    unanswered: [blank('recent_antibiotics') ? 'recent antibiotics' : '', blank('mrsa_risk') ? 'MRSA risk' : ''].filter(Boolean),
    reason: level >= 4 ? 'Systemic infection from a pressure injury' : 'Spreading infection of a pressure injury',
    basis: `${IWII}; polymicrobial cover as for a moderate / severe diabetic foot infection`,
  });
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Pressure sore',
  phases: ['wound_review', 'follow_up'],
  diagnoses: pressureSoreDiagnoses,
  medicines,
  // NICE NG89: no anti-embolism stockings on a leg or heel with a pressure injury, or with neuropathy.
  stockingsUnsafe: ctx => (site(ctx) === 'heel' || site(ctx) === 'ankle' ? 'pressure injury of the heel or ankle (NICE NG89)'
    : sci(ctx) ? 'neurological injury with loss of sensation (NICE NG89)' : null),
  largeOrDeepWound: ctx => deep(ctx) || (numOf(ctx.answers, 'core.wound_area') ?? 0) >= 10,
  diabetes: diabetesRecorded,
  heavyExudate: ctx => isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const pressureSoreReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['pressure_sore_review']);
