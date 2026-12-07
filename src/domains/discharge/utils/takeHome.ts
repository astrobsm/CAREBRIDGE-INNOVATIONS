/**
 * Take-home medicines from what the patient is on now (loadMedContext's
 * current list: prescriptions, the medication chart, the treatment plan,
 * drug history), as lines for the discharge form. Nothing is decided for the
 * doctor: each line still needs its take-home duration and can be edited or
 * removed.
 */
import type { CurrentMed } from '../../mdt/currentMeds';

export interface TakeHomeLine {
  name: string;
  dose: string;
  route: string;
  frequency: string;
  duration: string;
  purpose: string;
  isNew: boolean;
  specialInstructions?: string;
}

const ROUTE_WORDS: Array<[RegExp, string]> = [
  [/^(po|oral|by mouth|per os)$/i, 'Oral'],
  [/^(iv|intravenous)$/i, 'IV'],
  [/^(im|intramuscular)$/i, 'IM'],
  [/^(sc|s\/c|subcut|subcutaneous)$/i, 'SC'],
  [/^(top|topical|cream|ointment)$/i, 'Topical'],
  [/^(inh|inhaled|inhaler|nebulised|nebulized)$/i, 'Inhaled'],
  [/^(pr|rectal)$/i, 'Rectal'],
  [/^(sl|sublingual)$/i, 'Sublingual'],
];

/** The form's route list spelling, or the route as written. Blank → Oral. */
export function formRoute(route: string | undefined): string {
  const r = (route || '').trim();
  if (!r) return 'Oral';
  for (const [re, label] of ROUTE_WORDS) if (re.test(r)) return label;
  return r;
}

const FREQ_WORDS: Array<[RegExp, string]> = [
  [/^(od|once daily|daily|once a day|qd|nocte? ?once)$/i, 'Once daily'],
  [/^(bd|bid|twice daily|twice a day|12 ?hourly|every 12 hours|q12h)$/i, 'Twice daily'],
  [/^(tds|tid|three times daily|thrice daily|8 ?hourly|every 8 hours|q8h)$/i, 'Three times daily'],
  [/^(qds|qid|four times daily|6 ?hourly|every 6 hours|q6h)$/i, 'Four times daily'],
  [/^(prn|as needed|when required|as required)$/i, 'As needed'],
  [/^(nocte|at night|at bedtime|on)$/i, 'At bedtime'],
];

/** The form's frequency spelling, or the frequency as written. */
export function formFrequency(freq: string | undefined): string {
  const f = (freq || '').trim();
  if (!f) return '';
  for (const [re, label] of FREQ_WORDS) if (re.test(f)) return label;
  return f;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Lines for the medicines not already on the form (matched by name).
 * Duration stays blank on purpose: the take-home course is the doctor's call.
 */
export function takeHomeFromCurrent(current: CurrentMed[], alreadyOnForm: string[]): TakeHomeLine[] {
  const seen = new Set(alreadyOnForm.map(norm).filter(Boolean));
  const out: TakeHomeLine[] = [];
  for (const m of current) {
    const key = norm(m.drug || '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({
      name: m.drug.trim(),
      dose: (m.dose || '').trim(),
      route: formRoute(m.route),
      frequency: formFrequency(m.frequency),
      duration: '',
      purpose: (m.indication || '').trim(),
      isNew: false,
    });
  }
  return out;
}
