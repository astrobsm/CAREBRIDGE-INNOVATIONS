/** The structured note as text: PDF rows, and the legacy specimen list the lab-request code reads. */
import { format } from 'date-fns';
import { FIELDS, SECTIONS, type NoteValue, type Specimen, type StructuredPostOpNote } from './types';
import { vocabLabel } from './vocab';

export function showTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : format(d, 'dd/MM/yyyy HH:mm');
}

/** A value as words, or null when there is nothing to show. */
export function showValue(kind: string, v: NoteValue): string | null {
  if (v == null || v === '') return null;
  if (Array.isArray(v)) return v.length ? v.map(vocabLabel).join(', ') : null;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (kind === 'enum') return vocabLabel(String(v));
  if (kind === 'datetime') return showTime(String(v));
  return String(v);
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

export interface PdfSection { heading: string; rows: [string, string][] }

/** Every recorded value, section by section; blank fields are left out, not printed as "N/A". */
export function structuredNoteSections(s: StructuredPostOpNote, skip: string[] = [], opts: { omitSpecimens?: boolean } = {}): PdfSection[] {
  const out: PdfSection[] = [];
  for (const sec of SECTIONS) {
    const rows: [string, string][] = [];
    for (const fld of FIELDS.filter(x => x.section === sec.id && !skip.includes(x.key))) {
      // "Not recorded" hair removal is still a fact worth printing.
      const shown = showValue(fld.kind, s.note[fld.key] ?? null);
      if (shown) rows.push([fld.label, shown]);
    }
    if (sec.id === 'hair' && s.prepSteps.length) {
      s.prepSteps.forEach(p => rows.push([`Skin prep ${p.sequence}`, join(
        p.kind && vocabLabel(p.kind), p.agent && (p.agent === 'OTHER' ? p.agentOther : vocabLabel(p.agent)),
        p.dryingMethod && `dried: ${vocabLabel(p.dryingMethod)}`, p.site, p.notes,
      ) || '—']));
    }
    if (sec.id === 'closure') {
      s.drains.forEach((d, i) => rows.push([`Drain ${i + 1}`, join(
        d.drainType && (d.drainType === 'OTHER' ? d.drainTypeOther : vocabLabel(d.drainType)), d.site && `site: ${d.site}`,
        d.sizeFr && `${d.sizeFr} Fr`, d.suction && vocabLabel(d.suction), d.fixation && `fixed: ${d.fixation}`,
        d.monitoring && `monitor: ${d.monitoring}`, d.removalCriteria && `remove: ${d.removalCriteria}`,
      ) || '—']));
      if (!opts.omitSpecimens) s.specimens.forEach((sp, i) => rows.push([`Specimen ${i + 1}`, join(
        sp.label, sp.description, sp.site && `site: ${sp.site}`,
        sp.destination && `to: ${sp.destination === 'OTHER' ? sp.destinationOther : vocabLabel(sp.destination)}`,
      ) || '—']));
    }
    if (sec.id === 'oralMeds') {
      s.heldMedications.forEach((m, i) => rows.push([`Held medicine ${i + 1}`, join(
        m.drugName, m.previousDose && `was ${m.previousDose}`, m.reasonHeld && `held: ${m.reasonHeld}`,
        m.restartInstruction && `restart: ${m.restartInstruction === 'OTHER' ? m.restartOther : vocabLabel(m.restartInstruction)}`,
        m.restartAt && showTime(m.restartAt),
      ) || '—']));
    }
    if (rows.length) out.push({ heading: sec.orders ? `Orders: ${sec.title}` : sec.title, rows });
  }
  return out;
}

/** The legacy {type, site, notes} list (lab requests, older screens) from the structured specimens. */
export function legacySpecimens(list: Specimen[]): { type: string; site: string; notes: string }[] {
  const TYPE: Record<string, string> = {
    HISTOPATHOLOGY: 'histology', MICROBIOLOGY: 'mcs', CYTOLOGY: 'cytology', FROZEN_SECTION: 'frozen_section', BIOCHEMISTRY: 'biochemistry',
  };
  return list
    .filter(s => s.destination !== 'DISCARDED' && (s.label || s.description))
    .map(s => ({
      type: (s.destination && TYPE[s.destination]) || s.destinationOther || s.label || 'other',
      site: s.site ?? '',
      notes: [s.label, s.description].filter(Boolean).join(': '),
    }));
}

/** Older drafts kept specimens as {type, site, notes}: carry them into the structured list. */
export function specimensFromLegacy(list: { type: string; site: string; notes: string }[]): Specimen[] {
  const DEST: [RegExp, string][] = [[/histo|biopsy|tissue|excis/i, 'HISTOPATHOLOGY'], [/mcs|culture|swab|pus/i, 'MICROBIOLOGY'], [/cyto|fna/i, 'CYTOLOGY'], [/frozen/i, 'FROZEN_SECTION'], [/bioch/i, 'BIOCHEMISTRY']];
  return list.filter(s => s.type.trim() || s.site.trim()).map(s => {
    const dest = DEST.find(([re]) => re.test(s.type))?.[1] ?? null;
    return { label: s.type || null, description: s.notes || s.type || null, site: s.site || null, destination: dest, destinationOther: null };
  });
}

const lab = (v: unknown) => (typeof v === 'string' && v ? vocabLabel(v) : '');
const labs = (v: unknown) => (Array.isArray(v) ? (v as string[]).map(vocabLabel) : []);
const txtOf = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const sentence = (...parts: string[]) => parts.map(p => p.trim()).filter(Boolean).join('; ');

/**
 * The note's older free-text order fields (vital signs, position, diet, IV
 * fluids, drain and catheter care, monitoring), written from the structured
 * orders so older screens and the share summary read the same orders. Blank
 * when nothing was ordered: no default text is ever invented.
 */
export function legacyOrdersFrom(s: StructuredPostOpNote) {
  const n = s.note;
  const obs = [...labs(n.observations).filter(x => x !== 'Other'), txtOf(n.observationsOther)].filter(Boolean);
  const vitalSignsFrequency = sentence(obs.length ? `${obs.join(', ')}` : '', txtOf(n.observationFrequency));
  const position = sentence(
    lab(n.wardPosition) === 'Other' ? '' : lab(n.wardPosition),
    typeof n.headElevationDegrees === 'number' ? `head up ${n.headElevationDegrees}°` : '',
    [...labs(n.positionRestrictions).filter(x => x !== 'Other'), txtOf(n.positionRestrictionOther)].filter(Boolean).join(', '),
  );
  const dietInstructions = sentence(
    lab(n.feedingTiming), typeof n.feedingAt === 'string' && n.feedingAt ? `from ${showTime(n.feedingAt)}` : '', lab(n.dietType),
  );
  const ivFluids = sentence(lab(n.fluidPlan), txtOf(n.fluidType), txtOf(n.fluidRate), txtOf(n.fluidNotes));
  const drainCare = s.drains.map((d, i) => sentence(
    `Drain ${i + 1}${d.site ? ` (${d.site})` : ''}`, d.monitoring ? `monitor: ${d.monitoring}` : '', d.removalCriteria ? `remove: ${d.removalCriteria}` : '',
  )).join(' | ');
  const catheterCare = n.catheterPresent === false ? '' : sentence(
    txtOf(n.catheterType), lab(n.catheterAction),
    typeof n.catheterRemovalAt === 'string' && n.catheterRemovalAt ? showTime(n.catheterRemovalAt) : '', txtOf(n.catheterMonitoring),
  );
  const monitoringInstructions = [
    ...labs(n.woundMonitoring).filter(x => x !== 'Other'), txtOf(n.woundMonitoringOther),
    ...labs(n.escalationTriggers).filter(x => x !== 'Other').map(x => `Call the doctor: ${x.toLowerCase()}`),
    txtOf(n.escalationOther) ? `Call the doctor: ${txtOf(n.escalationOther)}` : '',
  ].filter(Boolean);
  return {
    vitalSignsFrequency, position, dietInstructions, monitoringInstructions,
    ivFluids: ivFluids || undefined, drainCare: drainCare || undefined, catheterCare: catheterCare || undefined,
  };
}
