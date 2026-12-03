/**
 * The pure logic of MultiCheckSelect.tsx (a separate name: Windows file
 * names ignore case). A value is a plain string[] of labels
 * (the same shape the comma-separated boxes stored), some from the list and
 * some typed ("other").
 */
import { optionByLabel, type ConditionOption } from '../../data/conditionLists';

const clean = (s: string) => s.trim().replace(/\s+/g, ' ');
const same = (a: string, b: string) => clean(a).toLowerCase() === clean(b).toLowerCase();

function isExclusive(options: ConditionOption[], label: string): boolean {
  return !!optionByLabel(options, label)?.exclusive;
}

/** Without duplicates (case and spacing ignored), keeping the first spelling. */
export function dedupe(values: string[]): string[] {
  const out: string[] = [];
  for (const v of values) {
    const c = clean(String(v ?? ''));
    if (c && !out.some(o => same(o, c))) out.push(c);
  }
  return out;
}

/** Applies exclusivity: an exclusive item (NKDA) stands alone; any other item clears it. */
function withItem(values: string[], label: string, options: ConditionOption[]): string[] {
  if (isExclusive(options, label)) return [label];
  return dedupe([...values.filter(v => !isExclusive(options, v)), label]);
}

/** Ticks or unticks a list item. */
export function toggleValue(values: string[], label: string, options: ConditionOption[]): string[] {
  if (values.some(v => same(v, label))) return values.filter(v => !same(v, label));
  return withItem(values, label, options);
}

/**
 * Adds a typed item. Text that is a list label (any case) is stored as the
 * list's spelling, so "penicillin (amoxicillin, augmentin, ampiclox)" ticks
 * the list item; anything else is stored as typed.
 */
export function addOther(values: string[], text: string, options: ConditionOption[]): string[] {
  const c = clean(text);
  if (!c) return values;
  const known = optionByLabel(options, c);
  const label = known ? known.label : c;
  if (values.some(v => same(v, label))) return values;
  return withItem(values, label, options);
}

export function removeValue(values: string[], label: string): string[] {
  return values.filter(v => !same(v, label));
}

/** The chosen items split into list items (as the list spells them) and typed ones. */
export function splitKnownOther(values: string[], options: ConditionOption[]): { known: string[]; other: string[] } {
  const known: string[] = [];
  const other: string[] = [];
  for (const v of dedupe(values)) {
    const o = optionByLabel(options, v);
    if (o) known.push(o.label);
    else other.push(v);
  }
  return { known, other };
}

/**
 * Reads whatever a record holds into a string[]: a comma-separated string
 * (older forms), a string[], or the patient record's Comorbidity objects
 * ({ condition }). List labels keep the list's spelling; anything else is
 * kept as typed and appears as an "other" chip. Nothing is guessed.
 *
 * A list label that itself contains a comma would be split by a plain
 * comma-split; the list's labels are checked first so they survive.
 */
export function parseLegacy(input: unknown, options: ConditionOption[]): string[] {
  if (input == null || input === '') return [];
  if (Array.isArray(input)) {
    const flat = input.flatMap(x => {
      if (x && typeof x === 'object' && 'condition' in (x as Record<string, unknown>)) return [String((x as { condition: unknown }).condition ?? '')];
      return typeof x === 'string' ? [x] : x == null ? [] : [String(x)];
    });
    return dedupe(flat.map(v => optionByLabel(options, v)?.label ?? v));
  }
  let rest = String(input);
  const found: string[] = [];
  // List labels that contain a comma, as whole items only (bounded by the
  // start, the end or a separator), before the comma-split.
  for (const o of options.filter(x => x.label.includes(',')).sort((a, b) => b.label.length - a.label.length)) {
    const esc = o.label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
    const re = new RegExp(`(^|[,;\\n])\\s*${esc}\\s*(?=$|[,;\\n])`, 'i');
    if (re.test(rest)) {
      found.push(o.label);
      rest = rest.replace(re, '$1');
    }
  }
  const typed = rest.split(/[,;\n]/).map(clean).filter(Boolean).map(v => optionByLabel(options, v)?.label ?? v);
  return dedupe([...found, ...typed]);
}

/** The options whose label (or group label) contains the query, case ignored. */
export function filterOptions(options: ConditionOption[], query: string, groupLabel?: (group: string) => string): ConditionOption[] {
  const q = clean(query).toLowerCase();
  if (!q) return options;
  return options.filter(o => o.label.toLowerCase().includes(q) || (groupLabel?.(o.group) ?? '').toLowerCase().includes(q));
}

/** The button's summary: the chips when few, else "N selected". */
export function summaryText(values: string[], placeholder: string, maxShown = 3): string {
  if (values.length === 0) return placeholder;
  if (values.length <= maxShown) return values.join(', ');
  return `${values.length} selected`;
}
