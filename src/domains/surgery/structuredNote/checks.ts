/**
 * The note's checks, computed in code (never left to the model). BLOCKING
 * problems stop the note being saved; ADVISORY ones are shown and the surgeon
 * may save anyway. Nothing here changes a value: a contradiction is reported,
 * never resolved.
 */
import type { NoteFields, NoteProblem, StructuredPostOpNote } from './types';
import { FIELD_BY_KEY } from './types';
import { vocabLabel } from './vocab';

const blank = (v: unknown) => v == null || (typeof v === 'string' && !v.trim()) || (Array.isArray(v) && v.length === 0);
const list = (n: NoteFields, k: string): string[] => (Array.isArray(n[k]) ? (n[k] as string[]) : []);
const label = (k: string) => FIELD_BY_KEY[k]?.label ?? k;

/** Multi-selects whose OTHER needs its paired text. */
export const OTHER_PAIRS: [string, string][] = [
  ['positions', 'positionOther'], ['incisionTypes', 'incisionOther'], ['haemostasisMethods', 'haemostasisOther'],
  ['closureMethods', 'closureOther'], ['dressingTypes', 'dressingOther'], ['positionRestrictions', 'positionRestrictionOther'],
  ['mobilisationRestrictions', 'mobilisationRestrictionOther'], ['woundMonitoring', 'woundMonitoringOther'],
  ['observations', 'observationsOther'], ['escalationTriggers', 'escalationOther'], ['vteMechanical', 'vteMechanicalOther'],
];

/** Single choices whose OTHER should be explained (advisory: not in the owner's blocking list). */
const SINGLE_OTHER_PAIRS: [string, string][] = [
  ['hairRemovalMethod', 'hairRemovalOther'], ['sutureMaterial', 'sutureMaterialOther'], ['analgesiaPlan', 'analgesiaOther'],
];

/** "At a set time" with no time: an instruction a nurse cannot act on. */
export const TIME_PAIRS: [string, string, string][] = [
  ['feedingTiming', 'AT_TIME', 'feedingAt'], ['oralMedicationTiming', 'AT_TIME', 'oralMedicationAt'],
  ['catheterAction', 'REMOVE_AT_TIME', 'catheterRemovalAt'], ['reviewTiming', 'AT_TIME', 'reviewAt'],
];

export function checkStructuredNote(s: StructuredPostOpNote): NoteProblem[] {
  const n = s.note;
  const out: NoteProblem[] = [];
  const block = (field: string, message: string) => out.push({ field, severity: 'blocking', message });
  const advise = (field: string, message: string) => out.push({ field, severity: 'advisory', message });

  // ---- BLOCKING ----
  if (blank(n.findings)) block('findings', 'Findings are empty. Write what was found, in your own words.');
  for (const [multi, other] of OTHER_PAIRS) {
    if (list(n, multi).includes('OTHER') && blank(n[other])) block(other, `${label(multi)}: "Other" is ticked; say what it was.`);
  }
  for (const [timing, at, when] of TIME_PAIRS) {
    if (n[timing] === at && blank(n[when])) block(when, `${label(timing)} is "${vocabLabel(at)}" but no time is given.`);
  }
  const vte = n.vtePlan;
  if ((vte === 'MECHANICAL' || vte === 'BOTH') && list(n, 'vteMechanical').length === 0) {
    block('vteMechanical', 'VTE plan includes mechanical prophylaxis; choose which (stockings, pneumatic, ...).');
  }
  if (vte === 'PHARMACOLOGICAL' || vte === 'BOTH') {
    if (blank(n.vteDrug)) block('vteDrug', 'VTE plan includes a drug; name the drug.');
    if (blank(n.vteDose)) block('vteDose', 'VTE plan includes a drug; give the dose.');
  }
  if ((n.antibioticPlan === 'THERAPEUTIC' || n.antibioticPlan === 'CONTINUE_PROPHYLAXIS') && blank(n.antibioticDrug)) {
    block('antibioticDrug', 'An antibiotic is to be given; name the drug.');
  }
  s.heldMedications.forEach((m, i) => {
    if (!blank(m.restartInstruction) && blank(m.drugName)) block(`heldMedications.${i}.drugName`, `Held medicine ${i + 1} has a restart instruction but no drug name.`);
    if (m.restartInstruction === 'AT_TIME' && blank(m.restartAt)) block(`heldMedications.${i}.restartAt`, `Held medicine ${i + 1}: restart "at a set time" but no time is given.`);
  });
  if (list(n, 'observations').length > 0 && blank(n.observationFrequency)) {
    block('observationFrequency', 'Observations are ordered; say how often (no single frequency is safe for every operation).');
  }
  const restr = list(n, 'positionRestrictions');
  if (restr.includes('LIMB_ELEVATED') && restr.includes('LIMB_DEPENDENT')) {
    block('positionRestrictions', 'The limb cannot be both elevated and dependent. Choose one.');
  }

  // ---- ADVISORY ----
  if (blank(vte)) advise('vtePlan', 'VTE plan is blank. "Not indicated" is a valid answer and worth recording as one.');
  if (list(n, 'escalationTriggers').length === 0 && blank(n.escalationNotes)) {
    advise('escalationTriggers', 'Nothing says when to call the doctor. Nurses read this section first.');
  }
  if (n.feedingTiming === 'NIL_BY_MOUTH' && n.oralMedicationTiming === 'IMMEDIATELY') {
    advise('oralMedicationTiming', 'Nil by mouth, but oral medicines start immediately. Check which is meant.');
  }
  if (n.feedingTiming === 'NIL_BY_MOUTH' && !blank(n.dietType)) {
    advise('dietType', 'Nil by mouth, but a diet is set. Check which is meant.');
  }
  if ((n.mobilisation === 'BED_REST' || n.mobilisation === 'BED_REST_UNTIL_REVIEW') && restr.includes('LIMB_DEPENDENT')
    && !list(n, 'mobilisationRestrictions').includes('LIMB_ELEVATION_MAINTAINED')) {
    advise('positionRestrictions', 'Bed rest with the limb dependent and no elevation. Check this is intended.');
  }
  s.drains.forEach((d, i) => {
    if (blank(d.site)) block(`drains.${i}.site`, `Drain ${i + 1}: give its site.`);
    if (blank(d.monitoring) && blank(d.removalCriteria)) advise(`drains.${i}`, `Drain ${i + 1} has no monitoring or removal plan (the drain still in at day nine).`);
    if (d.drainType === 'OTHER' && blank(d.drainTypeOther)) advise(`drains.${i}.drainTypeOther`, `Drain ${i + 1}: "Other" type; say what it is.`);
  });
  s.specimens.forEach((sp, i) => {
    if (blank(sp.label) || blank(sp.description)) block(`specimens.${i}`, `Specimen ${i + 1}: give a label and a description.`);
    if (sp.destination === 'OTHER' && blank(sp.destinationOther)) advise(`specimens.${i}.destinationOther`, `Specimen ${i + 1}: "Other" destination; say where it goes.`);
  });
  for (const [single, other] of SINGLE_OTHER_PAIRS) {
    if (n[single] === 'OTHER' && blank(n[other])) advise(other, `${label(single)}: "Other" is chosen; say what it was.`);
  }
  return out;
}

export const blockingProblems = (p: NoteProblem[]) => p.filter(x => x.severity === 'blocking');
