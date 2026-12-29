/**
 * Abdominal wound breakdown / burst abdomen review — a condition review
 * (owner request 28 Dec 2026; owner-confirmed 29 Dec 2026). Opened from "Open with this patient".
 *
 * Superficial wound breakdown, fascial dehiscence, evisceration (burst
 * abdomen) and the planned open abdomen, with the enteric fistula, the
 * anastomotic leak and the causes behind them. Reused, not copied: the core
 * wound assessment and infection continuum (IWII 2022), the shared condition
 * outputs (Caprini, fluids, nutrition, paracetamol), the antibiotic
 * prescription builders of the diabetic foot engine (dfuAntibiotics.ts), the
 * NPWT review (handoff, its contraindications) and the review governance.
 * New here (and owner-confirmed 29 Dec 2026): the breakdown questions and rules, the fistula lines,
 * the codes and the must-not-miss list.
 */
import type { EncounterAnswers, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { chosen, hasAny, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis } from '../../condition/types';
import { effectiveAllergy, type ConditionInputs } from '../../condition/inputs';
import { RX } from '../../condition/rx';
import { withGovernance, type MustNotMiss } from '../../governance';
import { theatrePlannedField } from '../../core/diabeticWoundBundle';
import { ceftriaxone, ciprofloxacin, metronidazole } from '../limb_hand_burns/dfuAntibiotics';

export const ABDOMINAL_WOUND_REVIEW_ID = 'abdominal_wound_review';
const ID = ABDOMINAL_WOUND_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'WHO / NICE NG125 surgical site infection; WSES open abdomen 2018; ESCP / ASCRS enterocutaneous fistula (SNAP); van Ramshorst 2010';
const why = (t: string) => `${t} (${BASIS})`;

// ── Questions ───────────────────────────────────────────────────────────────

export type Breakdown = 'superficial' | 'fascial' | 'evisceration' | 'open_abdomen';
export const breakdownOf = (a: EncounterAnswers): Breakdown | null => {
  const v = a[f('breakdown')];
  return v === 'superficial' || v === 'fascial' || v === 'evisceration' || v === 'open_abdomen' ? v : null;
};

const CORE: EncounterSection = {
  id: f('core'),
  title: 'The wound breakdown',
  intent: 'Look at the fascia, not only the skin: a gush of salmon-pink fluid from a laparotomy wound means the fascia has opened until proven otherwise.',
  fields: [
    {
      id: f('operation'), label: 'The operation', kind: 'select', important: true,
      options: [
        { value: 'laparotomy_emergency', label: 'Emergency laparotomy' }, { value: 'laparotomy_elective', label: 'Planned laparotomy' },
        { value: 'caesarean', label: 'Caesarean section' }, { value: 'hernia', label: 'Hernia repair' },
        { value: 'laparoscopic', label: 'Laparoscopic (port site)' }, { value: 'other', label: 'Other abdominal operation' },
      ],
    },
    { id: f('post_op_day'), label: 'Days since the operation', kind: 'number', unit: 'days', min: 0, max: 365, important: true },
    {
      id: f('breakdown'), label: 'How deep the breakdown is', kind: 'select', important: true,
      options: [
        { value: 'superficial', label: 'Skin and fat only; fascia intact (probed)' },
        { value: 'fascial', label: 'Fascia open, bowel not visible (contained)', flag: 'red', flagReason: 'Fascial dehiscence: surgical team today.' },
        { value: 'evisceration', label: 'Bowel visible or out (burst abdomen)', flag: 'red', flagReason: 'Evisceration: cover with warm saline packs; theatre today.' },
        { value: 'open_abdomen', label: 'Planned open abdomen (laparostomy)' },
      ],
    },
    // Owner 29 Dec 2026: pentoxifylline (diabetic set) is held only when theatre is planned.
    theatrePlannedField(ID, a => {
      const b = breakdownOf(a as EncounterAnswers);
      return b === 'evisceration' || a[f('necrosis')] === 'fascia' ? 'yes' : b === 'superficial' ? 'no' : undefined;
    }),
    {
      id: f('fistula'), label: 'Bowel contents in the wound', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'None' },
        { value: 'suspected', label: 'Suspected (bile, feculent or cloudy fluid)', flag: 'red', flagReason: 'Suspected enteric fistula or anastomotic leak: surgical team today.' },
        { value: 'established', label: 'Established fistula', flag: 'amber', flagReason: 'Enteric fistula: output, skin, nutrition and sepsis plan.' },
      ],
    },
    { id: f('fistula_output'), label: 'Fistula output', kind: 'number', unit: 'mL/24 h', min: 0, max: 10000, showWhen: { field: f('fistula'), equals: ['suspected', 'established'] },
      numericFlags: [{ op: '>', value: 500, level: 'red', reason: 'High-output fistula (over 500 mL/day): fluid, electrolytes and parenteral nutrition.' }] },
    {
      id: f('infection'), label: 'Infection', kind: 'select', important: true,
      options: [
        { value: 'none', label: 'No signs' },
        { value: 'local', label: 'Local (pus, smell, redness under 2 cm)' },
        { value: 'spreading', label: 'Spreading redness or deep collection', flag: 'amber', flagReason: 'Spreading or deep infection: antibiotics and drainage.' },
        { value: 'systemic', label: 'Systemic (sepsis: fever, fast pulse, low blood pressure, confusion)', flag: 'red', flagReason: 'Sepsis: sepsis bundle now, find the source (leak, collection).' },
      ],
    },
    {
      id: f('necrosis'), label: 'Dead tissue', kind: 'select',
      options: [
        { value: 'none', label: 'None' }, { value: 'slough', label: 'Slough' },
        { value: 'fascia', label: 'Grey or dead fascia, crepitus or rapid spread', flag: 'red', flagReason: 'Necrotising infection of the abdominal wall: theatre now.' },
      ],
    },
    {
      id: f('risk_factors'), label: 'Causes and risk factors (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'none', label: 'None found' },
        { value: 'infection', label: 'Wound infection' }, { value: 'leak', label: 'Possible anastomotic leak' },
        { value: 'malnutrition', label: 'Malnutrition or albumin under 30 g/L' }, { value: 'steroids', label: 'Steroids or immunosuppression' },
        { value: 'obesity', label: 'Obesity (BMI 30 or more)' }, { value: 'diabetes', label: 'Diabetes' }, { value: 'cough', label: 'Cough, vomiting or straining' },
        { value: 'distension', label: 'Abdominal distension or ileus' }, { value: 'ascites', label: 'Ascites' }, { value: 'jaundice_uraemia', label: 'Jaundice or uraemia' },
        { value: 'cancer', label: 'Cancer' }, { value: 'smoking', label: 'Smoking' }, { value: 'emergency', label: 'Emergency operation' },
      ],
    },
  ],
};

const MORE: EncounterSection = {
  id: f('more'),
  title: 'Wound detail, drains and imaging',
  detail: true,
  fields: [
    { id: f('length_cm'), label: 'Length of the open wound', kind: 'number', unit: 'cm', min: 0, max: 60 },
    { id: f('albumin'), label: 'Albumin', kind: 'number', unit: 'g/L', min: 5, max: 60, numericFlags: [{ op: '<', value: 30, level: 'amber', reason: 'Albumin under 30 g/L: malnutrition and inflammation slow healing.' }] },
    { id: f('ct'), label: 'CT abdomen and pelvis', kind: 'select', options: [{ value: 'not_done', label: 'Not done' }, { value: 'normal', label: 'No collection or leak' }, { value: 'collection', label: 'Collection', flag: 'amber', flagReason: 'Collection: drainage (radiological or surgical).' }, { value: 'leak', label: 'Leak', flag: 'red', flagReason: 'Anastomotic leak: surgical team now.' }] },
    { id: f('npwt_now'), label: 'Negative pressure (NPWT) now', kind: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }] },
    { id: f('binder'), label: 'Abdominal binder', kind: 'select', options: [{ value: 'yes', label: 'Wearing one' }, { value: 'no', label: 'No' }] },
  ],
};

const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'The wound today',
  fields: [
    CORE.fields.find(x => x.id === f('breakdown'))!,
    CORE.fields.find(x => x.id === f('fistula'))!,
    CORE.fields.find(x => x.id === f('fistula_output'))!,
    CORE.fields.find(x => x.id === f('infection'))!,
    { id: f('fu_progress'), label: 'Since the last review', kind: 'select', important: true, options: [{ value: 'healed', label: 'Healed' }, { value: 'better', label: 'Smaller, healthy granulation' }, { value: 'same', label: 'No change', flag: 'amber', flagReason: 'Not healing: look for infection, a collection, a fistula, malnutrition or a stitch sinus.' }, { value: 'worse', label: 'Bigger or deeper', flag: 'red', flagReason: 'Getting worse: surgical review — fascia, collection or fistula.' }] },
    { id: f('hernia'), label: 'Incisional hernia', kind: 'select', options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes', flag: 'amber', flagReason: 'Incisional hernia: binder now; repair when the wound has healed and the patient is fit (usually 6–12 months).' }, { value: 'not_checked', label: 'Not checked' }] },
  ],
};

// ── Rules ───────────────────────────────────────────────────────────────────

const AT = (ph: PlanContext['phase']) => ph === 'wound_review' || ph === 'follow_up';

const byDepth: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const b = breakdownOf(a);
  const treat: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (!b) return { problem: { goals: [L('Record how deep the breakdown is (probe gently to the fascia): the plan depends on it', 'Depth not recorded', 'urgent')] } };
  if (b === 'evisceration') {
    treat.push(
      L('Burst abdomen: cover the bowel with sterile gauze or towels soaked in warm saline (or a sterile plastic bag), keep it moist; do not push the bowel back on the ward', why('Evisceration'), 'urgent'),
      L('Lie the patient flat with the knees bent; nil by mouth; IV fluids; analgesia; nasogastric tube if vomiting or distended', why('Evisceration'), 'urgent'),
    );
    refs.push(L('Surgical team now: theatre today for closure of the fascia or a temporary abdominal closure', why('Evisceration'), 'urgent'));
  } else if (b === 'fascial') {
    refs.push(L('Surgical team review today: return to theatre for closure, or planned conservative care (NPWT and a binder, accepting a later hernia) when the patient is too unwell for surgery', why('Fascial dehiscence'), 'urgent'));
    treat.push(L('Abdominal binder; cover the wound with moist gauze; avoid coughing strain (splint the wound with a pillow)', why('Fascial dehiscence')));
  } else if (b === 'superficial') {
    treat.push(
      L('Open the wound fully over the breakdown (remove clips or sutures there), wash with saline, swab, and confirm by gentle probing that the fascia is intact', why('Superficial wound breakdown')),
      L('Pack lightly with an alginate or gauze dressing changed daily, or NPWT once the wound is clean and the fascia is intact', why('Superficial wound breakdown')),
    );
  } else {
    refs.push(L('Planned open abdomen: the surgical team leads (temporary abdominal closure or open-abdomen NPWT with a protective visceral layer) and aims for early fascial closure', why('Open abdomen'), 'urgent'));
  }
  if (isOneOf(a, f('necrosis'), 'fascia')) refs.push(L('Dead fascia, crepitus or rapid spread: theatre now for debridement; open the necrotising soft-tissue infection pathway', why('Necrotising infection of the abdominal wall'), 'urgent'));
  return { problem: { treatment: treat, referrals: refs } };
};

const npwtAdvice: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const b = breakdownOf(a);
  if (!b) return null;
  const fistula = isOneOf(a, f('fistula'), 'suspected', 'established');
  const lines: RuleLine[] = [];
  if (b === 'evisceration' || b === 'open_abdomen' || b === 'fascial') {
    lines.push(L('Standard wound NPWT is not placed directly on exposed bowel: only an open-abdomen NPWT system with a protective visceral layer, by the surgical team', why('NPWT over bowel')));
  } else if (fistula) {
    lines.push(L('Enteric fistula: no standard NPWT unless the fistula is isolated (fistula adaptor or ring) by an experienced team; a wound manager or stoma appliance collects the output', why('NPWT and fistula')));
  } else if (isOneOf(a, f('necrosis'), 'slough', 'fascia')) {
    lines.push(L('Debride the dead tissue first; NPWT once the wound bed is clean', why('NPWT over necrosis')));
  } else {
    lines.push(L('Superficial wound with the fascia intact and no dead tissue: NPWT is suitable to speed closure (open the NPWT review)', why('NPWT indication')));
  }
  return { general: [G('Wound care and dressings', ...lines)] };
};

const fistulaCare: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  if (!isOneOf(a, f('fistula'), 'suspected', 'established')) return null;
  const out = numOf(a, f('fistula_output'));
  const high = out != null && out > 500;
  return { problems: [{ problem: 'Enteric fistula', code: 'K63.2', lines: {
    investigations: [L('CT abdomen and pelvis with contrast for the source (leak, collection) and the fistula anatomy', why('Enteric fistula'), isOneOf(a, f('fistula'), 'suspected') ? 'urgent' : undefined)],
    treatment: [
      L('Sepsis first (drain any collection), then nutrition, anatomy, and a plan for repair after 3–6 months (SNAP)', why('Enteric fistula')),
      L('Collect and measure the output (wound manager or stoma bag); protect the skin with a barrier film or paste', why('Fistula skin care')),
      ...(high ? [L('High output: replace losses with IV fluid; U&E, magnesium and phosphate daily; parenteral nutrition with the dietitian; restrict hypotonic oral fluids; loperamide and a proton pump inhibitor as the surgical team directs', why('High-output fistula'), 'urgent')] : []),
      ...(out == null ? [L('Measure the fistula output every 24 hours', 'Output not recorded')] : []),
    ],
    referrals: [L('Surgical team review today; dietitian', why('Enteric fistula'), isOneOf(a, f('fistula'), 'suspected') ? 'urgent' : undefined)],
  } }] };
};

const causes: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const r = chosen(a, f('risk_factors'));
  const lines: RuleLine[] = [];
  const inv: RuleLine[] = [];
  if (!r.length) return { problem: { goals: [L('Record the causes and risk factors (infection, leak, malnutrition, steroids, cough, distension…): treating them is what lets the wound heal', 'Causes not recorded')] } };
  if (r.includes('leak') || isOneOf(a, f('infection'), 'systemic')) inv.push(L('CT abdomen and pelvis with contrast for a leak or collection, unless the patient is going straight to theatre', why('Possible leak or collection'), 'urgent'));
  if (r.includes('malnutrition') || (numOf(a, f('albumin')) ?? 99) < 30) lines.push(L('Dietitian review; energy- and protein-rich feeding, by tube or parenterally if the gut cannot be used', why('Malnutrition')));
  if (r.includes('cough')) lines.push(L('Treat the cough or vomiting (chest physiotherapy, antiemetics); splint the wound with a pillow when coughing', why('Raised abdominal pressure')));
  if (r.includes('distension')) lines.push(L('Ileus or distension: nasogastric decompression, correct potassium and magnesium, and look for obstruction', why('Raised abdominal pressure')));
  if (r.includes('steroids')) lines.push(L('Review the steroid or immunosuppressant dose with the prescribing team; vitamin A may counter the steroid effect on healing (specialist decision)', why('Steroids and healing')));
  if (r.includes('ascites')) lines.push(L('Control the ascites (medical team) to reduce pressure on the wound', why('Ascites')));
  return { problem: { investigations: inv, treatment: lines } };
};

/** IV antibiotics for spreading or deep infection or sepsis: ceftriaxone + metronidazole (gut organisms), after cultures. */
export function abdominalAntibiotics(ctx: PlanContext, i: ConditionInputs): PlanContribution | null {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const inf = a[f('infection')];
  const why2 = (t: string) => why(`${t}: gut organisms`);
  if (inf === 'local') return { general: [G('Antibiotic prophylaxis and infection', L('Local infection only: no systemic antibiotic — open the wound, drain, an antiseptic dressing (iodine or PHMB) and review in 48 hours', why('Local wound infection')))] };
  if (inf !== 'spreading' && inf !== 'systemic') return null;
  const urgent = inf === 'systemic' ? 'urgent' as const : undefined;
  const lines: RuleLine[] = [L('Blood cultures and a wound swab (or pus) before the first dose', why2('Spreading or deep infection'), urgent)];
  if (i.ageYears == null || i.ageYears < 16) {
    lines.push(L('Child or age not recorded: antibiotic and dose by weight from the BNF for Children, with the paediatric surgeons', why2(i.ageYears == null ? 'age not recorded' : `age ${i.ageYears}`), 'urgent'));
    return { general: [G('Antibiotic prophylaxis and infection', ...lines)] };
  }
  const allergy = effectiveAllergy(i);
  if (allergy == null) {
    lines.push(L('Ask about antibiotic allergy (and what happened) before an antibiotic is chosen', why2('allergy not asked'), 'urgent'));
    return { general: [G('Antibiotic prophylaxis and infection', ...lines)] };
  }
  const dur = '5–7 days, then review with the cultures and the source control';
  if (allergy === 'betalactam_severe') {
    if (i.pregnant) lines.push(L('Severe beta-lactam allergy in pregnancy: choose with microbiology now (no ciprofloxacin)', why2('Severe allergy, pregnant'), 'urgent'));
    else lines.push(RX(ciprofloxacin('IV', i.crcl, dur), why2('Severe beta-lactam allergy'), urgent));
  } else lines.push(RX(ceftriaxone(dur), why2('Deep or spreading surgical site infection'), urgent));
  lines.push(RX(metronidazole(dur), why2('Anaerobic cover'), urgent));
  lines.push(L('Antibiotics do not replace source control: drain collections and debride dead tissue', why2('Source control')));
  if (allergy === 'other') lines.push(L('Another antibiotic allergy is recorded: check each antibiotic above against the allergy list', 'Antibiotic allergy (other)', 'urgent'));
  return { general: [G('Antibiotic prophylaxis and infection', ...lines)] };
}

const support: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const b = breakdownOf(ctx.answers);
  if (!b || b === 'evisceration') return null;
  return { general: [G('Rehabilitation (physiotherapy / OT)',
    L('Abdominal binder when up and about; no lifting over 5 kg for 6–8 weeks after the wound heals; avoid straining (a stool softener if constipated)', why('Protecting the abdominal wall')),
  )] };
};

const herniaCheck: PlanRule = ctx => (ctx.phase === 'follow_up' && isOneOf(ctx.answers, f('fu_progress'), 'healed')
  ? { problem: { monitoring: [L('Check for an incisional hernia at 3–6 and 12 months (standing and coughing); repair, usually with mesh, once healed and fit', why('Hernia after dehiscence'))] } } : null);

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' ? { counselling: [
  P('Wound breakdown', 'Your operation wound has opened. We will clean it and dress it, and treat what made it open. It will heal from the bottom up over some weeks; a hernia (bulge) can follow and can be repaired later.', why('Patient information')),
] } : null);

// ── Must not miss ─────────────────────────────────────────────────────────

export const ABDOMINAL_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'fascial', diagnosis: 'Fascial dehiscence behind a "superficial" breakdown', ask: 'a gush of salmon-pink fluid, a gap felt in the fascia on gentle probing, or bowel loops seen or felt?',
    ifSuspected: 'Surgical team today; moist gauze and a binder; theatre or planned conservative care' },
  { id: 'leak', diagnosis: 'Anastomotic leak or intra-abdominal collection', ask: 'fever, fast pulse, ileus, abdominal pain or a rising CRP after day 3, or bowel contents in a drain or the wound?',
    ifSuspected: 'CT abdomen and pelvis with contrast; surgical team now; nil by mouth; IV antibiotics after cultures' },
  { id: 'fistula', diagnosis: 'Enteric (enterocutaneous) fistula', ask: 'bile-stained, feculent or cloudy fluid from the wound, or food or tablets seen in it?',
    ifSuspected: 'Measure the output; protect the skin; CT; surgical team and dietitian' },
  { id: 'nsti', diagnosis: 'Necrotising infection of the abdominal wall', ask: 'pain out of proportion, grey fascia, dishwater fluid, crepitus or redness spreading over hours?',
    ifSuspected: 'Theatre now for debridement; necrotising soft-tissue infection pathway (LRINEC); IV antibiotics' },
];

// ── Diagnoses ───────────────────────────────────────────────────────────────

export function abdominalDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const b = breakdownOf(a);
  const ch = ctx.phase === 'follow_up' ? 'D' : 'A';
  const out: ConditionDiagnosis[] = [];
  if (b === 'superficial') out.push({ problem: 'Abdominal wound breakdown', code: `T81.31X${ch}`, primary: true, why: 'Disruption of the external (skin) operation wound' });
  else if (b === 'fascial' || b === 'evisceration') out.push({ problem: 'Abdominal wound breakdown', code: `T81.321${ch}`, primary: true, why: 'Dehiscence of the abdominal wall fascia' });
  else out.push({ problem: 'Abdominal wound breakdown', primary: true, why: b === 'open_abdomen' ? 'a planned open abdomen is not a wound disruption: code the condition that needed it' : 'record how deep the breakdown is' });
  const inf = a[f('infection')];
  if (inf === 'local') out.push({ problem: 'Surgical site infection', code: `T81.41X${ch}`, why: 'Superficial incisional surgical site infection' });
  if (inf === 'spreading' || inf === 'systemic') out.push({ problem: 'Surgical site infection', code: hasAny(a, f('risk_factors'), 'leak') ? `T81.43X${ch}` : `T81.42X${ch}`, why: hasAny(a, f('risk_factors'), 'leak') ? 'Organ / space surgical site infection' : 'Deep incisional surgical site infection' });
  if (hasAny(a, f('risk_factors'), 'leak') || isOneOf(a, f('ct'), 'leak')) out.push({ problem: 'Anastomotic leak', code: `T81.320${ch}`, why: 'Disruption of a gastrointestinal anastomosis', goal: L('Surgical team: source control of the leak', why('Anastomotic leak'), 'urgent') });
  return out;
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Abdominal wound breakdown review',
  summary: 'Abdominal wound breakdown and burst abdomen: depth (superficial, fascial, evisceration, open abdomen), emergency care of exposed bowel, leak and fistula, causes, antibiotics only for spreading or deep infection, NPWT when safe, nutrition, binder and hernia follow-up.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Abdominal wound breakdown',
  basis: [
    'NICE NG125 Surgical site infections (2019, updated 2020); WHO global guidelines for the prevention of surgical site infection 2018',
    'WSES guidelines on the open abdomen 2018 (Coccolini et al.)',
    'Enterocutaneous fistula management: SNAP approach (ESCP / ASCRS)',
    'van Ramshorst GH et al. Risk model for abdominal wound dehiscence. World J Surg 2010',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [CORE, MORE],
    follow_up: [FU_CORE, MORE],
  },
  includeCore: { follow_up: ['wound_assessment'] },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['wound_assessment', 'nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('operation'), f('risk_factors')],
  scores: [],
  planRules: [
    ctx => ((ctx.phase === 'wound_review' || ctx.phase === 'follow_up') ? { problem: { goals: [L('Protect the bowel, control infection and its cause, heal the wound, and find and repair a hernia later', why('Goals of care'))] } } : null),
    byDepth, npwtAdvice, fistulaCare, causes, support, herniaCheck, counselling],
  emergencySurgery: ctx => (breakdownOf(ctx.answers) === 'evisceration' ? 'Burst abdomen — emergency closure today' : isOneOf(ctx.answers, f('necrosis'), 'fascia') ? 'Necrotising infection of the abdominal wall — emergency debridement' : null),
  therapeuticAntibiotics: ctx => (isOneOf(ctx.answers, f('infection'), 'spreading', 'systemic') ? 'Deep or spreading surgical site infection: therapeutic antibiotics' : null),
  followUp: {
    wound_review: [{ when: 'Daily while admitted; dressing or NPWT changes 2–3 times a week', purpose: 'Depth, infection, output and healing' }],
    follow_up: [
      { when: 'Daily', schedule: { kind: 'ward' }, purpose: 'Wound, fistula output and sepsis while admitted' },
      { when: '1 week after discharge, then every 1–2 weeks until healed', schedule: { kind: 'next', startDay: 7, everyDays: 14, from: 'discharge' }, purpose: 'Healing, infection and nutrition' },
      { when: '3–6 months', schedule: { kind: 'recall', dueDay: 120, from: 'discharge' }, purpose: 'Incisional hernia check' },
    ],
  },
  handoffs: [
    { label: 'NPWT', route: '/npwt', phases: ['wound_review', 'follow_up'], when: 'A clean superficial wound with the fascia intact' },
    { label: 'Wound care review', moduleId: 'wound_care_review', targetPhase: 'wound_review', phases: ['follow_up'], when: 'A slow-healing open wound after discharge' },
    { label: 'Soft tissue infection (LRINEC, NSTI pathway)', route: '/sti-protocol', phases: ['wound_review'], when: 'Grey fascia, crepitus or rapid spread' },
    { label: 'Nutrition', route: '/nutrition', phases: ['wound_review', 'follow_up'], when: 'Malnutrition or a fistula' },
  ],
};

export const abdominalWoundBreakdownReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Abdominal wound breakdown',
  phases: ['wound_review', 'follow_up'],
  diagnoses: abdominalDiagnoses,
  medicines: abdominalAntibiotics,
  largeOrDeepWound: ctx => breakdownOf(ctx.answers) !== 'superficial' || (numOf(ctx.answers, f('length_cm')) ?? 0) >= 10,
  heavyExudate: ctx => isOneOf(ctx.answers, f('fistula'), 'suspected', 'established') || breakdownOf(ctx.answers) === 'open_abdomen',
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin') || hasAny(ctx.answers, f('risk_factors'), 'diabetes'),
  hydrationOverride: ctx => (breakdownOf(ctx.answers) === 'evisceration'
    ? [L('Nil by mouth for theatre: IV maintenance fluid, adding measured losses (nasogastric, fistula, wound)', why('Evisceration'), 'urgent')] : null),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('operation'), f('post_op_day'), f('breakdown'), f('theatre_planned'), f('fistula'), f('infection'), f('necrosis'), f('risk_factors'), f('albumin'), f('care_setting'), f('antibiotic_allergy')],
    follow_up: [f('breakdown'), f('fistula'), f('infection'), f('fu_progress'), f('care_setting')],
  },
  mustNotMiss: { wound_review: ABDOMINAL_MUST_NOT_MISS, follow_up: ABDOMINAL_MUST_NOT_MISS.filter(m => m.id === 'leak' || m.id === 'fistula') },
  wholePatient: true,
});
