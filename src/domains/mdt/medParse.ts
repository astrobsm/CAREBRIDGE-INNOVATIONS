/**
 * Reading the dose, route, frequency and duration as clinicians write them
 * ("1g", "500 mg", "15mg/kg", "bd", "8 hourly", "x5/7", "2/52"), so two
 * prescriptions of the same medicine can be compared. Pure.
 */

export interface ParsedDose {
  /** Milligrams per dose, when the dose is a mass. */
  mg?: number;
  /** mg per kg, when the dose was written per kilogram. */
  mgPerKg?: number;
  /** Units (insulin, heparin), when written in units. */
  units?: number;
}

const num = (s: string) => Number(s.replace(',', '.'));

/** "1g" → 1000 mg; "500 mg" → 500; "0.5 mg/kg" → mgPerKg 0.5; "10 units" → units 10. Ranges take the higher value. */
export function parseDose(raw?: string): ParsedDose {
  const s = (raw || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!s) return {};
  const range = '(\\d+(?:[.,]\\d+)?)(?:\\s*(?:-|–|to)\\s*(\\d+(?:[.,]\\d+)?))?';
  const perKg = s.match(new RegExp(`${range}\\s*(mg|mcg|µg|ug|g)\\s*/\\s*kg`));
  if (perKg) {
    const v = num(perKg[2] ?? perKg[1]);
    const unit = perKg[3];
    return { mgPerKg: unit === 'g' ? v * 1000 : unit === 'mg' ? v : v / 1000 };
  }
  const mass = s.match(new RegExp(`${range}\\s*(mg|mcg|µg|ug|microgram(?:s)?|g|gm|gram(?:s)?)\\b`));
  if (mass) {
    const v = num(mass[2] ?? mass[1]);
    const unit = mass[3];
    const mg = /^(g|gm|gram)/.test(unit) ? v * 1000 : unit === 'mg' ? v : v / 1000;
    return { mg: Math.round(mg * 1000) / 1000 };
  }
  const units = s.match(new RegExp(`${range}\\s*(iu|units?|u)\\b`));
  if (units) return { units: num(units[2] ?? units[1]) };
  return {};
}

/** Canonical frequency codes. */
export type FreqCode = 'stat' | 'od' | 'bd' | 'tds' | 'qds' | 'q4h' | 'q2h' | 'prn' | 'weekly' | 'nocte' | 'mane' | 'other';

const FREQ_RULES: Array<[RegExp, FreqCode]> = [
  [/\bstat\b|\bonce only\b|\bsingle dose\b/, 'stat'],
  [/\bprn\b|as needed|when needed|as required|if needed/, 'prn'],
  [/\bweekly\b|once a week|\/week/, 'weekly'],
  // \b before the number: "24 hourly" is once a day, not 4-hourly.
  [/\b(qds|qid)\b|four times|\b6[ -]?hourly|\bq6h\b|every 6 ?h(ours)?/, 'qds'],
  [/\b(tds|tid)\b|three times|thrice|\b8[ -]?hourly|\bq8h\b|every 8 ?h(ours)?/, 'tds'],
  [/\b(bd|bid)\b|twice|\b12[ -]?hourly|\bq12h\b|every 12 ?h(ours)?/, 'bd'],
  [/\bq4h\b|\b4[ -]?hourly|every 4 ?h(ours)?/, 'q4h'],
  [/\bq2h\b|\b2[ -]?hourly|every 2 ?h(ours)?/, 'q2h'],
  [/\bnocte\b|at night|at bedtime/, 'nocte'],
  [/\bmane\b|in the morning/, 'mane'],
  [/\b(od|qd|daily|once a day|once daily|24[ -]?hourly|q24h|every 24 ?h(ours)?)\b/, 'od'],
];

/** "8 hourly" → 'tds'; "twice daily" → 'bd'. Empty input → undefined. */
export function frequencyCode(raw?: string): FreqCode | undefined {
  const s = (raw || '').toLowerCase().trim();
  if (!s) return undefined;
  for (const [re, code] of FREQ_RULES) if (re.test(s)) return code;
  return 'other';
}

/** Doses a day for a frequency code (prn/stat/other: undefined). */
export const DOSES_PER_DAY: Partial<Record<FreqCode, number>> = { od: 1, nocte: 1, mane: 1, bd: 2, tds: 3, qds: 4, q4h: 6, q2h: 12 };

export type RouteCode = 'oral' | 'iv' | 'im' | 'sc' | 'pr' | 'sl' | 'topical' | 'inhaled' | 'eye' | 'ear' | 'nasal' | 'ng' | 'other';

const ROUTE_RULES: Array<[RegExp, RouteCode]> = [
  [/\b(po|oral(ly)?|by mouth|per os|tab(let)?s?|caps?(ule)?s?|syrup|susp(ension)?)\b/, 'oral'],
  [/\b(iv|intravenous(ly)?|i\.v\.?|infusion)\b/, 'iv'],
  [/\b(im|intramuscular(ly)?|i\.m\.?)\b/, 'im'],
  [/\b(sc|s\/c|subcut(aneous(ly)?)?|sub-cut)\b/, 'sc'],
  [/\b(pr|rectal(ly)?|suppos)/, 'pr'],
  [/\b(sl|sublingual(ly)?)\b/, 'sl'],
  [/\b(inh(aled|alation)?|neb(ulis(ed|ation))?|puffs?)\b/, 'inhaled'],
  [/\b(eye|ophthalmic|oc(ular)?)\b/, 'eye'],
  [/\b(ear|otic)\b/, 'ear'],
  [/\b(nasal|intranasal)\b/, 'nasal'],
  [/\b(ng|nasogastric|peg)\b/, 'ng'],
  [/\b(topical(ly)?|cream|ointment|gel|skin|apply)\b/, 'topical'],
];

export function routeCode(raw?: string): RouteCode | undefined {
  const s = (raw || '').toLowerCase().trim();
  if (!s) return undefined;
  for (const [re, code] of ROUTE_RULES) if (re.test(s)) return code;
  return 'other';
}

/**
 * A written duration in days: "5 days", "x5/7", "2/52" (weeks), "1/12" (months),
 * "2 weeks". Ongoing / until review / unknown → undefined.
 */
export function durationDays(raw?: string): number | undefined {
  const s = (raw || '').toLowerCase().trim();
  if (!s) return undefined;
  if (/ongoing|continue|indefinite|long[- ]term|for life|until review|till review/.test(s)) return undefined;
  let m = s.match(/(\d+)\s*\/\s*(7|52|12)\b/);
  if (m) return +m[1] * (m[2] === '7' ? 1 : m[2] === '52' ? 7 : 30);
  m = s.match(/(\d+)\s*(d|day|days)\b/);
  if (m) return +m[1];
  m = s.match(/(\d+)\s*(w|wk|wks|week|weeks)\b/);
  if (m) return +m[1] * 7;
  m = s.match(/(\d+)\s*(month|months|mo)\b/);
  if (m) return +m[1] * 30;
  return undefined;
}

/** Text compared without case, spaces or punctuation. */
export const sameText = (a?: string, b?: string) =>
  (a || '').toLowerCase().replace(/[^a-z0-9.]/g, '') === (b || '').toLowerCase().replace(/[^a-z0-9.]/g, '');

/** Two doses mean the same amount (numerically when both are masses / units). Either empty → not comparable (true). */
export function sameDose(a?: string, b?: string): boolean {
  if (!(a || '').trim() || !(b || '').trim()) return true;
  const x = parseDose(a), y = parseDose(b);
  if (x.mg != null && y.mg != null) return Math.abs(x.mg - y.mg) < 1e-6;
  if (x.mgPerKg != null && y.mgPerKg != null) return Math.abs(x.mgPerKg - y.mgPerKg) < 1e-6;
  if (x.units != null && y.units != null) return x.units === y.units;
  return sameText(a, b);
}

export function sameFrequency(a?: string, b?: string): boolean {
  if (!(a || '').trim() || !(b || '').trim()) return true;
  const x = frequencyCode(a), y = frequencyCode(b);
  if (x && y && x !== 'other' && y !== 'other') return x === y;
  return sameText(a, b);
}

export function sameRoute(a?: string, b?: string): boolean {
  if (!(a || '').trim() || !(b || '').trim()) return true;
  const x = routeCode(a), y = routeCode(b);
  if (x && y && x !== 'other' && y !== 'other') return x === y;
  return sameText(a, b);
}

/** "Amlodipine 5mg oral od for 7 days". */
export const medText = (x: { drug?: string; dose?: string; route?: string; frequency?: string; duration?: string }) =>
  [x.drug, x.dose, x.route, x.frequency, x.duration && `for ${x.duration}`].filter(Boolean).join(' ');
