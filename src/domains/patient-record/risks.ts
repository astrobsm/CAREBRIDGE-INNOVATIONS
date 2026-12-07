/**
 * The patient's latest risk assessments: Caprini and Braden from the one risk
 * history (calculatorResults, riskScores/riskAssessments latestOf) and the
 * ASA class from the newest pre-anaesthetic / preoperative assessment.
 *
 * Pure: the service reads the tables.
 */
import { latestOf, type RiskPoint } from '../riskScores/riskAssessments';
import type { CalculatorResult, PreoperativeAssessment } from '../../types';

export interface AsaFact {
  value: 1 | 2 | 3 | 4 | 5 | 6;
  emergency?: boolean;
  at?: string;
  source: string;
  surgeryId?: string;
  assessmentId: string;
}

export interface LatestRisks {
  caprini: RiskPoint | null;
  braden: RiskPoint | null;
  asa: AsaFact | null;
}

const timeOf = (v: unknown) => { const t = new Date(v as string).getTime(); return Number.isFinite(t) ? t : -Infinity; };
const isoOf = (v: unknown) => { const t = timeOf(v); return Number.isFinite(t) ? new Date(t).toISOString() : undefined; };

/** When an assessment was made: assessed, else last updated, else created. */
const assessedTime = (a: Pick<PreoperativeAssessment, 'assessedAt' | 'updatedAt' | 'createdAt'>) =>
  Math.max(timeOf(a.assessedAt), timeOf(a.updatedAt), timeOf(a.createdAt));

/**
 * The ASA class to show: this surgery's own assessment when there is one,
 * else the newest assessment with a valid class.
 */
export function latestAsa(assessments: PreoperativeAssessment[] = [], surgeryId?: string | null): AsaFact | null {
  const valid = assessments.filter(a => [1, 2, 3, 4, 5, 6].includes(Number(a.asaClass)));
  if (!valid.length) return null;
  const own = surgeryId ? valid.filter(a => a.surgeryId === surgeryId) : [];
  const pool = own.length ? own : valid;
  const best = pool.reduce((a, b) => (assessedTime(b) > assessedTime(a) ? b : a));
  const t = assessedTime(best);
  return {
    value: Number(best.asaClass) as AsaFact['value'],
    ...(best.asaEmergency ? { emergency: true } : {}),
    at: isoOf(t),
    source: best.surgeryName ? `Pre-anaesthetic assessment (${best.surgeryName})` : 'Pre-anaesthetic assessment',
    ...(best.surgeryId ? { surgeryId: best.surgeryId } : {}),
    assessmentId: best.id,
  };
}

export function latestRisksFrom(i: { calculatorResults?: CalculatorResult[]; assessments?: PreoperativeAssessment[]; surgeryId?: string | null }): LatestRisks {
  const rows = (i.calculatorResults ?? []).filter(r => r.calculatorType === 'caprini' || r.calculatorType === 'braden');
  return { caprini: latestOf(rows, 'caprini'), braden: latestOf(rows, 'braden'), asa: latestAsa(i.assessments, i.surgeryId) };
}
