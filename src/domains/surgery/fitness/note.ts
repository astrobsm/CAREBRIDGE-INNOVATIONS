/**
 * The recommended pre-operative fitness note, written from the assessment.
 * Pure. The clinician edits it on the sheet before copying or saving.
 *
 * HIV: the HIV card and every line mentioning HIV, ART, CD4 or viral load are
 * left out unless `includeHiv` is set (the note in the record keeps them; a
 * shareable / patient-facing export drops them unless the clinician ticks it).
 */
import { CITATIONS } from './citations';
import { ANAESTHESIA_LABEL, GRADE_LABEL } from './procedure';
import { LEVEL_RANK, VERDICT_LABEL, type DomainResult, type FitnessAssessment, type FitnessInputs } from './types';
import { LAB_META } from './context';
import type { LabKey } from './types';

export const HIV_TEXT = /\b(HIV|antiretroviral|ART\b|CD4|viral load|ritonavir|cobicistat|efavirenz|dolutegravir|tenofovir|TDF|lopinavir|atazanavir|darunavir|nevirapine|cotrimoxazole prophylaxis|PEP)\b/i;

export const stripHiv = (lines: string[]) => lines.filter(l => !HIV_TEXT.test(l));

const KEY_LABS: LabKey[] = ['hb', 'plt', 'inr', 'aptt', 'fibrinogen', 'ddimer', 'creatinine', 'na', 'k', 'glucose', 'hba1c', 'albumin', 'crp', 'cd4', 'viralLoad', 'hbsPercent', 'ldl', 'tg'];

export function sexWord(s: string | null) { return s === 'male' ? 'male' : s === 'female' ? 'female' : 'sex not recorded'; }

export function ageWords(ageYears: number | null, ageDays: number | null): string {
  if (ageDays == null || ageYears == null) return 'age not recorded';
  if (ageDays < 28) return `${ageDays}-day-old`;
  if (ageYears < 2) return `${Math.floor(ageDays / 30.44)}-month-old`;
  return `${Math.floor(ageYears)}-year-old`;
}

export function buildFitnessNote(a: FitnessAssessment, i: FitnessInputs, opts: { includeHiv: boolean }): string {
  const L: string[] = [];
  const p = i.procedure;
  const keep = (xs: string[]) => (opts.includeHiv ? xs : stripHiv(xs));
  L.push('PRE-OPERATIVE SURGICAL FITNESS ASSESSMENT');
  L.push(`Patient: ${ageWords(a.ageYears, i.patient.ageDays)} ${sexWord(i.patient.sex)}${i.patient.weightKg ? `, ${i.patient.weightKg.value} kg` : ''}${a.numbers.bmi ? `, BMI ${a.numbers.bmi}` : ''}. Thresholds: ${a.ageBand}.`);
  L.push(`Planned: ${p.name || 'procedure not named'} — ${GRADE_LABEL[p.grade]} surgery, ${p.urgency}, under ${ANAESTHESIA_LABEL[p.anaesthesia].toLowerCase()} (bleeding risk ${p.bleedingRisk.replace('_', '/')}, ESC surgical risk ${p.cvRisk}).`);
  const dx = keep(i.diagnoses);
  if (dx.length) L.push(`Background: ${dx.join('; ')}.`);
  const labs = keep(KEY_LABS.filter(k => i.labs[k]).map(k => `${LAB_META[k].label} ${i.labs[k]!.value}${i.labs[k]!.unit ? ` ${i.labs[k]!.unit}` : ''}${i.labs[k]!.at ? ` (${i.labs[k]!.at!.slice(0, 10)})` : ''}`));
  if (labs.length) L.push(`Key results: ${labs.join('; ')}.`);
  if (i.vitals.sbp && i.vitals.dbp) L.push(`BP ${i.vitals.sbp.value}/${i.vitals.dbp.value}${i.vitals.hr ? `, HR ${i.vitals.hr.value}` : ''}${i.vitals.spo2 ? `, SpO₂ ${i.vitals.spo2.value}%` : ''}.`);
  L.push('');
  L.push(`OVERALL: ${VERDICT_LABEL[a.verdict].toUpperCase()}.`);
  if (a.urgencyNote) L.push(a.urgencyNote);
  const reasons = keep(a.reasons.filter(r => LEVEL_RANK[r.level] >= LEVEL_RANK.optimise).map(r => `- ${r.text}`));
  if (reasons.length) { L.push('Before surgery:'); L.push(...reasons); }
  L.push('');
  L.push('Assessment:');
  for (const d of a.domains) {
    if (!d.applicable || d.id === 'postop') continue;
    if (!opts.includeHiv && d.id === 'hiv') continue;
    const head = `${d.title}: ${[d.value, d.grade].filter(Boolean).join(' — ')}`;
    const fs = keep(d.findings.filter(f => f.level !== 'info' || d.id === 'asa').map(f => f.text));
    if (!d.value && !fs.length) continue;
    L.push(`- ${head}${fs.length ? `. ${fs.join(' ')}` : '.'}`);
  }
  const peri = keep(a.domains.filter(d => d.applicable && ['medicines', 'fasting', 'bleeding', 'vte', 'sickle', 'paediatric', 'respiratory'].includes(d.id) && (opts.includeHiv || d.id !== 'hiv')).flatMap(d => d.recommendations));
  if (peri.length) { L.push(''); L.push('Peri-operative plan:'); L.push(...peri.slice(0, 18).map(x => `- ${x}`)); }
  const post = a.domains.find(d => d.id === 'postop');
  if (post) {
    L.push('');
    L.push(`Post-operative: ${post.value}; ${post.grade}.`);
    L.push(...keep(post.recommendations).map(x => `- ${x}`));
  }
  if (a.monitoring.length) { L.push(''); L.push('Nutrition plan and monitoring:'); L.push(...keep(a.monitoring).map(x => `- ${x}`)); }
  if (a.missingEssential.length) { L.push(''); L.push(`Still needed: ${a.missingEssential.join(', ')}.`); }
  L.push('');
  L.push(`Rules-based assessment (${a.engineVersion}) against cited international guidance; to be checked and signed by the clinician.`);
  return L.join('\n');
}

/** Citations used anywhere in the assessment, for the PDF and the sheet. */
export function citationsUsed(a: FitnessAssessment, includeHiv: boolean): string[] {
  const ids = new Set<string>();
  for (const d of a.domains) { if (!d.applicable || (!includeHiv && d.id === 'hiv')) continue; for (const c of d.cites) ids.add(c); for (const f of d.findings) for (const c of f.cites) ids.add(c); }
  return [...ids].filter(id => CITATIONS[id]);
}

/**
 * The text that goes into a shareable / patient-facing export: the clinician's
 * edited note with every HIV line removed unless they ticked "include HIV".
 */
export function exportNoteText(note: string, includeHiv: boolean): string {
  if (includeHiv) return note;
  return note.split('\n').filter(l => !HIV_TEXT.test(l)).join('\n').replace(/\n{3,}/g, '\n\n');
}

export type { DomainResult };
