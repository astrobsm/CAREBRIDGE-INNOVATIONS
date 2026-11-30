/**
 * Staged care: the vocabularies of the "Treatment so far" history and the
 * implant register. Pure data, shared by the forms, the narrative, the
 * differential rules and the pathways, so a term added here appears
 * everywhere at once.
 *
 * Terminology follows standard orthopaedic trauma, arthroplasty, hand,
 * plastic / reconstructive and burns usage:
 *   - fracture-related infection (FRI): Metsemakers WJ et al. Fracture-related
 *     infection: a consensus on definition from an international expert group.
 *     Injury 2018;49:505-510 (and the 2020 treatment recommendations,
 *     Metsemakers WJ et al. Arch Orthop Trauma Surg 2020;140:1013-1027);
 *   - periprosthetic joint infection (PJI): Parvizi J et al. The 2018
 *     definition of periprosthetic hip and knee infection: an evidence-based
 *     and validated criteria. J Arthroplasty 2018;33:1309-1314 (ICM 2018);
 *   - flexor tendon zones (Verdan / IFSSH), extensor zones (Kleinert & Verdan);
 *   - traditional bone-setter (TBS) treatment, still common in Nigeria and a
 *     recognised cause of malunion, nonunion and limb gangrene (Omololu AB et
 *     al. Int Orthop 2008;32:385-389; Dada AA et al. Niger J Med 2009).
 */
// ── Whether it was treated, and where ──────────────────────────────────────

export const TREATED_OPTIONS = [
  { id: 'here', label: 'Yes — here (this practice)' },
  { id: 'elsewhere', label: 'Yes — elsewhere' },
  { id: 'both', label: 'Yes — here and elsewhere' },
  { id: 'no', label: 'No — not treated yet' },
  { id: 'unknown', label: 'Unknown' },
] as const;
export type TreatedWhere = typeof TREATED_OPTIONS[number]['id'];

/** The kinds of previous intervention. */
export const INTERVENTION_TYPES = [
  'Operation',
  'Procedure under local anaesthetic',
  'Closed reduction / cast / splint',
  'Traditional bone-setter treatment',
  'Dressings / NPWT',
  'Antibiotic course',
  'Physiotherapy / hand therapy',
  'Other',
] as const;
export type InterventionType = typeof INTERVENTION_TYPES[number];

/** Operations and procedures: the ones whose implants and operation notes matter. */
export const OPERATIVE_TYPES: readonly string[] = ['Operation', 'Procedure under local anaesthetic'];

export const WHERE_OPTIONS = ['This practice', 'Another hospital', 'Traditional bone-setter', 'Patent medicine store / chemist', 'Unknown'] as const;

export const OP_NOTE_OPTIONS = ['Attached (photo / scan)', 'Available — not brought', 'Not available', 'Unknown'] as const;

// ── Implants ───────────────────────────────────────────────────────────────

export type ImplantGroup = 'fracture_fixation' | 'arthroplasty' | 'infection' | 'soft_tissue' | 'hand' | 'other';

export interface ImplantType {
  id: string;
  label: string;
  /** How the label reads inside a sentence ("after implant removal and antibiotic cement spacer"). */
  phrase: string;
  group: ImplantGroup;
  /** Short name for the label ("TKA"). */
  abbr?: string;
}

/**
 * The implants a plastic / orthopaedic / hand surgeon needs to know are in a
 * patient. Antibiotic-loaded cement spacers and beads are temporary by design
 * (removed at the second stage); expanders and Hunter rods too.
 */
export const IMPLANT_TYPES: readonly ImplantType[] = [
  { id: 'plate_screws', label: 'Plate and screws', phrase: 'plate fixation', group: 'fracture_fixation' },
  { id: 'im_nail', label: 'Intramedullary nail', phrase: 'intramedullary nailing', group: 'fracture_fixation' },
  { id: 'ex_fix', label: 'External fixator', phrase: 'external fixation', group: 'fracture_fixation' },
  { id: 'k_wires', label: 'K-wires', phrase: 'K-wire fixation', group: 'fracture_fixation' },
  { id: 'cerclage', label: 'Cerclage wire', phrase: 'cerclage wiring', group: 'fracture_fixation' },
  { id: 'tbw', label: 'Tension-band wire', phrase: 'tension-band wiring', group: 'fracture_fixation' },
  { id: 'screws', label: 'Screws alone', phrase: 'screw fixation', group: 'fracture_fixation' },
  { id: 'tka', label: 'Arthroplasty components — TKA', phrase: 'total knee arthroplasty', group: 'arthroplasty', abbr: 'TKA' },
  { id: 'tha', label: 'Arthroplasty components — THA', phrase: 'total hip arthroplasty', group: 'arthroplasty', abbr: 'THA' },
  { id: 'hemi', label: 'Hemiarthroplasty', phrase: 'hemiarthroplasty', group: 'arthroplasty', abbr: 'hemiarthroplasty' },
  { id: 'other_arthroplasty', label: 'Arthroplasty components — other joint', phrase: 'arthroplasty', group: 'arthroplasty', abbr: 'arthroplasty' },
  { id: 'cement_spacer', label: 'Antibiotic-loaded cement spacer', phrase: 'antibiotic cement spacer', group: 'infection' },
  { id: 'abx_beads', label: 'Antibiotic beads', phrase: 'antibiotic beads', group: 'infection' },
  { id: 'mesh', label: 'Mesh', phrase: 'mesh repair', group: 'soft_tissue' },
  { id: 'expander', label: 'Tissue expander', phrase: 'tissue expander insertion', group: 'soft_tissue' },
  { id: 'breast_implant', label: 'Breast implant', phrase: 'breast implant', group: 'soft_tissue' },
  { id: 'hunter_rod', label: 'Tendon spacer (Hunter rod)', phrase: 'Hunter rod insertion', group: 'hand' },
  { id: 'suture_anchors', label: 'Suture anchors', phrase: 'suture anchor repair', group: 'hand' },
  { id: 'other', label: 'Other implant', phrase: 'implant insertion', group: 'other' },
];
export const IMPLANT_BY_LABEL: Record<string, ImplantType> = Object.fromEntries(IMPLANT_TYPES.map(t => [t.label, t]));
export const IMPLANT_BY_ID: Record<string, ImplantType> = Object.fromEntries(IMPLANT_TYPES.map(t => [t.id, t]));
export const IMPLANT_LABELS = IMPLANT_TYPES.map(t => t.label);
/** Removal choice meaning "every implant in situ at this site". */
export const ALL_IMPLANTS = 'All implants at this site';
export const FRACTURE_FIXATION_LABELS = IMPLANT_TYPES.filter(t => t.group === 'fracture_fixation').map(t => t.label);
export const ARTHROPLASTY_LABELS = IMPLANT_TYPES.filter(t => t.group === 'arthroplasty').map(t => t.label);

// ── Outcomes ───────────────────────────────────────────────────────────────

/**
 * Outcome of a previous intervention. The infection terms are kept apart
 * because they lead to different pathways: superficial SSI (CDC/NHSN), deep
 * infection, fracture-related infection (FRI consensus 2018) and
 * periprosthetic joint infection (ICM 2018).
 */
export const OUTCOMES = [
  'Healed / united',
  'Improving',
  'No change',
  'Failed fixation (loosening / breakage / loss of reduction)',
  'Infection — superficial',
  'Infection — deep',
  'Infection — fracture-related (FRI)',
  'Infection — periprosthetic joint (PJI)',
  'Delayed union',
  'Nonunion',
  'Malunion',
  'Re-rupture',
  'Tendon adhesion / stiffness',
  'Joint stiffness',
  'Wound dehiscence',
  'Graft loss',
  'Flap loss (partial / total)',
  'Implant exposure / extrusion',
  'Contracture',
  'Recurrence',
  'Unknown',
] as const;
export type Outcome = typeof OUTCOMES[number];

export const OUT = {
  healed: 'Healed / united', improving: 'Improving', noChange: 'No change',
  failedFixation: 'Failed fixation (loosening / breakage / loss of reduction)',
  ssi: 'Infection — superficial', deep: 'Infection — deep', fri: 'Infection — fracture-related (FRI)', pji: 'Infection — periprosthetic joint (PJI)',
  delayedUnion: 'Delayed union', nonunion: 'Nonunion', malunion: 'Malunion', rerupture: 'Re-rupture', adhesion: 'Tendon adhesion / stiffness',
  stiffness: 'Joint stiffness', dehiscence: 'Wound dehiscence', graftLoss: 'Graft loss', flapLoss: 'Flap loss (partial / total)',
  exposure: 'Implant exposure / extrusion', contracture: 'Contracture', recurrence: 'Recurrence', unknown: 'Unknown',
} as const satisfies Record<string, Outcome>;

/** Outcomes that mean deep infection (FRI / PJI / deep SSI). */
export const DEEP_INFECTION: readonly string[] = [OUT.deep, OUT.fri, OUT.pji];

// ── Where things stand now ─────────────────────────────────────────────────

export const CURRENT_STATES = [
  'Awaiting infection control before definitive surgery',
  'Awaiting soft-tissue healing / cover',
  'Awaiting bony union',
  'Awaiting staged reconstruction',
  'Awaiting implant removal',
  'In rehabilitation / hand therapy',
  'Healed — surveillance only',
  'Not yet decided',
] as const;

export const SIDES = ['Left', 'Right', 'Bilateral', 'Midline', 'Not applicable'] as const;

/** Body regions for the history and the implant register. */
export const SITES = [
  'Head / scalp', 'Face', 'Neck', 'Shoulder', 'Arm / humerus', 'Elbow', 'Forearm', 'Wrist', 'Hand', 'Finger(s) / thumb',
  'Chest wall', 'Breast', 'Abdominal wall', 'Back / spine', 'Pelvis', 'Hip', 'Thigh / femur', 'Knee', 'Leg / tibia', 'Ankle', 'Foot', 'Toe(s)',
  'Perineum / genitalia', 'Lip / palate', 'Other',
] as const;

// ── Dates that are only approximately known ────────────────────────────────

export type DatePrecision = 'day' | 'month' | 'year';
/** "2026-10-12" (day), "2026-10" (month), "2026" (year). */
export interface ApproxDate { value: string; precision: DatePrecision }

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/, MONTH_RE = /^(\d{4})-(\d{2})$/, YEAR_RE = /^(\d{4})$/;

/** A Date for calculations: the day itself, mid-month, or mid-year. Null when unreadable. */
export function approxToDate(d?: ApproxDate | null): Date | null {
  if (!d?.value) return null;
  let m = DAY_RE.exec(d.value);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  m = MONTH_RE.exec(d.value);
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, 15);
  m = YEAR_RE.exec(d.value);
  if (m) return new Date(Number(m[1]), 6, 1);
  return null;
}

/** "12 Oct 2026", "Oct 2026" or "2026"; '' when unknown. */
export function formatApprox(d?: ApproxDate | null): string {
  const date = approxToDate(d);
  if (!date || !d) return '';
  if (DAY_RE.test(d.value)) return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  if (MONTH_RE.test(d.value)) return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });
  return String(date.getFullYear());
}

/** The value keeps only the part its precision names ("2026-10-12" as month → "2026-10"). */
export function normaliseApprox(value: string, precision: DatePrecision): ApproxDate | undefined {
  const v = value.trim();
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(v);
  if (!m) return undefined;
  if (precision === 'year') return { value: m[1], precision };
  if (precision === 'month') return m[2] ? { value: `${m[1]}-${m[2]}`, precision } : undefined;
  return m[2] && m[3] ? { value: `${m[1]}-${m[2]}-${m[3]}`, precision } : undefined;
}

// ── Procedures ─────────────────────────────────────────────────────────────

/**
 * Procedures often done before the patient reaches us, beyond the practice's
 * own fee catalogue (which is plastic / reconstructive and trauma repair).
 * Orthopaedic fixation and arthroplasty names follow AO / BOA usage.
 */
export const PRIOR_PROCEDURES_EXTRA: readonly string[] = [
  'Open reduction and internal fixation (plate and screws)',
  'Intramedullary nailing',
  'External fixation',
  'K-wire fixation',
  'Tension-band wiring',
  'Closed reduction and casting',
  'Total knee arthroplasty',
  'Total hip arthroplasty',
  'Hemiarthroplasty (hip)',
  'Revision arthroplasty',
  'Removal of implants',
  'Debridement, antibiotics and implant retention (DAIR)',
  'Debridement, implant removal and antibiotic cement spacer',
  'Spacer exchange',
  'Antibiotic bead insertion',
  'Bone grafting (autograft)',
  'Corrective osteotomy',
  'Arthrodesis',
  'Flexor tendon repair',
  'Extensor tendon repair',
  'Tenolysis',
  'Hunter rod insertion (stage 1 flexor reconstruction)',
  'Tendon grafting (stage 2 flexor reconstruction)',
  'Tissue expander insertion',
  'Tissue expander removal and flap advancement',
  'Breast implant insertion',
  'Mesh hernia repair',
  'Split-thickness skin graft',
  'Full-thickness skin graft',
  'Local flap',
  'Pedicled flap',
  'Free flap',
  'Wound debridement',
  'Negative-pressure wound therapy',
  'Delayed primary closure',
  'Fasciotomy',
  'Amputation',
  'Cleft lip repair',
  'Cleft palate repair',
  'Alveolar bone graft',
  'Nerve repair',
  'Incision and drainage',
];

/** What kind of procedure a name describes (a name can be more than one). */
export const PROCEDURE_KINDS = [
  'Fracture fixation', 'Arthroplasty', 'Implant removal', 'Antibiotic spacer / beads', 'Debridement', 'Tendon repair',
  'Staged tendon reconstruction', 'Tenolysis', 'Nerve repair', 'Skin graft', 'Flap', 'Tissue expansion', 'Bone graft / osteotomy',
  'Cleft repair', 'Amputation', 'Wound closure', 'Other',
] as const;

const KIND_RULES: Array<[typeof PROCEDURE_KINDS[number], RegExp]> = [
  ['Fracture fixation', /\b(orif|fixation|plat(e|ing)|nail(ing)?|k-?wire|external fix|ex-?fix|screws?|tension.band|cerclage)\b/i],
  ['Arthroplasty', /\b(arthroplasty|replacement|tka|tha|tkr|thr|hemiarthroplasty)\b/i],
  ['Implant removal', /\b(removal of (the )?(implants?|metalwork|hardware|plates?|nails?)|implant removal|remove(d)? (the )?implants?)\b/i],
  ['Antibiotic spacer / beads', /\b(spacer|antibiotic beads?|bead insertion)\b/i],
  ['Debridement', /\bdebrid|\bdair\b/i],
  ['Staged tendon reconstruction', /\b(hunter rod|silicone rod|tendon graft(ing)?|stage [12] flexor)\b/i],
  ['Tenolysis', /\btenolysis\b/i],
  ['Tendon repair', /\b(tendon|tenorrhaphy|fdp|fds|fpl|mallet|central slip)\b/i],
  ['Nerve repair', /\bnerve\b/i],
  ['Skin graft', /\b(skin graft|stsg|ftsg|split.thickness|full.thickness|grafting)\b/i],
  ['Flap', /\bflap\b/i],
  ['Tissue expansion', /\bexpander|expansion\b/i],
  ['Bone graft / osteotomy', /\b(bone graft|osteotomy|arthrodesis)\b/i],
  ['Cleft repair', /\b(cleft|palat|cheilo|alveolar)\b/i],
  ['Amputation', /\bamputat/i],
  ['Wound closure', /\b(closure|suture|laceration repair)\b/i],
];

export function procedureKinds(name?: string | null): string[] {
  const s = String(name || '');
  if (!s.trim()) return [];
  const out = KIND_RULES.filter(([, re]) => re.test(s)).map(([k]) => k as string);
  // "Tendon graft" is staged reconstruction, not skin grafting.
  if (out.includes('Staged tendon reconstruction')) return out.filter(k => k !== 'Skin graft' && k !== 'Tendon repair');
  return out.length ? out : ['Other'];
}
