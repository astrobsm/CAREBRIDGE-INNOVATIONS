/**
 * What the gate auto-checks read from the record, built from the patient's
 * investigations with the Results tab's own series logic (results/series.ts:
 * every name and unit resolved to the analyte dictionary, canonical units),
 * plus culture results read from microbiology investigations. Pure.
 */
import type { Investigation, InvestigationResult } from '../../../types';
import { allSeries, buildSeries, resultTime } from '../../results/series';
import type { CultureResult, GateInput, LabPoint } from './pathwayEngine';
import type { LabKey } from './pathways';

const KEYS: LabKey[] = ['crp', 'esr', 'wbc', 'hb'];

const CULTURE_TEST = /cultur|aspirat|m\s*c\s*&?\s*s\b|mcs\b|swab|tissue sample|biopsy.*(micro|cultur)|gram/i;
const NEGATIVE = /\b(no (bacterial |significant )?growth|nil growth|no organisms?|sterile|culture negative|negative)\b/i;
const POSITIVE = /\b(isolated|grew|growth of|positive|staph|streptococc|enterococc|pseudomonas|e\.? ?coli|klebsiella|proteus|enterobacter|acinetobacter|mrsa|mssa|candida|serratia|citrobacter|bacteroides)\b/i;

/** One culture result per culture investigation: negative, positive, or not readable (left out). */
export function culturesFrom(investigations: Investigation[]): CultureResult[] {
  const out: CultureResult[] = [];
  for (const inv of investigations) {
    if (inv.status === 'cancelled') continue;
    const name = `${inv.name || ''} ${inv.typeName || ''} ${inv.type || ''} ${inv.description || ''}`;
    if (!CULTURE_TEST.test(name) && inv.category !== 'microbiology') continue;
    const text = [...(inv.results ?? []).map((r: InvestigationResult) => `${r.parameter || r.parameterName || ''} ${r.value ?? ''} ${r.interpretation || ''}`), inv.interpretation || ''].join(' ').trim();
    if (!text) continue;
    const result: CultureResult['result'] | null = POSITIVE.test(text) && !/\bno (growth|organism)/i.test(text) ? 'positive' : NEGATIVE.test(text) ? 'negative' : null;
    if (!result) continue;
    const t = (inv.results ?? []).map(r => resultTime(r, inv)).find((x): x is number => x != null) ?? new Date(inv.completedAt ?? inv.updatedAt ?? inv.createdAt).getTime();
    if (!Number.isFinite(t)) continue;
    out.push({ at: new Date(t).toISOString(), result, text: text.replace(/\s+/g, ' ').slice(0, 120) });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** CRP / ESR / WBC / Hb series (canonical units) and cultures, for evaluateGates. */
export function gateInputFrom(investigations: Investigation[], opts: { sex?: 'male' | 'female' | 'unspecified'; ageMonths?: number | null } = {}): GateInput {
  const labs: Partial<Record<LabKey, LabPoint[]>> = {};
  for (const s of allSeries(buildSeries(investigations, { sex: opts.sex }))) {
    if ((KEYS as string[]).includes(s.key)) labs[s.key as LabKey] = s.points.map(p => ({ at: p.at, value: p.value }));
  }
  return { labs, cultures: culturesFrom(investigations), ageMonths: opts.ageMonths ?? null };
}
