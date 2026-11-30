/**
 * Acute presentations: acute burn, laceration (non-facial), fracture and
 * necrotising soft-tissue infection. Each refines the existing complaint's
 * fields (burn, fresh wound / bite, limb injury) or brings its own, and reads
 * the general burn / wound examination answers (tbsa_percent, burn_depth,
 * burn_areas …) rather than asking them twice.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { CX, FU, P, YNU, comp, counsel, counselAll, exMulti, exSel, fuCheck, fuMeasure, followUp, inv, list, monitor, multi, numQ, problem, proc, refer, sel, FAT_EMBOLISM, PIN_SITE_INFECTION, PIN_SITES, RUST_SCORE, WEIGHT_BEARING } from './kit';
import { weightDose, doseText } from '../dosing';
import { MAJOR_BURN_TBSA_OWNER_DECISION, isMajorBurnTbsa } from '../ownerDecisions';
import { isLayered, repairLine } from './traumaRepair';
import { maintenanceMlPerHour, burnFluidMlPerKgPerPercent, burnResuscitation, isBurnFluidChild, needsBurnMaintenance } from '../../../burns/services/atlsBurnFluids';

const TETANUS_STATUS = ['Up to date (3+ doses, last under 10 years)', 'Incomplete / last dose over 10 years ago', 'Never immunised', 'Unknown'];

/** Tetanus line (WHO 2017 position paper): vaccine when not up to date; immunoglobulin as well for a tetanus-prone wound in someone not fully immunised. */
function tetanusLine(id: string, c: ConditionContext, q: string, prone: boolean): TemplateLine | null {
  if (c.is(q, TETANUS_STATUS[0])) return null;
  const tig = prone && c.is(q, 'Never immunised', 'Unknown', TETANUS_STATUS[1]);
  return {
    id: `med:${id}_tetanus`, section: 'medications',
    text: `Tetanus toxoid-containing vaccine${c.facts.isChild ? ' (age-appropriate, per the NPI schedule)' : ' (Td)'}${tig ? ' AND human tetanus immunoglobulin (tetanus-prone wound, not fully immunised)' : ''}`,
    why: tig ? 'Tetanus-prone wound and incomplete / unknown immunisation (WHO 2017)' : 'Tetanus immunisation not up to date (WHO 2017)',
    medication: { drug: tig ? 'Tetanus toxoid-containing vaccine + human tetanus immunoglobulin' : 'Tetanus toxoid-containing vaccine', dose: tig ? '0.5 mL vaccine; TIG 250 IU IM (500 IU if over 24 h or heavy contamination), at a different site' : '0.5 mL', route: 'IM', frequency: 'single dose, then complete the primary course if incomplete', duration: '', cautions: [] },
    patient: P.medicines.tetanus(),
  };
}

// ── Lund–Browder ───────────────────────────────────────────────────────────

/** Lund–Browder regions: the clinician enters the % of each region burned (partial + full thickness). */
export const LUND_BROWDER_REGIONS = [
  { key: 'head', label: 'Head' }, { key: 'neck', label: 'Neck' },
  { key: 'ant_trunk', label: 'Anterior trunk' }, { key: 'post_trunk', label: 'Posterior trunk' },
  { key: 'buttocks', label: 'Both buttocks' }, { key: 'genitalia', label: 'Genitalia / perineum' },
  { key: 'upper_arms', label: 'Both upper arms' }, { key: 'forearms', label: 'Both forearms' }, { key: 'hands', label: 'Both hands' },
  { key: 'thighs', label: 'Both thighs' }, { key: 'lower_legs', label: 'Both lower legs' }, { key: 'feet', label: 'Both feet' },
] as const;
export type LundBrowderRegion = typeof LUND_BROWDER_REGIONS[number]['key'];

/**
 * Each region's share of the body surface (%) for the patient's age, from the
 * Lund and Browder chart (1944): only the head, thighs and lower legs change
 * with age. Columns: under 1, 1–4, 5–9, 10–14, 15–17, adult (18+). Unknown age: adult.
 */
export function lundBrowderShares(ageYears: number | null): Record<LundBrowderRegion, number> {
  const col = ageYears == null ? 5 : ageYears < 1 ? 0 : ageYears < 5 ? 1 : ageYears < 10 ? 2 : ageYears < 15 ? 3 : ageYears < 18 ? 4 : 5;
  const head = [19, 17, 13, 11, 9, 7][col];
  const thighs = [11, 13, 16, 17, 18, 19][col];
  const legs = [10, 10, 11, 12, 13, 14][col];
  return { head, neck: 2, ant_trunk: 13, post_trunk: 13, buttocks: 5, genitalia: 1, upper_arms: 8, forearms: 6, hands: 5, thighs, lower_legs: legs, feet: 7 };
}

/** TBSA (%) from the % of each region burned; null when no region was entered. */
export function lundBrowderTbsa(regionPercent: Partial<Record<LundBrowderRegion, number | null>>, ageYears: number | null): number | null {
  const shares = lundBrowderShares(ageYears);
  let any = false, total = 0;
  for (const { key } of LUND_BROWDER_REGIONS) {
    const v = regionPercent[key];
    if (v == null || !Number.isFinite(v)) continue;
    any = true;
    total += (Math.min(100, Math.max(0, v)) / 100) * shares[key];
  }
  return any ? Math.round(total * 10) / 10 : null;
}

// Burn fluids (ATLS 10th) and Holliday–Segar maintenance live in the shared
// module every burn screen uses (burns/services/atlsBurnFluids); re-exported here.
export { maintenanceMlPerHour, burnFluidMlPerKgPerPercent, burnResuscitation };

const burnTbsa = (c: ConditionContext) => {
  const regions: Partial<Record<LundBrowderRegion, number | null>> = {};
  for (const { key } of LUND_BROWDER_REGIONS) regions[key] = c.num(`ab_ex_lb_${key}`);
  const lb = lundBrowderTbsa(regions, c.facts.ageYears);
  return lb != null ? { tbsa: lb, how: 'Lund–Browder' } : c.num('tbsa_percent') != null ? { tbsa: c.num('tbsa_percent') as number, how: 'estimate' } : { tbsa: null, how: '' };
};

// ── Acute burn ─────────────────────────────────────────────────────────────
export const ACUTE_BURN: ConditionTemplate = {
  id: 'acute_burn', label: 'Acute burn', group: 'Scars and burns', prefix: 'ab_',
  synonyms: ['burn', 'burns', 'acute burn', 'fresh burn', 'scald', 'flame burn', 'electrical burn', 'chemical burn', 'major burn', 'burn injury'],
  // Specialty audit (batch 3): the child scald, flame / explosion and smoke-inhalation complaints share this template.
  complaintIds: ['burn', 'electrical_burn', 'chemical_burn', 'child_burn', 'flame_burn', 'smoke_inhalation'],
  woundProtocol: true,
  history: {
    id: 'cond_acute_burn', title: 'Acute burn details',
    questions: [
      numQ('ab_hours', 'Hours since the burn (fluids are timed from the burn, not from arrival)', 'h'),
      numQ('ab_fluid_given', 'IV fluid already given since the burn', 'mL'),
      sel('ab_circumstances', 'Circumstances', ['Accident at home (cooking, kerosene, gas cylinder)', 'Petrol / fuel scene or tanker explosion', 'Workplace / industrial', 'Road traffic crash', 'Electrical installation / cable', 'Assault', 'Self-inflicted', 'Account unclear or inconsistent'],
        { redFlags: ['Assault', 'Self-inflicted', 'Account unclear or inconsistent'] }),
      sel('ab_urine', 'Urine since the burn', ['Passing normally', 'Little / dark', 'Cola-coloured (myoglobin)', 'None', 'Catheterised'], { redFlags: ['Little / dark', 'Cola-coloured (myoglobin)', 'None'] }),
      multi('ab_comorbid', 'Conditions that change burn care', ['Diabetes', 'Heart / kidney disease', 'Pregnancy', 'Epilepsy', 'HIV / immunosuppression', 'Sickle cell disease', 'None']),
      sel('ab_tetanus', 'Tetanus immunisation', TETANUS_STATUS),
    ],
  },
  exam: {
    id: 'cond_acute_burn_exam', title: 'Burn area (Lund–Browder) and severity',
    questions: [
      exSel('ab_ex_method', 'How the burned area was estimated', ['Lund–Browder chart (regions below)', 'Rule of nines (adults only: inaccurate in children)', 'Palm method (patient\'s palm and fingers ≈ 1%) for small or patchy burns']),
      ...LUND_BROWDER_REGIONS.map(r => numQ(`ab_ex_lb_${r.key}`, `${r.label}: % of this region burned (partial + full thickness; ignore simple erythema)`, '%')),
      numQ('ab_ex_full_thickness', 'Full-thickness (and deep dermal) area', '% TBSA'),
      exSel('ab_ex_circumferential', 'Circumferential deep burn', ['None', 'Limb / digit, perfusion good', 'Limb / digit, perfusion falling (needs escharotomy)', 'Chest / abdomen, ventilation restricted (needs escharotomy)'],
        { redFlags: ['Limb / digit, perfusion falling (needs escharotomy)', 'Chest / abdomen, ventilation restricted (needs escharotomy)'] }),
      exSel('ab_ex_airway', 'Airway', ['Patent, no concern', 'Inhalation features: close monitoring', 'Stridor, hoarse voice, deep facial burn or falling GCS: secure the airway'],
        { redFlags: ['Inhalation features: close monitoring', 'Stridor, hoarse voice, deep facial burn or falling GCS: secure the airway'] }),
      exSel('ab_ex_pattern', 'Burn pattern consistent with the account', ['Consistent', 'Inconsistent (glove / stocking scald, sharp tide-lines, spared flexures, cigarette marks, delay)', 'Not applicable'],
        { redFlags: ['Inconsistent (glove / stocking scald, sharp tide-lines, spared flexures, cigarette marks, delay)'] }),
    ],
  },
  classification: { name: 'TBSA by Lund–Browder chart (rule of nines in adults); depth: superficial, superficial partial, deep partial, full thickness', source: 'Lund CC, Browder NC. The estimation of areas of burns. Surg Gynecol Obstet. 1944;79:352-358. ISBI Practice Guidelines Committee. ISBI Practice Guidelines for Burn Care. Burns. 2016;42(5):953-1021.' },
  sources: [
    'ISBI Practice Guidelines Committee. ISBI Practice Guidelines for Burn Care. Burns. 2016;42(5):953-1021; Part 2. Burns. 2018;44(7):1617-1706.',
    'American College of Surgeons. ATLS Advanced Trauma Life Support, 10th edition (2018): thermal injuries.',
    'Lund CC, Browder NC. Surg Gynecol Obstet. 1944;79:352-358.',
    `${MAJOR_BURN_TBSA_OWNER_DECISION.source}.`,
    'WHO. Tetanus vaccines: WHO position paper, 2017.',
  ],
  woundSignals: c => {
    const { tbsa } = burnTbsa(c);
    const major = tbsa != null && isMajorBurnTbsa(tbsa, c.facts.isChild);
    return {
      majorBurn: major, largeBurnOrPoorIntake: major, largeExudingWound: major,
      largeOrDeep: major || (c.num('ab_ex_full_thickness') ?? 0) > 0 || c.is('burn_depth', 'Deep partial thickness', 'Full thickness'),
    };
  },
  hardRules: c => {
    const out: string[] = [];
    if (c.is('ab_ex_airway', 'Stridor, hoarse voice, deep facial burn or falling GCS: secure the airway') || c.is('inhalation_signs', 'Stridor', 'Hoarse voice', 'Oropharyngeal oedema'))
      out.push('Inhalation injury with airway signs: secure the airway early, by the most experienced operator — do not wait for oedema to progress.');
    if (c.is('ab_ex_circumferential', 'Limb / digit, perfusion falling (needs escharotomy)', 'Chest / abdomen, ventilation restricted (needs escharotomy)') || c.is('burn_circumferential_perfusion', 'Compromised'))
      out.push('Circumferential deep burn with falling perfusion or restricted ventilation: escharotomy without delay.');
    if (c.is('burn_co_symptoms', 'Yes') || c.is('airway_co_signs', 'Headache / nausea', 'Confusion / reduced GCS', 'Cherry-red colour (late, unreliable)') || (c.num('airway_cohb') ?? 0) >= 10)
      out.push('Smoke exposure with carbon monoxide features: 100% oxygen until carboxyhaemoglobin is under 5% — pulse oximetry reads falsely normal.');
    const { tbsa } = burnTbsa(c);
    if (tbsa != null && isMajorBurnTbsa(tbsa, c.facts.isChild)) out.push('Burn fluids (ATLS 10th: children under 14: 3 mL/kg/%TBSA; 14 and over: 2 mL/kg/%TBSA; maintenance added if ≤ 30 kg; high-voltage electrical 4 mL/kg/%TBSA) are a starting estimate timed from the burn: titrate hourly to urine output (adult 0.5 mL/kg/h, child 1 mL/kg/h); avoid over-resuscitation.');
    return out;
  },
  plan: c => {
    const L = P.conditions.acute_burn;
    const { tbsa, how } = burnTbsa(c);
    const child = c.facts.isChild;
    const w = c.facts.weightKg;
    const major = tbsa != null && isMajorBurnTbsa(tbsa, child);
    const areas = list(c.a('burn_areas')).filter(x => x !== 'None');
    const ft = c.num('ab_ex_full_thickness');
    const electrical = c.is('burn_mechanism', 'Electrical — low voltage', 'Electrical — high voltage', 'Lightning') || c.is('burn_entry_exit', 'Present') || c.is('ab_circumstances', 'Electrical installation / cable');
    const highVoltage = c.is('burn_mechanism', 'Electrical — high voltage', 'Lightning');
    const chemical = c.is('burn_mechanism', 'Chemical — acid', 'Chemical — alkali');
    const inhalation = c.is('burn_enclosed', 'Yes') || c.is('burn_inhalation', 'Yes') || c.is('inhalation_signs', 'Facial burns', 'Singed nasal hair / eyebrows', 'Soot in mouth / nose', 'Carbonaceous sputum', 'Hoarse voice', 'Stridor', 'Oropharyngeal oedema')
      || c.is('ab_ex_airway', 'Inhalation features: close monitoring', 'Stridor, hoarse voice, deep facial burn or falling GCS: secure the airway');
    const escharotomy = c.is('ab_ex_circumferential', 'Limb / digit, perfusion falling (needs escharotomy)', 'Chest / abdomen, ventilation restricted (needs escharotomy)') || c.is('burn_circumferential_perfusion', 'Compromised');
    const deep = (ft ?? 0) > 0 || c.is('burn_depth', 'Deep partial thickness', 'Full thickness', 'Mixed');
    const concern = c.is('ab_ex_pattern', 'Inconsistent (glove / stocking scald, sharp tide-lines, spared flexures, cigarette marks, delay)') || c.is('ab_circumstances', 'Account unclear or inconsistent', 'Assault');
    const hours = c.num('ab_hours');
    const threshold = child ? MAJOR_BURN_TBSA_OWNER_DECISION.childFromPercent : MAJOR_BURN_TBSA_OWNER_DECISION.adultFromPercent;

    const out: TemplateLine[] = [
      problem('ab', `Acute burn: ${[tbsa != null ? `${tbsa}% TBSA (${how})` : 'TBSA not yet estimated', c.a('burn_depth'), ft ? `${ft}% full thickness` : null, c.a('burn_mechanism'), areas.length ? `special areas: ${areas.join(', ')}` : null, inhalation ? 'possible inhalation injury' : null, major ? `MAJOR BURN (≥ ${threshold}%)` : null].filter(Boolean).join(' · ')}`,
        { patient: L.name, urgency: major || inhalation || escharotomy || electrical ? 'urgent' : 'soon' }),
      proc('ab_first_aid', 'First aid if within 3 h: cool running water for 20 minutes (not ice), remove jewellery and clothing, keep the patient warm, cover with cling film / clean dressing; remove native applications', 'ISBI 2016 first aid'),
      proc('ab_wound', 'Wound care: cleanse, deroof large / tense blisters, non-adherent or antimicrobial dressing per local guideline (e.g. silver dressing or silver sulfadiazine); reassess depth at 48–72 h', 'Burn wound care (ISBI 2016)', { procedureReviewModuleId: 'wound_care_review', patient: L.options.dressings }),
      { id: 'med:ab_noabx', section: 'medications', text: 'No prophylactic systemic antibiotics; treat proven infection only', why: 'ISBI 2016: systemic prophylaxis does not prevent burn wound infection and selects resistance', medication: { drug: 'No antibiotic', dose: '-', route: '-', frequency: '-', duration: '-', cautions: ['Peri-operative prophylaxis for excision and grafting per local guideline.'] } },
      monitor('ab_obs', major ? 'Hourly: urine output (catheter), pulse, BP, respiratory rate, SpO2, temperature; fluid balance chart; glucose' : 'Pain, temperature and the wound at each dressing change'),
      ...counselAll('ab', L.counselling),
    ];
    if (tbsa == null) out.push(monitor('ab_tbsa', 'Estimate TBSA (Lund–Browder chart; palm ≈ 1%) — it decides fluids and admission', { urgency: 'urgent' }));
    if (major) {
      out.push(proc('ab_resus', 'Admit; ATLS / EMSB primary survey; two large-bore IV cannulas (through unburned skin if possible), urinary catheter, nasogastric tube for large burns; early enteral feeding (within 24 h)', `Major burn (≥ ${threshold}% TBSA, owner decision)`, { urgency: 'urgent', patient: L.options.fluids }));
      if (w) {
        // Fluids use the ATLS child (under 14 y; 30 kg or less if the age is unknown), not the template's under-18.
        const fluidChild = isBurnFluidChild(c.facts.ageYears, w);
        const pk = burnResuscitation(w, tbsa, fluidChild, hours, c.num('ab_fluid_given'), highVoltage);
        out.push({ id: 'med:ab_fluids', section: 'medications', urgency: 'urgent',
          text: `Burn resuscitation (ATLS 10th): Ringer's lactate (Hartmann's) ${pk.total} mL in the first 24 h from the burn — ${pk.firstHalf} mL in the first 8 h, then ${pk.firstHalf} mL over 16 h (${pk.secondHalfRate} mL/h)${pk.rateNow != null ? `; rate now about ${pk.rateNow} mL/h` : ''}`,
          why: `${pk.mlPerKg} mL × ${w} kg × ${tbsa}% TBSA (ATLS 10th: ${highVoltage ? 'high-voltage electrical 4' : fluidChild ? 'child under 14: 3' : '14 and over: 2'} mL/kg/%TBSA; owner decision 2026-11-29)`,
          medication: { drug: "Ringer's lactate (Hartmann's solution)", dose: `${pk.total} mL / 24 h`, route: 'IV', frequency: `${pk.firstHalf} mL in the first 8 h from the burn, then ${pk.secondHalfRate} mL/h for 16 h`, duration: '24 h, then reassess', weightBasis: `${pk.mlPerKg} mL/kg/%TBSA × ${w} kg × ${tbsa}%`,
            cautions: [`Titrate hourly to urine output: ${highVoltage ? '1–1.5 mL/kg/h until the urine clears (myoglobinuria)' : `${fluidChild ? '1 mL/kg/h' : '0.5 mL/kg/h'}${electrical ? ' (1–1.5 mL/kg/h until the urine is clear if myoglobinuria)' : ''}`}.`, 'Time from the burn, not arrival: subtract fluid already given.', 'Watch for over-resuscitation (fluid creep): rising urine output above target, oedema, abdominal compartment syndrome.'] } });
        if (needsBurnMaintenance(fluidChild, w)) out.push({ id: 'med:ab_maintenance', section: 'medications', urgency: 'urgent',
          text: `Children 30 kg or less (ATLS): maintenance fluid WITH glucose in addition to the resuscitation fluid — ${maintenanceMlPerHour(w)} mL/h (Holliday–Segar), e.g. 0.45% saline with 5% dextrose per local guideline`,
          why: 'Children have small glycogen stores and higher maintenance needs (ISBI 2016)',
          medication: { drug: 'Maintenance IV fluid with dextrose (per local paediatric guideline)', dose: `${maintenanceMlPerHour(w)} mL/h`, route: 'IV', frequency: 'continuous', duration: 'until enteral intake is adequate', weightBasis: `Holliday–Segar 4/2/1 mL/kg/h × ${w} kg`, cautions: ['Check glucose and sodium at least 6-hourly.', 'Stop or reduce as feeds are established.'] } });
      } else out.push(monitor('ab_weight', 'WEIGH the patient now: resuscitation fluids and every dose depend on weight', { urgency: 'urgent' }));
      out.push(inv('ab_bloods', 'FBC, U&E, glucose, group and save; venous / arterial blood gas with lactate and carboxyhaemoglobin if smoke exposure', 'Baseline for resuscitation', { testId: 'fbc', analytes: ['hb', 'wbc', 'na', 'k', 'creatinine', 'glucose', 'lactate'], urgency: 'urgent' }));
    }
    if (inhalation) out.push(refer('ab_airway', 'Anaesthesia / ICU: early airway assessment (nasendoscopy if available); 100% oxygen for possible carbon monoxide poisoning; intubate early if airway signs', 'Enclosed space, soot, hoarse voice, stridor or deep facial burn', { urgency: 'urgent' }));
    if (escharotomy) out.push(proc('ab_escharotomy', 'Escharotomy: mid-axial incisions through the eschar (limb, digit, chest / abdomen), under sedation / analgesia, with diathermy; fasciotomy if compartments remain tight (electrical)', 'Circumferential deep burn with falling perfusion or restricted ventilation', { urgency: 'urgent', patient: L.options.escharotomy }));
    else if (areas.some(a => a.startsWith('Circumferential'))) out.push(monitor('ab_circ', 'Circumferential burn: hourly distal perfusion (capillary refill, Doppler, pulse oximetry on the digit) and ventilation; escharotomy if it falls', { urgency: 'urgent' }));
    if (electrical) out.push(
      inv('ab_ecg', `12-lead ECG${highVoltage ? '; cardiac monitoring for 24 h' : ' (monitor if abnormal, loss of consciousness or a history of arrhythmia)'}`, 'Electrical injury: arrhythmia risk', { testId: 'ecg', urgency: 'urgent' }),
      inv('ab_ck', 'CK, urine for myoglobin, U&E', 'Rhabdomyolysis after electrical injury', { testId: 'ck', urgency: 'urgent' }),
      monitor('ab_compartments', 'Compartment checks of the injured limbs (deep muscle damage under small skin wounds)', { urgency: 'urgent' }),
    );
    if (chemical) out.push(proc('ab_chemical', 'Chemical burn: remove contaminated clothing, irrigate with copious running water for at least 30–60 minutes (longer for alkali) until the pH is neutral; irrigate the eyes and refer to ophthalmology', 'Chemical injury (ISBI 2016)', { urgency: 'urgent' }));
    // Specialty audit (batch 3): harmful applications, carbon monoxide, the eye, abdominal compartment, toxic shock in children, nutrition and VTE.
    if (c.is('burn_first_aid', 'Raw egg / palm oil / native application', 'Toothpaste', 'Kerosene / petrol', 'Herbs / leaves', 'Cow dung / soil')) out.push(proc('ab_applied', 'Gently wash off everything applied (egg, oil, toothpaste, herbs, kerosene, dung) with water or saline before assessing depth; treat as a contaminated, tetanus-prone burn', 'Harmful traditional applications delay healing and add infection', { urgency: 'soon' }));
    if (c.is('burn_co_symptoms', 'Yes') || c.is('airway_co_signs', 'Headache / nausea', 'Confusion / reduced GCS', 'Cherry-red colour (late, unreliable)') || (c.num('airway_cohb') ?? 0) >= 10)
      out.push({ id: 'med:ab_oxygen', section: 'medications', text: '100% oxygen by non-rebreathing mask (reservoir) until carboxyhaemoglobin is under 5% and symptoms have settled; consider hydroxocobalamin if cyanide toxicity is suspected (lactate over 8 mmol/L)', why: 'Carbon monoxide poisoning after smoke exposure (ISBI 2016)', urgency: 'urgent',
        medication: { drug: 'Oxygen', dose: '100% (15 L/min via non-rebreathing mask)', route: 'inhaled', frequency: 'continuous', duration: 'until carboxyhaemoglobin under 5%', cautions: ['Pulse oximetry reads falsely normal with carbon monoxide: use a blood gas with co-oximetry.'] } });
    if (c.is('burn_eye', 'Corneal injury suspected (fluorescein)')) out.push(refer('ab_eye', 'Ophthalmology: fluorescein examination and eye care (lubrication, lid protection)', 'Corneal burn', { urgency: 'urgent' }));
    if (c.is('burn_abdomen', 'Tense, with rising airway pressures or falling urine output')) out.push(monitor('ab_iap', 'Measure bladder (intra-abdominal) pressure; reduce fluids if over-resuscitated; decompressive laparotomy for abdominal compartment syndrome', { urgency: 'urgent' }));
    if (c.facts.isChild && c.facts.ageYears != null && c.facts.ageYears < 5) out.push(monitor('ab_tss', 'Young child: watch for toxic shock syndrome 2–4 days after the burn (even a small scald): fever, rash, diarrhoea or vomiting, irritability, low blood pressure', { urgency: 'soon' }));
    if (c.is('burn_child_illness', 'Yes')) out.push(refer('ab_tss_now', 'Suspected toxic shock syndrome: fluid resuscitation, IV anti-staphylococcal antibiotic plus clindamycin per guideline, paediatric intensive care; consider FFP / IV immunoglobulin', 'Fever, rash, vomiting / diarrhoea after a burn in a child', { urgency: 'urgent' }));
    if (major) out.push(monitor('ab_feed', 'Early enteral feeding within 24 h (nasogastric if the burn is over 20% TBSA); weekly weight; glucose; VTE prophylaxis in adults once bleeding risk allows; stress-ulcer prophylaxis if not fed'));
    if (deep) out.push(proc('ab_excision', 'Deep dermal / full-thickness areas: early tangential excision and split-thickness skin grafting (ideally within the first week, once resuscitated)', 'Deep burns do not heal in 2–3 weeks without surgery', { procedureReviewModuleId: 'burns_excision_grafting', patient: L.options.grafting, urgency: 'soon' }));
    const reasons = [
      major && `TBSA ≥ ${threshold}%`, (ft ?? 0) >= 5 && 'full thickness ≥ 5%', areas.some(a => ['Face', 'Hands', 'Feet', 'Perineum / genitalia', 'Major joints'].includes(a)) && 'special area (face, hands, feet, perineum, major joints)',
      areas.some(a => a.startsWith('Circumferential')) && 'circumferential burn', inhalation && 'inhalation injury', electrical && 'electrical injury', chemical && 'chemical injury',
      (c.facts.ageYears != null && (c.facts.ageYears < 5 || c.facts.ageYears >= 60)) && 'extreme of age', list(c.a('ab_comorbid')).some(x => x !== 'None') && 'comorbidity', concern && 'concern about how the injury happened',
    ].filter(Boolean) as string[];
    if (reasons.length) out.push(refer('ab_burns_unit', `Admit under / discuss with a burns centre (ISBI 2016 referral criteria): ${reasons.join('; ')}`, 'Burns needing specialist care', { urgency: major || inhalation || electrical ? 'urgent' : 'soon' }));
    else out.push(followUp('ab_dressing', 'In 48–72 hours', 'Dressing change and depth reassessment', 2, { patient: 'A dressing change and a check of the burn' }));
    if (concern) out.push(refer('ab_concern', 'Injury pattern or account of concern: senior review; document the account verbatim and a body map with photographs; follow the local protection procedure (paediatric team for a child) before discharge', 'Burn pattern / account inconsistent', { urgency: 'urgent' }));
    out.push(followUp('ab_healing', 'At 2–3 weeks', 'Healing check: any area not healed by 3 weeks needs grafting and scar prevention (pressure garments, silicone, splints)', 18, { patient: 'A check that the burn is healing' }));
    const tet = tetanusLine('ab', c, 'ab_tetanus', true);
    if (tet) out.push(tet);
    return out;
  },
  anticipatedComplications: [
    comp('burn_shock', 'Burn shock / under-resuscitation', 'emergency', 'first 24–48 h', ['Urine output below target (adult 0.5, child 1 mL/kg/h)', 'Tachycardia, cool peripheries, rising lactate'], 'Increase fluids per hourly urine output; look for missed injuries'),
    comp('fluid_creep', 'Over-resuscitation (fluid creep)', 'urgent', 'first 24–48 h', ['Urine output well above target', 'Massive oedema, tense abdomen, rising airway pressures', 'Compartment syndrome in unburned limbs'], 'Reduce the rate; measure bladder pressure if abdomen tense; consider colloid per local guideline'),
    comp('airway_oedema', 'Airway oedema after inhalation injury', 'emergency', 'first 24–48 h', ['Hoarse voice, stridor, drooling', 'Rising respiratory rate, falling SpO2'], 'Secure the airway early; ICU'),
    comp('escharotomy_needed', 'Circumferential burn compromising perfusion or ventilation', 'emergency', 'first 6–48 h', ['Falling capillary refill / Doppler signal distal to a circumferential burn', 'Rising ventilation pressures (chest burn)'], 'Escharotomy without delay'),
    CX.compartment,
    comp('burn_wound_infection', 'Burn wound infection / burn sepsis', 'urgent', 'day 3 onwards', ['Conversion of partial to full thickness', 'Green / foul exudate, cellulitis around the burn', 'New fever, tachycardia, ileus, high glucose, low platelets'], 'Swab / biopsy culture; topical antimicrobial; systemic antibiotics per culture; early excision'),
    comp('aki_myoglobin', 'Acute kidney injury / myoglobinuria (electrical, deep burns)', 'urgent', 'first 72 h', ['Dark / cola urine', 'Rising creatinine, low urine output'], 'Increase fluids to 1–1.5 mL/kg/h urine until clear; check CK; renal team'),
    comp('burn_hypothermia', 'Hypothermia', 'urgent', 'first 24 h and in theatre', ['Core temperature below 36 °C', 'Shivering'], 'Warm room, warmed fluids, cover the patient; especially children'),
    CX.graftLoss,
    comp('curling_ulcer', 'Stress (Curling) ulcer / GI bleeding', 'urgent', 'week 1–2', ['Coffee-ground aspirate or melaena', 'Falling Hb'], 'Early enteral feeding; acid suppression per local guideline'),
    CX.hypertrophicScar,
    comp('burn_contracture_risk', 'Contracture across joints', 'routine', 'weeks to months', ['Loss of range of motion across a burned joint', 'Tight band'], 'Splint in the anti-contracture position, physiotherapy, pressure garments; Burn scar contracture template'),
    comp('burn_tss', 'Toxic shock syndrome (child)', 'emergency', 'days 2–4 after the burn, even a small scald', ['Fever, rash', 'Diarrhoea or vomiting, irritability', 'Tachycardia, low blood pressure'], 'Fluids, anti-staphylococcal antibiotic plus clindamycin, paediatric intensive care'),
    comp('burn_co', 'Carbon monoxide / cyanide toxicity', 'emergency', 'first hours after smoke exposure', ['Headache, confusion, reduced GCS', 'Raised carboxyhaemoglobin, high lactate'], '100% oxygen; hydroxocobalamin for suspected cyanide'),
  ],
  followUp: {
    items: [fuMeasure('burn_epithelialised_pct', 'Burn area epithelialised', '%'), FU.graftTake, FU.infection, FU.pain, FU.itch, FU.rom, FU.scarQuality, fuCheck('pressure_garment', 'Pressure garment / silicone / splint use', ['As advised', 'Partly', 'Not using']), FU.weight, FU.urineOutput],
    reviewIntervalDays: 3,
    dischargeCriteria: ['Healed (fully epithelialised), or grafts stable', 'Scar management plan (garments, silicone, splints, physiotherapy) in place, with scar review every 1–3 months for 1–2 years'],
  },
};

// ── Laceration (non-facial) ────────────────────────────────────────────────

/** Site → catalogue entry: [simple (up to 5 cm, skin only), intermediate / layered]. */
const LAC_SITE_FEE: Record<string, [string, string]> = {
  'Scalp': ['trauma-scalp-001', 'trauma-scalp-002'],
  'Neck': ['trauma-neck-001', 'trauma-neck-001'],
  'Trunk': ['trauma-trunk-001', 'trauma-trunk-002'],
  'Breast': ['trauma-trunk-003', 'trauma-trunk-003'],
  'Forearm / arm': ['trauma-ul-001', 'trauma-ul-002'],
  'Hand / wrist': ['trauma-hand-001', 'trauma-hand-001'],
  'Leg / knee': ['trauma-ll-001', 'trauma-ll-002'],
  'Pretibial (thin skin over the shin)': ['trauma-ll-003', 'trauma-ll-003'],
  'Foot': ['trauma-ll-004', 'trauma-ll-004'],
  'Sole of the foot': ['trauma-ll-005', 'trauma-ll-005'],
  'Toe': ['trauma-ll-006', 'trauma-ll-006'],
  'Genital / perineum': ['trauma-perineum-001', 'trauma-perineum-001'],
  'Scrotum': ['trauma-genital-001', 'trauma-genital-001'],
  'Penis': ['trauma-genital-002', 'trauma-genital-002'],
  'Vulva': ['trauma-genital-003', 'trauma-genital-003'],
};

/**
 * The catalogue repair(s) for a non-facial laceration: the site and depth
 * pick the entry; bites, degloving, foreign bodies, vessels, nerves, delayed
 * closure and a child's general anaesthetic add their own.
 */
function lacerationRepairLines(c: ConditionContext, w: { bite: boolean; human: boolean; delayed: boolean; tissueLoss: boolean; tendon: boolean; nerve: boolean; vessel: boolean; fb: boolean; dirty: boolean; late: boolean }): TemplateLine[] {
  const out: TemplateLine[] = [];
  const site = String(c.a('lac_ex_site') ?? '');
  const len = c.num('lac_ex_length');
  const deep = c.is('lac_ex_depth', 'Into fat', 'Through fascia / into muscle', 'Down to bone or joint') || c.is('lac_ex_deep', 'Muscle belly divided');
  const layered = isLayered(len, deep);
  const degloving = c.is('lac_ex_tissue', 'Degloving') || c.is('lac_mechanism', 'Degloving / avulsion');
  const ragged = c.is('lac_ex_tissue', 'Ragged / crushed edges');
  const at = site ? site.toLowerCase() : 'site not recorded';
  const handFoot = c.is('lac_ex_site', 'Hand / wrist', 'Foot', 'Toe', 'Sole of the foot');
  if (w.bite) {
    out.push(w.human && c.is('lac_ex_site', 'Hand / wrist', 'Over a joint')
      ? repairLine('lac_fight_bite', 'trauma-any-005', 'Human bite over the hand / knuckle: a penetrating joint injury until proven otherwise', { urgency: 'urgent' })
      : repairLine('lac_bite_repair', 'trauma-any-004', `Bite wound (${at})`, { urgency: 'soon' }));
  } else if (degloving && site === 'Scalp') {
    out.push(repairLine('lac_repair', 'trauma-scalp-003', 'Scalp avulsion / degloving', { urgency: 'urgent' }));
  } else if (degloving) {
    out.push(repairLine('lac_repair', 'trauma-any-003', `Degloving (${at})`, { urgency: 'urgent' }));
  } else if (c.is('lac_ex_deep', 'Platysma breached (neck)')) {
    out.push(repairLine('lac_repair', 'trauma-neck-002', 'Platysma breached: penetrating neck injury (ATLS)', { urgency: 'urgent' }));
  } else if (!w.delayed && !w.tissueLoss) {
    const pair = LAC_SITE_FEE[site];
    if (ragged && layered && site !== 'Scalp') out.push(repairLine('lac_repair', 'trauma-any-007', `Ragged, ${len != null ? `${len} cm, ` : ''}multilayer wound (${at})`));
    else if (pair) {
      const scalpComplex = site === 'Scalp' && c.is('lac_ex_deep', 'Galea breached (scalp)');
      const fee = layered || scalpComplex ? pair[1] : pair[0];
      out.push(repairLine('lac_repair', fee, `${site}${len != null ? `, ${len} cm` : ''}${layered || scalpComplex ? ' — over 5 cm or deeper than the skin: layered repair' : ' — up to 5 cm, skin only: simple repair'}`));
    }
  }
  if (w.delayed || w.tissueLoss || (w.dirty && w.late)) out.push(repairLine('lac_debride', 'trauma-any-001', w.tissueLoss ? 'Tissue loss / devitalised tissue' : 'Contaminated, late or bitten wound left open', { urgency: 'soon' }));
  if (w.delayed) out.push(repairLine('lac_dpc', 'trauma-any-002', 'Wound left open after washout: close at 3–5 days once clean'));
  if (w.fb) out.push(repairLine('lac_fb_removal', 'trauma-any-006', 'Foreign body seen, felt or suspected'));
  if (w.vessel) out.push(repairLine('lac_vessel', 'trauma-vessel-001', 'Vascular injury: repair (or vein graft) where the territory depends on the vessel; ligation where collateral flow is adequate', { urgency: 'urgent' }));
  if (c.is('lac_ex_site', 'Hand / wrist') && (w.tendon || w.nerve)) out.push(repairLine('lac_wrist', 'trauma-ul-003', 'Hand / wrist wound with a tendon or nerve deficit', { urgency: 'soon' }));
  else if (w.nerve) out.push(repairLine('lac_nerve', 'trauma-nerve-002', 'Numbness or weakness beyond the wound: peripheral nerve injury', { urgency: 'soon' }));
  const genital = c.is('lac_ex_site', 'Genital / perineum', 'Scrotum', 'Penis', 'Vulva');
  if (c.facts.ageYears != null && c.facts.ageYears < 12 && (layered || genital || w.tendon || w.nerve || (handFoot && deep))) {
    out.push(repairLine('lac_child_ga', 'trauma-any-009', `Child aged ${Math.floor(c.facts.ageYears)}: a deep, long or genital wound is repaired under general anaesthesia`));
  }
  if (c.is('lac_ex_deep', 'Penetrates beyond the fascia (chest / abdomen / back)')) out.push(refer('lac_cavity', 'General / cardiothoracic surgery before closure: chest X-ray, FAST; ATLS primary survey', 'Wound penetrates beyond the fascia of the chest, abdomen or back', { urgency: 'urgent' }));
  if (c.is('lac_ex_deep', 'Urethra / corpora (blood at the meatus)', 'Testis / tunica')) out.push(refer('lac_urology', 'Urology now: no blind catheterisation; urethrogram or scrotal ultrasound; exploration', 'Possible urethral, corporal or testicular injury', { urgency: 'urgent' }));
  if (c.is('lac_ex_deep', 'Anal sphincter / rectum')) out.push(refer('lac_sphincter', 'Examination under anaesthesia with colorectal / general surgery; sphincter repair', 'Possible sphincter or rectal injury', { urgency: 'urgent' }));
  if (genital && c.facts.isChild) out.push(refer('lac_child_genital', 'Child with a genital or perineal injury: record the history in the words given; follow the local safeguarding (child protection) procedure', 'Genital / perineal injury in a child'));
  return out;
}

export const LACERATION: ConditionTemplate = {
  id: 'laceration', label: 'Laceration / bite wound (non-facial)', group: 'Wounds', prefix: 'lac_',
  synonyms: ['laceration', 'cut', 'gash', 'machete cut', 'glass cut', 'stab wound', 'bite wound', 'dog bite', 'human bite', 'fight bite', 'animal bite', 'traumatic wound',
    'scalp laceration', 'scalp cut', 'scalp wound', 'head laceration', 'head cut', 'neck laceration', 'neck cut', 'chest laceration', 'abdominal laceration', 'back laceration',
    'breast laceration', 'arm laceration', 'arm cut', 'forearm laceration', 'forearm cut', 'elbow laceration', 'thigh laceration', 'knee laceration', 'leg laceration', 'leg cut',
    'shin laceration', 'pretibial laceration', 'ankle laceration', 'foot laceration', 'foot cut', 'heel laceration', 'sole laceration', 'cut on the sole', 'toe laceration',
    'perineal laceration', 'scrotal laceration', 'penile laceration', 'vulval laceration', 'degloving', 'degloving injury', 'avulsion injury', 'foreign body in wound',
    'glass in wound', 'cat bite', 'monkey bite', 'wound debridement'],
  complaintIds: ['acute_wound', 'animal_bite'],
  history: {
    id: 'cond_laceration', title: 'Laceration / bite details',
    questions: [
      sel('lac_mechanism', 'Mechanism', ['Sharp (knife / glass / machete)', 'Blunt / crush (tear)', 'Dog bite', 'Human bite / clenched-fist (fight bite)', 'Other animal bite', 'Degloving / avulsion', 'High-pressure injection (paint, grease, fuel)', 'Gunshot / blast'],
        { redFlags: ['High-pressure injection (paint, grease, fuel)', 'Human bite / clenched-fist (fight bite)'] }),
      sel('lac_hours', 'Hours since injury', ['Under 6', '6–12', '12–24', 'Over 24']),
      sel('lac_contamination', 'Contamination', ['Clean', 'Soil / farm / manure', 'Sewage / river water', 'Bite (saliva)', 'Rusty metal']),
      sel('lac_fb', 'Possible foreign body (glass, wood, metal)', YNU),
      sel('lac_bleeding', 'Bleeding', ['Stopped', 'Controlled with pressure', 'Pulsatile / not controlled'], { redFlags: ['Pulsatile / not controlled'] }),
      sel('lac_animal', 'Animal (if bite)', ['Vaccinated against rabies and can be observed for 10 days', 'Unvaccinated, unknown or stray', 'Wild animal / bat / monkey', 'Not applicable'], { redFlags: ['Unvaccinated, unknown or stray', 'Wild animal / bat / monkey'] }),
      sel('lac_immuno', 'Diabetes, immunosuppression, asplenia or poor circulation', YNU),
      sel('lac_tetanus', 'Tetanus immunisation', TETANUS_STATUS),
    ],
  },
  exam: {
    id: 'cond_laceration_exam', title: 'Laceration examination',
    questions: [
      exSel('lac_ex_site', 'Site', ['Hand / wrist', 'Forearm / arm', 'Leg / knee', 'Foot', 'Trunk', 'Scalp', 'Over a joint', 'Genital / perineum',
        'Neck', 'Breast', 'Pretibial (thin skin over the shin)', 'Sole of the foot', 'Toe', 'Scrotum', 'Penis', 'Vulva']),
      numQ('lac_ex_length', 'Length', 'cm'),
      exSel('lac_ex_depth', 'Depth', ['Skin only', 'Into fat', 'Through fascia / into muscle', 'Down to bone or joint']),
      exSel('lac_ex_tissue', 'Skin and tissue', ['Clean edges', 'Ragged / crushed edges', 'Flap, viable', 'Flap non-viable / tissue loss', 'Degloving']),
      exSel('lac_ex_tendon', 'Tendon function beyond the wound (against resistance)', ['Intact, painless', 'Weak or painful (partial division)', 'Absent']),
      exSel('lac_ex_nerve', 'Sensation beyond the wound', ['Normal', 'Reduced / absent']),
      exSel('lac_ex_vessel', 'Distal perfusion / pulses', ['Normal', 'Reduced / absent pulse', 'Expanding haematoma / bruit / pulsatile bleeding'], { redFlags: ['Reduced / absent pulse', 'Expanding haematoma / bruit / pulsatile bleeding'] }),
      exSel('lac_ex_joint', 'Joint capsule breached (wound over a joint)', ['No', 'Suspected / yes'], { redFlags: ['Suspected / yes'] }),
      exSel('lac_ex_fb', 'Foreign body seen or felt', ['None', 'Present']),
      exMulti('lac_ex_deep', 'Region-specific deep structures', ['None', 'Galea breached (scalp)', 'Platysma breached (neck)', 'Penetrates beyond the fascia (chest / abdomen / back)',
        'Muscle belly divided', 'Urethra / corpora (blood at the meatus)', 'Testis / tunica', 'Anal sphincter / rectum'],
        { redFlags: ['Platysma breached (neck)', 'Penetrates beyond the fascia (chest / abdomen / back)', 'Urethra / corpora (blood at the meatus)', 'Testis / tunica', 'Anal sphincter / rectum'] }),
    ],
  },
  sources: [
    'Hollander JE, Singer AJ. Laceration management. Ann Emerg Med. 1999;34(3):356-367.',
    'Stevens DL et al. IDSA practice guidelines for skin and soft tissue infections, 2014 update. Clin Infect Dis. 2014;59(2):e10-52 (animal and human bites).',
    'NICE NG184. Human and animal bites: antimicrobial prescribing (2020).',
    'WHO. Rabies vaccines: WHO position paper, April 2018. Wkly Epidemiol Rec. 2018;93(16):201-220.',
    'WHO. Tetanus vaccines: WHO position paper, 2017.',
  ],
  hardRules: c => {
    const out: string[] = [];
    if (c.is('lac_mechanism', 'High-pressure injection (paint, grease, fuel)')) out.push('High-pressure injection injury: emergency surgical decompression and debridement, however small the entry wound looks.');
    if (c.is('lac_mechanism', 'Human bite / clenched-fist (fight bite)')) out.push('A clenched-fist (fight bite) wound over a knuckle is a penetrating joint injury until proven otherwise: explore in theatre and do not close primarily.');
    return out;
  },
  plan: c => {
    const L = P.conditions.laceration;
    const dog = c.is('lac_mechanism', 'Dog bite');
    const human = c.is('lac_mechanism', 'Human bite / clenched-fist (fight bite)');
    const animal = dog || c.is('lac_mechanism', 'Other animal bite');
    const bite = animal || human || c.is('lac_contamination', 'Bite (saliva)');
    const injection = c.is('lac_mechanism', 'High-pressure injection (paint, grease, fuel)');
    const dirty = c.is('lac_contamination', 'Soil / farm / manure', 'Sewage / river water', 'Rusty metal');
    const late = c.is('lac_hours', 'Over 24') || (c.is('lac_hours', '12–24') && !c.is('lac_ex_site', 'Scalp'));
    const handFoot = c.is('lac_ex_site', 'Hand / wrist', 'Foot');
    const tissueLoss = c.is('lac_ex_tissue', 'Flap non-viable / tissue loss', 'Degloving');
    const tendon = c.is('lac_ex_tendon', 'Weak or painful (partial division)', 'Absent');
    const nerve = c.is('lac_ex_nerve', 'Reduced / absent');
    const vessel = c.is('lac_ex_vessel', 'Reduced / absent pulse', 'Expanding haematoma / bruit / pulsatile bleeding') || c.is('lac_bleeding', 'Pulsatile / not controlled');
    const joint = c.is('lac_ex_joint', 'Suspected / yes') || human;
    const fb = c.is('lac_fb', 'Yes', 'Unknown') || c.is('lac_ex_fb', 'Present') || c.is('lac_mechanism', 'Sharp (knife / glass / machete)');
    const prone = bite || dirty || late || tissueLoss || c.is('lac_mechanism', 'Blunt / crush (tear)', 'Gunshot / blast', 'Degloving / avulsion');
    const delayed = human || (bite && (handFoot || late || c.is('lac_immuno', 'Yes'))) || (dirty && late) || c.is('lac_hours', 'Over 24');
    const w = c.facts.weightKg;
    const sutureDays = c.is('lac_ex_site', 'Scalp') ? 8 : c.is('lac_ex_site', 'Leg / knee', 'Foot', 'Over a joint') ? 14 : 10;
    const out: TemplateLine[] = [
      problem('lac', `Laceration: ${[c.a('lac_ex_site'), c.num('lac_ex_length') != null ? `${c.num('lac_ex_length')} cm` : null, c.a('lac_ex_depth'), c.a('lac_mechanism'), tendon && 'tendon injury', nerve && 'nerve injury', vessel && 'vascular injury', joint && 'joint involvement'].filter(Boolean).join(' · ') || 'not described'}`,
        { patient: L.name, urgency: vessel || injection || joint ? 'urgent' : 'soon' }),
      proc('lac_explore', 'Explore under good light, adequate anaesthesia and a bloodless field; irrigate copiously (saline or drinkable tap water); remove foreign material and debride devitalised tissue', 'Wound toilet prevents infection (Hollander & Singer)'),
      delayed
        ? proc('lac_delayed', human ? 'Do not close: leave open, dress and elevate; review at 24–48 h for delayed primary closure or healing by secondary intention' : 'Leave open or loosely approximate; delayed primary closure at 48–72 h once clean', human ? 'Human bite' : 'Bite to hand / foot, late presentation, immunocompromise or heavy contamination', { patient: L.options.delayed })
        : proc('lac_close', tissueLoss ? 'Tissue loss / degloving: debride to viable tissue; cover with a skin graft or flap (degloved skin may be defatted and replaced as a graft)' : `Primary closure (sutures, staples, glue or strips by site and tension)${bite ? ' after thorough irrigation: acceptable for low-risk dog bites away from the hand / foot' : ''}`, 'Clean, early wound', { patient: L.options.repair, procedureReviewModuleId: tissueLoss ? 'skin_graft' : undefined }),
      followUp('lac_sutures', `At day ${sutureDays}`, 'Suture removal and wound check', sutureDays, { patient: 'Removal of stitches' }),
      ...counselAll('lac', L.counselling),
    ];
    if (bite) out.push(followUp('lac_bite_check', 'In 24–48 hours', 'Bite wound check for infection', 1, { patient: 'A check of the bite wound for infection' }));
    if (vessel) out.push(refer('lac_vascular', 'Vascular injury: direct pressure / tourniquet for bleeding; urgent exploration and repair (vascular / plastic surgery)', 'Pulsatile bleeding, expanding haematoma or absent distal pulse', { urgency: 'urgent' }));
    if (tendon || nerve) out.push(proc('lac_structures', 'Tendon / nerve repair in theatre (primary repair within days; nerve repair under magnification)', 'Tendon or nerve deficit beyond the wound', { urgency: 'soon', procedureReviewModuleId: tendon ? 'tendon_repair' : 'nerve_repair_hand_trauma', patient: L.options.theatre }));
    if (joint) out.push(proc('lac_joint', 'Joint exploration and washout in theatre; IV antibiotics', human ? 'Fight bite over the MCP joint' : 'Breached joint capsule', { urgency: 'urgent', patient: L.options.theatre }));
    if (injection) out.push(proc('lac_injection', 'High-pressure injection injury: emergency surgical decompression and debridement of the injected material', 'Innocent-looking entry wound, extensive deep damage', { urgency: 'urgent' }));
    if (fb || joint) out.push(inv('lac_xray', 'X-ray of the area (glass and metal show; ultrasound for wood / plastic)', fb ? 'Possible retained foreign body' : 'Joint injury / tooth fragment', { testId: 'xray', urgency: 'soon' }));
    if (bite || (dirty && !c.is('lac_hours', 'Under 6')) || joint) {
      const pen = c.facts.penicillinAllergy;
      const childDose = c.facts.isChild && w ? weightDose({ perKg: 12.5, weightKg: w, adultDose: 500 }) : null;
      out.push({ id: 'med:lac_abx', section: 'medications', text: bite ? `Co-amoxiclav ${human || handFoot || joint ? 'treatment / prophylaxis' : 'prophylaxis'} for a bite wound` : 'Co-amoxiclav for a contaminated wound',
        why: bite ? 'Bites: polymicrobial including anaerobes, Pasteurella, Eikenella (IDSA 2014; NICE NG184)' : 'Soil / sewage contamination',
        medication: { drug: pen ? 'Alternative per local guideline (penicillin allergy)' : 'Co-amoxiclav (amoxicillin / clavulanic acid)', dose: pen ? 'per local guideline' : childDose ? `${doseText(childDose)} (amoxicillin component)` : '625 mg', route: joint ? 'IV, then oral' : 'oral', frequency: 'three times a day', duration: joint ? 'per joint-infection protocol' : '3 days (prophylaxis); 5 days if treating infection',
          weightBasis: childDose?.basis, cautions: pen ? ['PENICILLIN ALLERGY recorded: e.g. doxycycline + metronidazole in adults (not in children under 12 or pregnancy), per local guideline.'] : ['Check penicillin allergy.'] },
        withheld: pen ? 'Penicillin allergy recorded: choose an alternative' : undefined,
        patient: pen ? undefined : P.medicines.coamoxiclav({ child: c.facts.isChild, dose: childDose ? doseText(childDose) : null, duration: 'for 3 days' }) });
    } else out.push({ id: 'med:lac_noabx', section: 'medications', text: 'No antibiotics for a clean, early, well-debrided wound', why: 'Prophylaxis does not reduce infection in clean lacerations', medication: { drug: 'No antibiotic', dose: '-', route: '-', frequency: '-', duration: '-', cautions: [] } });
    if (animal && !c.is('lac_animal', 'Vaccinated against rabies and can be observed for 10 days')) out.push({ id: 'med:lac_rabies', section: 'medications', urgency: 'urgent',
      text: 'Rabies post-exposure prophylaxis: wash the wound with soap and water for 15 minutes; vaccine course; rabies immunoglobulin infiltrated into and around the wound for category III (bites / scratches that break the skin)',
      why: 'WHO 2018: dog bites in Nigeria are rabies exposures unless the animal is vaccinated and observable',
      medication: { drug: 'Rabies vaccine (+ rabies immunoglobulin for category III)', dose: 'per WHO schedule', route: 'IM / intradermal; RIG into the wound', frequency: 'days 0, 3, 7 (and 14–28 per regimen)', duration: 'full course', cautions: ['Observe the animal for 10 days if possible; never delay the first dose.'] },
      patient: P.medicines.rabies() });
    const tet = tetanusLine('lac', c, 'lac_tetanus', prone);
    if (tet) out.push(tet);
    if (c.is('lac_ex_site', 'Hand / wrist')) out.push(refer('lac_hand', 'Use the Hand trauma template for hand wounds (tendon zones, digital nerves, fingertip)', 'Hand wound'));
    out.push(...lacerationRepairLines(c, { bite, human, delayed, tissueLoss, tendon, nerve, vessel, fb: c.is('lac_ex_fb', 'Present') || c.is('lac_fb', 'Yes'), dirty, late }));
    return out;
  },
  anticipatedComplications: [
    CX.woundInfection,
    comp('bite_infection', 'Bite wound infection (Pasteurella, Eikenella, anaerobes)', 'urgent', 'first 12–72 h', ['Rapid pain, redness and swelling within 24 h', 'Purulent discharge', 'Pain on moving a nearby joint'], 'Open the wound, culture, IV co-amoxiclav; theatre washout if a joint / tendon sheath is involved'),
    comp('retained_fb', 'Retained foreign body', 'routine', 'weeks', ['Persistent pain, discharge or sinus', 'Wound that will not heal'], 'Imaging (X-ray / ultrasound) and exploration'),
    comp('missed_structure', 'Missed tendon / nerve injury', 'urgent', 'first 1–2 weeks', ['Weak movement or numbness beyond the wound noticed after the swelling settles'], 'Early exploration and repair'),
    CX.dehiscence,
    CX.hypertrophicScar,
    CX.tetanus,
    CX.rabies,
    CX.nsti,
  ],
  followUp: {
    items: [FU.infection, FU.sutures, fuCheck('distal_function', 'Tendon and nerve function beyond the wound', ['Intact', 'Weak / numb']), FU.pain, FU.scarQuality, FU.tetanusGiven, FU.rabiesDoses],
    reviewIntervalDays: 2,
    dischargeCriteria: ['Healed with sutures out and full function', 'Rabies / tetanus courses completed or arranged'],
  },
};

// ── Fracture ───────────────────────────────────────────────────────────────
const GUSTILO = ['I — clean wound under 1 cm', 'II — 1–10 cm, moderate soft-tissue damage', 'IIIA — extensive soft-tissue damage, bone can be covered', 'IIIB — periosteal stripping, needs flap cover', 'IIIC — arterial injury needing repair', 'Not applicable (closed)'];

export const FRACTURE: ConditionTemplate = {
  id: 'fracture', label: 'Fracture (closed / open)', group: 'Limb', prefix: 'fx_',
  synonyms: ['fracture', 'broken bone', 'open fracture', 'compound fracture', 'closed fracture', 'broken arm', 'broken leg', 'hand fracture', 'metacarpal fracture', 'tibial fracture'],
  // Specialty audit batch 2: also refines the region-specific and open-fracture complaints.
  complaintIds: ['limb_injury', 'upper_limb_injury', 'lower_limb_injury', 'open_fracture_injury'],
  suggestFor: ['hand_injury', 'finger_injury', 'crush_injury', 'gunshot', 'rta', 'major_trauma', 'dislocation', 'neglected_injury', 'bonesetter_complication', 'fragility_fracture'],
  history: {
    id: 'cond_fracture', title: 'Fracture details',
    questions: [
      sel('fx_mechanism', 'Mechanism', ['Fall from standing', 'Fall from height', 'Motorcycle / tricycle crash', 'Car / pedestrian crash', 'Crush / machine', 'Gunshot / blast', 'Sport / twisting', 'Assault', 'Minimal trauma (pathological fracture?)']),
      numQ('fx_hours', 'Hours since injury', 'h'),
      sel('fx_other_injuries', 'Head, chest, abdominal, pelvic or spinal injury possible (ATLS primary survey)', YNU, { redFlags: ['Yes', 'Unknown'] }),
      sel('fx_bonesetter', 'Traditional bone-setter treatment', ['No', 'Yes, splint / bandage still on', 'Yes, removed'], { redFlags: ['Yes, splint / bandage still on'] }),
      sel('fx_antibiotic_time', 'Open fracture: time IV antibiotic given', ['Not yet given', 'Within 1 h of injury', 'After 1 h', 'Not applicable']),
      sel('fx_dominance', 'Hand dominance (upper limb)', ['Right', 'Left', 'Not applicable']),
      sel('fx_tetanus', 'Tetanus immunisation', TETANUS_STATUS),
    ],
  },
  exam: {
    id: 'cond_fracture_exam', title: 'Fracture examination',
    questions: [
      exSel('fx_ex_bone', 'Bone / region', ['Phalanx', 'Metacarpal', 'Scaphoid / carpus', 'Distal radius / ulna', 'Forearm shaft', 'Humerus', 'Femur', 'Tibia / fibula', 'Ankle', 'Foot (metatarsal / calcaneus)', 'Pelvis',
        // Specialty audit batch 2: the fractures a consultant plans differently.
        'Clavicle', 'Proximal humerus', 'Supracondylar / distal humerus (child)', 'Elbow / olecranon', 'Hip (neck of femur / trochanteric)', 'Patella', 'Tibial plateau', 'Spine', 'Other']),
      exSel('fx_ex_open', 'Skin over the fracture', ['Closed', 'Open: wound communicates with the fracture'], { redFlags: ['Open: wound communicates with the fracture'] }),
      exSel('fx_ex_gustilo', 'Gustilo–Anderson type (open; confirm at debridement)', GUSTILO, { redFlags: ['IIIB — periosteal stripping, needs flap cover', 'IIIC — arterial injury needing repair'] }),
      exSel('fx_ex_contamination', 'Wound contamination (open)', ['Clean', 'Soil / farm', 'Gross (sewage, river water, marine)', 'Not applicable'], { redFlags: ['Gross (sewage, river water, marine)'] }),
      exSel('fx_ex_nv', 'Distal neurovascular status', ['Intact', 'Pulse reduced / absent', 'Sensory / motor deficit', 'Both'], { redFlags: ['Pulse reduced / absent', 'Sensory / motor deficit', 'Both'] }),
      exMulti('fx_ex_compartment', 'Compartment syndrome features', ['None', 'Pain out of proportion', 'Pain on passive stretch', 'Tense, swollen compartment', 'Paraesthesia', 'Pulseless (late)'],
        { redFlags: ['Pain out of proportion', 'Pain on passive stretch', 'Tense, swollen compartment', 'Paraesthesia', 'Pulseless (late)'] }),
      exSel('fx_ex_deformity', 'Deformity', ['Undisplaced', 'Displaced / angulated', 'Rotational (fingers scissor on flexion)', 'Dislocation / fracture-dislocation']),
      exSel('fx_ex_skin_threat', 'Skin tented or blanched over the fracture', ['No', 'Yes'], { redFlags: ['Yes'] }),
      // Specialty audit batch 2 (BOAST 10 compartment pressure; Tscherne closed soft-tissue grade; Salter–Harris).
      numQ('fx_ex_delta_p', 'Delta pressure: diastolic BP minus compartment pressure (if measured)', 'mmHg'),
      exSel('fx_ex_tscherne', 'Closed soft-tissue injury (Tscherne)', ['C0 — minimal', 'C1 — abrasion / contusion', 'C2 — deep abrasion, muscle contusion, impending compartment syndrome', 'C3 — extensive crush, degloving, compartment syndrome', 'Not applicable (open)'],
        { redFlags: ['C3 — extensive crush, degloving, compartment syndrome'] }),
      exSel('fx_ex_physis', 'Growth plate involved (child: Salter–Harris)', ['Not applicable', 'I', 'II', 'III', 'IV', 'V'], { redFlags: ['III', 'IV', 'V'] }),
      exSel('fx_ex_fixation_plan', 'Definitive plan', ['Non-operative (cast / brace / sling)', 'Closed reduction and cast', 'Closed reduction and K-wires', 'ORIF (plate / screws / tension band)', 'Intramedullary nail', 'External fixator (temporary or definitive)', 'Arthroplasty', 'Traction (no implant available / affordable)', 'Undecided']),
    ],
  },
  classification: { name: 'Gustilo–Anderson classification of open fractures', source: 'Gustilo RB, Anderson JT. Prevention of infection in the treatment of one thousand and twenty-five open fractures of long bones. J Bone Joint Surg Am. 1976;58(4):453-458; Gustilo RB, Mendoza RM, Williams DN. J Trauma. 1984;24(8):742-746.' },
  sources: [
    'BOA / BAPRAS. BOAST 4: Open fractures (2017); Standards for the management of open fractures (Oxford University Press, 2020).',
    'American College of Surgeons. ATLS Advanced Trauma Life Support, 10th edition (2018): musculoskeletal trauma.',
    'BOA. BOAST 10: Diagnosis and management of compartment syndrome of the limbs (2014, updated 2021).',
    'NICE NG37. Fractures (complex): assessment and management (2016); NICE NG89. Venous thromboembolism in over 16s (2018).',
    'Gustilo RB, Anderson JT. J Bone Joint Surg Am. 1976;58(4):453-458.',
    'WHO. Tetanus vaccines: WHO position paper, 2017.',
  ],
  hardRules: c => {
    const out: string[] = [];
    if (c.is('fx_ex_open', 'Open: wound communicates with the fracture')) out.push(
      'Open fracture: IV antibiotics as soon as possible and within 1 hour of injury (BOAST 4).',
      'Open fracture: photograph the wound, remove gross contamination, cover with a saline-soaked dressing and splint — no formal washout or probing in the emergency department.',
    );
    if (c.is('fx_ex_compartment', 'Pain out of proportion', 'Pain on passive stretch', 'Tense, swollen compartment', 'Paraesthesia', 'Pulseless (late)'))
      out.push('Suspected compartment syndrome: split the cast and dressings to skin now; if not settling, emergency fasciotomy — do not wait for loss of pulses.');
    if (c.is('fx_ex_nv', 'Pulse reduced / absent', 'Both') || c.is('fx_ex_gustilo', 'IIIC — arterial injury needing repair'))
      out.push('Pulseless limb after a fracture: realign and splint, then emergency vascular exploration / shunt (warm ischaemia within 3–4 hours).');
    return out;
  },
  plan: c => {
    const L = P.conditions.fracture;
    const open = c.is('fx_ex_open', 'Open: wound communicates with the fracture');
    const g = String(c.a('fx_ex_gustilo') ?? '');
    const gType = g && !g.startsWith('Not') ? g.split(' —')[0] : null;
    const gross = c.is('fx_ex_contamination', 'Gross (sewage, river water, marine)');
    const deltaP = c.num('fx_ex_delta_p');
    const compartment = c.is('fx_ex_compartment', 'Pain out of proportion', 'Pain on passive stretch', 'Tense, swollen compartment', 'Paraesthesia', 'Pulseless (late)') || (deltaP != null && deltaP < 30);
    const pulseless = c.is('fx_ex_nv', 'Pulse reduced / absent', 'Both') || gType === 'IIIC';
    const nerve = c.is('fx_ex_nv', 'Sensory / motor deficit', 'Both');
    const hand = c.is('fx_ex_bone', 'Phalanx', 'Metacarpal', 'Scaphoid / carpus');
    const lowerLimb = c.is('fx_ex_bone', 'Femur', 'Tibia / fibula', 'Ankle', 'Foot (metatarsal / calcaneus)', 'Pelvis');
    const highEnergy = c.is('fx_mechanism', 'Fall from height', 'Motorcycle / tricycle crash', 'Car / pedestrian crash', 'Crush / machine', 'Gunshot / blast') || gType?.startsWith('III');
    const w = c.facts.weightKg;
    const out: TemplateLine[] = [
      problem('fx', `${open ? 'OPEN' : 'Closed'} fracture: ${[c.a('fx_ex_bone'), c.a('fx_ex_deformity'), gType ? `Gustilo–Anderson ${gType}` : null, pulseless ? 'pulse deficit' : null, nerve ? 'nerve deficit' : null, compartment ? 'COMPARTMENT SYNDROME SUSPECTED' : null].filter(Boolean).join(' · ') || 'site not documented'}`,
        { patient: L.name, urgency: open || compartment || pulseless ? 'urgent' : 'soon' }),
      inv('fx_xray', `X-ray: two views at right angles including the joint above and below${hand ? ' (hand: PA, lateral and oblique; scaphoid views if snuffbox tenderness)' : ''}`, 'Define the fracture', { testId: 'xray', urgency: open ? 'urgent' : 'soon' }),
      proc('fx_splint', 'Analgesia; realign gross deformity with traction; well-padded splint / backslab (not a circumferential cast in the first 48 h); elevate; neurovascular check before and after', 'Splinting relieves pain and protects soft tissues', { patient: L.options.splint }),
      monitor('fx_nv', 'Neurovascular and compartment checks hourly for the first 24 h (pain on passive stretch, tense compartment, sensation, capillary refill)', { urgency: compartment ? 'urgent' : undefined }),
      refer('fx_ortho', `${hand ? 'Hand surgery' : 'Orthopaedics'}: definitive management (reduction, fixation)${open ? ' — joint orthoplastic care (orthopaedic and plastic surgeons together)' : ''}`, 'Fracture care', { urgency: open || pulseless || compartment ? 'urgent' : 'soon', patient: L.options.fixation }),
      ...counselAll('fx', L.counselling),
    ];
    if (c.is('fx_other_injuries', 'Yes', 'Unknown') || highEnergy) out.push(refer('fx_atls', 'ATLS primary survey first (airway with C-spine control, breathing, circulation / haemorrhage, disability) — the limb waits until life-threats are treated', 'High-energy mechanism or possible other injuries', { urgency: 'urgent' }));
    if (c.is('fx_bonesetter', 'Yes, splint / bandage still on')) out.push(proc('fx_bonesetter', 'Remove the traditional splint / bandage now; inspect for ischaemia, pressure sores, compartment syndrome and gangrene', 'Tight traditional splints cause limb gangrene', { urgency: 'urgent' }));
    if (c.is('fx_ex_skin_threat', 'Yes')) out.push(proc('fx_skin', 'Reduce urgently: tented / blanched skin over the fracture will necrose and convert to an open fracture', 'Skin under threat', { urgency: 'urgent' }));
    if (open) {
      const pen = c.facts.penicillinAllergy;
      const childDose = c.facts.isChild && w ? weightDose({ perKg: 30, weightKg: w, adultDose: 1200 }) : null;
      out.push({ id: 'med:fx_open_abx', section: 'medications', urgency: 'urgent',
        text: `${pen ? 'Penicillin allergy: cefuroxime (non-severe allergy) or clindamycin (severe / anaphylaxis)' : 'Co-amoxiclav'} IV within 1 hour of injury, continued until wound debridement / definitive soft-tissue closure (maximum 72 h); add gentamicin at debridement per local guideline`,
        why: c.is('fx_antibiotic_time', 'Not yet given') ? 'Open fracture, antibiotic NOT yet given (BOAST 4: within 1 h)' : 'Open fracture (BOAST 4)',
        medication: { drug: pen ? 'Cefuroxime (non-severe penicillin allergy) or clindamycin (severe allergy)' : 'Co-amoxiclav (amoxicillin / clavulanic acid)', dose: pen ? (c.facts.isChild ? 'per BNFc by weight, never above the adult dose' : 'cefuroxime 1.5 g, or clindamycin 600 mg') : childDose ? doseText(childDose) : '1.2 g', route: 'IV', frequency: pen ? 'cefuroxime every 8 hours; clindamycin every 6 hours' : 'every 8 hours', duration: 'until definitive soft-tissue closure, maximum 72 h', weightBasis: pen ? undefined : childDose?.basis,
          cautions: [pen ? 'Penicillin allergy recorded: cefuroxime if the allergy was non-severe (rash only); clindamycin if anaphylaxis, angioedema or severe reaction.' : 'Check penicillin allergy (alternatives: cefuroxime for non-severe allergy, clindamycin for severe allergy).', ...(childDose && !pen ? ['Child: 30 mg/kg, never above the adult dose (BNFc).'] : [])] },
        patient: P.medicines.dripAntibiotic() });
      out.push(proc('fx_open_care', `Open fracture: photograph, remove gross contamination, saline-soaked dressing, splint; debridement in theatre by senior orthopaedic and plastic surgeons ${gross || pulseless || compartment ? 'IMMEDIATELY (gross contamination / vascular injury / compartment syndrome)' : highEnergy ? 'within 12 h (high-energy)' : 'within 24 h'}; stabilisation; definitive soft-tissue cover within 72 h ("fix and flap")`,
        'BOAST 4 / BOA–BAPRAS standards', { urgency: 'urgent', procedureReviewModuleId: gType === 'IIIB' ? 'free_flap' : 'local_regional_flap', patient: L.options.openFracture }));
      out.push(repairLine('fx_wound', 'trauma-any-001', 'Open fracture wound: formal debridement and washout (BOAST 4)', { urgency: 'urgent' }));
      if (gType?.startsWith('III') || gross) out.push(repairLine('fx_dpc', 'trauma-any-002', `Open fracture${gType ? ` (Gustilo–Anderson ${gType})` : ''}${gross ? ', gross contamination' : ''}: closure or cover once clean, within 72 h`));
      if (gType === 'IIIB' || gType === 'IIIC') out.push(proc('fx_cover', 'Plan soft-tissue reconstruction (local / free flap) with the fixation; NPWT only as a short bridge (not a substitute for cover)', `Gustilo–Anderson ${gType}`, { urgency: 'urgent', procedureReviewModuleId: 'free_flap' }));
    }
    if (pulseless) out.push(refer('fx_vascular', 'Emergency vascular exploration / shunt after realignment; on-table angiography if needed', 'Absent / reduced distal pulse after realignment', { urgency: 'urgent' }));
    if (compartment) out.push(proc('fx_fasciotomy', 'Split the cast / dressings to skin, limb at heart level; if no improvement within 30–60 min: emergency fasciotomy of all compartments (two-incision for the leg)', 'Compartment syndrome (BOAST 10)', { urgency: 'urgent' }));
    if (c.is('fx_ex_deformity', 'Rotational (fingers scissor on flexion)')) out.push(proc('fx_rotation', 'Rotational malalignment of a finger: reduce and fix (K-wires / screws)', 'Scissoring fingers do not remodel', { urgency: 'soon' }));
    if (c.is('fx_mechanism', 'Minimal trauma (pathological fracture?)')) out.push(inv('fx_pathological', 'Possible pathological fracture: calcium, ALP, FBC, ESR, myeloma screen, imaging of the lesion; biopsy before fixation if a primary bone tumour is possible', 'Fracture after minimal trauma', { testId: 'fbc', urgency: 'soon' }));
    if (lowerLimb && !c.facts.isChild) out.push(monitor('fx_vte', 'VTE risk assessment for lower-limb immobilisation (Caprini in the clerking); pharmacological prophylaxis per NICE NG89 / local guideline'));
    // Specialty audit batch 2: the definitive plan a consultant writes by bone, growth plate and soft tissue.
    const bone = String(c.a('fx_ex_bone') ?? '');
    const DEFINITIVE: Record<string, string> = {
      'Clavicle': 'Clavicle: broad-arm sling and early movement; fixation for tented skin, open fracture, floating shoulder or a fully displaced / shortened midshaft fracture in an active adult',
      'Proximal humerus': 'Proximal humerus: collar and cuff with early pendulum exercises for most (PROFHER); fixation / arthroplasty for fracture-dislocation or head-split',
      'Supracondylar / distal humerus (child)': 'Supracondylar fracture (child, BOAST 11): Gartland I backslab; displaced — closed reduction and K-wires in theatre; white pulseless hand — emergency reduction ± exploration',
      'Distal radius / ulna': 'Distal radius: manipulation and cast if displaced; K-wires or volar locking plate if unstable, intra-articular or redisplaced (BOAST 2017)',
      'Forearm shaft': 'Forearm shaft: adult — ORIF with plates (both bones / Monteggia / Galeazzi); child — manipulation and above-elbow cast, elastic nails if unstable',
      'Hip (neck of femur / trochanteric)': 'Hip fracture: surgery on the day of or the day after admission — hemiarthroplasty / total hip replacement (displaced intracapsular), sliding hip screw or nail (extracapsular); use the hip fracture template',
      'Femur': 'Femoral shaft: reamed intramedullary nail within 24 h (damage-control external fixation if unstable); child by age — spica, elastic nails or nail / plate',
      'Patella': 'Patella: tension-band wiring / fixation if the extensor mechanism is disrupted or displaced over 2–3 mm; otherwise cylinder cast / brace',
      'Tibial plateau': 'Tibial plateau: spanning external fixator while swollen, then ORIF when the skin allows; undisplaced — hinged brace, non-weight-bearing',
      'Tibia / fibula': 'Tibial shaft: reamed intramedullary nail (adult displaced); long-leg cast for stable / child',
      'Ankle': 'Ankle (BOAST 12): reduce a fracture-dislocation immediately; stable — weight-bearing boot / cast; unstable — ORIF within 24–48 h or once the skin wrinkles',
      'Pelvis': 'Pelvis: binder, tranexamic acid, haemorrhage control; definitive fixation by a pelvic surgeon',
      'Spine': 'Spine: spinal precautions; NICE NG41 imaging; spinal surgeon for unstable injuries or deficit',
    };
    if (DEFINITIVE[bone]) out.push(proc('fx_definitive', DEFINITIVE[bone], 'Definitive care by fracture site', { urgency: open || pulseless || compartment || bone.startsWith('Hip') ? 'urgent' : 'soon', patient: L.options.fixation }));
    if (c.is('fx_ex_physis', 'III', 'IV')) out.push(proc('fx_physis', 'Salter–Harris III / IV: anatomical (open if needed) reduction of the joint surface and growth plate; follow up to skeletal maturity for growth arrest', 'Intra-articular growth-plate fracture', { urgency: 'soon' }));
    if (c.is('fx_ex_physis', 'V')) out.push(monitor('fx_physis_v', 'Salter–Harris V (crush of the growth plate): warn about growth arrest; long-leg X-rays every 6 months until maturity'));
    if (c.is('fx_ex_tscherne', 'C2 — deep abrasion, muscle contusion, impending compartment syndrome', 'C3 — extensive crush, degloving, compartment syndrome')) out.push(proc('fx_soft_tissue', 'Severe closed soft-tissue injury (Tscherne C2–C3): temporary spanning external fixation and delayed definitive fixation when the skin allows; compartment watch', 'Closed soft-tissue injury', { urgency: 'urgent' }));
    if (c.is('fx_ex_fixation_plan', 'External fixator (temporary or definitive)')) out.push(counsel('fx_pinsite', 'Pin-site care daily (or as the unit protocol): clean around each pin, look for redness, discharge or loosening, and report it early', { patient: 'Clean around each metal pin as the nurse showed you, and come back early if a pin becomes red, painful, loose or leaks pus.' }));
    if (c.is('fx_ex_fixation_plan', 'Traction (no implant available / affordable)')) out.push(monitor('fx_traction', 'Skeletal traction: daily pin sites, pressure areas 2-hourly turns, chest physiotherapy, VTE prophylaxis, check alignment with X-ray weekly'));
    out.push(followUp('fx_clinic', open ? 'Daily while admitted' : 'Within 72 hours', open ? 'Wound, fixation and flap review' : 'Fracture clinic: X-ray check of position; cast once swelling settles', open ? 1 : 3, { patient: 'A check of the fracture and the splint' }));
    out.push(followUp('fx_union', 'At 6 weeks', 'Clinical and X-ray union; start mobilisation / therapy', 42, { patient: 'A check that the bone is healing' }));
    const tet = tetanusLine('fx', c, 'fx_tetanus', open);
    if (tet) out.push(tet);
    return out;
  },
  anticipatedComplications: [
    CX.compartment,
    comp('fx_vascular', 'Vascular injury / limb ischaemia', 'emergency', 'first 24 h', ['Absent or weak distal pulse', 'Pale, cold limb; expanding haematoma'], 'Realign; emergency vascular exploration / shunt'),
    comp('fracture_related_infection', 'Fracture-related infection / osteomyelitis', 'urgent', 'weeks 1–6 (open fractures, fixation)', ['Wound discharge or breakdown over the fracture / metalwork', 'Fever, rising CRP', 'Sinus'], 'Debridement, deep tissue cultures, targeted antibiotics; retain / exchange metalwork per orthopaedics'),
    comp('cast_problems', 'Cast / splint complications (pressure sore, tight cast)', 'urgent', 'first 2 weeks', ['Burning pain under the cast', 'Swollen, discoloured fingers / toes', 'Smell or discharge from the cast'], 'Split / window or replace the cast'),
    comp('flap_failure', 'Flap tip necrosis / flap failure', 'urgent', 'first 72 h', ['Dark, congested or pale flap', 'Poor capillary refill'], 'Release tight sutures / dressings; return to theatre if threatened'),
    comp('fx_malunion', 'Malunion / loss of reduction', 'routine', 'weeks 1–3 (redisplacement), months (malunion)', ['Deformity or rotation on X-ray / examination', 'Scissoring fingers'], 'Re-manipulate / fix early; corrective osteotomy later'),
    comp('fx_nonunion', 'Delayed union / non-union', 'routine', 'months 3–9', ['Persistent pain and movement at the fracture', 'No bridging callus on X-ray'], 'Optimise smoking, nutrition, infection; revision fixation ± bone graft'),
    CX.stiffness,
    CX.vte,
    CX.crps,
    // Specialty audit batch 2.
    PIN_SITE_INFECTION,
    FAT_EMBOLISM,
    comp('fx_growth_arrest', 'Growth arrest after a growth-plate fracture (child)', 'routine', 'months 6–24', ['Limb-length difference', 'Angular deformity developing', 'Physeal bar on X-ray'], 'Long-leg X-rays every 6 months to maturity; bar resection, epiphysiodesis or osteotomy'),
  ],
  followUp: {
    items: [FU.neurovascular, fuCheck('compartment_check', 'Compartment check (pain on passive stretch, tense compartment)', ['Soft, no pain on stretch', 'Concern']), FU.splint, fuCheck('xray_position', 'X-ray: position', ['Maintained', 'Lost / redisplaced', 'Not taken']), fuCheck('xray_union', 'X-ray: union', ['No callus', 'Callus', 'Bridging / united']), FU.infection, FU.pain, FU.rom, FU.returnToFunction,
      // Specialty audit batch 2: union scored, weight-bearing status, pin sites.
      RUST_SCORE, WEIGHT_BEARING, PIN_SITES, fuCheck('fx_clinical_union', 'Clinical union (no pain or movement at the fracture on stress)', ['Not united', 'Clinically united'])],
    reviewIntervalDays: 7,
    dischargeCriteria: ['Clinical and radiological union with functional range of motion', 'Open fracture: wound healed and no sign of infection at 6–12 months'],
  },
};

// ── Necrotising soft-tissue infection ──────────────────────────────────────

/**
 * LRINEC (Wong 2004) from its six results: an aid only — a low score never
 * excludes necrotising infection. Null when any result is missing.
 */
export function lrinec(r: { crpMgL: number | null; wbc: number | null; hbGdl: number | null; naMmolL: number | null; creatUmolL: number | null; glucoseMmolL: number | null }): number | null {
  const { crpMgL, wbc, hbGdl, naMmolL, creatUmolL, glucoseMmolL } = r;
  if ([crpMgL, wbc, hbGdl, naMmolL, creatUmolL, glucoseMmolL].some(v => v == null)) return null;
  return (crpMgL! >= 150 ? 4 : 0) + (wbc! > 25 ? 2 : wbc! >= 15 ? 1 : 0) + (hbGdl! < 11 ? 2 : hbGdl! <= 13.5 ? 1 : 0)
    + (naMmolL! < 135 ? 2 : 0) + (creatUmolL! > 141 ? 2 : 0) + (glucoseMmolL! > 10 ? 1 : 0);
}

const NSTI_SKIN = ['Erythema only', 'Tense oedema beyond the erythema', 'Bullae (clear or haemorrhagic)', 'Grey / dusky / necrotic skin', 'Crepitus', 'Skin anaesthesia', 'Dishwater discharge'];

export const NSTI: ConditionTemplate = {
  id: 'necrotising_soft_tissue_infection', label: 'Necrotising soft-tissue infection', group: 'Wounds', prefix: 'nsti_',
  synonyms: ['necrotising fasciitis', 'necrotizing fasciitis', 'NSTI', 'necrotising soft tissue infection', 'necrotizing soft tissue infection', 'flesh-eating infection', 'Fournier gangrene', "Fournier's gangrene", 'gas gangrene', 'synergistic gangrene'],
  complaintIds: [],
  suggestFor: ['cellulitis', 'wound_infection', 'gangrene', 'perianal', 'foot_ulcer', 'snake_bite', 'abscess', 'skin_loss', 'genital_ulcer'],
  woundProtocol: true,
  history: {
    id: 'cond_nsti', title: 'Necrotising infection screen',
    questions: [
      sel('nsti_onset', 'How fast it has spread', ['Over days', 'Over hours'], { redFlags: ['Over hours'] }),
      sel('nsti_pain', 'Pain out of proportion to the skin findings', YNU, { redFlags: ['Yes'] }),
      sel('nsti_portal', 'Likely portal of entry', ['Wound / injection site', 'Recent surgery', 'Perineal / genital (Fournier)', 'Insect / snake bite', 'Native incision / scarification', 'Diabetic foot', 'Chickenpox (child)', 'None found']),
      multi('nsti_risk', 'Risk factors', ['Diabetes', 'HIV / immunosuppression', 'Chronic kidney or liver disease', 'Injecting drug use', 'Recent NSAID use', 'Obesity', 'Peripheral arterial disease', 'None']),
      multi('nsti_systemic', 'Systemic features', ['Fever / rigors', 'Confusion', 'Vomiting / diarrhoea', 'Reduced urine', 'None'], { redFlags: ['Confusion', 'Reduced urine'] }),
    ],
  },
  exam: {
    id: 'cond_nsti_exam', title: 'Necrotising infection examination',
    questions: [
      exSel('nsti_ex_site', 'Site', ['Lower limb', 'Upper limb', 'Perineum / genitalia (Fournier)', 'Trunk / abdominal wall', 'Head and neck']),
      exMulti('nsti_ex_skin', 'Skin and soft tissue', NSTI_SKIN, { redFlags: NSTI_SKIN.slice(1) }),
      numQ('nsti_ex_spread', 'Spread beyond the marked margin since first seen', 'cm'),
      numQ('nsti_ex_hours_marked', 'Hours since the margin was marked', 'h'),
      exSel('nsti_ex_haemodynamics', 'Haemodynamics', ['Stable', 'Tachycardic', 'Hypotensive / shocked'], { redFlags: ['Tachycardic', 'Hypotensive / shocked'] }),
      exSel('nsti_ex_finger', 'Finger test / bedside exploration (if done)', ['Not done', 'Negative', 'Positive (fascia separates easily, no bleeding, dishwater fluid)'], { redFlags: ['Positive (fascia separates easily, no bleeding, dishwater fluid)'] }),
      numQ('nsti_lab_crp', 'CRP', 'mg/L'), numQ('nsti_lab_wbc', 'White cell count', '×10⁹/L'), numQ('nsti_lab_hb', 'Haemoglobin', 'g/dL'),
      numQ('nsti_lab_na', 'Sodium', 'mmol/L'), numQ('nsti_lab_creat', 'Creatinine', 'µmol/L'), numQ('nsti_lab_glucose', 'Glucose', 'mmol/L'),
    ],
  },
  classification: { name: 'LRINEC score (adjunct only); Fournier gangrene severity where perineal', source: 'Wong CH, Khin LW, Heng KS, Tan KC, Low CO. The LRINEC (Laboratory Risk Indicator for Necrotizing Fasciitis) score. Crit Care Med. 2004;32(7):1535-1541.' },
  sources: [
    'Sartelli M et al. 2018 WSES/SIS-E consensus conference: recommendations for the management of skin and soft-tissue infections. World J Emerg Surg. 2018;13:58.',
    'Stevens DL et al. IDSA practice guidelines for skin and soft tissue infections, 2014 update. Clin Infect Dis. 2014;59(2):e10-52.',
    'Wong CH et al. Crit Care Med. 2004;32(7):1535-1541 (LRINEC).',
    'Fernando SM et al. Necrotizing soft tissue infection: diagnostic accuracy of physical examination, imaging, and LRINEC score. Ann Surg. 2019;269(1):58-65.',
    'Surviving Sepsis Campaign: international guidelines for management of sepsis and septic shock 2021. Crit Care Med. 2021;49(11):e1063-e1143.',
  ],
  woundSignals: c => ({ infected: true, febrile: c.is('nsti_systemic', 'Fever / rigors') || c.facts.febrile, largeOrDeep: true, largeExudingWound: true }),
  hardRules: () => [
    'Necrotising soft-tissue infection is a surgical emergency: emergency surgical exploration and debridement as soon as it is suspected — never wait for imaging or laboratory results.',
    'LRINEC is an aid only: a low score does not exclude necrotising infection.',
  ],
  plan: c => {
    const L = P.conditions.necrotising_soft_tissue_infection;
    const score = lrinec({ crpMgL: c.num('nsti_lab_crp'), wbc: c.num('nsti_lab_wbc'), hbGdl: c.num('nsti_lab_hb'), naMmolL: c.num('nsti_lab_na'), creatUmolL: c.num('nsti_lab_creat'), glucoseMmolL: c.num('nsti_lab_glucose') });
    const shock = c.is('nsti_ex_haemodynamics', 'Hypotensive / shocked');
    const fournier = c.is('nsti_ex_site', 'Perineum / genitalia (Fournier)') || c.is('nsti_portal', 'Perineal / genital (Fournier)');
    const child = c.facts.isChild;
    const signs = list(c.a('nsti_ex_skin')).filter(x => NSTI_SKIN.slice(1).includes(x));
    const out: TemplateLine[] = [
      problem('nsti', `Suspected necrotising soft-tissue infection: ${[c.a('nsti_ex_site'), signs.length ? signs.join(', ') : null, c.is('nsti_pain', 'Yes') ? 'pain out of proportion' : null, shock ? 'SHOCK' : null, score != null ? `LRINEC ${score} (aid only)` : null].filter(Boolean).join(' · ') || 'clinical suspicion'}`,
        { patient: L.name, urgency: 'urgent' }),
      proc('nsti_debride', 'EMERGENCY surgical exploration and radical debridement of all necrotic tissue back to bleeding, healthy tissue — within hours of suspicion; tissue for Gram stain, culture and histology; planned re-look in theatre at 24 h and every 24–48 h until no further necrosis', 'WSES/SIS-E 2018; IDSA 2014: early complete debridement is the main determinant of survival',
        { urgency: 'urgent', procedureReviewModuleId: 'necrotising_soft_tissue_infection', patient: L.options.debridement }),
      proc('nsti_resus', `Sepsis bundle now: two large-bore cannulas, blood cultures before antibiotics, lactate, ${child ? 'fluid boluses of 10–20 mL/kg per paediatric sepsis guideline' : '30 mL/kg crystalloid for hypotension or lactate 4 mmol/L or more'}, urinary catheter; HDU / ICU`, 'Surviving Sepsis Campaign 2021', { urgency: 'urgent' }),
      { id: 'med:nsti_abx', section: 'medications', urgency: 'urgent',
        text: 'Empirical IV broad-spectrum antibiotics within 1 hour, per local guideline: e.g. piperacillin-tazobactam (or a carbapenem) PLUS clindamycin (toxin suppression), plus MRSA cover (vancomycin / linezolid) if risk; narrow to cultures',
        why: 'WSES/SIS-E 2018; IDSA 2014 (polymicrobial or group A streptococcal infection)',
        medication: { drug: 'Broad-spectrum IV antibiotics + clindamycin, per local guideline', dose: child ? 'per BNFc by weight, never above the adult dose' : 'per local guideline / renal function', route: 'IV', frequency: 'per drug', duration: 'until no further debridement is needed and the patient is improving (often 48–72 h after the last debridement)',
          cautions: [c.facts.penicillinAllergy ? 'PENICILLIN ALLERGY recorded: avoid piperacillin-tazobactam; choose an alternative per local guideline.' : 'Check allergies.', 'Adjust for renal function.'] },
        patient: P.medicines.dripAntibiotic() },
      inv('nsti_bloods', 'FBC, U&E, CRP, glucose, lactate, CK, coagulation, blood cultures, group and crossmatch', 'Severity, sepsis and theatre', { testId: 'fbc', analytes: ['wbc', 'hb', 'crp', 'na', 'creatinine', 'glucose', 'lactate'], urgency: 'urgent' }),
      monitor('nsti_margin', 'Mark the margin; hourly observations and urine output; re-examine the margin every 2–4 h until theatre', { urgency: 'urgent' }),
      proc('nsti_reconstruct', 'After source control: NPWT / dressings, then split-thickness skin grafts or flaps once clean; nutrition support for the large wound', 'Large wound after debridement', { procedureReviewModuleId: 'skin_graft', patient: L.options.reconstruction }),
      ...counselAll('nsti', L.counselling),
    ];
    out.push(inv('nsti_imaging', 'Imaging ONLY if it does not delay theatre (CT for gas / fascial fluid if diagnosis is genuinely uncertain and the patient is stable)', 'Imaging cannot exclude NSTI and must not delay surgery', { testId: 'xray' }));
    if (score != null) out.push(monitor('nsti_lrinec', `LRINEC ${score}: ${score >= 8 ? 'high' : score >= 6 ? 'intermediate' : 'low'} — an aid only; a low score does NOT exclude necrotising infection; clinical suspicion mandates exploration`));
    if (fournier) out.push(refer('nsti_fournier', "Urology (and general surgery for faecal diversion if the perineum is extensively involved); testes are usually spared", "Fournier's gangrene", { urgency: 'urgent' }));
    if (c.facts.diabetes || c.is('nsti_risk', 'Diabetes')) out.push(monitor('nsti_glucose', 'Hourly capillary glucose; variable-rate insulin per protocol', { urgency: 'urgent' }));
    if (c.is('nsti_ex_site', 'Lower limb', 'Upper limb')) out.push(proc('nsti_amputation', 'Amputation if the limb is non-salvageable or the infection cannot be controlled (consent for this at the first operation)', 'Limb NSTI', { procedureReviewModuleId: 'lower_limb_amputation' }));
    if (c.is('nsti_portal', 'Chickenpox (child)') || child) out.push(refer('nsti_paeds', 'Paediatrics / paediatric ICU (group A streptococcal toxic shock risk; consider IV immunoglobulin per guideline)', 'Child with necrotising infection', { urgency: 'urgent' }));
    return out;
  },
  anticipatedComplications: [
    comp('septic_shock', 'Septic / toxic shock and multi-organ failure', 'emergency', 'first 72 h', ['Hypotension despite fluids', 'Rising lactate, falling urine output', 'Rash, confusion (toxic shock)'], 'ICU: vasopressors, source control, review antibiotics; IV immunoglobulin for streptococcal toxic shock per guideline'),
    comp('nsti_progression', 'Progression needing further debridement', 'emergency', 'every 24–48 h until controlled', ['Necrosis or erythema beyond the debrided edge', 'Rising lactate / CRP, worsening organ function'], 'Planned and on-demand re-look in theatre'),
    comp('aki', 'Acute kidney injury', 'urgent', 'first 72 h', ['Urine output under 0.5 mL/kg/h', 'Rising creatinine, potassium'], 'Fluids, stop nephrotoxins, dose-adjust antibiotics, renal team'),
    CX.stumpBreakdown,
    comp('nsti_wound', 'Large open wound (exposed structures, protein loss)', 'routine', 'weeks', ['Exudate loss, falling albumin', 'Exposed tendon / bone / testes'], 'NPWT, nutrition, grafts / flaps; physiotherapy'),
    comp('dic', 'Disseminated intravascular coagulation', 'emergency', 'first 72 h', ['Bleeding from cannula sites', 'Low platelets, prolonged clotting'], 'Blood products per haematology; source control'),
    CX.vte,
  ],
  followUp: {
    items: [fuMeasure('debridements', 'Number of debridements so far', 'operations'), fuCheck('nsti_margin_status', 'Margin of infection', ['Controlled', 'Progressing']), FU.woundArea, FU.temperature, fuMeasure('lactate', 'Lactate', 'mmol/L'), fuMeasure('crp', 'CRP', 'mg/L'), FU.urineOutput, FU.graftTake, FU.weight, FU.pain],
    reviewIntervalDays: 1,
    dischargeCriteria: ['No further necrosis, off IV antibiotics, wound closed or on a clear outpatient dressing / NPWT plan', 'Rehabilitation and wound-clinic follow-up arranged'],
  },
};

export const ACUTE_TEMPLATES: ConditionTemplate[] = [ACUTE_BURN, LACERATION, FRACTURE, NSTI];
