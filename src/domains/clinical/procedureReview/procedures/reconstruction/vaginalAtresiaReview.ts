/**
 * Vaginal atresia review, congenital and acquired — a condition review
 * (owner request 28 Dec 2026, stage 3 of the 12; owner-confirmed 29 Dec 2026). Opened from "Open
 * with this patient".
 *
 * Only patient handouts existed (patient-education genitalReconstruction
 * parts 2 and 3: MRKH, McIndoe, stenosis), so the content is new (owner-confirmed 29 Dec 2026)
 * throughout. Congenital: MRKH (vaginal and uterine agenesis), transverse
 * septum, distal atresia, cloacal anomaly, with imperforate hymen as the
 * simple differential. Acquired: adhesions after SJS / TEN, obstetric injury,
 * female genital mutilation, trauma or sexual violence, radiation, caustic
 * pessaries, scarring after surgery. Obstruction (haematocolpos) is urgent;
 * dilator therapy is first line for MRKH (ACOG 728; ESHRE / ESGE); surgery
 * (McIndoe with a skin graft — handoff to the skin graft module — and
 * others) when dilators fail; psychology for everyone; safeguarding where a
 * child or violence is involved. For female patients only: the sex is asked
 * for when it is not recorded.
 */
import type { EncounterAnswers, EncounterSection } from '../../../data/encounterModel';
import type { PlanContext, PlanRule, ProcedureModule, RuleLine } from '../../types';
import { hasAny, isOneOf, numOf } from '../../core/answers';
import { G, L, P } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import type { ConditionDiagnosis } from '../../condition/types';
import { withGovernance, type MustNotMiss } from '../../governance';

export const VAGINAL_ATRESIA_REVIEW_ID = 'vaginal_atresia_review';
const ID = VAGINAL_ATRESIA_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const BASIS = 'ACOG Committee Opinion 728 (MRKH, 2018); ESHRE/ESGE female genital anomalies 2016; WHO FGM guidelines 2016; Nigeria VAPP Act 2015';
const why = (t: string) => `${t} (${BASIS})`;

const congenital = (a: EncounterAnswers) => isOneOf(a, f('origin'), 'congenital');
const acquired = (a: EncounterAnswers) => isOneOf(a, f('origin'), 'acquired');
const obstructed = (a: EncounterAnswers) =>
  hasAny(a, f('symptoms'), 'cyclic_pain', 'mass', 'retention') || isOneOf(a, f('imaging'), 'haematocolpos') || isOneOf(a, f('membrane'), 'yes');

// ── Questions ───────────────────────────────────────────────────────────────

const CORE: EncounterSection = {
  id: f('core'),
  title: 'The vagina, the cause and the symptoms',
  intent: 'The short core: congenital or acquired and the cause, puberty, periods and obstruction, what the examination and the scan show, and what the patient wants. Kidneys, karyotype, safeguarding and the rest are under "More detail".',
  fields: [
    { id: f('origin'), label: 'Congenital or acquired', kind: 'select', important: true, options: [{ value: 'congenital', label: 'Congenital (born with it)' }, { value: 'acquired', label: 'Acquired (narrowed or closed later)' }, { value: 'unknown', label: 'Not yet known' }] },
    { id: f('congenital_kind'), label: 'Congenital type', kind: 'select', important: true, showWhen: { field: f('origin'), equals: ['congenital'] }, options: [
      { value: 'mrkh', label: 'MRKH — vagina and uterus absent, normal breasts and hair' },
      { value: 'transverse_septum', label: 'Transverse vaginal septum' },
      { value: 'distal_atresia', label: 'Distal (lower) vaginal atresia, uterus present' },
      { value: 'imperforate_hymen', label: 'Imperforate hymen (bulging membrane)' },
      { value: 'cloacal', label: 'Cloacal or complex anomaly', flag: 'amber', flagReason: 'Complex anomaly: specialist paediatric / adolescent gynaecology and colorectal team.' },
      { value: 'not_known', label: 'Not yet known' },
    ] },
    { id: f('acquired_cause'), label: 'Cause', kind: 'select', important: true, showWhen: { field: f('origin'), equals: ['acquired'] }, options: [
      { value: 'sjs', label: 'Adhesions after Stevens-Johnson syndrome / TEN' },
      { value: 'obstetric', label: 'Obstetric injury or fistula repair', flag: 'amber', flagReason: 'Look for a vesico- or rectovaginal fistula.' },
      { value: 'fgm', label: 'Female genital mutilation', flag: 'amber', flagReason: 'FGM: document the type; safeguard any girl at risk; deinfibulation and support.' },
      { value: 'trauma', label: 'Trauma or sexual violence', flag: 'red', flagReason: 'Sexual violence: safeguarding, forensic, STI and pregnancy care.' },
      { value: 'radiation', label: 'Radiation' },
      { value: 'caustic', label: 'Caustic or herbal pessaries' },
      { value: 'surgery', label: 'Scarring after surgery' },
      { value: 'other', label: 'Other (e.g. lichen sclerosus, infection)' },
    ] },
    { id: f('puberty'), label: 'Puberty', kind: 'select', important: true, options: [{ value: 'pre', label: 'Before puberty' }, { value: 'during', label: 'In puberty (breasts developing)' }, { value: 'adult', label: 'After puberty / adult' }] },
    { id: f('symptoms'), label: 'Symptoms (tick all)', kind: 'multiselect', important: true, options: [
      { value: 'none', label: 'None (found on examination)' },
      { value: 'amenorrhoea', label: 'No periods by 15 (or 3 years after breasts began)' },
      { value: 'cyclic_pain', label: 'Monthly lower tummy pain', flag: 'red', flagReason: 'Monthly pain with no bleeding: blood collecting behind a blockage — urgent scan.' },
      { value: 'mass', label: 'Lower tummy swelling', flag: 'red', flagReason: 'Pelvic mass: haematocolpos until proven otherwise.' },
      { value: 'retention', label: 'Cannot pass urine', flag: 'red', flagReason: 'Urinary retention from a distended vagina: catheter and urgent drainage surgery.' },
      { value: 'intercourse', label: 'Intercourse not possible or painful' },
      { value: 'discharge', label: 'Smelly discharge or infection' },
      { value: 'leak', label: 'Leaking urine or stool from the vagina', flag: 'amber', flagReason: 'Fistula: urogynaecology / colorectal.' },
    ] },
    { id: f('periods'), label: 'Periods', kind: 'select', options: [{ value: 'never', label: 'Never' }, { value: 'regular', label: 'Regular' }, { value: 'stopped', label: 'Stopped' }, { value: 'pre', label: 'Not yet expected' }] },
    { id: f('membrane'), label: 'Bulging bluish membrane at the opening', kind: 'select', important: true, options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes', flag: 'amber', flagReason: 'Imperforate hymen: a simple hymenotomy, not a vaginoplasty.' }, { value: 'not_examined', label: 'Not examined' }] },
    { id: f('length_cm'), label: 'Vaginal length (gentle probe, with consent and a chaperone)', kind: 'number', unit: 'cm', min: 0, max: 15 },
    { id: f('imaging'), label: 'Pelvic ultrasound / MRI', kind: 'select', important: true, options: [
      { value: 'not_done', label: 'Not done', flag: 'amber', flagReason: 'Pelvic ultrasound (MRI for the anatomy before surgery).' },
      { value: 'uterus_absent', label: 'Uterus absent, ovaries present' },
      { value: 'uterus_present', label: 'Uterus present, no collection' },
      { value: 'haematocolpos', label: 'Blood collected (haematocolpos / haematometra)', flag: 'red', flagReason: 'Obstruction: drainage by definitive surgery soon; no needle aspiration.' },
    ] },
    { id: f('goals'), label: 'What the patient wants (tick all)', kind: 'multiselect', options: [{ value: 'periods', label: 'Relief of pain / periods' }, { value: 'intercourse', label: 'Intercourse' }, { value: 'fertility', label: 'Children in future' }, { value: 'not_now', label: 'No treatment now' }, { value: 'not_asked', label: 'Not yet asked' }] },
  ],
};

const MORE: EncounterSection = {
  id: f('more'), title: 'Kidneys, karyotype, safeguarding and readiness', detail: true,
  fields: [
    { id: f('renal_us'), label: 'Renal ultrasound', kind: 'select', options: [{ value: 'normal', label: 'Normal' }, { value: 'anomaly', label: 'Anomaly (single / pelvic kidney)', flag: 'amber', flagReason: 'Renal anomaly: renal function and nephrology / urology.' }, { value: 'not_done', label: 'Not done' }] },
    { id: f('karyotype'), label: 'Karyotype', kind: 'select', showWhen: { field: f('origin'), equals: ['congenital'] }, options: [{ value: '46xx', label: '46,XX' }, { value: '46xy', label: '46,XY', flag: 'red', flagReason: '46,XY (e.g. androgen insensitivity): DSD team; the gonads need a plan.' }, { value: 'not_done', label: 'Not done' }] },
    { id: f('fgm_type'), label: 'FGM type (WHO)', kind: 'select', showWhen: { field: f('acquired_cause'), equals: ['fgm'] }, options: [{ value: '1', label: 'Type 1' }, { value: '2', label: 'Type 2' }, { value: '3', label: 'Type 3 (infibulation)' }, { value: '4', label: 'Type 4 (other harm)' }, { value: 'unknown', label: 'Unknown' }] },
    { id: f('safeguarding'), label: 'Safeguarding concern (a child, violence, FGM risk to a girl in the family)', kind: 'select', important: true, options: [{ value: 'none', label: 'None' }, { value: 'concern', label: 'Concern', flag: 'red', flagReason: 'Safeguarding lead today; follow the law and local procedure.' }, { value: 'not_asked', label: 'Not yet asked (ask privately)' }] },
    { id: f('previous'), label: 'Previous treatment', kind: 'select', options: [{ value: 'none', label: 'None' }, { value: 'dilators', label: 'Dilators' }, { value: 'surgery', label: 'Surgery' }, { value: 'both', label: 'Both' }] },
    { id: f('readiness'), label: 'Ready to start dilators or surgery (emotionally and practically)', kind: 'select', options: [{ value: 'ready', label: 'Ready' }, { value: 'not_yet', label: 'Not yet' }, { value: 'unsure', label: 'Unsure' }] },
    { id: f('psych'), label: 'Seen by psychology / counsellor', kind: 'select', options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'Not yet' }] },
  ],
};

const FU_CORE: EncounterSection = {
  id: f('fu_core'),
  title: 'Since the last review',
  fields: [
    CORE.fields.find(x => x.id === f('origin'))!,
    CORE.fields.find(x => x.id === f('acquired_cause'))!,
    { id: f('fu_treatment'), label: 'Current treatment', kind: 'select', important: true, options: [{ value: 'dilators', label: 'Dilator therapy' }, { value: 'post_surgery', label: 'After surgery (with a mould / dilators)' }, { value: 'watch', label: 'No treatment yet' }] },
    CORE.fields.find(x => x.id === f('length_cm'))!,
    { id: f('fu_progress'), label: 'Progress', kind: 'select', important: true, options: [
      { value: 'better', label: 'Longer / wider; comfortable' },
      { value: 'same', label: 'No change', flag: 'amber', flagReason: 'No progress: check technique, frequency and support; consider surgery.' },
      { value: 'restenosis', label: 'Narrowing again', flag: 'amber', flagReason: 'Restenosis: more frequent dilation; revision if it persists.' },
      { value: 'complication', label: 'Bleeding, pain, discharge or leaking urine / stool', flag: 'red', flagReason: 'Complication (infection, granulation, fistula): examine today.' },
    ] },
    { id: f('fu_adherence'), label: 'Dilator use', kind: 'select', options: [{ value: 'as_advised', label: 'As advised' }, { value: 'less', label: 'Less than advised', flag: 'amber', flagReason: 'Support adherence: privacy, pain relief, psychology.' }, { value: 'na', label: 'Not using dilators' }] },
    CORE.fields.find(x => x.id === f('symptoms'))!,
    MORE.fields.find(x => x.id === f('safeguarding'))!,
  ],
};

// ── Rules ───────────────────────────────────────────────────────────────────

const AT = (ph: PlanContext['phase']) => ph === 'wound_review' || ph === 'follow_up';

const sexCheck: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  if (ctx.patient.sex === 'female') return null;
  if (ctx.patient.sex === 'male') return { cautions: ['The record says male: this review is for female genital anatomy — correct the record, or for a difference of sex development use the DSD team.'] };
  return { problem: { goals: [L('Record the sex on the patient record (this review is for female anatomy)', 'Sex not recorded', 'urgent')] } };
};

const obstruction: PlanRule = ctx => {
  if (!AT(ctx.phase)) return null;
  const a = ctx.answers;
  if (!obstructed(a)) return null;
  const hymen = isOneOf(a, f('congenital_kind'), 'imperforate_hymen') || isOneOf(a, f('membrane'), 'yes');
  const treat: RuleLine[] = [
    hymen
      ? L('Imperforate hymen: hymenotomy (cruciate incision, edges sutured) in theatre soon; no needle aspiration', why('Imperforate hymen'), 'urgent')
      : L('Obstructed outflow (haematocolpos): definitive drainage surgery by an experienced surgeon soon (septum resection or pull-through); no needle aspiration (infection risk, pyocolpos); MRI first for the level and thickness', why('Obstruction'), 'urgent'),
    L('Pain relief; hormonal suppression of periods (e.g. continuous combined pill or a progestogen) can bridge to surgery', why('Obstruction: bridging')),
  ];
  if (hasAny(a, f('symptoms'), 'retention')) treat.unshift(L('Urinary retention: urethral catheter now', why('Retention'), 'urgent'));
  return { problem: { treatment: treat, investigations: isOneOf(a, f('imaging'), 'not_done') ? [L('Pelvic ultrasound today', why('Possible haematocolpos'), 'urgent')] : [] } };
};

const congenitalPlan: PlanRule = ctx => {
  if (!AT(ctx.phase) || !congenital(ctx.answers)) return null;
  const a = ctx.answers;
  const inv: RuleLine[] = [];
  const treat: RuleLine[] = [];
  const refs: RuleLine[] = [];
  if (!isOneOf(a, f('renal_us'), 'normal', 'anomaly')) inv.push(L('Renal ultrasound (kidney anomalies in about a third with MRKH or an obstructive anomaly)', why('Renal screen')));
  if (!isOneOf(a, f('karyotype'), '46xx', '46xy')) inv.push(L('Karyotype (46,XX expected; 46,XY means a difference of sex development)', why('Karyotype')));
  if (isOneOf(a, f('imaging'), 'not_done')) inv.push(L('Pelvic ultrasound, then MRI pelvis for the anatomy', why('Anatomy')));
  if (isOneOf(a, f('karyotype'), '46xy')) refs.push(L('Difference of sex development (DSD) team: diagnosis, gonad management and counselling', why('46,XY'), 'urgent'));
  if (isOneOf(a, f('congenital_kind'), 'mrkh')) {
    treat.push(
      L('MRKH: vaginal dilator therapy is first line (Frank method) once she is ready (usually mid-to-late teens): taught by a trained nurse, 2–3 times a day; success in most who persist', why('MRKH first line')),
      L('Surgery (e.g. McIndoe vaginoplasty with a skin graft, Vecchietti, or bowel vaginoplasty) only if dilators fail or are not possible, in a specialist centre, with dilators afterwards', why('MRKH surgery')),
    );
    refs.push(L('Fertility counselling: the ovaries work; genetic children are possible through IVF with a gestational carrier; uterus transplant where available', why('MRKH fertility')));
  }
  if (isOneOf(a, f('congenital_kind'), 'transverse_septum', 'distal_atresia') && !obstructed(a)) treat.push(L('Septum or lower atresia: MRI for level and thickness; planned resection by an experienced surgeon (timed before or at the first periods)', why('Transverse septum / distal atresia')));
  if (isOneOf(a, f('congenital_kind'), 'cloacal')) refs.push(L('Specialist paediatric / adolescent gynaecology, colorectal and urology team', why('Cloacal anomaly'), 'urgent'));
  return { problem: { investigations: inv, treatment: treat, referrals: refs } };
};

const acquiredPlan: PlanRule = ctx => {
  if (!AT(ctx.phase) || !acquired(ctx.answers)) return null;
  const a = ctx.answers;
  const treat: RuleLine[] = [];
  const refs: RuleLine[] = [];
  const c = a[f('acquired_cause')];
  if (c === 'sjs') treat.push(L('Adhesions after SJS / TEN: gentle dilators; adhesiolysis with a mould afterwards if dense; topical steroid to active mucosal inflammation as the team advises', why('SJS / TEN adhesions')));
  if (c === 'obstetric' || hasAny(a, f('symptoms'), 'leak')) refs.push(L('Urogynaecology / fistula surgeon: examination for a vesico- or rectovaginal fistula (dye test)', why('Possible fistula')));
  if (c === 'fgm') {
    treat.push(L('FGM: document the WHO type; offer deinfibulation for type 3 (before pregnancy or at need); treat complications; psychological support', why('FGM care')));
    refs.push(L('Ask privately about daughters or other girls at risk; FGM is illegal in Nigeria (VAPP Act 2015): follow the safeguarding procedure', why('FGM safeguarding')));
  }
  if (c === 'trauma') refs.push(L('Sexual violence: safeguarding lead and forensic examination with consent; STI tests, pregnancy test, HIV post-exposure prophylaxis and emergency contraception within the time windows (per protocol); police only with the patient\'s consent unless a child', why('Sexual violence'), 'urgent'));
  if (c === 'radiation' || c === 'caustic' || c === 'surgery' || c === 'other') treat.push(L('Stenosis: dilators first (with vaginal oestrogen if after menopause or after radiation, if no contraindication); surgical release with a graft or flap if dilators fail', why('Acquired stenosis')));
  return { problem: { treatment: treat, referrals: refs } };
};

const support: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review') return null;
  const a = ctx.answers;
  const refs: RuleLine[] = [];
  if (isOneOf(a, f('safeguarding'), 'concern')) refs.push(L('Safeguarding concern: safeguarding lead today; follow the law and local procedure', why('Safeguarding'), 'urgent'));
  if (isOneOf(a, f('safeguarding'), 'not_asked')) refs.push(L('Ask privately (without family present) about safety and violence', why('Safeguarding')));
  return {
    problem: { referrals: refs },
    general: [G('Psychology and wellbeing', L('Psychology or a trained counsellor for every patient (body image, relationships, fertility); peer support; involve the parents only as she wishes (age-appropriate)', why('Psychological support')))],
    counselling: [
      P('Consent and privacy', 'A chaperone for every examination; explain each step; a minor gives her own assent with a parent or guardian\'s consent; nothing is done before she is ready.', why('Consent')),
      P('What treatment can achieve', 'Most patients reach a comfortable vagina with dilators alone or after surgery; the plan depends on the cause and on what she wants.', why('Patient information')),
    ],
  };
};

const followUpPlan: PlanRule = ctx => {
  if (ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const lines: RuleLine[] = [];
  if (isOneOf(a, f('fu_progress'), 'same')) lines.push(L('No progress: check dilator technique, frequency and privacy at home; psychology; consider surgery if still no progress after months of good use', why('Dilator therapy')));
  if (isOneOf(a, f('fu_progress'), 'restenosis')) lines.push(L('Narrowing again: increase dilation; revision surgery if it persists', why('Restenosis')));
  if (isOneOf(a, f('fu_progress'), 'complication')) lines.push(L('Bleeding, pain, discharge or leakage: examine today (infection, granulation, fistula, graft problem)', why('Complication'), 'urgent'));
  const l = numOf(a, f('length_cm'));
  if (l != null) lines.push(L(`Vaginal length today ${l} cm: record each visit to see progress`, why('Progress')));
  return lines.length ? { problem: { monitoring: lines } } : null;
};

// ── Must not miss ───────────────────────────────────────────────────────────

export const VAGINAL_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'haematocolpos', diagnosis: 'Haematocolpos / haematometra (obstructed outflow)', ask: 'monthly lower tummy pain, a lower tummy swelling, back pain or trouble passing urine, with no periods?',
    ifSuspected: 'Pelvic ultrasound today; catheter if in retention; definitive drainage surgery soon (no needle aspiration)' },
  { id: 'hymen', diagnosis: 'Imperforate hymen mistaken for atresia', ask: 'a thin bulging bluish membrane at the opening, especially when she strains?',
    ifSuspected: 'Hymenotomy (simple); do not plan a vaginoplasty' },
  { id: 'renal', diagnosis: 'Kidney or urinary tract anomaly', ask: 'a renal ultrasound done (single or pelvic kidney is common with a congenital anomaly)?',
    ifSuspected: 'Renal ultrasound; renal function; urology or nephrology if abnormal' },
  { id: 'abuse', diagnosis: 'Sexual abuse, violence or FGM', ask: 'any history or signs of sexual violence, FGM in a child, or a story that does not fit the findings (asked privately)?',
    ifSuspected: 'Safeguarding lead today; forensic, STI, pregnancy and HIV prophylaxis care per protocol; follow the law' },
  { id: 'dsd', diagnosis: 'Difference of sex development (46,XY, e.g. androgen insensitivity)', ask: 'sparse pubic or underarm hair, groin lumps, or a karyotype not done?',
    ifSuspected: 'Karyotype; DSD team before any vaginal surgery' },
];

// ── Diagnoses (ICD-10-CM) ───────────────────────────────────────────────────

export function vaginalDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const a = ctx.answers;
  const out: ConditionDiagnosis[] = [];
  const k = a[f('congenital_kind')];
  const c = a[f('acquired_cause')];
  if (congenital(a)) {
    if (k === 'mrkh') {
      out.push({ problem: 'Vaginal atresia', code: 'Q52.0', primary: true, why: 'Congenital absence of vagina (MRKH)' });
      out.push({ problem: 'Absent uterus (MRKH)', code: 'Q51.0', why: 'Agenesis and aplasia of uterus', goal: L('Fertility counselling', why('MRKH')) });
    } else if (k === 'transverse_septum') out.push({ problem: 'Vaginal atresia', code: 'Q52.11', primary: true, why: 'Transverse vaginal septum' });
    else if (k === 'imperforate_hymen') out.push({ problem: 'Vaginal atresia', code: 'Q52.3', primary: true, why: 'Imperforate hymen' });
    else if (k === 'distal_atresia') out.push({ problem: 'Vaginal atresia', code: 'Q52.4', primary: true, why: 'Other congenital malformation of vagina (distal atresia)' });
    else if (k === 'cloacal') out.push({ problem: 'Vaginal atresia', code: 'Q43.7', primary: true, why: 'Persistent cloaca' });
    else out.push({ problem: 'Vaginal atresia', primary: true, why: 'record the congenital type' });
  } else if (acquired(a)) {
    out.push({ problem: 'Vaginal atresia', code: 'N89.5', primary: true, why: 'Stricture and atresia of vagina (acquired)' });
    if (c === 'fgm') {
      const t = a[f('fgm_type')];
      const code = t === '1' ? 'N90.811' : t === '2' ? 'N90.812' : t === '3' ? 'N90.813' : t === '4' ? 'N90.818' : 'N90.810';
      out.push({ problem: 'Female genital mutilation', code, why: 'Female genital mutilation status', goal: L('FGM care and safeguarding', why('FGM')) });
    }
  } else out.push({ problem: 'Vaginal atresia', primary: true, why: 'record whether it is congenital or acquired' });
  if (isOneOf(a, f('imaging'), 'haematocolpos')) out.push({ problem: 'Haematocolpos', code: 'N89.7', why: 'Hematocolpos', goal: L('Drain the obstruction by definitive surgery', why('Haematocolpos'), 'urgent') });
  return out;
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Vaginal atresia review',
  summary: 'Vaginal atresia, congenital (MRKH, septum, distal atresia, cloaca; imperforate hymen as the differential) and acquired (SJS adhesions, obstetric, FGM, violence, radiation, caustic): obstruction, kidneys, karyotype, dilators first, surgery, psychology and safeguarding.',
  group: 'reconstruction',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Vaginal atresia',
  basis: [
    'ACOG Committee Opinion 728: Müllerian agenesis (2018)',
    'ESHRE/ESGE classification of female genital tract congenital anomalies (2013) and good practice recommendations',
    'WHO guidelines on the management of health complications from FGM (2016); Nigeria Violence Against Persons (Prohibition) Act 2015',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [CORE, MORE],
    follow_up: [FU_CORE, { ...MORE, fields: MORE.fields.filter(x => x.id !== f('safeguarding')) }],
  },
  excludeCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'wound_dressing', 'healing_barriers'],
  },
  detailCore: {
    wound_review: ['patient_factors', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('origin'), f('congenital_kind'), f('acquired_cause'), f('karyotype'), f('renal_us'), f('fgm_type')],
  scores: [],
  planRules: [
    ctx => (AT(ctx.phase) ? { problem: { goals: [L('Relieve any obstruction, find associated kidney or sex-development conditions, and reach a comfortable vagina by the patient\'s own goals and timing, with support and safety', why('Goals of care'))] } } : null),
    sexCheck, obstruction, congenitalPlan, acquiredPlan, support, followUpPlan,
  ],
  followUp: {
    wound_review: [{ when: 'Within 2 weeks with the imaging, renal ultrasound and karyotype (sooner if obstructed)', purpose: 'Results and plan' }],
    follow_up: [{ when: 'Every 1–3 months during dilator therapy or after surgery', schedule: { kind: 'next', startDay: 30, everyDays: 60, from: 'operation' }, purpose: 'Length, comfort, adherence and wellbeing' }],
  },
  handoffs: [
    { label: 'Skin graft (McIndoe vaginoplasty)', moduleId: 'skin_graft', targetPhase: 'pre_op', phases: ['wound_review', 'follow_up'], when: 'Vaginoplasty with a split- or full-thickness graft' },
    { label: 'Stevens-Johnson syndrome / TEN review', moduleId: 'sjs_ten_review', targetPhase: 'follow_up', phases: ['wound_review'], when: 'Adhesions after SJS / TEN' },
    { label: 'MDT', route: '/mdt', phases: ['wound_review', 'follow_up'], when: 'Gynaecology, urology, psychology and DSD team' },
  ],
};

export const vaginalAtresiaReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Vaginal atresia',
  phases: ['wound_review', 'follow_up'],
  diagnoses: vaginalDiagnoses,
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('origin'), f('congenital_kind'), f('acquired_cause'), f('puberty'), f('symptoms'), f('membrane'), f('imaging'), f('safeguarding'), f('care_setting')],
    follow_up: [f('fu_treatment'), f('fu_progress'), f('symptoms'), f('safeguarding'), f('care_setting')],
  },
  mustNotMiss: { wound_review: VAGINAL_MUST_NOT_MISS, follow_up: VAGINAL_MUST_NOT_MISS.filter(m => m.id === 'haematocolpos' || m.id === 'abuse') },
  wholePatient: true,
});

