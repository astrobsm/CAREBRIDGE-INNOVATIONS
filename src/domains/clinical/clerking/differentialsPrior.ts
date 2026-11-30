/**
 * Differential rules, part 3: problems that arise AFTER treatment — failed
 * fixation, fracture-related and periprosthetic joint infection, nonunion,
 * tendon re-rupture, implant exposure — considered when the complaint's own
 * treatment history (stagedCare/priorTreatment.ts) supports them.
 *
 * Key scope used here:
 *   prior.<field>   the complaint's treatment history: outcome, implant_in_situ,
 *                   implant_ever, procedure_kind, type, treated, where
 * These describe the operated site itself, so they are site-specific evidence
 * (never "general" background): a rule may come in on them when not linked to
 * a chosen complaint, but only with strong support (the engine's unlinked
 * threshold), so an unrelated diagnosis never leaks in — a tendon re-rupture
 * needs a tendon repair and a re-rupture in the history, not just "surgery".
 *
 * Sources: FRI consensus (Metsemakers WJ et al. Injury 2018;49:505-510;
 * treatment principles Arch Orthop Trauma Surg 2020;140:1013-1027); ICM 2018
 * PJI definition (Parvizi J et al. J Arthroplasty 2018;33:1309-1314); the
 * diamond concept for nonunion (Giannoudis PV et al. Injury 2007;38 Suppl
 * 4:S3-6); flexor tendon repair outcomes (Tang JB. Clin Plast Surg
 * 2019;46:295-306); CDC/NHSN surgical site infection criteria.
 */
import type { DifferentialRule } from './types';
import { ARTHROPLASTY_LABELS, FRACTURE_FIXATION_LABELS, OUT } from '../stagedCare/vocabulary';

type Sup = DifferentialRule['supports'][number];
const s = (key: string, any: string | string[], weight: number, reason: string): Sup => ({ key, any: Array.isArray(any) ? any : [any], weight, reason });
const R = (
  id: string, label: string, supports: Sup[], investigations: string[], management: string[],
  opts: { icd10?: string; dangerous?: boolean; against?: Sup[] } = {},
): DifferentialRule => ({ id, label, supports, investigations, management, ...opts });

const PURULENT = ['Purulent (pus)', 'Seropurulent', 'Foul-smelling'];

export const PRIOR_DIFFERENTIALS: DifferentialRule[] = [
  R('failed_fixation', 'Failed fracture fixation (implant loosening / breakage / loss of reduction)', [
    s('prior.outcome', OUT.failedFixation, 5, 'Failed fixation recorded in the treatment history'),
    s('prior.implant_ever', FRACTURE_FIXATION_LABELS, 1, 'Fracture fixation implant'),
    s('prior.procedure_kind', 'Fracture fixation', 1, 'Previous fracture fixation'),
  ], [
    'X-rays of the whole implant (two views); CT for union and bone stock',
    'CRP, ESR and WBC — treat every failed fixation as possibly infected (FRI consensus)',
  ], [
    'Orthopaedic review: revision fixation ± bone graft; send ≥ 5 deep tissue samples for culture at revision',
    'Protect the limb (splint / restricted weight-bearing) until revised',
  ], { icd10: 'T84.1' }),

  R('fracture_related_infection', 'Fracture-related infection (FRI)', [
    s('prior.outcome', OUT.fri, 5, 'Fracture-related infection recorded in the treatment history'),
    s('prior.outcome', OUT.deep, 3, 'Deep infection after fixation'),
    s('prior.implant_ever', FRACTURE_FIXATION_LABELS, 1, 'Fracture fixation implant'),
    s('prior.implant_in_situ', ['Antibiotic-loaded cement spacer', 'Antibiotic beads'], 2, 'Antibiotic spacer / beads in situ'),
    s('c.wound_discharge', PURULENT, 2, 'Purulent drainage (confirmatory if from the implant)'),
    s('c.wound_start', 'After surgery (wound breakdown)', 1, 'Wound breakdown over the operation site'),
    s('d.fever', 'yes', 1, 'Fever'),
  ], [
    'CRP, ESR, WBC (suggestive only — normal values do not exclude FRI)',
    'X-rays / CT: lysis, loosening, sequestrum, nonunion',
    '≥ 5 deep tissue samples (separate instruments) for culture and histology at surgery; no swabs of sinuses',
  ], [
    'Orthopaedic and microbiology review: debridement, implant retention or exchange (by stability and time since fixation), or removal with an antibiotic-loaded spacer',
    'Targeted antibiotics after samples (typically 12 weeks with implant retention, 6 weeks after removal)',
    'Soft-tissue cover (ortho-plastic)',
  ], { icd10: 'T84.6', dangerous: true }),

  R('periprosthetic_joint_infection', 'Periprosthetic joint infection (PJI)', [
    s('prior.outcome', OUT.pji, 5, 'Periprosthetic joint infection recorded in the treatment history'),
    s('prior.outcome', OUT.deep, 2, 'Deep infection after joint surgery'),
    s('prior.implant_ever', ARTHROPLASTY_LABELS, 1, 'Arthroplasty in the history'),
    s('prior.implant_in_situ', 'Antibiotic-loaded cement spacer', 2, 'Antibiotic spacer in situ (first stage done)'),
    s('c.wound_discharge', PURULENT, 2, 'Purulent drainage / sinus'),
    s('d.fever', 'yes', 1, 'Fever'),
  ], [
    'ICM 2018: serum CRP (> 10 mg/L), D-dimer, ESR (> 30 mm/h)',
    'Joint aspiration: synovial WBC, PMN %, leukocyte esterase, alpha-defensin, culture',
    'X-rays for loosening; a sinus tract communicating with the joint is a major criterion',
  ], [
    'Arthroplasty and microbiology review: DAIR (acute, stable, sensitive organism), one-stage or two-stage exchange',
    'Do not start antibiotics before aspiration / tissue sampling unless septic',
  ], { icd10: 'T84.5', dangerous: true }),

  R('nonunion', 'Nonunion', [
    s('prior.outcome', OUT.nonunion, 5, 'Nonunion recorded in the treatment history'),
    s('prior.outcome', OUT.delayedUnion, 2, 'Delayed union recorded'),
    s('prior.type', 'Traditional bone-setter treatment', 1, 'Traditional bone-setter treatment'),
    s('prior.procedure_kind', 'Fracture fixation', 1, 'Previous fracture fixation'),
  ], [
    'X-rays and CT: classify (hypertrophic / oligotrophic / atrophic); RUST score',
    'CRP, ESR, WBC to exclude infection; HbA1c, albumin, vitamin D (host factors)',
  ], [
    'Diamond concept: stability, biology (autograft), host optimisation (stop smoking); revision fixation ± bone graft',
    'Exclude infection first; ≥ 5 samples at revision',
  ], { icd10: 'M84.1' }),

  R('tendon_rerupture', 'Tendon re-rupture after repair', [
    s('prior.outcome', OUT.rerupture, 5, 'Re-rupture recorded in the treatment history'),
    s('prior.procedure_kind', ['Tendon repair', 'Staged tendon reconstruction'], 1, 'Previous tendon repair'),
    s('exam.local_hand.hand_fdp', 'Absent in a finger', 2, 'FDP function absent'),
    s('exam.local_hand.hand_extensors', 'Extensor lag', 2, 'Extensor lag'),
  ], [
    'Examine active flexion / extension and the cascade; ultrasound if uncertain',
  ], [
    'Hand surgery review: early re-exploration and re-repair (within days); late or frayed: staged reconstruction (Hunter rod → graft) or tenodesis / arthrodesis',
  ], { icd10: 'S66.9' }),

  R('implant_exposure', 'Exposed / extruding implant', [
    s('prior.outcome', OUT.exposure, 5, 'Implant exposure recorded in the treatment history'),
    s('prior.implant_in_situ', ['Tissue expander', 'Breast implant', 'Plate and screws', 'K-wires', 'Mesh', 'Antibiotic-loaded cement spacer'], 1, 'Implant in situ under the wound'),
    s('c.wound_discharge', PURULENT, 1, 'Infected discharge'),
  ], [
    'Swab only if clinically infected; deep tissue culture at surgery; X-ray for implant position',
  ], [
    'Treat as contaminated: debridement, implant removal or exchange; soft-tissue cover with a flap where the implant must stay',
  ], { icd10: 'T85.8' }),
];
