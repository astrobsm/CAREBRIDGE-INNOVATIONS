/**
 * The live plan panel's sections, from the plan the review builds on every
 * answer (buildReviewPlan → ScribePlan). Pure, so it is tested, and the same
 * for every condition review: the panel shows the plan that will go to the
 * consultant, sorted under the owner's headings — never a second plan.
 */
import type { PlanLine } from '../../scribe/scribePlan';
import type { ReviewPlanOutput } from '../types';

export interface LiveLine {
  text: string;
  why?: string;
  urgent: boolean;
  /** A suggested prescription (opens filled in when prescribed after approval). */
  rx: boolean;
}

export interface LiveSection {
  id: 'diagnosis' | 'investigations' | 'medicines' | 'wound' | 'meals' | 'hydration' | 'vte' | 'referrals' | 'monitoring' | 'counselling' | 'other';
  title: string;
  lines: LiveLine[];
}

export const LIVE_SECTION_TITLES: Record<LiveSection['id'], string> = {
  diagnosis: 'Diagnosis (ICD-10)',
  investigations: 'Investigations',
  medicines: 'Medicines',
  wound: 'Wound care, offloading and procedures',
  meals: 'Nutrition and 7-day meal plan',
  hydration: 'Hydration',
  vte: 'DVT prophylaxis',
  referrals: 'Referrals',
  monitoring: 'Monitoring and follow-up',
  counselling: 'Patient counselling',
  other: 'Other conditions and support',
};

const HEADING_TO_SECTION: Record<string, LiveSection['id']> = {
  'VTE prophylaxis': 'vte',
  'Antibiotic prophylaxis and infection': 'medicines',
  Analgesia: 'medicines',
  'Wound care and dressings': 'wound',
  'Pressure care': 'wound',
  'Rehabilitation (physiotherapy / OT)': 'wound',
  'Optimisation before surgery': 'wound',
  'Anaesthesia and theatre': 'wound',
  Nutrition: 'meals',
  Hydration: 'hydration',
  'Patient education': 'counselling',
  'Red flags — return immediately if': 'counselling',
};

const live = (l: PlanLine): LiveLine => ({ text: l.text, why: l.why, urgent: l.priority === 'urgent', rx: !!l.rx });

export function liveSections(out: ReviewPlanOutput): LiveSection[] {
  const s: Record<LiveSection['id'], LiveLine[]> = {
    diagnosis: [], investigations: [], medicines: [], wound: [], meals: [], hydration: [], vte: [], referrals: [], monitoring: [], counselling: [], other: [],
  };
  const plan = out.plan;
  // Any prescription line, wherever a rule put it, is listed under Medicines.
  const put = (fallback: LiveSection['id'], l: PlanLine) => s[l.rx ? 'medicines' : fallback].push(live(l));
  for (const p of plan.problems) {
    s.diagnosis.push({ text: p.code ? `${p.problem} — ${p.code}` : `${p.problem} — not coded yet`, urgent: false, rx: false });
    // What a missing code needs (condition/define.ts conditionDiagnoses).
    for (const l of p.goals) if ((l.why ?? '').includes('ICD-10-CM')) s.diagnosis.push(live(l));
    for (const l of p.investigations) put('investigations', l);
    for (const l of p.treatment) put(/^(oral |iv )?(broad-spectrum )?antibiotic|antibiotics? (per|active)/i.test(l.text) ? 'medicines' : 'wound', l);
    for (const l of p.referrals) put('referrals', l);
    for (const l of p.monitoring) put('monitoring', l);
  }
  for (const g of plan.general) for (const l of g.items) put(HEADING_TO_SECTION[g.heading] ?? 'other', l);
  for (const c of plan.comorbidities) for (const l of c.actions) put('other', { ...l, text: `${c.condition}: ${l.text}` });
  for (const f of out.followUp) s.monitoring.push({ text: `${f.when}: ${f.purpose}`, urgent: false, rx: false });
  for (const c of out.counselling) s.counselling.push({ text: `${c.topic}: ${c.text}`, why: c.why, urgent: false, rx: false });
  return (Object.keys(LIVE_SECTION_TITLES) as LiveSection['id'][]).map(id => ({ id, title: LIVE_SECTION_TITLES[id], lines: s[id] }));
}

/** How many lines the panel holds (for the phone bar). */
export const liveCount = (sections: LiveSection[]) => sections.reduce((n, x) => n + x.lines.length, 0);
