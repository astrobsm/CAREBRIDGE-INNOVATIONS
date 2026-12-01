/**
 * The integrity of the structured dosing data (src/data/dosing/*.ts): every
 * record complete, every frequency one the medication chart can schedule,
 * every duration and maximum readable, one record per medicine, every
 * category filled, and nothing the old catalogue offered lost.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CATALOGUE_CATEGORIES, DRUG_RECORDS, drugKey, drugRecord, recordsInCategory, type ChildDosing, type DrugRecord, type RouteDosing, type WeightDose } from '..';
import { ROUTE_LABELS } from '../routes';
import { durationDays, frequencyCode, parseDose } from '../../../domains/mdt/medParse';
import { chartSchedule } from '../../../domains/mdt/prescription';

const legacy = JSON.parse(readFileSync(join(process.cwd(), 'src/data/dosing/__tests__/legacyCatalogue.json'), 'utf8')) as Array<[string, string]>;

/** Every frequency text a record can put on a prescription line. */
function frequenciesOf(r: RouteDosing): string[] {
  const child = (c?: ChildDosing) => [c?.frequency, ...(c?.bands ?? []).map(b => b.frequency)];
  const uses = Object.values(r.byCategory ?? {});
  return [r.adult.frequency, ...(r.frequencies ?? []), ...child(r.child), ...uses.flatMap(u => [u?.adult?.frequency, ...child(u?.child)])]
    .filter((f): f is string => !!f);
}
function durationsOf(r: RouteDosing): string[] {
  const uses = Object.values(r.byCategory ?? {});
  return [r.adult.duration, r.child?.duration, ...uses.flatMap(u => [u?.adult?.duration, u?.child?.duration])].filter((d): d is string => !!d);
}
const tiers = (w?: WeightDose | WeightDose[]) => (w ? (Array.isArray(w) ? w : [w]) : []);
const everyRoute = (f: (d: DrugRecord, r: RouteDosing) => void) => { for (const d of DRUG_RECORDS) for (const r of d.routes) f(d, r); };

describe('each dosing record', () => {
  it('has a name, a generic name, a valid category, a route and instructions', () => {
    for (const d of DRUG_RECORDS) {
      expect(d.name.trim(), JSON.stringify(d).slice(0, 80)).not.toBe('');
      expect(d.genericName.trim(), d.name).not.toBe('');
      expect(d.categories.length, d.name).toBeGreaterThan(0);
      for (const c of d.categories) expect(CATALOGUE_CATEGORIES as readonly string[], `${d.name}: ${c}`).toContain(c);
      expect(new Set(d.categories).size, `${d.name}: a category listed twice`).toBe(d.categories.length);
      expect(d.routes.length, d.name).toBeGreaterThan(0);
      expect(d.instructions.trim().length, `${d.name}: instructions`).toBeGreaterThan(10);
    }
  });

  it('uses only known routes, each once', () => {
    for (const d of DRUG_RECORDS) {
      for (const r of d.routes) expect(Object.keys(ROUTE_LABELS), `${d.name}: ${r.route}`).toContain(r.route);
      expect(new Set(d.routes.map(r => r.route)).size, `${d.name}: a route listed twice`).toBe(d.routes.length);
    }
  });

  it('gives an adult dose and frequency for every route', () => {
    everyRoute((d, r) => {
      expect(r.adult.dose.trim(), `${d.name} ${r.route}`).not.toBe('');
      expect(r.adult.frequency.trim(), `${d.name} ${r.route}`).not.toBe('');
    });
  });

  it('every frequency is one the medication chart reads and schedules', () => {
    everyRoute((d, r) => {
      for (const f of frequenciesOf(r)) {
        const code = frequencyCode(f);
        expect(code && code !== 'other' && code !== 'q2h', `${d.name} ${r.route}: "${f}" → ${code}`).toBe(true);
        const s = chartSchedule(f);
        expect(s.frequency, `${d.name} ${r.route}: "${f}"`).toBeTruthy();
        if (!['stat', 'prn'].includes(code as string)) expect(s.scheduledTimes.length, `${d.name} ${r.route}: "${f}" has no times`).toBeGreaterThan(0);
      }
    });
  });

  it('every duration is readable (or ongoing)', () => {
    everyRoute((d, r) => {
      for (const t of durationsOf(r)) {
        const ok = durationDays(t) != null || /ongoing|long[- ]term|until review/i.test(t);
        expect(ok, `${d.name} ${r.route}: duration "${t}"`).toBe(true);
      }
    });
  });

  it('every numeric maximum a day is readable', () => {
    everyRoute((d, r) => {
      const m = r.adult.maxDaily;
      if (!m || !/^\d/.test(m.trim())) return;
      const p = parseDose(m);
      expect(p.mg != null || p.units != null, `${d.name} ${r.route}: maxDaily "${m}"`).toBe(true);
    });
  });

  it("children's weight doses have a per-kg amount and a cap; bands and tiers are in order", () => {
    everyRoute((d, r) => {
      const uses = [r.child, ...Object.values(r.byCategory ?? {}).map(u => u?.child)];
      const adults = [r.adult, ...Object.values(r.byCategory ?? {}).map(u => u?.adult)];
      for (const w of [...uses.flatMap(c => tiers(c?.weight)), ...adults.flatMap(a => tiers(a?.weight))]) {
        expect(w.perKg != null || w.perKgPerDay != null, `${d.name} ${r.route}: weight dose without mg/kg`).toBe(true);
        expect(w.maxPerDose != null || w.maxPerDay != null, `${d.name} ${r.route}: weight dose without a cap`).toBe(true);
      }
      for (const c of uses) {
        for (const b of c?.bands ?? []) expect(b.minMonths < b.maxMonths, `${d.name} ${r.route}: band ${b.minMonths}-${b.maxMonths}`).toBe(true);
        for (const b of c?.weightBands ?? []) expect(b.minKg < b.maxKg, `${d.name} ${r.route}: weight band`).toBe(true);
        if (c?.avoid || c?.minAgeMonths != null) expect((c.avoidReason || '').length, `${d.name} ${r.route}: avoid without a reason`).toBeGreaterThan(5);
      }
    });
  });
});

describe('the bank as a whole', () => {
  it('one record per medicine: no name (or alias) used twice', () => {
    const seen = new Map<string, string>();
    for (const d of DRUG_RECORDS) {
      const k = drugKey(d.name);
      expect(seen.has(k), `${d.name} duplicates ${seen.get(k)}`).toBe(false);
      seen.set(k, d.name);
    }
    for (const d of DRUG_RECORDS) for (const a of d.aliases ?? []) {
      const owner = seen.get(drugKey(a));
      expect(!owner || owner === d.name, `${d.name}: alias "${a}" is the name of ${owner}`).toBe(true);
    }
  });

  it('all 30 categories have medicines', () => {
    expect(CATALOGUE_CATEGORIES).toHaveLength(30);
    for (const c of CATALOGUE_CATEGORIES) expect(recordsInCategory(c).length, c).toBeGreaterThan(0);
  });

  it('rifampicin is an antibiotic and an anti-TB drug (one record), never to be used alone as an antibiotic', () => {
    const r = drugRecord('Rifampicin')!;
    expect(r.categories).toEqual(expect.arrayContaining(['antibiotics', 'antituberculosis']));
    expect(DRUG_RECORDS.filter(d => drugKey(d.genericName) === 'rifampicin' || drugKey(d.name) === 'rifampicin')).toHaveLength(1);
    const asAntibiotic = r.routes[0].byCategory?.antibiotics?.instructions || '';
    expect(asAntibiotic).toMatch(/never alone/i);
  });

  it('metronidazole is in antibiotics and antiparasitics; wound topicals are in Topical Agents', () => {
    expect(drugRecord('Metronidazole')!.categories).toEqual(expect.arrayContaining(['antibiotics', 'antiparasitics']));
    for (const n of ['Silver Sulfadiazine Cream', 'Mupirocin Ointment', 'Fusidic Acid Cream', 'Povidone-Iodine']) {
      expect(drugRecord(n)?.categories, n).toContain('topicalAgents');
    }
  });

  it('keeps every medicine the old catalogue offered, in the same category', () => {
    for (const [cat, name] of legacy) {
      const r = drugRecord(name);
      expect(r, `${cat}: ${name} is missing`).toBeTruthy();
      expect(r!.categories as string[], `${name} is no longer in ${cat}`).toContain(cat);
    }
  });
});
