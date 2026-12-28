/**
 * Fournier's gangrene review — a condition review (DRAFT, owner request
 * 28 Dec 2026). Opened from "Open with this patient".
 *
 * Fournier's gangrene is a necrotising soft-tissue infection of the
 * perineum and genitalia, so the content is the necrotising soft-tissue
 * infection module's (limb_hand_burns/necrotisingSoftTissueInfection.ts,
 * NSTI_PARTS), reused through condition/adapt.ts — hard signs, LRINEC, the
 * hour-1 sepsis bundle, debridement and re-look, staged reconstruction —
 * with the site fixed to the perineum. Where the patient is in the pathway
 * (before theatre, between debridements, reconstruction) decides which part
 * runs. New here, and DRAFT: the Fournier's Gangrene Severity Index (Laor
 * 1995), the perineal extent and structures questions, the urology /
 * colorectal / gynaecology lines, the reconstruction line and the
 * must-not-miss list. The empirical IV antibiotics are the owner-confirmed
 * red-flag regimen of the cellulitis review (cellulitisAntibiotics.ts, #282)
 * and replace the NSTI module's generic "choose from the antibiogram" line.
 */
import type { EncounterAnswers, EncounterField, EncounterSection } from '../../../data/encounterModel';
import type { ComputedScore, PlanContext, PlanContribution, PlanRule, ProcedureModule, RuleLine, ScoreRule } from '../../types';
import { answered, chosen, hasAny, isOneOf, isYes, numOf, YES_NO } from '../../core/answers';
import { G, L, P, merge } from '../../ruleKit';
import { defineConditionModule } from '../../condition/define';
import { namespaceAdapter } from '../../condition/adapt';
import type { ConditionDiagnosis } from '../../condition/types';
import { withGovernance, type MustNotMiss } from '../../governance';
import { NSTI_PARTS } from '../limb_hand_burns/necrotisingSoftTissueInfection';
import { cellulitisAntibiotics } from './cellulitisAntibiotics';

export const FOURNIER_REVIEW_ID = 'fournier_gangrene_review';
const ID = FOURNIER_REVIEW_ID;
const f = (id: string) => `${ID}.${id}`;
const A = namespaceAdapter(NSTI_PARTS.ID, ID);
const BASIS = 'EAU Guidelines on urological infections (Fournier\'s gangrene) 2023; IDSA SSTI 2014; WSES/SIS-E 2018; Surviving Sepsis Campaign 2021';

// ── Where the patient is ────────────────────────────────────────────────────

export type FournierStage = 'before_theatre' | 'after_debridement' | 'reconstruction';
export const stageOf = (a: EncounterAnswers): FournierStage | null => {
  const v = a[f('stage')];
  return v === 'before_theatre' || v === 'after_debridement' || v === 'reconstruction' ? v : null;
};
const at = (...stages: FournierStage[]) => ({ field: f('stage'), equals: stages });

const STATUS: EncounterSection = {
  id: f('status'),
  title: 'Fournier\'s gangrene now',
  intent: 'Where the patient is in the pathway decides what the review asks and plans. Surgery is not delayed for any question here.',
  fields: [
    {
      id: f('stage'), label: 'Where the patient is', kind: 'select', important: true,
      options: [
        { value: 'before_theatre', label: 'Not yet operated (presenting now)', flag: 'red', flagReason: 'Fournier\'s gangrene: emergency debridement today, with resuscitation and IV antibiotics in parallel.' },
        { value: 'after_debridement', label: 'Between debridements (ward / ICU)' },
        { value: 'reconstruction', label: 'Necrosis cleared: wound care and reconstruction' },
      ],
    },
    {
      id: f('areas'), label: 'Areas involved (tick all)', kind: 'multiselect', important: true,
      options: [
        { value: 'scrotum', label: 'Scrotum' }, { value: 'penis', label: 'Penis' }, { value: 'vulva', label: 'Vulva / labia' },
        { value: 'perineum', label: 'Perineum' }, { value: 'perianal', label: 'Perianal' }, { value: 'buttock', label: 'Buttock' },
        { value: 'inguinal', label: 'Groin' }, { value: 'thigh', label: 'Thigh', flag: 'amber', flagReason: 'Spread to the thigh: wider debridement; plan the extent before theatre.' },
        { value: 'abdominal_wall', label: 'Abdominal wall / flank', flag: 'red', flagReason: 'Spread above the inguinal ligament: wider debridement; general surgery in theatre; higher mortality.' },
      ],
    },
    {
      id: f('origin'), label: 'Likely source', kind: 'select', important: true,
      options: [
        { value: 'anorectal', label: 'Anorectal (perianal abscess, fistula, rectal disease)' },
        { value: 'urogenital', label: 'Urogenital (urethral stricture, catheter, instrumentation)' },
        { value: 'skin', label: 'Skin (hidradenitis, boil, scrotal skin)' },
        { value: 'trauma_surgery', label: 'Trauma, injection or recent surgery' },
        { value: 'unknown', label: 'Not yet known' },
      ],
    },
    {
      id: f('structures'), label: 'Structures involved (examination or theatre)', kind: 'multiselect',
      options: [
        { value: 'none', label: 'None of these' },
        { value: 'urethra', label: 'Urethra', flag: 'amber', flagReason: 'Urethral involvement: suprapubic catheter, not urethral.' },
        { value: 'anal_sphincter', label: 'Anal sphincter', flag: 'amber', flagReason: 'Sphincter involvement: colorectal review for faecal diversion.' },
        { value: 'rectum', label: 'Rectum', flag: 'amber', flagReason: 'Rectal involvement: colorectal review; diversion likely.' },
        { value: 'testes', label: 'Testes (rarely involved: blood supply is separate)', flag: 'amber', flagReason: 'Testicular involvement is unusual: think of an intra-abdominal or retroperitoneal source.' },
      ],
    },
  ],
};

// ── Reused NSTI questions (renamed to this review's ids) ────────────────────

const nsti = (id: string): EncounterField => {
  const fld = NSTI_PARTS.DIAGNOSIS.fields.find(x => x.id === `${NSTI_PARTS.ID}.${id}`)
    ?? NSTI_PARTS.OPERATIVE.fields.find(x => x.id === `${NSTI_PARTS.ID}.${id}`)
    ?? NSTI_PARTS.RECON.fields.find(x => x.id === `${NSTI_PARTS.ID}.${id}`);
  if (!fld) throw new Error(`fournier: no NSTI field ${id}`);
  return A.field(fld);
};
const when = (fld: EncounterField, ...stages: FournierStage[]): EncounterField => ({ ...fld, showWhen: at(...stages) });

const DIAGNOSIS: EncounterSection = {
  id: f('diagnosis'),
  title: 'Diagnosis — hard signs first',
  intent: 'A clinical diagnosis. Hard signs mean theatre now, whatever the scores or the imaging.',
  fields: ['hard_signs', 'soft_signs', 'systemic', 'haemodynamics'].map(id => when(nsti(id), 'before_theatre')),
};

const num = (id: string, label: string, unit: string, min: number, max: number, help?: string): EncounterField =>
  ({ id: f(id), label, kind: 'number', unit, min, max, ...(help ? { help } : {}) });

const LABS: EncounterSection = {
  id: f('labs'),
  title: 'Observations and blood results (LRINEC, FGSI)',
  detail: true,
  intent: 'Each score shows what it is still missing; a blank is never taken as normal. Temperature and creatinine are asked under "For the treatment plan".',
  fields: [
    ...['crp', 'wbc', 'sodium', 'lactate', 'organ_dysfunction'].map(id => when(nsti(id), 'before_theatre', 'after_debridement')),
    when(num('heart_rate', 'Heart rate', '/min', 20, 250), 'before_theatre', 'after_debridement'),
    when(num('resp_rate', 'Respiratory rate', '/min', 4, 80), 'before_theatre', 'after_debridement'),
    when(num('potassium', 'Potassium', 'mmol/L', 1, 10), 'before_theatre', 'after_debridement'),
    when(num('haematocrit', 'Haematocrit (PCV)', '%', 5, 75), 'before_theatre', 'after_debridement'),
    when(num('bicarbonate', 'Bicarbonate (venous)', 'mmol/L', 3, 60), 'before_theatre', 'after_debridement'),
    ...['imaging', 'antibiogram', 'decision_time'].map(id => when(nsti(id), 'before_theatre')),
    when({ id: f('mrsa_risk'), label: 'MRSA risk (previous MRSA, recent admission, dialysis, injecting drug use)', kind: 'select', options: YES_NO }, 'before_theatre', 'after_debridement'),
  ],
};

const OPERATIVE: EncounterSection = {
  id: f('operative'),
  title: 'After debridement',
  fields: NSTI_PARTS.OPERATIVE.fields.map(x => when(A.field(x), 'after_debridement')),
};

const RECON: EncounterSection = {
  id: f('recon'),
  title: 'Wound and reconstruction',
  fields: NSTI_PARTS.RECON.fields.map(x => when(A.field(x), 'reconstruction')),
};

// ── FGSI (Laor 1995) — DRAFT ────────────────────────────────────────────────

type Band = [number, number][];
/** [lower bound, points], highest first; below the last bound scores `floor`. */
const band = (v: number, steps: Band, floor: number) => { for (const [lo, p] of steps) if (v >= lo) return p; return floor; };

export interface FgsiValues {
  temperature: number | null; heartRate: number | null; respRate: number | null; sodium: number | null; potassium: number | null;
  creatinineUmol: number | null; haematocrit: number | null; wbc: number | null; bicarbonate: number | null; aki: boolean;
}

/** Points per parameter (Laor E et al. J Urol 1995;154:89-92); null for a missing value. */
export function fgsiPoints(v: FgsiValues): Record<keyof Omit<FgsiValues, 'aki'>, number | null> {
  const m = (x: number | null, fn: (x: number) => number) => (x == null ? null : fn(x));
  return {
    temperature: m(v.temperature, x => band(x, [[41, 4], [39, 3], [38.5, 1], [36, 0], [34, 1], [32, 2], [30, 3]], 4)),
    heartRate: m(v.heartRate, x => band(x, [[180, 4], [140, 3], [110, 2], [70, 0], [55, 2], [40, 3]], 4)),
    respRate: m(v.respRate, x => band(x, [[50, 4], [35, 3], [25, 1], [12, 0], [10, 1], [6, 2]], 4)),
    sodium: m(v.sodium, x => band(x, [[180, 4], [160, 3], [155, 2], [150, 1], [130, 0], [120, 2], [111, 3]], 4)),
    potassium: m(v.potassium, x => band(x, [[7, 4], [6, 3], [5.5, 1], [3.5, 0], [3, 1], [2.5, 2]], 4)),
    // mg/dL; points doubled in acute kidney injury.
    creatinineUmol: m(v.creatinineUmol, x => band(x / 88.4, [[3.5, 4], [2, 3], [1.5, 2], [0.6, 0]], 2) * (v.aki ? 2 : 1)),
    haematocrit: m(v.haematocrit, x => band(x, [[60, 4], [50, 2], [46, 1], [30, 0], [20, 2]], 4)),
    wbc: m(v.wbc, x => band(x, [[40, 4], [20, 2], [15, 1], [3, 0], [1, 2]], 4)),
    bicarbonate: m(v.bicarbonate, x => band(x, [[52, 4], [41, 3], [32, 1], [22, 0], [18, 2], [15, 3]], 4)),
  };
}

const FGSI_LABELS: Record<keyof ReturnType<typeof fgsiPoints>, string> = {
  temperature: 'Temperature (For the treatment plan)', heartRate: 'Heart rate', respRate: 'Respiratory rate', sodium: 'Sodium',
  potassium: 'Potassium', creatinineUmol: 'Creatinine (For the treatment plan)', haematocrit: 'Haematocrit', wbc: 'White cell count', bicarbonate: 'Bicarbonate',
};

export const fgsiValues = (a: EncounterAnswers): FgsiValues => ({
  temperature: numOf(a, f('temperature')), heartRate: numOf(a, f('heart_rate')), respRate: numOf(a, f('resp_rate')),
  sodium: numOf(a, f('sodium')), potassium: numOf(a, f('potassium')), creatinineUmol: numOf(a, f('creatinine')),
  haematocrit: numOf(a, f('haematocrit')), wbc: numOf(a, f('wbc')), bicarbonate: numOf(a, f('bicarbonate')),
  aki: hasAny(a, f('organ_dysfunction'), 'aki'),
});

export const fgsiScore: ScoreRule = ({ phase, answers }): ComputedScore | null => {
  if (phase !== 'wound_review' && phase !== 'follow_up') return null;
  const s = stageOf(answers);
  if (s !== 'before_theatre' && s !== 'after_debridement') return null;
  const pts = fgsiPoints(fgsiValues(answers));
  const keys = Object.keys(pts) as (keyof typeof pts)[];
  const missing = keys.filter(k => pts[k] == null).map(k => FGSI_LABELS[k]);
  const source = 'Laor E, Palmer LS, Tolia BM, et al. Outcome prediction in patients with Fournier\'s gangrene. J Urol 1995;154:89-92 (DRAFT, not yet owner-confirmed)';
  const base = { id: f('fgsi'), name: 'Fournier\'s Gangrene Severity Index', abbreviation: 'FGSI', max: 36, source };
  if (missing.length === keys.length) return null;
  if (missing.length) return { ...base, total: null, band: null, incomplete: missing };
  const total = keys.reduce((t, k) => t + (pts[k] ?? 0), 0);
  const high = total > 9;
  return {
    ...base, total, incomplete: [],
    band: {
      label: high ? `FGSI ${total} (above 9): high risk of death` : `FGSI ${total} (9 or less)`,
      level: high ? 'very_high' : total >= 5 ? 'moderate' : 'low',
      interpretation: high
        ? 'Above 9 predicted about 75% mortality in the original series (Laor 1995); a guide to the level of care and counselling, never to whether to operate.'
        : '9 or less predicted about 78% survival in the original series (Laor 1995); it does not lessen the urgency of debridement.',
    },
    ...(high ? { flag: { level: 'red' as const, reason: `FGSI ${total} (above 9): critical care and a senior surgeon (Laor 1995).` } } : {}),
  };
};

/** LRINEC from the NSTI module, before theatre. */
const lrinecScore: ScoreRule = input => (stageOf(input.answers) === 'before_theatre' && (input.phase === 'wound_review' || input.phase === 'follow_up')
  ? A.score(NSTI_PARTS.lrinecScore)({ ...input, phase: 'pre_op' }) : null);

// ── Rules ───────────────────────────────────────────────────────────────────

/** The NSTI rule at the stage it was written for, with the site fixed to the perineum. */
const atStage = (r: PlanRule, stage: FournierStage, as: PlanContext['phase']): PlanRule => {
  const adapted = A.rule(r);
  return ctx => ((ctx.phase === 'wound_review' || ctx.phase === 'follow_up') && stageOf(ctx.answers) === stage
    ? adapted({ ...ctx, phase: as, answers: { ...ctx.answers, [f('site')]: 'perineum' } }) : null);
};

/** Drop the NSTI module's generic antibiotic line: the owner-confirmed regimen below replaces it. */
const GENERIC_ABX = /^Empirical IV antibiotics within 1 hour/;
const withoutGenericAntibiotics = (r: PlanRule): PlanRule => ctx => {
  const out = r(ctx);
  if (!out?.problems) return out;
  return { ...out, problems: out.problems.map(p => ({ ...p, lines: { ...p.lines, ...(p.lines.treatment ? { treatment: p.lines.treatment.filter(l => !GENERIC_ABX.test(l.text)) } : {}) } })) };
};

const KNOWN_ORGANISM = ['type1', 'type2', 'clostridial', 'vibrio_other'];

/** Empirical IV antibiotics (cellulitisAntibiotics, necrotising) until the cultures and the surgeon narrow them. */
export const fournierAntibiotics = (ctx: PlanContext, i: Parameters<typeof cellulitisAntibiotics>[0]): PlanContribution | null => {
  const a = ctx.answers;
  const s = stageOf(a);
  if (s !== 'before_theatre' && !(s === 'after_debridement' && !isOneOf(a, f('organism_type'), ...KNOWN_ORGANISM))) return null;
  const out = cellulitisAntibiotics(i, {
    type: null, eron: 'IV', drained: false, facial: false, orbital: false, bite: false, necrotising: true, systemic: true,
    highRiskHost: false, immunosuppressed: false, mrsaRisk: isYes(a, f('mrsa_risk')), unanswered: [],
  }, 'Fournier\'s gangrene');
  const extra = answered(a, f('mrsa_risk')) ? null
    : { general: [G('Antibiotic prophylaxis and infection', L('Answer the MRSA risk question: vancomycin is added when there is a risk', 'MRSA risk not recorded', 'urgent'))] };
  return merge(out, extra);
};

const care: PlanRule = ctx => {
  if (ctx.phase !== 'wound_review' && ctx.phase !== 'follow_up') return null;
  const a = ctx.answers;
  const s = stageOf(a);
  const sex = ctx.patient.sex;
  const extent = chosen(a, f('areas'));
  const struct = chosen(a, f('structures'));
  const why = (t: string) => `${t} (${BASIS}; DRAFT)`;
  if (!s) return { problem: { treatment: [L('Record where the patient is in the pathway (before theatre, between debridements, or reconstruction): the plan depends on it', 'Stage not recorded', 'urgent')] } };
  const anorectal = isOneOf(a, f('origin'), 'anorectal') || struct.includes('anal_sphincter') || struct.includes('rectum');
  const lines: RuleLine[] = [];
  const refs: RuleLine[] = [];
  const inv: RuleLine[] = [];
  if (s === 'before_theatre' || s === 'after_debridement') {
    if (sex !== 'female') {
      refs.push(L(`Urology review ${s === 'before_theatre' ? 'today, in theatre if possible' : 'at the next debridement'}: urethra, catheter route${struct.includes('urethra') ? ' (suprapubic — the urethra is involved)' : ''}; keep viable testes`, why('Perineal necrotising infection'), 'urgent'));
    }
    if (sex !== 'male' && (extent.includes('vulva') || sex == null)) {
      refs.push(L('Gynaecology review if the vulva or vagina is involved', why('Female perineal necrotising infection'), s === 'before_theatre' ? 'urgent' : undefined));
    }
    if (anorectal) {
      refs.push(L('Colorectal surgery review: the anorectal source, the sphincter, and faecal diversion (defunctioning colostomy or a faecal management system) to keep the wound clean', why('Anorectal source or sphincter involved'), 'urgent'));
    }
    if (extent.includes('abdominal_wall')) {
      lines.push(L('Spread above the inguinal ligament: CT abdomen and pelvis only if it does not delay theatre; general surgery in theatre for the abdominal wall', why('Abdominal wall involvement'), 'urgent'));
    }
    if (struct.includes('testes')) {
      inv.push(L('Testicular involvement is unusual: look for an intra-abdominal or retroperitoneal source (CT abdomen and pelvis)', why('Testes involved')));
    }
  }
  if (s === 'after_debridement') {
    lines.push(L('Exposed testes: keep moist (saline-soaked or non-adherent dressings) or place in a temporary thigh pouch until reconstruction; NPWT over the perineum once no necrosis remains, with diversion or a faecal management system if the seal is soiled', why('Open perineal wound')));
  }
  if (s === 'reconstruction') {
    lines.push(L('Staged reconstruction once the bed is clean: secondary healing or delayed closure for small defects; split-skin graft for the penile shaft and perineum; scrotal advancement, thigh pouch or medial thigh flap for exposed testes', why('Reconstruction after Fournier\'s gangrene')));
    refs.push(L('Ask about erections, passing urine and continence; urology or colorectal follow-up for problems', why('Sexual, urinary and bowel function after Fournier\'s')));
  }
  if (!isOneOf(a, 'core.diabetes', 'diet', 'oral', 'insulin', 'none')) inv.push(L('HbA1c and glucose: diabetes is the commonest predisposition', why('Diabetes not recorded')));
  if (!chosen(a, 'core.immune').length) inv.push(L('Offer an HIV test (with consent) and review other immunosuppression', why('Immune status not recorded')));
  const fgsi = ctx.scores[f('fgsi')];
  if (fgsi?.total != null && fgsi.total > 9) refs.push(L('Critical care review now', `FGSI ${fgsi.total} (above 9; Laor 1995; DRAFT)`, 'urgent'));
  return { problem: { treatment: lines, referrals: refs, investigations: inv } };
};

const counselling: PlanRule = ctx => (ctx.phase === 'wound_review' && stageOf(ctx.answers) === 'before_theatre' ? { counselling: [
  P('Fournier\'s gangrene', 'This is a fast-spreading infection of the skin around the private parts. It needs an operation today to remove dead tissue, usually more than one, and a drip of strong antibiotics. A catheter, and sometimes a temporary bag for the bowel, keep the wound clean. The wound is closed or grafted later.', `${BASIS} (DRAFT)`),
] } : null);

const goalsLine: PlanRule = A.rule(NSTI_PARTS.rules.goals);

// ── Must not miss (DRAFT) ───────────────────────────────────────────────────

export const FOURNIER_MUST_NOT_MISS: MustNotMiss[] = [
  { id: 'torsion', diagnosis: 'Testicular torsion or epididymo-orchitis', ask: 'sudden testicular pain, a high-riding or tender testis, with no skin necrosis, crepitus or spreading cellulitis?',
    ifSuspected: 'Urology now: scrotal exploration for torsion (a Doppler scan must not delay it)' },
  { id: 'abscess', diagnosis: 'Simple perianal or scrotal abscess (not necrotising)', ask: 'a localised fluctuant swelling with no spreading induration, necrosis, crepitus or systemic toxicity?',
    ifSuspected: 'Drain in theatre and explore the tissue planes at the same time; any grey fascia or dishwater fluid is Fournier\'s' },
  { id: 'spread', diagnosis: 'Spread to the abdominal wall, thigh or retroperitoneum', ask: 'induration or crepitus above the groin crease, in the flank or thigh, or gas tracking on imaging?',
    ifSuspected: 'Wider debridement; CT abdomen and pelvis if it does not delay theatre; general surgery in theatre' },
  { id: 'source', diagnosis: 'A colorectal or urethral source (perforated rectal cancer, anal fistula, urethral stricture or injury)', ask: 'rectal bleeding or a change in bowel habit, a urethral stricture, a catheter or recent instrumentation?',
    ifSuspected: 'Examination under anaesthesia with proctoscopy / sigmoidoscopy; urethrogram or cystoscopy when stable; colorectal and urology review' },
];

// ── Diagnoses ───────────────────────────────────────────────────────────────

export function fournierDiagnoses(ctx: PlanContext): ConditionDiagnosis[] {
  const sex = ctx.patient.sex;
  if (sex === 'male') return [{ problem: 'Fournier\'s gangrene', code: 'N49.3', primary: true, why: 'Necrotising infection of the male perineum / genitalia' }];
  if (sex === 'female') return [{ problem: 'Fournier\'s gangrene', code: 'N76.82', primary: true, why: 'Necrotising infection of the vulva / perineum' }];
  return [{ problem: 'Fournier\'s gangrene', primary: true, why: 'record the sex (the code differs for men and women)' }];
}

// ── The module ──────────────────────────────────────────────────────────────

const base: ProcedureModule = {
  id: ID,
  name: 'Fournier\'s gangrene review',
  summary: 'Fournier\'s gangrene: hard signs, LRINEC and FGSI, emergency debridement and re-look, empirical IV antibiotics, catheter and faecal diversion, urology and colorectal input, NPWT and staged reconstruction.',
  group: 'wound',
  phases: ['wound_review', 'follow_up'],
  problemLabel: 'Fournier\'s gangrene',
  basis: [
    'EAU Guidelines on urological infections (Fournier\'s gangrene) 2023',
    'IDSA Practice guidelines for skin and soft tissue infections (Stevens DL et al. Clin Infect Dis 2014); WSES/SIS-E 2018',
    'Surviving Sepsis Campaign: international guidelines 2021',
    'Laor E et al. Fournier\'s Gangrene Severity Index. J Urol 1995',
    'ICD-10-CM (CDC / NCHS) diagnosis codes',
  ],
  catalog: { educationId: null, educationNote: 'Counselling points and the condition handout are in this review.' },
  sections: {
    wound_review: [STATUS, DIAGNOSIS, LABS, OPERATIVE, RECON],
    follow_up: [STATUS, LABS, OPERATIVE, RECON],
  },
  includeCore: { wound_review: ['tetanus'] },
  detailCore: {
    wound_review: ['wound_assessment', 'wound_infection', 'patient_factors', 'healing_barriers', 'nutrition', 'pressure', 'pain', 'psychology', 'social', 'wound_dressing', 'vte'],
    follow_up: ['nutrition', 'pain', 'psychology', 'vte'],
  },
  carryForward: [f('areas'), f('origin'), f('structures'), f('mrsa_risk')],
  avoidNsaids: () => 'Necrotising infection: NSAIDs may mask its progression, and acute kidney injury is common (IDSA 2014)',
  scores: [lrinecScore, fgsiScore],
  planRules: [
    goalsLine,
    withoutGenericAntibiotics(atStage(NSTI_PARTS.rules.emergency, 'before_theatre', 'pre_op')),
    atStage(NSTI_PARTS.rules.postOp, 'after_debridement', 'post_op'),
    atStage(NSTI_PARTS.rules.followUpRule, 'reconstruction', 'follow_up'),
    care,
    counselling,
  ],
  emergencySurgery: ctx => (stageOf(ctx.answers) === 'before_theatre' ? 'Fournier\'s gangrene — immediate-category emergency debridement' : null),
  therapeuticAntibiotics: ctx => (stageOf(ctx.answers) === 'reconstruction' ? null : 'Fournier\'s gangrene: therapeutic IV antibiotics (IDSA 2014)'),
  followUp: {
    wound_review: [{ when: '24–36 hours after each debridement', purpose: 'Re-look in theatre until no necrosis' }],
    follow_up: [
      { when: 'Daily', schedule: { kind: 'ward' }, purpose: 'Sepsis trend, cultures and the wound bed while admitted' },
      { when: '1–2 weeks after discharge', schedule: { kind: 'once', startDay: 7, from: 'discharge' }, purpose: 'Wound, reconstruction and function' },
    ],
  },
  handoffs: [
    { label: 'NPWT', route: '/npwt', phases: ['wound_review', 'follow_up'], when: 'Once no necrosis remains' },
    { label: 'Skin Graft Monitor', route: '/skin-graft', phases: ['follow_up'], when: 'Grafting the clean bed' },
    { label: 'Blood transfusion', route: '/blood-transfusion', phases: ['wound_review'], when: 'Cross-match for debridement' },
    { label: 'Soft tissue infection (LRINEC, NSTI pathway)', route: '/sti-protocol', when: 'Full NSTI pathway and serial scores' },
  ],
};

export const fournierGangreneReview: ProcedureModule = withGovernance(defineConditionModule(base, {
  chipLabel: 'Fournier\'s gangrene',
  phases: ['wound_review', 'follow_up'],
  diagnoses: fournierDiagnoses,
  medicines: fournierAntibiotics,
  largeOrDeepWound: ctx => stageOf(ctx.answers) !== 'reconstruction' || !isOneOf(ctx.answers, f('wound_stage'), 'healed'),
  heavyExudate: ctx => stageOf(ctx.answers) === 'after_debridement',
  diabetes: ctx => isOneOf(ctx.answers, 'core.diabetes', 'diet', 'oral', 'insulin'),
}), {
  phases: ['wound_review', 'follow_up'],
  mustReview: {
    wound_review: [f('stage'), f('areas'), f('origin'), f('hard_signs'), f('haemodynamics'), f('wbc'), f('sodium'), f('creatinine'), f('temperature'),
      f('debridement_no'), f('completeness'), f('relook_booked'), f('wound_stage'), f('care_setting'), f('antibiotic_allergy')],
    follow_up: [f('stage'), f('debridement_no'), f('completeness'), f('trend'), f('relook_booked'), f('wound_stage'), f('care_setting'), f('antibiotic_allergy')],
  },
  mustNotMiss: { wound_review: FOURNIER_MUST_NOT_MISS, follow_up: FOURNIER_MUST_NOT_MISS.filter(m => m.id === 'spread' || m.id === 'source') },
  wholePatient: true,
  tetanus: true,
});
