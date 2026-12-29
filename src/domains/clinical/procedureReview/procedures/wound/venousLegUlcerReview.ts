/**
 * Venous leg ulcer review — a condition review (owner-confirmed 27 Dec
 * 2026). Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * Follows SIGN 120 (2010), NICE CKS leg ulcer – venous (2023) and the
 * EWMA / ESVS guidance: confirm the venous cause and exclude arterial
 * disease; the ABPI is measured before any compression (blank: no
 * compression is suggested, and the plan asks for it):
 *   ABPI 0.8–1.3: full compression, about 40 mmHg at the ankle (multilayer
 *     or two-layer system, applied by a trained nurse);
 *   ABPI 0.5–0.79: reduced compression (about 20–25 mmHg) only with
 *     vascular advice; vascular referral;
 *   ABPI under 0.5 or over 1.3: no compression; vascular referral (critical
 *     ischaemia, or calcified arteries that give a falsely high reading).
 * Diabetes, neuropathy or heart failure: compression with caution.
 * Then: wound bed care under compression, venous eczema, infection on the
 * IWII continuum (cellulitis antibiotics only when spreading or systemic),
 * pain, early referral for superficial venous ablation (EVRA, NEJM 2018),
 * pentoxifylline as a prescription (SIGN 120; owner 27 Dec 2026: a real,
 * editable prescription, one line only when the diabetic wound support set
 * already prescribes it), biopsy of an atypical or
 * non-healing ulcer, and lifelong hosiery to prevent recurrence.
 *
 * condition/define.ts adds the codes, VTE prophylaxis, hydration, the 7-day
 * meal plan and paracetamol; condition/followUp.ts the healing check.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, chosen, hasAny, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { iwiiStage } from '../../engine';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { cellulitisAntibiotics } from './cellulitisAntibiotics';
import type { RxSpec } from '../../condition/rx';
import { bundleApplies, pentoxifyllineLine } from '../../core/diabeticWoundBundle';
import { recordFacts } from '../../core/recordFacts';
import { ageInMonths } from '../../core/age';

export const VLU_MODULE_ID = 'venous_leg_ulcer_review';
const ID = VLU_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;

export const VLU_BASIS = 'SIGN 120 Management of chronic venous leg ulcers (2010); NICE CKS Leg ulcer – venous (2023); ESVS chronic venous disease guideline (2022)';
const EVRA = 'Gohel MS et al. EVRA trial: early endovenous ablation in venous ulceration. N Engl J Med 2018;378:2105-14';
const IWII = 'International Wound Infection Institute. Wound infection in clinical practice (2022)';

/** Ulcer sites on the leg, with the ICD-10-CM site digit (I83.0x / I83.2x and L97). */
export const VLU_SITES = [
  { value: 'calf', label: 'Calf (lower leg above the ankle)', digit: '2' },
  { value: 'ankle', label: 'Ankle / gaiter area / malleolus', digit: '3' },
  { value: 'heel_midfoot', label: 'Heel or midfoot', digit: '4' },
  { value: 'foot_other', label: 'Other part of the foot', digit: '5' },
  { value: 'lower_leg_other', label: 'Other part of the lower leg (shin)', digit: '8' },
  { value: 'thigh', label: 'Thigh', digit: '1' },
] as const;

const DEPTH_DIGIT: Record<string, string> = { skin: '1', fat: '2', muscle_necrosis: '3', bone_necrosis: '4', muscle: '5', bone: '6' };

// ── The ulcer and the venous disease (carried forward) ──────────────────────

const ULCER: EncounterSection = {
  id: f('ulcer'),
  title: 'The ulcer and the veins',
  intent: 'Leg, site, depth and the cause of the venous disease set the diagnosis codes (ICD-10-CM). Size and tissue are in the wound assessment; measure the ulcer in the Wound Progress Monitor.',
  fields: [
    {
      id: f('side'), label: 'Leg', kind: 'select', important: true,
      options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }, { value: 'both', label: 'Both legs' }],
    },
    { id: f('site'), label: 'Ulcer site', kind: 'select', important: true, options: VLU_SITES.map(s => ({ value: s.value, label: s.label })) },
    {
      id: f('ulcer_depth'), label: 'Deepest tissue in the ulcer', kind: 'select', important: true,
      options: [
        { value: 'skin', label: 'Skin breakdown only' },
        { value: 'fat', label: 'Fat layer exposed' },
        { value: 'muscle', label: 'Muscle or tendon involved, no necrosis' },
        { value: 'muscle_necrosis', label: 'Muscle necrosis' },
        { value: 'bone', label: 'Bone involved, no necrosis', flag: 'amber', flagReason: 'Bone in a leg ulcer is unusual for venous disease: think of another cause and of osteomyelitis.' },
        { value: 'bone_necrosis', label: 'Bone necrosis' },
      ],
    },
    { id: f('weeks'), label: 'How long it has been open', kind: 'number', unit: 'weeks', min: 0, max: 1040, important: true },
    {
      id: f('episode'), label: 'First ulcer or recurrence', kind: 'select',
      options: [{ value: 'first', label: 'First ulcer' }, { value: 'recurrent', label: 'Has had a leg ulcer before (recurrence)' }],
    },
    {
      id: f('cause'), label: 'Cause of the venous disease', kind: 'select', important: true,
      options: [
        { value: 'varicose', label: 'Varicose veins (superficial reflux)' },
        { value: 'post_thrombotic', label: 'After a DVT (post-thrombotic)' },
        { value: 'not_known', label: 'Not known yet (duplex not done)' },
      ],
    },
    {
      id: f('venous_signs'), label: 'Signs of venous disease (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these', flag: 'amber', flagReason: 'No venous signs: question the diagnosis (arterial, diabetic, vasculitic, malignant, sickle cell, pressure).' },
        { value: 'varicose', label: 'Varicose veins' },
        { value: 'oedema', label: 'Ankle swelling' },
        { value: 'pigmentation', label: 'Brown staining (haemosiderin)' },
        { value: 'eczema', label: 'Venous eczema (itchy, red, scaly skin)' },
        { value: 'lipodermatosclerosis', label: 'Hard, tight skin (lipodermatosclerosis) or white scars (atrophie blanche)' },
      ],
    },
    {
      id: f('atypical'), label: 'Atypical features (tick all)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None' },
        { value: 'rolled_edge', label: 'Rolled or raised edge, or tissue growing over the edge', flag: 'red', flagReason: 'Possible skin cancer (Marjolin ulcer, basal or squamous cell carcinoma): biopsy.' },
        { value: 'unusual_site', label: 'Unusual site (above mid-calf, on the foot) or many ulcers' },
        { value: 'punched_out', label: 'Punched-out, very painful, with a purple edge', flag: 'amber', flagReason: 'Think of vasculitis or pyoderma gangrenosum: do not debride pyoderma; specialist advice.' },
      ],
    },
  ],
};

const ARTERIAL: EncounterSection = {
  id: f('arterial'),
  title: 'Blood supply: ABPI before compression',
  intent: 'Compression is safe only when arterial disease is excluded. The ABPI (ankle–brachial pressure index) of the ulcer leg is required. A blank ABPI is never taken as normal: no compression is suggested until it is measured.',
  fields: [
    { id: f('abpi'), label: 'ABPI of the ulcer leg', kind: 'number', min: 0, max: 3, important: true, help: 'Highest ankle pressure ÷ highest arm pressure (hand-held Doppler).' },
    { id: f('abpi_other'), label: 'ABPI of the other leg', kind: 'number', min: 0, max: 3, showWhen: { field: f('side'), equals: ['both'] } },
    {
      id: f('pulses'), label: 'Foot pulses', kind: 'select',
      options: [{ value: 'present', label: 'Present' }, { value: 'weak', label: 'Weak or one absent' }, { value: 'absent', label: 'Absent', flag: 'amber', flagReason: 'Absent foot pulses: arterial disease likely — vascular assessment.' }],
    },
    { id: f('rest_pain'), label: 'Pain in the foot at night, eased by hanging the leg down', kind: 'select', options: YES_NO },
    {
      id: f('neuropathy'), label: 'Feeling lost in the foot (10 g monofilament)', kind: 'select',
      options: [{ value: 'normal', label: 'Normal' }, { value: 'lost', label: 'Lost', flag: 'amber', flagReason: 'Neuropathy: compression may injure the foot unnoticed — pad bony points and check the skin at each change.' }, { value: 'not_tested', label: 'Not tested' }],
    },
    {
      id: f('duplex'), label: 'Venous duplex scan', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'superficial', label: 'Superficial reflux (treatable by ablation)' },
        { value: 'deep', label: 'Deep reflux or obstruction' },
        { value: 'mixed', label: 'Superficial and deep' },
        { value: 'normal', label: 'No reflux', flag: 'amber', flagReason: 'No venous reflux: question the venous diagnosis.' },
      ],
    },
  ],
};

const COMPRESSION: EncounterSection = {
  id: f('compression'),
  title: 'Compression and pain',
  fields: [
    {
      id: f('compression_now'), label: 'Compression now', kind: 'select',
      options: [
        { value: 'none', label: 'None' },
        { value: 'full', label: 'Full (about 40 mmHg multilayer or two-layer)' },
        { value: 'reduced', label: 'Reduced (about 20–25 mmHg)' },
        { value: 'hosiery', label: 'Compression stockings' },
      ],
    },
    { id: f('compression_tolerated'), label: 'Tolerates the compression', kind: 'select', options: YES_NO, showWhen: { field: f('compression_now'), equals: ['full', 'reduced', 'hosiery'] } },
    { id: f('mobility_ankle'), label: 'Ankle moves freely (calf muscle pump)', kind: 'select', options: YES_NO },
  ],
};

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress',
  fields: [
    {
      id: f('status'), label: 'The ulcer now', kind: 'select', important: true,
      options: [
        { value: 'healing', label: 'Getting smaller' },
        { value: 'static', label: 'No change', flag: 'amber', flagReason: 'Not healing: check the compression is worn, the ABPI, infection, and the diagnosis (biopsy).' },
        { value: 'worse', label: 'Larger or deeper', flag: 'amber', flagReason: 'Worse: infection, arterial disease, wrong diagnosis or compression not tolerated.' },
        { value: 'healed', label: 'Healed' },
      ],
    },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

export const abpiOf = (ctx: PlanContext): number | null => {
  const v = numOf(ctx.answers, f('abpi'));
  return v != null && v > 0 ? v : null;
};
/** The lowest recorded ABPI (both legs when both are ulcerated). */
const lowestAbpi = (ctx: PlanContext): number | null => {
  const vals = [abpiOf(ctx), numOf(ctx.answers, f('abpi_other'))].filter((x): x is number => x != null && x > 0);
  return vals.length ? Math.min(...vals) : null;
};
const highestAbpi = (ctx: PlanContext): number | null => {
  const vals = [abpiOf(ctx), numOf(ctx.answers, f('abpi_other'))].filter((x): x is number => x != null && x > 0);
  return vals.length ? Math.max(...vals) : null;
};
const iwii = (ctx: PlanContext) => iwiiStage(ctx.answers).total ?? 0;
const arterialSigns = (ctx: PlanContext) => isOneOf(ctx.answers, f('pulses'), 'absent') || isYes(ctx.answers, f('rest_pain')) || isOneOf(ctx.answers, 'core.pvd', 'suspected', 'confirmed');
const heartFailure = (ctx: PlanContext) => hasAny(ctx.answers, 'core.cardiac', 'heart_failure');
const neuropathy = (ctx: PlanContext) => isOneOf(ctx.answers, f('neuropathy'), 'lost');
const atypical = (ctx: PlanContext) => chosen(ctx.answers, f('atypical')).filter(x => x !== 'none');
const healed = (ctx: PlanContext) => isOneOf(ctx.answers, f('status'), 'healed');

export type CompressionBand = 'unknown' | 'full' | 'reduced' | 'none_low' | 'none_high';
/** The compression decision from the ABPI (the lowest leg decides; a reading over 1.3 on either leg is unreliable). */
export function compressionBand(ctx: PlanContext): CompressionBand {
  const lo = lowestAbpi(ctx);
  const hi = highestAbpi(ctx);
  if (lo == null || hi == null) return 'unknown';
  if (hi > 1.3) return 'none_high';
  if (lo < 0.5) return 'none_low';
  if (lo < 0.8) return 'reduced';
  return 'full';
}

/** ICD-10-CM codes. A code is left out (and asked for) when an answer it needs is blank. */
export function vluDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const need = (what: string): ConditionDiagnosis => ({ problem: 'Venous leg ulcer', primary: true, why: what });
  const sideAns = a[f('side')];
  const sides: ('right' | 'left')[] = sideAns === 'right' ? ['right'] : sideAns === 'left' ? ['left'] : sideAns === 'both' ? ['right', 'left'] : [];
  const site = VLU_SITES.find(s => s.value === a[f('site')]);
  const cause = a[f('cause')];
  if (!sides.length) return [need('record the leg (right, left or both) to code it')];
  if (!site) return [need('record the ulcer site to code it')];
  if (cause !== 'varicose' && cause !== 'post_thrombotic' && cause !== 'not_known') return [need('record the cause of the venous disease to code it')];
  const inflamed = hasAny(a, f('venous_signs'), 'eczema');
  const depth = DEPTH_DIGIT[String(a[f('ulcer_depth')])] ?? '9';
  const out: ConditionDiagnosis[] = [];
  for (const side of sides) {
    const s = side === 'right' ? '1' : '2';
    let vein: string;
    let label: string;
    if (cause === 'varicose') { vein = `I83.${inflamed ? '2' : '0'}${s}${site.digit}`; label = `Varicose veins with ulcer${inflamed ? ' and inflammation' : ''}`; }
    else if (cause === 'post_thrombotic') { vein = `I87.0${inflamed ? '3' : '1'}${s}`; label = `Post-thrombotic syndrome with ulcer${inflamed ? ' and inflammation' : ''}`; }
    else { vein = `I87.3${inflamed ? '3' : '1'}${s}`; label = `Chronic venous hypertension with ulcer${inflamed ? ' and inflammation' : ''}`; }
    out.push({ problem: 'Venous leg ulcer', code: vein, primary: true, why: `${label}, ${side} leg` });
    out.push({ problem: 'Venous leg ulcer', code: `L97.${site.digit}${s}${depth}`, primary: true,
      why: `${side} ${site.label.toLowerCase()}${depth === '9' ? ', depth not recorded' : ''}` });
  }
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Heal the ulcer with compression once arterial disease is excluded', `Venous leg ulcer (${VLU_BASIS})`),
  L('Treat the vein problem and prevent the ulcer coming back', `Recurrence (${VLU_BASIS}; ${EVRA})`),
] } } : ctx.phase === 'follow_up' ? { problem: { goals: [
  healed(ctx)
    ? L('Ulcer healed: keep it healed with lifelong compression stockings', `Recurrence prevention (${VLU_BASIS})`)
    : L('Ulcer smaller at each review, healing within 12–24 weeks', `Venous leg ulcer (${VLU_BASIS})`),
] } } : null);

const compression: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  if (healed(ctx)) {
    return { general: [G('Wound care and dressings',
      L('Below-knee compression stockings, class 2–3 (UK: 18–35 mmHg) as the ABPI allows, worn every day for life; replace every 3–6 months; recheck the ABPI yearly', `Recurrence prevention (${VLU_BASIS})`))] };
  }
  const band = compressionBand(ctx);
  const lo = lowestAbpi(ctx);
  const hi = highestAbpi(ctx);
  const lines: RuleLine[] = [];
  if (band === 'unknown') {
    lines.push(L('No compression until the ABPI is measured: measure the ABPI of the ulcer leg (hand-held Doppler) at this visit', `Compression needs arterial disease excluded (${VLU_BASIS})`, 'urgent'));
  } else if (band === 'full') {
    lines.push(L('Full compression, about 40 mmHg at the ankle: a multilayer or two-layer system applied by a trained nurse, changed once or twice a week (more often with heavy exudate); toes to just below the knee',
      `ABPI ${lo}${hi !== lo ? `–${hi}` : ''} (0.8–1.3) (${VLU_BASIS})`));
  } else if (band === 'reduced') {
    lines.push(L('Reduced compression only (about 20–25 mmHg) and only with vascular advice; check the foot colour and pain at each change',
      `ABPI ${lo} (0.5–0.79): mixed arterial and venous disease (${VLU_BASIS})`, 'urgent'));
  } else if (band === 'none_low') {
    lines.push(L('No compression: critical arterial disease', `ABPI ${lo} (under 0.5) (${VLU_BASIS})`, 'urgent'));
  } else {
    lines.push(L('No compression on this reading: calcified arteries give a falsely high ABPI; toe pressures or arterial duplex first', `ABPI ${hi} (over 1.3) (${VLU_BASIS})`, 'urgent'));
  }
  if ((band === 'full' || band === 'reduced') && arterialSigns(ctx)) {
    lines.push(L('Arterial signs recorded despite this ABPI: vascular assessment before full compression', `Absent pulses, rest pain or arterial disease (${VLU_BASIS})`, 'urgent'));
  }
  if ((band === 'full' || band === 'reduced') && (diabetesRecorded(ctx) || neuropathy(ctx))) {
    lines.push(L('Diabetes or neuropathy: the ABPI may read falsely high and pain may not warn of damage — pad the bony points, check the skin at every change, consider toe pressures',
      `Compression with diabetes or neuropathy (${VLU_BASIS})`, 'urgent'));
  }
  if ((band === 'full' || band === 'reduced') && heartFailure(ctx)) {
    lines.push(L('Heart failure: compression only when the heart failure is controlled (no breathlessness at rest, no fluid overload); start with reduced compression', `Compression and heart failure (${VLU_BASIS})`, 'urgent'));
  }
  if (isOneOf(ctx.answers, f('compression_tolerated'), 'no')) {
    lines.push(L('Compression not tolerated: find out why (pain, slipping, heat, cost); try a different system or reduced compression rather than stopping', `Adherence (${VLU_BASIS})`));
  }
  lines.push(L('Under the compression: clean with water or saline, remove loose slough, a simple low-adherent dressing; emollient to the leg skin', `Wound bed under compression (${VLU_BASIS})`));
  if (hasAny(ctx.answers, f('venous_signs'), 'eczema')) {
    lines.push(L('Venous eczema: emollient daily and a moderate topical steroid to the eczema (not the ulcer) for 1–2 weeks; patch-test if it does not settle (dressing allergy)', `Venous eczema (${VLU_BASIS})`));
  }
  return { general: [G('Wound care and dressings', ...lines)] };
};

const movement: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { general: [G('Rehabilitation (physiotherapy / OT)',
  L('Walk regularly and exercise the ankle (pump the foot up and down 10 times every hour); raise the legs above the hip when resting, for 30 minutes 3–4 times a day',
    `Calf muscle pump and elevation (${VLU_BASIS})`),
  ...(isOneOf(ctx.answers, f('mobility_ankle'), 'no') ? [L('Physiotherapy for a stiff ankle: the calf pump needs ankle movement', `Fixed ankle (${VLU_BASIS})`)] : []),
)] } : null);

/** Pentoxifylline with compression (SIGN 120): no fixed course, reviewed at each visit. */
export const VLU_PENTOXIFYLLINE: RxSpec = {
  name: 'Pentoxifylline', drugId: 'pentoxifylline', dose: '400 mg', route: 'oral', frequency: 'tds',
  note: 'with compression; continue while the ulcer is healing and review at each visit',
};

const medicinesText: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' || healed(ctx)) return null;
  const rec = recordFacts(ctx);
  // An adult with diabetes already gets pentoxifylline (3 weeks) from the diabetic wound support set: one line only.
  if (bundleApplies(ctx, rec)) return null;
  const months = ageInMonths(ctx.patient);
  if (months == null) {
    return { problem: { treatment: [L('Pentoxifylline 400 mg three times daily with compression is for adults: record the age to prescribe it', `Improves healing with compression (${VLU_BASIS}, grade A)`)] } };
  }
  if (months < 18 * 12) return null;
  return { problem: { treatment: [pentoxifyllineLine(ctx, rec, VLU_PENTOXIFYLLINE, `Improves healing with compression (${VLU_BASIS}, grade A)`)] } };
};

const infection: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const level = iwii(ctx);
  if (level === 2) {
    return { general: [G('Antibiotic prophylaxis and infection', L('Local infection: an antiseptic dressing (e.g. cadexomer iodine, silver or PHMB) for 2 weeks, then review; no oral antibiotic', `IWII local infection (${IWII})`))] };
  }
  return null;
};

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  const want = ['FBC', 'CRP', 'urea, electrolytes and creatinine', answered(a, 'core.glucose') ? '' : 'blood glucose', answered(a, 'core.hba1c') ? '' : 'HbA1c', answered(a, 'core.albumin') ? '' : 'albumin'].filter(Boolean);
  lines.push(L(want.join(', '), `Baseline for a leg ulcer (${VLU_BASIS})`));
  if (abpiOf(ctx) == null) lines.push(L('ABPI of both legs (hand-held Doppler)', `Required before compression (${VLU_BASIS})`, 'urgent'));
  if (compressionBand(ctx) === 'none_high') lines.push(L('Toe pressures / toe–brachial index, or arterial duplex', 'ABPI over 1.3 (calcified arteries)', 'urgent'));
  if (!answered(a, f('duplex')) || isOneOf(a, f('duplex'), 'not_done')) {
    lines.push(L('Venous duplex scan of the leg: superficial reflux can be treated by ablation', `Treatable venous reflux (${VLU_BASIS}; ${EVRA})`));
  }
  const weeks = numOf(a, f('weeks'));
  if (atypical(ctx).length || (weeks != null && weeks >= 26)) {
    lines.push(L('Punch biopsy from the ulcer edge for histology', `${atypical(ctx).length ? 'Atypical features' : `Open ${weeks} weeks (6 months or more)`}: exclude skin cancer (Marjolin ulcer) (${VLU_BASIS})`, 'urgent'));
  }
  if (iwii(ctx) >= 3) lines.push(L('Wound swab or tissue sample for culture (after cleansing)', `Spreading infection (${IWII})`));
  return { problem: { investigations: lines } };
};

const referrals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const band = compressionBand(ctx);
  const lines: RuleLine[] = [];
  if (band === 'none_low' || band === 'reduced' || band === 'none_high' || arterialSigns(ctx)) {
    lines.push(L(band === 'none_low' ? 'Vascular surgeon urgently' : 'Vascular surgeon', `${band === 'unknown' ? 'Arterial signs' : 'ABPI outside 0.8–1.3 or arterial signs'} (${VLU_BASIS})`, band === 'none_low' ? 'urgent' : 'routine'));
  }
  if (!healed(ctx) && !isOneOf(ctx.answers, f('duplex'), 'normal', 'deep')) {
    lines.push(L('Vascular surgeon for early endovenous ablation of superficial reflux (within 2 weeks of referral, alongside compression)', `Faster healing, fewer recurrences (${EVRA})`));
  }
  if (atypical(ctx).length) lines.push(L('Dermatology or plastic surgery for biopsy and diagnosis', 'Atypical ulcer', 'urgent'));
  lines.push(L('Wound care / tissue viability nurse for compression bandaging', `Trained application (${VLU_BASIS})`));
  return { problem: { referrals: lines } };
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L('Measure and photograph the ulcer every 2–4 weeks in the Wound Progress Monitor; expect it to be about 40% smaller by 4 weeks', `Healing trajectory (${VLU_BASIS})`),
  L('Recheck the ABPI if the ulcer is not healing, pain changes, or every 3–6 months during compression', `Arterial disease can develop (${VLU_BASIS})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('Compression heals it', 'The bandage or stocking squeezes the leg and helps the blood flow back to the heart. Keep it on as the nurse says; do not cut or remove it yourself.', VLU_BASIS),
  P('Move and raise', 'Walk every day. Move your foot up and down often. When you sit, raise your legs above your hip.', VLU_BASIS),
  P('Skin care', 'Moisturise the leg skin every day. Avoid scratching and knocks to the leg.', VLU_BASIS),
  P('After it heals', 'Wear the compression stockings every day for life. Most ulcers come back if the stockings are stopped.', VLU_BASIS),
  P('When to come back at once', 'Come the same day if the toes go blue, white, cold or numb under the bandage, if pain gets much worse, or for spreading redness or fever.', VLU_BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Venous leg ulcer review',
  summary: 'Venous leg ulcer: ABPI before compression, compression level, venous eczema, infection, ablation referral, biopsy of the atypical ulcer and recurrence prevention — with the full treatment plan built as you go.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Venous leg ulcer',
  basis: [
    VLU_BASIS, EVRA, IWII,
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'No venous leg ulcer record in src/data/patientEducation.ts; counselling points are in this review.' },
  sections: {
    wound_review: [ULCER, ARTERIAL, COMPRESSION],
    follow_up: [ULCER, PROGRESS, ARTERIAL, COMPRESSION],
  },
  includeCore: { follow_up: ['wound_assessment', 'wound_infection'] },
  carryForward: [f('side'), f('site'), f('ulcer_depth'), f('episode'), f('cause'), f('venous_signs'), f('abpi'), f('abpi_other'), f('pulses'), f('neuropathy'), f('duplex')],
  planRules: [goals, compression, movement, medicinesText, infection, investigations, referrals, monitoring, counselling, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: c => (iwii(c) >= 3 ? 'Spreading or systemic infection of a leg ulcer: treatment-course antibiotics' : null),
  followUp: {
    wound_review: [
      { when: '1 week', purpose: 'Compression tolerated? Skin under the bandage; exudate' },
      { when: '4 weeks', purpose: 'Measure: about 40% smaller? If not, re-check ABPI, infection and the diagnosis' },
    ],
    follow_up: [{ when: '2–4 weeks until healed', schedule: { kind: 'next', startDay: 14, everyDays: 14, from: 'operation' }, purpose: 'Measure and photograph; compression; ablation referral' }],
  },
  handoffs: [
    { label: 'Cellulitis / abscess review', moduleId: 'cellulitis_abscess_review', phases: ['wound_review', 'follow_up'], when: 'Spreading redness around the ulcer' },
  ],
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Venous leg ulcer',
  phases: ['wound_review', 'follow_up'],
  diagnoses: vluDiagnoses,
  medicines: (ctx, i) => {
    if (ctx.phase !== 'wound_review' || iwii(ctx) < 3) return null;
    const systemic = iwii(ctx) >= 4;
    return cellulitisAntibiotics(i, {
      type: 'cellulitis', eron: systemic ? 'III' : 'II', drained: false, facial: false, orbital: false, bite: false,
      necrotising: isYes(ctx.answers, 'core.nsti_concern'), systemic,
      highRiskHost: diabetesRecorded(ctx) || chosen(ctx.answers, 'core.immune').filter(x => x !== 'none').length > 0,
      immunosuppressed: chosen(ctx.answers, 'core.immune').filter(x => x !== 'none').length > 0,
      mrsaRisk: false, unanswered: [],
    }, systemic ? 'Systemic infection from a leg ulcer' : 'Cellulitis around a leg ulcer');
  },
  // NICE NG89: no anti-embolism stockings on a leg with an ulcer.
  stockingsUnsafe: () => 'leg ulcer (NICE NG89)',
  largeOrDeepWound: ctx => (numOf(ctx.answers, 'core.wound_area') ?? 0) >= 10 || isOneOf(ctx.answers, f('ulcer_depth'), 'muscle', 'muscle_necrosis', 'bone', 'bone_necrosis'),
  diabetes: diabetesRecorded,
  heavyExudate: ctx => isOneOf(ctx.answers, 'core.wound_exudate', 'heavy'),
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const venousLegUlcerReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['venous_leg_ulcer_review']);
