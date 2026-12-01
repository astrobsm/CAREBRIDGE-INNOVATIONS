/**
 * The request picker's view of the master consumables catalogue
 * (src/data/surgicalConsumables.ts, also used by billing and the surgical
 * estimate). Pure. An item that points to a newer one (`supersededBy`) is
 * left out of the picker; billing keeps it.
 */
import {
  consumableCategories, surgicalConsumables, type ConsumableCategory, type SurgicalConsumable,
} from '../../data/surgicalConsumables';

/** An item typed in by hand when the catalogue has no match. */
export const OTHER_ITEM_ID = 'other';

/** Ward consumables first (what is requested most), then the surgical categories. */
const CATEGORY_ORDER = [
  'iv_access', 'infusion', 'syringes_needles', 'tubes_catheters', 'dressings', 'antiseptics', 'bandages_tapes',
  'gloves', 'oxygen', 'specimens', 'packs', 'npwt', 'sutures', 'drains', 'instruments', 'general',
];

export const requestableItems = (): SurgicalConsumable[] => surgicalConsumables.filter(c => !c.supersededBy);

export function requestCategories(): (ConsumableCategory & { items: SurgicalConsumable[] })[] {
  const items = requestableItems();
  const rank = (id: string) => { const i = CATEGORY_ORDER.indexOf(id); return i < 0 ? CATEGORY_ORDER.length : i; };
  return [...consumableCategories]
    .sort((a, b) => rank(a.id) - rank(b.id))
    .map(c => ({ ...c, items: items.filter(i => i.category === c.id).sort((a, b) => a.name.localeCompare(b.name)) }))
    .filter(c => c.items.length > 0);
}

export const requestableItem = (id: string) => requestableItems().find(c => c.id === id);

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/**
 * Search across every requestable item: name, description, uses and sizes.
 * Every word typed must match ("ng 12", "cannula pink", "wound clex").
 */
export function searchRequestable(query: string, limit = 20): SurgicalConsumable[] {
  const words = norm(query).split(' ').filter(Boolean);
  if (!words.length) return [];
  const scored = requestableItems().map(c => {
    const name = norm(c.name);
    const hay = norm([c.name, c.description, ...c.commonUses, ...(c.variants ?? [])].join(' '));
    // "ng" should find the nasogastric tube too.
    const alias = c.id === 'TUBE-001' ? ' ng ryles' : c.id === 'INF-002' ? ' soluset burette' : '';
    // Each word typed must begin a word of the item ("hera" is not found in "peripheral").
    const hayWords = (hay + alias).split(' ');
    const nameWords = name.split(' ');
    if (!words.every(w => hayWords.some(h => h.startsWith(w)))) return null;
    const score = words.every(w => nameWords.some(h => h.startsWith(w))) ? (name.startsWith(words[0]) ? 0 : 1) : 2;
    return { c, score };
  }).filter((x): x is { c: SurgicalConsumable; score: number } => !!x);
  // Best match first, then the shortest name (the plain item before its accessories).
  return scored.sort((a, b) => a.score - b.score || a.c.name.length - b.c.name.length || a.c.name.localeCompare(b.c.name))
    .slice(0, limit).map(x => x.c);
}

/** The size that matches the words typed ("cannula 20" → "20G (pink)"), if one does. */
export function variantFromQuery(item: SurgicalConsumable, query: string): string | undefined {
  const words = norm(query).split(' ').filter(Boolean);
  return (item.variants ?? []).find(v => {
    const nv = norm(v);
    return words.some(w => !norm(item.name).includes(w) && (nv.split(' ').includes(w) || nv.startsWith(w)));
  });
}

export const defaultQuantityOf = (item?: Pick<SurgicalConsumable, 'defaultQuantity'> | null) =>
  item?.defaultQuantity && item.defaultQuantity > 0 ? item.defaultQuantity : 1;

/** The quick quantity buttons: 1, 2, 5, 10 and the item's usual quantity. */
export function quickQuantities(item?: Pick<SurgicalConsumable, 'defaultQuantity'> | null): number[] {
  return [...new Set([1, 2, 5, 10, defaultQuantityOf(item)])].sort((a, b) => a - b);
}

/** "2 pieces", "1 roll", "3 boxes (100 pieces)". */
export function unitText(quantity: number, unit: string): string {
  const u = (unit || 'piece').trim();
  if (quantity === 1) return `1 ${u}`;
  const [first, ...rest] = u.split(' ');
  const plural = /(s|x|ch|sh)$/.test(first) ? `${first}es` : `${first}s`;
  return `${quantity} ${[plural, ...rest].join(' ')}`;
}
