/**
 * The admission's combined risk summary: one row per chosen tool (score,
 * band, key recommendations, comorbidity notes). Pure. Stored with the
 * admission inside Admission.riskAssessments (cloud admissions.risk_assessments
 * JSONB), next to the existing dvtCaprini / pressureSore / nutritional keys.
 */
import type { ToolSelection } from './ageGroups';
import { ITEM_TOOLS, scoreItemTool, toolRange, type ItemToolId, type RiskDomain, type Severity, type ToolAnswers, type ToolContext } from './tools';

export interface ItemToolResult {
  toolId: ItemToolId;
  name: string;
  answers: ToolAnswers;
  score: number;
  /** "12 / 28". */
  scoreText: string;
  complete: boolean;
  bandLabel?: string;
  severity?: Severity;
  recommendations: string[];
  /** Items whose answer came from the comorbidities / record and was left as suggested. */
  prefilledItems: string[];
}

export function itemToolResult(toolId: ItemToolId, answers: ToolAnswers, ctx: ToolContext, prefilledItems: string[] = []): ItemToolResult {
  const tool = ITEM_TOOLS[toolId];
  const s = scoreItemTool(tool, answers, ctx);
  const [, hi] = toolRange(tool);
  return {
    toolId, name: tool.name, answers: { ...answers }, score: s.score, scoreText: `${s.score} / ${hi}`, complete: s.complete,
    ...(s.band ? { bandLabel: s.band.label, severity: s.band.severity } : {}),
    recommendations: s.band?.recommendations ?? [],
    prefilledItems,
  };
}

export const DOMAIN_LABEL: Record<RiskDomain, string> = {
  vte: 'Venous thromboembolism', pressure: 'Pressure injury', nutrition: 'Nutrition', falls: 'Falls',
};

export interface RiskSummaryRow {
  domain: RiskDomain;
  toolId: string;
  toolName: string;
  scoreText: string;
  bandLabel: string;
  severity: Severity | 'not_done';
  recommendations: string[];
  /** Comorbidity notes for the domain (shown once, on the domain's first row). */
  notes: string[];
}

/** The minimal shapes read from the existing components' results. */
interface CapriniLike { score: number; riskLevel: string; recommendations?: string[] }
interface BradenLike { totalScore: number; riskLevel: string; recommendations?: string[]; categoryScores?: Record<string, number> }
interface MustLike { mustScore: number; riskLevel: string; recommendations?: string[] }

export interface SummaryInput {
  selection: Pick<ToolSelection, 'vte' | 'pressure' | 'nutrition' | 'falls' | 'nutritionExtra'>;
  dvtCaprini?: CapriniLike;
  pressureSore?: BradenLike;
  nutritional?: MustLike;
  itemTools?: Partial<Record<ItemToolId, ItemToolResult>>;
  notes?: Partial<Record<RiskDomain, string[]>>;
}

const capriniSeverity = (l: string): Severity => (l === 'High' ? 'high' : l === 'Moderate' ? 'moderate' : 'low');
const bradenSeverity = (l: string): Severity => (l === 'Very High' || l === 'High' ? 'high' : l === 'Moderate' ? 'moderate' : 'low');
const mustSeverity = (l: string): Severity => (l === 'High' ? 'high' : l === 'Medium' ? 'moderate' : 'low');

const NAME: Record<string, string> = {
  caprini: 'Caprini (adult VTE)', braden: 'Braden (pressure injury)', must: 'MUST (adult nutrition)',
  ...Object.fromEntries(Object.values(ITEM_TOOLS).map(t => [t.id, t.name])),
};

const notDone = (domain: RiskDomain, toolId: string): RiskSummaryRow => ({
  domain, toolId, toolName: NAME[toolId] ?? toolId, scoreText: '—', bandLabel: 'Not yet assessed', severity: 'not_done', recommendations: [], notes: [],
});

function rowFor(domain: RiskDomain, toolId: string, i: SummaryInput): RiskSummaryRow {
  const top = (r?: string[]) => (r ?? []).slice(0, 3);
  if (toolId === 'caprini') {
    const c = i.dvtCaprini;
    if (!c || !Number.isFinite(Number(c.score))) return notDone(domain, toolId);
    return { domain, toolId, toolName: NAME.caprini, scoreText: String(c.score), bandLabel: `${c.riskLevel} risk`, severity: capriniSeverity(c.riskLevel), recommendations: top(c.recommendations), notes: [] };
  }
  if (toolId === 'braden') {
    const b = i.pressureSore;
    if (!b || !Number.isFinite(Number(b.totalScore))) return notDone(domain, toolId);
    return { domain, toolId, toolName: NAME.braden, scoreText: `${b.totalScore} / 23`, bandLabel: b.riskLevel === 'No Risk' ? 'No risk' : `${b.riskLevel} risk`, severity: bradenSeverity(b.riskLevel), recommendations: top(b.recommendations), notes: [] };
  }
  if (toolId === 'must') {
    const m = i.nutritional;
    if (!m || !Number.isFinite(Number(m.mustScore))) return notDone(domain, toolId);
    return { domain, toolId, toolName: NAME.must, scoreText: String(m.mustScore), bandLabel: `${m.riskLevel} risk`, severity: mustSeverity(m.riskLevel), recommendations: top(m.recommendations), notes: [] };
  }
  const r = i.itemTools?.[toolId as ItemToolId];
  if (!r) return notDone(domain, toolId);
  if (!r.complete) return { ...notDone(domain, toolId), scoreText: `${r.scoreText} so far`, bandLabel: 'Incomplete — answer every item' };
  return { domain, toolId, toolName: r.name, scoreText: r.scoreText, bandLabel: r.bandLabel ?? '', severity: r.severity ?? 'low', recommendations: top(r.recommendations), notes: [] };
}

export function buildRiskSummary(i: SummaryInput): RiskSummaryRow[] {
  const s = i.selection;
  const rows: RiskSummaryRow[] = [
    rowFor('vte', s.vte.tool, i),
    rowFor('pressure', s.pressure.tool, i),
    rowFor('nutrition', s.nutrition.tool, i),
    ...(s.nutritionExtra ? [rowFor('nutrition', s.nutritionExtra.tool, i)] : []),
    rowFor('falls', s.falls.tool, i),
  ];
  const done = new Set<RiskDomain>();
  for (const r of rows) {
    if (done.has(r.domain)) continue;
    done.add(r.domain);
    r.notes = [...(i.notes?.[r.domain] ?? [])];
  }
  return rows;
}

/** The high-risk alerts for the banner. */
export function highRiskAlerts(rows: RiskSummaryRow[]): string[] {
  return rows.filter(r => r.severity === 'high').map(r => `${DOMAIN_LABEL[r.domain]}: ${r.bandLabel} (${r.toolName})`);
}
