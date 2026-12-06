/**
 * What accepting a link submission does, worked out without side effects so
 * the surgeon sees it before pressing Accept, and so it can be tested.
 *
 *   nurse         results merge into step 2's boxes: a box already holding a
 *                 DIFFERENT value is listed as a change (old → new), never
 *                 overwritten unseen; each vital-signs set becomes a
 *                 db.vitalSigns row with an id derived from the submission,
 *                 so accepting twice never doubles a row.
 *   anaesthetist  the review fills step 8 and is saved as the pre-anaesthetic
 *                 review, with who reviewed it (name, phone, via the link) in
 *                 the notes.
 */
import { v5 as uuidv5 } from 'uuid';
import type { VitalSigns } from '../../types';
import { RESULT_FIELDS, type AnaesthetistPayload, type LinkVitals, type NursePayload } from './types';

const NAMESPACE = '3c9b8f0e-6a2d-4d1f-8b7e-5e4a2c1d9f60';
export const derivedId = (submissionId: string, what: string, i = 0) => uuidv5(`${submissionId}:${what}:${i}`, NAMESPACE);

const LABEL = new Map(RESULT_FIELDS.map(f => [f.key, `${f.group}: ${f.label}`]));

export interface ResultChange { key: string; label: string; from: string; to: string }

export function mergeResults<T extends Record<string, string>>(current: T, incoming: Record<string, string> | undefined): { next: T; added: ResultChange[]; changed: ResultChange[] } {
  const next = { ...current } as Record<string, string>;
  const added: ResultChange[] = [];
  const changed: ResultChange[] = [];
  for (const [key, raw] of Object.entries(incoming ?? {})) {
    if (!LABEL.has(key)) continue;
    const to = String(raw).trim();
    if (!to) continue;
    const from = String(current[key] ?? '').trim();
    if (from === to) continue;
    const row = { key, label: LABEL.get(key)!, from, to };
    // A unit on its own is not a result; it follows the values it belongs to.
    if (from && !['glucoseUnit', 'creatinineUnit'].includes(key)) changed.push(row); else added.push(row);
    next[key] = to;
  }
  return { next: next as T, added, changed };
}

/** Within the 48 hours before the link's last submission time (a little slack for clocks). */
export function vitalsOutsideWindow(vitals: LinkVitals[], submittedAt: Date): LinkVitals[] {
  const end = submittedAt.getTime() + 15 * 60_000;
  const start = submittedAt.getTime() - 48 * 3_600_000 - 15 * 60_000;
  return vitals.filter(v => { const t = Date.parse(v.at); return !(t >= start && t <= end); });
}

export function vitalRows(submissionId: string, patientId: string, vitals: LinkVitals[], recordedBy: string, reviewerName: string): VitalSigns[] {
  return vitals.map((v, i) => ({
    id: derivedId(submissionId, 'vitals', i),
    patientId,
    // Missing values are 0, as the rest of the app stores an untaken vital.
    temperature: v.temperature ?? 0,
    pulse: v.pulse ?? 0,
    heartRate: v.pulse,
    respiratoryRate: v.respiratoryRate ?? 0,
    bloodPressureSystolic: v.systolic ?? 0,
    bloodPressureDiastolic: v.diastolic ?? 0,
    oxygenSaturation: v.spo2 ?? 0,
    painScore: v.pain,
    notes: [`Entered by ${reviewerName} (nurse) through the surgery link`, v.note].filter(Boolean).join(' — '),
    recordedBy,
    recordedAt: new Date(v.at),
  }));
}

export function vitalsLine(v: LinkVitals): string {
  const parts: string[] = [];
  if (v.systolic != null || v.diastolic != null) parts.push(`BP ${v.systolic ?? '?'}/${v.diastolic ?? '?'}`);
  if (v.pulse != null) parts.push(`P ${v.pulse}`);
  if (v.temperature != null) parts.push(`T ${v.temperature}°C`);
  if (v.respiratoryRate != null) parts.push(`RR ${v.respiratoryRate}`);
  if (v.spo2 != null) parts.push(`SpO₂ ${v.spo2}%`);
  if (v.pain != null) parts.push(`pain ${v.pain}/10`);
  return parts.join(' · ');
}

/** Values outside the usual adult range, flagged for the surgeon (not refused: the database already refused impossible ones). */
export function vitalsConcerns(v: LinkVitals): string[] {
  const c: string[] = [];
  if (v.systolic != null && (v.systolic < 90 || v.systolic >= 180)) c.push(`systolic ${v.systolic}`);
  if (v.diastolic != null && v.diastolic >= 110) c.push(`diastolic ${v.diastolic}`);
  if (v.pulse != null && (v.pulse < 50 || v.pulse > 120)) c.push(`pulse ${v.pulse}`);
  if (v.temperature != null && (v.temperature >= 38 || v.temperature < 35.5)) c.push(`temperature ${v.temperature}`);
  if (v.spo2 != null && v.spo2 < 94) c.push(`SpO₂ ${v.spo2}%`);
  if (v.respiratoryRate != null && (v.respiratoryRate > 24 || v.respiratoryRate < 10)) c.push(`resp rate ${v.respiratoryRate}`);
  return c;
}

export interface AnaesthetistApplication {
  asaClass: 1 | 2 | 3 | 4 | 5;
  mallampati: 1 | 2 | 3 | 4;
  airwayNotes: string;
  notes: string;
  fitness: 'fit' | 'optimize' | 'defer';
}

export const PLAN_LABEL: Record<string, string> = {
  general: 'General anaesthesia', spinal: 'Spinal', epidural: 'Epidural', regional_block: 'Regional block',
  local: 'Local anaesthesia', sedation: 'Sedation', combined: 'Combined',
};

export function anaesthetistApplication(p: AnaesthetistPayload, submittedAt: Date): AnaesthetistApplication {
  const r = p.review;
  const when = submittedAt.toLocaleString('en-GB', { timeZone: 'Africa/Lagos', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const notes = [
    r.notes?.trim(),
    r.conditions?.trim() ? `Conditions to address: ${r.conditions.trim()}` : '',
    r.plannedAnaesthesia ? `Planned anaesthesia: ${PLAN_LABEL[r.plannedAnaesthesia] ?? r.plannedAnaesthesia}` : '',
    r.planNotes?.trim() ? `Plan: ${r.planNotes.trim()}` : '',
    r.asaEmergency ? 'ASA: emergency (E)' : '',
    `Reviewed by ${p.reviewer.name} (${p.reviewer.phone}) through the anaesthetist link, ${when}.`,
  ].filter(Boolean).join('\n');
  return { asaClass: r.asaClass, mallampati: r.mallampati, airwayNotes: r.airwayNotes?.trim() ?? '', notes, fitness: r.fitness };
}

export function nurseSummary(p: NursePayload): string[] {
  const out: string[] = [];
  const n = Object.keys(p.results ?? {}).filter(k => !k.endsWith('Date') && !k.endsWith('Unit')).length;
  if (n) out.push(`${n} result${n === 1 ? '' : 's'}`);
  if (p.vitals?.length) out.push(`${p.vitals.length} vital-sign set${p.vitals.length === 1 ? '' : 's'}`);
  if (p.prepared?.length) out.push(`${p.prepared.length} consumable${p.prepared.length === 1 ? '' : 's'} prepared`);
  if (p.photos?.length) out.push(`${p.photos.length} ECG photo${p.photos.length === 1 ? '' : 's'}`);
  return out;
}
