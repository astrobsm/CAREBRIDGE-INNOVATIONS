/**
 * Tendon injury of the lower limb — a condition review (owner-confirmed 27 Dec 2026).
 * Achilles default (owner 27 Dec): below-knee equinus cast; a functional
 * boot with heel wedges is the alternative when available. Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * Covers the Achilles tendon (Simmonds–Thompson calf squeeze, Matles test,
 * palpable gap, ultrasound gap in plantar flexion; operative repair or
 * accelerated functional rehabilitation), the knee extensor mechanism
 * (patellar and quadriceps tendons: straight-leg raise, patella height on
 * the lateral X-ray), tibialis anterior and posterior, the peroneal tendons
 * and the long toe extensors and flexors; open lacerations and closed
 * ruptures; the risk factors for rupture (fluoroquinolone, steroid, kidney
 * disease, diabetes, gout, inflammatory arthritis).
 *
 * Immobilisation in a boot, cast or locked brace raises the VTE risk: the
 * shared VTE rule runs the Caprini path even for an outpatient
 * (condition/vte.ts, NICE NG89 1.12) — no new score. Antibiotics only for a
 * bite, a contaminated wound or an open fracture (tendonAntibiotics.ts);
 * tetanus is a core section. NSAIDs are blocked when diabetes is recorded
 * (owner's 26 Dec decision, extended; to confirm).
 *
 * ICD-10-CM: open injury = laceration (5th character 2); closed traumatic
 * rupture = strain (1). Achilles S86.0, patellar and quadriceps tendon S76.1
 * (the patellar ligament is coded with the quadriceps), anterior group at the
 * lower leg S86.2, posterior group S86.1, peroneal S86.3; at the ankle and
 * foot: long toe flexor S96.0, long toe extensor S96.1, others S96.8. A
 * rupture with no injury (spontaneous) is coded M66 (to confirm).
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, chosen, hasAny, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { tendonAbxReason, tendonAntibiotics, type TendonAbxInput, type TendonWoundKind } from './tendonAntibiotics';

export const TENDON_LL_MODULE_ID = 'tendon_injury_lower_limb_review';
const ID = TENDON_LL_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;

export const TENDON_LL_BASIS = 'BOA / BOFAS guidance; UKSTAR trial (Costa et al. Lancet 2020); Myhrvold et al. N Engl J Med 2022;386:1409-20; AAOS Achilles tendon rupture guideline (2009)';
const TIMING = 'Primary repair of a cut tendon within 24 hours, delayed primary up to about 2 weeks; later needs reconstruction';

export type LowerTendon = 'achilles' | 'patellar' | 'quadriceps' | 'tibialis_anterior' | 'tibialis_posterior' | 'peroneal' | 'toe_extensor' | 'toe_flexor';

export const LOWER_TENDONS: { value: LowerTendon; label: string }[] = [
  { value: 'achilles', label: 'Achilles tendon' },
  { value: 'patellar', label: 'Patellar tendon (below the kneecap)' },
  { value: 'quadriceps', label: 'Quadriceps tendon (above the kneecap)' },
  { value: 'tibialis_anterior', label: 'Tibialis anterior' },
  { value: 'tibialis_posterior', label: 'Tibialis posterior' },
  { value: 'peroneal', label: 'Peroneal tendons' },
  { value: 'toe_extensor', label: 'Long toe extensor (EHL / EDL)' },
  { value: 'toe_flexor', label: 'Long toe flexor (FHL / FDL)' },
];
const LEVELLED: LowerTendon[] = ['tibialis_anterior', 'tibialis_posterior', 'peroneal', 'toe_extensor', 'toe_flexor'];

// ── The injury (carried forward) ────────────────────────────────────────────

const INJURY: EncounterSection = {
  id: f('injury'),
  title: 'The injury',
  intent: 'Tendon, side and level set the code and the plan. A blank answer is never taken as "no": the plan asks for it.',
  fields: [
    { id: f('side'), label: 'Leg', kind: 'select', important: true, options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
    { id: f('tendon'), label: 'Tendon', kind: 'select', important: true, options: LOWER_TENDONS },
    {
      id: f('level'), label: 'Level', kind: 'select', important: true, showWhen: { field: f('tendon'), equals: LEVELLED },
      options: [{ value: 'lower_leg', label: 'Lower leg' }, { value: 'ankle_foot', label: 'Ankle or foot' }],
    },
    {
      id: f('injury_type'), label: 'Open or closed', kind: 'select', important: true,
      options: [{ value: 'open', label: 'Open: a cut or laceration over the tendon' }, { value: 'closed', label: 'Closed rupture' }],
    },
    {
      id: f('mechanism'), label: 'How the wound was made', kind: 'select', important: true, showWhen: { field: f('injury_type'), equals: ['open'] },
      options: [
        { value: 'clean', label: 'Clean cut (glass, knife, clean blade)' },
        { value: 'crush', label: 'Crush, machete chop or machine', flag: 'amber', flagReason: 'Crush or chop injury: contaminated, often with a fracture.' },
        { value: 'bite', label: 'Bite (human or animal)', flag: 'amber', flagReason: 'Bite: wash out, antibiotics, leave the wound open.' },
        { value: 'contaminated', label: 'Contaminated (soil, farm, sewage)', flag: 'amber', flagReason: 'Contaminated wound: washout and debridement before any repair.' },
      ],
    },
    {
      id: f('closed_cause'), label: 'How it happened', kind: 'select', important: true, showWhen: { field: f('injury_type'), equals: ['closed'] },
      options: [
        { value: 'sport', label: 'Sudden push-off, jump or landing' },
        { value: 'fall', label: 'Fall or stumble' },
        { value: 'direct', label: 'Direct blow' },
        { value: 'spontaneous', label: 'No real injury (spontaneous rupture)', flag: 'amber', flagReason: 'Spontaneous rupture: look for a cause (fluoroquinolone, steroid, kidney disease, gout, diabetes) and check the other side.' },
      ],
    },
    { id: f('days'), label: 'Days since the injury', kind: 'number', unit: 'days', min: 0, max: 730, important: true },
    {
      id: f('extent'), label: 'Complete or partial', kind: 'select', important: true,
      options: [{ value: 'complete', label: 'Complete' }, { value: 'partial', label: 'Partial' }, { value: 'unknown', label: 'Not known yet' }],
    },
  ],
};

const EXAM: EncounterSection = {
  id: f('exam'),
  title: 'Examination and imaging',
  fields: [
    {
      id: f('achilles_tests'), label: 'Achilles tests (tick each positive)', kind: 'multiselect', important: true,
      showWhen: { field: f('tendon'), equals: ['achilles'] },
      options: [
        { value: 'none', label: 'All negative' },
        { value: 'simmonds', label: 'Calf squeeze: the foot does not move (Simmonds–Thompson)' },
        { value: 'matles', label: 'Lying face down, knees bent: the foot hangs straighter than the other (Matles)' },
        { value: 'gap', label: 'A gap can be felt in the tendon' },
      ],
    },
    {
      id: f('gap_mm'), label: 'Ultrasound gap with the ankle fully pointed down', kind: 'number', unit: 'mm', min: 0, max: 100,
      showWhen: { field: f('tendon'), equals: ['achilles'] },
    },
    {
      id: f('slr'), label: 'Can lift the straight leg against gravity', kind: 'select', important: true,
      showWhen: { field: f('tendon'), equals: ['patellar', 'quadriceps'] },
      options: [
        { value: 'yes', label: 'Yes' },
        { value: 'no', label: 'No (extensor lag or cannot lift)', flag: 'amber', flagReason: 'No straight-leg raise: the extensor mechanism is disrupted — surgical repair is usually needed.' },
      ],
    },
    {
      id: f('patella_height'), label: 'Kneecap height on the lateral knee X-ray', kind: 'select',
      showWhen: { field: f('tendon'), equals: ['patellar', 'quadriceps'] },
      options: [
        { value: 'not_done', label: 'X-ray not done' }, { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High-riding (patella alta: patellar tendon)' }, { value: 'low', label: 'Low (patella baja: quadriceps tendon)' },
      ],
    },
    {
      id: f('power'), label: 'Power of the muscle', kind: 'select',
      showWhen: { field: f('tendon'), equals: LEVELLED },
      options: [{ value: 'full', label: 'Full' }, { value: 'weak', label: 'Weak' }, { value: 'none', label: 'No movement' }],
    },
    {
      id: f('perfusion'), label: 'Circulation in the foot', kind: 'select',
      options: [
        { value: 'normal', label: 'Warm, pink, pulses present' },
        { value: 'poor', label: 'Cold, pale or pulseless', flag: 'red', flagReason: 'Poor circulation in the foot: vascular injury — same-day surgery.' },
      ],
    },
    {
      id: f('sensation'), label: 'Sensation in the foot', kind: 'select',
      options: [
        { value: 'normal', label: 'Normal' },
        { value: 'reduced', label: 'Reduced or absent (nerve injury)', flag: 'amber', flagReason: 'Nerve injury (sural, tibial, peroneal): repair at the same operation.' },
      ],
    },
    {
      id: f('xray'), label: 'X-ray', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' }, { value: 'normal', label: 'Normal' },
        { value: 'fracture', label: 'Fracture', flag: 'amber', flagReason: 'Fracture with the tendon injury.' },
        { value: 'avulsion', label: 'Bony avulsion (calcaneus, patella, tibial tubercle)' },
        { value: 'foreign_body', label: 'Foreign body' },
      ],
    },
  ],
};

const RISKS: EncounterSection = {
  id: f('risks'),
  title: 'Risk factors and goals',
  intent: 'Risk factors for rupture and for wound problems after surgery; what the patient needs the leg for.',
  fields: [
    {
      id: f('risk_factors'), label: 'Risk factors (tick each present)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'fluoroquinolone', label: 'Fluoroquinolone (ciprofloxacin, levofloxacin) in the last 3 months', flag: 'amber',
          flagReason: 'Fluoroquinolone-associated tendon rupture: stop it and avoid fluoroquinolones in future (MHRA 2019).' },
        { value: 'steroid', label: 'Steroid tablets, or a steroid injection near the tendon' },
        { value: 'ckd', label: 'Chronic kidney disease or dialysis' },
        { value: 'gout', label: 'Gout or raised uric acid' },
        { value: 'inflammatory', label: 'Rheumatoid arthritis or another inflammatory arthritis' },
        { value: 'previous', label: 'Previous tendon pain or rupture' },
        { value: 'smoker', label: 'Smokes' },
      ],
    },
    {
      id: f('activity'), label: 'What the leg is needed for', kind: 'select',
      options: [
        { value: 'high', label: 'Sport or heavy manual work' },
        { value: 'moderate', label: 'Ordinary walking and work' },
        { value: 'low', label: 'Limited walking' },
      ],
    },
    {
      id: f('achilles_choice'), label: 'Treatment chosen after discussion', kind: 'select',
      showWhen: { field: f('tendon'), equals: ['achilles'] },
      options: [
        { value: 'functional', label: 'Functional (non-operative) rehabilitation in a cast or boot' },
        { value: 'operative', label: 'Operative repair' },
        { value: 'undecided', label: 'Not decided yet' },
      ],
    },
  ],
};

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress',
  fields: [
    { id: f('weeks'), label: 'Weeks since the repair or the start of treatment', kind: 'number', unit: 'weeks', min: 0, max: 104, important: true },
    { id: f('immobilised'), label: 'Still in a cast, boot or locked brace', kind: 'select', important: true, options: YES_NO },
    {
      id: f('problems'), label: 'Problems since the last review', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'rerupture', label: 'A new "pop" or loss of strength (re-rupture)', flag: 'red', flagReason: 'Possible re-rupture: surgeon review this week.' },
        { value: 'wound', label: 'Wound breakdown or infection', flag: 'amber', flagReason: 'Wound problem over the tendon: review the wound today.' },
        { value: 'dvt', label: 'Calf swelling or pain, breathlessness or chest pain', flag: 'red', flagReason: 'Possible DVT or PE: same-day assessment.' },
        { value: 'stiff', label: 'Stiffness or weakness not improving' },
      ],
    },
  ],
};

// ── Reading the answers ─────────────────────────────────────────────────────

const tendonOf = (ctx: PlanContext): LowerTendon | null => {
  const t = ctx.answers[f('tendon')];
  return typeof t === 'string' && LOWER_TENDONS.some(x => x.value === t) ? t as LowerTendon : null;
};
const open = (ctx: PlanContext) => isOneOf(ctx.answers, f('injury_type'), 'open');
const closed = (ctx: PlanContext) => isOneOf(ctx.answers, f('injury_type'), 'closed');
const daysOf = (ctx: PlanContext) => numOf(ctx.answers, f('days'));
const spontaneous = (ctx: PlanContext) => closed(ctx) && isOneOf(ctx.answers, f('closed_cause'), 'spontaneous');
const extensorMechanism = (t: LowerTendon | null) => t === 'patellar' || t === 'quadriceps';
const poorPerfusion = (ctx: PlanContext) => isOneOf(ctx.answers, f('perfusion'), 'poor');
const openFracture = (ctx: PlanContext) => open(ctx) && isOneOf(ctx.answers, f('xray'), 'fracture');

export function llWound(ctx: PlanContext): TendonWoundKind | null {
  if (closed(ctx)) return 'none';
  if (!open(ctx)) return null;
  const m = ctx.answers[f('mechanism')];
  if (m === 'clean') return 'clean';
  if (m === 'bite') return 'bite';
  if (m === 'crush' || m === 'contaminated') return 'contaminated';
  return null;
}
const abxInput = (ctx: PlanContext): TendonAbxInput => ({ wound: llWound(ctx), openFracture: openFracture(ctx) });

/**
 * Why the leg is immobilised (boot, cast or locked brace), or null: drives
 * the Caprini VTE path for outpatients (NICE NG89 1.12).
 */
export function lowerLimbImmobilisation(ctx: PlanContext): string | null {
  const t = tendonOf(ctx);
  if (!t) return null;
  if (ctx.phase === 'follow_up' && !isYes(ctx.answers, f('immobilised'))) return null;
  if (t === 'achilles') return 'Achilles cast or boot';
  if (extensorMechanism(t)) return 'knee brace locked straight';
  return 'cast or boot';
}

/** ICD-10-CM code (initial encounter), or what is missing. */
export function lowerTendonCode(t: LowerTendon | null, side: 'right' | 'left' | null, kind: 'open' | 'closed' | null, level: 'lower_leg' | 'ankle_foot' | null, spont: boolean): { code?: string; missing?: string } {
  if (!t) return { missing: 'record the tendon' };
  if (!side) return { missing: 'record the leg (right or left)' };
  if (!kind) return { missing: 'record whether the injury is open or closed' };
  if (LEVELLED.includes(t) && !level) return { missing: 'record the level (lower leg or ankle and foot)' };
  const s = side === 'right' ? '1' : '2';
  if (spont && kind === 'closed') {
    // Spontaneous rupture (M66): flexor / extensor / other tendons, lower leg (6) or ankle and foot (7).
    const site = t === 'achilles' || extensorMechanism(t) ? '6' : level === 'ankle_foot' ? '7' : '6';
    const group = t === 'achilles' || t === 'tibialis_posterior' || t === 'toe_flexor' ? '3'
      : t === 'tibialis_anterior' || t === 'toe_extensor' ? '2' : '8';
    return { code: `M66.${group}${site}${s}` };
  }
  const c5 = kind === 'open' ? '2' : '1';
  if (t === 'achilles') return { code: `S86.0${c5}${s}A` };
  if (extensorMechanism(t)) return { code: `S76.1${c5}${s}A` };
  if (level === 'lower_leg') {
    const g = t === 'tibialis_anterior' || t === 'toe_extensor' ? '2' : t === 'peroneal' ? '3' : '1';
    return { code: `S86.${g}${c5}${s}A` };
  }
  const g = t === 'toe_flexor' ? '0' : t === 'toe_extensor' ? '1' : '8';
  return { code: `S96.${g}${c5}${s}A` };
}

export function tendonLowerDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const t = tendonOf(ctx);
  const side = isOneOf(a, f('side'), 'right') ? 'right' : isOneOf(a, f('side'), 'left') ? 'left' : null;
  const kind = open(ctx) ? 'open' : closed(ctx) ? 'closed' : null;
  const level = isOneOf(a, f('level'), 'lower_leg') ? 'lower_leg' : isOneOf(a, f('level'), 'ankle_foot') ? 'ankle_foot' : null;
  const r = lowerTendonCode(t, side, kind, level, spontaneous(ctx));
  const label = LOWER_TENDONS.find(x => x.value === t)?.label ?? 'Tendon';
  const out: ConditionDiagnosis[] = [];
  if (r.missing) out.push({ problem: 'Tendon injury of the lower limb', primary: true, why: r.missing });
  else out.push({ problem: `${spontaneous(ctx) ? 'Spontaneous rupture' : kind === 'closed' ? 'Rupture' : 'Laceration'}: ${label.toLowerCase()}`, code: r.code, primary: true, why: `${side} leg${level ? `, ${level.replace('_', ' and ')}` : ''}` });
  if (poorPerfusion(ctx)) out.push({ problem: 'Vascular injury of the leg', why: 'Poor circulation in the foot', goal: L('Restore the circulation today', 'Poor circulation in the foot', 'urgent') });
  if (isOneOf(a, f('sensation'), 'reduced')) out.push({ problem: 'Nerve injury of the leg', why: 'Reduced sensation in the foot (code at operation)', goal: L('Repair the nerve at the same operation where possible', `Nerve injury (${TENDON_LL_BASIS})`) });
  if (isOneOf(a, f('xray'), 'fracture', 'avulsion')) out.push({ problem: 'Fracture or bony avulsion with the tendon injury', why: 'X-ray: code from the X-ray report', goal: L('Fix the fracture or avulsion with the tendon plan', `Fracture (${TENDON_LL_BASIS})`) });
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Restore the tendon to its working length (repair or functional healing) without re-rupture', `Tendon injury (${TENDON_LL_BASIS})`),
  L('Safe walking, then full strength and return to work or sport', `Function after tendon injury (${TENDON_LL_BASIS})`),
] } } : ctx.phase === 'follow_up' ? { problem: { goals: [
  L('Out of the cast, boot or brace on time, with strength and walking improving', `Function after tendon injury (${TENDON_LL_BASIS})`),
] } } : null);

export function achillesPlan(ctx: PlanContext): RuleLine[] {
  const a = ctx.answers;
  const days = daysOf(ctx);
  const gap = numOf(a, f('gap_mm'));
  const lines: RuleLine[] = [];
  if (open(ctx)) return lines;
  if (days != null && days > 28) {
    lines.push(L('Achilles rupture over 4 weeks old: foot and ankle surgeon — the ends have retracted and reconstruction (turndown, flexor hallucis longus transfer) may be needed', `Late presentation (${TENDON_LL_BASIS})`, 'urgent'));
    return lines;
  }
  lines.push(L('Below-knee equinus cast today (foot pointed down about 20–30°), whichever treatment is chosen; a functional boot with heel wedges is the alternative when available', `Acute Achilles rupture (${TENDON_LL_BASIS})`, 'urgent'));
  lines.push(L('Discuss operative repair and functional rehabilitation: with an accelerated functional programme the function and re-rupture rates are similar; surgery adds wound and nerve risks', `UKSTAR 2020; Myhrvold 2022 (${TENDON_LL_BASIS})`));
  const surgeryReasons: string[] = [];
  if (gap != null && gap > 10) surgeryReasons.push(`a ${gap} mm gap in plantar flexion (ends may not meet)`);
  if (isOneOf(a, f('activity'), 'high')) surgeryReasons.push('high demand (sport or heavy work)');
  if (hasAny(a, f('risk_factors'), 'previous')) surgeryReasons.push('previous rupture');
  const woundRisks: string[] = [];
  if (diabetesRecorded(ctx)) woundRisks.push('diabetes');
  if (hasAny(a, f('risk_factors'), 'smoker')) woundRisks.push('smoking');
  if (hasAny(a, f('risk_factors'), 'steroid')) woundRisks.push('steroids');
  if (surgeryReasons.length) lines.push(L(`Favours surgery: ${surgeryReasons.join(', ')}`, `Achilles decision (${TENDON_LL_BASIS})`));
  if (woundRisks.length) lines.push(L(`Favours functional treatment: higher wound risk with ${woundRisks.join(', ')}`, `Achilles decision (${TENDON_LL_BASIS})`));
  const choice = a[f('achilles_choice')];
  if (choice === 'operative') lines.push(L('Operative repair: foot and ankle list within about 2 weeks of the injury; cast or boot until then', `Chosen: operative (${TENDON_LL_BASIS})`, 'urgent'));
  else if (choice === 'functional') lines.push(L('Functional rehabilitation: equinus cast, or a functional boot with wedges when available (weight-bearing as comfortable in the boot; in a cast as the surgeon allows); ankle brought to neutral step by step over weeks 4–8; cast or boot off at about 8–10 weeks; physiotherapy throughout', `Chosen: functional (${TENDON_LL_BASIS})`));
  else lines.push(L('Record the treatment chosen with the patient (operative or functional)', 'Achilles decision not recorded'));
  return lines;
}

const treatment: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const t = tendonOf(ctx);
  const lines: RuleLine[] = [];
  if (poorPerfusion(ctx)) lines.push(L('Same-day surgery: restore the circulation in the foot (vascular injury)', 'Poor circulation in the foot', 'urgent'));
  if (!answered(a, f('injury_type'))) lines.push(L('Record whether the injury is open or closed', 'Decides repair or rehabilitation'));
  if (open(ctx)) {
    lines.push(L('Wash out and explore the wound in theatre; repair the tendon', `Open tendon injury (${TENDON_LL_BASIS})`, 'urgent'));
    const d = daysOf(ctx);
    lines.push(d == null ? L('Record the days since the injury to plan the repair', 'Timing decides primary repair or reconstruction', 'urgent')
      : d <= 1 ? L('Primary repair within 24 hours of the injury', `${d} day(s) since injury (${TIMING})`, 'urgent')
        : d <= 14 ? L('Delayed primary repair as soon as possible; keep the wound clean and the leg splinted until then', `${d} days since injury (${TIMING})`, 'urgent')
          : L('Over 2 weeks since the injury: refer for reconstruction (graft or transfer)', `${d} days since injury (${TIMING})`));
    if (llWound(ctx) === 'bite' || llWound(ctx) === 'contaminated') lines.push(L('Debride contaminated tissue first; repair once the wound is clean', `Contaminated wound (${TENDON_LL_BASIS})`));
  }
  if (t === 'achilles') lines.push(...achillesPlan(ctx));
  if (extensorMechanism(t) && closed(ctx)) {
    if (!answered(a, f('slr'))) lines.push(L('Test the straight-leg raise: it decides surgery', 'Extensor mechanism', 'urgent'));
    else if (isOneOf(a, f('slr'), 'no') || isOneOf(a, f('extent'), 'complete')) {
      lines.push(L(`Complete ${t} tendon rupture: orthopaedic surgeon this week — repair within about 7–10 days (results are worse when delayed); knee brace locked straight until then`, `Extensor mechanism disrupted (${TENDON_LL_BASIS})`, 'urgent'));
    } else {
      lines.push(L('Partial rupture with a straight-leg raise: knee brace locked straight for 4–6 weeks, then gradual bending with physiotherapy', `Partial extensor mechanism injury (${TENDON_LL_BASIS})`));
    }
  }
  if (closed(ctx) && t === 'tibialis_anterior') lines.push(L('Closed tibialis anterior rupture: foot and ankle surgeon — repair is usually advised for active people (otherwise foot drop); ankle-foot orthosis, cast or boot meanwhile', `Tibialis anterior (${TENDON_LL_BASIS})`));
  if (closed(ctx) && t === 'tibialis_posterior') lines.push(L('Tibialis posterior rupture (usually degenerative, adult-acquired flatfoot): foot and ankle surgeon; cast, boot or arch-supporting orthosis meanwhile', `Tibialis posterior (${TENDON_LL_BASIS})`));
  if (closed(ctx) && t === 'peroneal') lines.push(L('Peroneal tendon rupture or tear: foot and ankle surgeon; cast or boot meanwhile', `Peroneal tendons (${TENDON_LL_BASIS})`));
  if (closed(ctx) && (t === 'toe_extensor' || t === 'toe_flexor')) lines.push(L('Closed toe tendon rupture: foot and ankle surgeon review; stiff-soled shoe, cast or boot meanwhile', `Toe tendon (${TENDON_LL_BASIS})`));
  if (open(ctx) && t === 'toe_extensor') lines.push(L('After extensor hallucis longus repair: toe held straight in a cast or boot for 4–6 weeks', `EHL repair (${TENDON_LL_BASIS})`));
  return lines.length ? { problem: { treatment: lines } } : null;
};

const riskFactors: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const cautions: string[] = [];
  const treatmentLines: RuleLine[] = [];
  if (hasAny(a, f('risk_factors'), 'fluoroquinolone')) {
    cautions.push('Fluoroquinolone-associated tendon rupture: stop it and avoid fluoroquinolones (ciprofloxacin, levofloxacin) in future; record it as an adverse reaction (MHRA 2019).');
  }
  if (hasAny(a, f('risk_factors'), 'steroid')) treatmentLines.push(L('Review the steroid: no further steroid injections near the tendon; reduce systemic steroid where possible', 'Steroid-associated tendon rupture'));
  if (spontaneous(ctx) || chosen(a, f('risk_factors')).some(r => r !== 'none' && r !== 'smoker')) {
    treatmentLines.push(L('Examine the same tendon on the other leg: the risk factor affects both sides', 'Systemic risk factor for rupture'));
  }
  if (!answered(a, f('risk_factors'))) treatmentLines.push(L('Ask about rupture risk factors (fluoroquinolone, steroid, kidney disease, gout, inflammatory arthritis)', 'Risk factors not recorded'));
  return { ...(cautions.length ? { cautions } : {}), ...(treatmentLines.length ? { problem: { treatment: treatmentLines } } : {}) };
};

const rehab: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const t = tendonOf(ctx);
  const lines: RuleLine[] = [];
  if (t === 'achilles') lines.push(L('Weight-bear as the surgeon allows in the cast, or as comfortable in a functional boot with the wedges in; crutches for balance; never walk barefoot until the surgeon or physiotherapist allows', `Achilles rehabilitation (${TENDON_LL_BASIS})`));
  else if (extensorMechanism(t)) lines.push(L('Weight-bear as comfortable with the knee locked straight in the brace; crutches for balance', `Extensor mechanism (${TENDON_LL_BASIS})`));
  else if (t) lines.push(L('Weight-bearing as the surgeon decides; cast or boot and crutches meanwhile', `Tendon injury (${TENDON_LL_BASIS})`));
  lines.push(L('Physiotherapy: from the start for walking and the cast, boot or brace; strengthening once it is allowed', `Rehabilitation (${TENDON_LL_BASIS})`));
  lines.push(L('Raise the leg when sitting; move the toes and the other leg often', 'Swelling and VTE prevention'));
  return { general: [G('Rehabilitation (physiotherapy / OT)', ...lines)] };
};

const followUpCare: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  if (hasAny(a, f('problems'), 'rerupture')) lines.push(L('Possible re-rupture: surgeon review this week; back into the cast, boot or brace meanwhile', 'New pop or loss of strength', 'urgent'));
  if (hasAny(a, f('problems'), 'dvt')) lines.push(L('Same-day assessment for DVT or PE (Wells score, Doppler ultrasound, CT pulmonary angiogram if breathless)', 'Calf swelling, chest pain or breathlessness during immobilisation', 'urgent'));
  if (hasAny(a, f('problems'), 'wound')) lines.push(L('Wound breakdown over the tendon: review today; swab, antibiotics if infected, and early surgical review if the tendon is exposed', 'Wound problem', 'urgent'));
  if (hasAny(a, f('problems'), 'stiff')) lines.push(L('Stiffness or weakness not improving: more physiotherapy; surgeon review if no progress in 6 weeks', 'Slow recovery'));
  return lines.length ? { problem: { treatment: lines } } : null;
};

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const t = tendonOf(ctx);
  const lines: RuleLine[] = [];
  if (t === 'achilles' && closed(ctx) && !answered(a, f('gap_mm'))) {
    lines.push(L('Ultrasound of the Achilles with the ankle fully pointed down: the gap helps choose between surgery and functional treatment', `Achilles rupture (${TENDON_LL_BASIS})`));
  }
  if (extensorMechanism(t) && (!answered(a, f('patella_height')) || isOneOf(a, f('patella_height'), 'not_done'))) {
    lines.push(L('X-ray of the knee (lateral view): kneecap height and any avulsion fragment', `Extensor mechanism (${TENDON_LL_BASIS})`));
  }
  if (extensorMechanism(t) && isOneOf(a, f('extent'), 'partial', 'unknown')) lines.push(L('Ultrasound or MRI of the knee: partial or complete', 'Extent not certain'));
  if (t && t !== 'achilles' && !extensorMechanism(t) && closed(ctx)) lines.push(L('Ultrasound or MRI of the tendon: confirm the rupture and where the ends lie', `Closed rupture (${TENDON_LL_BASIS})`));
  if (open(ctx) && (!answered(a, f('xray')) || isOneOf(a, f('xray'), 'not_done'))) lines.push(L('X-ray: fracture or foreign body', 'Open injury'));
  if (open(ctx) || isOneOf(a, f('achilles_choice'), 'operative') || (extensorMechanism(t) && isOneOf(a, f('slr'), 'no'))) {
    lines.push(L('Before theatre: full blood count, kidney function; blood glucose if diabetic', 'Pre-operative baseline'));
  }
  if (spontaneous(ctx)) lines.push(L('Spontaneous rupture: kidney function, uric acid and HbA1c to look for a cause', `Spontaneous rupture (${TENDON_LL_BASIS})`));
  else {
    if (hasAny(a, f('risk_factors'), 'gout')) lines.push(L('Serum uric acid', 'Gout'));
    if (hasAny(a, f('risk_factors'), 'ckd')) lines.push(L('Kidney function (urea, electrolytes, creatinine)', 'Kidney disease: doses and healing'));
  }
  return lines.length ? { problem: { investigations: lines } } : null;
};

const referrals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const t = tendonOf(ctx);
  const lines: RuleLine[] = [];
  if (ctx.phase === 'wound_review') {
    if (poorPerfusion(ctx)) lines.push(L('Vascular and orthopaedic surgeon today', 'Poor circulation in the foot', 'urgent'));
    else if (open(ctx) || (extensorMechanism(t) && isOneOf(ctx.answers, f('slr'), 'no'))) lines.push(L('Orthopaedic / foot and ankle surgeon this week', `Repair needed (${TENDON_LL_BASIS})`, 'urgent'));
    else if (t) lines.push(L(t === 'achilles' ? 'Foot and ankle clinic within a week (cast or boot, decision and protocol)' : 'Orthopaedic / foot and ankle clinic', `Tendon injury (${TENDON_LL_BASIS})`));
  }
  lines.push(L('Physiotherapy', `Rehabilitation (${TENDON_LL_BASIS})`));
  return { problem: { referrals: lines } };
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L('Calf swelling, calf pain, chest pain or breathlessness while immobilised: same-day assessment for DVT or PE', 'VTE during lower-limb immobilisation (NICE NG89 1.12)'),
  L('Cast, boot or brace fit and skin checks at each visit; wound check 10–14 days after any repair', `Immobilisation and wound (${TENDON_LL_BASIS})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('The cast, boot or brace', 'Wear it as shown, including at night unless told otherwise. Taking it off early, or walking barefoot, can tear the healing tendon.', TENDON_LL_BASIS),
  P('Clots', 'Being in a cast, boot or brace raises the risk of a blood clot in the leg. Move your toes and the other leg often, drink plenty, and come at once for calf swelling, chest pain or breathlessness.', TENDON_LL_BASIS),
  P('Timeline', 'The cast, boot or brace is usually needed for 8–10 weeks; normal walking returns over 3–4 months and sport after 6–9 months.', TENDON_LL_BASIS),
  P('Come back at once', 'If you feel a new pop, the leg suddenly weakens, or the wound becomes red, hot or leaks.', TENDON_LL_BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Tendon injury review – lower limb',
  summary: 'Achilles, patellar and quadriceps, tibialis, peroneal and toe tendon injuries: repair or functional treatment, cast, boot or brace, weight-bearing, VTE during immobilisation — with the full treatment plan built as you go.',
  // 'other', not 'trauma': the trauma group is the five laceration-repair modules.
  group: 'other',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Tendon injury of the lower limb',
  basis: [
    TENDON_LL_BASIS, TIMING,
    'MHRA Drug Safety Update: fluoroquinolones and tendon rupture (2019)',
    'NICE NG89 VTE prophylaxis, 1.12 lower-limb immobilisation (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'No tendon-injury record in src/data/patientEducation.ts; counselling points are in this review.', patientEducationIds: ['laceration', 'vascular-dvt'] },
  sections: {
    wound_review: [INJURY, EXAM, RISKS],
    follow_up: [INJURY, PROGRESS],
  },
  includeCore: { wound_review: ['tetanus'] },
  carryForward: [f('side'), f('tendon'), f('level'), f('injury_type'), f('mechanism'), f('closed_cause'), f('days'), f('extent'), f('achilles_choice')],
  planRules: [goals, treatment, riskFactors, rehab, followUpCare, investigations, referrals, monitoring, counselling, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: ctx => tendonAbxReason(abxInput(ctx)),
  emergencySurgery: ctx => (poorPerfusion(ctx) ? 'Poor circulation in the foot' : null),
  followUp: {
    wound_review: [
      { when: '1 week', purpose: 'Cast, boot or brace check; treatment decision confirmed' },
      { when: '2 weeks', purpose: 'Wound check (after repair); wedge or brace changes' },
      { when: '6 weeks', purpose: 'Progress; wedges reduced or brace unlocked' },
    ],
    follow_up: [{ when: '4 weeks', schedule: { kind: 'once', startDay: 28, from: 'operation' }, purpose: 'Out of the cast, boot or brace; strengthening' }],
  },
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Tendon injury – lower limb',
  phases: ['wound_review', 'follow_up'],
  diagnoses: tendonLowerDiagnoses,
  medicines: (ctx, i) => (ctx.phase === 'wound_review' ? tendonAntibiotics(i, abxInput(ctx)) : null),
  diabetes: diabetesRecorded,
  immobilisation: lowerLimbImmobilisation,
  stockingsUnsafe: ctx => (lowerLimbImmobilisation(ctx) ? 'the injured leg is in a boot, cast or brace' : null),
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const tendonInjuryLowerLimbReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['tendon_injury_lower_limb_review']);
