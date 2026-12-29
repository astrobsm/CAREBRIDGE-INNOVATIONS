/**
 * Drug reaction / skin wound care review — a condition review (owner
 * request 28 Dec 2026; owner-confirmed 29 Dec 2026). Opened from "Open with this patient".
 *
 * The reactions short of SJS/TEN: maculopapular (exanthematous) rash,
 * urticaria and angioedema, anaphylaxis, fixed drug eruption, DRESS, AGEP and
 * photosensitivity, and care of eroded skin. Reused, not copied: the
 * culprit-drug part shared with the SJS/TEN review (drugReactionShared.ts),
 * the anaphylaxis emergency box and IM adrenaline doses of the pre-dose
 * reaction screen (medications/reactionTables.ts, Resuscitation Council UK
 * 2021), the shared condition outputs and the review governance. Blistering,
 * mucosal involvement or skin pain hand over to the SJS/TEN review. New here,
 * and owner-confirmed 29 Dec 2026: RegiSCAR for DRESS (Kardaun 2007), the Naranjo causality score
 * (Naranjo 1981), the treatment lines, the codes and the must-not-miss list.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../../../data/encounterModel';
import type { ComputedScore, PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { answered, chosen, hasAny, isOneOf, numOf, YES_NO } from '../../core/answers';
import { G, L, P, merge } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis } from '../../condition/types';
import type { ConditionInputs } from '../../condition/inputs';
import { RX, type RxSpec } from '../../condition/rx';
import { withGovernance, type MustNotMiss } from '../../governance';
import { ADRENALINE_IM, ANAPHYLAXIS_EMERGENCY } from '../../../../medications/reactionTables';
import { adverseEffectDiagnoses, culpritPlan, culpritSection } from './drugReactionShared';
import { SJS_REVIEW_ID } from './sjsTenReview';

export const DRUG_REACTION_REVIEW_ID = 'drug_reaction_review';
const ID = DRUG_REACTION_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'NICE CG183 drug allergy; BAD guidance on drug eruptions; RegiSCAR (Kardaun 2007); Resuscitation Council UK 2021';
const why = (t: string) => `${t} (${BASIS})`;

// ── Questions ───────────────────────────────────────────────────────────────

const REACTION: EncounterSection = {
  id: f('reaction_section'),
  title: 'The reaction',
  intent: 'What the skin shows, and the red flags that make it a severe reaction. Any blistering, mucosal involvement or skin pain is treated as possible SJS/TEN.',
  fields: [
    {
      id: f('reaction'), label: 'Type of reaction (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'maculopapular', label: 'Red spots and bumps (maculopapular / measles-like rash)' },
        { value: 'urticaria', label: 'Hives (urticaria)' },
        { value: 'angioedema', label: 'Swelling of the lips, face, tongue or throat (angioedema)', flag: 'red', flagReason: 'Angioedema: watch the airway.' },
        { value: 'anaphylaxis', label: 'Anaphylaxis (breathing or circulation affected)', flag: 'red', flagReason: 'Anaphylaxis: IM adrenaline now.' },
        { value: 'fde', label: 'Fixed drug eruption (round dusky patch that returns at the same place)' },
        { value: 'dress', label: 'Rash with fever, facial swelling or enlarged nodes (possible DRESS)', flag: 'red', flagReason: 'Possible DRESS: admit and check the organs.' },
        { value: 'agep', label: 'Many small pustules on red skin (possible AGEP)', flag: 'amber', flagReason: 'Possible AGEP.' },
        { value: 'photosensitive', label: 'Rash only on sun-exposed skin (photosensitivity)' },
        { value: 'blistering', label: 'Blisters, peeling skin or mouth / eye sores', flag: 'red', flagReason: 'Possible SJS/TEN: open the SJS/TEN review now.' },
      ],
    },
    {
      id: f('red_flags'), label: 'Red flags (tick all present)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'mucosa', label: 'Sores in the mouth, eyes or genitals', flag: 'red', flagReason: 'Mucosal involvement: possible SJS/TEN.' },
        { value: 'blisters', label: 'Blisters or skin peeling', flag: 'red', flagReason: 'Blistering: possible SJS/TEN.' },
        { value: 'skin_pain', label: 'Skin pain or burning', flag: 'red', flagReason: 'Skin pain: an early sign of epidermal necrolysis.' },
        { value: 'fever', label: 'Fever over 38.5 °C', flag: 'amber', flagReason: 'Fever with a drug rash: think DRESS, SJS/TEN or infection.' },
        { value: 'facial_oedema', label: 'Facial swelling', flag: 'amber', flagReason: 'Facial swelling: DRESS or angioedema.' },
        { value: 'nodes', label: 'Enlarged lymph nodes', flag: 'amber', flagReason: 'Enlarged nodes: think DRESS.' },
        { value: 'purpura', label: 'Purple spots that do not fade when pressed', flag: 'red', flagReason: 'Non-blanching purpura: vasculitis or meningococcal sepsis.' },
        { value: 'breathing', label: 'Wheeze, stridor or difficulty breathing', flag: 'red', flagReason: 'Airway or breathing affected: anaphylaxis.' },
        { value: 'hypotension', label: 'Faint, low blood pressure or collapse', flag: 'red', flagReason: 'Circulation affected: anaphylaxis.' },
      ],
    },
    { id: f('bsa_rash'), label: 'Extent of the rash (% body surface area)', kind: 'number', unit: '%', min: 0, max: 100, important: true },
    {
      id: f('eroded'), label: 'Raw or eroded skin', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'small', label: 'Small areas (scratched or eroded)' },
        { value: 'extensive', label: 'Extensive raw areas', flag: 'red', flagReason: 'Extensive raw skin: think SJS/TEN.' },
      ],
    },
    { id: f('itch'), label: 'Itch', kind: 'select', options: [{ value: 'none', label: 'None' }, { value: 'mild', label: 'Mild' }, { value: 'severe', label: 'Severe: disturbs sleep' }] },
  ],
};

const yn = (id: string, label: string, extra: Partial<EncounterField> = {}): EncounterField => ({ id: f(id), label, kind: 'select', options: YES_NO, ...extra });

const DRESS_WORKUP: EncounterSection = {
  id: f('dress_workup'),
  title: 'DRESS work-up (RegiSCAR)',
  detail: true,
  intent: 'For a rash with fever, facial swelling or enlarged nodes. The score shows what it is still missing; a blank is never taken as normal.',
  fields: [
    yn('rs_fever', 'Fever of 38.5 °C or more'),
    yn('rs_nodes', 'Enlarged lymph nodes at 2 or more sites (over 1 cm)'),
    { id: f('eosinophils'), label: 'Eosinophil count', kind: 'number', unit: '× 10⁹/L', min: 0, max: 50 },
    { id: f('rs_atypical'), label: 'Atypical lymphocytes on the blood film', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'not_done', label: 'Film not done' }] },
    {
      id: f('rs_features'), label: 'Rash features (tick all)', kind: 'multiselect',
      options: [{ value: 'none', label: 'None of these' }, { value: 'facial_oedema', label: 'Facial oedema' }, { value: 'infiltration', label: 'Infiltrated (firm) rash' }, { value: 'purpura', label: 'Purpura' }, { value: 'scaling', label: 'Scaling' }],
    },
    {
      id: f('rs_organs'), label: 'Organs involved (tick all)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None found' },
        { value: 'liver', label: 'Liver (ALT over 2 × normal)', flag: 'red', flagReason: 'Liver involvement in DRESS.' },
        { value: 'kidney', label: 'Kidney (creatinine rise or proteinuria)', flag: 'red', flagReason: 'Kidney involvement in DRESS.' },
        { value: 'lung', label: 'Lung', flag: 'red', flagReason: 'Lung involvement in DRESS.' },
        { value: 'heart', label: 'Heart (myocarditis)', flag: 'red', flagReason: 'Myocarditis in DRESS: ECG, troponin and cardiology now.' },
        { value: 'other', label: 'Other (pancreas, thyroid, muscle)' },
      ],
    },
    { id: f('rs_biopsy'), label: 'Skin biopsy', kind: 'select', options: [{ value: 'consistent', label: 'Consistent with DRESS' }, { value: 'alternative', label: 'Suggests another diagnosis' }, { value: 'not_done', label: 'Not done' }] },
    { id: f('rs_resolution'), label: 'Took 15 days or more to settle', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'not_yet', label: 'Not yet known' }] },
    { id: f('rs_other_causes'), label: 'Other causes excluded (ANA, blood culture, hepatitis A/B/C, mycoplasma / chlamydia)', kind: 'select', options: [{ value: 'three_negative', label: '3 or more tests done and negative' }, { value: 'not_done', label: 'Fewer than 3 done' }] },
  ],
};

const NARANJO_QS: [string, string, [number, number, number]][] = [
  ['nj1', 'Are there previous conclusive reports of this reaction with this drug?', [1, 0, 0]],
  ['nj2', 'Did the reaction appear after the drug was given?', [2, -1, 0]],
  ['nj3', 'Did it improve when the drug was stopped?', [1, 0, 0]],
  ['nj4', 'Did it reappear when the drug was given again?', [2, -1, 0]],
  ['nj5', 'Are there other causes that could on their own have caused it?', [-1, 2, 0]],
  ['nj6', 'Did it reappear with a placebo?', [-1, 1, 0]],
  ['nj7', 'Was the drug found in toxic concentrations in the blood?', [1, 0, 0]],
  ['nj8', 'Was it worse with a higher dose, or better with a lower one?', [1, 0, 0]],
  ['nj9', 'Has the patient had a similar reaction to the same or a similar drug before?', [1, 0, 0]],
  ['nj10', 'Was it confirmed by objective evidence?', [1, 0, 0]],
];

const NARANJO: EncounterSection = {
  id: f('naranjo'),
  title: 'Causality (Naranjo, optional)',
  detail: true,
  intent: 'Optional: how likely the suspect drug caused the reaction. Never re-challenge to answer question 4.',
  fields: NARANJO_QS.map(([id, label]) => ({
    id: f(id), label, kind: 'select' as const,
    options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unknown', label: 'Do not know' }],
  })),
};

const ERODED_CARE: EncounterSection = {
  id: f('eroded_care'),
  title: 'Raw skin and dressings',
  detail: true,
  fields: [
    { id: f('eroded_sites'), label: 'Where the raw areas are', kind: 'text' },
    {
      id: f('eroded_infection'), label: 'Infection of the raw areas', kind: 'select',
      options: [{ value: 'none', label: 'No signs' }, { value: 'local', label: 'Local signs (pus, smell, spreading redness)', flag: 'amber', flagReason: 'Infected raw skin: swab and treat.' }],
    },
  ],
};

const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'The reaction now',
  fields: [
    REACTION.fields.find(x => x.id === f('reaction'))!,
    REACTION.fields.find(x => x.id === f('red_flags'))!,
    { id: f('course'), label: 'Since the last review', kind: 'select', important: true, options: [{ value: 'cleared', label: 'Cleared' }, { value: 'better', label: 'Better' }, { value: 'same', label: 'No change', flag: 'amber', flagReason: 'Not improving: is the culprit (or a related drug) still being taken?' }, { value: 'worse', label: 'Worse', flag: 'red', flagReason: 'Worse after stopping the drug: re-check every medicine, and think DRESS or SJS/TEN.' }] },
    REACTION.fields.find(x => x.id === f('eroded'))!,
  ],
};

// ── RegiSCAR (Kardaun 2007) ───────────────────────────────────────────────

export function regiscarPoints(a: EncounterAnswers): { total: number | null; missing: string[] } {
  const missing: string[] = [];
  const need = (id: string, label: string) => { if (!answered(a, f(id))) missing.push(label); };
  need('rs_fever', 'Fever'); need('rs_nodes', 'Lymph nodes'); need('eosinophils', 'Eosinophil count'); need('rs_features', 'Rash features'); need('rs_organs', 'Organs involved'); need('bsa_rash', 'Extent of the rash');
  if (missing.length) return { total: null, missing };
  const eos = numOf(a, f('eosinophils')) ?? 0;
  const feats = chosen(a, f('rs_features')).filter(x => x !== 'none');
  const organs = chosen(a, f('rs_organs')).filter(x => x !== 'none');
  let t = 0;
  t += isOneOf(a, f('rs_fever'), 'yes') ? 0 : -1;
  t += isOneOf(a, f('rs_nodes'), 'yes') ? 1 : 0;
  t += eos >= 1.5 ? 2 : eos >= 0.7 ? 1 : 0;
  t += isOneOf(a, f('rs_atypical'), 'yes') ? 1 : 0;
  t += (numOf(a, f('bsa_rash')) ?? 0) > 50 ? 1 : 0;
  t += feats.length >= 2 ? 1 : -1;
  t += isOneOf(a, f('rs_biopsy'), 'alternative') ? -1 : 0;
  t += organs.length >= 2 ? 2 : organs.length === 1 ? 1 : 0;
  t += isOneOf(a, f('rs_resolution'), 'yes') ? 0 : -1;
  t += isOneOf(a, f('rs_other_causes'), 'three_negative') ? 1 : 0;
  return { total: t, missing: [] };
}

export const regiscarBand = (t: number) => (t < 2 ? 'no case' : t <= 3 ? 'possible' : t <= 5 ? 'probable' : 'definite');

const dressShown = (a: EncounterAnswers) => hasAny(a, f('reaction'), 'dress') || hasAny(a, f('red_flags'), 'fever', 'facial_oedema', 'nodes');

export const regiscarScore: ScoreRule = ({ phase, answers }): ComputedScore | null => {
  if ((phase !== 'wound_review' && phase !== 'follow_up') || !dressShown(answers)) return null;
  const r = regiscarPoints(answers);
  const base = { id: f('regiscar'), name: 'RegiSCAR (DRESS)', abbreviation: 'RegiSCAR', max: 9, source: 'Kardaun SH et al. Br J Dermatol 2007;156:609-611' };
  if (r.total == null) return { ...base, total: null, band: null, incomplete: r.missing };
  const band = regiscarBand(r.total);
  return {
    ...base, total: r.total, incomplete: [],
    band: { label: `RegiSCAR ${r.total}: ${band} DRESS`, level: r.total >= 6 ? 'very_high' : r.total >= 4 ? 'high' : r.total >= 2 ? 'moderate' : 'low', interpretation: 'Under 2 no case, 2–3 possible, 4–5 probable, 6 or more definite. Early in the illness the score is low by design (resolution not yet known): repeat it.' },
    ...(r.total >= 4 ? { flag: { level: 'red' as const, reason: `RegiSCAR ${r.total}: probable or definite DRESS.` } } : {}),
  };
};

// ── Naranjo (1981) — optional ───────────────────────────────────────────────

export function naranjoPoints(a: EncounterAnswers): { total: number | null; missing: string[]; answered: number } {
  let t = 0;
  const missing: string[] = [];
  let n = 0;
  for (const [id, label, pts] of NARANJO_QS) {
    const v = a[f(id)];
    if (v !== 'yes' && v !== 'no' && v !== 'unknown') { missing.push(label); continue; }
    n += 1;
    t += v === 'yes' ? pts[0] : v === 'no' ? pts[1] : pts[2];
  }
  return { total: missing.length ? null : t, missing, answered: n };
}
export const naranjoBand = (t: number) => (t >= 9 ? 'definite' : t >= 5 ? 'probable' : t >= 1 ? 'possible' : 'doubtful');

export const naranjoScore: ScoreRule = ({ phase, answers }): ComputedScore | null => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  const r = naranjoPoints(answers);
  if (!r.answered) return null;
  const base = { id: f('naranjo_score'), name: 'Naranjo adverse drug reaction probability', abbreviation: 'Naranjo', max: 13, source: 'Naranjo CA et al. Clin Pharmacol Ther 1981;30:239-245' };
  if (r.total == null) return { ...base, total: null, band: null, incomplete: r.missing.map(m => m.slice(0, 40)) };
  return { ...base, total: r.total, incomplete: [], band: { label: `Naranjo ${r.total}: ${naranjoBand(r.total)}`, level: r.total >= 9 ? 'very_high' : r.total >= 5 ? 'high' : r.total >= 1 ? 'moderate' : 'low', interpretation: '9 or more definite, 5–8 probable, 1–4 possible, 0 or less doubtful.' } };
};

// ── Medicines ───────────────────────────────────────────────────────────────

const cetirizine = (duration: string): RxSpec => ({ name: 'Cetirizine', drugId: 'cetirizine', dose: '10 mg', frequency: 'od', route: 'oral', duration, instructions: 'May cause drowsiness in a few people' });
const betamethasone = (duration: string): RxSpec => ({ name: 'Betamethasone valerate 0.1% cream', drugId: 'betamethasone_cream', dose: 'thin layer', frequency: 'bd', route: 'topical', duration, instructions: 'To the rash on the body and limbs; not on the face, armpits or genitals' });

/** Antihistamine, topical steroid and (DRESS with organ involvement) prednisolone, as prescriptions. Adults only. */
export function drugReactionMedicines(ctx: PlanContext, i: ConditionInputs): PlanContribution | null {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const r = chosen(a, f('reaction'));
  if (!r.length) return null;
  const severe = r.includes('blistering') || hasAny(a, f('red_flags'), 'mucosa', 'blisters', 'skin_pain');
  if (severe) return null;
  const itchy = r.some(x => x === 'urticaria' || x === 'angioedema' || x === 'maculopapular') || isOneOf(a, f('itch'), 'mild', 'severe');
  const steroidSkin = r.some(x => x === 'maculopapular' || x === 'fde' || x === 'agep' || x === 'dress');
  const organs = chosen(a, f('rs_organs')).filter(x => x !== 'none');
  const reason = why('Symptomatic treatment of a drug eruption');
  if (i.ageYears == null || i.ageYears < 16) {
    return { comorbidities: [{ condition: 'Drug reaction treatment', actions: [L('Child or age not recorded: antihistamine and topical steroid strength and dose from the BNF for Children', why(i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`), 'urgent')] }] };
  }
  const lines: RuleLine[] = [];
  if (itchy) lines.push(RX(cetirizine('1–2 weeks, stopping when the itch settles'), reason));
  if (steroidSkin) lines.push(RX(betamethasone(r.includes('fde') ? '5–7 days to the patch' : '5–7 days'), reason));
  lines.push(L('Emollient (white soft paraffin or aqueous cream) to all dry or itchy skin several times a day', reason));
  if (r.includes('dress') && organs.length) {
    if (i.weightKg != null) {
      const mg = Math.min(60, Math.round(i.weightKg / 5) * 5);
      lines.push(RX({ name: 'Prednisolone', drugId: 'prednisolone', dose: `${mg} mg`, frequency: 'od', route: 'oral', duration: 'until improving, then taper slowly over 6–8 weeks with dermatology', instructions: 'In the morning with food', note: `about 1 mg/kg, ${i.weightKg} kg, at most 60 mg` },
        why('DRESS with organ involvement'), 'urgent'));
    } else lines.push(L('Weigh the patient: prednisolone for DRESS with organ involvement is dosed per kg', 'No weight recorded', 'urgent'));
  }
  return { comorbidities: [{ condition: 'Drug reaction treatment', actions: lines }] };
}

// ── Rules ───────────────────────────────────────────────────────────────────

const AT = (ph: PlanContext['phase']) => ph === 'wound_review' || ph === 'follow_up';

export const severeFlags = (a: EncounterAnswers) => hasAny(a, f('reaction'), 'blistering') || hasAny(a, f('red_flags'), 'mucosa', 'blisters', 'skin_pain') || isOneOf(a, f('eroded'), 'extensive');
const anaphylaxis = (a: EncounterAnswers) => hasAny(a, f('reaction'), 'anaphylaxis') || hasAny(a, f('red_flags'), 'breathing', 'hypotension');

/** The adrenaline dose by age; the whole table when the age is not recorded. */
export function adrenalineLine(age: number | null): string {
  if (age == null) return `IM adrenaline by age (age not recorded): ${ADRENALINE_IM.map(x => `${x.who}: ${x.dose}`).join('; ')}`;
  const row = ADRENALINE_IM.find(x => (x.fromYears == null || age >= x.fromYears) && (x.belowYears == null || age < x.belowYears)) ?? ADRENALINE_IM[0];
  return `IM adrenaline ${row.dose} into the outer thigh (${row.who.toLowerCase()}); repeat after 5 minutes if no better`;
}

const emergencies: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const out: PlanContribution[] = [];
  if (anaphylaxis(a)) {
    out.push({ problem: { treatment: [
      L(adrenalineLine(ctx.patient.ageYears), 'Anaphylaxis (Resuscitation Council UK 2021)', 'urgent'),
      ...ANAPHYLAXIS_EMERGENCY.filter(t => !/^Give IM adrenaline/.test(t)).map(t => L(t, 'Anaphylaxis (Resuscitation Council UK 2021)', 'urgent')),
      L('Observe for at least 6–12 hours after the symptoms settle (biphasic reactions); refer to an allergy clinic', why('After anaphylaxis')),
    ] } });
  }
  if (hasAny(a, f('reaction'), 'angioedema') && !anaphylaxis(a)) {
    const acei = ctx.patient.medications.some(m => /pril\b/i.test(m));
    out.push({ problem: { treatment: [
      L('Angioedema: watch the airway (voice, swallowing, stridor) every 30 minutes for the first hours; adrenaline if breathing or swallowing is affected', why('Angioedema'), 'urgent'),
      ...(acei ? [L('On an ACE inhibitor: stop it for good — ACE-inhibitor angioedema does not respond reliably to antihistamines or steroids', why('ACE-inhibitor angioedema'), 'urgent')] : []),
    ] } });
  }
  if (severeFlags(a)) {
    out.push({ problem: { treatment: [
      L('Possible SJS/TEN: admit, stop every medicine started in the last 8 weeks, and open the Stevens-Johnson syndrome / TEN review now', why('Blistering, mucosal involvement, skin pain or raw skin'), 'urgent'),
    ] } });
  }
  if (hasAny(a, f('red_flags'), 'purpura') && hasAny(a, f('red_flags'), 'fever')) {
    out.push({ problem: { treatment: [L('Fever with non-blanching purpura: treat as meningococcal sepsis until proven otherwise — blood cultures and IV ceftriaxone now, senior review', why('Fever and purpura'), 'urgent')] } });
  }
  return merge(...out);
};

const byType: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const r = chosen(a, f('reaction'));
  const inv: RuleLine[] = [];
  const treat: RuleLine[] = [];
  const mon: RuleLine[] = [];
  if (!r.length) return { problem: { goals: [L('Record the type of reaction: it decides the treatment and the follow-up', 'Reaction type not recorded', 'urgent')] } };
  if (r.includes('dress') || hasAny(a, f('red_flags'), 'fever', 'facial_oedema', 'nodes')) {
    treat.push(L('Possible DRESS: admit; dermatology review today', why('DRESS'), 'urgent'));
    inv.push(L('FBC with differential (eosinophils, atypical lymphocytes), LFT, U&E, urine for protein, CRP; ECG and troponin if any chest symptom; complete the RegiSCAR score and repeat the bloods twice weekly', why('DRESS work-up'), 'urgent'));
    mon.push(L('After DRESS: thyroid function and glucose at 3 months, and again if symptoms appear (late autoimmune disease)', why('Late effects of DRESS')));
    if (!chosen(a, f('rs_organs')).filter(x => x !== 'none').length) treat.push(L('No organ involvement: a potent topical steroid to the skin is usually enough; review in 48 hours', why('Mild DRESS')));
  }
  if (r.includes('agep')) {
    inv.push(L('Swab a pustule (bacterial culture) to exclude infection; skin biopsy if the picture is unclear', why('AGEP')));
    treat.push(L('AGEP usually settles within 2 weeks of stopping the drug, with peeling: topical steroid and paracetamol for fever', why('AGEP')));
  }
  if (r.includes('fde')) treat.push(L('Fixed drug eruption: it returns at the same place every time the drug is taken; a dark mark may remain for months', why('Fixed drug eruption')));
  if (r.includes('photosensitive')) treat.push(L('Sun protection (shade, long sleeves, a hat, SPF 50+ sunscreen) until the drug is stopped and the rash has gone', why('Photosensitivity')));
  return { problem: { investigations: inv, treatment: treat, monitoring: mon } };
};

const rawSkin: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  if (!isOneOf(a, f('eroded'), 'small', 'extensive')) return null;
  const infected = isOneOf(a, f('eroded_infection'), 'local');
  return { general: [G('Wound care and dressings',
    L('Raw skin: clean with saline, white soft paraffin, then a non-adherent dressing (soft silicone or petrolatum gauze); no adhesive tape on the skin', why('Eroded skin')),
    ...(infected ? [L('Infected raw areas: swab before treatment, then treat by the result; open the Cellulitis / abscess review if the redness is spreading', why('Infected eroded skin'))] : []),
  )] };
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' ? { counselling: [
  P('Drug rash', 'This rash is probably caused by a medicine. Once the medicine is stopped it usually settles over 1 to 2 weeks. Come back at once if blisters, peeling skin, sores in the mouth or eyes, fever or swelling of the face appear.', why('Patient information')),
] } : null);

// ── Must not miss ─────────────────────────────────────────────────────────

export const DRUG_REACTION_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'sjs', diagnosis: 'Early SJS / TEN', ask: 'skin pain, dusky or blistering spots, a positive Nikolsky sign, or sores in the mouth, eyes or genitals?',
    ifSuspected: 'Admit; stop every new drug of the last 8 weeks; open the Stevens-Johnson syndrome / TEN review' },
  { id: 'dress', diagnosis: 'DRESS', ask: 'fever, facial swelling, enlarged nodes, eosinophilia or abnormal liver tests, 2–8 weeks after starting the drug?',
    ifSuspected: 'Admit; FBC with eosinophils, LFT, U&E, urine protein; RegiSCAR; dermatology today' },
  { id: 'meningococcal', diagnosis: 'Meningococcal sepsis or vasculitis', ask: 'fever with purple spots that do not fade when pressed, or an unwell patient?',
    ifSuspected: 'Blood cultures and IV ceftriaxone now; senior review; urine dipstick and kidney function for vasculitis' },
  { id: 'viral', diagnosis: 'A viral rash (measles, chickenpox, dengue) rather than the drug', ask: 'cough, red eyes and coryza before the rash (measles), vesicles (chickenpox), contacts, or a child not vaccinated?',
    ifSuspected: 'Isolate; measles: vitamin A and notify the public health team; test as indicated' },
];

// ── Diagnoses ───────────────────────────────────────────────────────────────

export function drugReactionDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const r = chosen(ctx.answers, f('reaction'));
  const ch = ctx.phase === 'follow_up' ? 'D' : 'A';
  const out: ConditionDiagnosis[] = [];
  if (r.includes('anaphylaxis')) out.push({ problem: 'Drug reaction', code: `T88.6XX${ch}`, primary: true, why: 'Anaphylaxis due to a correctly given drug' });
  if (r.includes('angioedema')) out.push({ problem: 'Drug reaction', code: `T78.3XX${ch}`, primary: true, why: 'Angioedema' });
  if (r.includes('urticaria')) out.push({ problem: 'Drug reaction', code: 'L50.0', primary: true, why: 'Allergic urticaria' });
  if (r.includes('dress')) out.push({ problem: 'Drug reaction', code: 'D72.12', primary: true, why: 'Drug rash with eosinophilia and systemic symptoms' });
  if (r.includes('maculopapular') || r.includes('agep')) out.push({ problem: 'Drug reaction', code: 'L27.0', primary: true, why: 'Generalised skin eruption due to a drug' });
  if (r.includes('fde')) out.push({ problem: 'Drug reaction', code: 'L27.1', primary: true, why: 'Localised skin eruption due to a drug (fixed drug eruption)' });
  if (r.includes('photosensitive')) out.push({ problem: 'Drug reaction', code: 'L56.0', primary: true, why: 'Drug phototoxic response' });
  if (!out.length) out.push({ problem: 'Drug reaction', primary: true, why: r.includes('blistering') ? 'possible SJS/TEN: code it in the SJS/TEN review' : 'record the type of reaction' });
  return [...out, ...adverseEffectDiagnoses(ctx, ID)];
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Drug reaction / skin wound care review',
  summary: 'Drug eruptions short of SJS/TEN: the culprit drug stopped and recorded, anaphylaxis and angioedema, maculopapular rash, urticaria, fixed drug eruption, DRESS (RegiSCAR), AGEP, photosensitivity, care of raw skin, and escalation to the SJS/TEN review.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Drug reaction',
  basis: [
    'NICE CG183 Drug allergy: diagnosis and management (2014, updated 2018)',
    'Kardaun SH et al. RegiSCAR scoring system for DRESS. Br J Dermatol 2007',
    'Naranjo CA et al. Adverse drug reaction probability scale. Clin Pharmacol Ther 1981',
    'Resuscitation Council UK. Emergency treatment of anaphylaxis 2021',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [REACTION, culpritSection(ID), DRESS_WORKUP, ERODED_CARE, NARANJO],
    follow_up: [FU_CORE, DRESS_WORKUP, ERODED_CARE],
  },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('culprit_group'), f('culprit_name'), f('onset_days'), f('previous_reaction')],
  scores: [regiscarScore, naranjoScore],
  planRules: [
    ctx => ((ctx.phase === 'wound_review' || ctx.phase === 'follow_up') ? { problem: { goals: [L('Stop the culprit drug, settle the reaction, rule out a severe reaction (anaphylaxis, SJS/TEN, DRESS) and record the allergy for life', why('Goals of care'))] } } : null),
    ctx => culpritPlan(ctx, ID, hasAny(ctx.answers, f('reaction'), 'anaphylaxis', 'dress') || severeFlags(ctx.answers)),
    emergencies, byType, rawSkin, counselling,
  ],
  followUp: {
    wound_review: [{ when: '1–2 weeks (DRESS: twice weekly bloods, reviewed weekly)', purpose: 'The rash settling; the allergy card; DRESS relapse' }],
    follow_up: [
      { when: '1–2 weeks', schedule: { kind: 'once', startDay: 7, from: 'operation' }, purpose: 'The rash settled; the allergy recorded; any relapse' },
      { when: 'DRESS: 3 months', schedule: { kind: 'recall', dueDay: 90, from: 'operation' }, purpose: 'Thyroid function and glucose; late autoimmune disease' },
    ],
  },
  handoffs: [
    { label: 'Stevens-Johnson syndrome / TEN review', moduleId: SJS_REVIEW_ID, targetPhase: 'wound_review', phases: ['wound_review', 'follow_up'], when: 'Blistering, skin pain, raw skin or mucosal sores' },
    { label: 'Wound care review', moduleId: 'wound_care_review', targetPhase: 'wound_review', phases: ['wound_review', 'follow_up'], when: 'A raw area that is slow to heal' },
  ],
};

export const drugReactionReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Drug reaction / skin wound care',
  phases: ['wound_review', 'follow_up'],
  diagnoses: drugReactionDiagnoses,
  medicines: drugReactionMedicines,
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('reaction'), f('red_flags'), f('bsa_rash'), f('eroded'), f('culprit_group'), f('culprit_status'), f('onset_days'), f('previous_reaction'), f('care_setting'), f('antibiotic_allergy')],
    follow_up: [f('reaction'), f('red_flags'), f('course'), f('eroded'), f('care_setting')],
  },
  mustNotMiss: { wound_review: DRUG_REACTION_MUST_NOT_MISS, follow_up: DRUG_REACTION_MUST_NOT_MISS.filter(m => m.id === 'sjs' || m.id === 'dress') },
  wholePatient: true,
});
