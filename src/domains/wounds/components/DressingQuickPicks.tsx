/**
 * The unit's wound formulary as one-tap picks beside "Dressing in use", with
 * the product the formulary suggests for the bed recorded above, and Stopain
 * when the pain score is 4/10 or more. The dressing stays free text: a pick
 * adds the product's name to it.
 */
import React from 'react';
import { DRESSING_QUICK_PICKS, appendProduct, bedStatesFrom, suggestDressings } from '../../../data/woundFormulary';
import type { WoundAssessment } from '../monitorTypes';

/** Overt infection signs (IWII 2022); delayed healing and friable granulation are covert. */
const COVERT = new Set(['Delayed healing', 'Friable granulation']);

/** The formulary's suggestion for what the monitor form records. */
export function suggestionForAssessment(m: Partial<WoundAssessment>) {
  const infected = (m.infectionSigns ?? []).some(s => !COVERT.has(s)) || m.exudateType === 'purulent' || m.odor === true;
  const beds = bedStatesFrom({
    tissueTypes: m.tissueTypes, sloughPct: m.sloughPct, necroticPct: m.necroticPct, escharPct: m.escharPct,
    exudateAmount: m.exudateAmount, infected: infected || null,
  });
  return suggestDressings({ beds, painScore: m.painLevel });
}

export const DressingQuickPicks: React.FC<{
  m: Partial<WoundAssessment>;
  value: string | undefined;
  onPick: (next: string) => void;
}> = ({ m, value, onPick }) => {
  const s = suggestionForAssessment(m);
  const suggested = new Set([s.cleanse, ...s.primary, ...s.secondary].map(x => x.product.id));
  const showSuggested = s.primary.length > 0;
  return (
    <div className="mt-1.5 space-y-1" data-testid="dressing-quick-picks">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Unit formulary">
        {DRESSING_QUICK_PICKS.map(p => {
          const inText = (value ?? '').toLowerCase().includes(p.name.toLowerCase());
          const hint = showSuggested && suggested.has(p.id) && !inText;
          return (
            <button key={p.id} type="button" title={p.use} aria-pressed={inText} onClick={() => onPick(appendProduct(value, p.name))}
              className={`px-2.5 py-1 rounded-full text-xs border ${inText ? 'bg-teal-600 text-white border-teal-600'
                : hint ? 'bg-emerald-50 text-emerald-900 border-emerald-400' : 'bg-white text-gray-700 border-gray-300'}`}>
              {hint ? 'Suggested: ' : ''}{p.name}
            </button>
          );
        })}
      </div>
      {showSuggested && (
        <p className="text-[11px] text-emerald-800">
          Unit formulary for a {s.primary[0].why}: {s.primary.map(p => p.product.name).join(', ')}, cleansed with {s.cleanse.product.name}, secured with {s.secondary[0].product.name}. {s.cautions.join(' ')}
        </p>
      )}
      {s.analgesia.length > 0 && (
        <p className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded px-2 py-1" data-testid="stopain-offer">
          Pain {m.painLevel}/10: offer {s.analgesia[0].product.name} before the dressing change.
        </p>
      )}
    </div>
  );
};

export default DressingQuickPicks;
