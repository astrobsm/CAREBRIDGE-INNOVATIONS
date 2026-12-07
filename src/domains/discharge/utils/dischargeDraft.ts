/**
 * The discharge form's draft, kept on this device per admission, so the
 * take-home medicines, care plan and follow-up can be filled at different
 * times (each opened from the patient's Discharge sheet). Cleared once the
 * discharge summary is saved.
 */
const PREFIX = 'carebridge:discharge-draft:';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

interface Stored<T> { savedAt: number; values: Partial<T> }

function storage(): Storage | null {
  try { return typeof localStorage === 'undefined' ? null : localStorage; } catch { return null; }
}

/** The defaults with any saved draft over them (arrays replaced whole). */
export function loadDischargeDraft<T extends object>(admissionId: string, defaults: Partial<T>, now = Date.now()): Partial<T> {
  const ls = storage();
  if (!ls || !admissionId) return defaults;
  try {
    const raw = ls.getItem(PREFIX + admissionId);
    if (!raw) return defaults;
    const d = JSON.parse(raw) as Stored<T>;
    if (!d || typeof d !== 'object' || !d.values || now - (d.savedAt || 0) > MAX_AGE_MS) {
      ls.removeItem(PREFIX + admissionId);
      return defaults;
    }
    const out = { ...defaults } as Record<string, unknown>;
    for (const [k, v] of Object.entries(d.values)) {
      if (v === undefined || v === null) continue;
      out[k] = v;
    }
    return out as Partial<T>;
  } catch {
    return defaults;
  }
}

export function saveDischargeDraft<T extends object>(admissionId: string, values: Partial<T>, now = Date.now()): void {
  const ls = storage();
  if (!ls || !admissionId) return;
  try { ls.setItem(PREFIX + admissionId, JSON.stringify({ savedAt: now, values } satisfies Stored<T>)); } catch { /* full or blocked */ }
}

export function clearDischargeDraft(admissionId: string): void {
  const ls = storage();
  if (!ls || !admissionId) return;
  try { ls.removeItem(PREFIX + admissionId); } catch { /* ignore */ }
}
