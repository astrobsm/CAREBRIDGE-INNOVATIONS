/**
 * Hidradenitis suppurativa review — a condition review (owner-confirmed 29 Dec 2026; request
 * 28 Dec 2026). Opened from "Open with this patient".
 *
 * The clinical content is the OWNER'S HS care-planning protocol v1.0
 * (derm-rheum/hs): the per-area counts give IHS4, the AN count, the worst
 * Hurley stage and the plan category (hsScores); hsRedFlags and hsPlan give
 * the red flags, the stage ladder, the medicines with the owner's doses
 * verbatim (hsProtocol.ts — never copied or changed here), the exclusions,
 * the resource gaps and the follow-up; hsReview gives the response at a
 * follow-up (HiSCR, IHS4-55). This file only asks the questions and turns
 * the engine's lines into plan lines. New here (owner-confirmed): the question
 * wording, the must-not-miss list and the governance items.
 */
import type { EncounterField, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { answered, chosen, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { readConditionInputs } from '../../condition/inputs';
import { withGovernance, type MustNotMiss } from '../../governance';
import {
  hsPlan, hsReview, hsScores, HURLEY_ROMAN, type HsCurrentDrug, type HsDrugReaction, type HsFailedCourse, type HsFinding,
  type HsInput, type HsLine, type HsRegionInput, type HsStep, type HsVisitCounts, type Hurley,
} from '../../../../derm-rheum/hs/hsEngine';
import { HS_HURLEY_OPTIONS, HS_PROTOCOL_LABEL, HS_PROTOCOL_SOURCE, HS_REGIONS, HS_UNAVAILABLE_OPTIONS } from '../../../../derm-rheum/hs/hsProtocol';

export const HS_REVIEW_ID = 'hidradenitis_review';
const ID = HS_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
export const hsRegionField = (region: string, what: 'nod' | 'abs' | 'dt' | 'hurley') => f(`r_${region}_${what}`);

// ── Questions ───────────────────────────────────────────────────────────────

const count = (region: { id: string; label: string }, what: 'nod' | 'abs' | 'dt', label: string): EncounterField => ({
  id: hsRegionField(region.id, what), label: `${region.label}: ${label}`, kind: 'number', min: 0, max: 200, important: true,
  showWhen: { field: f('regions'), equals: [region.id] },
});

const AREAS: EncounterSection = {
  id: f('areas'),
  title: 'Areas and counts',
  intent: 'Count each area: IHS4, the AN count and the Hurley stage come from the counts, never from a photo alone (HS care-planning protocol).',
  fields: [
    {
      id: f('regions'), label: 'Areas involved', kind: 'multiselect', important: true,
      options: HS_REGIONS.map(r => ({ value: r.id, label: r.label })),
    },
    ...HS_REGIONS.flatMap(r => [
      count(r, 'nod', 'inflammatory nodules'),
      count(r, 'abs', 'abscesses'),
      count(r, 'dt', 'draining tunnels'),
      {
        id: hsRegionField(r.id, 'hurley'), label: `${r.label}: Hurley stage`, kind: 'select' as const, important: true,
        showWhen: { field: f('regions'), equals: [r.id] },
        options: HS_HURLEY_OPTIONS.map((o, i) => ({ value: String(i + 1), label: o })),
      },
    ]),
  ],
};

const FINDING_OPTIONS: { value: HsFinding | 'none'; label: string; flag?: 'red' | 'amber'; flagReason?: string }[] = [
  { value: 'none', label: 'None of these' },
  { value: 'cellulitis', label: 'Cellulitis around the lesions', flag: 'amber', flagReason: 'Flare with cellulitis: antibiotic course (HS protocol).' },
  { value: 'fluctuant_abscess', label: 'A single fluctuant, very painful abscess' },
  { value: 'hypergranulation', label: 'Hypergranulation tissue' },
  { value: 'nonhealing_ulcer', label: 'Non-healing ulcer for over 3 months', flag: 'red', flagReason: 'Possible squamous cell carcinoma: biopsy within 2 weeks.' },
  { value: 'rapid_growth', label: 'Rapidly growing, exophytic or bleeding lesion', flag: 'red', flagReason: 'Possible squamous cell carcinoma: biopsy within 2 weeks.' },
  { value: 'nsti_signs', label: 'Necrosis, crepitus, bullae, numb skin or pain out of proportion', flag: 'red', flagReason: 'Necrotising infection: surgical emergency.' },
  { value: 'perineal_spreading', label: 'Perineal / genital spreading swelling with systemic illness', flag: 'red', flagReason: 'Possible Fournier\'s gangrene: surgical emergency.' },
  { value: 'fistula', label: 'Fistula to the urethra, rectum or bladder', flag: 'amber', flagReason: 'Fistula: colorectal / urology review within 2 weeks.' },
  { value: 'lymphoedema', label: 'Genital or limb lymphoedema', flag: 'amber', flagReason: 'Lymphoedema: specialist review within 2 weeks.' },
  { value: 'oedema_proteinuria', label: 'Oedema or proteinuria', flag: 'amber', flagReason: 'Possible amyloidosis: urine protein and creatinine.' },
];

const STATE: EncounterSection = {
  id: f('state'),
  title: 'Disease and what has been tried',
  fields: [
    {
      id: f('duration'), label: 'Recurrent for', kind: 'select', important: true,
      options: [{ value: 'under_6m', label: 'Under 6 months' }, { value: '6m_2y', label: '6 months – 2 years' }, { value: 'over_2y', label: 'Over 2 years' }],
    },
    { id: f('flare_now'), label: 'Here with an acute flare now', kind: 'select', important: true, options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }] },
    { id: f('pain'), label: 'Worst skin pain in the past 24 hours (0–10)', kind: 'number', min: 0, max: 10, important: true },
    { id: f('findings'), label: 'Also present (tick all)', kind: 'multiselect', important: true, options: FINDING_OPTIONS },
    {
      id: f('failed'), label: 'Courses that did NOT work (full length, taken well)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None yet' },
        { value: 'topical', label: 'Topical clindamycin (12 weeks)' },
        { value: 'tetracycline', label: 'Doxycycline / other tetracycline (12 weeks)' },
        { value: 'clinda_rif', label: 'Clindamycin + rifampicin (10–12 weeks)' },
        { value: 'biologic', label: 'Biologic (12–16 weeks)' },
      ],
    },
    {
      id: f('tb'), label: 'TB status (before rifampicin or a biologic)', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'No TB (screened)' },
        { value: 'past_treated', label: 'Past TB, treated' },
        { value: 'latent', label: 'Latent TB' },
        { value: 'active', label: 'Active TB', flag: 'red', flagReason: 'Active TB: TB programme; no rifampicin course or biologic until treated.' },
        { value: 'unknown', label: 'Not known / not screened' },
      ],
    },
  ],
};

const SAFETY: EncounterSection = {
  id: f('safety'),
  title: 'Medicines, safety and resources',
  detail: true,
  intent: 'What the protocol checks before each medicine, and what is not available or affordable for this patient.',
  fields: [
    {
      id: f('current'), label: 'Taking now', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'tetracycline', label: 'Doxycycline / tetracycline' }, { value: 'spironolactone', label: 'Spironolactone' },
        { value: 'acitretin', label: 'Acitretin' }, { value: 'rifampicin', label: 'Rifampicin' }, { value: 'clindamycin', label: 'Clindamycin' },
        { value: 'biologic', label: 'Biologic' }, { value: 'art', label: 'Antiretrovirals (ART)' },
        { value: 'hormonal_contraception', label: 'Hormonal contraception' }, { value: 'warfarin', label: 'Warfarin' },
      ],
    },
    {
      id: f('reactions'), label: 'Severe reactions to HS medicines', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None' },
        { value: 'anaphylaxis', label: 'Anaphylaxis', flag: 'red', flagReason: 'Severe drug reaction: stop the drug now.' },
        { value: 'sjs_ten', label: 'Stevens–Johnson / TEN', flag: 'red', flagReason: 'Severe drug reaction: stop the drug now.' },
        { value: 'jaundice_rifampicin', label: 'Jaundice on rifampicin', flag: 'red', flagReason: 'Severe drug reaction: stop the drug now.' },
        { value: 'bloody_diarrhoea_clindamycin', label: 'Severe or bloody diarrhoea on clindamycin', flag: 'red', flagReason: 'Severe drug reaction: stop the drug now.' },
      ],
    },
    { id: f('g6pd'), label: 'G6PD', kind: 'select', options: [{ value: 'normal', label: 'Normal' }, { value: 'deficient', label: 'Deficient' }, { value: 'not_tested', label: 'Not tested' }] },
    { id: f('hbv'), label: 'Hepatitis B (HBsAg)', kind: 'select', options: [{ value: 'negative', label: 'Negative' }, { value: 'positive', label: 'Positive' }, { value: 'not_tested', label: 'Not tested' }] },
    { id: f('ibd'), label: 'Inflammatory bowel disease', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unknown', label: 'Not known' }] },
    { id: f('planning_pregnancy'), label: 'Planning a pregnancy', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'not_applicable', label: 'Not applicable' }] },
    {
      id: f('unavailable'), label: 'Not available or not affordable for this patient', kind: 'multiselect',
      help: 'Only what is available is recommended; anything ticked is recorded as a resource gap with the alternative used.',
      options: [{ value: 'none', label: 'All available' }, ...HS_UNAVAILABLE_OPTIONS.map(o => ({ value: o, label: o }))],
    },
  ],
};

const MOOD: EncounterSection = {
  id: f('mood'),
  title: 'Quality of life, mood and associated symptoms',
  detail: true,
  fields: [
    { id: f('dlqi'), label: 'DLQI (0–30)', kind: 'number', min: 0, max: 30 },
    { id: f('phq2'), label: 'PHQ-2 (0–6)', kind: 'number', min: 0, max: 6 },
    { id: f('phq9'), label: 'PHQ-9 (0–27)', kind: 'number', min: 0, max: 27, visibleWhen: a => (numOf(a, f('phq2')) ?? 0) >= 3 },
    {
      id: f('phq9_item9'), label: 'PHQ-9 item 9 (thoughts of being better off dead or of self-harm)', kind: 'select',
      visibleWhen: a => (numOf(a, f('phq2')) ?? 0) >= 3,
      options: [{ value: '0', label: '0 (not at all)' }, { value: 'above_0', label: 'Above 0', flag: 'red', flagReason: 'Thoughts of self-harm: same-day mental health safety assessment.' }],
    },
    { id: f('flares_3m'), label: 'Flares in the past 3 months', kind: 'number', min: 0, max: 50 },
    {
      id: f('symptoms'), label: 'Also ask about', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'bowel_symptoms', label: 'Chronic diarrhoea, abdominal pain or blood in the stool' },
        { value: 'joint_symptoms', label: 'Joint pain or back stiffness' },
        { value: 'neuropathic_pain', label: 'Burning / shooting (neuropathic) pain' },
        { value: 'premenstrual_flares', label: 'Flares before periods' },
        { value: 'pcos_features', label: 'Irregular periods, excess hair, acne or dark velvety skin (PCOS features)' },
      ],
    },
  ],
};

const RESPONSE: EncounterSection = {
  id: f('response'),
  title: 'Response since the last review',
  fields: [
    {
      id: f('step'), label: 'Current treatment step', kind: 'select', important: true,
      options: [
        { value: 'topical', label: 'Washes / topical only' }, { value: 'tetracycline', label: 'Doxycycline / tetracycline' },
        { value: 'clinda_rif', label: 'Clindamycin + rifampicin' }, { value: 'biologic', label: 'Biologic' }, { value: 'other', label: 'Other (specialist)' },
      ],
    },
    { id: f('weeks_on_step'), label: 'Weeks on the current step', kind: 'number', min: 0, max: 520, important: true },
    { id: f('adherence'), label: 'Taking it as prescribed', kind: 'select', options: [{ value: 'good', label: 'Yes' }, { value: 'partial', label: 'Partly' }, { value: 'poor', label: 'Poorly / stopped' }] },
    { id: f('side_effects'), label: 'Side effects', kind: 'select', options: [{ value: 'none', label: 'None' }, { value: 'mild', label: 'Mild, continuing' }, { value: 'stopped', label: 'Had to stop a medicine' }] },
    { id: f('flares_since'), label: 'Flares since the last visit', kind: 'number', min: 0, max: 50 },
  ],
};

// ── Answers → the owner's engine ────────────────────────────────────────────

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
const hurleyOf = (v: unknown): Hurley | null => (v === '1' ? 1 : v === '2' ? 2 : v === '3' ? 3 : null);

export function hsRegions(ctx: Pick<PlanContext, 'answers'>): HsRegionInput[] {
  const a = ctx.answers;
  const ticked = new Set(list(a[f('regions')]));
  return HS_REGIONS.filter(r => ticked.has(r.id)).map(r => ({
    region: r.id,
    nodules: numOf(a, hsRegionField(r.id, 'nod')),
    abscesses: numOf(a, hsRegionField(r.id, 'abs')),
    drainingTunnels: numOf(a, hsRegionField(r.id, 'dt')),
    hurley: hurleyOf(a[hsRegionField(r.id, 'hurley')]),
  }));
}

export function hsInputFromReview(ctx: PlanContext): HsInput {
  const a = ctx.answers;
  const i = readConditionInputs(ctx, ID);
  const findings = [...chosen(a, f('findings')), ...chosen(a, f('symptoms'))] as HsFinding[];
  const preg = a['core.pregnancy'];
  const immune = chosen(a, 'core.immune');
  const tb = a[f('tb')];
  const temp = i.tempC;
  return {
    regions: hsRegions(ctx),
    overallHurley: null,
    painNrs: numOf(a, f('pain')),
    dlqi: numOf(a, f('dlqi')),
    phq2: numOf(a, f('phq2')),
    phq9: numOf(a, f('phq9')),
    suicidalThoughts: isOneOf(a, f('phq9_item9'), 'above_0') ? 'yes' : isOneOf(a, f('phq9_item9'), '0') ? 'no' : null,
    flares3m: numOf(a, f('flares_3m')),
    chronic: !answered(a, f('duration')) ? null : isOneOf(a, f('duration'), 'under_6m') ? 'no' : 'yes',
    acuteFlareNow: isOneOf(a, f('flare_now'), 'yes'),
    failed: chosen(a, f('failed')) as HsFailedCourse[],
    findings,
    drugReactions: chosen(a, f('reactions')) as HsDrugReaction[],
    currentDrugs: chosen(a, f('current')) as HsCurrentDrug[],
    tb: typeof tb === 'string' && tb ? tb as HsInput['tb'] : null,
    g6pd: isOneOf(a, f('g6pd'), 'normal') ? 'normal' : isOneOf(a, f('g6pd'), 'deficient') ? 'deficient' : null,
    hepB: isOneOf(a, f('hbv'), 'negative') ? 'negative' : isOneOf(a, f('hbv'), 'positive') ? 'positive' : null,
    ibd: isOneOf(a, f('ibd'), 'yes'),
    planningPregnancy: isOneOf(a, f('planning_pregnancy'), 'yes'),
    unavailable: chosen(a, f('unavailable')),
    patient: {
      ageYears: i.ageYears, sex: i.sex, weightKg: i.weightKg, heightCm: i.heightCm,
      pregnant: preg === 'pregnant' ? 'yes' : preg === 'possible' ? 'possible' : preg === 'not_pregnant' || preg === 'not_applicable' ? 'no' : 'unknown',
      breastfeeding: false,
      smoker: isOneOf(a, 'core.smoking', 'current', 'vaping'),
      diabetes: isOneOf(a, 'core.diabetes', 'diet', 'oral', 'insulin'),
      hivPositive: immune.includes('hiv'),
      penicillinAllergy: i.allergy === 'penicillin_mild' || i.allergy === 'betalactam_severe' || i.recordPenicillinAllergy,
      nsaidAllergy: false,
      ckd: i.kidney === 'ckd_3' || i.kidney === 'ckd_4_5' || i.kidney === 'dialysis',
      liverDisease: i.liverDisease,
      sickleCell: false,
      egfr: null,
      hb: numOf(a, 'core.hb'),
      vitals: temp != null ? { temperature: temp, pulse: null, sbp: null, rr: null, confused: false } : null,
    },
  };
}

// ── Engine lines → plan lines ───────────────────────────────────────────────

const ROLE: Record<string, string> = { first: 'first line', second: 'second line', third: 'third line', bridge: 'bridge', adjunct: 'adjunct', core: 'core bundle', flare: 'acute flare', option: 'option' };
const ANTIBIOTIC_DRUGS = new Set(['clinda_topical', 'doxycycline', 'lymecycline', 'minocycline', 'clinda_rif', 'amox_clav', 'clinda_cellulitis', 'rif_moxi_metro', 'ertapenem']);
const why = (t?: string) => `${t ? `${t} — ` : ''}${HS_PROTOCOL_LABEL} (owner)`;
const pri = (u?: string): 'urgent' | undefined => (u === 'urgent' ? 'urgent' : undefined);

/** The plan lines for the engine's output (doses verbatim from hsProtocol.ts). */
export function hsLinesToPlan(lines: HsLine[]): PlanContribution {
  const out: Required<Pick<PlanContribution, 'cautions' | 'counselling'>> & { problem: NonNullable<PlanContribution['problem']>; infection: RuleLine[] } = {
    problem: { goals: [], investigations: [], treatment: [], monitoring: [], referrals: [] }, cautions: [], counselling: [], infection: [],
  };
  for (const l of lines) {
    if (l.kind === 'medication') {
      const m = l.med;
      const text = `${m.drug} ${m.dose} ${m.route} ${m.frequency}${m.duration ? `, ${m.duration}` : ''}`.replace(/\s+/g, ' ').trim();
      if (l.withheld) { out.cautions.push(`Not for this patient: ${m.drug} — ${l.withheld}`); continue; }
      const pre = l.preStart.length ? ` Before starting: ${l.preStart.join('; ')}.` : '';
      const mon = l.monitoring.length ? ` Monitor: ${l.monitoring.join('; ')}.` : '';
      const cautions = m.cautions.length ? ` Cautions: ${m.cautions.join('; ')}.` : '';
      const line = L(l.role === 'option' ? `Option: ${text}` : text, why(`${l.why} (${ROLE[l.role]}).${pre}${mon}${cautions}`));
      if (ANTIBIOTIC_DRUGS.has(l.drug) && l.role !== 'option') out.infection.push(line);
      else out.problem.treatment!.push(line);
      continue;
    }
    if (l.withheld) { out.cautions.push(`${l.text} — not for this patient: ${l.withheld}`); continue; }
    const line = L(l.text, why(l.why), pri(l.urgency));
    switch (l.kind) {
      case 'problem': out.problem.goals!.push(line); break;
      case 'procedure': out.problem.treatment!.push(line); break;
      case 'investigation': out.problem.investigations!.push(line); break;
      case 'monitoring': out.problem.monitoring!.push(line); break;
      case 'referral': out.problem.referrals!.push(line); break;
      case 'follow_up': out.problem.monitoring!.push(L(`Follow-up: ${l.text}`, why(l.why))); break;
      case 'counselling': out.counselling.push(P('Hidradenitis', l.text, HS_PROTOCOL_LABEL)); break;
    }
  }
  return {
    problem: out.problem,
    ...(out.infection.length ? { general: [G('Antibiotic prophylaxis and infection', ...out.infection)] } : {}),
    ...(out.cautions.length ? { cautions: out.cautions } : {}),
    ...(out.counselling.length ? { counselling: out.counselling } : {}),
  };
}

const plan: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const p = hsPlan(hsInputFromReview(ctx));
  const base = hsLinesToPlan(p.lines);
  const extra: RuleLine[] = [];
  if (p.missing.length) extra.push(L(`${p.provisional ? 'PROVISIONAL plan — ' : ''}not yet documented: ${p.missing.join('; ')}`, why('The plan depends on these'), p.provisional ? 'urgent' : undefined));
  if (p.gaps.length) extra.push(L(`Not available / not affordable: ${p.gaps.map(g => `${g.ideal} → ${g.alternative}`).join('; ')}`, why('Resource gaps')));
  if (p.nextStepIfNoResponse) extra.push(L(`If no response: ${p.nextStepIfNoResponse}`, why()));
  return { ...base, problem: { ...base.problem, monitoring: [...(base.problem?.monitoring ?? []), ...extra] } };
};

/** Counts as the follow-up engine reads them. */
function visitCounts(answers: PlanContext['answers']): HsVisitCounts {
  const s = hsScores({ regions: hsRegions({ answers }), failed: [], dlqi: numOf(answers, f('dlqi')) });
  return { nodules: s.nodules, abscesses: s.abscesses, drainingTunnels: s.drainingTunnels, hurley: s.hurley, pain: numOf(answers, f('pain')), dlqi: numOf(answers, f('dlqi')) };
}

/** Follow-up: the response against the first HS review (baseline) and the last one (hsReview). */
const response: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const mine = ctx.prior.filter(p => p.moduleId === ID);
  if (!mine.length) return { problem: { monitoring: [L('No earlier HS review to compare with: today\'s counts become the baseline', why())] } };
  const baseline = visitCounts(mine[mine.length - 1].answers);
  const previous = visitCounts(mine[0].answers);
  const a = ctx.answers;
  const r = hsReview({
    baseline, previous,
    current: { ...visitCounts(a), phq2: numOf(a, f('phq2')), flaresSinceLast: numOf(a, f('flares_since')) },
    step: (a[f('step')] as HsStep) ?? null,
    weeksOnStep: numOf(a, f('weeks_on_step')),
    adherence: (a[f('adherence')] as 'good' | 'partial' | 'poor') ?? null,
    sideEffects: (a[f('side_effects')] as 'none' | 'mild' | 'stopped') ?? null,
  });
  return { problem: {
    monitoring: [L(`Response: ${r.response ? r.response.replace(/_/g, ' ') : 'not yet assessable'}. ${r.reasoning}`, why(`AN ${r.an ?? '—'} (baseline ${r.baselineAn ?? '—'}), IHS4 ${r.ihs4 ?? '—'} (baseline ${r.baselineIhs4 ?? '—'}), HiSCR50 ${r.hiscr50.replace(/_/g, ' ')}`))],
    treatment: [L(r.action, why('Next step'))],
  } };
};

export const hsScore: ScoreRule = ({ phase, answers }) => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  const regions = hsRegions({ answers });
  if (!regions.length) return null;
  const s = hsScores({ regions, failed: chosen(answers, f('failed')) as HsFailedCourse[], dlqi: numOf(answers, f('dlqi')) });
  return {
    id: f('ihs4'), name: 'IHS4 and Hurley (HS)', abbreviation: 'IHS4', total: s.ihs4,
    band: s.ihs4Band ? {
      label: `IHS4 ${s.ihs4} — ${s.ihs4Band}${s.hurley ? `; worst Hurley ${HURLEY_ROMAN[s.hurley]}` : ''}`,
      level: s.ihs4Band === 'severe' ? 'high' : s.ihs4Band === 'moderate' ? 'moderate' : 'low',
      interpretation: `AN count ${s.an ?? '—'}; plan category ${s.category ?? '—'}${s.categoryBecause.length ? ` (${s.categoryBecause.join('; ')})` : ''}`,
    } : null,
    incomplete: s.countsComplete ? [] : ['Counts for every area ticked'],
    source: HS_PROTOCOL_SOURCE,
  };
};

// ── Must not miss ───────────────────────────────────────────────────

export const HS_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'crohns', diagnosis: 'Perianal Crohn\'s disease', ask: 'bowel symptoms (diarrhoea, blood, weight loss) or a perianal fistula?',
    ifSuspected: 'Faecal calprotectin, colonoscopy and a gastroenterology / colorectal review within 2 weeks; no HS surgery near the anus until it is settled' },
  { id: 'scc', diagnosis: 'Squamous cell carcinoma in long-standing HS (Marjolin)', ask: 'a non-healing ulcer, a growth or bleeding in old tracts (especially buttock or perianal)?',
    ifSuspected: 'Biopsy within 2 weeks (several sites); then the skin tumour pathway' },
  { id: 'infection', diagnosis: 'Cutaneous TB, actinomycosis or lymphogranuloma venereum', ask: 'sinuses with yellow granules, TB contact or symptoms, or lesions outside the usual HS areas?',
    ifSuspected: 'Biopsy for histology and TB culture (GeneXpert), chest X-ray; treat the infection before any HS immunosuppression' },
  { id: 'nsti', diagnosis: 'Necrotising infection or Fournier\'s gangrene', ask: 'pain out of proportion, spreading perineal swelling, necrosis or crepitus?',
    ifSuspected: 'Surgical emergency: open the Fournier\'s gangrene review (or the necrotising infection review) now' },
];

// ── The module ──────────────────────────────────────────────────────────────

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' ? { counselling: [
  P('What HS is', 'HS is a long-term skin condition, not an infection you caught and not caused by poor hygiene. Treatment controls it; flares can happen.', HS_PROTOCOL_LABEL),
  P('What helps', 'Stop smoking, lose weight if overweight, wear loose clothes, and use the wash every day.', HS_PROTOCOL_LABEL),
] } : null);

const base: ProcedureModule = {
  id: ID,
  name: 'Hidradenitis suppurativa review',
  summary: 'Hidradenitis suppurativa: per-area counts, IHS4 and Hurley, red flags, and the treatment ladder from the practice HS protocol — with the full treatment plan built as you go.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Hidradenitis suppurativa',
  basis: [HS_PROTOCOL_SOURCE, 'ICD-10-CM (CDC / NCHS) diagnosis codes'],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [AREAS, STATE, SAFETY, MOOD],
    follow_up: [AREAS, STATE, RESPONSE, SAFETY, MOOD],
  },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('regions'), f('duration'), f('failed'), f('tb'), f('g6pd'), f('hbv'), f('ibd'), f('current'), f('unavailable')],
  scores: [hsScore],
  planRules: [plan, response, counselling],
  therapeuticAntibiotics: c => (chosen(c.answers, f('findings')).includes('cellulitis') ? 'HS flare with cellulitis' : null),
  followUp: {
    wound_review: [{ when: '2 weeks (flare) or 12 weeks (new course)', purpose: 'Counts, IHS4 and response; step up or down (HS protocol)' }],
    follow_up: [{ when: '12 weeks', schedule: { kind: 'once', startDay: 84, from: 'operation' }, purpose: 'HiSCR / IHS4-55 response on the course; adherence and side effects (then as the response sets)' }],
  },
  handoffs: [
    { label: 'Fournier\'s gangrene review', moduleId: 'fournier_gangrene_review', phases: ['wound_review', 'follow_up'], when: 'Spreading perineal infection or necrosis' },
    { label: 'Skin cancer review', moduleId: 'skin_tumour_excision', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'A non-healing ulcer or growth in old tracts (biopsy)' },
  ],
};

export const hidradenitisReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Hidradenitis suppurativa',
  phases: ['wound_review', 'follow_up'],
  diagnoses: () => [{ problem: 'Hidradenitis suppurativa', code: 'L73.2', primary: true, why: 'Recurrent painful nodules, abscesses or tunnels in flexural areas' }],
  largeOrDeepWound: ctx => hsRegions(ctx).some(r => r.hurley === 3),
  heavyExudate: ctx => hsRegions(ctx).some(r => (r.drainingTunnels ?? 0) > 0),
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('regions'), f('duration'), f('flare_now'), f('findings'), f('failed'), f('tb'), f('care_setting'), f('antibiotic_allergy')],
    follow_up: [f('regions'), f('step'), f('weeks_on_step'), f('findings'), f('care_setting')],
  },
  mustNotMiss: { wound_review: HS_MUST_NOT_MISS, follow_up: HS_MUST_NOT_MISS.filter(m => m.id !== 'infection') },
  wholePatient: true,
});
