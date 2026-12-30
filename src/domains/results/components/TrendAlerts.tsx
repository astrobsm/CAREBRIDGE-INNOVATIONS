/**
 * Results trend warnings (labTrends.ts) on screen: the patient page banner,
 * the cards in the results review, and the ward round chip. Rules
 * owner-confirmed 30 Dec 2026. Nothing is sent or ordered.
 */
import React, { useMemo } from 'react';
import { AlertTriangle, TrendingDown, TrendingUp } from 'lucide-react';
import type { Investigation, Patient, Surgery } from '../../../types';
import { LAB_TREND_RULES, trendAlertsFromInvestigations, type TrendAlert } from '../labTrends';

const TONE: Record<TrendAlert['severity'], string> = {
  critical: 'border-red-300 bg-red-50 text-red-900', warning: 'border-amber-300 bg-amber-50 text-amber-900', info: 'border-sky-200 bg-sky-50 text-sky-900',
};

export const DraftBadge: React.FC<{ testId?: string }> = ({ testId }) => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid={testId}>Draft rules</span>
);

const Icon: React.FC<{ a: TrendAlert }> = ({ a }) => (a.to.value < a.from.value ? <TrendingDown size={14} aria-hidden="true" /> : a.to.value > a.from.value ? <TrendingUp size={14} aria-hidden="true" /> : <AlertTriangle size={14} aria-hidden="true" />);

/** The alerts for one patient's record (memoised). */
export function usePatientTrendAlerts(patient: Pick<Patient, 'gender' | 'chronicConditions'> | undefined, investigations: Investigation[] | undefined, surgeries: Surgery[] | undefined, maxAgeHours: number = LAB_TREND_RULES.bannerHours): TrendAlert[] {
  return useMemo(() => {
    if (!patient || !investigations?.length) return [];
    const sex = patient.gender === 'male' || patient.gender === 'female' ? patient.gender : undefined;
    return trendAlertsFromInvestigations(investigations, { sex, recordText: (patient.chronicConditions ?? []).join('; '), surgeries: surgeries ?? [], maxAgeHours });
  }, [patient, investigations, surgeries, maxAgeHours]);
}

/** Top of the patient page: one line per alert; tapping opens the results review. */
export const TrendAlertBanner: React.FC<{ alerts: TrendAlert[]; onOpen: () => void; className?: string }> = ({ alerts, onOpen, className = '' }) => {
  if (!alerts.length) return null;
  const worst = alerts[0].severity;
  return (
    <button type="button" onClick={onOpen} data-testid="trend-alert-banner"
      className={`w-full text-left rounded-lg border px-3 py-2 text-sm ${TONE[worst]} ${className}`}>
      <span className="font-semibold">Result {alerts.length === 1 ? 'warning' : 'warnings'}{alerts.some(a => a.draft) && <DraftBadge />}</span>
      <ul className="mt-1 space-y-0.5">
        {alerts.map(a => <li key={a.id} className="flex items-start gap-1.5" data-testid={`trend-banner-${a.kind}`}><Icon a={a} /><span>{a.title}</span></li>)}
      </ul>
      <span className="block mt-1 text-xs underline">Open the results review</span>
    </button>
  );
};

/** In the results review: each alert with what to check. */
export const TrendAlertCards: React.FC<{ alerts: TrendAlert[]; lineExtra?: (a: TrendAlert, line: string) => React.ReactNode }> = ({ alerts, lineExtra }) => {
  if (!alerts.length) return null;
  return (
    <div className="space-y-1.5" data-testid="trend-alert-cards">
      <p className="text-sm font-semibold text-gray-900">Changes since the previous results{alerts.some(a => a.draft) && <DraftBadge testId="trend-draft" />}</p>
      <ul className="space-y-1.5">
        {alerts.map(a => (
          <li key={a.id} className={`rounded-lg border px-3 py-2 text-xs ${TONE[a.severity]}`} data-testid={`trend-card-${a.kind}`}>
            <p className="font-semibold text-sm flex items-center gap-1.5"><Icon a={a} />{a.title}</p>
            <ul className="mt-1 space-y-0.5">{a.lines.map((l, i) => <li key={i}>• {l}{lineExtra?.(a, l)}</li>)}</ul>
          </li>
        ))}
      </ul>
    </div>
  );
};

/** Ward round list: a short chip beside the patient. */
export const TrendAlertChip: React.FC<{ alerts: TrendAlert[] }> = ({ alerts }) => {
  if (!alerts.length) return null;
  const worst = alerts[0];
  const label = alerts.length === 1
    ? ({ 'na-fast': 'Sodium moving fast', 'cr-rise': 'Creatinine rising', 'hb-fall': 'Hb falling', 'k-change': 'Potassium moving', 'plt-fall': 'Platelets halved', 'inr-surgery': 'INR high before theatre' } as const)[worst.kind]
    : `${alerts.length} result warnings`;
  return (
    <span title={alerts.map(a => a.title).join('\n')} data-testid="trend-alert-chip"
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${TONE[worst.severity]}`}>
      <Icon a={worst} />{label}
    </span>
  );
};
