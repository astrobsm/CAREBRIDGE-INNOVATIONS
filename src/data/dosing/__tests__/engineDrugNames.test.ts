/**
 * Every drug name a suggestion engine can emit resolves in the dosing
 * database through drugRecord(): the lookup the prescribe form uses for the
 * dose suggestion (medications/autofill.ts recordForLine), so a suggested
 * medicine never arrives on a prescription without its dosing.
 *
 * Engines walked:
 *   - the clerking plan condition rules (src/domains/clinical/clerkingPlan/conditions/*.ts):
 *     every string literal in a `drug:` value, both sides of any ternary
 *   - the post-op care plan suggestions (post-op-care/services/carePlanMeds.ts carePlanSuggestions)
 *   - the quick prescription packs (medications/packs/quickPacks.ts)
 *
 * A name that does not resolve must be in one of the lists below, with why.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { drugRecord } from '..';
import { carePlanSuggestions } from '../../../domains/post-op-care/services/carePlanMeds';
import { packDrugNames } from '../../../domains/medications/packs/quickPacks';
import type { RiskPoint } from '../../../domains/riskScores/riskAssessments';

const CONDITIONS = resolve(__dirname, '../../../domains/clinical/clerkingPlan/conditions');

/** Every string literal in every `drug:` of a plan medication (medication: { drug: … } or med('id', { drug: … })). */
function conditionDrugNames(): Array<{ file: string; name: string }> {
  const out: Array<{ file: string; name: string }> = [];
  for (const file of readdirSync(CONDITIONS).filter(f => f.endsWith('.ts')).sort()) {
    const src = readFileSync(resolve(CONDITIONS, file), 'utf8');
    for (const m of src.matchAll(/(?:medication:\s*\{|med\(\s*'[^']+',\s*\{)\s*drug:\s*([\s\S]*?),\s*dose:/g)) {
      for (const q of m[1].matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)) out.push({ file, name: (q[1] ?? q[2]).replace(/\\(.)/g, '$1') });
    }
  }
  return out;
}

/**
 * Plan lines that are not one medicine: an instruction, a choice between two
 * drugs or a combination. The prescriber picks each drug; no single dosing
 * record applies. For a combination, the parts that ARE in the database.
 */
const NOT_ONE_DRUG: Record<string, string[]> = {
  'No antibiotic': [],
  'Alternative per local guideline (penicillin allergy)': [],
  'Broad-spectrum IV antibiotic per local guideline': [],
  'Broad-spectrum IV antibiotic per local guideline (e.g. ceftriaxone + metronidazole, or piperacillin-tazobactam)': ['Ceftriaxone', 'Metronidazole', 'Piperacillin-Tazobactam'],
  'Broad-spectrum IV antibiotic per local guideline (e.g. Ceftriaxone 2 g daily ± Metronidazole; Piperacillin-Tazobactam if hospital-acquired)': ['Ceftriaxone', 'Metronidazole', 'Piperacillin-Tazobactam'],
  'Broad-spectrum IV antibiotics + clindamycin, per local guideline': ['Clindamycin'],
  'Antibiotic prophylaxis per local guideline (e.g. cefuroxime + metronidazole, or co-amoxiclav)': ['Cefuroxime', 'Metronidazole', 'Co-amoxiclav'],
  'Systemic antibiotic per local guideline (cover the likely organisms of the operation)': [],
  'Non-sedating antihistamine (by age) and emollient': [],
  'Maintenance IV fluid with dextrose (per local paediatric guideline)': [],
  'Cefuroxime (non-severe penicillin allergy) or clindamycin (severe allergy)': ['Cefuroxime', 'Clindamycin'],
  'Cefuroxime / ceftriaxone (covers Kingella and Staphylococcus under 4) — per local guideline': ['Cefuroxime', 'Ceftriaxone'],
  'Tetanus toxoid-containing vaccine + human tetanus immunoglobulin': ['Tetanus toxoid-containing vaccine', 'Tetanus Immunoglobulin'],
  'Ceftriaxone + metronidazole (per local guideline)': ['Ceftriaxone', 'Metronidazole'],
  'Amoxicillin + Clarithromycin': ['Amoxicillin', 'Clarithromycin'],
  'Amoxicillin-Clavulanate + Clarithromycin': ['Amoxicillin-Clavulanate', 'Clarithromycin'],
  'Ceftriaxone + Azithromycin': ['Ceftriaxone', 'Azithromycin'],
  'Ceftriaxone (or Cefotaxime) + Human Albumin 20%': ['Ceftriaxone', 'Cefotaxime', 'Human Albumin 20%'],
  'RHZE (Fixed Dose) then RH (Fixed Dose)': ['RHZE (Fixed Dose)', 'RH (Fixed Dose)'],
};

/** Medicines the dosing database does not have. Kept in the plan (removing them leaves a clinical gap). */
const NOT_IN_DB: Record<string, string> = {
  // not in dosing DB — owner to supply
  Oxygen: 'Carbon monoxide poisoning: 100% oxygen. Not a dosing record.',
  // not in dosing DB — owner to supply
  Pentoxifylline: 'Venous leg ulcer adjunct.',
  // not in dosing DB — owner to supply
  'Anti-D Immunoglobulin': 'Rhesus-negative mother.',
  // not in dosing DB — owner to supply
  'Ribavirin (IV) per the NCDC protocol': 'Lassa fever.',
  // not in dosing DB — owner to supply (topical diltiazem / GTN; the database has the oral forms only)
  'Diltiazem 2% ointment (or GTN 0.2–0.4% ointment)': 'Anal fissure.',
  // not in dosing DB — owner to supply (clofazimine; rifampicin and dapsone are in it)
  'Rifampicin + Clofazimine + Dapsone (WHO MDT blister pack)': 'Leprosy multidrug therapy.',
  // not in dosing DB — owner to supply (terlipressin)
  'Terlipressin + prophylactic antibiotic (e.g. ceftriaxone) per local guideline': 'Variceal bleeding.',
};

describe('clerking plan conditions: every drug name resolves in the dosing database', () => {
  const found = conditionDrugNames();
  const names = [...new Set(found.map(f => f.name))];

  it('walks the condition files (sanity: the scan finds the plan medicines)', () => {
    expect(found.length).toBeGreaterThanOrEqual(110);
    expect(names).toContain('Paracetamol');
    expect(names).toContain('Tetanus toxoid-containing vaccine');
  });

  it('each name resolves through drugRecord, or is listed with why', () => {
    const unresolved = names.filter(n => !drugRecord(n) && !(n in NOT_ONE_DRUG) && !(n in NOT_IN_DB));
    expect(unresolved, `Fix the name, add an alias, or list it here:\n${unresolved.join('\n')}`).toEqual([]);
  });

  it('the parts of each combination resolve', () => {
    for (const [line, parts] of Object.entries(NOT_ONE_DRUG)) for (const p of parts) expect(drugRecord(p), `${line} → ${p}`).toBeTruthy();
  });

  it('no stale entries: every listed name is still emitted, and still does not resolve', () => {
    for (const n of [...Object.keys(NOT_ONE_DRUG), ...Object.keys(NOT_IN_DB)]) {
      expect(names, n).toContain(n);
      expect(drugRecord(n), n).toBeUndefined();
    }
  });

  it('names fixed in this change resolve to the right record', () => {
    expect(drugRecord('Tetanus toxoid-containing vaccine')?.name).toBe('Tetanus Toxoid');
    expect(drugRecord('Clotrimazole 1% cream')?.name).toBe('Clotrimazole');
    expect(drugRecord('Clindamycin (penicillin allergy; or as microbiology advises)')?.name).toBe('Clindamycin');
    expect(drugRecord('Ceftriaxone (Salmonella and Staphylococcus cover in sickle cell disease; per local guideline)')?.name).toBe('Ceftriaxone');
  });
});

describe('post-op care plan suggestions resolve in the dosing database', () => {
  it('paracetamol, tramadol and enoxaparin (Caprini high)', () => {
    const caprini: RiskPoint = { id: 'r1', type: 'caprini', at: '2026-12-01T08:00:00.000Z', day: '2026-12-01', score: 6, band: 'very_high' } as RiskPoint;
    const list = carePlanSuggestions({ patient: { id: 'p-fict-1' }, schedule: [], dosing: { ageYears: 45, weightKg: 70 }, caprini });
    expect(list.map(s => s.role)).toEqual(['analgesic', 'rescue', 'vte']);
    for (const s of list) expect(drugRecord(s.line.name), s.line.name).toBeTruthy();
  });
});

describe('quick prescription packs resolve in the dosing database', () => {
  it('every pack drug', () => {
    for (const n of packDrugNames()) expect(drugRecord(n), n).toBeTruthy();
  });
});
