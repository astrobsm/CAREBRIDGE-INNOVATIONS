/**
 * ECG and Doppler readings: only CONFIRMED findings reach the engine. Pure.
 *
 * A reading typed in by the clinician (measured by hand, or the machine's
 * printed interpretation) is the clinician's own and counts as confirmed. An
 * assisted (vision) reading is a draft: each field counts only once the
 * clinician has confirmed or edited it. A rejected or untouched draft field is
 * dropped, however confident the draft was.
 */
import type { DopplerField, DopplerLeg, DopplerReport, EcgField, EcgReading } from './types';

export const ECG_FIELDS: EcgField[] = ['rate', 'rhythm', 'prMs', 'qrsMs', 'qtMs', 'qtcMs', 'axis', 'avBlock', 'bundleBranchBlock', 'acuteIschaemia', 'oldInfarct', 'lvh', 'lvhStrain'];

export const ECG_FIELD_LABEL: Record<EcgField, string> = {
  rate: 'Rate (bpm)', rhythm: 'Rhythm', prMs: 'PR (ms)', qrsMs: 'QRS (ms)', qtMs: 'QT (ms)', qtcMs: 'QTc (ms)', axis: 'Axis',
  avBlock: 'AV block', bundleBranchBlock: 'Bundle branch block', acuteIschaemia: 'Acute ischaemia / injury pattern',
  oldInfarct: 'Old infarct (Q waves)', lvh: 'LVH', lvhStrain: 'LVH with strain',
};

const fieldCounts = (origin: 'manual' | 'machine' | 'assisted', state: string | undefined) =>
  origin !== 'assisted' ? state !== 'rejected' : state === 'confirmed' || state === 'edited';

/** The reading with every unconfirmed field removed (null when nothing is left). */
export function confirmedEcg(r: EcgReading | null | undefined): EcgReading | null {
  if (!r) return null;
  const out: EcgReading = { origin: r.origin, at: r.at, qtcMethod: r.qtcMethod, machineText: r.origin === 'machine' ? r.machineText : undefined, quality: r.quality };
  let any = false;
  for (const f of ECG_FIELDS) {
    const v = r[f];
    if (v == null || v === 'cannot_determine') continue;
    if (!fieldCounts(r.origin, r.confirm?.[f])) continue;
    (out as unknown as Record<string, unknown>)[f] = v;
    any = true;
  }
  return any || out.machineText ? out : null;
}

export function unconfirmedEcgFields(r: EcgReading | null | undefined): EcgField[] {
  if (!r || r.origin !== 'assisted') return [];
  return ECG_FIELDS.filter(f => r[f] != null && r[f] !== 'cannot_determine' && !fieldCounts(r.origin, r.confirm?.[f]));
}

/** QTc by Bazett and Fridericia from QT (ms) and rate (bpm). */
export function qtc(qtMs: number, rate: number): { bazett: number; fridericia: number } | null {
  if (!(qtMs > 0) || !(rate > 0)) return null;
  const rr = 60 / rate;
  return { bazett: Math.round(qtMs / Math.sqrt(rr)), fridericia: Math.round(qtMs / Math.cbrt(rr)) };
}

export function confirmedDoppler(r: DopplerReport | null | undefined): DopplerReport | null {
  if (!r) return null;
  const counts = (f: DopplerField) => fieldCounts(r.origin, r.confirm?.[f]);
  const out: DopplerReport = { origin: r.origin, at: r.at };
  if (r.right && counts('right')) out.right = withAbi(r.right);
  if (r.left && counts('left')) out.left = withAbi(r.left);
  if (r.conclusion && counts('conclusion')) out.conclusion = r.conclusion;
  return out.right || out.left || out.conclusion ? out : null;
}

/**
 * ABI from the pressures when it is not given: the LOWER of the dorsalis pedis
 * and posterior tibial pressures over the brachial (IWGDF 2023).
 * Non-compressible when ABI >1.3 (IWGDF 2023; ESC uses ≥1.40).
 */
export function withAbi(l: DopplerLeg): DopplerLeg {
  const ankle = [l.dpMmHg, l.ptMmHg].filter((v): v is number => v != null && v > 0);
  let abi = l.abi ?? null;
  if (abi == null && ankle.length && l.brachialMmHg) abi = Math.round((Math.min(...ankle) / l.brachialMmHg) * 100) / 100;
  let tbi = l.tbi ?? null;
  if (tbi == null && l.toePressureMmHg != null && l.brachialMmHg) tbi = Math.round((l.toePressureMmHg / l.brachialMmHg) * 100) / 100;
  return { ...l, abi, tbi, nonCompressible: l.nonCompressible || (abi != null && abi > 1.3) };
}
