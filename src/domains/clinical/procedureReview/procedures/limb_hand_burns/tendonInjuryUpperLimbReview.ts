/**
 * Tendon injury of the upper limb — a condition review (owner-confirmed 27 Dec 2026). Opened from "Open with this patient"; the treatment plan
 * builds in the live panel as the review is filled in.
 *
 * Covers flexor zones I–V and thumb T1–T3, extensor zones I–IX and thumb
 * TI–TV (Verdan / Kleinert), open lacerations and closed injuries (mallet,
 * boutonnière, FDP avulsion "jersey finger"), partial and complete division,
 * digital nerve and artery injury, fracture and foreign body. The decisions:
 *   - timing: primary repair within 24 hours; delayed primary repair up to
 *     about 2 weeks; after that the ends retract and soften, so the patient
 *     is referred for reconstruction (tendon graft, two-stage, transfer);
 *   - a poorly perfused finger is a same-day emergency;
 *   - partial division under half the tendon width: no core repair;
 *   - closed mallet and boutonnière: splint protocols; FDP avulsion: repair
 *     within 7–10 days;
 *   - the splint by tendon and zone, and early active motion hand therapy;
 *   - antibiotics only for a bite, a contaminated wound or an open fracture
 *     (tendonAntibiotics.ts); tetanus is a core section.
 * condition/define.ts adds the codes, VTE prophylaxis when admitted,
 * hydration, the 7-day meal plan and paracetamol. NSAIDs are blocked when
 * diabetes is recorded (owner's 26 Dec decision, extended; to confirm).
 *
 * ICD-10-CM: an open injury is a laceration (5th character 2); a closed
 * traumatic rupture is a strain (5th character 1; ICD-10-CM strain includes
 * tendon rupture). Wrist and hand level S66 for flexor zones I–IV and T1–T3
 * and extensor zones I–VII and TI–TV; forearm level S56 for flexor zone V and
 * extensor zones VIII–IX.
 */
import type { EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { answered, chosen, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { withGovernance } from '../../governance';
import { GOVERNANCE_NINE } from '../../condition/governanceNine';
import { diabetesNsaidBlock, diabetesRecorded, NSAID_BLOCK_TEXT } from '../../condition/shared';
import type { ConditionDiagnosis } from '../../condition/types';
import { tendonAbxReason, tendonAntibiotics, type TendonAbxInput, type TendonWoundKind } from './tendonAntibiotics';

export const TENDON_UL_MODULE_ID = 'tendon_injury_upper_limb_review';
const ID = TENDON_UL_MODULE_ID;
const f = (id: string) => `${ID}.${id}`;

export const TENDON_UL_BASIS = 'BSSH tendon injury standards (BOAST / BSSH 2022); Green\'s Operative Hand Surgery (8th ed.); Kleinert & Verdan zones; IFSSH flexor tendon committee';
const TIMING = 'Primary repair within 24 hours, delayed primary up to about 2 weeks; later presentation needs reconstruction (BSSH; Green\'s)';

export const FLEXOR_ZONES = [
  { value: 'I', label: 'Zone I: beyond the FDS insertion (FDP only)' },
  { value: 'II', label: "Zone II: A1 pulley to the FDS insertion (\"no man's land\")" },
  { value: 'III', label: 'Zone III: palm' },
  { value: 'IV', label: 'Zone IV: carpal tunnel' },
  { value: 'V', label: 'Zone V: wrist and forearm' },
  { value: 'T1', label: 'Thumb T1: beyond the IP joint' },
  { value: 'T2', label: 'Thumb T2: A1 pulley to the IP joint' },
  { value: 'T3', label: 'Thumb T3: thenar eminence' },
];
export const EXTENSOR_ZONES = [
  { value: 'I', label: 'Zone I: DIP joint (mallet)' },
  { value: 'II', label: 'Zone II: middle phalanx' },
  { value: 'III', label: 'Zone III: PIP joint (boutonnière)' },
  { value: 'IV', label: 'Zone IV: proximal phalanx' },
  { value: 'V', label: 'Zone V: knuckle (MCP joint)' },
  { value: 'VI', label: 'Zone VI: back of the hand (metacarpal)' },
  { value: 'VII', label: 'Zone VII: wrist (extensor retinaculum)' },
  { value: 'VIII', label: 'Zone VIII: distal forearm' },
  { value: 'IX', label: 'Zone IX: mid and proximal forearm' },
  { value: 'TI', label: 'Thumb TI: IP joint' },
  { value: 'TII', label: 'Thumb TII: proximal phalanx' },
  { value: 'TIII', label: 'Thumb TIII: MCP joint' },
  { value: 'TIV', label: 'Thumb TIV: metacarpal' },
  { value: 'TV', label: 'Thumb TV: wrist' },
];

const DIGITS = [
  { value: 'thumb', label: 'Thumb' }, { value: 'index', label: 'Index' }, { value: 'middle', label: 'Middle' },
  { value: 'ring', label: 'Ring' }, { value: 'little', label: 'Little' }, { value: 'wrist', label: 'Wrist tendons only (no finger tendon)' },
];

// ── The injury (carried forward) ────────────────────────────────────────────

const INJURY: EncounterSection = {
  id: f('injury'),
  title: 'The injury',
  intent: 'Tendon, zone, side and digit set the code and the repair plan. A blank answer is never taken as "no": the plan asks for it.',
  fields: [
    { id: f('side'), label: 'Arm', kind: 'select', important: true, options: [{ value: 'right', label: 'Right' }, { value: 'left', label: 'Left' }] },
    { id: f('dominant'), label: 'Dominant hand', kind: 'select', options: YES_NO },
    {
      id: f('tendon'), label: 'Tendon', kind: 'select', important: true,
      options: [{ value: 'flexor', label: 'Flexor' }, { value: 'extensor', label: 'Extensor' }, { value: 'both', label: 'Flexor and extensor' }],
    },
    { id: f('digits'), label: 'Digits', kind: 'multiselect', important: true, options: DIGITS },
    { id: f('flexor_zone'), label: 'Flexor zone', kind: 'select', important: true, showWhen: { field: f('tendon'), equals: ['flexor', 'both'] }, options: FLEXOR_ZONES },
    { id: f('extensor_zone'), label: 'Extensor zone', kind: 'select', important: true, showWhen: { field: f('tendon'), equals: ['extensor', 'both'] }, options: EXTENSOR_ZONES },
    {
      id: f('injury_type'), label: 'Open or closed', kind: 'select', important: true,
      options: [
        { value: 'open', label: 'Open: a cut or laceration over the tendon' },
        { value: 'closed', label: 'Closed: rupture or avulsion (mallet, boutonnière, jersey finger)' },
      ],
    },
    {
      id: f('mechanism'), label: 'How the wound was made', kind: 'select', important: true, showWhen: { field: f('injury_type'), equals: ['open'] },
      options: [
        { value: 'clean', label: 'Clean cut (knife, glass, clean blade)' },
        { value: 'crush', label: 'Crush, saw or machine', flag: 'amber', flagReason: 'Crush or saw injury: contaminated, ragged tendon ends and often a fracture.' },
        { value: 'bite', label: 'Bite (human or animal)', flag: 'amber', flagReason: 'Bite over a tendon: wash out in theatre, antibiotics, leave the wound open.' },
        { value: 'contaminated', label: 'Contaminated (soil, farm, sewage)', flag: 'amber', flagReason: 'Contaminated wound: washout and debridement before any repair.' },
      ],
    },
    { id: f('hours'), label: 'Hours since the injury', kind: 'number', unit: 'hours', min: 0, max: 8760, important: true },
    {
      id: f('extent'), label: 'How much of the tendon is divided', kind: 'select', important: true,
      options: [
        { value: 'complete', label: 'Complete' },
        { value: 'partial_over', label: 'Partial: half or more of the width' },
        { value: 'partial_under', label: 'Partial: under half of the width' },
        { value: 'unknown', label: 'Not known yet (needs exploration)' },
      ],
    },
  ],
};

const EXAM: EncounterSection = {
  id: f('exam'),
  title: 'Examination',
  intent: 'The resting cascade, the FDS and FDP tests, the finger posture, and the nerves and circulation beyond the injury.',
  fields: [
    {
      id: f('findings'), label: 'Findings (tick each present)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'Full movement, strong and painless' },
        { value: 'cascade', label: 'Finger lies straighter than the others (cascade broken)' },
        { value: 'no_dip_flex', label: 'Cannot bend the fingertip with the middle joint held (FDP)' },
        { value: 'no_pip_flex', label: 'Cannot bend the middle joint with the other fingers held straight (FDS)' },
        { value: 'no_fpl', label: 'Cannot bend the thumb tip (FPL)' },
        { value: 'mallet', label: 'Fingertip droops and cannot be straightened (mallet)' },
        { value: 'boutonniere', label: 'Middle joint bent, fingertip bent back (boutonnière)' },
        { value: 'no_mcp_ext', label: 'Cannot straighten the knuckle' },
        { value: 'weak_painful', label: 'Moves, but weak or painful against resistance (possible partial division)' },
      ],
    },
    {
      id: f('sensation'), label: 'Sensation beyond the injury', kind: 'select', important: true,
      options: [
        { value: 'normal', label: 'Normal on both sides of the finger' },
        { value: 'reduced', label: 'Reduced or absent on one or both sides (digital nerve)', flag: 'amber', flagReason: 'Digital nerve injury: repair it at the same operation.' },
        { value: 'not_tested', label: 'Not tested' },
      ],
    },
    {
      id: f('perfusion'), label: 'Circulation beyond the injury', kind: 'select', important: true,
      options: [
        { value: 'normal', label: 'Pink, capillary refill under 2 seconds' },
        { value: 'poor', label: 'Pale, cold or slow refill', flag: 'red', flagReason: 'Poorly perfused finger: same-day hand surgery to restore the circulation.' },
        { value: 'not_checked', label: 'Not checked' },
      ],
    },
    {
      id: f('xray'), label: 'X-ray', kind: 'select',
      options: [
        { value: 'not_done', label: 'Not done' },
        { value: 'normal', label: 'Normal' },
        { value: 'fracture', label: 'Fracture', flag: 'amber', flagReason: 'Fracture with the tendon injury: fix the bone at the same operation.' },
        { value: 'bony_mallet', label: 'Bony mallet (fragment at the DIP joint)' },
        { value: 'avulsion', label: 'Bony fragment from an FDP avulsion' },
        { value: 'foreign_body', label: 'Foreign body (glass, metal)', flag: 'amber', flagReason: 'Remove the foreign body at exploration.' },
      ],
    },
    {
      id: f('fragment_large'), label: 'Bony mallet: fragment over a third of the joint, or the joint subluxed', kind: 'select',
      options: YES_NO, showWhen: { field: f('xray'), equals: ['bony_mallet'] },
    },
  ],
};

const PROGRESS: EncounterSection = {
  id: f('progress'),
  title: 'Progress after repair or splinting',
  fields: [
    { id: f('weeks'), label: 'Weeks since the repair or the start of splinting', kind: 'number', unit: 'weeks', min: 0, max: 104, important: true },
    {
      id: f('management'), label: 'Treatment given', kind: 'select', important: true,
      options: [
        { value: 'primary', label: 'Primary or delayed primary repair' },
        { value: 'reconstruction', label: 'Reconstruction (graft, two-stage, transfer)' },
        { value: 'splint', label: 'Splint only (closed injury or small partial division)' },
      ],
    },
    {
      id: f('movement'), label: 'Movement since the last review', kind: 'select', important: true,
      options: [
        { value: 'improving', label: 'Improving with therapy' },
        { value: 'stalled', label: 'Stalled or stiff', flag: 'amber', flagReason: 'Stalled movement: adhesions — more therapy; tenolysis may be considered after 3–6 months.' },
        { value: 'sudden_loss', label: 'Sudden loss of movement or a "pop"', flag: 'red', flagReason: 'Possible rupture of the repair: hand surgeon this week — re-repair is best within days.' },
      ],
    },
    { id: f('splint_kept'), label: 'Splint worn as instructed', kind: 'select', options: YES_NO },
    { id: f('therapy_attending'), label: 'Attending hand therapy', kind: 'select', options: YES_NO },
    { id: f('wound_infected'), label: 'Wound infected', kind: 'select', options: YES_NO },
  ],
};

/** Optional: the surgeon may add VTE prophylaxis for an outpatient (owner 27 Dec 2026). */
const VTE_OPTION: EncounterSection = {
  id: f('vte_option'),
  title: 'Blood clot prevention (optional)',
  intent: 'Outpatients with an arm injury get no VTE prophylaxis by default. The surgeon may add it here; the usual bleeding, platelet, kidney and weight checks still apply.',
  fields: [
    {
      id: f('vte_surgeon'), label: 'Add VTE prophylaxis (surgeon\'s choice)', kind: 'select',
      showWhen: { field: f('care_setting'), equals: ['outpatient'] },
      options: [
        { value: 'no', label: 'No (the default for an outpatient arm injury)' },
        { value: 'enoxaparin', label: 'Yes: enoxaparin, dose by weight and kidney function' },
      ],
    },
    { id: f('vte_duration'), label: 'How long (optional)', kind: 'text', placeholder: 'e.g. 7 days', showWhen: { field: f('vte_surgeon'), equals: ['enoxaparin'] } },
    { id: f('vte_reason'), label: 'Reason (optional)', kind: 'text', placeholder: 'e.g. previous DVT', showWhen: { field: f('vte_surgeon'), equals: ['enoxaparin'] } },
  ],
};

const textOf = (ctx: PlanContext, id: string): string | null => {
  const v = ctx.answers[f(id)];
  return typeof v === 'string' && v.trim() ? v.trim() : null;
};
export const surgeonVteChoice = (ctx: PlanContext) =>
  (isOneOf(ctx.answers, f('vte_surgeon'), 'enoxaparin') ? { duration: textOf(ctx, 'vte_duration'), reason: textOf(ctx, 'vte_reason') } : null);

// ── Reading the answers ─────────────────────────────────────────────────────

type Tendon = 'flexor' | 'extensor';
const tendonsOf = (ctx: PlanContext): Tendon[] => {
  const t = ctx.answers[f('tendon')];
  return t === 'flexor' ? ['flexor'] : t === 'extensor' ? ['extensor'] : t === 'both' ? ['flexor', 'extensor'] : [];
};
const zoneOf = (ctx: PlanContext, t: Tendon): string | null => {
  const z = ctx.answers[f(t === 'flexor' ? 'flexor_zone' : 'extensor_zone')];
  const list = t === 'flexor' ? FLEXOR_ZONES : EXTENSOR_ZONES;
  return typeof z === 'string' && list.some(x => x.value === z) ? z : null;
};
const open = (ctx: PlanContext) => isOneOf(ctx.answers, f('injury_type'), 'open');
const closed = (ctx: PlanContext) => isOneOf(ctx.answers, f('injury_type'), 'closed');
const hoursOf = (ctx: PlanContext) => numOf(ctx.answers, f('hours'));
const poorPerfusion = (ctx: PlanContext) => isOneOf(ctx.answers, f('perfusion'), 'poor');
const nerveInjury = (ctx: PlanContext) => isOneOf(ctx.answers, f('sensation'), 'reduced');
const fracture = (ctx: PlanContext) => isOneOf(ctx.answers, f('xray'), 'fracture', 'bony_mallet', 'avulsion');
export const openFractureUL = (ctx: PlanContext) => open(ctx) && isOneOf(ctx.answers, f('xray'), 'fracture');
const mallet = (ctx: PlanContext) => tendonsOf(ctx).includes('extensor') && zoneOf(ctx, 'extensor') === 'I' && closed(ctx);
const boutonniere = (ctx: PlanContext) => tendonsOf(ctx).includes('extensor') && zoneOf(ctx, 'extensor') === 'III' && closed(ctx);
const jersey = (ctx: PlanContext) => tendonsOf(ctx).includes('flexor') && zoneOf(ctx, 'flexor') === 'I' && closed(ctx);
const partialUnder = (ctx: PlanContext) => isOneOf(ctx.answers, f('extent'), 'partial_under');

/** The wound kind for the antibiotic helper. */
export function ulWound(ctx: PlanContext): TendonWoundKind | null {
  if (closed(ctx)) return 'none';
  if (!open(ctx)) return null;
  const m = ctx.answers[f('mechanism')];
  if (m === 'clean') return 'clean';
  if (m === 'bite') return 'bite';
  if (m === 'crush' || m === 'contaminated') return 'contaminated';
  return null;
}
const abxInput = (ctx: PlanContext): TendonAbxInput => ({ wound: ulWound(ctx), openFracture: openFractureUL(ctx) });

/** Hand or forearm level for a tendon and zone. */
const forearm = (t: Tendon, zone: string) => (t === 'flexor' ? zone === 'V' : zone === 'VIII' || zone === 'IX');

/** The finger character of S66.1 / S66.3 (hand level): index R0 L1 … little R6 L7. At forearm level
 * (S56.1 / S56.4) the same fingers are numbered one higher: index R1 L2 … little R7 L8. */
const FINGER_BASE: Record<string, number> = { index: 0, middle: 2, ring: 4, little: 6 };

/**
 * ICD-10-CM codes for one tendon (initial encounter), or what is missing.
 * Laceration (open) 5th character 2; strain (closed rupture) 1.
 */
export function ulTendonCodes(t: Tendon, zone: string | null, side: 'right' | 'left' | null, kind: 'open' | 'closed' | null, digits: string[]): { codes: string[]; missing?: string } {
  if (!kind) return { codes: [], missing: 'record whether the injury is open or closed' };
  if (!side) return { codes: [], missing: 'record the arm (right or left)' };
  if (!zone) return { codes: [], missing: `record the ${t} zone` };
  if (!digits.length) return { codes: [], missing: 'record the digits' };
  const c5 = kind === 'open' ? '2' : '1';
  const s = side === 'right' ? '1' : '2';
  const fa = forearm(t, zone);
  const codes: string[] = [];
  for (const d of digits) {
    if (d === 'thumb') codes.push(fa ? `S56.${t === 'flexor' ? '0' : '3'}${c5}${s}A` : `S66.${t === 'flexor' ? '0' : '2'}${c5}${s}A`);
    else if (d === 'wrist') codes.push(fa ? `S56.${t === 'flexor' ? '2' : '5'}${c5}${s}A` : `S66.8${c5}${s}A`);
    else if (d in FINGER_BASE) {
      const n = FINGER_BASE[d] + (side === 'left' ? 1 : 0);
      codes.push(fa ? `S56.${t === 'flexor' ? '1' : '4'}${c5}${n + 1}A` : `S66.${t === 'flexor' ? '1' : '3'}${c5}${n}A`);
    }
  }
  return { codes: [...new Set(codes)] };
}

export function tendonUpperDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const side = isOneOf(a, f('side'), 'right') ? 'right' : isOneOf(a, f('side'), 'left') ? 'left' : null;
  const kind = open(ctx) ? 'open' : closed(ctx) ? 'closed' : null;
  const digits = chosen(a, f('digits'));
  const ts = tendonsOf(ctx);
  const out: ConditionDiagnosis[] = [];
  if (!ts.length) out.push({ problem: 'Tendon injury of the upper limb', primary: true, why: 'record the tendon (flexor or extensor)' });
  for (const t of ts) {
    const r = ulTendonCodes(t, zoneOf(ctx, t), side, kind, digits);
    const name = `${kind === 'closed' ? 'Closed rupture' : 'Laceration'} of ${t} tendon${digits.length > 1 ? 's' : ''}`;
    if (r.missing) out.push({ problem: 'Tendon injury of the upper limb', primary: true, why: r.missing });
    else for (const code of r.codes) out.push({ problem: name, code, primary: true, why: `${side} ${t}, zone ${zoneOf(ctx, t)}, ${digits.join(', ')}` });
  }
  if (nerveInjury(ctx)) out.push({ problem: 'Digital nerve injury', why: 'Reduced sensation beyond the injury (code at operation)',
    goal: L('Repair the digital nerve at the same operation (microsurgical)', `Digital nerve injury (${TENDON_UL_BASIS})`) });
  if (poorPerfusion(ctx)) out.push({ problem: 'Ischaemic finger (digital artery injury)', why: 'Poor circulation beyond the injury',
    goal: L('Restore the circulation today (digital artery repair)', 'Poorly perfused finger', 'urgent') });
  if (fracture(ctx)) out.push({ problem: 'Fracture with the tendon injury', why: 'X-ray: code from the X-ray report',
    goal: L('Fix or splint the fracture with the tendon plan', `Fracture (${TENDON_UL_BASIS})`) });
  return out;
}

// ── Rules ───────────────────────────────────────────────────────────────────

const goals: PlanRule = ctx => (ctx.phase === 'wound_review' ? { problem: { goals: [
  L('Repair or splint the tendon at the right time, with nerve and circulation restored', `Tendon injury (${TENDON_UL_BASIS})`),
  L('Full, strong movement through supervised hand therapy, without rupture', `Function after tendon injury (${TENDON_UL_BASIS})`),
] } } : ctx.phase === 'follow_up' ? { problem: { goals: [
  L('Steady gain in movement without rupture; back to work and daily tasks', `Function after tendon injury (${TENDON_UL_BASIS})`),
] } } : null);

/** The repair timing for an open injury, by hours since injury. */
export function repairTimingLine(hours: number | null, what: string): RuleLine {
  if (hours == null) return L('Record the hours since the injury to plan the repair', `${what}: timing decides primary repair or reconstruction`, 'urgent');
  if (hours <= 24) return L(`${what}: primary repair in hand theatre within 24 hours of the injury; until then wash out, close the skin and splint`, `${hours} hours since injury (${TIMING})`, 'urgent');
  if (hours <= 336) return L(`${what}: delayed primary repair as soon as possible (the ends retract and soften with time); wash out, close the skin and splint until then`, `${Math.round(hours / 24)} days since injury (${TIMING})`, 'urgent');
  return L(`${what}: over 2 weeks since the injury — primary repair is unlikely; refer to the hand surgeon for reconstruction (tendon graft, two-stage reconstruction or tendon transfer)`, `${Math.round(hours / 24)} days since injury (${TIMING})`);
}

const repair: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  if (poorPerfusion(ctx)) lines.push(L('Same-day hand surgery: restore the circulation to the finger (digital artery repair)', 'Poorly perfused finger', 'urgent'));
  if (!answered(a, f('injury_type'))) lines.push(L('Record whether the injury is open or closed', 'Decides repair or splint'));
  if (open(ctx)) {
    lines.push(L('Wash out the wound and explore the tendon under good light, a tourniquet and anaesthesia (hand theatre)', `Open tendon injury (${TENDON_UL_BASIS})`, 'urgent'));
    if (partialUnder(ctx)) {
      lines.push(L('Partial division under half the tendon width: no core repair; trim any flap that could catch, then protected early movement', `Partial division (${TENDON_UL_BASIS})`));
    } else {
      lines.push(repairTimingLine(hoursOf(ctx), tendonsOf(ctx).length === 2 ? 'Flexor and extensor repair' : `${tendonsOf(ctx)[0] === 'extensor' ? 'Extensor' : 'Flexor'} tendon repair`));
    }
    if (ulWound(ctx) === 'bite' || ulWound(ctx) === 'contaminated') {
      lines.push(L('Debride contaminated tissue first; a dirty or bitten wound may be left open and repaired once clean', `${ulWound(ctx) === 'bite' ? 'Bite' : 'Contaminated wound'} (${TENDON_UL_BASIS})`));
    }
    if (nerveInjury(ctx)) lines.push(L('Repair the digital nerve at the same operation (microsurgical)', `Digital nerve injury (${TENDON_UL_BASIS})`));
    if (isOneOf(a, f('xray'), 'foreign_body')) lines.push(L('Remove the foreign body at exploration', 'Foreign body on X-ray'));
  }
  if (mallet(ctx)) {
    if (isOneOf(a, f('xray'), 'bony_mallet') && isYes(a, f('fragment_large'))) {
      lines.push(L('Bony mallet with a large fragment or a subluxed joint: hand surgeon review this week (fixation may be needed)', `Bony mallet (${TENDON_UL_BASIS})`, 'urgent'));
    }
    lines.push(L('Mallet finger: splint the fingertip straight (DIP in slight hyperextension) day and night for 6 weeks (8 weeks if treatment started late), then at night for 2 more weeks; keep the tip straight even when the splint is off for skin care', `Closed mallet (${TENDON_UL_BASIS})`));
  }
  if (boutonniere(ctx)) {
    lines.push(L('Boutonnière: splint the middle (PIP) joint straight full time for 6 weeks, with the fingertip free and bent actively many times a day', `Closed central slip injury (${TENDON_UL_BASIS})`));
  }
  if (jersey(ctx)) {
    lines.push(L('Closed FDP avulsion (jersey finger): hand surgeon this week — repair within 7–10 days, before the tendon retracts into the palm', `FDP avulsion (${TENDON_UL_BASIS})`, 'urgent'));
  }
  if (closed(ctx) && !mallet(ctx) && !boutonniere(ctx) && !jersey(ctx)) {
    lines.push(L('Closed tendon rupture: hand surgeon review and ultrasound to confirm the rupture and plan repair or transfer', `Closed rupture (${TENDON_UL_BASIS})`));
  }
  return lines.length ? { problem: { treatment: lines } } : null;
};

/** The splint line for one tendon and zone. */
export function splintLine(t: Tendon, zone: string | null): RuleLine | null {
  if (!zone) return null;
  const why = `${t === 'flexor' ? 'Flexor' : 'Extensor'} zone ${zone} (${TENDON_UL_BASIS})`;
  if (t === 'flexor') {
    return L('Dorsal blocking splint: wrist neutral to 20° bent, knuckles (MCP) bent 50–70°, fingers straight against the splint; keep it on day and night for about 6 weeks', why);
  }
  if (zone === 'I' || zone === 'II') return L('Fingertip (DIP) extension splint, day and night for 6 weeks', why);
  if (zone === 'III' || zone === 'IV') return L('Middle-joint (PIP) extension splint with the fingertip free', why);
  if (zone.startsWith('T')) return L('Thumb splint holding the thumb straightened, wrist about 30° extended', why);
  if (zone === 'VIII' || zone === 'IX') return L('Forearm-based splint: wrist about 30–40° extended, knuckles slightly bent, fingers free', why);
  return L('Splint: wrist about 30° extended, knuckles 0–20° bent, finger joints free (or a relative-motion splint), as the hand therapist decides', why);
}

const splintAndTherapy: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  if (ctx.phase === 'wound_review' && !mallet(ctx) && !boutonniere(ctx)) {
    for (const t of tendonsOf(ctx)) { const s = splintLine(t, zoneOf(ctx, t)); if (s) lines.push(s); }
  }
  lines.push(L('Elevate the hand above the heart (high arm sling by day, pillows at night)', `Reduces swelling (${TENDON_UL_BASIS})`));
  if (tendonsOf(ctx).includes('flexor') && !closed(ctx)) {
    lines.push(L('Hand therapy: early active motion protocol starting 3–5 days after the repair; no gripping or lifting until about 12 weeks', `Flexor tendon rehabilitation (${TENDON_UL_BASIS})`));
  } else if (tendonsOf(ctx).includes('extensor') && !mallet(ctx) && !boutonniere(ctx)) {
    lines.push(L('Hand therapy: early active or relative-motion protocol; splint for 4–6 weeks; strengthening from about 8 weeks', `Extensor tendon rehabilitation (${TENDON_UL_BASIS})`));
  } else {
    lines.push(L('Hand therapy: splint fitting and checks; exercises for the free joints', `Splinted tendon injury (${TENDON_UL_BASIS})`));
  }
  return { general: [G('Rehabilitation (physiotherapy / OT)', ...lines)] };
};

const followUpCare: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  if (isOneOf(a, f('movement'), 'sudden_loss')) lines.push(L('Possible rupture of the repair: hand surgeon this week (re-repair is best within days)', 'Sudden loss of movement', 'urgent'));
  if (isOneOf(a, f('movement'), 'stalled')) {
    const w = numOf(a, f('weeks'));
    lines.push(L(w != null && w >= 12 ? 'Stiff despite therapy at 3 months or more: hand surgeon review for tenolysis or release' : 'Stalled movement: more frequent hand therapy and check the splint and exercises', `Adhesions (${TENDON_UL_BASIS})`));
  }
  if (isOneOf(a, f('splint_kept'), 'no')) lines.push(L('Splint not worn as instructed: explain again why it protects the repair; therapist to refit it', 'Rupture risk'));
  if (isOneOf(a, f('therapy_attending'), 'no')) lines.push(L('Not attending hand therapy: find the barrier (cost, transport, work) and rebook — the result depends on it', 'Therapy is the treatment after repair'));
  if (isYes(a, f('wound_infected'))) lines.push(L('Infected wound: swab, start antibiotics, and hand surgeon review if it is deep', 'Wound infection after tendon surgery', 'urgent'));
  return lines.length ? { problem: { treatment: lines } } : null;
};

const investigations: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  const m = a[f('mechanism')];
  if ((!answered(a, f('xray')) || isOneOf(a, f('xray'), 'not_done')) && (closed(ctx) || m === 'crush' || m === 'bite' || m === 'clean' || m === 'contaminated')) {
    lines.push(L('X-ray of the hand or wrist (two views): fracture, bony avulsion or mallet fragment, foreign body (glass shows on X-ray)', `Tendon injury (${TENDON_UL_BASIS})`));
  }
  if (closed(ctx) && !mallet(ctx) && !boutonniere(ctx)) lines.push(L('Ultrasound of the tendon: confirm the rupture and where the ends lie', `Closed rupture (${TENDON_UL_BASIS})`));
  if (isOneOf(a, f('extent'), 'unknown') && closed(ctx)) lines.push(L('Ultrasound to judge how much of the tendon is divided', 'Extent not known'));
  if (open(ctx) && !partialUnder(ctx)) lines.push(L('Before theatre: full blood count; blood glucose if diabetic', 'Pre-operative baseline'));
  return lines.length ? { problem: { investigations: lines } } : null;
};

const referrals: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const lines: RuleLine[] = [];
  if (ctx.phase === 'wound_review') {
    if (poorPerfusion(ctx)) lines.push(L('Hand surgeon today', 'Poorly perfused finger', 'urgent'));
    else if (tendonsOf(ctx).includes('flexor') && (open(ctx) || jersey(ctx))) {
      lines.push(L('Hand surgeon: flexor tendons (especially zone II) are repaired by a hand surgeon', `Flexor tendon injury (${TENDON_UL_BASIS})`, 'urgent'));
    } else if (open(ctx)) lines.push(L('Hand or plastic surgery list for the extensor repair', `Extensor tendon injury (${TENDON_UL_BASIS})`));
  }
  lines.push(L('Hand therapist', `Splint and therapy protocol (${TENDON_UL_BASIS})`));
  return { problem: { referrals: lines } };
};

const monitoring: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { problem: { monitoring: [
  L('Wound check at 3–5 days and stitches out at 10–14 days', `Wound healing (${TENDON_UL_BASIS})`),
  L('Range of movement at each therapy visit; sudden loss of movement means a possible rupture', `Rupture watch (${TENDON_UL_BASIS})`),
] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' || ctx.phase === 'follow_up' ? { counselling: [
  P('The splint', 'Wear the splint exactly as shown, day and night, until the therapist says otherwise. Do not test the finger by gripping or pulling: the repair is weakest in the first weeks.', TENDON_UL_BASIS),
  P('Exercises', 'The hand therapy exercises are part of the treatment. Without them the tendon sticks and the finger stiffens.', TENDON_UL_BASIS),
  P('Timeline', 'Light use from about 6 weeks, gripping and lifting from about 12 weeks. Most people return to desk work in weeks, heavy manual work in about 3 months.', TENDON_UL_BASIS),
  P('Come back at once', 'If the finger suddenly stops moving, you feel a "pop", or the wound becomes red, hot, swollen or leaks pus.', TENDON_UL_BASIS),
  P('Smoking', 'Smoking slows healing of the tendon and the wound; this is a good time to stop.', TENDON_UL_BASIS),
] } : null);

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Tendon injury review – upper limb',
  summary: 'Flexor and extensor tendon injuries of the hand, wrist and forearm by zone: repair timing, nerve and circulation, splint and hand therapy, antibiotics only when needed — with the full treatment plan built as you go.',
  group: 'hand',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Tendon injury of the upper limb',
  basis: [
    TENDON_UL_BASIS, TIMING,
    'Kleinert HE, Verdan C. Report of the committee on tendon injuries. J Hand Surg Am 1983;8:794-8',
    'NICE NG89 VTE prophylaxis (2018, updated 2019); NICE CG174 IV fluids in adults',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'No tendon-injury record in src/data/patientEducation.ts; counselling points are in this review.', patientEducationIds: ['hand-surgery', 'reconstructive-hand-surgery'] },
  sections: {
    wound_review: [INJURY, EXAM, VTE_OPTION],
    follow_up: [INJURY, PROGRESS, VTE_OPTION],
  },
  includeCore: { wound_review: ['tetanus'] },
  carryForward: [f('side'), f('dominant'), f('tendon'), f('digits'), f('flexor_zone'), f('extensor_zone'), f('injury_type'), f('mechanism'), f('hours'), f('extent')],
  planRules: [goals, repair, splintAndTherapy, followUpCare, investigations, referrals, monitoring, counselling, diabetesNsaidBlock],
  avoidNsaids: ctx => (diabetesRecorded(ctx) ? NSAID_BLOCK_TEXT : null),
  therapeuticAntibiotics: ctx => tendonAbxReason(abxInput(ctx)),
  emergencySurgery: ctx => (poorPerfusion(ctx) ? 'Poorly perfused finger' : null),
  followUp: {
    wound_review: [
      { when: '3–5 days', purpose: 'Wound check; hand therapy starts the movement protocol' },
      { when: '2 weeks', purpose: 'Stitches out; splint check' },
      { when: '6 weeks', purpose: 'Splint weaning; light use' },
    ],
    follow_up: [{ when: '2–4 weeks', schedule: { kind: 'once', startDay: 14, from: 'operation' }, purpose: 'Movement, strength and return to work' }],
  },
};

const ungoverned: ProcedureModule = defineConditionModule(base, {
  chipLabel: 'Tendon injury – upper limb',
  phases: ['wound_review', 'follow_up'],
  diagnoses: tendonUpperDiagnoses,
  medicines: (ctx, i) => (ctx.phase === 'wound_review' ? tendonAntibiotics(i, abxInput(ctx)) : null),
  diabetes: diabetesRecorded,
  surgeonVte: surgeonVteChoice,
});

/** Review governance (stage 4): must-review and must-not-miss lists, owner-confirmed 29 Dec 2026 (condition/governanceNine.ts). */
export const tendonInjuryUpperLimbReview: ProcedureModule = withGovernance(ungoverned, GOVERNANCE_NINE['tendon_injury_upper_limb_review']);
