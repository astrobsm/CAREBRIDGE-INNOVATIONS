/**
 * The "procedure done" dropdown of the treatment history: the practice's own
 * procedure catalogue (data/surgicalFees.ts, including the trauma and wound
 * repairs), then the procedures commonly done before the patient reaches us
 * (vocabulary.ts PRIOR_PROCEDURES_EXTRA), without near-duplicates. Kept apart
 * from the vocabulary so the clerking engine does not load the fee catalogue.
 */
import { surgicalProcedures } from '../../../data/surgicalFees';
import { PRIOR_PROCEDURES_EXTRA } from './vocabulary';

let cache: string[] | null = null;

export function priorProcedureOptions(): string[] {
  if (cache) return cache;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of [...surgicalProcedures.map(p => p.name), ...PRIOR_PROCEDURES_EXTRA]) {
    const k = n.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    if (!k || seen.has(k)) continue;
    seen.add(k);
    out.push(n);
  }
  cache = out.sort((a, b) => a.localeCompare(b));
  return cache;
}
