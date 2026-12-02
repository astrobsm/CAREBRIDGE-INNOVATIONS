/**
 * The per-medicine result of the prescribing safety screen: a red
 * "Contraindicated: G6PD deficient — …" badge with the typed override reason
 * it needs, or an amber "Caution: …" badge with its acknowledgement tick,
 * and the suggestion (PPI cover, a non-penicillin alternative) where there is
 * one. `readOnly` shows the badges only.
 */
import { AlertOctagon, AlertTriangle, HelpCircle } from 'lucide-react';
import type { MedScreen } from '../drugRules';
import { findingId, MIN_REASON, reasonOk } from '../gate';
import { ITEM_BY_ID } from '../safetyItems';
import type { PrescribingSafety } from '../usePrescribingSafety';

interface Props {
  screen: MedScreen | undefined;
  safety?: Pick<PrescribingSafety, 'reasons' | 'setReason' | 'acknowledged' | 'toggleAck'>;
  readOnly?: boolean;
  /** Say "Not in the drug list" for an unknown drug. */
  showUnscreened?: boolean;
}

export default function DrugSafetyBadges({ screen, safety, readOnly, showUnscreened }: Props) {
  if (!screen) return null;
  if (screen.status === 'unscreened') {
    return showUnscreened ? (
      <p className="text-xs text-gray-600 flex items-center gap-1"><HelpCircle size={12} /> {screen.name}: not in the app's drug list — check it against the safety answers yourself.</p>
    ) : null;
  }
  if (!screen.findings.length) return null;
  return (
    <div className="space-y-1.5" aria-label={`Prescribing safety: ${screen.label}`}>
      {screen.findings.map(f => {
        const id = findingId(screen, f);
        const red = f.severity === 'contraindicated';
        const item = ITEM_BY_ID[f.itemId];
        return (
          <div key={id} className={`rounded-lg border px-2.5 py-1.5 text-sm ${red ? 'bg-red-50 border-red-300 text-red-900' : 'bg-amber-50 border-amber-300 text-amber-900'}`}>
            <p className="flex items-start gap-1.5">
              {red ? <AlertOctagon size={14} className="mt-0.5 flex-shrink-0" /> : <AlertTriangle size={14} className="mt-0.5 flex-shrink-0" />}
              <span>
                <span className="font-semibold">{red ? 'Contraindicated' : 'Caution'}: {item.alert}</span> — {screen.label}: {f.reason}
                {f.fromRecord && <span className="italic"> (from the patient record — confirm in the safety check)</span>}
                <span className="block text-[11px] opacity-80">Basis: {f.basis}</span>
                {f.suggest && <span className="block text-xs mt-0.5">Suggestion: {f.suggest}</span>}
              </span>
            </p>
            {!readOnly && safety && red && (
              <div className="mt-1">
                <label className="text-xs font-medium" htmlFor={`why-${id}`}>To prescribe anyway, type your reason (kept on the line with your name) *</label>
                <input id={`why-${id}`} value={safety.reasons[id] ?? ''} onChange={e => safety.setReason(id, e.target.value)}
                  className={`input text-sm mt-1 ${safety.reasons[id] && !reasonOk(safety.reasons[id]) ? 'border-red-400' : ''}`} placeholder={`At least ${MIN_REASON} characters`} />
              </div>
            )}
            {!readOnly && safety && !red && (
              <label className="mt-1 flex items-center gap-2 text-xs font-medium">
                <input type="checkbox" className="h-4 w-4" checked={safety.acknowledged.has(id)} onChange={() => safety.toggleAck(id)} />
                I have read this caution
              </label>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** A small status chip for lists: red / amber / none. */
export function DrugSafetyChip({ screen }: { screen: MedScreen | undefined }) {
  if (!screen || screen.status === 'clear' || screen.status === 'unscreened') return null;
  const red = screen.status === 'contraindicated';
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded border ${red ? 'bg-red-100 text-red-800 border-red-300' : 'bg-amber-100 text-amber-900 border-amber-300'}`}>
      {red ? <AlertOctagon size={11} /> : <AlertTriangle size={11} />}
      {red ? 'Contraindicated' : 'Caution'}: {screen.findings.map(f => ITEM_BY_ID[f.itemId].alert).join(', ')}
    </span>
  );
}
