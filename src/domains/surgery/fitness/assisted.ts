/**
 * "Assisted analysis": a critical second opinion on the rules-based fitness
 * assessment from the server AI proxy (/api/ai-chat). Pure builders and parser
 * here; the call itself is in assistedClient.ts.
 *
 * Privacy. The payload is built WITHOUT identifiers: age band and sex only, no
 * name, hospital number, phone, address or date of birth; dates become "days
 * ago". It is then scrubbed with the scribe's safety net (scrubCaseText), and
 * the reply is re-identified on this device only. HIV details go only when the
 * clinician leaves "include HIV details" on (NDPA 2023: sensitive data).
 * The reply is shown apart from the rules-based assessment and never replaces it.
 */
import type { FitnessAssessment, FitnessInputs } from './types';
import { LAB_META } from './context';
import { HIV_TEXT, stripHiv } from './note';
import { ageInDays } from './calculators';
import type { LabKey } from './types';

export const ASSISTED_SYSTEM = `You are a senior peri-operative physician giving a critical second opinion on a rules-based pre-operative fitness assessment from a surgical EMR in Nigeria (private plastic and reconstructive surgery practice; adults and children; sickle cell disease, diabetes, hypertension, HIV and malnutrition are common).

You receive DE-IDENTIFIED JSON: age band and sex, the planned procedure and anaesthesia, recorded conditions and medicines, results with their age in days, the confirmed ECG / Doppler findings, and "engine": the app's rules-based assessment (overall verdict, each domain with its findings, recommendations and citations).

Rules:
- Be critical. For EACH engine domain say whether you agree, partly agree or disagree, and why, citing current international guidance (ESC 2022, ACC/AHA 2024, ASA, CHEST 2022, ASRA, ASH, KDIGO, CPOC, ESPEN, WHO, NICE, BSH, IWGDF) by name and year.
- Never invent results, measurements or history. If a value is not in the data, say it is missing and what it would change.
- Point out anything the engine missed, and optimisation steps with timing.
- Respect the patient's age group: never apply adult thresholds to a child.
- Do not repeat identifiers (there are none). Write in plain clinical English.

Return ONE JSON object:
{
 "overall": {"agree": "agree|partly|disagree", "verdict": "proceed|proceed_with_precautions|optimise|postpone", "reason": "..."},
 "domains": [{"id": "<engine domain id>", "agree": "agree|partly|disagree", "comment": "..."}],
 "missed": ["..."],
 "optimisation": ["..."],
 "improvedNote": "a complete, well-written pre-operative fitness note (plain text, headed sections)",
 "caveats": ["..."]
}`;

export interface AssistedResult {
  overall: { agree: 'agree' | 'partly' | 'disagree'; verdict: string; reason: string } | null;
  domains: { id: string; agree: 'agree' | 'partly' | 'disagree'; comment: string }[];
  missed: string[];
  optimisation: string[];
  improvedNote: string;
  caveats: string[];
}

const ageBandText = (ageDays: number | null) => {
  if (ageDays == null) return 'age not recorded';
  const y = ageDays / 365.25;
  if (ageDays < 28) return 'neonate (<28 days)';
  if (y < 1) return `infant ${Math.floor(ageDays / 30.44)} months`;
  if (y < 18) return `child ${Math.floor(y)} years`;
  return `adult ${Math.floor(y / 5) * 5}–${Math.floor(y / 5) * 5 + 4} years`;
};

/** The JSON sent. Pure; no identifiers by construction. */
export function buildAssistedPayload(i: FitnessInputs, a: FitnessAssessment, opts: { includeHiv: boolean }) {
  const keep = (xs: string[]) => (opts.includeHiv ? xs : stripHiv(xs));
  const labs: Record<string, string> = {};
  for (const [k, d] of Object.entries(i.labs) as [LabKey, NonNullable<FitnessInputs['labs'][LabKey]>][]) {
    if (!opts.includeHiv && (k === 'cd4' || k === 'viralLoad')) continue;
    const ago = ageInDays(d.at, i.now);
    labs[LAB_META[k].label] = `${d.value} ${d.unit ?? LAB_META[k].unit}${ago != null ? ` (${ago} days ago)` : ''}${d.source === 'clinician' ? ' [entered by clinician]' : ''}`;
  }
  const conditions = Object.entries(i.conditions).filter(([id, f]) => f?.present && (opts.includeHiv || !['hiv'].includes(id))).map(([id]) => id);
  return {
    patient: { age: ageBandText(i.patient.ageDays), sex: i.patient.sex ?? 'not recorded', weightKg: i.patient.weightKg?.value ?? null, heightCm: i.patient.heightCm?.value ?? null, pregnant: i.patient.pregnant ?? null, gestationAtBirthWeeks: i.patient.gestationAtBirthWeeks ?? null },
    procedure: { ...i.procedure, profileSource: undefined },
    conditions,
    diagnoses: keep(i.diagnoses),
    medicines: keep(i.medications.map(m => m.name)),
    allergies: i.allergies,
    labs,
    vitals: Object.fromEntries(Object.entries(i.vitals).map(([k, d]) => [k, d?.value])),
    functional: i.functional,
    bleedingHistory: i.bleeding,
    sickle: i.conditions.sickleCell?.present ? { ...i.sickle, genotype: i.sickle.genotype?.value ?? null } : undefined,
    hiv: opts.includeHiv && i.conditions.hiv?.present ? { onArt: i.hiv.onArt, regimen: i.hiv.regimen, opportunisticInfection: i.hiv.opportunisticInfection } : undefined,
    nutrition: i.nutrition,
    ecg: i.ecg ? { ...i.ecg, image: undefined, confirm: undefined } : undefined,
    doppler: i.doppler ? { ...i.doppler, image: undefined, confirm: undefined } : undefined,
    foot: i.foot,
    engine: {
      verdict: a.verdict,
      urgencyNote: a.urgencyNote,
      numbers: a.numbers,
      domains: a.domains.filter(d => d.applicable && (opts.includeHiv || d.id !== 'hiv')).map(d => ({
        id: d.id, title: d.title, value: d.value, grade: d.grade, level: d.level,
        findings: keep(d.findings.map(f => `[${f.level}] ${f.text}`)),
        recommendations: keep(d.recommendations).slice(0, 8),
        missing: d.missing.map(m => m.label),
        notValidated: d.notValidated,
      })),
    },
  };
}

const s = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '');
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const agreeOf = (v: unknown): 'agree' | 'partly' | 'disagree' => (v === 'agree' || v === 'disagree' ? v : 'partly');

/** Parse and bound the reply; anything malformed becomes empty, never an exception. */
export function parseAssisted(raw: string): AssistedResult | null {
  let j: Record<string, unknown> | null = null;
  try { j = JSON.parse(raw.replace(/^```(?:json)?\s*|\s*```$/g, '')); } catch { const m = raw.match(/\{[\s\S]*\}/); if (m) { try { j = JSON.parse(m[0]); } catch { j = null; } } }
  if (!j || typeof j !== 'object') return null;
  const o = j.overall as Record<string, unknown> | undefined;
  return {
    overall: o ? { agree: agreeOf(o.agree), verdict: s(o.verdict, 40), reason: s(o.reason, 2000) } : null,
    domains: arr(j.domains).slice(0, 30).map(d => { const x = d as Record<string, unknown>; return { id: s(x.id, 40), agree: agreeOf(x.agree), comment: s(x.comment, 1500) }; }).filter(d => d.id),
    missed: arr(j.missed).map(x => s(x, 600)).filter(Boolean).slice(0, 15),
    optimisation: arr(j.optimisation).map(x => s(x, 600)).filter(Boolean).slice(0, 15),
    improvedNote: s(j.improvedNote, 12000),
    caveats: arr(j.caveats).map(x => s(x, 600)).filter(Boolean).slice(0, 10),
  };
}

/** The failure text without naming the provider (the UI says "Assisted analysis"). */
export function assistedFailureText(reason: string): string {
  return reason.replace(/Claude|Anthropic|ANTHROPIC_API_KEY/gi, m => (/key/i.test(m) ? 'the server AI key' : 'assisted analysis'));
}

/** True when an outgoing text mentions HIV although the clinician excluded it (a guard for tests and the client). */
export const leaksHiv = (text: string) => HIV_TEXT.test(text);
