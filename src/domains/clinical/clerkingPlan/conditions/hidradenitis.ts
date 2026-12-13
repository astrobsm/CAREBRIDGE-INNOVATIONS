/**
 * Hidradenitis suppurativa: the clerking template driven by the owner's HS
 * care-planning protocol v1.0 (derm-rheum/hs). The examination records
 * nodule, abscess and draining-tunnel counts and the Hurley stage PER AREA,
 * so IHS4, the AN count and the plan category are worked out, never guessed;
 * the history records what the protocol checks before each medicine (TB,
 * G6PD, hepatitis B, pregnancy plans, current drugs) and what is not
 * available or affordable for this patient.
 *
 * The plan lines are the engine's output (hsPlan): red flags first, then the
 * stage ladder. Medicines that are wrong for this patient are shown withheld
 * with the reason; alternatives are written as options, never added as active
 * medicines (rules lines are in the plan unless rejected).
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counsel, CX, followUp, FU, fuAsk, fuCheck, fuMeasure, fuScore, inv, med, monitor, multi, numQ, P, problem, proc, refer, sel } from './kit';
import {
  hsPlan, type HsCurrentDrug, type HsDrugReaction, type HsFailedCourse, type HsFinding, type HsInput, type HsLine, type HsRegionInput, type Hurley,
} from '../../../derm-rheum/hs/hsEngine';
import { HS_HURLEY_OPTIONS, HS_PROTOCOL_LABEL, HS_PROTOCOL_SOURCE, HS_REGIONS, HS_UNAVAILABLE_OPTIONS } from '../../../derm-rheum/hs/hsProtocol';

const L = P.conditions.hidradenitis;
const PL = L.plan as Record<string, string>;

// ── Questions ──────────────────────────────────────────────────────────────

const FAILED_OPTS = ['Topical clindamycin (12 weeks)', 'Doxycycline / other tetracycline (12 weeks)', 'Clindamycin + rifampicin (10–12 weeks)', 'Biologic (12–16 weeks)', 'None'];
const REACTION_OPTS = ['Anaphylaxis', 'Stevens–Johnson / TEN', 'Jaundice on rifampicin', 'Severe or bloody diarrhoea on clindamycin', 'None'];
const CURRENT_OPTS = ['Doxycycline / tetracycline', 'Spironolactone', 'Acitretin', 'Rifampicin', 'Clindamycin', 'Biologic', 'Antiretrovirals (ART)', 'Hormonal contraception', 'Warfarin', 'None'];
const SYMPTOM_OPTS = ['Chronic diarrhoea, abdominal pain or blood in the stool', 'Joint pain or back stiffness', 'Burning / shooting (neuropathic) pain', 'Flares before periods', 'Irregular periods, excess hair, acne or dark velvety skin (PCOS features)', 'None'];
const TB_OPTS = ['No TB (screened)', 'Past TB, treated', 'Latent TB', 'Active TB', 'Not known'];
const FINDING_OPTS = [
  'Cellulitis around the lesions',
  'Hypergranulation tissue',
  'A single fluctuant, very painful abscess',
  'Non-healing ulcer for over 3 months',
  'Rapidly growing, exophytic or bleeding lesion',
  'Necrosis, crepitus, bullae, numb skin or pain out of proportion',
  'Perineal / genital spreading swelling with systemic illness',
  'Fistula to urethra, rectum or bladder',
  'Genital or limb lymphoedema',
  'Oedema or proteinuria',
  'None',
];
const FINDING_RED = FINDING_OPTS.slice(3, 10);
const FINDING_IDS: Record<string, HsFinding> = {
  [FINDING_OPTS[0]]: 'cellulitis', [FINDING_OPTS[1]]: 'hypergranulation', [FINDING_OPTS[2]]: 'fluctuant_abscess', [FINDING_OPTS[3]]: 'nonhealing_ulcer',
  [FINDING_OPTS[4]]: 'rapid_growth', [FINDING_OPTS[5]]: 'nsti_signs', [FINDING_OPTS[6]]: 'perineal_spreading', [FINDING_OPTS[7]]: 'fistula',
  [FINDING_OPTS[8]]: 'lymphoedema', [FINDING_OPTS[9]]: 'oedema_proteinuria',
};
const SYMPTOM_IDS: Record<string, HsFinding> = {
  [SYMPTOM_OPTS[0]]: 'bowel_symptoms', [SYMPTOM_OPTS[1]]: 'joint_symptoms', [SYMPTOM_OPTS[2]]: 'neuropathic_pain', [SYMPTOM_OPTS[3]]: 'premenstrual_flares', [SYMPTOM_OPTS[4]]: 'pcos_features',
};
const REGION_LABELS = HS_REGIONS.map(r => r.label);
const PHQ9_ITEM9 = ['0 (not at all)', 'Above 0 (any thoughts of being better off dead or of self-harm)'];

/** Per-area count and stage fields, shown once the area is ticked. */
export const hsRegionQ = (id: string, field: 'nod' | 'abs' | 'dt' | 'hurley') => `hs_r_${id}_${field}`;
const regionQuestions = HS_REGIONS.flatMap(r => {
  const showIf = { q: 'hs_ex_regions', in: [r.label] };
  return [
    numQ(hsRegionQ(r.id, 'nod'), `${r.label}: inflammatory nodules`, 'count', { showIf }),
    numQ(hsRegionQ(r.id, 'abs'), `${r.label}: abscesses`, 'count', { showIf }),
    numQ(hsRegionQ(r.id, 'dt'), `${r.label}: draining tunnels`, 'count', { showIf }),
    sel(hsRegionQ(r.id, 'hurley'), `${r.label}: Hurley stage`, [...HS_HURLEY_OPTIONS], { showIf }),
  ];
});

// ── Answers → engine input ─────────────────────────────────────────────────

const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)]);
const hurleyOf = (v: unknown): Hurley | null => {
  const s = String(v ?? '');
  if (/^III\b|Hurley III/.test(s)) return 3;
  if (/^II\b|Hurley II/.test(s)) return 2;
  if (/^I\b|Hurley I/.test(s)) return 1;
  return null;
};
/** Legacy single Hurley answer (clerkings before the per-area examination). */
const LEGACY_HURLEY = 'hs_ex_hurley';

export function hsInputFrom(c: ConditionContext): HsInput {
  const f = c.facts;
  const ticked = new Set(list(c.a('hs_ex_regions')));
  const regions: HsRegionInput[] = HS_REGIONS.filter(r => ticked.has(r.label)).map(r => ({
    region: r.id,
    nodules: c.num(hsRegionQ(r.id, 'nod')),
    abscesses: c.num(hsRegionQ(r.id, 'abs')),
    drainingTunnels: c.num(hsRegionQ(r.id, 'dt')),
    hurley: hurleyOf(c.a(hsRegionQ(r.id, 'hurley'))),
  }));
  const findings: HsFinding[] = [
    ...list(c.a('hs_ex_findings')).map(x => FINDING_IDS[x]).filter(Boolean),
    ...list(c.a('hs_symptoms')).map(x => SYMPTOM_IDS[x]).filter(Boolean),
  ];
  if (c.is('hs_ex_chronic', 'Yes') && !findings.includes('nonhealing_ulcer')) findings.push('nonhealing_ulcer');
  const failedMap: Record<string, HsFailedCourse> = { [FAILED_OPTS[0]]: 'topical', [FAILED_OPTS[1]]: 'tetracycline', [FAILED_OPTS[2]]: 'clinda_rif', [FAILED_OPTS[3]]: 'biologic' };
  const reactionMap: Record<string, HsDrugReaction> = { [REACTION_OPTS[0]]: 'anaphylaxis', [REACTION_OPTS[1]]: 'sjs_ten', [REACTION_OPTS[2]]: 'jaundice_rifampicin', [REACTION_OPTS[3]]: 'bloody_diarrhoea_clindamycin' };
  const currentMap: Record<string, HsCurrentDrug> = {
    [CURRENT_OPTS[0]]: 'tetracycline', [CURRENT_OPTS[1]]: 'spironolactone', [CURRENT_OPTS[2]]: 'acitretin', [CURRENT_OPTS[3]]: 'rifampicin', [CURRENT_OPTS[4]]: 'clindamycin',
    [CURRENT_OPTS[5]]: 'biologic', [CURRENT_OPTS[6]]: 'art', [CURRENT_OPTS[7]]: 'hormonal_contraception', [CURRENT_OPTS[8]]: 'warfarin',
  };
  const tbAns = c.a('hs_tb');
  const tb: HsInput['tb'] = tbAns == null || tbAns === '' ? null
    : c.is('hs_tb', TB_OPTS[0]) ? 'none' : c.is('hs_tb', TB_OPTS[1]) ? 'past_treated' : c.is('hs_tb', TB_OPTS[2]) ? 'latent' : c.is('hs_tb', TB_OPTS[3]) ? 'active' : 'unknown';
  const v = f.vitals;
  const pregnant: HsInput['patient']['pregnant'] = f.pregnancy === 'confirmed' ? 'yes' : f.pregnancy === 'possible' ? 'possible' : f.pregnancy === 'unknown' ? 'unknown' : 'no';
  const dur = c.a('hs_duration');
  return {
    regions,
    overallHurley: hurleyOf(c.a(LEGACY_HURLEY)),
    painNrs: c.num('hs_pain'),
    dlqi: c.num('hs_dlqi'),
    phq2: c.num('hs_phq2'),
    phq9: c.num('hs_phq9'),
    suicidalThoughts: c.is('hs_phq9_item9', PHQ9_ITEM9[1]) ? 'yes' : c.is('hs_phq9_item9', PHQ9_ITEM9[0]) ? 'no' : null,
    flares3m: c.num('hs_flares_3m'),
    chronic: dur == null || dur === '' ? null : c.is('hs_duration', 'Under 6 months') ? 'no' : 'yes',
    acuteFlareNow: c.is('hs_flare_now', 'Yes'),
    failed: list(c.a('hs_failed')).map(x => failedMap[x]).filter(Boolean),
    findings,
    drugReactions: list(c.a('hs_reactions')).map(x => reactionMap[x]).filter(Boolean),
    currentDrugs: list(c.a('hs_current')).map(x => currentMap[x]).filter(Boolean),
    tb,
    g6pd: c.is('hs_g6pd', 'Deficient') || /deficien/i.test(String(f.qualitative.g6pd ?? '')) ? 'deficient' : c.is('hs_g6pd', 'Normal') || /normal/i.test(String(f.qualitative.g6pd ?? '')) ? 'normal' : null,
    hepB: c.is('hs_hbv', 'Positive') ? 'positive' : c.is('hs_hbv', 'Negative') ? 'negative' : null,
    ibd: c.is('hs_ibd', 'Yes'),
    planningPregnancy: c.is('hs_planning_pregnancy', 'Yes'),
    unavailable: list(c.a('hs_unavailable')).filter(x => x !== 'All available'),
    patient: {
      ageYears: f.ageYears, sex: f.sex, weightKg: f.weightKg, heightCm: f.heightCm, pregnant, breastfeeding: f.breastfeeding,
      smoker: f.smoker, diabetes: f.diabetes, hivPositive: f.hiv, penicillinAllergy: f.penicillinAllergy, nsaidAllergy: f.nsaidAllergy,
      ckd: f.ckd, liverDisease: f.liverDisease, sickleCell: f.sickleCell, egfr: f.labs.egfr ?? null, hb: f.labs.hb ?? null,
      vitals: v ? { temperature: v.temperature, pulse: v.pulse, sbp: v.sbp, rr: v.rr, confused: !!v.consciousness && v.consciousness !== 'Alert' } : null,
    },
  };
}

// ── Engine lines → plan lines ──────────────────────────────────────────────

const ROLE_LABEL: Record<string, string> = { first: 'first line', second: 'second line', third: 'third line', bridge: 'bridge', adjunct: 'adjunct', core: 'core bundle', flare: 'acute flare', option: 'option' };
const ACTIVE_MED_PATIENT = new Set(['clinda_topical', 'doxycycline', 'lymecycline', 'minocycline', 'clinda_rif', 'adalimumab']);

export function hsTemplateLines(l: HsLine): TemplateLine {
  if (l.kind === 'medication') {
    const before = l.preStart.length ? ` Before starting: ${l.preStart.join('; ')}.` : '';
    const mon = l.monitoring.length ? ` Monitor: ${l.monitoring.join('; ')}.` : '';
    const why = `${l.why} (${ROLE_LABEL[l.role]}).${before}${mon}`;
    if (l.role === 'option') {
      const m = l.med;
      const dose = `${m.drug} ${m.dose} ${m.route} ${m.frequency}${m.duration ? `, ${m.duration}` : ''}${m.weightBasis ? ` (${m.weightBasis})` : ''}`.replace(/\s+/g, ' ').trim();
      return proc(`hs_opt_${l.id}`, `Option: ${dose}${l.withheld ? ` — not for this patient: ${l.withheld}` : ''}`, `${why} Cautions: ${m.cautions.join('; ')}`, { patient: undefined });
    }
    return med(`hs_${l.id}`, l.med, { why, withheld: l.withheld, patient: !l.withheld && ACTIVE_MED_PATIENT.has(l.drug) ? L.options.medicines : undefined });
  }
  const patient = l.patientKey ? PL[l.patientKey] : undefined;
  const o = { why: l.why, urgency: l.urgency, withheld: l.withheld };
  switch (l.kind) {
    case 'problem': return problem(l.id, l.text, { ...o, patient: L.name });
    case 'procedure': return proc(`hs_${l.id}`, l.text, l.why ?? HS_PROTOCOL_LABEL, { ...o, patient: l.withheld ? undefined : patient });
    case 'counselling': return counsel(`hs_${l.id}`, l.text, { ...o, patient });
    case 'investigation': return inv(`hs_${l.id}`, l.text, l.why ?? HS_PROTOCOL_LABEL, { ...o, testId: l.testId ?? 'fbc' });
    case 'monitoring': return monitor(`hs_${l.id}`, l.text, o);
    case 'referral': return refer(`hs_${l.id}`, l.text, l.why ?? HS_PROTOCOL_LABEL, o);
    case 'follow_up': {
      const [when, ...rest] = l.text.split(': ');
      return followUp(`hs_${l.id}`, when, rest.join(': '), l.days, { patient });
    }
  }
}

export function hidradenitisPlan(c: ConditionContext): TemplateLine[] {
  const plan = hsPlan(hsInputFrom(c));
  const out = plan.lines.map(hsTemplateLines);
  if (plan.missing.length) {
    out.splice(1, 0, monitor('hs_missing', `${plan.provisional ? 'PROVISIONAL plan — ' : ''}not yet documented: ${plan.missing.join('; ')}`, { urgency: plan.provisional ? 'soon' : undefined }));
  }
  if (plan.gaps.length) out.push(monitor('hs_gaps', `Not available / not affordable: ${plan.gaps.map(g => `${g.ideal} → ${g.alternative}`).join('; ')}`));
  if (plan.nextStepIfNoResponse) out.push(monitor('hs_next', `If no response: ${plan.nextStepIfNoResponse}`));
  return out.map(l => ({ ...l, sourceLabel: HS_PROTOCOL_LABEL }));
}

// ── The template ───────────────────────────────────────────────────────────

export const HIDRADENITIS: ConditionTemplate = {
  id: 'hidradenitis', label: 'Hidradenitis suppurativa', group: 'Skin and soft tissue', prefix: 'hs_',
  synonyms: ['hidradenitis suppurativa', 'hidradenitis', 'acne inversa', 'HS', 'recurrent armpit boils', 'groin boils'],
  complaintIds: [], suggestFor: ['lump', 'sinus_fistula'],
  history: {
    id: 'cond_hidradenitis', title: 'Hidradenitis history',
    questions: [
      multi('hs_sites', 'Areas affected', ['Armpits', 'Groin', 'Buttocks / perianal', 'Under the breasts', 'Neck / nape', 'Other']),
      sel('hs_duration', 'Recurrent for', ['Under 6 months', '6 months–2 years', 'Over 2 years']),
      sel('hs_flares', 'Flares', ['Under 2 a year', '2–6 a year', 'Constant']),
      numQ('hs_flares_3m', 'Flares in the past 3 months (new or worse painful lesion lasting 3 days or more)', 'count'),
      sel('hs_flare_now', 'Here with an acute flare now', ['Yes', 'No']),
      multi('hs_previous', 'Treatment so far', ['None', 'Incision and drainage', 'Antibiotic courses', 'Deroofing', 'Excision', 'Biologic']),
      multi('hs_failed', 'Courses that did NOT work (full length, taken well)', FAILED_OPTS),
      multi('hs_reactions', 'Severe reactions to HS medicines', REACTION_OPTS, { redFlags: REACTION_OPTS.slice(0, 4) }),
      multi('hs_current', 'Taking now', CURRENT_OPTS),
      numQ('hs_pain', 'Worst skin pain in the past 24 h (0–10)', '/10'),
      numQ('hs_dlqi', 'DLQI (0–30)', '/30'),
      numQ('hs_phq2', 'PHQ-2 (0–6)', '/6'),
      numQ('hs_phq9', 'PHQ-9 (0–27)', '/27', { showIf: { q: 'hs_phq2', gte: 3 } }),
      sel('hs_phq9_item9', 'PHQ-9 item 9 (thoughts of being better off dead or of self-harm)', PHQ9_ITEM9, { showIf: { q: 'hs_phq2', gte: 3 }, redFlags: [PHQ9_ITEM9[1]] }),
      multi('hs_symptoms', 'Also ask about', SYMPTOM_OPTS),
      sel('hs_ibd', 'Inflammatory bowel disease', ['Yes', 'No', 'Unknown']),
      sel('hs_tb', 'TB status (before rifampicin or a biologic)', TB_OPTS, { redFlags: ['Active TB'] }),
      sel('hs_g6pd', 'G6PD', ['Normal', 'Deficient', 'Not tested']),
      sel('hs_hbv', 'Hepatitis B (HBsAg)', ['Negative', 'Positive', 'Not tested']),
      sel('hs_planning_pregnancy', 'Planning a pregnancy (women)', ['Yes', 'No', 'Not applicable']),
      multi('hs_unavailable', 'Not available or not affordable for this patient', [...HS_UNAVAILABLE_OPTIONS, 'All available'], { hint: 'Only what is available is recommended; anything ticked is recorded as a resource gap with the alternative used.' }),
    ],
  },
  exam: {
    id: 'cond_hidradenitis_exam', title: 'Hidradenitis examination',
    questions: [
      multi('hs_ex_regions', 'Areas involved (count each area; staging needs the counts, never a photo alone)', REGION_LABELS),
      ...regionQuestions,
      multi('hs_ex_findings', 'Also present', FINDING_OPTS, { redFlags: FINDING_RED }),
    ],
  },
  classification: { name: 'Hurley staging (I–III) per area, IHS4 (nodules × 1 + abscesses × 2 + draining tunnels × 4)', source: 'Hurley HJ 1989, in Roenigk RK, Roenigk HH, eds. Dermatologic Surgery; IHS4 (International HS Severity Score System); HS care-planning protocol v1.0.' },
  sources: [
    HS_PROTOCOL_SOURCE,
    'Zouboulis CC et al. J Eur Acad Dermatol Venereol. 2015;29(4):619-644.',
    'Alikhan A et al. J Am Acad Dermatol. 2019;81(1):76-90 and 91-101.',
  ],
  anticipatedComplications: [
    comp('hs_flare', 'Flare / acute abscess', 'routine', 'any time', ['Painful new nodules or abscesses'], 'Intralesional triamcinolone for 1–3 nodules; relief-only drainage of a single fluctuant abscess (plan deroofing); review in 1–2 weeks; 2 or more flares in 3 months: step up'),
    comp('hs_recurrence', 'Recurrence after surgery', 'routine', 'months', ['New tracts at or beyond the excision margin'], 'Medical treatment; wider excision; weight and smoking support'),
    comp('hs_scc', 'Squamous cell carcinoma in long-standing perineal / gluteal disease', 'urgent', 'years', ['Non-healing ulcer, new growth or bleeding in chronic tracts'], 'Biopsy within 2 weeks; Skin / soft-tissue malignancy template'),
    comp('hs_drug_toxicity', 'HS medicine toxicity', 'emergency', 'on treatment', ['Jaundice or dark urine on rifampicin', 'Severe or bloody diarrhoea on clindamycin', 'Rash with blistering or mouth sores', 'Fever, cough or night sweats on a biologic'], 'Stop the drug; same-day assessment (ALT, stool C. difficile, TB work-up as indicated)'),
    comp('hs_teratogen', 'Pregnancy on a teratogen', 'urgent', 'on treatment', ['Pregnant while taking doxycycline / tetracycline, spironolactone or acitretin'], 'Stop the drug and counsel; obstetric review'),
    comp('hs_low_mood', 'Low mood / thoughts of self-harm', 'emergency', 'any time', ['PHQ-9 item 9 above 0, or thoughts of self-harm disclosed'], 'Same-day mental health safety assessment'),
    comp('immunosuppression_harm', 'Adverse effects of steroids / immunosuppressants', 'urgent', 'weeks to months', ['Cough, night sweats, weight loss (TB reactivation on biologics)', 'Fever'], 'Screen for TB and hepatitis before biologics; urgent review if symptoms'),
    CX.nsti,
    CX.sepsis,
    CX.woundInfection,
  ],
  followUp: {
    items: [
      fuMeasure('hs_nodules', 'Inflammatory nodules (all areas)', 'count'),
      fuMeasure('hs_abscesses', 'Abscesses (all areas)', 'count'),
      fuMeasure('hs_draining_tunnels', 'Draining tunnels (all areas)', 'count'),
      { ...fuScore('hs_an_count', 'AN count (abscesses + nodules)'), computed: true },
      { ...fuScore('hs_ihs4', 'IHS4 score'), computed: true },
      fuCheck('hs_hurley', 'Hurley stage (worst area)', ['I', 'II', 'III']),
      FU.pain,
      fuScore('hs_dlqi', 'DLQI (0–30)', '/30'),
      fuScore('hs_phq2', 'PHQ-2 (0–6; PHQ-9 if 3 or more)', '/6'),
      fuMeasure('hs_flare_count', 'Flares since the last visit', 'count'),
      fuCheck('hs_step', 'Current treatment step', ['Washes / topical only', 'Doxycycline / tetracycline', 'Clindamycin + rifampicin', 'Biologic', 'Other (specialist)']),
      fuMeasure('hs_weeks_on_step', 'Weeks on the current step', 'weeks'),
      FU.adherence,
      fuCheck('hs_side_effects', 'Side effects', ['None', 'Mild, continuing', 'Had to stop a medicine']),
      FU.photo,
      FU.weight,
      { ...fuAsk('hs_response', 'Response (worked out)'), computed: true },
    ],
    reviewIntervalDays: 42,
    dischargeCriteria: ['Long-term condition: controlled (all targets met) and managed with dermatology; discharge from the surgical clinic once wounds have healed'],
  },
  hardRules: c => {
    const i = hsInputFrom(c);
    const out = [
      'HS: Hurley stage and IHS4 come from the examination counts, never from a photo alone.',
      'HS: simple incision and drainage is never definitive treatment (relief of a single fluctuant abscess only; plan deroofing at that site).',
    ];
    if (i.tb == null || i.tb === 'unknown' || i.tb === 'active') out.push('HS: no rifampicin and no biologic until active TB is excluded (never rifampicin alone).');
    if (i.g6pd !== 'normal') out.push('HS: no dapsone until G6PD is known to be normal.');
    if (c.facts.pregnancy === 'confirmed' || c.facts.pregnancy === 'possible') out.push('HS in pregnancy: no tetracycline, spironolactone or acitretin.');
    return out;
  },
  plan: hidradenitisPlan,
};

/** For the follow-up review: the area-count totals and stage from the first clerking (the baseline). */
export function hsBaselineFrom(all: Record<string, unknown>): Record<string, number | string> {
  const num = (v: unknown) => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '')); return Number.isFinite(n) ? n : null; };
  const ticked = new Set(list(all.hs_ex_regions));
  const regions = HS_REGIONS.filter(r => ticked.has(r.label));
  const out: Record<string, number | string> = {};
  if (!regions.length) return out;
  const sum = (f: 'nod' | 'abs' | 'dt') => { const xs = regions.map(r => num(all[hsRegionQ(r.id, f)])); return xs.every(x => x != null) ? xs.reduce<number>((a, x) => a + (x as number), 0) : null; };
  const n = sum('nod'), a = sum('abs'), d = sum('dt');
  if (n != null) out.hs_nodules = n;
  if (a != null) out.hs_abscesses = a;
  if (d != null) out.hs_draining_tunnels = d;
  if (n != null && a != null) out.hs_an_count = n + a;
  if (n != null && a != null && d != null) out.hs_ihs4 = n + 2 * a + 4 * d;
  const h = regions.map(r => hurleyOf(all[hsRegionQ(r.id, 'hurley')])).filter((x): x is Hurley => x != null);
  if (h.length) out.hs_hurley = ['', 'I', 'II', 'III'][Math.max(...h)];
  if (num(all.hs_pain) != null && all.pain_score == null) out.pain_score = num(all.hs_pain)!;
  if (num(all.hs_flares_3m) != null) out.hs_flare_count = num(all.hs_flares_3m)!;
  return out;
}

