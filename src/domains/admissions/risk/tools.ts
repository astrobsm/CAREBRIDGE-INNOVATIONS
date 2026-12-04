/**
 * The admission's item-based risk tools that are not already in the app
 * (Caprini, Braden and MUST keep their own components and engines). Pure.
 *
 * Each tool is a list of items; each item has options with a score; the
 * total is the sum. `band` turns the total into a risk band with the plan.
 * Every tool states its basis and thresholds; where the app's thresholds are
 * a unit choice rather than the source's, the text says so.
 */

export type ItemToolId = 'paedVte' | 'bradenQ' | 'neonatalSkin' | 'strongKids' | 'mnaSf' | 'morse' | 'humptyDumpty';
export type RiskDomain = 'vte' | 'pressure' | 'nutrition' | 'falls';
export type Severity = 'low' | 'moderate' | 'high';

export interface ToolOption { value: number; label: string }
export interface ToolItem { id: string; label: string; help?: string; options: ToolOption[] }

export interface ToolBand {
  /** Short band name shown to staff ("High risk"). */
  label: string;
  severity: Severity;
  recommendations: string[];
}

export interface ToolContext { ageYears?: number | null; ageMonths?: number | null }

export interface ItemTool {
  id: ItemToolId;
  domain: RiskDomain;
  name: string;
  /** For which ages. */
  ages: string;
  /** The source, in a sentence. */
  basis: string;
  /** The cut-offs used, in a sentence. */
  thresholds: string;
  /** Higher total = higher risk (most), or lower total = higher risk (Braden Q, MNA-SF). */
  direction: 'higher_worse' | 'lower_worse';
  items: ToolItem[];
  band: (score: number, ctx: ToolContext) => ToolBand;
}

const yn = (points: number): ToolOption[] => [{ value: 0, label: 'No' }, { value: points, label: `Yes (+${points})` }];

// ── Paediatric VTE ─────────────────────────────────────────────────────────
/**
 * A structured risk-factor assessment, NOT a validated score. The factors
 * are those of the Children's Hospital-Acquired Thrombosis (CHAT) model
 * (Jaffray et al., Blood 2020: central venous catheter, ICU stay, immobility,
 * infection, malignancy, …) and the ASH 2018 guideline on paediatric VTE
 * (Monagle et al., Blood Adv 2018). Pharmacological prophylaxis is reserved
 * for high-risk ADOLESCENTS, after senior / paediatric haematology review —
 * expert consensus and local paediatric guidelines (e.g. Royal Children's
 * Hospital Melbourne); routine prophylaxis is not recommended in younger
 * children (ASH 2018). Points (major 2, minor 1) and bands (0–1 low, 2–3
 * moderate, 4+ high) are the unit's: owner to confirm.
 */
export const PAED_VTE: ItemTool = {
  id: 'paedVte', domain: 'vte', name: 'Paediatric VTE risk factors', ages: 'Under 18 years', direction: 'higher_worse',
  basis: 'Risk factors from the CHAT model (Jaffray et al., Blood 2020) and the ASH 2018 paediatric VTE guideline (Monagle et al.). A structured risk-factor count, not a validated score.',
  thresholds: 'Major factors 2, minor 1. 0–1 low, 2–3 moderate, 4 or more high (unit thresholds — owner to confirm). Drug prophylaxis only for high-risk adolescents (13+) after senior review.',
  items: [
    { id: 'cvc', label: 'Central venous catheter (including PICC)', options: yn(2) },
    { id: 'previousVte', label: 'Previous DVT / PE', options: yn(2) },
    { id: 'thrombophilia', label: 'Known thrombophilia', options: yn(2) },
    { id: 'malignancy', label: 'Active cancer', options: yn(2) },
    { id: 'majorSurgeryTrauma', label: 'Major surgery (over 45 minutes), major trauma, lower-limb or pelvic fracture, or spinal cord injury', options: yn(2) },
    { id: 'immobility', label: 'Immobile for 72 hours or more (bed-bound, traction, sedated)', options: yn(2) },
    { id: 'infection', label: 'Infection or sepsis', options: yn(1) },
    { id: 'obesity', label: 'Obesity (BMI at or above the 95th centile)', options: yn(1) },
    { id: 'oestrogen', label: 'Oestrogen (combined pill)', options: yn(1) },
    { id: 'inflammatory', label: 'Inflammatory disease (IBD, SLE, juvenile arthritis)', options: yn(1) },
    { id: 'cardiac', label: 'Heart disease (congenital heart disease, heart failure)', options: yn(1) },
    { id: 'nephrotic', label: 'Nephrotic syndrome or severe dehydration', options: yn(1) },
    { id: 'icu', label: 'Intensive or high-dependency care', options: yn(1) },
    { id: 'adolescent', label: 'Adolescent (13 years or over, or post-pubertal)', help: 'Filled from the age.', options: yn(1) },
  ],
  band: (score, ctx) => {
    const adolescent = (ctx.ageYears ?? 0) >= 13;
    if (score <= 1) return { label: 'Low risk', severity: 'low', recommendations: [
      'Early mobilisation and play out of bed',
      'Keep well hydrated',
      'No drug prophylaxis: most children need mobilisation and hydration only',
      'Reassess if the child becomes immobile, has major surgery or a central line',
    ] };
    if (score <= 3) return { label: 'Moderate risk', severity: 'moderate', recommendations: [
      'Early mobilisation; physiotherapy if slow to mobilise',
      'Keep well hydrated',
      adolescent ? 'Mechanical prophylaxis (properly fitted stockings or intermittent pneumatic compression) where the legs fit the devices' : 'Mechanical prophylaxis only where a correctly sized device exists',
      'Remove central lines as soon as they are not needed',
      'No routine drug prophylaxis; review daily',
    ] };
    return { label: 'High risk', severity: 'high', recommendations: adolescent ? [
      'Senior / paediatric haematology review today',
      'Consider weight-based LMWH prophylaxis (e.g. enoxaparin) if there is no bleeding risk — adolescents only',
      'Mechanical prophylaxis as well, where the devices fit',
      'Early mobilisation, hydration; remove central lines as soon as possible',
      'Check platelets and bleeding risk before any drug prophylaxis',
    ] : [
      'Senior / paediatric haematology review: drug prophylaxis is NOT routine under 13 (ASH 2018)',
      'Mechanical prophylaxis only where a correctly sized device exists',
      'Early mobilisation, hydration; remove central lines as soon as possible',
      'Watch for limb swelling, line-related thrombosis and unexplained breathlessness',
    ] };
  },
};

// ── Braden Q ───────────────────────────────────────────────────────────────
/**
 * Braden Q (Quigley & Curley, J Soc Pediatr Nurs 1996), 21 days to 8 years:
 * the six Braden subscales adapted for children plus tissue perfusion and
 * oxygenation, each 1–4, total 7–28, lower = higher risk. Curley et al.
 * (Nurs Res 2003) validated a cut-off of 16 or less = at risk. The split at
 * 12 (high) mirrors the adult Braden and is the unit's: owner to confirm.
 * Item ids match the admission Braden component, so comorbidity pre-fills
 * apply to both.
 */
export const BRADEN_Q: ItemTool = {
  id: 'bradenQ', domain: 'pressure', name: 'Braden Q (paediatric pressure injury)', ages: '21 days to under 8 years', direction: 'lower_worse',
  basis: 'Braden Q (Quigley & Curley 1996); cut-off validated by Curley et al., Nursing Research 2003.',
  thresholds: 'Total 7–28. 16 or less at risk (Curley 2003); 12 or less high risk (unit split mirroring the adult Braden — owner to confirm).',
  items: [
    { id: 'mobility', label: 'Mobility — ability to change and control body position', options: [
      { value: 1, label: '1 Completely immobile' }, { value: 2, label: '2 Very limited' }, { value: 3, label: '3 Slightly limited' }, { value: 4, label: '4 No limitation' }] },
    { id: 'activity', label: 'Activity — degree of physical activity', options: [
      { value: 1, label: '1 Bedfast' }, { value: 2, label: '2 Chairfast' }, { value: 3, label: '3 Walks occasionally' }, { value: 4, label: '4 Too young to walk, or walks frequently' }] },
    { id: 'sensory-perception', label: 'Sensory perception — responds to pressure-related discomfort in a developmentally appropriate way', options: [
      { value: 1, label: '1 Completely limited' }, { value: 2, label: '2 Very limited' }, { value: 3, label: '3 Slightly limited' }, { value: 4, label: '4 No impairment' }] },
    { id: 'moisture', label: 'Moisture — skin exposed to moisture', options: [
      { value: 1, label: '1 Constantly moist' }, { value: 2, label: '2 Very moist' }, { value: 3, label: '3 Occasionally moist' }, { value: 4, label: '4 Rarely moist' }] },
    { id: 'friction-shear', label: 'Friction and shear', options: [
      { value: 1, label: '1 Significant problem (spasticity, contractures, agitation)' }, { value: 2, label: '2 Problem' }, { value: 3, label: '3 Potential problem' }, { value: 4, label: '4 No apparent problem' }] },
    { id: 'nutrition', label: 'Nutrition — usual food intake', options: [
      { value: 1, label: '1 Very poor (nil by mouth / clear fluids / IV over 5 days, or albumin under 25 g/L)' }, { value: 2, label: '2 Inadequate' }, { value: 3, label: '3 Adequate' }, { value: 4, label: '4 Excellent' }] },
    { id: 'tissue-perfusion', label: 'Tissue perfusion and oxygenation', options: [
      { value: 1, label: '1 Extremely compromised (hypotensive, or does not tolerate position changes)' },
      { value: 2, label: '2 Compromised (normotensive; SpO₂ under 95%, or Hb under 10 g/dL, or capillary refill over 2 s; pH under 7.40)' },
      { value: 3, label: '3 Adequate (normotensive; SpO₂ may be under 95%, Hb under 10 or refill over 2 s; pH normal)' },
      { value: 4, label: '4 Excellent (normotensive, SpO₂ over 95%, normal Hb, refill under 2 s)' }] },
  ],
  band: (score) => {
    if (score <= 12) return { label: 'High risk', severity: 'high', recommendations: [
      'Pressure-redistributing surface sized for the child',
      'Reposition at least 2-hourly; document',
      'Check skin under every device (probes, splints, tubes, masks) every shift and move probes regularly',
      'Moisture management; barrier cream for nappy area',
      'Dietitian review',
    ] };
    if (score <= 16) return { label: 'At risk', severity: 'moderate', recommendations: [
      'Reposition 2–4-hourly; encourage movement and play',
      'Check skin under every device every shift',
      'Keep skin clean and dry',
      'Reassess daily and with any change',
    ] };
    return { label: 'Low risk', severity: 'low', recommendations: [
      'Routine skin checks; devices are the commonest cause of pressure injury in children',
      'Reassess daily and with any change',
    ] };
  },
};

// ── Neonatal skin check ────────────────────────────────────────────────────
/**
 * Under 21 days. NOT a validated score. The Neonatal Skin Risk Assessment
 * Scale (NSRAS, Huffines & Logsdon 1997) is the usual tool, but published
 * descriptions disagree on its scoring direction, so it is not built in
 * (owner to confirm the unit's neonatal tool). This check counts the risk
 * domains of the NSRAS (gestation, mental state, mobility, activity,
 * nutrition, moisture) plus devices — the leading cause of neonatal pressure
 * injury (NPIAP/EPUAP 2019; Braden QD, Curley 2018). Any factor = at risk.
 */
export const NEONATAL_SKIN: ItemTool = {
  id: 'neonatalSkin', domain: 'pressure', name: 'Neonatal skin and device check', ages: 'Under 21 days', direction: 'higher_worse',
  basis: 'Risk domains of the Neonatal Skin Risk Assessment Scale (Huffines & Logsdon 1997) and device-related risk (NPIAP/EPUAP 2019; Braden QD, Curley 2018). Not a validated score: NSRAS is not built in until the unit confirms its version.',
  thresholds: 'Count of factors: 0 low, 1–2 at risk, 3 or more high (unit thresholds — owner to confirm).',
  items: [
    { id: 'preterm', label: 'Born before 33 weeks, or corrected age under 37 weeks', options: yn(1) },
    { id: 'devices', label: 'Any medical device on the skin (CPAP / nasal prongs, tube, probe, IV line, splint)', options: yn(1) },
    { id: 'immobile', label: 'Sedated, paralysed or unable to move', options: yn(1) },
    { id: 'oedema', label: 'Oedema', options: yn(1) },
    { id: 'moisture', label: 'Skin often wet (stool, urine, humidity, phototherapy sweating)', options: yn(1) },
    { id: 'poorPerfusion', label: 'Poor perfusion (shock, inotropes) or low oxygen saturations', options: yn(1) },
    { id: 'nilByMouth', label: 'Nil by mouth or on parenteral nutrition', options: yn(1) },
  ],
  band: (score) => {
    if (score >= 3) return { label: 'High risk', severity: 'high', recommendations: [
      'Gel or pressure-redistributing positioning aids',
      'Check and reposition every device, probe and prong every 2–4 hours',
      'Change position 2–4-hourly as the baby tolerates',
      'Gentle skin care: no adhesive removers that strip skin; silicone tapes',
    ] };
    if (score >= 1) return { label: 'At risk', severity: 'moderate', recommendations: [
      'Check skin under devices every care time',
      'Rotate probe sites; pad under tubing',
      'Keep skin clean and dry',
    ] };
    return { label: 'Low risk', severity: 'low', recommendations: ['Routine skin checks at each care time'] };
  },
};

// ── STRONGkids ─────────────────────────────────────────────────────────────
/**
 * STRONGkids (Hulst et al., Clin Nutr 2010), 1 month to 18 years. Four
 * items, total 0–5: 0 low, 1–3 medium, 4–5 high. The plan is the source's.
 */
export const STRONG_KIDS: ItemTool = {
  id: 'strongKids', domain: 'nutrition', name: 'STRONGkids (paediatric nutrition screen)', ages: '1 month to 18 years', direction: 'higher_worse',
  basis: 'STRONGkids (Hulst et al., Clinical Nutrition 2010).',
  thresholds: 'Total 0–5: 0 low, 1–3 medium, 4–5 high risk (Hulst 2010).',
  items: [
    { id: 'subjective', label: 'Poor nutritional status on clinical look (wasting, loss of fat or muscle, hollow face)', options: yn(1) },
    { id: 'highRiskDisease', label: 'An illness with a risk of malnutrition, or major surgery expected', help: 'E.g. cancer, chronic heart, kidney or liver disease, IBD, HIV, burns, prematurity, cerebral palsy, cleft, trauma.', options: yn(2) },
    { id: 'intake', label: 'Diarrhoea (5+ a day) or vomiting (more than 3 a day), poor intake for some days, already on nutritional support, or cannot eat enough because of pain', options: yn(1) },
    { id: 'weight', label: 'Weight loss, or no weight gain (under 1 year), in recent weeks or months', options: yn(1) },
  ],
  band: (score) => {
    if (score >= 4) return { label: 'High risk', severity: 'high', recommendations: [
      'Doctor and dietitian review for a full assessment and an individual nutrition plan',
      'Start oral nutritional supplements until the review',
      'Weigh twice a week; plot on the growth chart',
    ] };
    if (score >= 1) return { label: 'Medium risk', severity: 'moderate', recommendations: [
      'Consider nutritional intervention; doctor to review',
      'Weigh twice a week; plot on the growth chart',
      'Rescreen after one week',
    ] };
    return { label: 'Low risk', severity: 'low', recommendations: ['No intervention needed; weigh weekly', 'Rescreen weekly'] };
  },
};

// ── MNA-SF ─────────────────────────────────────────────────────────────────
/**
 * Mini Nutritional Assessment – Short Form (Rubenstein et al. 2001; revised
 * Kaiser et al., J Nutr Health Aging 2009), 65 and over. Six items, 0–14:
 * 12–14 normal, 8–11 at risk, 0–7 malnourished. Calf circumference replaces
 * BMI when BMI cannot be measured.
 */
export const MNA_SF: ItemTool = {
  id: 'mnaSf', domain: 'nutrition', name: 'MNA-SF (older adults)', ages: '65 years and over', direction: 'lower_worse',
  basis: 'Mini Nutritional Assessment – Short Form (Kaiser et al., J Nutr Health Aging 2009).',
  thresholds: 'Total 0–14: 12–14 normal, 8–11 at risk, 0–7 malnourished (Kaiser 2009).',
  items: [
    { id: 'intakeDecline', label: 'Food intake fallen over the past 3 months (appetite, digestion, chewing or swallowing)', options: [
      { value: 0, label: '0 Severe decrease' }, { value: 1, label: '1 Moderate decrease' }, { value: 2, label: '2 No decrease' }] },
    { id: 'weightLoss', label: 'Weight loss in the past 3 months', options: [
      { value: 0, label: '0 More than 3 kg' }, { value: 1, label: '1 Does not know' }, { value: 2, label: '2 1–3 kg' }, { value: 3, label: '3 None' }] },
    { id: 'mobility', label: 'Mobility', options: [
      { value: 0, label: '0 Bed- or chair-bound' }, { value: 1, label: '1 Out of bed but does not go out' }, { value: 2, label: '2 Goes out' }] },
    { id: 'stress', label: 'Psychological stress or acute illness in the past 3 months', options: [
      { value: 0, label: '0 Yes' }, { value: 2, label: '2 No' }] },
    { id: 'neuropsych', label: 'Neuropsychological problems', options: [
      { value: 0, label: '0 Severe dementia or depression' }, { value: 1, label: '1 Mild dementia' }, { value: 2, label: '2 None' }] },
    { id: 'bmiOrCalf', label: 'BMI (kg/m²) — or calf circumference if BMI cannot be measured', options: [
      { value: 0, label: '0 BMI under 19 (or calf under 31 cm)' }, { value: 1, label: '1 BMI 19 to under 21' }, { value: 2, label: '2 BMI 21 to under 23' }, { value: 3, label: '3 BMI 23 or more (or calf 31 cm or more)' }] },
  ],
  band: (score) => {
    if (score <= 7) return { label: 'Malnourished', severity: 'high', recommendations: [
      'Dietitian review; full nutritional assessment',
      'Oral nutritional supplements; food record chart',
      'Weigh weekly',
    ] };
    if (score <= 11) return { label: 'At risk of malnutrition', severity: 'moderate', recommendations: [
      'Food record chart for 3 days; encourage snacks and fortified food',
      'Weigh weekly; dietitian if intake stays poor',
    ] };
    return { label: 'Normal nutritional status', severity: 'low', recommendations: ['Rescreen weekly while an inpatient'] };
  },
};

// ── Morse Fall Scale ───────────────────────────────────────────────────────
/**
 * Morse Fall Scale (Morse, Morse & Tylko 1989), adults. Six items, 0–125.
 * Bands 0–24 low, 25–44 moderate, 45+ high — the cut-offs most hospitals
 * use; Morse herself advises each unit to set its own (Morse 2009).
 */
export const MORSE: ItemTool = {
  id: 'morse', domain: 'falls', name: 'Morse Fall Scale', ages: 'Adults (18 and over)', direction: 'higher_worse',
  basis: 'Morse Fall Scale (Morse, Morse & Tylko, Can J Aging 1989).',
  thresholds: 'Total 0–125: 0–24 low, 25–44 moderate, 45 or more high (common cut-offs; Morse advises each unit to set its own).',
  items: [
    { id: 'history', label: 'History of falling (this admission or in the past 3 months)', options: [{ value: 0, label: 'No' }, { value: 25, label: 'Yes (+25)' }] },
    { id: 'secondaryDiagnosis', label: 'More than one medical diagnosis', options: [{ value: 0, label: 'No' }, { value: 15, label: 'Yes (+15)' }] },
    { id: 'ambulatoryAid', label: 'Walking aid', options: [
      { value: 0, label: 'None, bed rest, or nurse assists (0)' }, { value: 15, label: 'Crutches, stick or frame (+15)' }, { value: 30, label: 'Holds on to furniture (+30)' }] },
    { id: 'ivAccess', label: 'IV line or cannula (heparin lock)', options: [{ value: 0, label: 'No' }, { value: 20, label: 'Yes (+20)' }] },
    { id: 'gait', label: 'Gait', options: [
      { value: 0, label: 'Normal, bed rest or wheelchair (0)' }, { value: 10, label: 'Weak (+10)' }, { value: 20, label: 'Impaired (+20)' }] },
    { id: 'mentalStatus', label: 'Mental status', options: [
      { value: 0, label: 'Knows own ability (0)' }, { value: 15, label: 'Overestimates or forgets limits (+15)' }] },
  ],
  band: (score) => {
    if (score >= 45) return { label: 'High falls risk', severity: 'high', recommendations: [
      'Falls bundle: bed at lowest height, brakes on, call bell and belongings within reach',
      'Supervise or assist all mobilising and toileting',
      'Non-slip footwear; clear the floor; night light',
      'Review sedating and blood-pressure-lowering medicines',
      'Falls-risk sign at the bed; reassess daily and after any fall',
    ] };
    if (score >= 25) return { label: 'Moderate falls risk', severity: 'moderate', recommendations: [
      'Standard falls precautions; assist with mobilising if unsteady',
      'Non-slip footwear; call bell within reach',
      'Review medicines that cause drowsiness or dizziness',
    ] };
    return { label: 'Low falls risk', severity: 'low', recommendations: ['Standard safety; reassess if the condition or medicines change'] };
  },
};

// ── Humpty Dumpty ──────────────────────────────────────────────────────────
/**
 * Humpty Dumpty Falls Scale (Hill-Rodriguez et al., J Pediatr Nurs 2009),
 * paediatric inpatients. Seven items, total 7–23: 7–11 low, 12+ high.
 */
export const HUMPTY_DUMPTY: ItemTool = {
  id: 'humptyDumpty', domain: 'falls', name: 'Humpty Dumpty Falls Scale', ages: 'Under 18 years', direction: 'higher_worse',
  basis: 'Humpty Dumpty Falls Scale (Hill-Rodriguez et al., Journal of Pediatric Nursing 2009).',
  thresholds: 'Total 7–23: 7–11 low risk, 12 or more high risk (Hill-Rodriguez 2009).',
  items: [
    { id: 'age', label: 'Age', help: 'Filled from the date of birth.', options: [
      { value: 4, label: 'Under 3 years (4)' }, { value: 3, label: '3 to under 7 years (3)' }, { value: 2, label: '7 to under 13 years (2)' }, { value: 1, label: '13 years and over (1)' }] },
    { id: 'gender', label: 'Sex', help: 'Filled from the record.', options: [{ value: 2, label: 'Male (2)' }, { value: 1, label: 'Female (1)' }] },
    { id: 'diagnosis', label: 'Diagnosis', options: [
      { value: 4, label: 'Neurological (4)' },
      { value: 3, label: 'Altered oxygenation: respiratory, dehydration, anaemia, anorexia, fainting / dizziness (3)' },
      { value: 2, label: 'Psychological or behavioural (2)' }, { value: 1, label: 'Other (1)' }] },
    { id: 'cognitive', label: 'Cognitive impairment', options: [
      { value: 3, label: 'Not aware of own limits (3)' }, { value: 2, label: 'Forgets limits (2)' }, { value: 1, label: 'Knows own ability (1)' }] },
    { id: 'environment', label: 'Environment', options: [
      { value: 4, label: 'History of falls, or infant / toddler placed in a bed (4)' },
      { value: 3, label: 'Uses assistive devices, or infant / toddler in a cot; furniture, lighting (3)' },
      { value: 2, label: 'Placed in a bed (2)' }, { value: 1, label: 'Outpatient area (1)' }] },
    { id: 'surgery', label: 'Response to surgery, sedation or anaesthesia', options: [
      { value: 3, label: 'Within 24 hours (3)' }, { value: 2, label: 'Within 48 hours (2)' }, { value: 1, label: 'More than 48 hours, or none (1)' }] },
    { id: 'medication', label: 'Medicines: sedatives, hypnotics, barbiturates, phenothiazines, antidepressants, laxatives / diuretics, opioids', options: [
      { value: 3, label: 'Two or more of these (3)' }, { value: 2, label: 'One of these (2)' }, { value: 1, label: 'Other medicines or none (1)' }] },
  ],
  band: (score) => {
    if (score >= 12) return { label: 'High falls risk', severity: 'high', recommendations: [
      'Cot sides up / bed at lowest height; a parent or nurse with the child when out of bed',
      'Falls-risk sign at the bed; non-slip footwear',
      'Teach parents: never leave an infant on a raised surface',
      'Review sedating medicines; reassess daily and after surgery or sedation',
    ] };
    return { label: 'Low falls risk', severity: 'low', recommendations: [
      'Standard safety: cot sides up, call bell, safe environment',
      'Orientate the child and parents to the ward',
    ] };
  },
};

export const ITEM_TOOLS: Record<ItemToolId, ItemTool> = {
  paedVte: PAED_VTE, bradenQ: BRADEN_Q, neonatalSkin: NEONATAL_SKIN, strongKids: STRONG_KIDS, mnaSf: MNA_SF, morse: MORSE, humptyDumpty: HUMPTY_DUMPTY,
};

export type ToolAnswers = Record<string, number>;

export interface ItemToolScore {
  score: number;
  complete: boolean;
  missing: string[];
  /** Present only when every item is answered. */
  band?: ToolBand;
}

/** The total and band. An item that is not answered keeps the band away (yes/no items left blank are not "No"). */
export function scoreItemTool(tool: ItemTool, answers: ToolAnswers, ctx: ToolContext = {}): ItemToolScore {
  let score = 0;
  const missing: string[] = [];
  for (const item of tool.items) {
    const v = answers[item.id];
    if (v == null || !item.options.some(o => o.value === v)) { missing.push(item.id); continue; }
    score += v;
  }
  const complete = missing.length === 0;
  return { score, complete, missing, ...(complete ? { band: tool.band(score, ctx) } : {}) };
}

/** The lowest and highest possible totals. */
export function toolRange(tool: ItemTool): [number, number] {
  let lo = 0; let hi = 0;
  for (const i of tool.items) {
    const vs = i.options.map(o => o.value);
    lo += Math.min(...vs); hi += Math.max(...vs);
  }
  return [lo, hi];
}
