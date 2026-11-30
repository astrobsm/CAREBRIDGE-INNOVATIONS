/**
 * Staged care pathway templates. Pure data.
 *
 * A problem that is treated in stages (debridement and spacer → antibiotics →
 * reimplantation; tendon repair → protected motion → strengthening; burn
 * excision → grafting → scar management) follows a PATHWAY. Each STAGE has a
 * goal, a typical duration, how often it is reviewed, what is done in it, the
 * investigations that decide it, and the GATES that must be met before moving
 * on. A gate is either checked automatically from the record (CRP / ESR / WBC
 * trends from the investigations, the wound state recorded at follow-up, days
 * in the stage, a culture result, the child's age) or ticked by a doctor.
 *
 * Content is written as a consultant in each sub-specialty would expect, with
 * standard terminology, and cites current guidance next to each template.
 * Numbers that guidance leaves to the surgeon (antibiotic holiday, exact
 * reimplantation markers) are marked optional or "typical", never mandatory.
 */

export type LabKey = 'crp' | 'esr' | 'wbc' | 'hb';

export type AutoCheck =
  /** At least `min` days since the current stage began. */
  | { kind: 'days_in_stage'; min: number }
  /** At least `min` days since the pathway began (the repair / index operation). */
  | { kind: 'days_since_start'; min: number }
  /** Values since the stage began are falling (≥ 2 values, last below first and not rising at the last step). */
  | { kind: 'lab_falling'; analyte: LabKey }
  /** The last `count` values (≥ minGapDays apart) are all below `below` (and above `above`). */
  | { kind: 'lab_normal'; analyte: LabKey; below?: number; above?: number; count: number; minGapDays?: number }
  /** The latest value is below `below`, or the values since the stage began are falling. */
  | { kind: 'lab_normal_or_falling'; analyte: LabKey; below: number }
  /** The wound is healed with no sinus or drainage (follow-up wound state). */
  | { kind: 'wound_healed' }
  /** The latest culture (deep tissue / aspirate / intra-operative) since the stage began is negative. */
  | { kind: 'culture_negative' }
  /** A culture result has been reported since the stage began (organism and sensitivities, or no growth). */
  | { kind: 'culture_reported' }
  /** The child is at least `min` months old. */
  | { kind: 'age_months'; min: number };

export interface Gate {
  id: string;
  label: string;
  auto?: AutoCheck;
  /** Not required to move on (shown, counted separately). */
  optional?: boolean;
  hint?: string;
}

export interface StageInvestigation {
  id: string;
  text: string;
  why: string;
  testId: string;
  analytes?: string[];
}

export interface StageTemplate {
  id: string;
  label: string;
  goal: string;
  /** Typical length in days [min, max]. */
  typicalDays?: [number, number];
  /** Review interval while in this stage (days). */
  reviewEveryDays?: number;
  /** What is done in this stage (proposed in the plan when the stage is next). */
  actions: string[];
  /** Investigations that decide the gates (proposed while the gates are not met). */
  investigations?: StageInvestigation[];
  /** What must be true to move to the next stage. */
  gates: Gate[];
}

export interface SetbackOption { id: string; label: string; toStageId: string }

export interface PathwayTemplate {
  id: string;
  label: string;
  specialty: string;
  summary: string;
  sources: string[];
  stages: StageTemplate[];
  setbacks: SetbackOption[];
}

/**
 * "Normalised" inflammatory markers before reimplantation. There is no
 * validated threshold for reimplantation (ICM 2018: the TREND matters more
 * than the absolute value); the ICM 2018 serum thresholds for chronic PJI
 * (CRP > 10 mg/L, ESR > 30 mm/h) are used as the "normal" line.
 */
export const CRP_NORMAL_BELOW = 10;
export const ESR_NORMAL_BELOW = 30;
export const WBC_RANGE = { above: 4, below: 11 } as const;

const ESR_CRP: StageInvestigation = { id: 'esr_crp', text: 'CRP and ESR (trend)', why: 'Infection control is judged on the trend of CRP and ESR', testId: 'esr_crp', analytes: ['esr', 'crp'] };
const FBC: StageInvestigation = { id: 'fbc', text: 'Full blood count (WBC, Hb, platelets)', why: 'Infection, anaemia, antibiotic marrow toxicity', testId: 'fbc', analytes: ['hb', 'wbc', 'plt'] };
const UE: StageInvestigation = { id: 'ue', text: 'U&E, creatinine and LFT', why: 'Antibiotic toxicity (renal / hepatic) during a prolonged course', testId: 'eucr', analytes: ['creatinine', 'urea', 'na', 'k'] };
const CULTURE: StageInvestigation = { id: 'culture', text: 'Deep tissue / aspirate culture and sensitivities', why: 'Organism and sensitivities direct the antibiotic', testId: 'culture' };
const WOUND_HEALED: Gate = { id: 'wound_healed', label: 'Wound healed — no sinus, drainage or dehiscence', auto: { kind: 'wound_healed' } };

// ── Orthopaedic infection ──────────────────────────────────────────────────

/**
 * Fracture-related infection / periprosthetic joint infection — two-stage.
 * Sources:
 *  - Metsemakers WJ et al. Fracture-related infection: a consensus on
 *    definition from an international expert group. Injury 2018;49:505-510
 *    (confirmatory: fistula / sinus / wound breakdown communicating with the
 *    implant, purulent drainage, the same pathogen in ≥ 2 deep samples,
 *    organisms on histology; suggestive: raised CRP / ESR / WBC, radiology).
 *  - Metsemakers WJ et al. General treatment principles for fracture-related
 *    infection: recommendations from an international expert group. Arch
 *    Orthop Trauma Surg 2020;140:1013-1027 (≥ 5 deep tissue samples with
 *    separate instruments; dead-space management; stability; soft-tissue
 *    cover). Depypere M et al. J Bone Jt Infect 2020;5:39-50 (antimicrobial
 *    therapy: typically 6 weeks after implant removal, 12 weeks if retained).
 *  - Parvizi J et al. The 2018 definition of periprosthetic hip and knee
 *    infection. J Arthroplasty 2018;33:1309-1314 (ICM 2018: major — two
 *    positive cultures of the same organism, a sinus tract communicating with
 *    the joint; minor — serum CRP > 10 mg/L, D-dimer, ESR > 30 mm/h, synovial
 *    WBC, PMN %, leukocyte esterase, alpha-defensin, histology).
 *  - ICM 2018 proceedings (Hip and Knee section): no consensus that an
 *    antibiotic holiday is required before reimplantation; serum markers do
 *    not prove eradication — the decision is clinical.
 *  - Osmon DR et al. IDSA PJI guideline. Clin Infect Dis 2013;56:e1-25 (4–6
 *    weeks of pathogen-directed therapy after resection arthroplasty).
 *  - Li HK et al. (OVIVA) Oral versus intravenous antibiotics for bone and
 *    joint infection. N Engl J Med 2019;380:425-436 (early switch to oral
 *    non-inferior).
 */
const FRI_PJI: PathwayTemplate = {
  id: 'fri_pji_two_stage',
  label: 'Fracture-related / periprosthetic joint infection — two-stage',
  specialty: 'Orthopaedic trauma and arthroplasty',
  summary: 'Debridement, removal of all implants and an antibiotic-loaded spacer → targeted antibiotics → (± antibiotic holiday) infection-control check → definitive reconstruction → surveillance.',
  sources: [
    'Metsemakers WJ et al. FRI consensus definition. Injury 2018;49:505-510',
    'Metsemakers WJ et al. FRI general treatment principles. Arch Orthop Trauma Surg 2020;140:1013-1027',
    'Depypere M et al. FRI antimicrobial therapy. J Bone Jt Infect 2020;5:39-50',
    'Parvizi J et al. ICM 2018 definition of PJI. J Arthroplasty 2018;33:1309-1314',
    'Osmon DR et al. IDSA PJI guideline. Clin Infect Dis 2013;56:e1-25',
    'Li HK et al. OVIVA. N Engl J Med 2019;380:425-436',
  ],
  stages: [
    {
      id: 'debridement_spacer', label: 'Stage 1: debridement, implant removal and antibiotic-loaded spacer',
      goal: 'Radical debridement of infected bone and soft tissue, removal of all implants, ≥ 5 deep tissue samples (separate instruments) for culture and histology, dead-space management with an antibiotic-loaded cement spacer or beads, stability (spacer / external fixation) and soft-tissue closure or cover.',
      typicalDays: [1, 14], reviewEveryDays: 2,
      actions: [
        'Debridement, removal of all implants, ≥ 5 deep tissue samples for culture (and histology), antibiotic-loaded cement spacer / beads; stabilise (articulating or static spacer, external fixator); close or cover the soft tissue (ortho-plastic)',
        'Hold empirical antibiotics until the deep samples are taken (if the patient is stable), then broad-spectrum IV cover per microbiology',
        'Pre-operative package: FBC, U&E, group and crossmatch, CRP / ESR baseline; consent for staged surgery and spacer',
      ],
      investigations: [ESR_CRP, FBC, UE, CULTURE],
      gates: [
        { id: 'samples_sent', label: '≥ 5 deep tissue samples sent for culture (and histology)' },
        { id: 'organism_known', label: 'Culture reported (organism and sensitivities, or culture-negative documented)', auto: { kind: 'culture_reported' } },
        { id: 'wound_closed', label: 'Wound closed or covered — no exposed spacer or bone' },
      ],
    },
    {
      id: 'antibiotics', label: 'Infection control (antibiotics)',
      goal: 'Culture-directed antibiotics (typically 6 weeks after removal of all implants; IV then an oral agent with good bone penetration where appropriate — OVIVA), with CRP / ESR every 1–2 weeks, wound checks and drug-toxicity monitoring.',
      typicalDays: [42, 84], reviewEveryDays: 14,
      actions: [
        'Culture-directed antibiotics for typically 6 weeks (microbiology advice; early oral switch where suitable — OVIVA)',
        'CRP and ESR every 1–2 weeks; FBC, U&E and LFT for toxicity',
        'Protect the spacer: weight-bearing and brace as the spacer allows',
      ],
      investigations: [ESR_CRP, FBC, UE],
      gates: [
        { id: 'abx_course', label: 'Targeted antibiotic course completed (typically 6 weeks)', auto: { kind: 'days_in_stage', min: 42 } },
        { id: 'crp_falling', label: 'CRP falling', auto: { kind: 'lab_falling', analyte: 'crp' } },
        { id: 'esr_falling', label: 'ESR falling', auto: { kind: 'lab_falling', analyte: 'esr' }, optional: true, hint: 'ESR lags behind CRP' },
        WOUND_HEALED,
      ],
    },
    {
      id: 'holiday', label: 'Antibiotic holiday and infection-control check',
      goal: 'Optional antibiotic-free interval (about 2 weeks; ICM 2018: no consensus it is required), then repeat CRP / ESR / WBC; aspirate the joint / spacer (cell count, culture) if markers are equivocal; confirm the wound is healed with no sinus; agree the definitive plan.',
      typicalDays: [14, 28], reviewEveryDays: 14,
      actions: [
        'Stop antibiotics for about 2 weeks if a holiday is used, then repeat CRP and ESR (and WBC)',
        'Aspiration of the joint / spacer for cell count and culture if CRP / ESR are not normal or the clinical picture is equivocal',
        'Plan the definitive operation: implants, bone stock / graft, soft tissue, theatre and pre-operative package',
      ],
      investigations: [ESR_CRP, FBC, { id: 'aspirate', text: 'Aspiration of the joint / spacer: cell count, differential and culture (if markers equivocal)', why: 'Persistent infection before reimplantation', testId: 'culture' }],
      gates: [
        { id: 'off_abx', label: '≥ 2 weeks off antibiotics (if a holiday is used)', auto: { kind: 'days_in_stage', min: 14 }, optional: true },
        { id: 'crp_normal_x2', label: `CRP normal on 2 tests ≥ 1 week apart (< ${CRP_NORMAL_BELOW} mg/L)`, auto: { kind: 'lab_normal', analyte: 'crp', below: CRP_NORMAL_BELOW, count: 2, minGapDays: 7 } },
        { id: 'esr_ok', label: `ESR normal (< ${ESR_NORMAL_BELOW} mm/h) or falling`, auto: { kind: 'lab_normal_or_falling', analyte: 'esr', below: ESR_NORMAL_BELOW } },
        { id: 'wbc_normal', label: 'WBC normal', auto: { kind: 'lab_normal', analyte: 'wbc', below: WBC_RANGE.below, above: WBC_RANGE.above, count: 1 }, optional: true },
        WOUND_HEALED,
        { id: 'aspirate_negative', label: 'Aspiration / biopsy culture negative (if done)', auto: { kind: 'culture_negative' }, optional: true },
        { id: 'plan_agreed', label: 'Definitive plan agreed (revision fixation / revision arthroplasty / arthrodesis), implants and bone graft available' },
      ],
    },
    {
      id: 'definitive', label: 'Stage 2: definitive reconstruction',
      goal: 'Spacer removal, repeat debridement, ≥ 5 intra-operative samples (± frozen section), then definitive fixation, revision arthroplasty or arthrodesis; antibiotics after surgery until the cultures are known (longer if positive).',
      typicalDays: [1, 21], reviewEveryDays: 7,
      actions: [
        'Definitive reconstruction: spacer removal, repeat debridement, ≥ 5 intra-operative samples (± frozen section), revision fixation / revision arthroplasty / arthrodesis',
        'Post-operative antibiotics until intra-operative cultures are reported (continue a full course if positive)',
        'Pre-operative package and consent for the definitive operation',
      ],
      investigations: [ESR_CRP, FBC, { id: 'intraop_culture', text: 'Intra-operative cultures (≥ 5 samples) ± histology', why: 'Persistent infection at reimplantation', testId: 'culture' }],
      gates: [
        { id: 'intraop_negative', label: 'Intra-operative cultures negative', auto: { kind: 'culture_negative' } },
        WOUND_HEALED,
      ],
    },
    {
      id: 'surveillance', label: 'Surveillance and rehabilitation',
      goal: 'Rehabilitation; CRP at about 6 weeks, 3, 6 and 12 months; clinical and radiological review for recurrence, union or prosthesis fixation. Infection-free survival is judged at 1 year or more.',
      typicalDays: [365, 730], reviewEveryDays: 90,
      actions: ['Physiotherapy and weight-bearing as the reconstruction allows', 'CRP at 6 weeks, 3, 6 and 12 months; X-rays for union / implant fixation'],
      investigations: [ESR_CRP],
      gates: [
        { id: 'one_year', label: '≥ 1 year since reconstruction', auto: { kind: 'days_in_stage', min: 365 } },
        { id: 'infection_free', label: 'Infection-free: no sinus, normal CRP, stable implant / united', auto: { kind: 'lab_normal', analyte: 'crp', below: CRP_NORMAL_BELOW, count: 1 } },
      ],
    },
  ],
  setbacks: [
    { id: 'persistent_infection', label: 'Persistent infection — repeat debridement and spacer exchange', toStageId: 'debridement_spacer' },
    { id: 'wound_breakdown', label: 'Wound breakdown / exposed spacer — debridement and soft-tissue cover', toStageId: 'debridement_spacer' },
    { id: 'positive_aspirate', label: 'Positive aspiration — resume targeted antibiotics', toStageId: 'antibiotics' },
    { id: 'spacer_failure', label: 'Spacer fracture / dislocation — revise the spacer', toStageId: 'debridement_spacer' },
    { id: 'reinfection', label: 'Recurrent infection after reconstruction — restart at stage 1', toStageId: 'debridement_spacer' },
  ],
};

/**
 * Nonunion / failed fixation — revision. Sources: Giannoudis PV et al. Fracture
 * healing: the diamond concept. Injury 2007;38 Suppl 4:S3-6; Weber BG, Čech O.
 * Pseudarthrosis 1976 (hypertrophic / oligotrophic / atrophic); FRI consensus
 * 2018 (every nonunion is infected until proven otherwise: ≥ 5 samples at
 * revision); Whelan DB et al. RUST score. J Trauma 2010;68:629-632.
 */
const NONUNION: PathwayTemplate = {
  id: 'nonunion_revision',
  label: 'Nonunion / failed fixation — revision',
  specialty: 'Orthopaedic trauma',
  summary: 'Exclude infection and classify → optimise the host → revision fixation ± bone graft → watch for union → rehabilitation.',
  sources: [
    'Giannoudis PV et al. The diamond concept. Injury 2007;38 Suppl 4:S3-6',
    'Weber BG, Čech O. Pseudarthrosis. 1976 (nonunion types)',
    'Metsemakers WJ et al. FRI consensus. Injury 2018;49:505-510',
    'Whelan DB et al. RUST score. J Trauma 2010;68:629-632',
  ],
  stages: [
    {
      id: 'assessment', label: 'Assessment: exclude infection, classify the nonunion',
      goal: 'CRP / ESR / WBC; X-rays (two views, whole implant) and CT; classify (hypertrophic / oligotrophic / atrophic / infected); host factors (smoking, diabetes, nutrition, vitamin D, NSAIDs); implant failure mode.',
      typicalDays: [7, 42], reviewEveryDays: 14,
      actions: ['X-rays of the whole implant and CT for union; CRP, ESR, WBC; HbA1c, albumin, vitamin D', 'Stop smoking; optimise glucose and nutrition'],
      investigations: [ESR_CRP, FBC],
      gates: [
        { id: 'infection_excluded', label: 'Infection excluded (CRP / ESR, ± biopsy) — or managed as FRI', auto: { kind: 'lab_normal', analyte: 'crp', below: CRP_NORMAL_BELOW, count: 1 } },
        { id: 'classified', label: 'CT / X-rays reviewed and the nonunion classified' },
        { id: 'host_optimised', label: 'Host optimised (smoking, glucose, nutrition, vitamin D)' },
      ],
    },
    {
      id: 'revision', label: 'Revision fixation ± bone graft',
      goal: 'Stable fixation (compression for hypertrophic; biology — autograft / RIA — for atrophic), ≥ 5 samples for culture at revision, address the cause of failure.',
      typicalDays: [1, 21], reviewEveryDays: 7,
      actions: ['Revision fixation ± autologous bone graft; ≥ 5 deep samples for culture at revision', 'Pre-operative package and consent'],
      investigations: [{ id: 'revision_culture', text: 'Intra-operative cultures (≥ 5 samples)', why: 'Occult infection in a nonunion', testId: 'culture' }],
      gates: [
        { id: 'revision_cultures_negative', label: 'Revision cultures negative', auto: { kind: 'culture_negative' } },
        WOUND_HEALED,
      ],
    },
    {
      id: 'union_watch', label: 'Watch for union',
      goal: 'Clinical and radiological review every 6 weeks: bridging callus, RUST score, pain on loading.',
      typicalDays: [90, 270], reviewEveryDays: 42,
      actions: ['X-rays every 6 weeks; protected weight-bearing as fixation allows'],
      gates: [
        { id: 'twelve_weeks', label: '≥ 12 weeks since revision', auto: { kind: 'days_in_stage', min: 84 } },
        { id: 'radiological_union', label: 'Radiological union (≥ 3 of 4 cortices bridged; RUST ≥ 10)' },
        { id: 'pain_free', label: 'Pain-free full weight-bearing / function' },
      ],
    },
    {
      id: 'rehab', label: 'Rehabilitation and implant decision',
      goal: 'Restore range and strength; decide on elective implant removal (symptomatic implants only).',
      typicalDays: [42, 180], reviewEveryDays: 90,
      actions: ['Physiotherapy; implant removal only if symptomatic and united'],
      gates: [{ id: 'function', label: 'Functional goals met' }],
    },
  ],
  setbacks: [
    { id: 'persistent_nonunion', label: 'Persistent nonunion — reassess (infection, stability, biology)', toStageId: 'assessment' },
    { id: 'infection_found', label: 'Infection found — manage as FRI (start the FRI / PJI pathway)', toStageId: 'assessment' },
    { id: 'fixation_failed_again', label: 'Fixation failed again — revise', toStageId: 'revision' },
  ],
};

/**
 * Malunion — corrective osteotomy. Sources: Paley D. Principles of Deformity
 * Correction (CORA method), 2002; traditional bone-setter malunion in Nigeria
 * (Omololu AB et al. Int Orthop 2008;32:385-389).
 */
const MALUNION: PathwayTemplate = {
  id: 'malunion_correction',
  label: 'Malunion — corrective osteotomy',
  specialty: 'Orthopaedic trauma',
  summary: 'Assess function and deformity → plan the correction (CORA) → osteotomy and fixation → union → rehabilitation.',
  sources: ['Paley D. Principles of Deformity Correction. Springer 2002', 'Omololu AB et al. Traditional bone-setters in Nigeria. Int Orthop 2008;32:385-389'],
  stages: [
    {
      id: 'assessment', label: 'Assessment of the deformity and function',
      goal: 'Long-leg / comparative X-rays, CT for rotation; functional deficit; adjacent joints; soft-tissue and skin state; infection excluded.',
      typicalDays: [7, 42], reviewEveryDays: 21,
      actions: ['Long-leg standing / comparative X-rays; CT for rotational deformity', 'CRP / ESR if there was a wound or bone-setter treatment'],
      investigations: [ESR_CRP],
      gates: [
        { id: 'functional_deficit', label: 'Functional deficit justifies correction (patient goals agreed)' },
        { id: 'deformity_planned', label: 'Deformity analysed (CORA) and correction planned' },
        { id: 'skin_ok', label: 'Skin and soft tissues allow surgery; infection excluded' },
      ],
    },
    {
      id: 'osteotomy', label: 'Corrective osteotomy and fixation',
      goal: 'Osteotomy at or near the CORA, fixation (plate / nail / frame), graft if needed.',
      typicalDays: [1, 14], reviewEveryDays: 7,
      actions: ['Corrective osteotomy and fixation; pre-operative package and consent'],
      gates: [WOUND_HEALED],
    },
    {
      id: 'union_watch', label: 'Watch for union',
      goal: 'X-rays every 6 weeks until united; protected loading.',
      typicalDays: [84, 180], reviewEveryDays: 42,
      actions: ['X-rays every 6 weeks'],
      gates: [{ id: 'twelve_weeks', label: '≥ 12 weeks since osteotomy', auto: { kind: 'days_in_stage', min: 84 } }, { id: 'united', label: 'Radiological union' }],
    },
    { id: 'rehab', label: 'Rehabilitation', goal: 'Range, strength and gait.', typicalDays: [42, 180], reviewEveryDays: 90, actions: ['Physiotherapy'], gates: [{ id: 'function', label: 'Functional goals met' }] },
  ],
  setbacks: [{ id: 'nonunion', label: 'Osteotomy nonunion — revise', toStageId: 'osteotomy' }],
};

// ── Hand ───────────────────────────────────────────────────────────────────

/**
 * Flexor tendon repair — early active motion. Sources: Tang JB. Flexor tendon
 * injuries. Clin Plast Surg 2019;46:295-306 and Tang JB et al. J Hand Surg Eur
 * 2018 (early active motion, 6-strand / 4-strand core repairs, partial-range
 * active flexion); Peck FH et al. The Manchester short splint. J Hand Surg Eur
 * 2014;39:888-894; IFSSH / Verdan zones; Strickland JW. Clin Orthop 1985
 * (outcome grading); tenolysis no earlier than 3 months after repair and only
 * when passive range is good (Azari KK, Meals RA. Hand Clin 2005;21:219-226).
 */
const FLEXOR: PathwayTemplate = {
  id: 'flexor_tendon_rehab',
  label: 'Flexor tendon repair — early active motion rehabilitation',
  specialty: 'Hand surgery',
  summary: 'Weeks 0–3 splint and protected active motion → 3–6 increasing active range → 6–8 splint off, light use → 8–12 strengthening → outcome (≥ 12 weeks; tenolysis if adhesions).',
  sources: [
    'Tang JB. Flexor tendon injuries. Clin Plast Surg 2019;46:295-306',
    'Peck FH et al. Manchester short splint. J Hand Surg Eur 2014;39:888-894',
    'Verdan C / IFSSH flexor tendon zones',
    'Strickland JW. Clin Orthop Relat Res 1985 (outcome grading)',
    'Azari KK, Meals RA. Flexor tenolysis. Hand Clin 2005;21:219-226',
  ],
  stages: [
    {
      id: 'w0_3', label: 'Weeks 0–3: protective splint and protected active motion',
      goal: 'Dorsal blocking splint (wrist neutral to slight extension, MCPJs 30–70° flexion, IPJs straight); hand therapy within the first week; full passive flexion, active extension to the splint, partial-range active flexion (place-and-hold); no gripping or lifting.',
      typicalDays: [21, 21], reviewEveryDays: 7,
      actions: ['Hand therapy within the first week: early active motion protocol in a dorsal blocking splint', 'Wound review and suture removal at 10–14 days', 'Warn: no gripping or lifting; report sudden loss of flexion (re-rupture)'],
      gates: [
        { id: 'week3', label: '3 weeks since repair', auto: { kind: 'days_since_start', min: 21 } },
        { id: 'flexion_held', label: 'Active flexion maintained (no sudden loss — re-rupture excluded)' },
        WOUND_HEALED,
      ],
    },
    {
      id: 'w3_6', label: 'Weeks 3–6: increasing active range, splint continues',
      goal: 'Full-range active flexion and composite fist; tendon-gliding exercises; splint between exercises and at night.',
      typicalDays: [21, 21], reviewEveryDays: 14,
      actions: ['Hand therapy: full active flexion, tendon-gliding; splint continues'],
      gates: [
        { id: 'week6', label: '6 weeks since repair', auto: { kind: 'days_since_start', min: 42 } },
        { id: 'tam_recorded', label: 'Total active motion recorded (pulp-to-palm distance)' },
      ],
    },
    {
      id: 'w6_8', label: 'Weeks 6–8: splint discarded, light functional use',
      goal: 'Splint off; light use; blocking exercises; passive extension stretch if flexion contracture.',
      typicalDays: [14, 14], reviewEveryDays: 14,
      actions: ['Discard the splint; light functional use; blocking exercises'],
      gates: [{ id: 'week8', label: '8 weeks since repair', auto: { kind: 'days_since_start', min: 56 } }],
    },
    {
      id: 'w8_12', label: 'Weeks 8–12: graded strengthening',
      goal: 'Graded grip strengthening; return to normal use at about 12 weeks (heavy manual work later).',
      typicalDays: [28, 28], reviewEveryDays: 21,
      actions: ['Graded strengthening; plan return to work'],
      gates: [{ id: 'week12', label: '12 weeks since repair', auto: { kind: 'days_since_start', min: 84 } }],
    },
    {
      id: 'outcome', label: 'Outcome review (≥ 12 weeks)',
      goal: 'Grade the result (Strickland / Tang: TAM of the IPJs); if adhesions limit active motion with good passive range after ≥ 3 months of therapy, consider tenolysis.',
      typicalDays: [0, 90], reviewEveryDays: 42,
      actions: ['Outcome grading (TAM); tenolysis if active < passive range at ≥ 3 months and therapy has plateaued'],
      gates: [{ id: 'graded', label: 'Outcome graded and discharge / tenolysis decided' }],
    },
  ],
  setbacks: [
    { id: 're_rupture', label: 'Re-rupture — urgent re-exploration and re-repair (or staged reconstruction)', toStageId: 'w0_3' },
    { id: 'adhesions', label: 'Adhesions — intensify therapy; tenolysis if plateau at ≥ 3 months', toStageId: 'w8_12' },
  ],
};

/**
 * Extensor tendon repair. Sources: Evans RB. Zone III (short arc motion);
 * Howell JW et al. Relative motion extension splint (ICAM) for zones IV–VII.
 * J Hand Ther 2005;18:182-190; Doyle JR. Extensor tendons. Green's Operative
 * Hand Surgery (mallet: 6–8 weeks of continuous DIPJ extension splinting).
 */
const EXTENSOR: PathwayTemplate = {
  id: 'extensor_tendon_rehab',
  label: 'Extensor tendon repair — zone-specific rehabilitation',
  specialty: 'Hand surgery',
  summary: 'Protection by zone (mallet: continuous DIPJ extension 6–8 weeks; central slip: PIPJ extension with short arc motion; zones IV–VII: relative motion splint) → active motion → strengthening → outcome.',
  sources: [
    'Evans RB. Short arc motion for zone III. J Hand Ther 1994',
    'Howell JW et al. Relative motion extension splint. J Hand Ther 2005;18:182-190',
    "Doyle JR. Extensor tendons. Green's Operative Hand Surgery",
  ],
  stages: [
    {
      id: 'protect', label: 'Weeks 0–4/6: protection by zone',
      goal: 'Zones I–II: continuous DIPJ extension splint 6–8 weeks (never let it drop); zones III–IV: PIPJ extension splint with short arc motion from week 1; zones V–VII: relative motion extension splint with early active motion.',
      typicalDays: [28, 56], reviewEveryDays: 14,
      actions: ['Zone-specific splint and hand therapy (relative motion splint / SAM / continuous DIPJ extension)'],
      gates: [{ id: 'week4', label: '4 weeks since repair (6–8 for mallet)', auto: { kind: 'days_since_start', min: 28 } }, WOUND_HEALED],
    },
    {
      id: 'mobilise', label: 'Weeks 4–6: active motion out of the splint',
      goal: 'Active flexion gradually; night splint; watch for extensor lag.',
      typicalDays: [14, 21], reviewEveryDays: 14,
      actions: ['Graded active flexion; night extension splint'],
      gates: [{ id: 'week6', label: '6 weeks since repair', auto: { kind: 'days_since_start', min: 42 } }, { id: 'no_lag', label: 'No extensor lag over 10–15°' }],
    },
    {
      id: 'strengthen', label: 'Weeks 6–12: graded strengthening',
      goal: 'Composite flexion, strengthening, return to work.',
      typicalDays: [42, 42], reviewEveryDays: 21,
      actions: ['Strengthening; return-to-work plan'],
      gates: [{ id: 'week12', label: '12 weeks since repair', auto: { kind: 'days_since_start', min: 84 } }],
    },
    { id: 'outcome', label: 'Outcome review', goal: 'Extensor lag, total active motion; tenolysis if adhesions after ≥ 3 months.', typicalDays: [0, 90], reviewEveryDays: 42, actions: ['Outcome grading; tenolysis if adhesions'], gates: [{ id: 'graded', label: 'Outcome graded' }] },
  ],
  setbacks: [
    { id: 'lag', label: 'Recurrent extensor lag — resplint in extension', toStageId: 'protect' },
    { id: 're_rupture', label: 'Re-rupture — re-repair', toStageId: 'protect' },
  ],
};

/**
 * Two-stage flexor tendon reconstruction. Sources: Hunter JM, Salisbury RE.
 * J Bone Joint Surg Am 1971;53:829-858; Wehbé MA. Hand Clin 1994 (≥ 3 months
 * for the pseudo-sheath to mature); Boyes JH. Flexor tendon grafts (preoperative
 * grading: the digit must be supple, sensate and well covered).
 */
const TWO_STAGE_FLEXOR: PathwayTemplate = {
  id: 'two_stage_flexor',
  label: 'Two-stage flexor tendon reconstruction (Hunter rod → graft)',
  specialty: 'Hand surgery',
  summary: 'Prepare a supple digit → stage 1 silicone rod and pulley reconstruction → ≥ 3 months for the pseudo-sheath → stage 2 tendon graft → rehabilitation.',
  sources: ['Hunter JM, Salisbury RE. J Bone Joint Surg Am 1971;53:829-858', 'Wehbé MA. Hand Clin 1994', 'Boyes JH. Flexor tendon grafts (Boyes grading)'],
  stages: [
    {
      id: 'preparation', label: 'Preparation: supple joints, healthy soft-tissue bed',
      goal: 'Full (or maximal) passive range, mature scars, sensate digit (Boyes grading).',
      typicalDays: [21, 120], reviewEveryDays: 21,
      actions: ['Hand therapy for passive range; scar management'],
      gates: [{ id: 'passive_rom', label: 'Full or maximal passive range of motion' }, { id: 'soft_tissue', label: 'Supple, healed skin; sensate digit' }],
    },
    {
      id: 'stage1_rod', label: 'Stage 1: silicone rod (Hunter) and pulley reconstruction',
      goal: 'Excise the scarred tendon, reconstruct A2 / A4 pulleys, place the rod; passive motion to keep the joints supple while the pseudo-sheath forms.',
      typicalDays: [90, 120], reviewEveryDays: 21,
      actions: ['Passive range exercises; watch for synovitis or infection around the rod'],
      gates: [
        { id: 'three_months', label: '≥ 3 months since rod insertion (pseudo-sheath mature)', auto: { kind: 'days_in_stage', min: 90 } },
        { id: 'no_synovitis', label: 'No synovitis or infection around the rod' },
        { id: 'passive_kept', label: 'Passive range maintained' },
      ],
    },
    {
      id: 'stage2_graft', label: 'Stage 2: rod removal and tendon graft',
      goal: 'Palmaris longus / plantaris / toe extensor graft through the pseudo-sheath; tension set by the cascade.',
      typicalDays: [1, 21], reviewEveryDays: 7,
      actions: ['Tendon graft (palmaris longus / plantaris / toe extensor); pre-operative package and consent'],
      gates: [WOUND_HEALED],
    },
    {
      id: 'rehab', label: 'Post-graft rehabilitation (as the flexor protocol)',
      goal: 'Protected motion, then strengthening as after a primary flexor repair.',
      typicalDays: [84, 84], reviewEveryDays: 14,
      actions: ['Hand therapy: protected motion then strengthening'],
      gates: [{ id: 'twelve_weeks', label: '12 weeks since grafting', auto: { kind: 'days_in_stage', min: 84 } }],
    },
    { id: 'outcome', label: 'Outcome review', goal: 'TAM; tenolysis if adhesions after ≥ 3 months.', typicalDays: [0, 90], reviewEveryDays: 42, actions: ['Outcome grading'], gates: [{ id: 'graded', label: 'Outcome graded' }] },
  ],
  setbacks: [
    { id: 'rod_infection', label: 'Rod infection / synovitis — remove the rod, treat, restart', toStageId: 'preparation' },
    { id: 'graft_rupture', label: 'Graft rupture — re-explore', toStageId: 'stage2_graft' },
    { id: 'adhesions', label: 'Adhesions — therapy; tenolysis after ≥ 3 months', toStageId: 'rehab' },
  ],
};

// ── Burns, wounds and reconstruction ───────────────────────────────────────

/**
 * Burns — staged excision and grafting. Sources: ISBI Practice Guidelines for
 * Burn Care. Burns 2016;42:953-1021 and Part 2, Burns 2018;44:1617-1706; Ong YS
 * et al. Meta-analysis of early excision of burns. Burns 2006;32:145-150; ATLS
 * 10th edition (resuscitation); British Burn Association standards.
 */
const BURNS: PathwayTemplate = {
  id: 'burns_excision_grafting',
  label: 'Burns — staged excision and grafting',
  specialty: 'Burns',
  summary: 'Resuscitation and depth assessment → early excision and grafting sessions → closure → scar management and rehabilitation.',
  sources: ['ISBI Practice Guidelines. Burns 2016;42:953-1021; Burns 2018;44:1617-1706', 'Ong YS et al. Early excision meta-analysis. Burns 2006;32:145-150', 'ATLS 10th edition'],
  stages: [
    {
      id: 'resuscitation', label: 'Resuscitation and depth assessment (0–72 h)',
      goal: 'Fluid resuscitation titrated to urine output, escharotomy for circumferential full-thickness burns, depth reassessed at 48–72 h, excision planned.',
      typicalDays: [1, 3], reviewEveryDays: 1,
      actions: ['Resuscitation to urine output; analgesia; tetanus; nutrition within 24 h', 'Reassess depth at 48–72 h and plan early excision'],
      investigations: [FBC, UE],
      gates: [
        { id: 'resus_complete', label: 'Resuscitation complete (urine output on target, off resuscitation fluids)' },
        { id: 'depth_mapped', label: 'Depth reassessed and the excision plan made' },
        { id: 'fit_theatre', label: 'Fit for theatre: Hb, albumin, blood crossmatched' },
      ],
    },
    {
      id: 'excision', label: 'Early excision and grafting sessions',
      goal: 'Tangential excision within about 5 days; split-thickness autograft (meshed as needed), temporary cover (allograft / dermal substitute) when donor sites are short; repeat every 5–10 days until all deep areas are excised and grafted.',
      typicalDays: [5, 42], reviewEveryDays: 3,
      actions: ['Excision and grafting session (limit the area per session by blood loss and physiology); first graft check at day 3–5'],
      investigations: [FBC, { id: 'burn_swab', text: 'Wound swabs if clinical infection', why: 'Burn wound infection / sepsis', testId: 'culture' }],
      gates: [
        { id: 'all_excised', label: 'All deep (full-thickness / deep dermal) areas excised and covered' },
        { id: 'graft_take', label: 'Graft take ≥ 90% at the first check' },
      ],
    },
    {
      id: 'closure', label: 'Wound closure and donor-site healing',
      goal: 'Residual raw areas healed; donor sites healed; early mobilisation and splinting.',
      typicalDays: [14, 42], reviewEveryDays: 7,
      actions: ['Dressings to residual areas; splints; physiotherapy'],
      gates: [{ id: 'healed_95', label: '≥ 95% of the burn healed' }, WOUND_HEALED],
    },
    {
      id: 'scar', label: 'Scar management and rehabilitation (12–24 months)',
      goal: 'Pressure garments (about 23 h a day), silicone, splints, physiotherapy, contracture surveillance, psychological support; reconstruction of contractures when scars mature.',
      typicalDays: [365, 730], reviewEveryDays: 90,
      actions: ['Pressure garments, silicone, splints, physiotherapy; contracture watch'],
      gates: [{ id: 'mature', label: 'Scars mature (≥ 12 months); reconstruction needs decided', auto: { kind: 'days_in_stage', min: 365 } }],
    },
  ],
  setbacks: [
    { id: 'graft_loss', label: 'Graft loss — re-excise and regraft', toStageId: 'excision' },
    { id: 'burn_sepsis', label: 'Burn wound infection / sepsis — excise infected areas', toStageId: 'excision' },
  ],
};

/**
 * Tissue expansion. Sources: Radovan C. Plast Reconstr Surg 1984;74:482-492;
 * Argenta LC. Controlled tissue expansion. Clin Plast Surg 1987;14:435-445;
 * Bozkurt A et al. Tissue expansion complications review. Ann Plast Surg 2008.
 */
const EXPANSION: PathwayTemplate = {
  id: 'tissue_expansion',
  label: 'Tissue expansion',
  specialty: 'Plastic and reconstructive surgery',
  summary: 'Expander insertion → wound healing → weekly inflation → consolidation → expander removal and flap advancement → scar care.',
  sources: ['Radovan C. Plast Reconstr Surg 1984;74:482-492', 'Argenta LC. Clin Plast Surg 1987;14:435-445'],
  stages: [
    {
      id: 'insertion', label: 'Expander insertion and wound healing',
      goal: 'Expander in a pocket through a remote incision; small intra-operative fill; wound healed before inflation (about 2 weeks).',
      typicalDays: [14, 21], reviewEveryDays: 7,
      actions: ['Wound review at 1 and 2 weeks; start inflation when healed'],
      gates: [{ id: 'two_weeks', label: '≥ 2 weeks since insertion', auto: { kind: 'days_in_stage', min: 14 } }, WOUND_HEALED],
    },
    {
      id: 'inflation', label: 'Serial inflation (weekly)',
      goal: 'Weekly saline fills to skin blanching or discomfort; continue until the expanded flap covers the defect with margin.',
      typicalDays: [42, 90], reviewEveryDays: 7,
      actions: ['Weekly inflation (aseptic, record volume); watch for thinning, exposure, infection'],
      gates: [{ id: 'target', label: 'Target volume reached — flap sufficient for the defect' }, { id: 'no_exposure', label: 'No exposure, thinning or infection' }],
    },
    {
      id: 'consolidation', label: 'Consolidation at full volume',
      goal: 'Rest at full volume (about 2–4 weeks) to reduce recoil.',
      typicalDays: [14, 28], reviewEveryDays: 14,
      actions: ['Book expander removal and flap advancement; pre-operative package'],
      gates: [{ id: 'two_weeks_rest', label: '≥ 2 weeks at full volume', auto: { kind: 'days_in_stage', min: 14 } }],
    },
    {
      id: 'advancement', label: 'Expander removal and flap advancement',
      goal: 'Excise the lesion / scar and advance or transpose the expanded flap; capsulotomies as needed.',
      typicalDays: [1, 21], reviewEveryDays: 7,
      actions: ['Expander removal, defect excision, flap advancement'],
      gates: [WOUND_HEALED],
    },
    { id: 'scar', label: 'Scar care and review', goal: 'Scar management; review the result at 6–12 months.', typicalDays: [180, 365], reviewEveryDays: 90, actions: ['Silicone and massage; review'], gates: [{ id: 'result', label: 'Result reviewed' }] },
  ],
  setbacks: [
    { id: 'exposure', label: 'Expander exposure / infection — remove or salvage, restart later', toStageId: 'insertion' },
    { id: 'deflation', label: 'Expander deflation / port failure — replace', toStageId: 'insertion' },
  ],
};

/**
 * Delayed primary closure / NPWT → graft or flap. Sources: BOAST 4 (open
 * fractures, 2017: definitive soft-tissue cover within 72 h where possible);
 * NICE MTG43 / IPG467 (NPWT); the reconstructive ladder and elevator (Gottlieb
 * LJ, Krieger LM. Plast Reconstr Surg 1994;93:1503-1504).
 */
const NPWT: PathwayTemplate = {
  id: 'npwt_to_closure',
  label: 'Debridement / NPWT → delayed closure, graft or flap',
  specialty: 'Plastic surgery and wound care',
  summary: 'Debridement and wound-bed preparation → NPWT or dressings until the bed is ready → delayed primary closure, skin graft or flap → healed.',
  sources: ['BOAST 4: open fractures (2017)', 'NICE MTG43 / IPG467: negative-pressure wound therapy', 'Gottlieb LJ, Krieger LM. The reconstructive ladder. Plast Reconstr Surg 1994;93:1503-1504'],
  stages: [
    {
      id: 'debridement', label: 'Debridement and wound-bed preparation',
      goal: 'Remove all non-viable tissue and foreign material; control infection; plan cover.',
      typicalDays: [1, 14], reviewEveryDays: 2,
      actions: ['Serial debridement in theatre as needed; tissue for culture if infected', 'NPWT or moist dressings between debridements'],
      investigations: [ESR_CRP, FBC, CULTURE],
      gates: [
        { id: 'no_necrosis', label: 'No necrotic tissue or slough left' },
        { id: 'infection_controlled', label: 'Infection controlled (no cellulitis; CRP falling)', auto: { kind: 'lab_falling', analyte: 'crp' }, optional: true },
      ],
    },
    {
      id: 'npwt', label: 'NPWT / dressings until the bed is ready',
      goal: 'NPWT changed every 48–72 h (or dressings) until healthy granulation; exposed tendon without paratenon or bone without periosteum needs a flap.',
      typicalDays: [7, 21], reviewEveryDays: 3,
      actions: ['NPWT changes every 48–72 h; nutrition; plan graft or flap'],
      gates: [{ id: 'bed_ready', label: 'Bed ready: healthy granulation, no exposed bare tendon / bone (or a flap planned)' }],
    },
    {
      id: 'closure', label: 'Closure: delayed primary closure, skin graft or flap',
      goal: 'The simplest reliable closure that restores form and function (reconstructive ladder / elevator).',
      typicalDays: [1, 21], reviewEveryDays: 5,
      actions: ['Delayed primary closure / split-thickness graft / local or free flap; pre-operative package and consent'],
      gates: [{ id: 'take', label: 'Graft take or flap viable at the first check' }, WOUND_HEALED],
    },
    { id: 'healed', label: 'Healed — scar care', goal: 'Scar management and function.', typicalDays: [42, 180], reviewEveryDays: 42, actions: ['Scar management'], gates: [{ id: 'discharged', label: 'Ready for discharge from the wound clinic' }] },
  ],
  setbacks: [
    { id: 'graft_loss', label: 'Graft loss — back to dressings / NPWT and regraft', toStageId: 'npwt' },
    { id: 'infection', label: 'Infection / necrosis — re-debride', toStageId: 'debridement' },
    { id: 'flap_loss', label: 'Flap loss — debride and re-plan cover', toStageId: 'debridement' },
  ],
};

/**
 * Diabetic foot — staged debridement → closure. Sources: IWGDF/IDSA guideline
 * on the diagnosis and treatment of diabetes-related foot infections, 2023
 * (Senneville É et al. Diabetes Metab Res Rev 2024;40:e3687); IWGDF 2023
 * peripheral artery disease guideline (Fitridge R et al.); IWGDF 2023
 * offloading guideline; SVS WIfI classification.
 */
const DIABETIC_FOOT: PathwayTemplate = {
  id: 'diabetic_foot_staged',
  label: 'Diabetic foot — staged debridement to closure',
  specialty: 'Wound care / plastic and vascular surgery',
  summary: 'Urgent source control → serial debridement with antibiotics, offloading and glycaemic control (and revascularisation if needed) → closure → remission and foot protection.',
  sources: ['IWGDF/IDSA diabetes-related foot infection guideline 2023 (Senneville É et al. Diabetes Metab Res Rev 2024;40:e3687)', 'IWGDF 2023 PAD and offloading guidelines', 'SVS WIfI classification'],
  stages: [
    {
      id: 'source_control', label: 'Urgent source control (drainage, debridement, minor amputation)',
      goal: 'Drain pus, excise necrosis, minor amputation as needed; deep tissue / bone samples; assess perfusion.',
      typicalDays: [1, 7], reviewEveryDays: 1,
      actions: ['Urgent drainage / debridement; deep tissue and bone samples for culture (and histology)', 'Perfusion: pulses, ABPI / toe pressure; vascular opinion if ischaemic'],
      investigations: [ESR_CRP, FBC, UE, CULTURE, { id: 'hba1c', text: 'Glucose and HbA1c', why: 'Glycaemic control', testId: 'glucose_hba1c', analytes: ['glucose', 'hba1c'] }],
      gates: [
        { id: 'sepsis_controlled', label: 'Sepsis controlled (no SIRS); CRP falling', auto: { kind: 'lab_falling', analyte: 'crp' } },
        { id: 'perfusion', label: 'Perfusion assessed (and revascularised if needed)' },
        { id: 'samples', label: 'Deep tissue / bone samples reported', auto: { kind: 'culture_reported' } },
      ],
    },
    {
      id: 'serial_debridement', label: 'Serial debridement, antibiotics, offloading and glycaemic control',
      goal: 'Debride to a clean bed; culture-directed antibiotics (osteomyelitis: about 6 weeks, or about 3 weeks after resection of infected bone — IWGDF 2023); offload; control glucose.',
      typicalDays: [14, 56], reviewEveryDays: 7,
      actions: ['Weekly debridement; offloading (total contact cast / boot); glucose control; nutrition', 'CRP / ESR every 1–2 weeks'],
      investigations: [ESR_CRP, FBC],
      gates: [
        { id: 'clean_bed', label: 'Clean granulating bed; no residual necrosis or pus' },
        { id: 'bone_managed', label: 'Osteomyelitis treated or resected (margins sent)' },
        { id: 'glucose', label: 'Glucose controlled' },
      ],
    },
    {
      id: 'closure', label: 'Closure (secondary intention, graft, local flap or delayed primary closure)',
      goal: 'Close the wound once clean and perfused; keep offloading.',
      typicalDays: [7, 42], reviewEveryDays: 7,
      actions: ['Skin graft / local flap / delayed primary closure; continue offloading'],
      gates: [WOUND_HEALED],
    },
    {
      id: 'remission', label: 'Remission and foot protection',
      goal: 'Therapeutic footwear, daily foot checks, podiatry, education (IWGDF): the foot is "in remission", not cured.',
      typicalDays: [365, 365], reviewEveryDays: 90,
      actions: ['Foot protection programme: footwear, podiatry, education'],
      gates: [{ id: 'footwear', label: 'Therapeutic footwear and foot-protection review in place' }],
    },
  ],
  setbacks: [
    { id: 'reinfection', label: 'Reinfection / new abscess — back to source control', toStageId: 'source_control' },
    { id: 'ischaemia', label: 'Ischaemia limiting healing — revascularise, then re-debride', toStageId: 'serial_debridement' },
    { id: 'reulceration', label: 'Re-ulceration — serial debridement and offloading', toStageId: 'serial_debridement' },
  ],
};

/**
 * Cleft lip and palate — staged repairs by age. Sources: ACPA Parameters for
 * evaluation and treatment of patients with cleft lip/palate (2018 revision);
 * Wilhelmsen HR, Musgrave RH. Cleft Palate J 1966 ("rule of 10s" for lip
 * repair); palate repair before speech develops (9–12, by 18 months); alveolar
 * bone graft in mixed dentition (about 8–11 years, before canine eruption).
 */
const CLEFT: PathwayTemplate = {
  id: 'cleft_staged',
  label: 'Cleft lip and palate — staged repairs (age milestones)',
  specialty: 'Cleft / craniofacial surgery',
  summary: 'Feeding and team assessment → lip repair (~3–6 months) → palate repair (9–12 months) → speech and hearing surveillance (± VPI surgery) → alveolar bone graft (8–11 years) → definitive surgery at skeletal maturity.',
  sources: ['ACPA Parameters for evaluation and treatment of patients with cleft lip/palate (2018)', 'Wilhelmsen HR, Musgrave RH. Cleft Palate J 1966 (rule of 10s)'],
  stages: [
    {
      id: 'neonatal', label: 'Neonatal: feeding, hearing and team assessment',
      goal: 'Feeding support (special bottles / cups), weight gain, hearing screen, associated anomalies; pre-surgical orthopaedics (NAM) where available.',
      typicalDays: [70, 180], reviewEveryDays: 30,
      actions: ['Feeding support and weight checks; hearing screen; look for associated anomalies'],
      investigations: [{ id: 'hb', text: 'Haemoglobin before lip repair', why: 'Rule of 10s: Hb ≥ 10 g/dL', testId: 'fbc', analytes: ['hb'] }],
      gates: [
        { id: 'age_lip', label: 'About 3 months old (≥ 10 weeks)', auto: { kind: 'age_months', min: 3 } },
        { id: 'rule_of_10s', label: 'Rule of 10s met: ≥ 10 lb (4.5 kg) and Hb ≥ 10 g/dL; feeding well' },
      ],
    },
    {
      id: 'lip_repair', label: 'Lip repair (± primary nasal repair) at about 3–6 months',
      goal: 'Cheiloplasty (e.g. Millard / Fisher), with primary rhinoplasty as indicated.',
      typicalDays: [180, 270], reviewEveryDays: 60,
      actions: ['Lip repair; book palate repair for 9–12 months'],
      gates: [{ id: 'age_palate', label: 'About 9 months old', auto: { kind: 'age_months', min: 9 } }, WOUND_HEALED],
    },
    {
      id: 'palate_repair', label: 'Palate repair at 9–12 months (by 18 months)',
      goal: 'Palatoplasty with intravelar veloplasty before speech develops.',
      typicalDays: [365, 1095], reviewEveryDays: 180,
      actions: ['Palate repair; speech and hearing follow-up (grommets as indicated)'],
      gates: [{ id: 'age_speech', label: '≥ 3 years old: formal speech assessment', auto: { kind: 'age_months', min: 36 } }],
    },
    {
      id: 'speech', label: 'Speech and hearing surveillance (VPI surgery if indicated)',
      goal: 'Speech therapy; nasendoscopy / videofluoroscopy for velopharyngeal insufficiency; secondary palate surgery or pharyngoplasty if needed.',
      typicalDays: [365, 2190], reviewEveryDays: 180,
      actions: ['Speech and language therapy; ENT / audiology review'],
      gates: [{ id: 'age_abg', label: 'About 8 years old (mixed dentition)', auto: { kind: 'age_months', min: 96 } }, { id: 'ortho_ready', label: 'Orthodontic preparation done; canine root ½–⅔ formed' }],
    },
    {
      id: 'abg', label: 'Alveolar bone graft at about 8–11 years',
      goal: 'Iliac crest cancellous graft to the alveolar cleft before canine eruption.',
      typicalDays: [30, 2555], reviewEveryDays: 365,
      actions: ['Alveolar bone graft; orthodontics'],
      gates: [{ id: 'age_mature', label: 'Skeletal maturity (about 15–18 years)', auto: { kind: 'age_months', min: 180 } }],
    },
    { id: 'definitive', label: 'Definitive surgery at skeletal maturity', goal: 'Orthognathic surgery, rhinoplasty, lip revision as needed.', typicalDays: [0, 365], reviewEveryDays: 365, actions: ['Orthognathic / rhinoplasty / lip revision as needed'], gates: [{ id: 'complete', label: 'Treatment complete' }] },
  ],
  setbacks: [
    { id: 'fistula', label: 'Palatal fistula — repair', toStageId: 'palate_repair' },
    { id: 'vpi', label: 'Velopharyngeal insufficiency — speech surgery', toStageId: 'speech' },
    { id: 'lip_revision', label: 'Lip / nose deformity — revision', toStageId: 'lip_repair' },
  ],
};

/**
 * Clubfoot — Ponseti method (specialty audit batch 2). Sources: Ponseti IV.
 * Congenital Clubfoot (1996); Global Clubfoot Initiative / Africa Clubfoot
 * Training manual (2017); Pirani S et al. J Pediatr Orthop 2008;28:510-514;
 * Morcuende JA et al. Pediatrics 2004;113:376-380. Brace non-adherence is the
 * main cause of recurrence (Dobbs MB et al. JBJS Am 2004;86:22-27).
 */
const CLUBFOOT_PONSETI: PathwayTemplate = {
  id: 'clubfoot_ponseti',
  label: 'Clubfoot — Ponseti casting, tenotomy and bracing',
  specialty: 'Paediatric orthopaedics',
  summary: 'Weekly Ponseti casts (usually 5–7) → percutaneous Achilles tenotomy and a 3-week cast → foot abduction brace 23 h / day for 3 months → nights and naps until about 4 years → surveillance to school age.',
  sources: ['Ponseti IV. Congenital Clubfoot: Fundamentals of Treatment (1996)', 'Global Clubfoot Initiative / Africa Clubfoot Training (2017)', 'Pirani S et al. J Pediatr Orthop 2008;28:510-514', 'Dobbs MB et al. J Bone Joint Surg Am 2004;86:22-27 (brace adherence)'],
  stages: [
    {
      id: 'casting', label: 'Serial Ponseti casting (weekly)',
      goal: 'Correct cavus, adductus and varus with weekly manipulation and long-leg casts; Pirani score at each visit.',
      typicalDays: [28, 56], reviewEveryDays: 7,
      actions: ['Weekly manipulation and long-leg plaster; record the Pirani score', 'Check the hips and spine at the first visit'],
      gates: [
        { id: 'midfoot_corrected', label: 'Midfoot corrected (Pirani midfoot score 1 or less) and foot abducts 60–70°' },
        { id: 'equinus_remains', label: 'Ankle dorsiflexion under 15° — tenotomy needed', optional: true, hint: 'If dorsiflexion is already 15° or more, go straight to bracing after a final cast.' },
      ],
    },
    {
      id: 'tenotomy', label: 'Percutaneous Achilles tenotomy and final cast (3 weeks)',
      goal: 'Release the residual equinus; cast in 60–70° abduction and 15–20° dorsiflexion for 3 weeks.',
      typicalDays: [21, 21], reviewEveryDays: 21,
      actions: ['Percutaneous Achilles tenotomy under local anaesthetic; final long-leg cast for 3 weeks'],
      gates: [
        { id: 'three_weeks', label: '3 weeks since tenotomy', auto: { kind: 'days_in_stage', min: 21 } },
        { id: 'dorsiflexion', label: 'Dorsiflexion 15° or more after cast removal' },
      ],
    },
    {
      id: 'brace_fulltime', label: 'Foot abduction brace 23 hours a day (3 months)',
      goal: 'Boots on a bar (70° abduction on the clubfoot side, 40° on a normal side) worn 23 h / day.',
      typicalDays: [84, 90], reviewEveryDays: 30,
      actions: ['Fit and teach the brace; check the skin and adherence at each visit'],
      gates: [
        { id: 'three_months', label: '3 months of full-time bracing', auto: { kind: 'days_in_stage', min: 84 } },
        { id: 'adherent', label: 'Brace worn as advised (no recurrence)' },
      ],
    },
    {
      id: 'brace_night', label: 'Brace at night and naps until about 4 years',
      goal: 'Prevent recurrence: brace for sleep until 4 years of age.',
      typicalDays: [365, 1365], reviewEveryDays: 120,
      actions: ['Review every 3–4 months: dorsiflexion, abduction, brace fit and adherence'],
      gates: [{ id: 'age_four', label: 'About 4 years old', auto: { kind: 'age_months', min: 48 } }, { id: 'no_recurrence', label: 'No recurrence (dorsiflexion 10° or more, no dynamic supination)' }],
    },
    {
      id: 'surveillance', label: 'Surveillance to school age',
      goal: 'Late recurrence and dynamic supination (tibialis anterior transfer after age 3 if needed).',
      typicalDays: [365, 1095], reviewEveryDays: 365,
      actions: ['Annual review: gait, dorsiflexion, supination'],
      gates: [{ id: 'plantigrade', label: 'Plantigrade, flexible, painless foot at school age' }],
    },
  ],
  setbacks: [
    { id: 'recurrence', label: 'Recurrence — repeat casting (± repeat tenotomy)', toStageId: 'casting' },
    { id: 'brace_stopped', label: 'Brace not worn / stopped — recast and restart bracing', toStageId: 'casting' },
    { id: 'dynamic_supination', label: 'Dynamic supination after age 3 — tibialis anterior transfer, then brace', toStageId: 'brace_night' },
  ],
};

/**
 * Chronic osteomyelitis — staged surgery (specialty audit batch 2). Sources:
 * Cierny G, Mader JT, Penninck JJ. Clin Orthop 2003;(414):7-24; Lew DP,
 * Waldvogel FA. Lancet 2004;364:369-379; McNally M, Nagarajah K. Osteomyelitis.
 * Orthop Trauma 2010;24:416-429. In children the sequestrectomy waits for an
 * adequate involucrum, or the bone fractures or a segment is lost.
 */
const CHRONIC_OSTEOMYELITIS: PathwayTemplate = {
  id: 'chronic_osteomyelitis_staged',
  label: 'Chronic osteomyelitis — staged sequestrectomy and reconstruction',
  specialty: 'Orthopaedics / bone infection',
  summary: 'Stage (Cierny–Mader) and optimise the host → sequestrectomy, saucerisation and dead-space management (beads / cement) with deep cultures → culture-directed antibiotics (about 6 weeks) → reconstruction (bead removal, bone graft, stabilisation, soft-tissue cover) → 12 months infection-free surveillance.',
  sources: ['Cierny G, Mader JT, Penninck JJ. Clin Orthop Relat Res 2003;(414):7-24', 'Lew DP, Waldvogel FA. Lancet 2004;364:369-379', 'McNally M, Nagarajah K. Orthop Trauma 2010;24:416-429'],
  stages: [
    {
      id: 'assessment', label: 'Staging and host optimisation',
      goal: 'X-ray / CT (sequestrum, involucrum); Cierny–Mader stage; correct anaemia, nutrition, glucose; sickle cell care; biopsy a long-standing sinus.',
      typicalDays: [7, 42], reviewEveryDays: 14,
      actions: ['Imaging (X-ray, CT); Hb, albumin, glucose, HIV, genotype; nutrition', 'Drain acute collections; splint'],
      investigations: [ESR_CRP, FBC],
      gates: [
        { id: 'imaging_reviewed', label: 'Imaging reviewed and Cierny–Mader stage recorded' },
        { id: 'host_optimised', label: 'Host optimised (Hb, nutrition, glucose)' },
        { id: 'involucrum', label: 'Involucrum strong enough to support the limb (child)', optional: true },
      ],
    },
    {
      id: 'sequestrectomy', label: 'Sequestrectomy, saucerisation and dead-space management',
      goal: 'Remove all dead bone; deep samples (5) for culture and histology; antibiotic beads / cement; stabilise if needed.',
      typicalDays: [1, 14], reviewEveryDays: 3,
      actions: ['Sequestrectomy and saucerisation; antibiotic-loaded beads / cement; external fixator or cast if the bone is weakened'],
      investigations: [CULTURE],
      gates: [
        { id: 'samples_sent', label: 'Deep bone samples sent (culture and histology)' },
        { id: 'organism_known', label: 'Culture reported', auto: { kind: 'culture_reported' } },
      ],
    },
    {
      id: 'antibiotics', label: 'Culture-directed antibiotics',
      goal: 'About 6 weeks of targeted antibiotics; CRP falling; wound settling.',
      typicalDays: [42, 56], reviewEveryDays: 14,
      actions: ['Targeted antibiotics; CRP / ESR every 2 weeks; wound care'],
      investigations: [ESR_CRP, FBC, UE],
      gates: [
        { id: 'abx_course', label: 'Antibiotic course completed (about 6 weeks)', auto: { kind: 'days_in_stage', min: 42 } },
        { id: 'crp_falling', label: 'CRP falling', auto: { kind: 'lab_falling', analyte: 'crp' } },
      ],
    },
    {
      id: 'reconstruction', label: 'Reconstruction (if needed)',
      goal: 'Bead / spacer removal, bone graft or bone transport for a defect, stabilisation, soft-tissue cover.',
      typicalDays: [14, 180], reviewEveryDays: 28,
      actions: ['Bead removal and bone graft / bone transport; flap cover if needed'],
      gates: [{ id: 'bone_stable', label: 'Bone stable or united; dead space filled' }, WOUND_HEALED],
    },
    {
      id: 'surveillance', label: 'Surveillance (infection arrested)',
      goal: 'No sinus, normal CRP and a healed wound for 12 months; infection can recur years later.',
      typicalDays: [365, 365], reviewEveryDays: 90,
      investigations: [ESR_CRP],
      actions: ['Review every 3 months: wound, CRP, X-ray'],
      gates: [
        { id: 'one_year', label: '12 months infection-free', auto: { kind: 'days_in_stage', min: 365 } },
        { id: 'crp_normal', label: `CRP normal (< ${CRP_NORMAL_BELOW} mg/L)`, auto: { kind: 'lab_normal', analyte: 'crp', below: CRP_NORMAL_BELOW, count: 1 } },
      ],
    },
  ],
  setbacks: [
    { id: 'recurrence', label: 'Recurrence / sinus reopens — repeat debridement', toStageId: 'sequestrectomy' },
    { id: 'path_fracture', label: 'Pathological fracture — stabilise and reconstruct', toStageId: 'reconstruction' },
    { id: 'new_sequestrum', label: 'New sequestrum on imaging — reassess', toStageId: 'assessment' },
  ],
};

export const PATHWAYS: readonly PathwayTemplate[] = [FRI_PJI, NONUNION, MALUNION, FLEXOR, EXTENSOR, TWO_STAGE_FLEXOR, BURNS, EXPANSION, NPWT, DIABETIC_FOOT, CLEFT, CLUBFOOT_PONSETI, CHRONIC_OSTEOMYELITIS];
export const PATHWAY_BY_ID: Record<string, PathwayTemplate> = Object.fromEntries(PATHWAYS.map(p => [p.id, p]));

/** "Custom stages": the owner names the stages; every gate is a doctor's tick (plus an optional minimum duration). */
export const CUSTOM_PATHWAY_ID = 'custom';

export function customTemplate(label: string, stages: Array<{ id: string; label: string; days?: number }>): PathwayTemplate {
  return {
    id: CUSTOM_PATHWAY_ID, label: label || 'Custom staged plan', specialty: 'Custom', summary: stages.map(s => s.label).join(' → '), sources: ['Clinician-defined stages'],
    stages: stages.map(s => ({
      id: s.id, label: s.label, goal: s.label, typicalDays: s.days ? [s.days, s.days] : undefined, reviewEveryDays: s.days ? Math.max(7, Math.min(28, Math.round(s.days / 2))) : 14, actions: [s.label],
      gates: [
        ...(s.days ? [{ id: 'min_days', label: `≥ ${s.days} days in this stage`, auto: { kind: 'days_in_stage' as const, min: s.days } }] : []),
        { id: 'goal_met', label: 'Goal of this stage met' },
      ],
    })),
    setbacks: stages.length ? [{ id: 'restart', label: `Setback — back to ${stages[0].label}`, toStageId: stages[0].id }] : [],
  };
}

/** The template a stored pathway follows (custom stages are rebuilt from the pathway itself). */
export function templateOf(pw: { templateId: string; label?: string; customStages?: Array<{ id: string; label: string; days?: number }> }): PathwayTemplate | undefined {
  if (pw.templateId === CUSTOM_PATHWAY_ID) return customTemplate(pw.label ?? '', pw.customStages ?? []);
  return PATHWAY_BY_ID[pw.templateId];
}
