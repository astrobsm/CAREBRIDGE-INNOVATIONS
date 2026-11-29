/**
 * The clerking's compact "Risk assessments" block: Caprini (items prefilled
 * from the clerking, untickable) and Braden (six subscales), scored live, with
 * the plan lines they produce. Used by the initial and the follow-up clerking.
 * Stored on the clerking; rows are written only when it is signed.
 */
import React from 'react';
import type { ClerkingRiskScores } from '../clerkingRisk';
import type { RiskSummary } from '../clerkingRisk';
import type { RiskChange } from '../riskAssessments';
import {
  BRADEN_KEYS, BRADEN_LABEL, BRADEN_MAX, BRADEN_OPTION_LABELS, bandLabel, CAPRINI_ITEMS, bradenMissing,
  type BradenPrefill, type CapriniPrefill,
} from '../scoring';
import { BRADEN_FROM_YEARS, VTE_ADULT_FROM_YEARS } from '../planLines';

interface Props {
  value: ClerkingRiskScores | undefined;
  onChange: (next: ClerkingRiskScores) => void;
  ageYears: number | null | undefined;
  summary: RiskSummary;
  prefill?: { caprini: CapriniPrefill; braden: BradenPrefill };
  change?: { caprini?: RiskChange | null; braden?: RiskChange | null };
  readOnly?: boolean;
}

const tone = (worse: boolean) => (worse ? 'text-red-700' : 'text-green-700');

export const RiskAssessmentsBlock: React.FC<Props> = ({ value, onChange, ageYears, summary, prefill, change, readOnly }) => {
  const rs: ClerkingRiskScores = value ?? {};
  const ticks = rs.caprini?.ticks ?? {};
  const scores = rs.braden?.scores ?? {};
  const set = (patch: Partial<ClerkingRiskScores>) => onChange({ ...rs, ageYears: ageYears ?? null, ...patch });
  const prefilledCap = new Set(rs.caprini?.prefilled ?? []);
  const prefilledBr = new Set(rs.braden?.prefilled ?? []);
  const child = ageYears != null && ageYears < VTE_ADULT_FROM_YEARS;
  const brShown = ageYears == null || ageYears >= BRADEN_FROM_YEARS;
  const missing = bradenMissing(scores);

  const applyPrefill = () => {
    if (!prefill) return;
    onChange({
      ...rs, ageYears: ageYears ?? null,
      caprini: { ...rs.caprini, ticks: { ...ticks, ...prefill.caprini.ticks }, prefilled: [...new Set([...(rs.caprini?.prefilled ?? []), ...Object.keys(prefill.caprini.ticks)])] as never },
      braden: { ...rs.braden, scores: { ...prefill.braden.scores, ...scores }, prefilled: [...new Set([...(rs.braden?.prefilled ?? []), ...Object.keys(prefill.braden.scores).filter(k => scores[k as keyof typeof scores] == null)])] as never },
    });
  };

  return (
    <section className="rounded-xl border border-indigo-200 bg-white p-3 space-y-3" aria-label="Risk assessments" data-testid="risk-assessments">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-semibold text-indigo-900">Risk assessments — Caprini VTE and Braden pressure injury</h4>
        {prefill && !readOnly && <button type="button" onClick={applyPrefill} className="text-xs underline text-indigo-700">Fill from the clerking</button>}
      </div>
      <div className="grid lg:grid-cols-2 gap-3">
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-800">
            Caprini {summary.caprini ? <span className="font-semibold">{summary.caprini.score} — {bandLabel('caprini', summary.caprini.band)}</span> : ageYears == null ? <span className="text-amber-700">(age needed for the score)</span> : null}
            {change?.caprini && <span className={`ml-2 ${tone(change.caprini.direction === 'worse')}`}>{change.caprini.text}</span>}
            {!readOnly && <label className="ml-3 text-[11px] text-gray-500"><input type="checkbox" checked={!!rs.caprini?.notAssessed} onChange={e => set({ caprini: { ticks, prefilled: rs.caprini?.prefilled, notAssessed: e.target.checked } })} /> not assessed</label>}
          </p>
          {child && <p className="text-[11px] text-amber-800 bg-amber-50 rounded px-2 py-1">Under 16: Caprini was derived in adults — no routine pharmacological prophylaxis.</p>}
          {!rs.caprini?.notAssessed && (
            <div className="grid sm:grid-cols-2 gap-x-3 gap-y-0.5 max-h-56 overflow-auto pr-1">
              {CAPRINI_ITEMS.map(it => (
                <label key={it.key} className="flex items-start gap-1.5 text-xs text-gray-700" title={prefill?.caprini.reasons[it.key]}>
                  <input type="checkbox" disabled={readOnly} checked={!!ticks[it.key]}
                    onChange={e => set({ caprini: { ...rs.caprini, ticks: { ...ticks, [it.key]: e.target.checked } } })} />
                  <span>{it.label} <span className="text-gray-400">+{it.points}</span>{prefilledCap.has(it.key) && <span className="ml-1 text-[10px] text-indigo-600">from clerking</span>}</span>
                </label>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-x-3 text-xs text-gray-700">
            <span className="font-medium">Contraindications to pharmacological prophylaxis:</span>
            {([['activeBleeding', 'Active bleeding'], ['intracranialBleed', 'Recent intracranial bleed'], ['thrombocytopenia', 'Platelets < 50']] as const).map(([k, l]) => (
              <label key={k} className="flex items-center gap-1"><input type="checkbox" disabled={readOnly} checked={!!rs.vte?.[k]} onChange={e => set({ vte: { ...rs.vte, [k]: e.target.checked } })} />{l}</label>
            ))}
          </div>
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium text-gray-800">
            Braden {summary.braden ? <span className="font-semibold">{summary.braden.score} — {bandLabel('braden', summary.braden.band)}</span> : brShown && !rs.braden?.notAssessed ? <span className="text-gray-500">({missing.length} subscale{missing.length === 1 ? '' : 's'} to score)</span> : null}
            {change?.braden && <span className={`ml-2 ${tone(change.braden.direction === 'worse')}`}>{change.braden.text}</span>}
            {!readOnly && brShown && <label className="ml-3 text-[11px] text-gray-500"><input type="checkbox" checked={!!rs.braden?.notAssessed} onChange={e => set({ braden: { scores, prefilled: rs.braden?.prefilled, notAssessed: e.target.checked } })} /> not assessed</label>}
          </p>
          {!brShown && <p className="text-[11px] text-amber-800 bg-amber-50 rounded px-2 py-1">Under {BRADEN_FROM_YEARS} years Braden is not validated: use the Braden Q or Glamorgan scale.</p>}
          {brShown && !rs.braden?.notAssessed && (
            <div className="grid sm:grid-cols-2 gap-2">
              {BRADEN_KEYS.map(k => (
                <label key={k} className="text-xs text-gray-700" title={prefill?.braden.reasons[k]}>
                  {BRADEN_LABEL[k]}{prefilledBr.has(k) && <span className="ml-1 text-[10px] text-indigo-600">from clerking</span>}
                  <select disabled={readOnly} className="mt-0.5 w-full rounded border border-gray-300 px-1.5 py-1 text-xs" value={scores[k] ?? ''}
                    onChange={e => set({ braden: { ...rs.braden, scores: { ...scores, [k]: e.target.value ? Number(e.target.value) : undefined } } })}>
                    <option value="">—</option>
                    {Array.from({ length: BRADEN_MAX[k] }, (_, i) => i + 1).map(v => <option key={v} value={v}>{v} · {BRADEN_OPTION_LABELS[k][v - 1]}</option>)}
                  </select>
                </label>
              ))}
            </div>
          )}
        </div>
      </div>
      {summary.plan.length > 0 && (
        <div className="rounded-lg bg-indigo-50 p-2">
          <p className="text-xs font-semibold text-indigo-900 mb-1">Goes into the plan</p>
          <ul className="text-xs text-indigo-900 list-disc pl-4 space-y-0.5">
            {summary.plan.map(l => <li key={l.id}>{l.urgency === 'urgent' && <strong>Urgent: </strong>}{l.text} <span className="text-indigo-500">({l.why})</span></li>)}
          </ul>
        </div>
      )}
    </section>
  );
};

export default RiskAssessmentsBlock;
