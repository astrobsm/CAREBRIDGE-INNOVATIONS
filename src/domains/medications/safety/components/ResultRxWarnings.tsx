/**
 * Result warnings on one current medicine (the Medications tab / chart):
 * red or amber with the result and its date. A doctor can continue with a
 * one-line reason (saved on the line); holding and changing the dose are the
 * line's own Withhold and Change / stop buttons. A warning already continued
 * for the same result shows as the saved reason instead. Rules owner-confirmed
 * 30 Dec 2026 (RESULTS_RX_CONFIRMED).
 */
import React, { useState } from 'react';
import type { SafetyFlag } from '../../../mdt/records';
import type { SafetyOverride } from '../../../../types';
import { MIN_REASON, reasonOk } from '../../prescribe';
import { RESULTS_RX_CONFIRMED, resultFlagBase } from '../resultRules';
import { ABX_STEWARDSHIP_CONFIRMED, isAbxFlag } from '../antibioticRules';
import { ANTIBIOTIC_COMBOS_CONFIRMED, isComboFlag } from '../antibioticCombos';

export const ResultDraftBadge: React.FC = () => (RESULTS_RX_CONFIRMED ? null : (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="rx-result-draft">Draft rules</span>
));

const AbxDraftTag: React.FC = () => (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="abx-flag-draft">Draft rules</span>
);

/** Antimicrobial combination rules (antibioticCombos.ts): DRAFT until the owner confirms them. */
export const ComboDraftBadge: React.FC = () => (ANTIBIOTIC_COMBOS_CONFIRMED ? null : (
  <span className="ml-1.5 align-middle rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900" data-testid="abx-combo-draft">Draft rules</span>
));

export const resultTone = (f: Pick<SafetyFlag, 'severity'>) =>
  f.severity === 'info' ? 'border-gray-200 bg-gray-50 text-gray-700'
    : f.severity === 'caution' ? 'border-amber-300 bg-amber-50 text-amber-900' : 'border-red-300 bg-red-50 text-red-900';

/** Warnings not yet continued through for this result. */
export const openResultFlags = (flags: SafetyFlag[], overrides: SafetyOverride[] | undefined) => {
  const done = new Set((overrides ?? []).map(o => resultFlagBase(o.flagId)));
  return flags.filter(f => !done.has(resultFlagBase(f.id)));
};

interface Props {
  flags: SafetyFlag[];
  doctor: boolean;
  onContinue: (flag: SafetyFlag, reason: string) => Promise<void>;
}

const ResultRxWarnings: React.FC<Props> = ({ flags, doctor, onContinue }) => {
  const [open, setOpen] = useState<string | null>(null);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  if (!flags.length) return null;
  return (
    <ul className="space-y-1" data-testid="rx-result-warnings">
      {flags.map(f => (
        <li key={f.id} className={`rounded-lg border px-2 py-1.5 text-xs ${resultTone(f)}`} data-testid={`rx-result-${f.severity}`}>
          <p>{isComboFlag(f) ? 'Antibiotic combination' : isAbxFlag(f) ? (f.severity === 'info' ? 'Antibiotic note' : 'Antibiotic warning') : f.severity === 'info' ? 'Note' : 'Result warning'}
            {isComboFlag(f) ? <ComboDraftBadge /> : isAbxFlag(f) ? (!ABX_STEWARDSHIP_CONFIRMED && <AbxDraftTag />) : f.severity !== 'info' && <ResultDraftBadge />}: {f.message}</p>
          {f.action && <p className="mt-0.5">{f.action}</p>}
          {f.severity !== 'info' && doctor && (open === f.id ? (
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              <input value={why} onChange={e => setWhy(e.target.value)} maxLength={300} aria-label="Reason to continue"
                placeholder={`Reason to continue (at least ${MIN_REASON} characters)`} className="input text-xs flex-1 min-w-[12rem]" data-testid="rx-result-reason" />
              <button type="button" disabled={busy || !reasonOk(why)} data-testid="rx-result-continue-save"
                onClick={async () => { setBusy(true); try { await onContinue(f, why); setOpen(null); setWhy(''); } finally { setBusy(false); } }}
                className="text-xs px-2.5 py-1.5 rounded-lg bg-gray-800 text-white disabled:opacity-50">{busy ? 'Saving…' : 'Save and continue'}</button>
              <button type="button" onClick={() => { setOpen(null); setWhy(''); }} className="text-xs px-2.5 py-1.5 rounded-lg border border-gray-300">Cancel</button>
            </div>
          ) : (
            <p className="mt-1 flex flex-wrap gap-1.5 items-center">
              <span>Hold it (Withhold), change the dose (Change / stop), or</span>
              <button type="button" onClick={() => { setOpen(f.id); setWhy(''); }} data-testid="rx-result-continue"
                className="underline font-medium">continue with a reason</button>
            </p>
          ))}
        </li>
      ))}
    </ul>
  );
};

export default ResultRxWarnings;
