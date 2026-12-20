import type { MedicationRoute } from '../../types';

/**
 * Every route the dosing data may use, with its label. The first ten are the
 * prescription form's usual routes (PRESCRIPTION_ROUTES); the rest appear
 * only for the medicines that list them.
 */
export const ROUTE_LABELS: Partial<Record<MedicationRoute, string>> = {
  oral: 'Oral (PO)',
  intravenous: 'Intravenous (IV)',
  intramuscular: 'Intramuscular (IM)',
  subcutaneous: 'Subcutaneous (SC)',
  topical: 'Topical',
  rectal: 'Rectal (PR)',
  inhalation: 'Inhalation / nebulised',
  sublingual: 'Sublingual',
  ophthalmic: 'Ophthalmic (eye)',
  otic: 'Otic (ear)',
  nasal: 'Nasal',
  intranasal: 'Intranasal',
  transdermal: 'Transdermal (patch)',
  vaginal: 'Vaginal (PV)',
  buccal: 'Buccal',
  intradermal: 'Intradermal',
  intralesional: 'Intralesional',
  infiltration: 'Local infiltration',
  'intra-articular': 'Intra-articular',
  intrathecal: 'Intrathecal (IT)',
  epidural: 'Epidural',
  'nerve block': 'Nerve block',
  nasogastric: 'Nasogastric / feeding tube',
  intravesical: 'Intravesical (bladder)',
};

/**
 * Every route a prescriber can pick on any prescribing screen (owner request
 * 20 Dec 2026: all routes in the drop-down, intrathecal included). The
 * drug's usual routes are listed first; these follow.
 */
export const ALL_PRESCRIBING_ROUTES: MedicationRoute[] = [
  'oral', 'intravenous', 'intramuscular', 'subcutaneous', 'topical', 'rectal', 'sublingual', 'buccal',
  'inhalation', 'nasal', 'ophthalmic', 'otic', 'transdermal', 'vaginal', 'intradermal',
  'intrathecal', 'epidural', 'nerve block', 'infiltration', 'intralesional', 'intra-articular',
  'nasogastric', 'intravesical',
];

/** The drug's usual routes first (in its order), then every other route; each once. */
export function routeGroups(usual: readonly string[]): { usual: string[]; others: string[] } {
  const u = [...new Set(usual.filter(Boolean))];
  return { usual: u, others: ALL_PRESCRIBING_ROUTES.filter(r => !u.includes(r)) };
}

export const routeLabel = (r?: string | null) => (r ? ROUTE_LABELS[r as MedicationRoute] ?? r : '');
