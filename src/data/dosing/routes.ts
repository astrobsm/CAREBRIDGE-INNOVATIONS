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
};

export const routeLabel = (r?: string | null) => (r ? ROUTE_LABELS[r as MedicationRoute] ?? r : '');
