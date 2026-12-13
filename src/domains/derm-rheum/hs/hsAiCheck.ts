/**
 * Claude and the HS protocol. When hidradenitis is in the plan:
 *
 *   hsProtocolBrief   the protocol's staging, rules and dose table for
 *                     Claude's prompt (built from the same data the rules
 *                     engine uses, so the two cannot drift apart)
 *   hsCheckAiLines    Claude's medicine lines checked against the rules
 *                     plan: a medicine the engine excluded for this patient,
 *                     or a dose that differs from the protocol table, is
 *                     marked "not recommended" with the reason (Claude's
 *                     lines are out of the final plan unless accepted).
 *
 * Pure.
 */
import { HS_DRUGS, HS_PROTOCOL_LABEL, type HsDrugId } from './hsProtocol';
import type { PlanLine } from '../../clinical/clerkingPlan/types';

export const HS_CONDITION = 'hidradenitis';

const fmt = (id: HsDrugId) => {
  const d = HS_DRUGS[id].med;
  const tags = HS_DRUGS[id].tags?.length ? ` [${HS_DRUGS[id].tags!.join(', ').replace('off_label', 'off-label')}]` : '';
  return `- ${d.drug}: ${d.dose}, ${d.route}, ${d.frequency}${d.duration ? `, ${d.duration}` : ''}${tags}. ${d.cautions.join('; ')}`;
};

/** The protocol for Claude's prompt. */
export function hsProtocolBrief(): string {
  return `HIDRADENITIS SUPPURATIVA: follow the practice's ${HS_PROTOCOL_LABEL} (North American 2019, European S2k / EHSF 2024, BAD 2018; resource-limited setting).
Staging: Hurley per area (I nodules / abscesses without tunnels or scarring; II tunnels and scarring, widely separated; III diffuse or interconnected), overall = worst area. IHS4 = nodules + 2 × abscesses + 4 × draining tunnels (3 or less mild, 4–10 moderate, 11 or more severe). Plan category = the higher of the two; severe also for moderate disease failing 2 adequate systemic courses, or DLQI 11 or more despite treatment. The rules plan has already worked these out from the examination counts: use its numbers, never stage from a photo, and never invent counts.
Rules:
- Red flags first (sepsis, necrotising infection, Fournier's, thoughts of self-harm, Hb under 7, severe drug reaction: emergency; possible SCC, fistula, amyloidosis, lymphoedema, a teratogen in pregnancy, positive TB screen, ALT over 3 × ULN, moderate depression: urgent).
- Recommend only what the clerking says is available and affordable; otherwise the best available alternative, and say what is missing.
- Check every medicine against pregnancy, breastfeeding, age, weight, renal and liver function, G6PD, TB / HIV / hepatitis status, allergies and interacting drugs. Never propose one the rules plan marks NOT RECOMMENDED.
- Use ONLY the doses in the table below. A drug not in the table: write "specialist dosing required".
- No simple incision and drainage as definitive treatment: relief of a single fluctuant abscess only, and plan deroofing or excision at that site.
- Ladder: mild — topical clindamycin 12 weeks with a benzoyl peroxide wash, intralesional triamcinolone; moderate — doxycycline 12 weeks (stop topical clindamycin), then clindamycin + rifampicin 10–12 weeks, with deroofing / local excision in parallel; severe — biologic where available (TB, HBV, HCV, HIV screen first), otherwise the non-biologic severe pathway, and wide excision. One antibiotic course at a time; no continuous long-term antibiotics.
- Never rifampicin alone or in undiagnosed TB; it makes hormonal contraception unreliable and interacts with ART. G6PD before dapsone. Acitretin only for men or women who cannot conceive.
- Pregnancy: washes, topical clindamycin, intralesional triamcinolone, oral clindamycin, amoxicillin(-clavulanate), erythromycin / azithromycin, metformin, minor surgery and paracetamol are allowed; avoid tetracyclines, spironolactone, acitretin, rifampicin (unless essential), NSAIDs after 20 weeks.
- Review: new systemic treatment 4–6 weeks; rifampicin ALT at 4 weeks; biologic 4 weeks then 12–16 weeks; after a procedure 1–2 weeks; flare 1–2 weeks; stable 3–6 months. State off-label use and weak evidence.
Dose table (use only these):
${(Object.keys(HS_DRUGS) as HsDrugId[]).map(fmt).join('\n')}`;
}

// ── Checking Claude's medicines ────────────────────────────────────────────

/** How each protocol medicine is named in free text. */
const NAMES: Partial<Record<HsDrugId, RegExp>> = {
  doxycycline: /doxycyclin/i, lymecycline: /lymecyclin/i, minocycline: /minocyclin/i,
  clinda_rif: /rifampi/i, rif_moxi_metro: /moxifloxacin/i,
  amox_clav: /co-?amoxiclav|amoxicillin[\s-]*(\+|and|\/|-)?\s*clav|augmentin/i,
  metformin: /metformin/i, spironolactone: /spironolacton/i, zinc: /zinc/i,
  dapsone: /dapsone/i, acitretin: /acitretin/i, prednisolone: /prednisolon/i, ertapenem: /ertapenem/i,
  adalimumab: /adalimumab/i, secukinumab: /secukinumab/i, bimekizumab: /bimekizumab/i, infliximab: /infliximab/i,
  triamcinolone_il: /triamcinolon/i, paracetamol: /paracetamol|acetaminophen/i, ibuprofen: /ibuprofen/i,
};
/** Clindamycin is in several entries (topical, with rifampicin, for cellulitis). */
const CLINDA = /clindamycin/i;
const CLINDA_IDS: HsDrugId[] = ['clinda_topical', 'clinda_rif', 'clinda_cellulitis'];

type Amount = { lo: number; hi: number; perKg: boolean };
/** The mg amounts in a dose text ("1 g" → 1000; "50–150 mg" → a range; "0.5 mg/kg" → per kg). */
export function doseAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  const re = /(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?\s*(mg\/kg|mg|g)\b(?!\s*\/\s*mL)/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    const unit = m[3].toLowerCase();
    const k = unit === 'g' ? 1000 : 1;
    const lo = parseFloat(m[1]) * k, hi = (m[2] ? parseFloat(m[2]) : parseFloat(m[1])) * k;
    // "max 40 mg": anything up to it.
    const isMax = /max(?:imum)?\.?\s*$/i.test(text.slice(0, m.index));
    out.push({ lo: isMax ? 0 : lo, hi, perKg: unit === 'mg/kg' });
  }
  return out;
}
const within = (a: Amount, allowed: Amount[]) => allowed.some(b => b.perKg === a.perKg && a.lo >= b.lo - 1e-9 && a.hi <= b.hi + 1e-9);

/** Which protocol entries a medicine name refers to (a named combination wins over plain clindamycin). */
function entriesFor(name: string): HsDrugId[] {
  const ids = (Object.keys(NAMES) as HsDrugId[]).filter(id => NAMES[id]!.test(name));
  if (!ids.length && CLINDA.test(name)) return [...CLINDA_IDS];
  return ids;
}

/** Protocol medicines the rules plan excluded for this patient: drug id → reason. */
export function hsExcludedInRules(rules: PlanLine[]): Map<HsDrugId, string> {
  const out = new Map<HsDrugId, string>();
  for (const l of rules) {
    const med = /^med:hs_([a-z_]+)$/.exec(l.id);
    if (med && l.withheld) { out.set(med[1] as HsDrugId, l.withheld); continue; }
    const opt = /^proc:hs_opt_([a-z_]+)$/.exec(l.id);
    const why = / — not for this patient: (.+)$/.exec(l.text);
    if (opt && why) out.set(opt[1] as HsDrugId, why[1]);
  }
  return out;
}

/**
 * Claude's lines with protocol conflicts marked (withheld, with the reason).
 * A medicine is in conflict when EVERY protocol entry its name matches is
 * excluded for this patient, or when none of their doses allows the dose
 * Claude wrote (absolute doses against a per-kg entry are not judged).
 */
export function hsCheckAiLines(ai: PlanLine[], rules: PlanLine[]): PlanLine[] {
  const excluded = hsExcludedInRules(rules);
  return ai.map(l => {
    if (l.section !== 'medications' || !l.medication) return l;
    const ids = entriesFor(`${l.medication.drug} ${l.text}`);
    if (!ids.length) return l;
    const problems: string[] = [];
    const reasons = ids.map(id => excluded.get(id)).filter((x): x is string => !!x);
    if (reasons.length && reasons.length === ids.length) problems.push(`excluded for this patient — ${reasons[0]}`);
    const given = doseAmounts(l.medication.dose);
    if (given.length) {
      const allowed = ids.flatMap(id => doseAmounts(`${HS_DRUGS[id].med.drug} ${HS_DRUGS[id].med.dose}`));
      const judged = given.filter(a => allowed.some(b => b.perKg === a.perKg));
      const off = judged.filter(a => !within(a, allowed));
      if (off.length) problems.push(`dose differs from the protocol table (protocol: ${ids.map(id => `${HS_DRUGS[id].med.drug} ${HS_DRUGS[id].med.dose}`).join(' / ')})`);
    }
    if (!problems.length) return l;
    return { ...l, withheld: `${HS_PROTOCOL_LABEL}: ${problems.join('; ')}` };
  });
}
