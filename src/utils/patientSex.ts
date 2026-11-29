/**
 * The patient's sex in one spelling, whatever the spelling on the
 * record: registration saves 'male' / 'female', but older and imported
 * records carry 'Male', 'F', 'M' and the like (and some a 'sex' field). Read
 * strictly, those came out as 'not documented' in the clerking note.
 */
export function sexFromRecord(p: { gender?: unknown; sex?: unknown } | null | undefined): 'Male' | 'Female' | null {
  for (const v of [p?.gender, p?.sex]) {
    const t = String(v ?? '').trim().toLowerCase();
    if (!t) continue;
    if (t === 'f' || t.startsWith('female') || t === 'woman' || t === 'girl') return 'Female';
    if (t === 'm' || t.startsWith('male') || t === 'man' || t === 'boy') return 'Male';
  }
  return null;
}

