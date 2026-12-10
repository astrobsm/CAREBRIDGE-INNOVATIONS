/**
 * The unit's wound formulary as a <datalist>, so a free-text "dressing" box
 * offers the practice's products as you type (src/data/woundFormulary.ts).
 * Give the input list={id}.
 */
import { DRESSING_QUICK_PICKS } from '../../data/woundFormulary';

export const FORMULARY_DATALIST_ID = 'unit-wound-formulary';

export function FormularyDatalist({ id = FORMULARY_DATALIST_ID }: { id?: string }) {
  return (
    <datalist id={id}>
      {DRESSING_QUICK_PICKS.map(p => <option key={p.id} value={p.name}>{p.use}</option>)}
    </datalist>
  );
}

export default FormularyDatalist;
