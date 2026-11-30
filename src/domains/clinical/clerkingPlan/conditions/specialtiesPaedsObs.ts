/**
 * Condition templates for paediatrics (including the newborn) and obstetrics
 * and gynaecology (specialty audit batch 4b, 30 Nov 2026): the febrile child,
 * dehydration, severe acute malnutrition, childhood pneumonia, neonatal
 * jaundice, neonatal sepsis, pre-eclampsia, postpartum haemorrhage, early
 * pregnancy bleeding and pregnancy before surgery, medicines or imaging.
 *
 * Each refines a batch 4b complaint (complaintsSpecialties.ts), so its
 * fields appear with that complaint. Children are dosed by weight (the
 * line shows the mg/kg basis and the cap); where no weight is recorded the
 * line says so. Doses are the cited guideline's; the owner confirms items
 * marked CHECK. The child add-on (paediatric.ts) still applies to every
 * child: weighing, immunisation catch-up, growth and safeguarding.
 */
import type { ConditionContext, ConditionTemplate, TemplateLine } from './types';
import { comp, counselAll, CX, exSel, followUp, FU, fuAsk, fuCheck, fuMeasure, inv, med, monitor, numQ, P, problem, proc, refer, sel, YNU } from './kit';

const L = P.conditions;
const IMCI_DANGER_SIGNS = ['Unable to drink or breastfeed', 'Vomits everything', 'Convulsions in this illness', 'Lethargic or unconscious'];
const ETAT_EMERGENCY_SIGNS = ['Obstructed or absent breathing', 'Severe respiratory distress', 'Central cyanosis', 'Shock (cold hands, capillary refill over 3 s, weak fast pulse)', 'Coma or convulsing now', 'Severe dehydration with lethargy'];

/** A weight-based dose: "15 mg/kg (180 mg)", capped; the basis for the medication line. */
export function perKg(w: number | null, mgPerKg: number, maxMg: number, unit = 'mg'): { dose: string; basis?: string } {
  if (w == null) return { dose: `${mgPerKg} ${unit}/kg (weigh the child)` };
  const raw = w * mgPerKg;
  const mg = Math.min(Math.round(raw * 10) / 10, maxMg);
  return { dose: `${mgPerKg} ${unit}/kg (${mg} ${unit})`, basis: `${mgPerKg} ${unit}/kg × ${w} kg${raw > maxMg ? `, capped at ${maxMg} ${unit}` : ''}` };
}

/** Artemether–lumefantrine 20/120 mg tablets by weight band (WHO 2023): 5–14 kg 1, 15–24 kg 2, 25–34 kg 3, 35 kg or more 4. */
export function alTablets(w: number | null): number | null {
  if (w == null || w < 5) return null;
  return w < 15 ? 1 : w < 25 ? 2 : w < 35 ? 3 : 4;
}

/** WHO dehydration class from the clerking (the child add-on's hydration, or the WHO signs). */
export function dehydrationClass(c: ConditionContext): 'severe' | 'some' | 'none' | null {
  if (c.is('paed_ex_hydration', 'Severe dehydration') || c.is('px_dehydration', 'Lethargic or unconscious', 'Drinks poorly or not able to drink', 'Skin pinch goes back very slowly (over 2 s)')) return 'severe';
  if (c.is('paed_ex_hydration', 'Some dehydration') || c.is('px_dehydration', 'Restless, irritable', 'Sunken eyes', 'Drinks eagerly, thirsty', 'Skin pinch goes back slowly')) return 'some';
  if (c.is('paed_ex_hydration', 'Normal')) return 'none';
  return null;
}

const isSam = (c: ConditionContext) => c.is('paed_ex_nutrition', 'Severe acute malnutrition (MUAC under 11.5 cm or oedema)') || (c.num('paed_muac') ?? 99) < 11.5
  || c.is('nu_oedema', '+ (both feet)', '++ (feet and lower legs, hands or forearms)', '+++ (generalised, including the face)') || c.is('px_wfh', 'Below −3 z (severe wasting)');

// ── 1. Febrile child ─────────────────────────────────────────────────────
export const FEBRILE_CHILD: ConditionTemplate = {
  id: 'febrile_child', label: 'Fever in a child under 5 (WHO IMCI, NICE NG143 traffic light)', group: 'Paediatrics', prefix: 'fch_',
  synonyms: ['febrile child', 'fever in a child', 'hot body in a child', 'IMCI', 'traffic light fever'],
  complaintIds: ['child_fever'],
  history: { id: 'cond_febrile_child', title: 'Febrile child — source', questions: [sel('fch_focus', 'Source found', ['None found', 'Malaria (test positive)', 'Chest', 'Urine', 'Ear / throat', 'Skin, bone or joint', 'Meningitis signs', 'Measles'])] },
  exam: { id: 'cond_febrile_child_exam', title: 'Febrile child — urine', questions: [exSel('fch_ex_urine', 'Urine (clean catch) in an under-5 with no clear source', ['Normal', 'Nitrites / leucocytes', 'Not obtained'])] },
  classification: { name: 'NICE NG143 traffic light (green / amber / red); WHO IMCI general danger signs', source: 'NICE NG143 (2019); WHO IMCI chart booklet (2014).' },
  sources: ['NICE NG143. Fever in under 5s: assessment and initial management (2019).', 'WHO. Integrated Management of Childhood Illness chart booklet (2014); ETAT (2016).', 'WHO Guidelines for malaria (2023): test before treating; artemether–lumefantrine by weight band.'],
  hardRules: c => {
    const out = ['Test every febrile child for malaria before giving an antimalarial (WHO 2023); a negative test means look for another cause.'];
    if (redChild(c)) out.push('Danger sign or red feature: treat now and admit (ETAT) — do not send home.');
    return out;
  },
  plan: c => {
    const w = c.facts.weightKg;
    const red = redChild(c);
    const amber = !red && (c.is('px_traffic_light', 'Amber — intermediate risk') || c.is('pa_fever_days', '5 days or more') || c.is('pa_activity', 'Not responding normally, no smile, reduced activity, wakes only with prolonged stimulation'));
    const malaria = c.is('pa_malaria_test', 'Positive') || c.is('fch_focus', 'Malaria (test positive)');
    const young = c.facts.ageMonths != null && c.facts.ageMonths < 3;
    const out: TemplateLine[] = [
      problem('fch', `Fever in a child${red ? ' — RED / IMCI danger sign' : amber ? ' — amber' : ''}${malaria ? ': malaria test positive' : ''}`, { patient: L.febrile_child.name, urgency: red ? 'urgent' : 'soon' }),
      inv('fch_malaria', 'Malaria RDT or thick and thin film', 'Malaria first in every febrile child (WHO 2023)', { testId: 'malaria_test', urgency: 'urgent' }),
      inv('fch_urine', 'Urine dipstick (clean catch) if no clear source; culture if positive', 'UTI is a common hidden source under 5 (NICE NG143)', { testId: 'urinalysis' }),
    ];
    if (red || young) out.push(refer('fch_admit', `${young ? 'Under 3 months with fever: red — ' : ''}admit now: ETAT (airway, breathing, circulation, glucose), blood culture, FBC, CRP; IV / IM ceftriaxone by weight if a bacterial infection is possible; IV artesunate if severe malaria`, 'NICE NG143 / WHO ETAT', { urgency: 'urgent' }));
    else if (amber) out.push(monitor('fch_amber', 'Amber: senior review, FBC / CRP, urine; chest X-ray if SpO₂ under 95% or chest signs; safety-net with a review within 24 hours (NICE NG143)', { urgency: 'soon' }));
    if (malaria && !red) {
      const n = alTablets(w);
      out.push(med('fch_al', { drug: 'Artemether-Lumefantrine', dose: n ? `${n} tablet${n > 1 ? 's' : ''} (20/120 mg)` : 'by weight band (weigh the child)', route: 'oral', frequency: 'at 0 and 8 hours, then twice daily', duration: '3 days (6 doses)', weightBasis: w ? `WHO weight band for ${w} kg` : undefined,
        cautions: ['Give with milk or fatty food; repeat the dose if vomited within 30 minutes.', 'Under 5 kg or with any danger sign: not for oral treatment — admit.'] }, { why: 'Uncomplicated falciparum malaria (WHO 2023)', patient: L.febrile_child.options.malaria }));
    }
    const para = perKg(w, 15, 1000);
    out.push(med('fch_paracetamol', { drug: 'Paracetamol', dose: para.dose, route: 'oral', frequency: '6-hourly only if distressed (max 4 doses in 24 hours)', duration: 'up to 3 days', weightBasis: para.basis, cautions: ['For distress, not to bring the temperature down; no tepid sponging.'] }, { why: 'NICE NG143', patient: P.medicines.paracetamol({ child: true }) }));
    out.push(...counselAll('fch', L.febrile_child.counselling));
    out.push(followUp('fch_review', 'In 2 days, sooner if worse', 'Fever review: response, results, danger signs', 2, { patient: 'A check in 2 days, or sooner if your child is worse' }));
    return out;
  },
  anticipatedComplications: [
    comp('febrile_seizure_cx', 'Febrile seizure', 'urgent', 'first 24 hours of a fever', ['Jerking, stiffening or unresponsive', 'Fit lasting over 5 minutes'], 'Recovery position; buccal midazolam / rectal diazepam by weight if over 5 minutes; look for meningitis or cerebral malaria'),
    comp('severe_malaria_child', 'Severe malaria', 'emergency', 'any time while febrile', ['Cannot sit or drink, repeated vomiting', 'Convulsions or drowsiness', 'Fast deep breathing, very pale'], 'Admit: IV artesunate by weight, glucose, blood transfusion if severe anaemia'),
    CX.sepsis,
  ],
  followUp: { items: [FU.temperature, FU.weight, fuCheck('imci_danger_signs', 'IMCI danger signs', ['None', 'Present'])], reviewIntervalDays: 2, dischargeCriteria: ['Afebrile, feeding and playing, the cause treated, the carer knows the return signs'] },
};

function redChild(c: ConditionContext): boolean {
  return c.is('px_traffic_light', 'Red — high risk') || c.is('pa_danger', ...IMCI_DANGER_SIGNS) || c.is('px_etat_emergency', ...ETAT_EMERGENCY_SIGNS)
    || c.is('pa_rash', 'Non-blanching (does not fade under a glass)') || c.is('pa_activity', 'No response to social cues, appears ill, does not wake or stay awake, weak / high-pitched cry') || c.is('pa_colour', 'Pale, mottled, ashen or blue');
}

// ── 2. Dehydration ───────────────────────────────────────────────────────
export const CHILD_DEHYDRATION: ConditionTemplate = {
  id: 'child_dehydration', label: 'Diarrhoea and dehydration in a child (WHO plans A, B and C)', group: 'Paediatrics', prefix: 'cdh_',
  synonyms: ['dehydration', 'diarrhoea in a child', 'Plan C', 'ORS', 'gastroenteritis child'],
  complaintIds: ['child_diarrhoea'],
  history: { id: 'cond_child_dehydration', title: 'Dehydration — fluids so far', questions: [numQ('cdh_ors_ml', 'ORS taken since arrival', 'mL'), sel('cdh_keeps_down', 'Keeps ORS down', YNU)] },
  exam: { id: 'cond_child_dehydration_exam', title: 'Dehydration — reassessment', questions: [exSel('cdh_ex_reassess', 'After the last fluid step', ['Improved — no dehydration', 'Some dehydration', 'Still severe'])] },
  classification: { name: 'WHO: no dehydration (Plan A), some dehydration (Plan B), severe dehydration (Plan C)', source: 'WHO. The treatment of diarrhoea (2005); WHO pocket book of hospital care for children (2013).' },
  sources: ['WHO. The treatment of diarrhoea: a manual for physicians (2005) and pocket book of hospital care for children (2013).', 'WHO / UNICEF. Zinc supplementation in the management of diarrhoea (2019).', 'WHO guideline on the management of wasting and nutritional oedema (2023): no Plan C in SAM.'],
  hardRules: c => {
    const out = ['Look for severe acute malnutrition (MUAC, oedema) before giving IV fluid: in SAM use ReSoMal by mouth and IV fluid only for shock.'];
    if (dehydrationClass(c) === 'severe' && !isSam(c)) out.push('Severe dehydration: start IV Ringer lactate now — 100 mL/kg in two steps; reassess every 1–2 hours.');
    return out;
  },
  plan: c => {
    const w = c.facts.weightKg;
    const cls = dehydrationClass(c);
    const sam = isSam(c);
    const infant = c.facts.ageMonths != null ? c.facts.ageMonths < 12 : (c.facts.ageYears ?? 1) < 1;
    const out: TemplateLine[] = [problem('cdh', `Diarrhoea${cls ? ` — ${cls === 'severe' ? 'SEVERE dehydration' : cls === 'some' ? 'some dehydration' : 'no dehydration'}` : ' — dehydration not yet classified'}${sam ? '; severe acute malnutrition' : ''}`, { patient: L.child_dehydration.name, urgency: cls === 'severe' ? 'urgent' : 'soon' })];
    if (!w) out.push(monitor('cdh_weigh', 'WEIGH THE CHILD: every fluid volume is by weight', { urgency: 'urgent' }));
    if (sam) out.push(proc('cdh_resomal', `Severe acute malnutrition: ReSoMal 5 mL/kg every 30 minutes for 2 hours, then 5–10 mL/kg hourly for up to 10 hours${w ? ` (${Math.round(w * 5)} mL each step)` : ''}; IV fluid only for shock (15 mL/kg over 1 hour) — WHO SAM protocol`, 'WHO 2023', { urgency: 'urgent' }));
    else if (cls === 'severe') {
      const first = w ? Math.round(w * 30) : null, second = w ? Math.round(w * 70) : null;
      out.push(proc('cdh_plan_c', `Plan C: IV Ringer lactate (or 0.9% saline) ${first ? `${first} mL` : '30 mL/kg'} over ${infant ? '1 hour' : '30 minutes'}, then ${second ? `${second} mL` : '70 mL/kg'} over ${infant ? '5 hours' : '2½ hours'}; ORS 5 mL/kg/h as soon as the child can drink; reassess every 1–2 hours`, 'WHO Plan C', { urgency: 'urgent' }));
    } else if (cls === 'some') {
      out.push(proc('cdh_plan_b', `Plan B: ORS ${w ? `${Math.round(w * 75)} mL` : '75 mL/kg'} over 4 hours under observation, then reassess`, 'WHO Plan B', { urgency: 'soon', patient: L.child_dehydration.options.ors }));
    } else {
      out.push(proc('cdh_plan_a', 'Plan A: extra fluids and ORS after each loose stool (under 2 years 50–100 mL; 2 years or over 100–200 mL); continue breastfeeding and food', 'WHO Plan A', { patient: L.child_dehydration.options.home }));
    }
    out.push(med('cdh_zinc', { drug: 'Zinc Sulfate', dose: c.facts.ageMonths != null && c.facts.ageMonths < 6 ? '10 mg' : '20 mg', route: 'oral (dispersible)', frequency: 'once daily', duration: '10 days', cautions: ['Continue even after the diarrhoea stops.'] }, { why: 'Shortens the episode and prevents the next (WHO / UNICEF)', patient: P.medicines.zinc({ child: true }) }));
    if (c.is('pg_stool', 'Blood and mucus (dysentery?)')) out.push(med('cdh_cipro', { drug: 'Ciprofloxacin', dose: perKg(w, 15, 500).dose, route: 'oral', frequency: 'twice daily', duration: '3 days', weightBasis: perKg(w, 15, 500).basis, cautions: ['Dysentery (WHO); stool culture where available; review in 2 days.'] }, { why: 'Bloody diarrhoea (WHO)' }));
    if (c.is('pg_stool', 'Redcurrant jelly (intussusception?)') || c.is('pg_vomit', 'Green (bile-stained)')) out.push(refer('cdh_surgical', 'Redcurrant-jelly stool or bile-stained vomiting: surgical review today (intussusception / obstruction)', 'Paediatric surgery', { urgency: 'urgent' }));
    out.push(...counselAll('cdh', L.child_dehydration.counselling));
    out.push(followUp('cdh_review', cls === 'severe' ? 'Every 1–2 hours while on IV fluid' : 'In 2 days', 'Hydration, stools, feeding, weight', cls === 'severe' ? undefined : 2));
    return out;
  },
  anticipatedComplications: [
    comp('hypokalaemia_child', 'Low potassium / electrolyte imbalance', 'urgent', 'during prolonged diarrhoea or IV fluids', ['Floppy, weak, abdominal distension', 'Irregular pulse'], 'U&E; potassium in fluids or by mouth per guideline'),
    comp('fluid_overload_child', 'Fluid overload (especially with malnutrition)', 'emergency', 'during IV fluids', ['Rising breathing and pulse rate', 'Puffy eyelids, crackles, enlarging liver'], 'Stop the IV fluid; senior review; furosemide only on advice'),
    comp('persistent_diarrhoea', 'Persistent diarrhoea / malnutrition', 'routine', 'over 14 days', ['Diarrhoea over 14 days', 'Weight loss'], 'Nutrition review; test for HIV, parasites; feeding plan'),
  ],
  followUp: { items: [FU.weight, fuCheck('dehydration_status', 'Dehydration (WHO)', ['None', 'Some', 'Severe']), fuMeasure('stools_per_day', 'Stools per day', 'per day'), FU.urineOutput], reviewIntervalDays: 2, dischargeCriteria: ['No dehydration, drinking and feeding, carer can make ORS and give zinc'] },
};

// ── 3. Severe acute malnutrition ─────────────────────────────────────────
export const SAM_CHILD: ConditionTemplate = {
  id: 'sam_child', label: 'Acute malnutrition (WHO 2023 — wasting and nutritional oedema)', group: 'Paediatrics', prefix: 'sam_',
  synonyms: ['severe acute malnutrition', 'SAM', 'kwashiorkor', 'marasmus', 'wasting', 'RUTF'],
  complaintIds: ['child_malnutrition'],
  history: { id: 'cond_sam_child', title: 'Malnutrition — setting', questions: [sel('sam_setting', 'Plan', ['Outpatient therapeutic care (CMAM)', 'Inpatient stabilisation', 'Not yet decided'])] },
  exam: { id: 'cond_sam_child_exam', title: 'Malnutrition — complications', questions: [exSel('sam_ex_complication', 'Medical complication', ['None', 'Hypoglycaemia', 'Hypothermia', 'Pneumonia / sepsis', 'Dehydration / shock', 'Severe anaemia', 'Skin breakdown (kwashiorkor)'], { redFlags: ['Hypoglycaemia', 'Hypothermia', 'Pneumonia / sepsis', 'Dehydration / shock', 'Severe anaemia'] })] },
  classification: { name: 'SAM: MUAC under 11.5 cm, weight-for-height under −3 z, or bilateral pitting oedema; complicated if oedema +++, failed appetite test, danger sign or medical complication', source: 'WHO guideline on the management of wasting and nutritional oedema (2023).' },
  sources: ['WHO guideline on the prevention and management of wasting and nutritional oedema in infants and children under 5 (2023).', 'Federal Ministry of Health Nigeria. National Guidelines for CMAM (2010, updated) — CHECK the current national RUTF table.'],
  hardRules: () => ['Severe acute malnutrition: no Plan C rehydration, no iron in the first phase, no diuretics for oedema; antibiotics for every child with SAM.'],
  plan: c => {
    const w = c.facts.weightKg;
    const complicated = c.is('nu_oedema', '+++ (generalised, including the face)') || c.is('nu_appetite', 'Failed — eats poorly or refuses') || c.is('pa_danger', ...IMCI_DANGER_SIGNS)
      || c.is('sam_ex_complication', 'Hypoglycaemia', 'Hypothermia', 'Pneumonia / sepsis', 'Dehydration / shock', 'Severe anaemia') || (c.facts.ageMonths != null && c.facts.ageMonths < 6);
    const sam = isSam(c);
    const out: TemplateLine[] = [
      problem('sam', `${sam ? 'Severe' : 'Possible'} acute malnutrition${complicated ? ' — COMPLICATED (inpatient)' : ''}`, { patient: L.sam_child.name, urgency: complicated ? 'urgent' : 'soon' }),
      inv('sam_bloods', 'Glucose now; Hb, malaria test, HIV test, urinalysis, TB screen; electrolytes if available', 'Hidden infection and hypoglycaemia are common in SAM', { testId: 'fbc', urgency: complicated ? 'urgent' : 'soon' }),
    ];
    const amox = perKg(w, 40, 1000);
    if (complicated) {
      out.push(refer('sam_inpatient', 'Inpatient stabilisation: F-75 130 mL/kg/day in 8 feeds (100 mL/kg/day if oedema +++), keep warm, treat hypoglycaemia (10% glucose 5 mL/kg), IV ampicillin + gentamicin by weight, cautious fluids; transition to RUTF when appetite returns and oedema settles', 'WHO 2023', { urgency: 'urgent' }));
    } else {
      const sachets = w ? Math.max(1, Math.round((w * 200) / 500 * 2) / 2) : null;
      out.push(proc('sam_rutf', `Outpatient RUTF about 200 kcal/kg/day${sachets ? ` — about ${sachets} sachets (92 g, 500 kcal) a day for ${w} kg` : ' (weigh the child)'}, weekly review (CMAM; CHECK the national table)`, 'WHO 2023 / Nigeria CMAM', { patient: L.sam_child.options.rutf }));
      out.push(med('sam_amox', { drug: 'Amoxicillin', dose: amox.dose, route: 'oral', frequency: 'twice daily', duration: '7 days', weightBasis: amox.basis, cautions: ['Routine for every child with SAM (WHO 2023).'] }, { why: 'Hidden infection in SAM' }));
    }
    out.push(proc('sam_routine', 'Vitamin A if not given in the last month (unless oedema — delay), measles vaccine if not given, deworming (albendazole) at the second visit from 12 months, malaria test and treat', 'WHO 2023'));
    out.push(...counselAll('sam', L.sam_child.counselling));
    out.push(followUp('sam_weekly', 'Every week', 'Weight, MUAC, oedema, appetite test, RUTF supply', 7));
    return out;
  },
  anticipatedComplications: [
    comp('refeeding_child', 'Refeeding syndrome / heart failure', 'emergency', 'first week of feeding', ['Fast breathing and pulse', 'Puffy eyes, oedema increasing', 'Low phosphate / potassium'], 'Slow the feeds; senior review; electrolytes'),
    comp('sam_hypoglycaemia', 'Hypoglycaemia / hypothermia', 'emergency', 'night-time, missed feeds', ['Cold, drowsy, floppy', 'Glucose under 3 mmol/L'], 'Glucose 10% 5 mL/kg; warm; feed 2–3-hourly day and night'),
    comp('sam_relapse', 'Relapse after discharge', 'routine', 'months after recovery', ['MUAC falling again', 'Not gaining weight'], 'Re-enrol; family food support'),
  ],
  followUp: { items: [FU.weight, fuMeasure('muac', 'MUAC (6–59 months)', 'cm'), fuCheck('oedema_grade', 'Bilateral pitting oedema', ['None', '+', '++', '+++']), fuCheck('appetite_test', 'Appetite test', ['Passed', 'Failed'])], reviewIntervalDays: 7, dischargeCriteria: ['MUAC 12.5 cm or more (or weight-for-height −2 z or above) for 2 visits, no oedema, clinically well (WHO 2023)'] },
};

// ── 4. Childhood pneumonia ───────────────────────────────────────────────
export const CHILD_PNEUMONIA: ConditionTemplate = {
  id: 'child_pneumonia', label: 'Cough or difficult breathing in a child — pneumonia (WHO 2014)', group: 'Paediatrics', prefix: 'pnc_',
  synonyms: ['childhood pneumonia', 'chest infection in a child', 'severe pneumonia', 'chest indrawing'],
  complaintIds: ['child_breathing'],
  history: { id: 'cond_child_pneumonia', title: 'Child pneumonia — oxygen', questions: [sel('pnc_oxygen', 'Oxygen available', YNU)] },
  exam: { id: 'cond_child_pneumonia_exam', title: 'Child pneumonia — breathing rate', questions: [numQ('pnc_ex_rr', 'Breaths in a full minute (child calm)', '/min')] },
  classification: { name: 'WHO: pneumonia (fast breathing / chest indrawing) and severe pneumonia (danger sign, SpO₂ under 90%, grunting, central cyanosis)', source: 'WHO. Revised classification and treatment of pneumonia in children (2014).' },
  sources: ['WHO. Revised WHO classification and treatment of pneumonia in children at health facilities (2014).', 'WHO pocket book of hospital care for children (2013): oxygen to SpO₂ 90% or more.'],
  hardRules: () => ['Measure SpO₂ in every child with cough or difficult breathing; under 90% means oxygen and admission.'],
  plan: c => {
    const w = c.facts.weightKg;
    const severe = c.is('px_spo2', 'Under 90%') || c.is('px_chest', 'Grunting', 'Apnoea') || c.is('pa_danger', ...IMCI_DANGER_SIGNS) || c.is('pr_breathing', 'Blue lips / tongue', 'Grunting');
    const out: TemplateLine[] = [problem('pnc', `Pneumonia${severe ? ' — SEVERE (WHO)' : ''}`, { patient: L.child_pneumonia.name, urgency: severe ? 'urgent' : 'soon' })];
    if (severe) {
      const amp = perKg(w, 50, 2000), gent = perKg(w, 7.5, 400);
      out.push(proc('pnc_oxygen', 'Oxygen by nasal prongs to keep SpO₂ 90% or more; admit; feeds by tube if unable to drink', 'WHO 2014', { urgency: 'urgent' }));
      out.push(med('pnc_ampicillin', { drug: 'Ampicillin', dose: amp.dose, route: 'IV / IM', frequency: '6-hourly', duration: 'at least 5 days (switch to oral amoxicillin when improving)', weightBasis: amp.basis, cautions: ['With gentamicin; ceftriaxone if failing at 48 hours or meningitis suspected.'] }, { why: 'Severe pneumonia (WHO 2014)', urgency: 'urgent' }));
      out.push(med('pnc_gentamicin', { drug: 'Gentamicin', dose: gent.dose, route: 'IV / IM', frequency: 'once daily', duration: '5 days', weightBasis: gent.basis, cautions: ['Check urine output / creatinine; avoid in renal failure.'] }, { why: 'Severe pneumonia (WHO 2014)', urgency: 'urgent' }));
    } else {
      const amox = perKg(w, 40, 1000);
      out.push(med('pnc_amox', { drug: 'Amoxicillin', dose: amox.dose, route: 'oral (dispersible)', frequency: 'twice daily', duration: '5 days', weightBasis: amox.basis, cautions: ['Return at once with danger signs; review in 2–3 days.'] }, { why: 'Pneumonia with fast breathing or chest indrawing (WHO 2014)', patient: L.child_pneumonia.options.antibiotic }));
    }
    out.push(...counselAll('pnc', L.child_pneumonia.counselling));
    out.push(followUp('pnc_review', severe ? 'Daily while admitted' : 'In 2–3 days', 'Breathing rate, SpO₂, feeding, fever', severe ? 1 : 3));
    return out;
  },
  anticipatedComplications: [
    comp('empyema_child', 'Pleural effusion / empyema', 'urgent', 'days 3–7 if not improving', ['Persistent fever', 'Dull chest on one side, reduced breath sounds'], 'Chest X-ray / ultrasound; drain; change antibiotics'),
    comp('hypoxaemia_child', 'Hypoxaemia / respiratory failure', 'emergency', 'any time', ['SpO₂ under 90%', 'Grunting, head nodding, apnoea'], 'Oxygen; senior review; HDU'),
  ],
  followUp: { items: [fuMeasure('resp_rate_child', 'Breathing rate (full minute)', '/min'), fuMeasure('spo2_followup', 'SpO₂ on air', '%'), FU.temperature], reviewIntervalDays: 3, dischargeCriteria: ['Breathing rate normal for age, SpO₂ 90% or more on air, feeding'] },
};

// ── 5. Neonatal jaundice ─────────────────────────────────────────────────
export const NEONATAL_JAUNDICE: ConditionTemplate = {
  id: 'neonatal_jaundice', label: 'Neonatal jaundice (NICE CG98)', group: 'Paediatrics', prefix: 'nnj_',
  synonyms: ['neonatal jaundice', 'NNJ', 'yellow baby', 'phototherapy', 'exchange transfusion', 'kernicterus'],
  complaintIds: ['newborn_jaundice'],
  history: { id: 'cond_neonatal_jaundice', title: 'Neonatal jaundice — treatment so far', questions: [sel('nnj_photo', 'Phototherapy', ['Not started', 'Single', 'Multiple / intensified', 'Not available here'])] },
  exam: { id: 'cond_neonatal_jaundice_exam', title: 'Neonatal jaundice — trend', questions: [exSel('nnj_ex_trend', 'Bilirubin trend', ['First measurement', 'Falling', 'Rising under 8.5 µmol/L an hour', 'Rising 8.5 µmol/L an hour or more'], { redFlags: ['Rising 8.5 µmol/L an hour or more'] })] },
  classification: { name: 'NICE CG98 treatment thresholds by gestation and age in hours (phototherapy / exchange)', source: 'NICE CG98. Jaundice in newborn babies under 28 days (2010, updated 2023).' },
  sources: ['NICE CG98. Jaundice in newborn babies under 28 days (2010, updated 2023).', 'Olusanya BO et al. Management of late-preterm and term infants with hyperbilirubinaemia in resource-constrained settings. BMC Pediatr 2015;15:39.'],
  hardRules: c => {
    const out = ['Measure the bilirubin in every visibly jaundiced baby — never judge by eye, especially on dark skin; within 2 hours if jaundiced in the first 24 hours.'];
    if (c.is('nnx_abe', 'Lethargy, poor feeding', 'High-pitched cry', 'Arching / neck retraction (opisthotonus, retrocollis)', 'Fever, fits or setting-sun eyes') || c.is('nnx_tsb_chart', 'At or above the exchange transfusion threshold'))
      out.push('Exchange threshold or signs of bilirubin encephalopathy: intensive phototherapy now and immediate transfer for exchange transfusion.');
    return out;
  },
  plan: c => {
    const exchange = c.is('nnx_tsb_chart', 'At or above the exchange transfusion threshold') || c.is('nnx_abe', 'Lethargy, poor feeding', 'High-pitched cry', 'Arching / neck retraction (opisthotonus, retrocollis)', 'Fever, fits or setting-sun eyes');
    const photo = exchange || c.is('nnx_tsb_chart', 'At or above the phototherapy threshold') || c.is('nn_jaundice_onset', 'Within the first 24 hours of life');
    const prolonged = c.is('nn_jaundice_onset', 'Still jaundiced after 14 days (term) / 21 days (preterm)');
    const out: TemplateLine[] = [
      problem('nnj', `Neonatal jaundice${exchange ? ' — EXCHANGE THRESHOLD / ENCEPHALOPATHY' : photo ? ' — needs phototherapy' : prolonged ? ' — prolonged' : ''}`, { patient: L.neonatal_jaundice.name, urgency: photo || prolonged ? 'urgent' : 'soon' }),
      inv('nnj_tsb', 'Serum bilirubin (or transcutaneous if over 24 hours and 35 weeks or more), plotted on the NICE chart', 'NICE CG98', { testId: 'nnj_bilirubin', urgency: 'urgent' }),
      inv('nnj_haemolysis', 'Blood group and DAT (baby and mother), FBC and film, G6PD screen', 'Haemolysis — common in Nigeria (G6PD, ABO)', { testId: 'fbc', urgency: photo ? 'urgent' : 'soon' }),
    ];
    if (exchange) out.push(refer('nnj_exchange', 'Exchange transfusion: refer now to a unit that can do it; intensive (multiple) phototherapy during transfer; IV fluids only if dehydrated', 'NICE CG98', { urgency: 'urgent' }));
    else if (photo) out.push(proc('nnj_photo', 'Phototherapy (continuous, eyes covered, breastfeeding in short breaks); recheck bilirubin 4–6 hours after starting, then every 6–12 hours; stop when 50 µmol/L below the threshold', 'NICE CG98', { urgency: 'urgent', patient: L.neonatal_jaundice.options.phototherapy }));
    if (prolonged) out.push(inv('nnj_conjugated', 'Conjugated bilirubin, stool colour, LFT, TFT, urine culture (prolonged jaundice)', 'Biliary atresia must be found before 60 days', { testId: 'lft_albumin', urgency: 'urgent' }));
    if (c.is('nn_danger', 'Not feeding well', 'Convulsions', 'Fast breathing (60 a minute or more)', 'Temperature 37.5 °C or more', 'Temperature under 35.5 °C', 'Moves only when stimulated, or not at all')) out.push(refer('nnj_sepsis', 'Unwell jaundiced baby: sepsis screen and antibiotics (Neonatal sepsis template)', 'NICE NG195', { urgency: 'urgent' }));
    out.push(...counselAll('nnj', L.neonatal_jaundice.counselling));
    out.push(followUp('nnj_recheck', 'In 12–24 hours (or as the chart directs)', 'Repeat bilirubin, feeding, weight', 1));
    return out;
  },
  anticipatedComplications: [
    comp('kernicterus', 'Bilirubin encephalopathy (kernicterus)', 'emergency', 'when bilirubin passes the exchange line', ['Lethargy, poor suck', 'High-pitched cry, arching, fits'], 'Intensive phototherapy and immediate exchange transfusion'),
    comp('phototherapy_dehydration', 'Dehydration / weight loss on phototherapy', 'urgent', 'during phototherapy', ['Weight loss over 10%', 'Few wet nappies'], 'Support breastfeeding, expressed milk top-ups; IV fluid if needed'),
  ],
  followUp: { items: [fuMeasure('bilirubin', 'Bilirubin', 'µmol/L'), FU.weight, fuAsk('stool_colour_newborn', 'Newborn stool colour', ['Yellow / green', 'Pale'])], reviewIntervalDays: 1, dischargeCriteria: ['Bilirubin below threshold and falling, feeding well; prolonged jaundice explained'] },
};

// ── 6. Neonatal sepsis ───────────────────────────────────────────────────
export const NEONATAL_SEPSIS: ConditionTemplate = {
  id: 'neonatal_sepsis', label: 'Neonatal sepsis / possible serious bacterial infection (NICE NG195, WHO)', group: 'Paediatrics', prefix: 'nns_',
  synonyms: ['neonatal sepsis', 'sick newborn', 'PSBI', 'early-onset sepsis', 'late-onset sepsis'],
  complaintIds: ['sick_newborn'],
  history: { id: 'cond_neonatal_sepsis', title: 'Neonatal sepsis — timing', questions: [sel('nns_onset', 'Onset', ['First 72 hours (early-onset)', 'After 72 hours (late-onset)'])] },
  exam: { id: 'cond_neonatal_sepsis_exam', title: 'Neonatal sepsis — CRP', questions: [numQ('nns_ex_crp', 'CRP', 'mg/L')] },
  classification: { name: 'Early-onset (first 72 h) and late-onset neonatal infection; WHO PSBI signs', source: 'NICE NG195 (2021); WHO PSBI (2015).' },
  sources: ['NICE NG195. Neonatal infection: antibiotics for prevention and treatment (2021).', 'WHO. Managing possible serious bacterial infection in young infants when referral is not feasible (2015).'],
  hardRules: () => ['Antibiotics within 1 hour of deciding to treat; blood culture first but never delay the antibiotic for it.', 'Avoid ceftriaxone in jaundiced or preterm neonates and never with calcium infusions — use cefotaxime.'],
  plan: c => {
    const w = c.facts.weightKg;
    const late = c.is('nns_onset', 'After 72 hours (late-onset)');
    const pen = perKg(w, 25, 200), gent = perKg(w, 5, 30), cefo = perKg(w, 50, 200);
    const out: TemplateLine[] = [
      problem('nns', `Possible neonatal sepsis (${late ? 'late' : 'early'}-onset)`, { patient: L.neonatal_sepsis.name, urgency: 'urgent' }),
      inv('nns_culture', 'Blood culture before the first dose; glucose; FBC; CRP now and at 18–24 hours; LP when stable if indicated', 'NICE NG195', { testId: 'blood_culture', urgency: 'urgent' }),
      proc('nns_support', 'Keep warm (skin-to-skin / incubator), glucose over 2.6 mmol/L, expressed breast milk by tube if not sucking, oxygen to SpO₂ 90–95%', 'WHO / NICE', { urgency: 'urgent' }),
    ];
    if (!late) {
      out.push(med('nns_benzylpen', { drug: 'Benzylpenicillin', dose: pen.dose, route: 'IV', frequency: '12-hourly (8-hourly if very unwell)', duration: 'review at 36 hours (stop if cultures negative and well)', weightBasis: pen.basis, cautions: ['With gentamicin.'] }, { why: 'Early-onset sepsis (NICE NG195)', urgency: 'urgent' }));
      out.push(med('nns_gentamicin', { drug: 'Gentamicin', dose: gent.dose, route: 'IV', frequency: '36-hourly (then by levels)', duration: 'review at 36 hours', weightBasis: gent.basis, cautions: ['Trough level before the second dose.'] }, { why: 'Early-onset sepsis (NICE NG195)', urgency: 'urgent' }));
    } else {
      out.push(med('nns_cefotaxime', { drug: 'Cefotaxime', dose: cefo.dose, route: 'IV', frequency: '8–12-hourly by postnatal age', duration: 'per cultures (7–10 days; 14–21 for meningitis)', weightBasis: cefo.basis, cautions: ['Add amoxicillin / ampicillin for Listeria per guideline; local resistance — CHECK.'] }, { why: 'Late-onset sepsis (NICE NG195)', urgency: 'urgent' }));
    }
    out.push(refer('nns_nicu', 'Neonatal unit for apnoea, convulsions, shock, inability to feed, under 1.5 kg or not improving', 'WHO PSBI', { urgency: 'urgent' }));
    out.push(...counselAll('nns', L.neonatal_sepsis.counselling));
    return out;
  },
  anticipatedComplications: [
    comp('neonatal_meningitis', 'Neonatal meningitis', 'emergency', 'any time', ['Bulging fontanelle, fits', 'Poor feeding, high-pitched cry'], 'LP when stable; meningitic antibiotic doses'),
    comp('neonatal_hypoglycaemia', 'Hypoglycaemia / hypothermia', 'emergency', 'first days', ['Jittery, floppy, cold', 'Glucose under 2.6 mmol/L'], '10% glucose 2 mL/kg; warmth; feeds'),
  ],
  followUp: { items: [FU.temperature, FU.weight, fuCheck('feeding_newborn', 'Feeding', ['Well', 'Poorly', 'Not at all'])], reviewIntervalDays: 1, dischargeCriteria: ['Feeding well, temperature stable, antibiotics complete, cultures reviewed'] },
};

// ── 7. Pre-eclampsia ─────────────────────────────────────────────────────
export const PRE_ECLAMPSIA: ConditionTemplate = {
  id: 'pre_eclampsia', label: 'Hypertension in pregnancy / pre-eclampsia (NICE NG133)', group: 'Obstetrics and gynaecology', prefix: 'pet_',
  synonyms: ['pre-eclampsia', 'PET', 'eclampsia', 'pregnancy-induced hypertension', 'PIH', 'HELLP'],
  complaintIds: ['pregnancy_hypertension'],
  history: { id: 'cond_pre_eclampsia', title: 'Pre-eclampsia — treatment so far', questions: [sel('pet_antihypertensive', 'Antihypertensive', ['None', 'Methyldopa', 'Nifedipine', 'Labetalol', 'Unknown']), sel('pet_steroids', 'Antenatal steroids given', YNU)] },
  exam: { id: 'cond_pre_eclampsia_exam', title: 'Pre-eclampsia — monitoring', questions: [numQ('pet_ex_rr', 'Respiratory rate (magnesium monitoring)', '/min'), numQ('pet_ex_urine_ml_h', 'Urine output', 'mL/h')] },
  classification: { name: 'Gestational hypertension; pre-eclampsia; severe features (BP 160/110, symptoms, clonus, platelets under 100, rising creatinine / liver enzymes, HELLP); eclampsia', source: 'NICE NG133 (2019, updated 2023); ISSHP 2021.' },
  sources: ['NICE NG133. Hypertension in pregnancy: diagnosis and management (2019, updated 2023).', 'Magee LA et al. ISSHP classification, diagnosis and management recommendations 2021. Pregnancy Hypertens 2022;27:148-169.', 'WHO recommendations for prevention and treatment of pre-eclampsia and eclampsia (2011); Nigeria STG (2022).'],
  hardRules: c => {
    const out = ['Pregnancy with BP 160/110 or more: treat within 1 hour (target 135/85 or less).'];
    if (severePet(c)) out.push('Severe pre-eclampsia or eclampsia: magnesium sulfate (Zuspan IV or Pritchard IM as in the dosing guide) with hourly reflexes, respiratory rate and urine output; calcium gluconate 10 mL of 10% at the bedside.');
    return out;
  },
  plan: c => {
    const severe = severePet(c);
    const fit = c.is('oa_pet', 'Convulsion (fit)');
    const gest = c.num('ob_gest_weeks') ?? c.num('gestation_weeks');
    const out: TemplateLine[] = [
      problem('pet', `${fit ? 'ECLAMPSIA' : severe ? 'Pre-eclampsia with severe features' : 'Hypertension in pregnancy / pre-eclampsia'}${gest != null ? ` at ${gest} weeks` : ''}`, { patient: L.pre_eclampsia.name, urgency: severe || fit ? 'urgent' : 'soon' }),
      inv('pet_bloods', 'FBC (platelets), creatinine, ALT / AST, LDH; urine protein:creatinine ratio; PlGF-based test 20–35 weeks if available', 'NICE NG133', { testId: 'fbc', urgency: severe ? 'urgent' : 'soon' }),
      inv('pet_fetal', 'Fetal growth scan, liquor, umbilical artery Doppler; CTG', 'Fetal wellbeing', { testId: 'ultrasound' }),
    ];
    if (severe || fit) {
      out.push(med('pet_mgso4', { drug: 'Magnesium Sulfate', dose: '4 g IV over 15–20 minutes, then 1 g an hour (Zuspan) — or Pritchard: 4 g IV + 10 g IM, then 5 g IM 4-hourly', route: 'IV / IM', frequency: 'loading then maintenance', duration: '24 hours after delivery or the last fit', cautions: ['Stop and give calcium gluconate if reflexes are lost, breathing under 12–16 a minute or urine under 30 mL/h (100 mL in 4 hours).', 'Reduce the dose in kidney impairment. CHECK: Zuspan vs Pritchard as used locally (dosing guide).'] }, { why: 'Prevents and treats eclampsia (WHO, NICE NG133)', urgency: 'urgent' }));
      out.push(med('pet_labetalol_iv', { drug: 'Labetalol', dose: '20 mg IV over 2 minutes, then 40 mg, then 80 mg every 10 minutes (max 220 mg) — or oral nifedipine 10 mg / IV hydralazine', route: 'IV', frequency: 'repeat until BP under 150/100', duration: 'acute control', cautions: ['Avoid labetalol in asthma (use nifedipine / hydralazine).', 'Do not drop the BP too fast (fetal distress).'] }, { why: 'Severe hypertension in pregnancy (NICE NG133)', urgency: 'urgent' }));
      out.push(proc('pet_fluids', 'Fluid restriction about 80 mL/h unless bleeding; catheter and hourly urine output; strict fluid balance (pulmonary oedema risk)', 'NICE NG133', { urgency: 'urgent' }));
      out.push(refer('pet_obstetric', `Senior obstetrician and anaesthetist now: plan delivery once stable${gest != null && gest < 34 ? '; antenatal steroids (24–34+6 weeks) if time allows' : ''}`, 'NICE NG133', { urgency: 'urgent' }));
    } else {
      out.push(med('pet_labetalol', { drug: 'Labetalol', dose: '100–200 mg', route: 'oral', frequency: 'twice daily (titrate)', duration: 'until after delivery', cautions: ['Not in asthma: nifedipine MR 20 mg twice daily instead; methyldopa is an alternative (stop within 2 days of delivery).'] }, { why: 'Target BP 135/85 or less (NICE NG133)', patient: L.pre_eclampsia.options.tablets }));
      out.push(monitor('pet_monitor', 'BP twice weekly (pre-eclampsia: admit if severe features or concern), urine protein, bloods weekly; offer delivery at 37 weeks', { urgency: 'soon' }));
    }
    out.push(...counselAll('pet', L.pre_eclampsia.counselling));
    out.push(followUp('pet_postnatal', 'Daily for 3 days after delivery, then at 2 weeks', 'BP after delivery; reduce treatment; aspirin from 12 weeks next pregnancy', 14));
    return out;
  },
  anticipatedComplications: [
    comp('eclampsia_cx', 'Eclampsia (fits)', 'emergency', 'antenatal, in labour or up to 6 weeks after delivery', ['Severe headache, visual disturbance, epigastric pain', 'Clonus', 'Convulsion'], 'Magnesium sulfate; airway; control BP; deliver once stable'),
    comp('hellp', 'HELLP syndrome / liver haematoma', 'emergency', 'third trimester or postpartum', ['Epigastric / RUQ pain', 'Falling platelets, rising ALT, haemolysis'], 'Senior obstetric team; deliver; platelets / blood as needed'),
    comp('abruption_cx', 'Placental abruption', 'emergency', 'any time after 20 weeks', ['Painful bleeding, hard tender uterus', 'Fetal distress'], 'Resuscitate; emergency delivery; manage DIC'),
    comp('pulmonary_oedema_preg', 'Pulmonary oedema', 'emergency', 'especially after delivery', ['Breathless, crackles, falling SpO₂'], 'Stop fluids, oxygen, furosemide, senior review'),
  ],
  followUp: { items: [fuMeasure('bp_systolic', 'Blood pressure (systolic)', 'mmHg'), fuMeasure('bp_diastolic', 'Diastolic BP', 'mmHg'), fuCheck('urine_protein', 'Urine protein', ['Negative / trace', '1+', '2+ or more']), fuCheck('pet_symptoms', 'Headache, visual or epigastric symptoms', ['None', 'Present'])], reviewIntervalDays: 3, dischargeCriteria: ['BP controlled (under 140/90) on stable treatment after delivery, bloods normalising; GP / clinic review at 6–8 weeks'] },
};

function severePet(c: ConditionContext): boolean {
  const v = c.facts.vitals;
  return (v?.sbp ?? 0) >= 160 || (v?.dbp ?? 0) >= 110 || c.is('oa_pet', 'Severe headache', 'Visual disturbance (flashing lights, blurring)', 'Epigastric / right upper abdominal pain', 'Convulsion (fit)', 'Breathlessness')
    || c.is('obx_reflexes', 'Clonus (3 beats or more)') || c.is('obx_labs', 'Platelets under 100 × 10⁹/L', 'ALT or AST over 70 IU/L', 'Creatinine 90 µmol/L or more', 'Haemolysis (raised LDH, fragmented cells)');
}

// ── 8. Postpartum haemorrhage ────────────────────────────────────────────
export const PPH: ConditionTemplate = {
  id: 'pph', label: 'Postpartum haemorrhage (WHO 2023, E-MOTIVE)', group: 'Obstetrics and gynaecology', prefix: 'pph_',
  synonyms: ['PPH', 'postpartum haemorrhage', 'bleeding after delivery', 'atonic uterus', 'retained placenta'],
  complaintIds: ['postpartum_bleeding'],
  history: { id: 'cond_pph', title: 'PPH — time since birth', questions: [numQ('pph_hours', 'Hours since the birth', 'hours')] },
  exam: { id: 'cond_pph_exam', title: 'PPH — cause (4 Ts)', questions: [exSel('pph_ex_cause', 'Main cause', ['Tone (atony)', 'Trauma (tear, haematoma, rupture, inversion)', 'Tissue (retained placenta / products)', 'Thrombin (clotting failure)'])] },
  classification: { name: 'PPH: 500 mL or more within 24 hours (any loss with shock); severe 1000 mL or more; causes — the 4 Ts', source: 'WHO recommendations on the assessment and treatment of PPH (2023); RCOG Green-top 52.' },
  sources: ['WHO. Consolidated guideline on postpartum haemorrhage (2023); E-MOTIVE trial (Gallos I et al. N Engl J Med 2023;389:11-21).', 'WOMAN Trial Collaborators. Lancet 2017;389:2105-2116 (tranexamic acid within 3 hours).', 'RCOG Green-top Guideline 52. Prevention and management of postpartum haemorrhage (2016).'],
  hardRules: c => {
    const h = c.num('pph_hours');
    return ['Postpartum haemorrhage: call for help and start the E-MOTIVE bundle together — massage, oxytocin, tranexamic acid, IV fluids / blood, examine for the cause.',
      h != null && h > 3 ? 'Tranexamic acid is given within 3 hours of birth — it is past 3 hours: senior decision.' : 'Tranexamic acid 1 g IV within 3 hours of birth.'];
  },
  plan: c => {
    const cause = String(c.a('pph_ex_cause') ?? '');
    const out: TemplateLine[] = [
      problem('pph', `Postpartum haemorrhage${cause && cause !== 'Not examined' ? ` — ${cause}` : ''}`, { patient: L.pph.name, urgency: 'urgent' }),
      inv('pph_bloods', 'FBC, crossmatch 4–6 units, clotting and fibrinogen; bedside clotting test; measure blood loss (drape / weigh)', 'WHO 2023', { testId: 'fbc', urgency: 'urgent' }),
      proc('pph_massage', 'Uterine massage; empty the bladder (catheter); two large-bore cannulae, warmed crystalloid, blood early; keep warm', 'E-MOTIVE', { urgency: 'urgent' }),
      med('pph_oxytocin', { drug: 'Oxytocin', dose: '10 IU', route: 'IV slowly / IM', frequency: 'once, then infusion 40 IU in 500 mL over 4 hours', duration: 'until bleeding is controlled', cautions: ['If oxytocin is not available or fails: ergometrine 0.2 mg IM (not with hypertension / pre-eclampsia), misoprostol 800 micrograms sublingual, carboprost.'] }, { why: 'First-line uterotonic (WHO 2023)', urgency: 'urgent' }),
      med('pph_txa', { drug: 'Tranexamic Acid', dose: '1 g', route: 'IV over 10 minutes', frequency: 'once; repeat once after 30 minutes if still bleeding (or rebleeding within 24 hours)', duration: 'within 3 hours of birth', cautions: ['Give for every PPH whatever the cause, as early as possible.'] }, { why: 'Reduces death from bleeding (WOMAN trial; WHO 2023)', urgency: 'urgent' }),
    ];
    if (cause.startsWith('Tissue')) out.push(proc('pph_placenta', 'Retained placenta / tissue: manual removal under anaesthesia (single dose of prophylactic antibiotic)', 'WHO 2023', { urgency: 'urgent' }));
    if (cause.startsWith('Trauma')) out.push(proc('pph_repair', 'Examine and repair tears in theatre with good light; drain a haematoma; replace an inverted uterus immediately', 'RCOG Green-top 52', { urgency: 'urgent' }));
    if (cause.startsWith('Thrombin')) out.push(proc('pph_dic', 'Clotting failure: FFP, cryoprecipitate / fibrinogen and platelets guided by results; haematology', 'RCOG Green-top 52', { urgency: 'urgent' }));
    out.push(refer('pph_refractory', 'Not controlled: bimanual compression, uterine balloon tamponade, non-pneumatic anti-shock garment for transfer; theatre (B-Lynch, uterine artery ligation, hysterectomy) — senior obstetrician', 'WHO 2023', { urgency: 'urgent' }));
    out.push(...counselAll('pph', L.pph.counselling));
    out.push(followUp('pph_check', 'Before discharge and at 6 weeks', 'Hb, iron, mood, contraception and next-pregnancy planning (higher PPH risk)', 42));
    return out;
  },
  anticipatedComplications: [
    comp('hypovolaemic_shock_pph', 'Haemorrhagic shock / DIC', 'emergency', 'first 24 hours', ['Pulse rising, BP falling, shock index 1 or more', 'Oozing from cannula sites'], 'Massive haemorrhage protocol; blood products; theatre'),
    comp('sheehan', 'Pituitary failure after severe PPH (Sheehan)', 'routine', 'weeks to months', ['No breast milk', 'No periods, tiredness, low sodium'], 'Pituitary hormone tests; endocrinology'),
    comp('anaemia_postpartum', 'Postpartum anaemia', 'routine', 'weeks 1–6', ['Tiredness, breathlessness', 'Hb under 10 g/dL'], 'Oral or IV iron'),
  ],
  followUp: { items: [fuMeasure('haemoglobin', 'Haemoglobin', 'g/dL'), fuCheck('lochia', 'Lochia', ['Normal', 'Heavy', 'Offensive'])], reviewIntervalDays: 7, dischargeCriteria: ['Bleeding settled, Hb stable on iron, observations normal'] },
};

// ── 9. Early pregnancy bleeding / pain ───────────────────────────────────
export const EARLY_PREGNANCY: ConditionTemplate = {
  id: 'early_pregnancy', label: 'Early pregnancy bleeding or pain — miscarriage, ectopic, molar (NICE NG126)', group: 'Obstetrics and gynaecology', prefix: 'epp_',
  synonyms: ['miscarriage', 'ectopic pregnancy', 'threatened abortion', 'incomplete abortion', 'early pregnancy bleeding'],
  complaintIds: ['early_pregnancy_problem'],
  history: { id: 'cond_early_pregnancy', title: 'Early pregnancy — rhesus', questions: [sel('epp_rhesus', 'Rhesus group', ['Positive', 'Negative', 'Unknown'])] },
  exam: { id: 'cond_early_pregnancy_exam', title: 'Early pregnancy — hCG', questions: [numQ('epp_ex_hcg', 'Serum β-hCG', 'IU/L')] },
  classification: { name: 'Threatened, inevitable, incomplete, complete, missed or septic miscarriage; ectopic pregnancy; pregnancy of unknown location', source: 'NICE NG126 (2019, updated 2023).' },
  sources: ['NICE NG126. Ectopic pregnancy and miscarriage: diagnosis and initial management (2019, updated 2023).', 'WHO. Abortion care guideline (2022): misoprostol and manual vacuum aspiration.'],
  hardRules: () => ['Pregnancy test in every woman of reproductive age with abdominal pain or bleeding; shock with a positive test is a ruptured ectopic until proven otherwise — resuscitate and go to theatre.'],
  plan: c => {
    const unstable = (c.facts.vitals?.sbp ?? 120) < 90 || c.is('oa_pain_site', 'Shoulder-tip pain') || c.is('obx_scan', 'Empty uterus with an adnexal mass or free fluid');
    const incomplete = c.is('obx_speculum', 'Os open', 'Products in the os') || c.is('obx_scan', 'Retained products');
    const septic = c.is('oa_unsafe', 'Yes') || c.is('obx_speculum', 'Offensive discharge / pus from the os');
    const out: TemplateLine[] = [
      problem('epp', `Early pregnancy bleeding / pain${unstable ? ' — POSSIBLE RUPTURED ECTOPIC' : septic ? ' — septic' : incomplete ? ' — incomplete miscarriage' : ''}`, { patient: L.early_pregnancy.name, urgency: unstable || septic ? 'urgent' : 'soon' }),
      inv('epp_hcg', 'Urine pregnancy test; serum β-hCG (repeat at 48 hours if location unknown)', 'NICE NG126', { testId: 'pregnancy_test', urgency: 'urgent' }),
      inv('epp_scan', 'Transvaginal ultrasound', 'Location and viability', { testId: 'ultrasound', urgency: unstable ? 'urgent' : 'soon' }),
      inv('epp_fbc', 'FBC, group and save / crossmatch, rhesus', 'Bleeding', { testId: 'fbc', urgency: 'soon' }),
    ];
    if (unstable) out.push(refer('epp_theatre', 'Resuscitate (two cannulae, blood) and emergency laparotomy / laparoscopy — do not wait for a scan if shocked', 'NICE NG126', { urgency: 'urgent' }));
    if (incomplete && !unstable) out.push(proc('epp_mva', 'Incomplete miscarriage: remove products from the os; manual vacuum aspiration, or misoprostol 600 micrograms orally / 400 micrograms sublingually (WHO 2022), or expectant care', 'WHO 2022', { urgency: 'soon' }));
    if (septic) out.push(refer('epp_sepsis', 'Septic miscarriage: sepsis bundle (IV ceftriaxone + metronidazole ± gentamicin within 1 hour), then evacuation; laparotomy if perforation suspected', 'WHO 2022', { urgency: 'urgent' }));
    if (c.is('epp_rhesus', 'Negative')) out.push(med('epp_antid', { drug: 'Anti-D Immunoglobulin', dose: '250–500 IU', route: 'IM', frequency: 'once', duration: 'within 72 hours', cautions: ['For surgical management, ectopic pregnancy, or bleeding after 12 weeks (NICE NG126). CHECK local stock.'] }, { why: 'Rhesus-negative' }));
    out.push(...counselAll('epp', L.early_pregnancy.counselling));
    out.push(followUp('epp_review', 'In 7–14 days', 'Scan / pregnancy test review, bleeding, mood, contraception', 10));
    return out;
  },
  anticipatedComplications: [
    comp('ectopic_rupture', 'Ruptured ectopic pregnancy', 'emergency', 'weeks 6–10', ['Sudden severe pain, shoulder-tip pain', 'Fainting, fast pulse'], 'Resuscitate; emergency surgery'),
    comp('post_evacuation_infection', 'Infection after miscarriage / evacuation', 'urgent', 'days 2–14', ['Fever, offensive loss, pelvic pain'], 'Antibiotics; check for retained products'),
  ],
  followUp: { items: [fuCheck('bleeding_now', 'Bleeding', ['Stopped', 'Light', 'Heavy']), fuMeasure('beta_hcg', 'β-hCG', 'IU/L')], reviewIntervalDays: 10, dischargeCriteria: ['Bleeding settled, pregnancy test negative or ongoing pregnancy confirmed, follow-up and contraception discussed'] },
};

// ── 10. Pregnancy before surgery, medicines or imaging ───────────────────
export const PREGNANCY_SAFETY: ConditionTemplate = {
  id: 'pregnancy_safety', label: 'Pregnant patient — surgery, medicines and imaging (RCOG / ACOG)', group: 'Obstetrics and gynaecology', prefix: 'prg_',
  synonyms: ['pregnant patient for surgery', 'surgery in pregnancy', 'drugs in pregnancy', 'X-ray in pregnancy', 'non-obstetric surgery in pregnancy'],
  complaintIds: ['pregnant_surgery'],
  suggestFor: ['preop_medical', 'antenatal_review'],
  history: { id: 'cond_pregnancy_safety', title: 'Pregnancy — planned care', questions: [sel('prg_urgency', 'Planned surgery', ['None', 'Elective (can wait)', 'Urgent', 'Emergency']), sel('prg_imaging', 'Imaging planned', ['None', 'Ultrasound / MRI', 'X-ray / CT', 'Nuclear medicine'])] },
  exam: { id: 'cond_pregnancy_safety_exam', title: 'Pregnancy — fetal check', questions: [exSel('prg_ex_fetal', 'Fetal heart', ['Heard', 'Not heard', 'Too early'])] },
  sources: ['ACOG Committee Opinion 775. Nonobstetric surgery during pregnancy (2019).', 'RCOG / RCR. Imaging in pregnancy; ACOG Committee Opinion 723 (2017): guidelines for diagnostic imaging during pregnancy.', 'BNF / UKTIS: medicines in pregnancy; RCOG Green-top 37a (VTE in pregnancy).'],
  hardRules: () => ['Never delay necessary surgery or imaging because of pregnancy; defer purely elective surgery until after delivery.', 'Avoid in pregnancy unless a specialist decides otherwise: warfarin, ACE inhibitors / ARBs, isotretinoin / retinoids, valproate, methotrexate, tetracyclines / doxycycline, misoprostol, statins, and NSAIDs from 20 weeks.'],
  plan: c => {
    const g = c.num('ob_gest_weeks') ?? c.num('gestation_weeks');
    const out: TemplateLine[] = [problem('prg', `Pregnant${g != null ? ` — ${g} weeks` : ' (gestation not recorded)'}: plan care around the pregnancy`, { patient: L.pregnancy_safety.name })];
    if (g == null) out.push(inv('prg_dating', 'Confirm pregnancy and gestation (hCG, ultrasound dating)', 'Drug, imaging and surgical decisions depend on gestation', { testId: 'ultrasound' }));
    out.push(refer('prg_obstetric', 'Obstetric input before surgery; fetal heart before and after; CTG monitoring around surgery from 24 weeks (viable) where available', 'ACOG 775'));
    if (g != null && g >= 20) out.push(proc('prg_tilt', 'From 20 weeks: left lateral tilt / uterine displacement when lying flat (aortocaval compression); aspiration prophylaxis; rapid-sequence induction', 'ACOG 775'));
    if (c.is('prg_urgency', 'Elective (can wait)')) out.push(proc('prg_defer', 'Elective surgery: defer until 6 weeks after delivery; if it cannot wait, the second trimester is preferred', 'ACOG 775'));
    if (c.is('prg_imaging', 'X-ray / CT', 'Nuclear medicine')) out.push(proc('prg_imaging_line', 'Ionising imaging when needed: below 50 mGy fetal dose there is no known harm — do not withhold a needed CT; shield and document; ultrasound / MRI (no gadolinium) where they answer the question', 'ACOG 723'));
    out.push(proc('prg_vte', 'VTE risk assessment and LMWH prophylaxis after surgery unless contraindicated (RCOG Green-top 37a)', 'RCOG 37a'));
    out.push(monitor('prg_drugs', 'Check every prescription for pregnancy safety (paracetamol, penicillins, cephalosporins, metronidazole, LMWH, labetalol, nifedipine are generally safe); anti-D if rhesus negative with bleeding or trauma'));
    out.push(...counselAll('prg', L.pregnancy_safety.counselling));
    return out;
  },
  anticipatedComplications: [
    comp('preterm_labour_periop', 'Preterm labour after surgery', 'urgent', 'first days after abdominal surgery', ['Regular tightenings, back pain, leaking fluid'], 'Obstetric review; tocolysis / steroids per obstetrician'),
    CX.vte,
  ],
  followUp: { items: [fuCheck('fetal_movements', 'Fetal movements', ['Normal', 'Reduced', 'Not yet felt']), fuCheck('contractions', 'Tightenings / bleeding', ['None', 'Present'])], reviewIntervalDays: 7, dischargeCriteria: ['Surgical problem resolved; antenatal care continuing'] },
};

export const PAEDS_OBS_TEMPLATES: ConditionTemplate[] = [FEBRILE_CHILD, CHILD_DEHYDRATION, SAM_CHILD, CHILD_PNEUMONIA, NEONATAL_JAUNDICE, NEONATAL_SEPSIS, PRE_ECLAMPSIA, PPH, EARLY_PREGNANCY, PREGNANCY_SAFETY];
