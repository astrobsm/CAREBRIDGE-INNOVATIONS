/**
 * Small builders the condition templates share, so every template writes its
 * questions and plan lines the same way.
 */
import type { Question } from '../../clerking/types';
import type { PlanMedication } from '../types';
import type { AnticipatedComplication, ComplicationSeverity, FollowUpItem, TemplateLine } from './types';
import { patientText } from '../../../patient-pack/locale/en';

export const P = patientText.plan;
export const YNU = ['Yes', 'No', 'Unknown'];
const NE = 'Not examined';

export const sel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'select', options, ...extra });
export const multi = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'multiselect', options, ...extra });
export const numQ = (id: string, label: string, unit: string, extra: Partial<Question> = {}): Question =>
  ({ id, label, type: 'number', unit, ...extra });
export const text = (id: string, label: string, extra: Partial<Question> = {}): Question => ({ id, label, type: 'text', ...extra });
/** An examination finding: "Not examined" is always offered. */
export const exSel = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  sel(id, label, [...options, NE], extra);
export const exMulti = (id: string, label: string, options: string[], extra: Partial<Question> = {}): Question =>
  multi(id, label, [...options, NE], extra);

type Opts = Partial<Omit<TemplateLine, 'id' | 'section' | 'text'>>;

export const problem = (id: string, text: string, o: Opts = {}): TemplateLine => ({ id: `pr:${id}`, section: 'problems', text, ...o });
export const inv = (id: string, text: string, why: string, o: Opts & { testId?: string; analytes?: string[]; options?: string[] } = {}): TemplateLine => {
  const { testId, analytes, options, ...rest } = o;
  return {
    id: `inv:${id}`, section: 'investigations', text, why,
    test: { id: testId ?? id, analytes, qualitative: analytes?.length ? undefined : { options } },
    patient: rest.patient ?? (P.tests as Record<string, string>)[testId ?? id],
    ...rest,
  };
};
export const med = (id: string, m: PlanMedication, o: Opts = {}): TemplateLine => ({
  id: `med:${id}`, section: 'medications', text: `${m.drug} ${m.dose} ${m.route} ${m.frequency}${m.duration ? `, ${m.duration}` : ''}`.replace(/\s+/g, ' ').trim(),
  medication: m, ...o,
});
export const proc = (id: string, text: string, why: string, o: Opts = {}): TemplateLine => ({ id: `proc:${id}`, section: 'procedures', text, why, ...o });
export const counsel = (id: string, text: string, o: Opts = {}): TemplateLine => ({ id: `co:${id}`, section: 'counselling', text, patient: o.patient ?? text, ...o });
export const monitor = (id: string, text: string, o: Opts = {}): TemplateLine => ({ id: `mon:${id}`, section: 'monitoring', text, ...o });
export const followUp = (id: string, when: string, purpose: string, days: number | undefined, o: Opts = {}): TemplateLine => ({
  id: `fu:${id}`, section: 'follow_up', text: `${when}: ${purpose}`, followUp: { when, purpose, days }, ...o,
});
export const refer = (id: string, text: string, why: string, o: Opts = {}): TemplateLine => ({ id: `ref:${id}`, section: 'referrals', text, why, ...o });

/** Every counselling point of a condition's locale entry, as lines. */
export const counselAll = (prefix: string, points: readonly string[]): TemplateLine[] =>
  points.map((t, i) => counsel(`${prefix}${i + 1}`, t));

/** Days from now until the child reaches `months` of age (at least `min`). */
export function daysUntilAgeMonths(ageMonths: number | null, months: number, min = 14): number | undefined {
  if (ageMonths == null) return undefined;
  return Math.max(min, Math.round((months - ageMonths) * 30.4));
}

export const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : v == null || v === '' ? [] : [String(v)]);

// ── Anticipated complications and follow-up items (data only) ─────────────

/** A complication to screen for at follow-up. */
export const comp = (id: string, name: string, severity: ComplicationSeverity, when: string | undefined, watchFor: string[], action: string): AnticipatedComplication =>
  ({ id, name, watchFor, severity, action, ...(when ? { when } : {}) });
/** A follow-up item: a measurement (with unit), a yes/no or listed check, a score, or a question. */
export const fuMeasure = (id: string, label: string, unit?: string): FollowUpItem => ({ id, label, kind: 'measure', ...(unit ? { unit } : {}) });
export const fuCheck = (id: string, label: string, options?: string[]): FollowUpItem => ({ id, label, kind: 'check', ...(options ? { options } : {}) });
export const fuScore = (id: string, label: string, unit?: string): FollowUpItem => ({ id, label, kind: 'score', ...(unit ? { unit } : {}) });
export const fuAsk = (id: string, label: string, options?: string[]): FollowUpItem => ({ id, label, kind: 'question', ...(options ? { options } : {}) });

/** Follow-up items many conditions share (same id, so they deduplicate across conditions). */
export const FU = {
  woundArea: fuMeasure('wound_area', 'Wound area (length × width)', 'cm²'),
  woundDepth: fuMeasure('wound_depth', 'Wound depth', 'cm'),
  granulation: fuMeasure('wound_granulation_pct', 'Granulation tissue in the wound bed', '%'),
  slough: fuMeasure('wound_slough_pct', 'Slough / necrosis in the wound bed', '%'),
  exudate: fuCheck('wound_exudate', 'Exudate', ['None / low', 'Moderate', 'Heavy']),
  infection: fuCheck('wound_infection_signs', 'Signs of infection', ['None', 'Local (redness, warmth, pus)', 'Spreading', 'Systemic']),
  photo: fuCheck('wound_photo', 'Standardised wound photograph taken', ['Yes', 'No']),
  pain: fuScore('pain_score', 'Pain score (0–10)', '/10'),
  temperature: fuMeasure('temperature', 'Temperature', '°C'),
  weight: fuMeasure('weight', 'Weight', 'kg'),
  glucose: fuMeasure('capillary_glucose', 'Capillary glucose', 'mmol/L'),
  hba1c: fuMeasure('hba1c', 'HbA1c (when due, every 3 months)', '%'),
  neurovascular: fuCheck('neurovascular_status', 'Distal neurovascular status (colour, capillary refill, pulses, sensation, movement)', ['Intact', 'Impaired']),
  scarQuality: fuCheck('scar_quality', 'Scar quality', ['Flat, pale, supple', 'Red / raised (hypertrophic)', 'Keloid', 'Contracted', 'Unstable / ulcerated']),
  itch: fuScore('itch_score', 'Itch (0–10)', '/10'),
  rom: fuMeasure('range_of_motion', 'Range of motion at the affected joint (goniometer)', '°'),
  sutures: fuCheck('sutures_removed', 'Sutures removed / wound healed', ['Healed, sutures out', 'Healing, sutures still in', 'Gaping / not healed']),
  adherence: fuCheck('treatment_adherence', 'Adherence to the agreed treatment (dressings, splint, medicines)', ['Good', 'Partial', 'Poor']),
  histology: fuCheck('histology_result', 'Histology result reviewed and margins documented', ['Reviewed — clear', 'Reviewed — involved / close', 'Awaited']),
  returnToFunction: fuAsk('return_to_function', 'Back to work / school / normal activities', ['Yes', 'Partly', 'No']),
  graftTake: fuMeasure('graft_take_pct', 'Graft take', '%'),
  splint: fuCheck('splint_check', 'Splint / cast fit and use', ['Correct and worn', 'Loose / wrong position', 'Not worn']),
  scarRecurrence: fuCheck('scar_recurrence', 'Scar and surrounding skin (local recurrence / in-transit nodules)', ['Clear', 'Suspicious nodule']),
  nodes: fuCheck('regional_nodes', 'Draining lymph node basin', ['Not palpable', 'Palpable node']),
  probeToBone: fuCheck('probe_to_bone', 'Probe-to-bone', ['Negative', 'Positive']),
  footPulses: fuCheck('foot_pulses', 'Foot pulses (dorsalis pedis / posterior tibial)', ['Both palpable', 'One palpable', 'None palpable']),
  abpi: fuMeasure('abpi', 'ABPI (repeat at least every 3–6 months while in compression)'),
  penMargin: fuCheck('redness_vs_margin', 'Redness compared with the pen-marked margin', ['Inside the mark (receding)', 'At the mark', 'Beyond the mark']),
  rabiesDoses: fuCheck('rabies_doses', 'Rabies vaccine doses on schedule (animal bite)', ['Up to date', 'Missed dose', 'Not applicable']),
  tetanusGiven: fuCheck('tetanus_given', 'Tetanus vaccine / immunoglobulin given as planned', ['Yes', 'No', 'Not needed']),
  compressionWorn: fuCheck('compression_worn', 'Compression worn daily', ['Yes', 'Partly', 'No']),
  urineOutput: fuMeasure('urine_output', 'Urine output', 'mL/kg/h'),
};

/** Complications many conditions share (same id, so they deduplicate across conditions). */
export const CX = {
  woundInfection: comp('wound_infection', 'Wound / surgical site infection', 'urgent', 'days 3–10',
    ['Increasing pain, redness or swelling', 'Pus or offensive discharge', 'Fever', 'Spreading erythema beyond 2 cm'],
    'Open and drain any collection, swab / culture, antibiotics per local guideline; escalate if spreading or systemic'),
  dehiscence: comp('wound_dehiscence', 'Wound dehiscence', 'urgent', 'days 5–14',
    ['Wound edges separating', 'Serous or purulent discharge from the wound', 'Exposed deep structures'],
    'Look for infection and tension; dress and let heal by secondary intention, or debride and resuture / NPWT'),
  haematoma: comp('haematoma', 'Haematoma', 'urgent', 'first 24–48 h',
    ['Expanding, tense swelling', 'Bruising and increasing pain', 'Blood soaking the dressing'],
    'Pressure; return to theatre for evacuation if expanding or threatening a flap / graft; check anticoagulants'),
  hypertrophicScar: comp('hypertrophic_scar', 'Hypertrophic scar / keloid', 'routine', 'weeks 6–12 onwards',
    ['Raised, red, itchy scar within the wound borders', 'Growth beyond the wound edges (keloid)'],
    'Silicone, pressure, massage and sun protection; intralesional triamcinolone for persistent hypertrophy or keloid'),
  digitIschaemia: comp('digit_ischaemia', 'Digit / flap ischaemia', 'emergency', 'first 24 h',
    ['Pale or blue digit', 'Capillary refill over 2 s', 'Cold, tense or tight dressing'],
    'Loosen the dressing and elevate at once; return to theatre if perfusion does not recover'),
  crps: comp('crps', 'Complex regional pain syndrome', 'urgent', 'weeks 2–8',
    ['Pain out of proportion', 'Swelling, colour and temperature change', 'Stiffness, shiny skin, allodynia'],
    'Early hand therapy, analgesia, refer to pain team; do not immobilise further'),
  stiffness: comp('joint_stiffness', 'Joint stiffness / adhesions', 'routine', 'weeks 2–12',
    ['Reduced active range of motion', 'Fixed flexion', 'Tendon not gliding'],
    'Hand therapy / physiotherapy; splinting; tenolysis or release if it plateaus'),
  vte: comp('vte', 'Venous thromboembolism', 'emergency', 'weeks 1–6',
    ['Calf pain or swelling', 'Breathlessness, chest pain, tachycardia', 'Low oxygen saturation'],
    'Duplex / CTPA per local pathway; anticoagulate per guideline'),
  marginInvolved: comp('margin_involved', 'Involved or close histological margin', 'urgent', 'when histology returns',
    ['Margin involved or narrower than recommended on the report'],
    'Re-excision to the recommended margin for the diagnosis (melanoma by Breslow thickness); tumour board if uncertain'),
  stalledWound: comp('stalled_wound', 'Failure to heal (stalled wound)', 'routine', 'week 4 review',
    ['Area reduced by less than 40–50% in 4 weeks', 'No new granulation or epithelium'],
    'Reassess cause, perfusion, infection, nutrition and adherence; biopsy if over 3 months or atypical'),
  marjolin: comp('marjolin_change', "Malignant change (Marjolin's ulcer)", 'urgent', 'chronic wound / scar (usually years)',
    ['Non-healing ulcer in a chronic wound or old burn scar', 'Rolled, heaped or exophytic edge, contact bleeding', 'Regional nodes'],
    'Wedge biopsy of the edge; Skin / soft-tissue malignancy template'),
  osteomyelitis: comp('osteomyelitis', 'Underlying osteomyelitis', 'urgent', 'any time; suspect if not healing at 2–4 weeks',
    ['Probe-to-bone positive or exposed bone', 'Sausage toe, persistent sinus / discharge', 'X-ray erosion or rising ESR / CRP'],
    'X-ray (MRI if available), bone biopsy for culture; prolonged antibiotics or resection'),
  compressionInjury: comp('compression_injury', 'Compression bandage injury', 'urgent', 'days after starting compression',
    ['New pain under the bandage', 'Toe colour change or numbness', 'Pressure damage at bony points'],
    'Remove the bandage; recheck ABPI; refit with padding or reduced compression'),
  clti: comp('clti', 'Chronic limb-threatening ischaemia', 'emergency', 'any time',
    ['Rest pain, worse at night or on elevation', 'Pale, cold foot or new dry gangrene', 'Toe pressure under 30 mmHg / TcPO2 under 30 mmHg'],
    'Urgent vascular referral for imaging and revascularisation; no sharp debridement of dry ischaemic tissue before vascular assessment'),
  acuteLimbIschaemia: comp('acute_limb_ischaemia', 'Acute limb ischaemia', 'emergency', 'any time (hours)',
    ['Sudden pain, pallor, pulselessness, coldness', 'Paraesthesia or paralysis (late, threatened limb)'],
    'Emergency vascular referral; heparin per guideline; revascularisation within hours'),
  stumpBreakdown: comp('stump_breakdown', 'Amputation stump breakdown', 'urgent', 'weeks 1–6 after amputation',
    ['Dark wound edges', 'Discharge or dehiscence', 'Exposed bone'],
    'Debride; check perfusion; revise at a more proximal level if non-viable'),
  nsti: comp('nsti', 'Necrotising soft-tissue infection', 'emergency', 'first 24–72 h',
    ['Pain out of proportion', 'Rapid spread beyond the marked margin', 'Bullae, skin necrosis, crepitus, anaesthesia', 'Systemic toxicity'],
    'Emergency surgical exploration and debridement without waiting for imaging; Necrotising soft-tissue infection template'),
  compartment: comp('compartment_syndrome', 'Compartment syndrome', 'emergency', 'first 48 h (after injury, cast, reperfusion or electrical burn)',
    ['Pain out of proportion, rising analgesic need', 'Pain on passive stretch of the muscles', 'Tense compartment; paraesthesia (pulses often still present)'],
    'Split the cast / dressing to skin, limb at heart level; if not settling within 30–60 min: emergency fasciotomy (do not wait for loss of pulses)'),
  tetanus: comp('tetanus', 'Tetanus', 'emergency', 'days 3–21',
    ['Jaw stiffness (trismus), neck stiffness', 'Muscle spasms, difficulty swallowing'],
    'Emergency admission: human tetanus immunoglobulin, metronidazole, wound debridement, airway support'),
  rabies: comp('rabies', 'Rabies (after an animal bite)', 'emergency', 'weeks to months',
    ['Missed vaccine dose', 'Tingling at the bite, fever, agitation, fear of water'],
    'Complete the WHO post-exposure schedule; any symptom is a medical emergency'),
  graftLoss: comp('graft_loss', 'Skin graft loss', 'urgent', 'first 2 weeks',
    ['Dusky, white or lifted graft at the first dressing', 'Offensive or wet dressing', 'Fever'],
    'Early dressing change; treat infection; regraft if tendon or neurovascular bundle exposed'),
  sepsis: comp('sepsis', 'Sepsis', 'emergency', 'any time while infected',
    ['Temperature over 38 °C or under 36 °C', 'Heart rate over 90, respiratory rate over 20', 'Confusion, low BP, low urine output'],
    'Sepsis pathway: cultures, IV antibiotics within 1 h, fluids, source control, escalate'),
};

// ── Orthopaedic follow-up items and complications shared by the fracture and orthopaedic templates (specialty audit batch 2) ──

/** RUST: Radiographic Union Score for Tibial fractures (Whelan DB et al. J Trauma 2010;68:629); 4–12, union usually 10 or more. */
export const RUST_SCORE = fuScore('rust_score', 'X-ray union: RUST score (4 cortices, each 1–3; 4–12, union usually 10 or more)', '/12');
export const WEIGHT_BEARING = fuCheck('weight_bearing_status', 'Weight-bearing status', ['Non-weight-bearing', 'Touch / partial weight-bearing', 'Weight-bearing as tolerated', 'Full weight-bearing']);
export const PIN_SITES = fuCheck('pin_sites', 'Pin / wire sites (Checketts–Otterburn)', ['Clean', 'Minor infection (grades 1–3)', 'Major infection / loose pin (grades 4–6)', 'Not applicable']);
export const PIN_SITE_INFECTION = comp('pin_site_infection', 'Pin-site infection', 'urgent', 'any time a frame or wires are on (commonest after week 2)',
  ['Redness, discharge or pain at a pin', 'Pin loosening', 'Fever'],
  'Minor: pin-site care and an oral anti-staphylococcal antibiotic; major / loose pin: remove or re-site, consider frame removal, curette a ring sequestrum');
export const FAT_EMBOLISM = comp('fat_embolism', 'Fat embolism syndrome', 'emergency', '24–72 h after a long-bone or pelvic fracture',
  ['Breathlessness, falling oxygen saturation', 'Confusion or drowsiness', 'Petechial rash (axillae, conjunctivae)'],
  'Oxygen and respiratory support, ICU / HDU review; early stabilisation of the fracture');
