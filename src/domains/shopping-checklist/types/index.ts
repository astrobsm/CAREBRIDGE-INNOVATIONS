// Shopping Checklist Types

export type ConsumableCategory = 
  | 'drapes_covers'
  | 'gloves_protection'
  | 'blades_sharps'
  | 'syringes_needles'
  | 'wound_care'
  | 'dressings_bandages'
  | 'iv_fluids'
  | 'iv_medications'
  | 'sutures'
  | 'catheters_tubes'
  | 'antiseptics'
  | 'injections'
  | 'miscellaneous';

export interface ConsumableItem {
  id: string;
  name: string;
  category: ConsumableCategory;
  variants?: string[];
  defaultQuantity: number;
  unit: string;
}

export interface SelectedItem {
  item: ConsumableItem;
  quantity: number;
  selectedVariant?: string;
}

export interface ShoppingList {
  id: string;
  createdAt: string;
  createdBy: string;
  purpose: 'surgery' | 'bedside_debridement' | 'wound_dressing' | 'intralesional_injection' | 'other';
  purposeDescription?: string;
  patientId?: string;
  patientName?: string;
  items: SelectedItem[];
  notes?: string;
}

export type ShoppingChecklistPurpose = ShoppingList['purpose'];

/** A draft can still change; a finalised checklist is the one that was bought from. */
export type ShoppingChecklistStatus = 'draft' | 'finalised';

/**
 * One line of a saved checklist. The catalogue fields are a snapshot, so the
 * checklist still reads the same if the catalogue is later renamed or trimmed.
 */
export interface ShoppingChecklistLine {
  itemId: string;
  name: string;
  category: ConsumableCategory;
  unit: string;
  quantity: number;
  variant?: string;
}

/**
 * A saved shopping checklist (Dexie shoppingChecklists, Supabase
 * shopping_checklists). Always tied to a registered patient; the name and
 * hospital number are a snapshot taken at the time of saving.
 */
export interface ShoppingChecklistRecord {
  id: string;
  patientId: string;
  hospitalId?: string;
  patientName: string;
  hospitalNumber?: string;
  purpose: ShoppingChecklistPurpose;
  procedureName?: string;
  items: ShoppingChecklistLine[];
  notes?: string;
  status: ShoppingChecklistStatus;
  createdBy: string;
  createdByName?: string;
  /** ISO date-times. */
  createdAt: string;
  updatedAt: string;
}

export const categoryLabels: Record<ConsumableCategory, string> = {
  drapes_covers: 'Drapes & Covers',
  gloves_protection: 'Gloves & Protection',
  blades_sharps: 'Blades & Sharps',
  syringes_needles: 'Syringes & Needles',
  wound_care: 'Wound Care Products',
  dressings_bandages: 'Dressings & Bandages',
  iv_fluids: 'IV Fluids',
  iv_medications: 'IV Medications',
  sutures: 'Sutures',
  catheters_tubes: 'Catheters & Tubes',
  antiseptics: 'Antiseptics & Solutions',
  injections: 'Injectable Medications',
  miscellaneous: 'Miscellaneous',
};
