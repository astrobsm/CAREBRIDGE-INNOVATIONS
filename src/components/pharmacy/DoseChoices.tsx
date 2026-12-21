/**
 * The listed doses of a drug as tap-to-fill buttons under a free-text Dose
 * box (owner request 20 Dec 2026: "allow the dosage to be edited by free text
 * if the one in the drop down is not desirable"). The box is always typed
 * into; a button only fills it, and the prescriber can still edit the text.
 * Also used for the listed frequencies (owner, 21 Dec 2026: "keep all
 * defaults and allow the prescriber to edit in all medications").
 */

interface Props {
  doses: readonly string[];
  /** The text in the Dose box now. */
  value: string;
  /** The dose suggested for this patient (age and weight), marked on its button. */
  suggested?: string | null;
  onPick: (dose: string) => void;
  testId?: string;
  /** The line under the buttons (default: about doses). */
  hint?: string;
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export default function DoseChoices({ doses, value, suggested, onPick, testId = 'dose-choices', hint = 'Tap a listed dose, or type any dose in the box.' }: Props) {
  const list = [...(suggested && !doses.some(d => same(d, suggested)) ? [suggested] : []), ...doses];
  if (!list.length) return null;
  return (
    <div className="mt-1" data-testid={testId}>
      <div className="flex flex-wrap gap-1">
        {list.map(d => {
          const on = !!value && same(value, d);
          const isSuggested = !!suggested && same(d, suggested);
          return (
            <button key={d} type="button" onClick={() => onPick(d)} aria-pressed={on}
              className={`px-2 py-0.5 rounded-full border text-xs ${on ? 'bg-indigo-600 border-indigo-600 text-white' : 'bg-white border-gray-300 text-gray-700 hover:border-indigo-400'}`}>
              {d}{isSuggested ? ' (suggested)' : ''}
            </button>
          );
        })}
      </div>
      <p className="mt-0.5 text-[11px] text-gray-500">{hint}</p>
    </div>
  );
}
