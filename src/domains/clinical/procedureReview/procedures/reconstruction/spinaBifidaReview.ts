/**
 * Open spina bifida (myelomeningocele) review — a condition review
 * (owner request 28 Dec 2026, stage 3 of the 12; owner-confirmed 29 Dec 2026). Opened from "Open with this
 * patient".
 *
 * Almost nothing existed in the app for this, so the content is new and
 * Owner-confirmed 29 Dec 2026: care of the unrepaired sac (prone, moist non-adherent
 * cover, latex-free, closure within 48–72 hours by neurosurgery), the level
 * and the legs, hydrocephalus and the shunt, Chiari II brainstem signs, the
 * bladder and bowel, skin cover of the closure (handoff to the local /
 * regional flap module), lifelong pressure-sore prevention (handoff to the
 * pressure sore review), the family, and folic acid before any future
 * pregnancy. Reused, not copied: the shared condition outputs (fluids by
 * Holliday–Segar, nutrition gate for children, VTE gate under 16) and the
 * review governance. A child's review: no adult defaults; antibiotic doses
 * from the BNF for Children only.
 */
import type { EncounterAnswers, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { chosen, hasAny, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis } from '../../condition/types';
import { infantDoseCaution } from '../../condition/paediatric';
import { withGovernance, type MustNotMiss } from '../../governance';

export const SPINA_BIFIDA_REVIEW_ID = 'spina_bifida_review';
const ID = SPINA_BIFIDA_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'Spina Bifida Association Guidelines for the Care of People with Spina Bifida (2018); NICE NG50 / AAP; MOMS trial; EAU/ESPU neurogenic bladder';
const why = (t: string) => `${t} (${BASIS})`;

const stageOf = (a: EncounterAnswers) => a[f('stage')];
const unrepaired = (a: EncounterAnswers) => stageOf(a) === 'unrepaired';

// ── Questions ───────────────────────────────────────────────────────────────

const CORE: EncounterSection = {
  id: f('core'),
  title: 'The sac, the legs and the head',
  intent: 'The short core: is the sac closed or leaking, the level, the legs, the head and the brainstem. Bladder, bowel, latex and the family follow; the rest is under "More detail".',
  fields: [
    { id: f('stage'), label: 'Where the child is', kind: 'select', important: true, options: [
      { value: 'unrepaired', label: 'Newborn, sac not yet closed' },
      { value: 'post_closure', label: 'After closure (in hospital or recently discharged)' },
      { value: 'long_term', label: 'Older child, long-term review' },
    ] },
    { id: f('hours_since_birth'), label: 'Hours since birth', kind: 'number', unit: 'hours', min: 0, max: 2000, showWhen: { field: f('stage'), equals: ['unrepaired'] },
      numericFlags: [{ op: '>', value: 72, level: 'red', reason: 'Over 72 hours with an open sac: infection risk rises — neurosurgery today.' }] },
    { id: f('sac'), label: 'The sac or closure', kind: 'select', important: true, options: [
      { value: 'intact', label: 'Sac intact, membrane covering' },
      { value: 'leaking', label: 'Leaking clear fluid (CSF)', flag: 'red', flagReason: 'CSF leak: infection risk — sterile cover, antibiotics, neurosurgery today.' },
      { value: 'ruptured', label: 'Ruptured, dirty or infected', flag: 'red', flagReason: 'Ruptured or infected sac: meningitis risk — antibiotics now, neurosurgery today.' },
      { value: 'closed_healing', label: 'Closed, healing' },
      { value: 'closed_problem', label: 'Closed, but gaping, leaking or infected', flag: 'red', flagReason: 'Wound breakdown or CSF leak after closure: neurosurgery today.' },
    ] },
    { id: f('level'), label: 'Level of the lesion', kind: 'select', important: true, options: [
      { value: 'cervical', label: 'Cervical' }, { value: 'thoracic', label: 'Thoracic' },
      { value: 'lumbar', label: 'Lumbar' }, { value: 'sacral', label: 'Sacral' }, { value: 'unknown', label: 'Not yet known' },
    ] },
    { id: f('legs'), label: 'Leg movement', kind: 'select', important: true, options: [
      { value: 'normal', label: 'Moves hips, knees and ankles' },
      { value: 'partial', label: 'Some movement (hips / knees only)' },
      { value: 'none', label: 'No movement' },
    ] },
    { id: f('ofc_cm'), label: 'Head circumference', kind: 'number', unit: 'cm', min: 20, max: 70, important: true, help: 'Plot on the chart every visit (daily in the newborn).' },
    { id: f('fontanelle'), label: 'Fontanelle and head', kind: 'select', important: true, options: [
      { value: 'soft', label: 'Soft, flat; head growing along a centile' },
      { value: 'full', label: 'Full, or head crossing centiles upwards', flag: 'amber', flagReason: 'Possible hydrocephalus: cranial ultrasound and neurosurgery.' },
      { value: 'bulging', label: 'Bulging, sunsetting eyes, splayed sutures or vomiting', flag: 'red', flagReason: 'Raised pressure in the head: neurosurgery now.' },
      { value: 'closed', label: 'Fontanelle closed (older child)' },
    ] },
    { id: f('shunt'), label: 'Hydrocephalus treatment', kind: 'select', important: true, options: [
      { value: 'none_needed', label: 'None needed so far' },
      { value: 'shunt', label: 'Shunt (VP) in place' },
      { value: 'etv', label: 'Endoscopic third ventriculostomy' },
      { value: 'awaiting', label: 'Hydrocephalus, treatment awaited', flag: 'amber', flagReason: 'Hydrocephalus awaiting treatment: daily head circumference; neurosurgery plan.' },
    ] },
    { id: f('chiari'), label: 'Brainstem signs (Chiari II) (tick all)', kind: 'multiselect', important: true, options: [
      { value: 'none', label: 'None' },
      { value: 'stridor', label: 'Stridor or weak cry', flag: 'red', flagReason: 'Chiari II brainstem compression: neurosurgery and airway team now.' },
      { value: 'apnoea', label: 'Pauses in breathing or blue spells', flag: 'red', flagReason: 'Apnoea: monitor, neurosurgery and airway team now.' },
      { value: 'swallow', label: 'Choking, poor swallow or aspiration', flag: 'red', flagReason: 'Swallowing difficulty from the brainstem: nil by mouth until assessed; neurosurgery.' },
    ] },
    { id: f('bladder'), label: 'Bladder', kind: 'select', important: true, options: [
      { value: 'cic', label: 'Clean intermittent catheterisation established' },
      { value: 'dribbling', label: 'Constant dribbling or retention', flag: 'amber', flagReason: 'Neurogenic bladder: renal and bladder ultrasound, urology, start catheterisation as advised.' },
      { value: 'uti', label: 'Urine infection now (fever, smelly urine)', flag: 'red', flagReason: 'Urine infection with a neurogenic bladder: urine culture and antibiotics now.' },
      { value: 'not_assessed', label: 'Not yet assessed', flag: 'amber', flagReason: 'Every child with open spina bifida needs a bladder assessment and renal ultrasound.' },
    ] },
    { id: f('latex'), label: 'Latex precautions', kind: 'select', important: true, options: [
      { value: 'in_place', label: 'Latex-free care in place and on the record' },
      { value: 'not_yet', label: 'Not yet in place', flag: 'red', flagReason: 'Latex allergy is common in spina bifida: latex-free from birth.' },
      { value: 'allergic', label: 'Known latex allergy', flag: 'red', flagReason: 'Latex allergy: latex-free everything; alert on the record.' },
    ] },
  ],
};

const MORE: EncounterSection = {
  id: f('more'), title: 'Sac size, skin cover, feet, bowel, family and tests', detail: true,
  fields: [
    { id: f('defect_cm'), label: 'Skin defect after closure (widest)', kind: 'number', unit: 'cm', min: 0, max: 20, help: 'Over about 5 cm, or a tight closure, usually needs a local flap.' },
    { id: f('feet_hips'), label: 'Feet and hips (tick all)', kind: 'multiselect', options: [{ value: 'none', label: 'Normal' }, { value: 'talipes', label: 'Club foot' }, { value: 'hips', label: 'Hip dislocation' }, { value: 'contractures', label: 'Joint contractures' }] },
    { id: f('bowel'), label: 'Bowel', kind: 'select', options: [{ value: 'ok', label: 'Regular, no soiling' }, { value: 'constipated', label: 'Constipated', flag: 'amber', flagReason: 'Neurogenic bowel: bowel programme.' }, { value: 'soiling', label: 'Soiling', flag: 'amber', flagReason: 'Neurogenic bowel: bowel programme (washouts as advised).' }, { value: 'too_young', label: 'Too young to judge' }] },
    { id: f('anal_wink'), label: 'Anal tone / wink', kind: 'select', options: [{ value: 'present', label: 'Present' }, { value: 'absent', label: 'Absent' }] },
    { id: f('tests'), label: 'Tests done (tick all)', kind: 'multiselect', options: [{ value: 'none', label: 'None yet' }, { value: 'cranial_us', label: 'Cranial ultrasound / MRI brain' }, { value: 'renal_us', label: 'Renal and bladder ultrasound' }, { value: 'mri_spine', label: 'MRI spine' }, { value: 'echo', label: 'Echocardiogram' }, { value: 'urodynamics', label: 'Urodynamics' }] },
    { id: f('prenatal'), label: 'Pregnancy history', kind: 'select', options: [{ value: 'diagnosed', label: 'Diagnosed before birth' }, { value: 'not_diagnosed', label: 'Not known before birth' }, { value: 'unknown', label: 'Unknown' }] },
    { id: f('folic'), label: 'Mother counselled about folic acid before any future pregnancy', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'Not yet' }] },
    { id: f('family_coping'), label: 'Family coping', kind: 'select', options: [{ value: 'ok', label: 'Coping' }, { value: 'concerns', label: 'Distress, stigma or money worries', flag: 'amber', flagReason: 'Family support: social worker, psychology, parent groups.' }] },
  ],
};

const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'Since the last review',
  intent: 'The wound, the head and shunt, new weakness (tethered cord), bladder and skin at every visit.',
  fields: [
    CORE.fields.find(x => x.id === f('stage'))!,
    CORE.fields.find(x => x.id === f('sac'))!,
    CORE.fields.find(x => x.id === f('ofc_cm'))!,
    CORE.fields.find(x => x.id === f('fontanelle'))!,
    CORE.fields.find(x => x.id === f('shunt'))!,
    { id: f('shunt_symptoms'), label: 'Shunt or pressure symptoms (tick all)', kind: 'multiselect', important: true, options: [
      { value: 'none', label: 'None' },
      { value: 'vomiting', label: 'Vomiting', flag: 'red', flagReason: 'Possible shunt failure: neurosurgery now.' },
      { value: 'drowsy', label: 'Drowsy, irritable or headache', flag: 'red', flagReason: 'Possible shunt failure: neurosurgery now.' },
      { value: 'fever_tract', label: 'Fever or redness along the shunt', flag: 'red', flagReason: 'Possible shunt infection: cultures, neurosurgery now.' },
    ] },
    { id: f('tether_signs'), label: 'New since the last visit (tick all)', kind: 'multiselect', important: true, options: [
      { value: 'none', label: 'Nothing new' },
      { value: 'weakness', label: 'Weaker legs or walking worse', flag: 'red', flagReason: 'Possible tethered cord or shunt failure: MRI spine and brain, neurosurgery.' },
      { value: 'back_pain', label: 'Back or leg pain', flag: 'amber', flagReason: 'Possible tethered cord: MRI spine.' },
      { value: 'bladder_worse', label: 'Bladder or bowel worse', flag: 'amber', flagReason: 'Change in bladder or bowel: urodynamics and MRI spine.' },
      { value: 'scoliosis', label: 'Curve of the spine getting worse', flag: 'amber', flagReason: 'Progressive scoliosis: orthopaedics; look for a tethered cord.' },
      { value: 'feet', label: 'Feet changing shape', flag: 'amber', flagReason: 'Changing feet: tethered cord screen and orthopaedics.' },
    ] },
    { id: f('skin'), label: 'Skin on numb areas', kind: 'select', important: true, options: [
      { value: 'intact', label: 'Intact' },
      { value: 'red', label: 'Red marks that do not fade', flag: 'amber', flagReason: 'Pressure damage starting on numb skin: offload, cushion, daily checks.' },
      { value: 'sore', label: 'Open sore or burn', flag: 'red', flagReason: 'Pressure sore or burn on numb skin: open the pressure sore review.' },
    ] },
    CORE.fields.find(x => x.id === f('bladder'))!,
    CORE.fields.find(x => x.id === f('latex'))!,
  ],
};

// ── Rules ───────────────────────────────────────────────────────────────────

const AT = (ph: PlanContext['phase']) => ph === 'wound_review' || ph === 'follow_up';

const sacCare: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const treat: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (unrepaired(a)) {
    treat.push(
      L('Nurse prone or on the side; cover the sac with sterile saline-soaked non-adherent dressing and a plastic film to keep it moist; no pressure on the sac; keep warm; shield it from stool (a drape below the sac)', why('Care of the open sac'), 'urgent'),
      L('Latex-free gloves and equipment from birth', why('Latex sensitisation'), 'urgent'),
    );
    const h = numOf(a, f('hours_since_birth'));
    refs.push(L(`Neurosurgery: closure within 48–72 hours of birth${h != null && h > 48 ? ` (${h} hours now — today)` : ''}; earlier if leaking`, why('Closure timing'), 'urgent'));
  }
  if (isOneOf(a, f('sac'), 'leaking', 'ruptured', 'closed_problem')) {
    refs.push(L('Neurosurgery today: leaking or open sac / wound (meningitis risk)', why('CSF leak or open wound'), 'urgent'));
  }
  const d = numOf(a, f('defect_cm'));
  if (!unrepaired(a) && d != null && d > 5) refs.push(L(`Skin defect ${d} cm: plan local flap cover with plastic surgery (open the local / regional flap review)`, why('Skin cover of the closure')));
  if (unrepaired(a) && d == null) treat.push(L('Measure the sac and skin defect: a defect over about 5 cm usually needs a local flap at closure (plastic surgery with neurosurgery)', why('Skin cover planning')));
  return treat.length || refs.length ? { problem: { treatment: treat, referrals: refs } } : null;
};

const head: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  const mon: RuleLine[] = [];
  if (isOneOf(a, f('fontanelle'), 'bulging') || hasAny(a, f('shunt_symptoms'), 'vomiting', 'drowsy')) {
    lines.push(L('Raised pressure in the head or possible shunt failure: neurosurgery now; urgent cranial imaging', why('Hydrocephalus / shunt failure'), 'urgent'));
  } else if (isOneOf(a, f('fontanelle'), 'full') || isOneOf(a, f('shunt'), 'awaiting')) {
    lines.push(L('Possible or untreated hydrocephalus: cranial ultrasound (or MRI) and neurosurgery plan (shunt or ventriculostomy)', why('Hydrocephalus')));
  }
  if (hasAny(a, f('shunt_symptoms'), 'fever_tract')) lines.push(L('Possible shunt infection: blood cultures, neurosurgery now (shunt tap by neurosurgery); antibiotics with the neurosurgical team, doses from the BNF for Children', why('Shunt infection'), 'urgent'));
  if (unrepaired(a) || ctx.phase === 'wound_review') mon.push(L('Head circumference daily while in hospital (plot it), fontanelle and sutures; cranial ultrasound before and after closure', why('Hydrocephalus develops after closure in most')));
  if (numOf(a, f('ofc_cm')) == null) mon.push(L('Measure and plot the head circumference', 'Head circumference not recorded'));
  const chiari = chosen(a, f('chiari')).filter(x => x !== 'none');
  if (chiari.length) lines.push(L('Chiari II brainstem signs: neurosurgery and airway team now (shunt function first, then decompression); monitor oxygen saturation; swallow assessment before feeds', why('Chiari II'), 'urgent'));
  return lines.length || mon.length ? { problem: { treatment: lines, monitoring: mon } } : null;
};

const bladderBowel: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const inv: RuleLine[] = [];
  const treat: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (!hasAny(a, f('tests'), 'renal_us')) inv.push(L('Renal and bladder ultrasound (baseline in the newborn period, then as urology advises)', why('Neurogenic bladder')));
  if (isOneOf(a, f('bladder'), 'dribbling', 'not_assessed')) {
    refs.push(L('Paediatric urology: bladder assessment (post-void residual, urodynamics); clean intermittent catheterisation taught to the parents when the bladder does not empty', why('Neurogenic bladder')));
  }
  if (isOneOf(a, f('bladder'), 'uti')) treat.push(L('Urine infection: catheter urine culture before antibiotics; antibiotic by weight from the BNF for Children; renal ultrasound', why('UTI with a neurogenic bladder'), 'urgent'));
  if (isOneOf(a, f('bowel'), 'constipated', 'soiling')) treat.push(L('Bowel programme: regular toileting, stool softener by weight (BNF for Children), washouts as the team advises', why('Neurogenic bowel')));
  return inv.length || treat.length || refs.length ? { problem: { investigations: inv, treatment: treat, referrals: refs } } : null;
};

const longTerm: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  const out: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (!isOneOf(a, f('latex'), 'in_place')) out.push(L('Latex-free care everywhere (theatre, ward, home); latex alert on the record', why('Latex allergy prevention'), 'urgent'));
  if (hasAny(a, f('tether_signs'), 'weakness', 'back_pain', 'bladder_worse', 'scoliosis', 'feet')) {
    refs.push(L('Possible tethered cord (or shunt failure): MRI spine and brain; neurosurgery', why('Tethered cord'), hasAny(a, f('tether_signs'), 'weakness') ? 'urgent' : undefined));
  }
  if (hasAny(a, f('feet_hips'), 'talipes', 'hips', 'contractures') || isOneOf(a, f('legs'), 'partial', 'none')) refs.push(L('Orthopaedics and physiotherapy: feet, hips, positioning, mobility aids', why('Legs and joints')));
  const pressureCare = G('Pressure care', L('Numb skin below the lesion: check the skin daily, turn regularly, pressure-relieving cushion and mattress, protect from hot water and heaters, well-fitting shoes', why('Lifelong pressure-sore and burn prevention')));
  if (isOneOf(a, f('skin'), 'sore')) refs.push(L('Pressure sore or burn on numb skin: open the pressure sore review', why('Pressure sore')));
  return { problem: { treatment: out, referrals: refs }, general: [pressureCare] };
};

const family: PlanRule = ctx => (ctx.phase === 'wound_review' ? {
  general: [
    G('Social and financial support', L('Social worker and spina bifida parent support; plan for catheters, shunt reviews and travel costs', why('Family support'))),
    G('Patient education', L('Teach the parents: sac or wound care, latex-free care, head and shunt warning signs, catheterisation when needed, daily skin checks', why('Parents are the carers'))),
  ],
  counselling: [
    P('Future pregnancies', 'The mother should take folic acid 5 mg daily from at least one month before any future pregnancy until 12 weeks of pregnancy (higher dose because a previous baby had spina bifida), and have an early scan.', why('Recurrence prevention (NICE PH11; WHO)')),
    P('What to expect', 'The level of the lesion guides walking, bladder and bowel; most children need a shunt; regular reviews continue through life with neurosurgery, urology, orthopaedics and the family doctor.', why('Parent information')),
  ],
} : null);

const sacAntibiotics: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  if (!isOneOf(a, f('sac'), 'leaking', 'ruptured', 'closed_problem') && !(unrepaired(a) && (numOf(a, f('hours_since_birth')) ?? 0) > 72)) return null;
  return { general: [G('Antibiotic prophylaxis and infection',
    L('IV antibiotics for a leaking, ruptured or late-closed sac: choose and dose with the neonatal and neurosurgical teams (meningitis cover, by weight and age from the BNF for Children); blood culture first', why('Meningitis risk'), 'urgent'),
  )] };
};

// ── Must not miss ───────────────────────────────────────────────────────────

export const SPINA_BIFIDA_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'meningitis', diagnosis: 'Meningitis or ventriculitis', ask: 'fever or low temperature, poor feeding, irritability, lethargy, a bulging fontanelle, or a leaking / dirty sac?',
    ifSuspected: 'Blood cultures; IV antibiotics now (neonatal / neurosurgical teams, BNF for Children doses); neurosurgery for CSF sampling' },
  { id: 'hydrocephalus', diagnosis: 'Hydrocephalus or shunt failure', ask: 'head growing across centiles, bulging fontanelle, sunsetting eyes, vomiting, drowsiness or headache?',
    ifSuspected: 'Neurosurgery now; urgent cranial ultrasound / CT / MRI' },
  { id: 'chiari', diagnosis: 'Chiari II brainstem compression', ask: 'stridor, weak cry, pauses in breathing, blue spells, choking or poor swallow?',
    ifSuspected: 'Neurosurgery and airway team now; oxygen saturation monitoring; nil by mouth until swallow assessed' },
  { id: 'tethered', diagnosis: 'Tethered spinal cord', ask: 'weaker legs, back or leg pain, worse bladder or bowel, changing feet or a worsening spinal curve?',
    ifSuspected: 'MRI spine; neurosurgery' },
  { id: 'renal', diagnosis: 'Kidney damage from the bladder (reflux, retention, infection)', ask: 'a renal and bladder ultrasound done; dribbling, retention or urine infections?',
    ifSuspected: 'Renal and bladder ultrasound; urology; catheterisation as advised' },
];

// ── Diagnoses (ICD-10-CM) ───────────────────────────────────────────────────

export function spinaBifidaCode(a: EncounterAnswers): string | null {
  const hydro = isOneOf(a, f('shunt'), 'shunt', 'etv', 'awaiting') || isOneOf(a, f('fontanelle'), 'full', 'bulging');
  const level = a[f('level')];
  const idx: Record<string, number> = { cervical: 0, thoracic: 1, lumbar: 2, sacral: 3 };
  if (typeof level !== 'string' || !(level in idx)) return hydro ? 'Q05.4' : 'Q05.9';
  return `Q05.${idx[level] + (hydro ? 0 : 5)}`;
}

export function spinaBifidaDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const out: ConditionDiagnosis[] = [{ problem: 'Open spina bifida (myelomeningocele)', code: spinaBifidaCode(a)!, primary: true, why: 'Spina bifida by level, with or without hydrocephalus' }];
  if (chosen(a, f('chiari')).some(x => x !== 'none')) {
    const hydro = isOneOf(a, f('shunt'), 'shunt', 'etv', 'awaiting');
    out.push({ problem: 'Chiari II malformation', code: hydro ? 'Q07.03' : 'Q07.01', why: 'Arnold-Chiari syndrome with spina bifida', goal: L('Protect the airway and swallow; neurosurgical plan', why('Chiari II'), 'urgent') });
  }
  if (isOneOf(a, f('bladder'), 'dribbling', 'cic', 'uti')) out.push({ problem: 'Neurogenic bladder', code: 'N31.9', why: 'Neuromuscular dysfunction of bladder', goal: L('Safe bladder emptying and kidney protection', why('Neurogenic bladder')) });
  if (isOneOf(a, f('bowel'), 'constipated', 'soiling')) out.push({ problem: 'Neurogenic bowel', code: 'K59.2', why: 'Neurogenic bowel', goal: L('A regular bowel programme', why('Neurogenic bowel')) });
  if (isOneOf(a, f('latex'), 'allergic')) out.push({ problem: 'Latex allergy', code: 'Z91.040', why: 'Latex allergy status', goal: L('Latex-free care everywhere', why('Latex allergy'), 'urgent') });
  return out;
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Open spina bifida review',
  summary: 'Open spina bifida (myelomeningocele): care of the open sac and closure timing, level and legs, hydrocephalus and shunt, Chiari II, bladder and bowel, latex, skin cover, pressure-sore prevention and the family.',
  group: 'reconstruction',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Open spina bifida',
  basis: [
    'Spina Bifida Association. Guidelines for the Care of People with Spina Bifida (2018)',
    'Adzick NS et al. MOMS trial, N Engl J Med 2011 (closure and hydrocephalus outcomes)',
    'EAU / ESPU guidelines on neurogenic bladder in children',
    'NICE PH11 / WHO: folic acid 5 mg before a pregnancy after an affected pregnancy',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  paediatric: true,
  sections: {
    wound_review: [CORE, MORE],
    follow_up: [FU_CORE, MORE],
  },
  includeCore: { follow_up: ['wound_assessment'] },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['wound_assessment', 'nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('level'), f('shunt'), f('latex'), f('bladder')],
  scores: [],
  planRules: [
    ctx => (AT(ctx.phase) ? { problem: { goals: [L('Close the sac safely and early, treat hydrocephalus, protect the kidneys, skin and brainstem, and support the family for life', why('Goals of care'))] } } : null),
    sacCare, sacAntibiotics, head, bladderBowel, longTerm, family, infantDoseCaution,
  ],
  emergencySurgery: ctx => (unrepaired(ctx.answers) && isOneOf(ctx.answers, f('sac'), 'leaking', 'ruptured') ? 'Leaking or ruptured myelomeningocele — closure today (neurosurgery)' : null),
  therapeuticAntibiotics: ctx => (isOneOf(ctx.answers, f('sac'), 'ruptured', 'closed_problem') || isOneOf(ctx.answers, f('bladder'), 'uti') ? 'Infected sac, wound or urine: therapeutic antibiotics' : null),
  followUp: {
    wound_review: [{ when: 'Daily until closure, then daily head and wound checks while admitted', purpose: 'Sac, head circumference, legs and bladder' }],
    follow_up: [
      { when: 'Daily', schedule: { kind: 'ward' }, purpose: 'Wound, CSF leak and head circumference while admitted' },
      { when: '2 weeks after discharge, then every 3 months in the first year', schedule: { kind: 'next', startDay: 14, everyDays: 90, from: 'discharge' }, purpose: 'Wound, head, shunt, bladder and growth' },
      { when: 'Yearly spina bifida clinic', schedule: { kind: 'recall', dueDay: 365, from: 'discharge' }, purpose: 'Tethered cord, spine, kidneys, skin, school and the family' },
    ],
  },
  handoffs: [
    { label: 'Local / regional flap (skin cover of the closure)', moduleId: 'local_regional_flap', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'A large defect or a tight closure' },
    { label: 'Pressure sore review', moduleId: 'pressure_sore_review', targetPhase: 'wound_review', phases: ['follow_up'], when: 'A pressure sore on numb skin' },
    { label: 'Growth charts', route: '/growth', phases: ['wound_review', 'follow_up'], when: 'Head circumference and weight' },
    { label: 'MDT', route: '/mdt', phases: ['wound_review', 'follow_up'], when: 'Neurosurgery, urology, orthopaedics and plastic surgery' },
  ],
};

export const spinaBifidaReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Open spina bifida',
  phases: ['wound_review', 'follow_up'],
  diagnoses: spinaBifidaDiagnoses,
  largeOrDeepWound: ctx => unrepaired(ctx.answers) || (numOf(ctx.answers, f('defect_cm')) ?? 0) > 5,
  heavyExudate: ctx => isOneOf(ctx.answers, f('sac'), 'leaking'),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('stage'), f('sac'), f('level'), f('legs'), f('ofc_cm'), f('fontanelle'), f('shunt'), f('chiari'), f('bladder'), f('latex'), f('care_setting')],
    follow_up: [f('sac'), f('ofc_cm'), f('fontanelle'), f('shunt_symptoms'), f('tether_signs'), f('skin'), f('bladder'), f('latex'), f('care_setting')],
  },
  mustNotMiss: { wound_review: SPINA_BIFIDA_MUST_NOT_MISS, follow_up: SPINA_BIFIDA_MUST_NOT_MISS },
  wholePatient: true,
});
