/**
 * The approved harmonisation as records and a document. Pure.
 *
 *   buildChangeSet        what approval will write, as rows AND as plain lines
 *                         shown to the doctor before anything is written: the
 *                         new (harmonised) prescription, the prescriptions it
 *                         supersedes (status kept: a dispensed prescription
 *                         stays dispensed; it is only marked superseded), and
 *                         today's medication chart rows ended / added
 *   buildPrescriptionDocument
 *                         the HARMONISED PRESCRIPTION PDF as a section model,
 *                         drawn by the procedure review's renderer
 */
import { format } from 'date-fns';
import type { Medication, MedicationRoute, Prescription } from '../../types';
import type { AdministrationRoute, DailyMedicationChart, MedicationFrequency, ScheduledMedication } from '../medication-chart/types';
import type { PDFPatientInfo } from '../../utils/pdfUtils';
import type { ReviewDocSection, ReviewDocument } from '../clinical/procedureReview/pdf';
import { resolveDrug } from './drugLexicon';
import { frequencyCode, routeCode, sameDose, sameFrequency } from './medParse';
import { medText } from './medParse';
import type { PrescriptionRow } from './currentMeds';
import type { FinalMedLine, Harmonisation, MdtEntry, SafetyFlag } from './records';

const ROUTE_TO_RX: Record<string, MedicationRoute> = {
  oral: 'oral', iv: 'intravenous', im: 'intramuscular', sc: 'subcutaneous', pr: 'rectal', sl: 'sublingual', topical: 'topical',
  inhaled: 'inhalation', eye: 'ophthalmic', ear: 'otic', nasal: 'nasal', ng: 'nasogastric',
};
const ROUTE_TO_CHART: Record<string, AdministrationRoute> = {
  oral: 'oral', iv: 'iv', im: 'im', sc: 'sc', pr: 'rectal', sl: 'sublingual', topical: 'topical', inhaled: 'inhalation',
  eye: 'ophthalmic', ear: 'otic', nasal: 'nasal', ng: 'other', other: 'other',
};
const FREQ_TO_CHART: Record<string, { f: MedicationFrequency; times: string[] }> = {
  od: { f: 'once_daily', times: ['08:00'] }, mane: { f: 'once_daily', times: ['08:00'] }, nocte: { f: 'at_bedtime', times: ['22:00'] },
  bd: { f: 'twice_daily', times: ['08:00', '20:00'] }, tds: { f: 'thrice_daily', times: ['08:00', '14:00', '20:00'] },
  qds: { f: 'four_times_daily', times: ['06:00', '12:00', '18:00', '00:00'] },
  q4h: { f: 'every_4_hours', times: ['02:00', '06:00', '10:00', '14:00', '18:00', '22:00'] },
  q2h: { f: 'other', times: [] }, prn: { f: 'as_needed', times: [] }, stat: { f: 'stat', times: [] }, weekly: { f: 'weekly', times: ['08:00'] }, other: { f: 'other', times: [] },
};

/**
 * The medication chart's frequency and administration times for a written
 * frequency. Unreadable frequencies keep the chart's old default (three times
 * daily) so a nurse still sees administration slots.
 */
export function chartSchedule(frequency?: string): { frequency: MedicationFrequency; scheduledTimes: string[] } {
  const code = frequencyCode(frequency);
  if (!code || code === 'other' || code === 'q2h') return { frequency: 'thrice_daily', scheduledTimes: ['08:00', '14:00', '20:00'] };
  const fr = FREQ_TO_CHART[code];
  return { frequency: fr.f, scheduledTimes: [...fr.times] };
}

/** The prescription route for a written route (refuses what it cannot map). */
export function prescriptionRoute(route?: string): MedicationRoute | null {
  const exact = (route || '').trim().toLowerCase();
  if (Object.values(ROUTE_TO_RX).includes(exact as MedicationRoute)) return exact as MedicationRoute;
  const c = routeCode(route);
  return c ? ROUTE_TO_RX[c] ?? null : null;
}

const CHART_ROUTES: readonly AdministrationRoute[] = ['oral', 'iv', 'im', 'sc', 'topical', 'rectal', 'sublingual', 'inhalation', 'ophthalmic', 'otic', 'nasal', 'transdermal', 'other'];
const CHART_ROUTE_WORDS: Record<string, AdministrationRoute> = { nebulization: 'inhalation', nebulisation: 'inhalation', 'topical nasal': 'nasal', 'central intravenous': 'iv' };

/** The medication chart's route for a written or prescription route ("intravenous" → 'iv'; unknown → 'other'). */
export function chartRoute(route?: string): AdministrationRoute {
  const exact = (route || '').trim().toLowerCase();
  if (CHART_ROUTES.includes(exact as AdministrationRoute)) return exact as AdministrationRoute;
  if (CHART_ROUTE_WORDS[exact]) return CHART_ROUTE_WORDS[exact];
  return ROUTE_TO_CHART[routeCode(route) ?? 'other'] ?? 'other';
}

export const activeLines = (final: FinalMedLine[]) => final.filter(f => f.action !== 'stop');

export interface ChangeSetInput {
  entry: Pick<MdtEntry, 'id' | 'patientId' | 'hospitalId' | 'specialty' | 'mdtDoctorName' | 'reviewedAt'>;
  final: FinalMedLine[];
  /** Prescriptions currently in force (the ones the current list was built from). */
  currentPrescriptions: PrescriptionRow[];
  /** Today's medication chart(s) for the patient (one per shift, if any). */
  todayCharts?: DailyMedicationChart[];
  approver: { id: string; name: string };
  now: Date;
  /** Ids for new rows (injected so the model is deterministic in tests). */
  newId: () => string;
}

export interface ChangeSet {
  prescription: Prescription;
  superseded: PrescriptionRow[];
  charts: DailyMedicationChart[];
  /** Plain lines describing every write, in order: shown before approval. */
  describe: string[];
  /** Lines that cannot be written as they stand (approval refuses). */
  problems: string[];
}

export function buildChangeSet(i: ChangeSetInput): ChangeSet {
  const problems: string[] = [];
  const nowIso = i.now.toISOString();
  const rxId = i.newId();
  const meds: Medication[] = [];
  // A medicine carried over unchanged keeps the dispensed state it had, so the pharmacy does not dispense it twice.
  const dispensedBefore = (f: FinalMedLine) => f.action === 'continue' && i.currentPrescriptions.some(p => (p.medications ?? []).some(m =>
    m.isDispensed && resolveDrug(m.name || m.genericName || '').key === resolveDrug(f.drug).key && sameDose(m.dosage, f.dose) && sameFrequency(m.frequency, f.frequency)));
  for (const f of activeLines(i.final)) {
    const route = prescriptionRoute(f.route);
    if (!route) { problems.push(`${f.drug}: the route "${f.route || ''}" is not one the prescription can carry`); continue; }
    const dispensed = dispensedBefore(f);
    meds.push({
      id: i.newId(), name: f.drug, genericName: resolveDrug(f.drug).known ? resolveDrug(f.drug).label : undefined,
      dosage: f.dose || '', frequency: f.frequency || '', route, duration: f.duration || '', quantity: 0,
      instructions: [f.indication && `For ${f.indication}`, f.action === 'start' ? 'New (MDT)' : f.action === 'change' ? `Changed (was ${medText(f.before ?? { drug: f.drug })})` : null].filter(Boolean).join('. ') || undefined,
      isDispensed: dispensed,
    });
  }
  const dispensedCount = meds.filter(m => m.isDispensed).length;
  const reviewed = format(new Date(i.entry.reviewedAt), 'd MMM yyyy');
  const prescription: Prescription = {
    id: rxId, patientId: i.entry.patientId, hospitalId: i.entry.hospitalId || '', medications: meds,
    status: dispensedCount === 0 ? 'pending' : dispensedCount === meds.length ? 'dispensed' : 'partially_dispensed',
    prescribedBy: i.approver.id, prescribedAt: i.now,
    notes: `Harmonised prescription: reconciled with the MDT review by ${i.entry.mdtDoctorName} (${i.entry.specialty}) on ${reviewed}; approved by ${i.approver.name}. MDT entry ${i.entry.id}.`,
  };
  const superseded = i.currentPrescriptions.map(p => ({ ...p, supersededAt: nowIso, supersededBy: rxId }) as PrescriptionRow);
  const describe: string[] = [
    `Write the harmonised prescription: ${meds.length} medicine${meds.length === 1 ? '' : 's'}${dispensedCount ? ` (${dispensedCount} carried over already dispensed; ${meds.length - dispensedCount} for the pharmacy)` : ' (for the pharmacy)'}.`,
    ...superseded.map(p => `Mark the prescription of ${format(new Date(p.prescribedAt), 'd MMM yyyy')} (${(p.medications ?? []).map(m => m.name).join(', ') || 'no medicines'}) as superseded — its dispensing status is kept.`),
  ];

  const charts: DailyMedicationChart[] = [];
  for (const todayChart of i.todayCharts ?? []) {
    const shift = (i.todayCharts?.length ?? 0) > 1 ? ` (${todayChart.shiftType} shift)` : '';
    const finalByKey = new Map(activeLines(i.final).map(f => [resolveDrug(f.drug).key, f]));
    const changedKeys = new Set(i.final.filter(f => f.action === 'change').map(f => resolveDrug(f.drug).key));
    const rows: ScheduledMedication[] = [];
    const onChart = new Set<string>();
    for (const m of todayChart.scheduledMedications ?? []) {
      const key = resolveDrug(m.medicationName || m.genericName || '').key;
      const ended = m.endDate && new Date(m.endDate).getTime() < i.now.getTime();
      if (!ended && (!finalByKey.has(key) || changedKeys.has(key))) {
        rows.push({ ...m, endDate: i.now, specialInstructions: [m.specialInstructions, `Ended ${format(i.now, 'd MMM HH:mm')}: ${finalByKey.has(key) ? 'changed' : 'stopped'} on MDT harmonisation`].filter(Boolean).join(' · ') });
        describe.push(`Medication chart today${shift}: end ${m.medicationName} ${m.dosage} (${finalByKey.has(key) ? 'changed' : 'stopped'}).`);
        continue;
      }
      if (!ended) onChart.add(key);
      rows.push(m);
    }
    for (const [key, f] of finalByKey) {
      if (onChart.has(key)) continue;
      const fr = FREQ_TO_CHART[frequencyCode(f.frequency) ?? 'other'];
      rows.push({
        id: i.newId(), prescriptionId: rxId, medicationName: f.drug, genericName: resolveDrug(f.drug).known ? resolveDrug(f.drug).label : undefined,
        dosage: f.dose || '', route: ROUTE_TO_CHART[routeCode(f.route) ?? 'other'] ?? 'other', frequency: fr.f, scheduledTimes: fr.times,
        startDate: i.now, specialInstructions: [f.indication && `For ${f.indication}`, 'From the MDT harmonised prescription'].filter(Boolean).join(' · '),
        prescribedBy: i.approver.id, prescribedByName: i.approver.name,
      });
      describe.push(`Medication chart today${shift}: add ${medText(f)}${fr.times.length ? ` at ${fr.times.join(', ')}` : ''}.`);
    }
    charts.push({ ...todayChart, scheduledMedications: rows, totalScheduled: rows.filter(r => !r.endDate || new Date(r.endDate).getTime() >= i.now.getTime())
      .reduce((n, r) => n + r.scheduledTimes.length, 0), updatedAt: i.now });
  }
  if (!charts.length) {
    describe.push('No medication chart for today yet: the next chart is built from the harmonised prescription.');
  }
  return { prescription, superseded, charts, describe, problems };
}

// ── The PDF ────────────────────────────────────────────────────────────────

export interface PrescriptionDocInput {
  entry: Pick<MdtEntry, 'specialty' | 'mdtDoctorName' | 'mdtDoctorDesignation' | 'reviewedAt'>;
  harmonisation: Pick<Harmonisation, 'basis' | 'flags' | 'approvedAt' | 'approvedByName' | 'approvedByRole' | 'acknowledgedFlagIds'>;
  final: FinalMedLine[];
  patient: PDFPatientInfo;
  hospitalName?: string;
  date: Date;
  /** The prescribing safety check's positives ("G6PD deficient · Sulpha allergy"), from medications/safety. */
  prescribingAlerts?: string;
}

const STATUS = (f: FinalMedLine) => f.action === 'start' ? 'NEW' : f.action === 'change' ? 'CHANGED' : 'Continue';
const sev = (f: SafetyFlag) => (f.severity === 'contraindicated' ? 'CONTRAINDICATED' : f.severity === 'major' ? 'MAJOR' : f.severity === 'caution' ? 'Caution' : 'Note');

export function buildPrescriptionDocument(i: PrescriptionDocInput): ReviewDocument {
  const h = i.harmonisation;
  const mdtDoctor = `${i.entry.mdtDoctorName}${i.entry.mdtDoctorDesignation ? `, ${i.entry.mdtDoctorDesignation}` : ''}`;
  const reviewed = format(new Date(i.entry.reviewedAt), 'd MMMM yyyy HH:mm');
  const approvedAt = h.approvedAt ? format(new Date(h.approvedAt), 'd MMMM yyyy HH:mm') : '';
  const allergies = h.basis.allergies.length ? h.basis.allergies.join(', ') : 'None recorded';
  const active = activeLines(i.final);
  const stopped = i.final.filter(f => f.action === 'stop');
  const changes = i.final.filter(f => f.action !== 'continue').length;
  const sections: ReviewDocSection[] = [
    {
      kind: 'summary', title: 'About this prescription',
      body: `Reconciled with the MDT review by ${mdtDoctor} (${i.entry.specialty}) on ${reviewed}. `
        + `The app compared the patient's current medicines with the MDT prescription and proposed each line; `
        + `${h.approvedByName || 'the prescriber'}${h.approvedByRole ? ` (${String(h.approvedByRole).replace(/_/g, ' ')})` : ''} approved the list${approvedAt ? ` on ${approvedAt}` : ''}. `
        + `${changes ? `${changes} change${changes === 1 ? '' : 's'} from the previous list are marked.` : 'No change from the previous list.'}`,
    },
    {
      kind: 'flags', title: 'Allergies and weight',
      bullets: [
        `Allergies: ${allergies}`,
        ...(i.prescribingAlerts ? [`Prescribing alerts: ${i.prescribingAlerts}`] : []),
        `Weight: ${h.basis.weightKg ? `${h.basis.weightKg} kg` : 'not recorded'}${h.basis.ageYears != null ? ` · Age ${h.basis.ageYears} years` : ''}`,
        ...(h.basis.egfr != null ? [`eGFR: ${h.basis.egfr} mL/min/1.73 m2`] : []),
        ...(h.basis.hepaticConcern ? [`Liver tests: ${h.basis.hepaticConcern}`] : []),
      ],
    },
    {
      kind: 'plan', title: 'Medicines',
      table: {
        headers: ['Status', 'Medicine', 'Dose', 'Route', 'Frequency', 'Duration', 'Indication'],
        rows: active.map(f => [
          STATUS(f),
          f.drug, f.dose || '', f.route || '', f.frequency || '', f.duration || '', f.indication || '',
        ]),
      },
      ...(active.length ? {} : { body: 'No medicines.' }),
    },
  ];
  const changedLines = i.final.filter(f => f.action === 'change' && f.before);
  if (changedLines.length) {
    sections.push({ kind: 'plan', title: 'Changed', bullets: changedLines.map(f => `CHANGED: ${medText(f)} (was ${medText(f.before!)})`) });
  }
  if (stopped.length) {
    sections.push({ kind: 'plan', title: 'Stopped', bullets: stopped.map(f => `STOPPED: ${medText(f.before ?? f)}`) });
  }
  const shown = h.flags.filter(f => f.severity !== 'info' || f.kind === 'dose_difference' || f.kind === 'glucose');
  if (shown.length) {
    const ack = new Set(h.acknowledgedFlagIds ?? []);
    sections.push({
      kind: 'flags', title: 'Safety checks reviewed by the prescriber',
      bullets: shown.map(f => `${sev(f)}: ${f.message}${f.action ? ` Action: ${f.action}` : ''}${ack.has(f.id) ? ' [acknowledged]' : ''}`),
    });
  }
  sections.push({ kind: 'declaration', title: 'Prescriber', body: `Approved by ${h.approvedByName || ''}${approvedAt ? ` on ${approvedAt}` : ''}. Reconciled with MDT review by ${i.entry.mdtDoctorName}.`, signatures: ['Prescriber signature'] });

  const safeName = (i.patient.name || 'patient').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return {
    title: 'HARMONISED PRESCRIPTION',
    subtitle: `Reconciled with MDT review by ${i.entry.mdtDoctorName} (${i.entry.specialty})`,
    hospitalName: i.hospitalName || 'AstroHEALTH',
    patient: i.patient,
    meta: { Date: format(i.date, 'd MMM yyyy'), Allergies: allergies, Weight: h.basis.weightKg ? `${h.basis.weightKg} kg` : 'not recorded', Approved: h.approvedByName || '' },
    sections,
    fileName: `harmonised-prescription-${safeName}-${format(i.date, 'yyyy-MM-dd')}.pdf`,
    audience: 'clinician',
    footer: 'Medication harmonisation: proposed by the app, approved line by line by the prescriber named above.',
  };
}
