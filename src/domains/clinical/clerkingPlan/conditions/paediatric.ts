/**
 * The paediatric add-on: NOT a condition template. It applies to any
 * clerking of a child under 16, whatever the condition, adding a history
 * module (birth, immunisation per the Nigerian NPI schedule, growth,
 * development, feeding, informant, safeguarding prompts), examination
 * additions, plan lines, complications and follow-up items.
 *
 * Not yet wired into the clerking UI (a later stage): `withPaediatricAddon`
 * and `withPaediatricExam` are ready for the engine to call. Pure.
 *
 * Safeguarding lines carry no patient text: the patient copy may be read by
 * others (patient-pack/locale rules).
 */
import type { ExamSection, QuestionModule } from '../../clerking/types';
import type { AnticipatedComplication, ConditionContext, FollowUpSpec, TemplateLine } from './types';
import { CX, FU, YNU, comp, counsel, exSel, fuAsk, fuCheck, fuMeasure, fuScore, monitor, multi, numQ, problem, proc, refer, sel } from './kit';

/** Under this age (years) the add-on applies. */
export const PAEDIATRIC_UNDER_YEARS = 16;

export const isPaediatric = (ageYears: number | null | undefined): boolean =>
  typeof ageYears === 'number' && Number.isFinite(ageYears) && ageYears >= 0 && ageYears < PAEDIATRIC_UNDER_YEARS;

export interface PaediatricAddon {
  id: 'paediatric';
  label: string;
  prefix: string;
  history: QuestionModule;
  exam: ExamSection;
  sources: string[];
  plan: (c: ConditionContext) => TemplateLine[];
  hardRules: (c: ConditionContext) => string[];
  anticipatedComplications: AnticipatedComplication[];
  followUp: FollowUpSpec;
}

/** Nigerian NPI routine schedule, by contact (NPHCDA). */
export const NPI_CONTACTS = [
  'Birth (BCG, OPV0, hepatitis B birth dose)',
  '6 weeks (Penta 1, PCV 1, OPV 1, rotavirus 1, IPV 1)',
  '10 weeks (Penta 2, PCV 2, OPV 2, rotavirus 2)',
  '14 weeks (Penta 3, PCV 3, OPV 3, IPV 2)',
  '6 months (vitamin A)',
  '9 months (measles 1, yellow fever, meningitis A)',
  '15 months (measles 2)',
  'HPV (girls 9–14 years)',
];

const SG_PATTERNS = ['Bruises in a baby who is not yet mobile', 'Bruises on the ears, neck, torso or buttocks', 'Patterned marks (hand, loop, bite, cigarette)', 'Immersion scald (glove / stocking, sharp tide-line, spared flexures)', 'Several injuries of different ages', 'Genital / perineal injury'];
const SG_ACCOUNT = ['No: mechanism does not explain the injury', 'No: not possible at this developmental stage', 'Account changed, or differs between carers'];

const concern = (c: ConditionContext) =>
  c.is('paed_sg_consistent', ...SG_ACCOUNT) || c.is('paed_sg_delay', 'Yes, unexplained') || c.is('paed_sg_pattern', ...SG_PATTERNS)
  || c.is('paed_ex_demeanour', 'Withdrawn / frozen watchfulness') || c.is('paed_ex_skin_survey', 'Done: other unexplained injuries');

export const PAEDIATRIC_ADDON: PaediatricAddon = {
  id: 'paediatric', label: 'Paediatric add-on (under 16)', prefix: 'paed_',
  history: {
    id: 'addon_paediatric', title: 'Child: birth, immunisation, growth and development',
    questions: [
      sel('paed_informant', 'Informant', ['Mother', 'Father', 'Grandparent / other relative', 'Guardian / carer', 'The child (adolescent)', 'Teacher / other']),
      sel('paed_informant_witnessed', 'Informant saw the injury / knows the history first-hand', ['Yes', 'Partly', 'No', 'Not an injury']),
      sel('paed_gestation', 'Gestation at birth', ['Term (37 weeks or more)', 'Preterm 32–36 weeks', 'Preterm under 32 weeks', 'Unknown']),
      numQ('paed_birth_weight', 'Birth weight', 'kg'),
      sel('paed_delivery', 'Delivery', ['Vaginal, in a facility', 'Caesarean section', 'Home / traditional birth attendant', 'Unknown']),
      multi('paed_neonatal', 'Neonatal problems', ['None', 'Special care / NICU admission', 'Jaundice needing phototherapy / exchange', 'Birth asphyxia', 'Neonatal sepsis', 'Anomaly noted at birth']),
      sel('paed_imm_status', 'Immunisation status (Nigerian NPI)', ['Up to date for age (card seen)', 'Up to date by carer report (no card)', 'Incomplete / missed doses', 'Never immunised', 'Unknown'], { redFlags: ['Never immunised'] }),
      multi('paed_imm_doses', 'NPI contacts completed (from the card)', [...NPI_CONTACTS, 'Card not available']),
      numQ('paed_weight', 'Weight today', 'kg'),
      numQ('paed_height', 'Height / length', 'cm'),
      numQ('paed_hc', 'Head circumference (under 2 years)', 'cm'),
      sel('paed_centile', 'Weight-for-age (WHO growth chart)', ['Above the 97th centile', '50th–97th centile', '3rd–50th centile', 'Below the 3rd centile', 'Crossing down two centile lines', 'Not plotted'], { redFlags: ['Below the 3rd centile', 'Crossing down two centile lines'] }),
      numQ('paed_muac', 'MUAC (6–59 months)', 'cm'),
      sel('paed_milestones', 'Developmental milestones', ['Appropriate for age', 'Delayed', 'Loss of skills (regression)', 'Not assessed'], { redFlags: ['Loss of skills (regression)'] }),
      sel('paed_mobility', 'Mobility', ['Not yet rolling', 'Rolling / sitting', 'Crawling / cruising', 'Walking', 'Running, independent']),
      sel('paed_feeding', 'Feeding', ['Exclusively breastfed', 'Breastfed with complementary feeds', 'Formula', 'Family diet', 'Feeding poorly / refusing'], { redFlags: ['Feeding poorly / refusing'] }),
      sel('paed_school', 'Attends school / creche (if of age)', ['Yes', 'No', 'Not yet of age']),
      sel('paed_sg_consistent', 'Injury explained by the account and the child\'s development', ['Yes', ...SG_ACCOUNT, 'Not an injury'], { redFlags: SG_ACCOUNT }),
      sel('paed_sg_delay', 'Delay in seeking care', ['No', 'Yes, explained', 'Yes, unexplained'], { redFlags: ['Yes, unexplained'] }),
      multi('paed_sg_pattern', 'Injury patterns of concern', ['None', ...SG_PATTERNS], { redFlags: SG_PATTERNS }),
      sel('paed_sg_previous', 'Previous injuries, frequent attendances or known to social welfare', YNU, { redFlags: ['Yes'] }),
    ],
  },
  exam: {
    id: 'addon_paediatric_exam', title: 'Child examination additions',
    questions: [
      exSel('paed_ex_general', 'General appearance', ['Well, interactive', 'Irritable', 'Lethargic / floppy'], { redFlags: ['Lethargic / floppy'] }),
      exSel('paed_ex_demeanour', 'Interaction with the carer', ['Seeks comfort from the carer', 'Indifferent', 'Withdrawn / frozen watchfulness'], { redFlags: ['Withdrawn / frozen watchfulness'] }),
      exSel('paed_ex_hydration', 'Hydration', ['Normal', 'Some dehydration', 'Severe dehydration'], { redFlags: ['Severe dehydration'] }),
      exSel('paed_ex_nutrition', 'Nutrition', ['Well nourished', 'Moderate acute malnutrition (MUAC 11.5–12.5 cm)', 'Severe acute malnutrition (MUAC under 11.5 cm or oedema)'], { redFlags: ['Severe acute malnutrition (MUAC under 11.5 cm or oedema)'] }),
      exSel('paed_ex_skin_survey', 'Full skin survey (undressed, with a chaperone)', ['Done: no other injuries', 'Done: other unexplained injuries', 'Not done'], { redFlags: ['Done: other unexplained injuries'] }),
      exSel('paed_ex_pain', 'Pain (FLACC under 4 years; Wong–Baker faces 4–12; 0–10 over 12)', ['No pain', 'Mild', 'Moderate', 'Severe']),
      exSel('paed_ex_fontanelle', 'Anterior fontanelle (infants)', ['Normal', 'Sunken', 'Bulging', 'Closed / not applicable'], { redFlags: ['Bulging'] }),
    ],
  },
  sources: [
    'NPHCDA. National Routine Immunization Schedule, Nigeria (National Programme on Immunization) — confirm against the current edition.',
    'WHO Child Growth Standards (2006) and WHO guideline on the management of acute malnutrition in infants and children (2023).',
    'WHO. Tetanus vaccines: WHO position paper, 2017 (DTP-containing doses count towards wound prophylaxis).',
    'NICE CG89. Child maltreatment: when to suspect maltreatment in under 18s (2009, updated 2017).',
    'Pierce MC et al. Validation of a clinical decision rule to predict abuse in young children based on bruising characteristics (TEN-4-FACESp). JAMA Netw Open. 2021;4(4):e215832.',
    'BNF for Children (current edition): weight-based dosing, never above the adult dose.',
    'Royal College of Emergency Medicine. Management of pain in children (2017).',
  ],
  hardRules: c => {
    const out = ['Child: every dose by weight (weigh today), never above the adult dose.'];
    if (concern(c)) out.push('Possible non-accidental injury: senior review and the local child-protection procedure before discharge; do not discharge until the child is safe.');
    return out;
  },
  plan: c => {
    const w = c.facts.weightKg ?? c.num('paed_weight');
    const out: TemplateLine[] = [
      monitor('paed_weight', w ? `Weight ${w} kg: all doses by weight (BNFc), never above the adult dose; write the mg/kg basis on the prescription` : 'WEIGH THE CHILD TODAY: every dose is by weight (BNFc), never above the adult dose', { urgency: w ? undefined : 'soon' }),
      proc('paed_analgesia', 'Child-friendly analgesia and procedures: oral liquid paracetamol / ibuprofen by weight; topical anaesthetic (LAT gel / EMLA) before cannulation or suturing; play, distraction and the carer present; procedural sedation only per the local paediatric protocol', 'RCEM 2017: children\'s pain is under-treated'),
      counsel('paed_carer', 'We will explain the plan to you and to your child in words they understand. Give medicines by weight, with the syringe or spoon provided, and keep all medicines out of reach of children.'),
      counsel('paed_fluids', 'Children can lose fluid quickly: give plenty to drink, and come back at once if your child is drowsy, will not drink, or passes little urine.'),
    ];
    if (c.is('paed_imm_status', 'Incomplete / missed doses', 'Never immunised', 'Unknown') || c.is('paed_imm_doses', 'Card not available'))
      out.push(refer('paed_catchup', 'Catch-up immunisation per the Nigerian NPI schedule at the primary health care centre; for wounds, count DTP-containing (Penta) doses: fewer than 3 or unknown = tetanus vaccine, plus tetanus immunoglobulin for a tetanus-prone wound', 'Incomplete / unknown immunisation (WHO 2017)', { urgency: 'soon' }));
    if (c.is('paed_centile', 'Below the 3rd centile', 'Crossing down two centile lines') || c.is('paed_ex_nutrition', 'Moderate acute malnutrition (MUAC 11.5–12.5 cm)', 'Severe acute malnutrition (MUAC under 11.5 cm or oedema)') || (c.num('paed_muac') ?? 99) < 12.5)
      out.push(refer('paed_nutrition', 'Paediatrics / nutrition: growth faltering or acute malnutrition (WHO 2023 protocol; severe acute malnutrition needs inpatient stabilisation before elective surgery)', 'Growth / MUAC', { urgency: c.is('paed_ex_nutrition', 'Severe acute malnutrition (MUAC under 11.5 cm or oedema)') ? 'urgent' : 'soon' }));
    if (c.is('paed_milestones', 'Delayed', 'Loss of skills (regression)')) out.push(refer('paed_development', 'Developmental paediatrics', 'Delayed milestones / regression', { urgency: c.is('paed_milestones', 'Loss of skills (regression)') ? 'soon' : 'routine' }));
    if (c.is('paed_ex_hydration', 'Some dehydration', 'Severe dehydration') || c.is('paed_ex_general', 'Lethargic / floppy'))
      out.push(refer('paed_unwell', 'Paediatrics: dehydration / unwell child — fluids by weight per the paediatric guideline; glucose check', 'Unwell child', { urgency: 'urgent' }));
    if (concern(c)) {
      out.push(
        problem('paed_concern', 'Possible non-accidental injury (pattern, account or development inconsistent)', { urgency: 'urgent' }),
        refer('paed_protection', 'Senior review today; document the account verbatim (who, when, how), a body map and photographs; follow the local child-protection procedure (paediatric team, social welfare); skeletal survey and CT head for infants per guideline; screen siblings', 'Injury pattern / account / development of concern (NICE CG89)', { urgency: 'urgent' }),
      );
    }
    out.push(monitor('paed_growth', 'Plot weight (and length / head circumference under 2 years) on the WHO growth chart at each visit'));
    return out;
  },
  anticipatedComplications: [
    comp('paed_dehydration', 'Dehydration / shock (children decompensate quickly)', 'emergency', 'any time, especially with burns, vomiting or fasting', ['Drowsy, sunken eyes, dry mouth', 'Few wet nappies / little urine', 'Cold hands, capillary refill over 2 s, fast heart rate'], 'Fluid bolus and maintenance by weight per paediatric guideline; senior review'),
    comp('paed_hypoglycaemia', 'Hypoglycaemia (prolonged fasting, illness, propranolol)', 'urgent', 'peri-operative and when not feeding', ['Sweaty, pale, jittery or drowsy', 'Glucose under 3 mmol/L'], 'Oral glucose or IV 2 mL/kg 10% dextrose; minimise fasting (clear fluids until 1 h before anaesthesia per local guideline)'),
    comp('paed_dosing_error', 'Dosing error (mg/kg, mL vs mg, ten-fold)', 'urgent', 'any prescription', ['Dose not matching the mg/kg basis', 'Liquid strength not stated'], 'Double-check weight, mg/kg basis and strength; never above the adult dose'),
    comp('paed_hypothermia', 'Hypothermia', 'urgent', 'theatre, burns, dressing changes', ['Temperature under 36 °C', 'Cold, mottled skin'], 'Warm room, cover, warmed fluids; keep dressings short'),
    comp('paed_procedural_distress', 'Procedural distress / needle fear', 'routine', 'dressing changes and procedures', ['Escalating distress at each visit', 'Refusing dressings'], 'Topical anaesthetic, play specialist / distraction, adequate analgesia or sedation for dressings'),
    comp('paed_missed_safeguarding', 'Missed safeguarding concern (re-injury)', 'emergency', 'any visit', ['New unexplained injury', 'Missed appointments', 'Changing account'], 'Senior review and the local child-protection procedure'),
    comp('paed_growth_faltering', 'Growth faltering / malnutrition delaying healing', 'routine', 'weeks to months', ['Weight falling across centiles', 'MUAC under 12.5 cm'], 'Nutrition review; treat malnutrition before elective surgery'),
    CX.hypertrophicScar,
  ],
  followUp: {
    items: [FU.weight, fuMeasure('height', 'Height / length', 'cm'), fuMeasure('head_circumference', 'Head circumference (under 2 years)', 'cm'), fuCheck('weight_centile', 'Weight-for-age centile (WHO chart)', ['Tracking the same centile', 'Crossing up', 'Crossing down', 'Not plotted']), fuMeasure('muac', 'MUAC (6–59 months)', 'cm'),
      fuCheck('milestones', 'Developmental milestones', ['Appropriate', 'Delayed', 'Regression']), fuCheck('immunisation_catchup', 'NPI catch-up immunisation', ['Up to date', 'In progress', 'Not started']), fuScore('pain_paediatric', 'Pain (FLACC / Wong–Baker faces / 0–10)', '/10'),
      fuAsk('school', 'Back at school / play', ['Yes', 'Partly', 'No']), fuCheck('protection_plan', 'Child-protection plan in place (if a concern was raised)', ['Not applicable', 'In place', 'Not yet'])],
    reviewIntervalDays: 14,
    dischargeCriteria: ['Condition resolved, growth tracking and immunisations up to date or arranged', 'Any child-protection concern handed over to the paediatric / social welfare team with a plan'],
  },
};

/** The clerking's history modules, with the paediatric add-on appended for a child under 16 (once). */
export function withPaediatricAddon(modules: QuestionModule[], ageYears: number | null | undefined): QuestionModule[] {
  if (!isPaediatric(ageYears) || modules.some(m => m.id === PAEDIATRIC_ADDON.history.id)) return modules;
  return [...modules, PAEDIATRIC_ADDON.history];
}

/** The clerking's examination sections, with the paediatric additions appended for a child under 16 (once). */
export function withPaediatricExam(sections: ExamSection[], ageYears: number | null | undefined): ExamSection[] {
  if (!isPaediatric(ageYears) || sections.some(s => s.id === PAEDIATRIC_ADDON.exam.id)) return sections;
  return [...sections, PAEDIATRIC_ADDON.exam];
}
