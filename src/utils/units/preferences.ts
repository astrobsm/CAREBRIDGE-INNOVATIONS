/**
 * The unit each analyte is typed in, remembered on this device (one choice
 * per analyte, shared by every calculator and form). Default: the canonical
 * SI unit, which is what most Nigerian laboratories report.
 *
 * Only the CHOICE of unit is stored here; values are never stored in it.
 * localStorage, so it works offline and needs no database column.
 */
import { ANALYTE_UNITS, canonicalUnit, unitDef, type AnalyteId } from './analytes';

export const UNIT_PREFS_KEY = 'carebridge.unitPrefs.v1';

type Prefs = Partial<Record<AnalyteId, string>>;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readUnitPrefs(store: Storage | null = storage()): Prefs {
  try {
    const raw = store?.getItem(UNIT_PREFS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** The remembered unit for an analyte (canonical when none, or when the remembered one is no longer offered). */
export function preferredUnit(a: AnalyteId, store: Storage | null = storage()): string {
  const u = readUnitPrefs(store)[a];
  return (u && unitDef(a, u)?.id) || canonicalUnit(a);
}

export function setPreferredUnit(a: AnalyteId, unit: string, store: Storage | null = storage()): void {
  const def = unitDef(a, unit);
  if (!def || !store) return;
  try {
    store.setItem(UNIT_PREFS_KEY, JSON.stringify({ ...readUnitPrefs(store), [a]: def.id }));
  } catch { /* storage full or unavailable: the choice is not remembered */ }
}

/** Every analyte's preferred unit. */
export const allPreferredUnits = (store: Storage | null = storage()): Record<AnalyteId, string> =>
  Object.fromEntries((Object.keys(ANALYTE_UNITS) as AnalyteId[]).map(a => [a, preferredUnit(a, store)])) as Record<AnalyteId, string>;
