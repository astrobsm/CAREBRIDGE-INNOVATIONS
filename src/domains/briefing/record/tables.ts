/**
 * Every kind of patient entry the briefing reads, the topic it is shown under,
 * the date that places it, a title in plain words, and (for key events) the line
 * it adds to the clinical course. Tables that are not clinical (bills, payments,
 * reminders, staff rosters, sync jobs) are listed in NOT_CLINICAL and left out.
 */
import { describe, fmtDate, fmtTime, join, toDate, valueText, word, type DescribeOptions, type Row } from './describe';

export type Topic =
  | 'admissions' | 'notes' | 'problems' | 'medicines' | 'tests' | 'surgery' | 'wounds' | 'burns'
  | 'blood' | 'nutrition' | 'observations' | 'mdt' | 'cancer' | 'substance' | 'home_care' | 'education'
  | 'appointments';

/** Topic headings, in the order the full record shows them. */
export const TOPIC_LABEL: Record<Topic, string> = {
  admissions: 'Admissions and discharges',
  notes: 'Clinical notes and reviews',
  problems: 'Problems and plans',
  medicines: 'Medicines and medication charts',
  tests: 'Investigations and results',
  surgery: 'Operations and procedures',
  wounds: 'Wounds, grafts, scars and limbs',
  burns: 'Burns',
  blood: 'Blood transfusion',
  nutrition: 'Nutrition and fluids',
  observations: 'Observations',
  mdt: 'MDT reviews, referrals and meetings',
  cancer: 'Tumour board',
  substance: 'Substance use care',
  home_care: 'Home care',
  education: 'Patient education and scores',
  appointments: 'Appointments',
};
export const TOPIC_ORDER = Object.keys(TOPIC_LABEL) as Topic[];

export interface TableSpec {
  table: string;
  topic: Topic;
  /** What one entry is called ("Operation", "Ward round note"). */
  what: string;
  /** Date fields, first filled one wins. */
  at: string[];
  /** The entry's title after "what" (the date and author are added around it). */
  title?: (r: Row) => string;
  describe?: DescribeOptions;
  /** Custom lines in place of the generic ones. */
  lines?: (r: Row) => string[];
  /** A key event: its line in the clinical course (null for none). */
  course?: (r: Row) => string | null;
  /** Many entries a day: shown as one summary per day. */
  daily?: (rows: Row[]) => string[];
  /** Left out of copies for caregivers and for those HIV is not shared with. */
  sensitive?: boolean;
  /** Rows to leave out (entered in error, empty templates). */
  include?: (r: Row) => boolean;
  /** Read by another key than patientId. */
  by?: 'admissionId' | 'treatmentPlanId';
}

const s = (v: unknown) => valueText(v);
const st = (r: Row) => (r.status ? ` (${s(r.status).toLowerCase()})` : '');
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() && Number.isFinite(Number(v)) ? Number(v) : null);
const range = (xs: (number | null)[], unit = '') => {
  const v = xs.filter((x): x is number => x != null);
  if (!v.length) return '';
  const lo = Math.min(...v), hi = Math.max(...v);
  return lo === hi ? `${lo}${unit}` : `${lo}–${hi}${unit}`;
};

function vitalsDay(rows: Row[]): string[] {
  const sorted = [...rows].sort((a, b) => (toDate(a.recordedAt)?.getTime() ?? 0) - (toDate(b.recordedAt)?.getTime() ?? 0));
  const last = sorted[sorted.length - 1];
  const one = (r: Row) => join([
    n(r.temperature) != null ? `T ${n(r.temperature)} °C` : '', n(r.pulse ?? r.heartRate) != null ? `pulse ${n(r.pulse ?? r.heartRate)}` : '',
    n(r.bloodPressureSystolic) != null ? `BP ${n(r.bloodPressureSystolic)}/${n(r.bloodPressureDiastolic) ?? '?'}` : '',
    n(r.respiratoryRate) != null ? `RR ${n(r.respiratoryRate)}` : '', n(r.oxygenSaturation) != null ? `SpO2 ${n(r.oxygenSaturation)}%` : '',
    n(r.painScore) != null ? `pain ${n(r.painScore)}/10` : '', n(r.bloodGlucose) != null ? `glucose ${n(r.bloodGlucose)} mmol/L` : '',
    n(r.weight) != null ? `weight ${n(r.weight)} kg` : '',
  ]);
  const out = [`${rows.length} set${rows.length === 1 ? '' : 's'} recorded. Latest (${fmtTime(last.recordedAt)}): ${one(last) || 'no values'}`];
  if (rows.length > 1) {
    const ranges = join([
      range(rows.map(r => n(r.temperature)), ' °C') && `temperature ${range(rows.map(r => n(r.temperature)), ' °C')}`,
      range(rows.map(r => n(r.pulse ?? r.heartRate))) && `pulse ${range(rows.map(r => n(r.pulse ?? r.heartRate)))}`,
      range(rows.map(r => n(r.bloodPressureSystolic))) && `systolic ${range(rows.map(r => n(r.bloodPressureSystolic)))}`,
      range(rows.map(r => n(r.oxygenSaturation)), '%') && `SpO2 ${range(rows.map(r => n(r.oxygenSaturation)), '%')}`,
    ], '; ');
    if (ranges) out.push(`Range over the day: ${ranges}`);
  }
  const notes = rows.map(r => s(r.notes)).filter(Boolean);
  if (notes.length) out.push(`Notes: ${notes.join(' | ')}`);
  return out;
}

function fluidsDay(rows: Row[]): string[] {
  const live = rows.filter(r => !r.enteredInErrorAt);
  const sum = (dir: string) => live.filter(r => r.direction === dir).reduce((t, r) => t + (n(r.volumeMl) ?? 0), 0);
  const inn = sum('in'), out = sum('out');
  const byCat = (dir: string) => {
    const m = new Map<string, number>();
    for (const r of live.filter(x => x.direction === dir)) m.set(s(r.category) || 'Other', (m.get(s(r.category) || 'Other') ?? 0) + (n(r.volumeMl) ?? 0));
    return [...m].map(([k, v]) => `${k.toLowerCase()} ${v} mL`).join(', ');
  };
  const lines = [`In ${inn} mL, out ${out} mL, balance ${inn - out >= 0 ? '+' : ''}${inn - out} mL (${live.length} entries)`];
  if (inn) lines.push(`In: ${byCat('in')}`);
  if (out) lines.push(`Out: ${byCat('out')}`);
  const target = live.filter(r => r.direction === 'target').map(r => n(r.targetMlPerDay)).filter(x => x != null).pop();
  if (target != null) lines.push(`Target: ${target} mL a day`);
  const notes = live.map(r => s(r.note)).filter(Boolean);
  if (notes.length) lines.push(`Notes: ${notes.join(' | ')}`);
  return lines;
}

/** Many entries a day, generic: the count, flags raised, and the latest entry's details. */
const dailyGeneric = (spec: () => TableSpec) => (rows: Row[]): string[] => {
  const t = spec();
  const sorted = [...rows].sort((a, b) => (firstAt(a, t.at) - firstAt(b, t.at)));
  const last = sorted[sorted.length - 1];
  const flags = [...new Set(rows.flatMap(r => [
    ...(Array.isArray(r.alerts) ? r.alerts.map(a => s(typeof a === 'object' && a ? (a as Row).message ?? (a as Row).text ?? a : a)) : []),
    ...(Array.isArray(r.redFlags) ? r.redFlags.map(x => s(x)) : []),
    ...(Array.isArray(r.alertsTriggered) ? r.alertsTriggered.map(x => s(x)) : []),
    r.escalationRequired || r.requiresEscalation ? `Escalation needed${r.escalationReason ? `: ${s(r.escalationReason)}` : ''}` : '',
    r.complicationPresent ? 'Complication recorded' : '',
  ]).filter(Boolean))];
  return [
    `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}. Latest at ${fmtTime(firstAt(last, t.at))}:`,
    ...(t.lines ? t.lines(last) : describe(last, { ...t.describe, max: 8 })),
    ...(flags.length ? [`Flags during the day: ${flags.join('; ')}`] : []),
  ];
};

export const firstAt = (r: Row, keys: string[]) => {
  for (const k of keys) { const d = toDate(r[k]); if (d) return d.getTime(); }
  return 0;
};

const medLine = (m: Row) => {
  const state = m.withdrawnAt ? `stopped ${fmtDate(m.withdrawnAt)}${m.withdrawnReason ? `: ${s(m.withdrawnReason)}` : ''}`
    : m.completedAt ? `course completed ${fmtDate(m.completedAt)}`
      : m.heldAt && !m.resumedAt ? `on hold since ${fmtDate(m.heldAt)}${m.heldReason ? `: ${s(m.heldReason)}` : ''}` : '';
  return join([`${s(m.name)}${m.genericName && s(m.genericName) !== s(m.name) ? ` (${s(m.genericName)})` : ''}`, s(m.dosage), s(m.frequency), s(m.route), m.duration ? `for ${s(m.duration)}` : '',
    m.instructions ? s(m.instructions) : '', state ? `[${state}]` : '']);
};

const resultLine = (x: Row) => {
  const name = s(x.parameter || x.parameterName || x.name);
  const value = `${s(x.value ?? x.result)}${x.unit ? ` ${s(x.unit)}` : ''}`;
  const extra = join([x.isAbnormal || (x.flag && x.flag !== 'normal') ? `(${(s(x.flag) || 'abnormal').toLowerCase()})` : '', x.referenceRange ? `normal ${s(x.referenceRange)}` : ''], ' ');
  return join([name && value.trim() ? `${name}: ${value}` : name || value, extra], ' ');
};

/** Investigations that hold a written report go to the reports slides, not here. */
export const isWrittenReport = (r: Row) => Array.isArray(r.results) && (r.results as Row[]).some(x => /^(findings|impression|report)$/i.test(String(x?.parameter ?? x?.parameterName ?? '')));

export const TABLES: TableSpec[] = [
  // ── Admissions ────────────────────────────────────────────────────────────
  { table: 'admissions', topic: 'admissions', what: 'Admission', at: ['admissionDate', 'createdAt'],
    title: r => join([r.wardName ? s(r.wardName) : '', r.bedNumber ? `bed ${s(r.bedNumber)}` : '', st(r).trim()]),
    describe: { lead: ['admissionDiagnosis', 'provisionalDiagnosis', 'chiefComplaint', 'indicationForAdmission', 'severity', 'admittedFrom', 'comorbidities', 'allergies', 'primaryManagingConsultantName', 'riskAssessments', 'dischargeDate', 'dischargeType'],
      skip: ['wardName', 'bedNumber', 'status', 'admissionNumber', 'admittedBy', 'primaryDoctor', 'primaryNurse', 'primaryManagingConsultant', 'consultants', 'dischargedBy', 'treatmentPlanId'] },
    course: r => `Admitted${r.wardName ? ` to ${s(r.wardName)}` : ''}${r.admissionDiagnosis ? `: ${s(r.admissionDiagnosis)}` : ''}` },
  { table: 'admissionNotes', topic: 'notes', what: 'Admission note', at: ['createdAt'], by: 'admissionId',
    title: r => s(r.noteType), describe: { only: ['content'], labels: { content: 'Note' } } },
  { table: 'dischargeSummaries', topic: 'admissions', what: 'Discharge summary', at: ['dischargeDate', 'createdAt'], title: st,
    describe: { lead: ['finalDiagnosis', 'admittingDiagnosis', 'hospitalCourse', 'proceduresPerformed', 'conditionAtDischarge', 'dischargeDisposition', 'dischargeMedications', 'medicationsDiscontinued', 'woundCareInstructions', 'warningSignsToWatch', 'followUpAppointments', 'pendingTests', 'pendingReferrals'],
      skip: ['status', 'preparedBy', 'attendingPhysician', 'emergencyContact', 'clinicContact', 'followUpTracking'], max: 14 },
    course: r => `Discharged${r.conditionAtDischarge ? ` (${s(r.conditionAtDischarge).toLowerCase()})` : ''}${r.dischargeDisposition ? ` to ${s(r.dischargeDisposition).toLowerCase()}` : ''}` },

  // ── Notes and reviews ─────────────────────────────────────────────────────
  { table: 'clinicalEncounters', topic: 'notes', what: 'Consultation', at: ['startedAt', 'createdAt'],
    title: r => join([s(r.type), r.status === 'in-progress' ? 'not finished' : '']),
    lines: r => [
      ...describe(r, { only: ['chiefComplaint', 'historyOfPresentIllness', 'intervalHistory', 'treatmentResponse', 'newSymptoms', 'complianceAssessment'], max: 6 }),
      ...(Array.isArray(r.diagnosis) && r.diagnosis.length ? [`Diagnosis: ${(r.diagnosis as Row[]).map(d => join([s(d.description ?? d.name ?? d.diagnosis), d.type ? `(${s(d.type).toLowerCase()})` : ''], ' ')).filter(Boolean).join('; ')}`] : []),
      ...describe(r, { only: ['physicalExamination', 'treatmentPlan', 'notes', 'pastMedicalHistory', 'pastSurgicalHistory', 'allergyHistory', 'medicationHistory', 'socialHistory', 'familyHistory'], max: 8 }),
    ].slice(0, 14),
    course: r => `${s(r.type) || 'Consultation'}${Array.isArray(r.diagnosis) && r.diagnosis.length ? `: ${s((r.diagnosis as Row[])[0]?.description ?? (r.diagnosis as Row[])[0]?.name)}` : ''}` },
  { table: 'wardRounds', topic: 'notes', what: 'Ward round', at: ['roundDate', 'createdAt'], title: r => join([s(r.roundType), r.leadDoctorName ? `led by ${s(r.leadDoctorName)}` : '']),
    describe: { only: ['notes'] } },
  { table: 'clinicalComments', topic: 'notes', what: 'Comment', at: ['createdAt'], title: r => join([s(r.category), s(r.priority) !== 'Normal' ? s(r.priority) : '', r.isResolved ? 'resolved' : '']),
    describe: { only: ['comment'], labels: { comment: 'Comment' } } },
  { table: 'externalReviews', topic: 'notes', what: 'Review elsewhere', at: ['serviceDate', 'createdAt'], describe: { only: ['servicesRendered', 'notes'] } },
  { table: 'woundReviews', topic: 'wounds', what: 'Wound review', at: ['approvedAt', 'editedAt', 'requestedAt', 'createdAt'], title: r => join([s(r.bodySite), st(r).trim()]),
    include: r => r.status === 'approved',
    describe: { only: ['review'] } },
  { table: 'clinicianAnalyses', topic: 'notes', what: 'Results analysis', at: ['analysedAt', 'createdAt'], title: r => s(r.overallSeverity),
    describe: { only: ['impression', 'notes'] } },
  { table: 'treatmentVoiceNotes', topic: 'notes', what: 'Voice note', at: ['recordedAt', 'createdAt'], title: r => s(r.purpose),
    include: r => !!s(r.transcript), describe: { only: ['transcript'], labels: { transcript: 'Transcript' } } },

  // ── Problems and plans ────────────────────────────────────────────────────
  { table: 'clinicalProblems', topic: 'problems', what: 'Problem', at: ['createdAt'], title: r => join([s(r.label), st(r).trim()]),
    describe: { only: ['reasons', 'dangerous', 'lastReview'], labels: { dangerous: 'Dangerous' } } },
  { table: 'problemProgress', topic: 'problems', what: 'Progress', at: ['at', 'createdAt'], title: r => join([s(r.kind), s(r.response)]),
    describe: { lead: ['intervention', 'response', 'status', 'complication', 'note', 'tasks'], skip: ['kind', 'roundId', 'authorRole'] } },
  { table: 'clinicalPlanItems', topic: 'problems', what: 'Plan item', at: ['createdAt'], title: r => join([s(r.kind), st(r).trim()]),
    describe: { only: ['text', 'reason', 'priority', 'lastReview'], labels: { text: 'Plan' } } },
  { table: 'clerkingPlans', topic: 'problems', what: 'Clerking plan', at: ['createdAt'], title: st,
    lines: r => {
      const lines: string[] = [];
      const conds = Array.isArray(r.conditions) ? (r.conditions as Row[]).map(c => s(c.name ?? c.label ?? c.title ?? c)).filter(Boolean) : [];
      if (conds.length) lines.push(`Conditions: ${conds.join('; ')}`);
      const plan = (r.rulesPlan ?? {}) as Row;
      const pl = Array.isArray(plan.lines) ? (plan.lines as Row[]) : [];
      const manual = Array.isArray(r.manualLines) ? (r.manualLines as Row[]) : [];
      const shown = [...pl, ...manual].map(l => s(l.text ?? l.label ?? l.title)).filter(Boolean);
      if (shown.length) lines.push(...shown.slice(0, 10).map(x => `• ${x}`), ...(shown.length > 10 ? [`… and ${shown.length - 10} more plan lines`] : []));
      return lines;
    } },
  { table: 'treatmentPlans', topic: 'problems', what: 'Treatment plan', at: ['startDate', 'createdAt'], title: r => join([s(r.title ?? r.name), st(r).trim()]),
    describe: { skip: ['title', 'name', 'status', 'createdBy'], max: 14 } },
  { table: 'treatmentProgress', topic: 'problems', what: 'Treatment progress', at: ['date', 'recordedAt'], by: 'treatmentPlanId', title: r => s(r.outcomeAssessment),
    describe: { only: ['observations', 'measurements', 'clinicianNotes'] } },
  { table: 'treatmentSessions', topic: 'problems', what: 'Treatment session', at: ['attendedAt', 'scheduledAt'], title: r => join([s(r.title), st(r).trim()]),
    describe: { only: ['description', 'category', 'outcome', 'notes'] } },
  { table: 'scribeTreatmentPlans', topic: 'problems', what: 'Structured treatment plan', at: ['reviewedAt', 'generatedAt', 'createdAt'], title: st,
    include: r => r.status !== 'draft' && r.status !== 'rejected',
    lines: r => {
      const plan = (r.approvedPlan ?? r.plan ?? {}) as Row;
      return describe(plan, { max: 12 }).concat(r.reviewNote ? [`Review note: ${s(r.reviewNote)}`] : []);
    } },
  { table: 'scribePlanActions', topic: 'problems', what: 'Plan action', at: ['loggedAt', 'createdAt'], title: r => join([s(r.itemText), st(r).trim()]),
    describe: { only: ['note', 'prescription', 'investigation', 'result'] } },

  // ── Medicines ─────────────────────────────────────────────────────────────
  { table: 'prescriptions', topic: 'medicines', what: 'Prescription', at: ['prescribedAt', 'createdAt'], title: r => join([s(r.status), r.supersededAt ? 'replaced' : '']),
    lines: r => [...(Array.isArray(r.medications) ? (r.medications as Row[]).map(medLine).filter(Boolean) : []), ...(r.notes ? [`Notes: ${s(r.notes)}`] : [])] },
  { table: 'medicationCharts', topic: 'medicines', what: 'Medication chart', at: ['chartDate', 'createdAt'],
    title: r => join([s(r.shiftType), r.assignedNurseName ? `nurse ${s(r.assignedNurseName)}` : '']),
    lines: r => {
      const adm = Array.isArray(r.administrations) ? (r.administrations as Row[]) : [];
      const notGiven = adm.filter(a => a.status && !/given|administered/i.test(String(a.status))).map(a => join([s(a.medicationName ?? a.name), s(a.status), s(a.reason ?? a.notes)], ' '));
      return [
        n(r.totalScheduled) != null ? `${n(r.totalAdministered) ?? 0} of ${n(r.totalScheduled)} doses given${n(r.complianceRate) != null ? ` (${n(r.complianceRate)}%)` : ''}` : '',
        ...(notGiven.length ? [`Not given: ${notGiven.join('; ')}`] : []),
        r.generalNotes ? `Notes: ${s(r.generalNotes)}` : '', r.handoverNotes ? `Handover: ${s(r.handoverNotes)}` : '',
      ].filter(Boolean);
    } },
  { table: 'adverseEvents', topic: 'medicines', what: 'Adverse event', at: ['onsetAt', 'createdAt'], title: r => join([s(r.kind), s(r.drug || r.intervention), s(r.severity)]),
    include: r => r.status !== 'entered_in_error',
    describe: { lead: ['effects', 'description', 'action', 'treatment', 'dose', 'route', 'status', 'reviewNote', 'addedToAllergies', 'allergyText'], skip: ['kind', 'drug', 'drugKey', 'intervention', 'interventionType', 'severity', 'reportedByRole'] },
    course: r => `Adverse event: ${join([s(r.drug || r.intervention), s(r.severity).toLowerCase()], ', ')}` },

  // ── Investigations ────────────────────────────────────────────────────────
  { table: 'investigations', topic: 'tests', what: 'Investigation', at: ['completedAt', 'requestedAt', 'createdAt'], title: r => join([s(r.name || r.typeName), st(r).trim()]),
    include: r => !isWrittenReport(r),
    lines: r => [
      ...(Array.isArray(r.results) ? (r.results as Row[]).map(resultLine).filter(Boolean).slice(0, 10) : []),
      ...describe(r, { only: ['interpretation', 'clinicalDetails', 'notes'], max: 3 }),
      ...(r.status === 'rejected' && r.rejectionReason ? [`Not approved: ${s(r.rejectionReason)}`] : []),
    ] },
  { table: 'labRequests', topic: 'tests', what: 'Laboratory request', at: ['completedAt', 'requestedAt'], title: r => join([s(r.priority) !== 'Routine' ? s(r.priority) : '', st(r).trim()]),
    lines: r => [...(Array.isArray(r.tests) ? (r.tests as Row[]).map(t => (t.result ? resultLine(t) : s(t.name))).filter(Boolean) : []), ...(r.clinicalInfo ? [`Clinical information: ${s(r.clinicalInfo)}`] : [])] },
  { table: 'investigationRequestBundles', topic: 'tests', what: 'Investigation request', at: ['requestDate', 'createdAt'], title: r => join([s(r.sourceModule), st(r).trim()]),
    describe: { only: ['diagnosis', 'items', 'clinicalNotes', 'priority'] } },
  { table: 'histopathologyRequests', topic: 'tests', what: 'Histopathology', at: ['reportedAt', 'requestDate', 'createdAt'], title: r => join([s(r.specimenSite), st(r).trim()]),
    describe: { lead: ['diagnosis', 'specimenType', 'specimenSite', 'clinicalDiagnosis', 'grossDescription', 'microscopicDescription', 'margins', 'stageClassification', 'gradeClassification', 'synopticReport', 'pathologist'],
      skip: ['status', 'requestedBy', 'collector', 'fixative', 'fixationTime', 'pathologistSignature'] },
    course: r => (r.diagnosis ? `Histology (${s(r.specimenSite) || 'specimen'}): ${s(r.diagnosis)}` : `Specimen sent for histology: ${s(r.specimenSite) || s(r.specimenType)}`) },

  // ── Surgery ───────────────────────────────────────────────────────────────
  { table: 'surgeries', topic: 'surgery', what: 'Operation', at: ['actualStartTime', 'scheduledDate', 'createdAt'], title: r => join([s(r.procedureName), st(r).trim()]),
    describe: { lead: ['type', 'category', 'surgeon', 'assistant', 'anaesthetist', 'anaesthesiaType', 'operativeNotes', 'complications', 'complicationEntries', 'bloodLoss', 'specimenSent', 'specimenType', 'woundClass', 'implantPlaced', 'postOperativeInstructions', 'outstandingItems', 'followUpPlan'],
      skip: ['procedureName', 'procedureCode', 'status', 'preOperativeAssessment', 'whoChecklist', 'bookingApproval', 'redFlagReview', 'readinessOverride', 'intraOpRecord', 'patientPack', 'preopPackage', 'scrubNurse', 'circulatingNurse', 'procedureReviewModuleId', 'needsConference', 'conferenceCompletedAt', 'preopInfoNotes', 'dischargeType'], max: 14 },
    course: r => `${r.status === 'completed' ? 'Operation' : 'Operation planned'}: ${s(r.procedureName)}${r.status && r.status !== 'completed' ? ` (${s(r.status).toLowerCase()})` : ''}` },
  { table: 'preoperativeAssessments', topic: 'surgery', what: 'Pre-operative assessment', at: ['createdAt'], title: r => join([s(r.plannedProcedure), r.asaClass ? `ASA ${s(r.asaClass)}` : '', st(r).trim()]),
    describe: { lead: ['plannedDate', 'plannedAnaesthesia', 'surgicalUrgency', 'comorbidities', 'clinicalNotes', 'airwayAssessment', 'functionalCapacity', 'optimizationPlan', 'anaesthetistClearance', 'fastingInstructions', 'medicationInstructions', 'consentObtained'], skip: ['plannedProcedure', 'asaClass', 'status'] } },
  { table: 'postOperativeNotes', topic: 'surgery', what: 'Operation note', at: ['procedureDate', 'createdAt'], title: r => s(r.procedureName),
    describe: { lead: ['preOperativeDiagnosis', 'postOperativeDiagnosis', 'indication', 'procedurePerformed', 'findings', 'complications', 'bloodLoss', 'bloodTransfused', 'duration', 'specimens', 'medications', 'monitoringInstructions', 'drainCare', 'catheterCare', 'dietInstructions', 'followUpInstructions', 'suturRemovalDate', 'warningSigns'],
      skip: ['procedureName', 'procedureCode', 'structuredNote', 'patientEducation', 'whoChecklistCompleted', 'signInCompleted', 'timeOutCompleted', 'signOutCompleted', 'status', 'educationDeliveredBy'], labels: { suturRemovalDate: 'Suture removal' }, max: 16 } },
  { table: 'postOpCarePlans', topic: 'surgery', what: 'Post-operative care plan', at: ['surgeryDate', 'createdAt'], title: r => join([s(r.surgeryName), st(r).trim()]),
    describe: { lead: ['vitalSignsFrequency', 'painManagementProtocol', 'woundCareInstructions', 'mobilizationPlan', 'dietProgression', 'drainManagement', 'catheterCare', 'specialMonitoring', 'warningSignsToWatch', 'nursingInstructions', 'doctorInstructions'], skip: ['surgeryName', 'surgeonName', 'status', 'medicationSchedule', 'expectedRecoveryMilestones'] } },
  { table: 'postOpObservations', topic: 'surgery', what: 'Post-operative observations', at: ['recordedAt', 'createdAt'],
    describe: { lead: ['dayPostOp', 'overallCondition', 'observation', 'complicationPresent', 'escalationRequired'], skip: ['hourPostOp', 'shift'] },
    daily: dailyGeneric(() => TABLES.find(t => t.table === 'postOpObservations')!) },
  { table: 'surgicalOutcomes', topic: 'surgery', what: 'Surgical outcome', at: ['recordedAt', 'createdAt'], title: r => join([s(r.procedureName), r.windowDays ? `${s(r.windowDays)}-day review` : '']),
    describe: { lead: ['ssi', 'complications', 'returnToTheatre', 'readmission', 'vte', 'death', 'notes'], skip: ['procedureName', 'windowDays', 'operationDate'] } },
  { table: 'patientImplants', topic: 'surgery', what: 'Implant', at: ['createdAt'], title: r => join([s(r.type), s(r.side), s(r.site)], ' '),
    describe: { only: ['status', 'placedOn', 'placedWhere', 'removedOn', 'note'] } },

  // ── Wounds, grafts, scars, limbs ──────────────────────────────────────────
  { table: 'wounds', topic: 'wounds', what: 'Wound', at: ['createdAt'], title: r => join([s(r.location), s(r.type)]),
    describe: { lead: ['etiology', 'classification', 'length', 'width', 'depth', 'area', 'tissueType', 'exudateAmount', 'exudateType', 'odor', 'periWoundCondition', 'painLevel', 'healingProgress', 'dressingType', 'dressingFrequency'], skip: ['location', 'type'] } },
  { table: 'monitoredWounds', topic: 'wounds', what: 'Wound being tracked', at: ['dateFirstSeen', 'createdAt'], title: r => join([s(r.label), s(r.bodySide), s(r.anatomicalLocation)]),
    describe: { only: ['woundType', 'woundChronicity', 'etiology', 'cause', 'stage', 'dateOfInjury', 'status'] },
    course: r => `Wound first seen: ${join([s(r.bodySide), s(r.anatomicalLocation)], ' ') || s(r.label)}` },
  { table: 'woundAssessments', topic: 'wounds', what: 'Wound assessment', at: ['assessedAt', 'createdAt'],
    lines: r => [
      join([n(r.lengthCm) != null ? `${n(r.lengthCm)} × ${n(r.widthCm) ?? '?'}${n(r.depthCm) != null ? ` × ${n(r.depthCm)}` : ''} cm` : '', n(r.areaCm2) != null ? `area ${n(r.areaCm2)} cm²` : '']),
      join([n(r.granulationPct) ? `granulation ${n(r.granulationPct)}%` : '', n(r.sloughPct) ? `slough ${n(r.sloughPct)}%` : '', n(r.necroticPct) ? `necrotic ${n(r.necroticPct)}%` : '', n(r.escharPct) ? `eschar ${n(r.escharPct)}%` : '', n(r.epithelialPct) ? `epithelialised ${n(r.epithelialPct)}%` : '', n(r.exposedBonePct) ? `bone ${n(r.exposedBonePct)}%` : '', n(r.exposedTendonPct) ? `tendon ${n(r.exposedTendonPct)}%` : '', n(r.exposedHardwarePct) ? `hardware ${n(r.exposedHardwarePct)}%` : '']),
      ...describe(r, { only: ['healingStage', 'exudateAmount', 'exudateType', 'odor', 'painLevel', 'periWoundCondition', 'infectionSigns', 'foreignBodyNote', 'dressingType', 'dressingFrequency', 'clinicalDescription'], max: 8 }),
    ].filter(Boolean) },
  { table: 'woundMeasurements', topic: 'wounds', what: 'Wound measurement', at: ['createdAt'],
    describe: { only: ['lengthCm', 'widthCm', 'depthCm', 'areaCm2', 'granulationPercent', 'sloughPercent', 'necroticPercent', 'epithelialPercent', 'healthIndicator', 'notes'] } },
  { table: 'npwtSessions', topic: 'wounds', what: 'Negative pressure dressing', at: ['sessionDate', 'createdAt'], title: r => join([s(r.woundLocation), r.cycleNumber ? `cycle ${s(r.cycleNumber)}` : '']),
    describe: { lead: ['woundType', 'dimensions', 'pressureSetting', 'therapyMode', 'woundCondition', 'exudateAmount', 'exudateType', 'granulationPercent', 'clinicalNotes', 'complications', 'nextChangeDate'], skip: ['woundLocation', 'cycleNumber', 'machineCode', 'timerCode', 'consumables', 'materials', 'agentsUsed', 'cleaningAgents'] } },
  { table: 'skinGraftRecords', topic: 'wounds', what: 'Skin graft', at: ['performedAt', 'createdAt'], title: r => join([s(r.graftType), s(r.recipientSite)]),
    describe: { lead: ['donorSite', 'meshRatio', 'recipientArea', 'fixationMethod', 'dressingType', 'finalTakePercentage', 'assessments', 'notes'], skip: ['graftType', 'recipientSite'] },
    course: r => `Skin graft: ${join([s(r.graftType), s(r.recipientSite)], ' to ')}` },
  { table: 'skinGraftEpisodes', topic: 'wounds', what: 'Graft episode', at: ['graftedAt', 'createdAt'], title: r => join([s(r.label), s(r.graftType), st(r).trim()]),
    describe: { only: ['meshRatio', 'graftThicknessMm'] } },
  { table: 'graftSites', topic: 'wounds', what: 'Graft site', at: ['baselineAt', 'createdAt'], title: r => join([s(r.kind), s(r.bodySide), s(r.anatomicalLocation)]),
    describe: { only: ['label', 'baselineAreaCm2', 'status'] } },
  { table: 'graftPhotoAssessments', topic: 'wounds', what: 'Graft check', at: ['capturedAt', 'createdAt'], title: r => join([s(r.kind), r.postOpDay != null ? `day ${s(r.postOpDay)} after surgery` : '']),
    describe: { only: ['measurement', 'graft', 'donor', 'review'] } },
  { table: 'scarCases', topic: 'wounds', what: 'Scar', at: ['onsetAt', 'createdAt'], title: r => join([s(r.label), s(r.laterality), s(r.anatomicalSite)]),
    describe: { only: ['classification', 'causeOfScar', 'priorTreatments', 'status'] } },
  { table: 'scarAssessments', topic: 'wounds', what: 'Scar assessment', at: ['assessedAt', 'createdAt'], title: r => (r.isBaseline ? 'baseline' : ''),
    describe: { only: ['morphometry', 'exam', 'patientReported', 'validatedScores', 'clinicianNotes'] } },
  { table: 'scarTreatments', topic: 'wounds', what: 'Scar treatment', at: ['administeredAt', 'createdAt'], title: r => join([s(r.kind), r.sessionNumber ? `session ${s(r.sessionNumber)}` : '']),
    describe: { only: ['detail', 'dose', 'route', 'adverseEvents', 'notes'] } },
  { table: 'scarAlerts', topic: 'wounds', what: 'Scar alert', at: ['createdAt'], title: r => join([s(r.priority), s(r.kind)]),
    describe: { only: ['message', 'evidence', 'acknowledgedAt', 'overrideReason'] } },
  { table: 'keloidCarePlans', topic: 'wounds', what: 'Keloid care plan', at: ['diagnosisDate', 'createdAt'], title: st,
    describe: { only: ['clinicalSummary', 'identifiedProblems', 'riskFactors', 'comorbidities', 'treatmentPlan', 'allTestsCleared', 'patientConsentObtained'] } },
  { table: 'stiAssessments', topic: 'wounds', what: 'Soft tissue infection', at: ['createdAt'], title: r => join([s(r.classificationName || r.classification), s(r.severity)]),
    describe: { lead: ['location', 'onsetDate', 'clinicalFeatures', 'redFlags', 'lrinecScore', 'lrinecRisk', 'qsofaScore', 'hba1c', 'comorbidities', 'generatedTreatmentPlan', 'additionalNotes'], skip: ['classification', 'classificationName', 'severity'] },
    course: r => `Soft tissue infection: ${s(r.classificationName || r.classification)}` },
  { table: 'stiDebridementRecords', topic: 'wounds', what: 'Debridement', at: ['debridementDate', 'createdAt'], title: r => join([r.debridementNumber ? `number ${s(r.debridementNumber)}` : '', s(r.procedureType)]),
    describe: { lead: ['areasDebrided', 'findings', 'extentOfNecrosis', 'tissueViability', 'woundDimensions', 'woundBedDescription', 'closureMethod', 'dressingType', 'cultureResults', 'complications', 'nextDebridementDate', 'postOpInstructions'], skip: ['debridementNumber', 'procedureType', 'debridementTime'] },
    course: r => `Debridement${r.debridementNumber ? ` ${s(r.debridementNumber)}` : ''}${Array.isArray(r.areasDebrided) && r.areasDebrided.length ? `: ${(r.areasDebrided as unknown[]).map(s).join(', ')}` : ''}` },
  { table: 'lymphedemaAssessments', topic: 'wounds', what: 'Lymphoedema assessment', at: ['assessmentDate', 'createdAt'], title: r => join([s(r.affectedLimb), r.islStage ? `ISL stage ${s(r.islStage)}` : '']),
    describe: { lead: ['etiology', 'etiologyDetails', 'durationMonths', 'stemmerSign', 'pittingGrade', 'volumeDifferencePercent', 'episodesOfCellulitis', 'currentTreatmentPhase', 'clinicalNotes'], skip: ['affectedLimb', 'islStage'], max: 10 } },
  { table: 'lymphedemaMonitoringRecords', topic: 'wounds', what: 'Lymphoedema review', at: ['recordedAt', 'recordDate', 'createdAt'], title: r => join([s(r.treatmentPhase), r.sessionNumber ? `session ${s(r.sessionNumber)}` : '']),
    describe: { only: ['calculatedVolumeMl', 'volumeChangeFromBaseline', 'volumeChangeFromLast', 'pittingGrade', 'painScore', 'compressionCompliance', 'signsOfInfection', 'infectionDetails', 'clinicianNotes', 'planAdjustments'] } },
  { table: 'postOpLymphedemaMonitoring', topic: 'wounds', what: 'Lymphoedema surgery check', at: ['monitoredAt', 'createdAt'], title: r => (r.postOpDay != null ? `day ${s(r.postOpDay)}` : ''),
    describe: { only: ['woundStatus', 'woundDetails', 'drainOutput', 'limbColor', 'limbTemperature', 'capillaryRefillSeconds', 'pulseStatus', 'complications', 'notes'] } },
  { table: 'limbSalvageAssessments', topic: 'wounds', what: 'Limb salvage assessment', at: ['assessmentDate', 'createdAt'], title: r => join([s(r.affectedSide), r.wagnerGrade != null ? `Wagner ${s(r.wagnerGrade)}` : '']),
    describe: { lead: ['woundLocation', 'woundSize', 'recommendedManagement', 'recommendedAmputationLevel', 'treatmentPlan', 'osteomyelitis', 'sepsis', 'dopplerFindings', 'progressNotes', 'actualOutcome', 'notes'], skip: ['affectedSide', 'wagnerGrade', 'patientAge', 'patientGender'], max: 12 },
    course: r => `Limb salvage assessment${r.recommendedManagement ? `: ${s(r.recommendedManagement).toLowerCase()}` : ''}` },
  { table: 'padAssessments', topic: 'wounds', what: 'Peripheral arterial assessment', at: ['assessedAt', 'createdAt'], title: r => join([s(r.side), r.isBaseline ? 'baseline' : '']),
    describe: { only: ['presentation', 'perfusion', 'wifi', 'clinicianAssessment', 'clinicianPlan', 'reconstructionPlan'] } },
  { table: 'vascularInterventions', topic: 'wounds', what: 'Vascular procedure', at: ['performedAt', 'createdAt'], title: r => join([s(r.kind), s(r.side)]),
    describe: { only: ['indication', 'detail', 'operator', 'complications', 'outcome'] },
    course: r => `Vascular procedure: ${join([s(r.kind), s(r.side)])}` },

  // ── Burns ─────────────────────────────────────────────────────────────────
  { table: 'burnAssessments', topic: 'burns', what: 'Burn assessment', at: ['timeOfInjury', 'createdAt'], title: r => join([s(r.burnType), n(r.tbsaPercentage) != null ? `${n(r.tbsaPercentage)}% TBSA` : '']),
    describe: { lead: ['mechanism', 'timeOfInjury', 'burnDepth', 'affectedAreas', 'inhalationInjury', 'associatedInjuries', 'parklandFormula', 'absiScore', 'tetanusStatus', 'weightKg'], skip: ['burnType', 'tbsaPercentage', 'weightSource', 'weightAt'] },
    course: r => `Burn: ${join([s(r.burnType), n(r.tbsaPercentage) != null ? `${n(r.tbsaPercentage)}% TBSA` : ''])}` },
  { table: 'burnMonitoringRecords', topic: 'burns', what: 'Burn monitoring', at: ['recordedAt', 'createdAt'],
    describe: { lead: ['vitals', 'urineOutput', 'fluidAdministered', 'gcsScore', 'painScore', 'woundStatus', 'labs', 'notes'] },
    daily: dailyGeneric(() => TABLES.find(t => t.table === 'burnMonitoringRecords')!) },
  { table: 'escharotomyRecords', topic: 'burns', what: 'Escharotomy', at: ['procedureDateTime', 'date', 'createdAt'], title: r => s(r.site || r.location),
    describe: { only: ['indication', 'technique', 'incisionLength', 'preOperativeFindings', 'postOperativeFindings', 'complications', 'surgeon'] },
    course: r => `Escharotomy: ${s(r.site || r.location)}` },
  { table: 'burnCarePlans', topic: 'burns', what: 'Burn care plan', at: ['createdAt'], title: r => join([s(r.currentPhase), st(r).trim()]),
    describe: { only: ['resuscitationGoals', 'woundCareGoals', 'nutritionGoals', 'rehabilitationGoals', 'fluidOrders', 'medicationOrders', 'woundCareOrders'] } },

  // ── Blood ─────────────────────────────────────────────────────────────────
  { table: 'bloodTransfusions', topic: 'blood', what: 'Blood transfusion', at: ['transfusionStart', 'requestDate', 'createdAt'], title: r => join([s(r.productType), st(r).trim()]),
    describe: { lead: ['indication', 'hemoglobinLevel', 'products', 'volumeMl', 'patientBloodGroup', 'crossmatchResult', 'transfusionStart', 'transfusionEnd', 'reactionOccurred', 'reactionType', 'reactionSeverity', 'reactionManagement', 'outcome', 'notes'],
      skip: ['productType', 'status', 'unitNumber', 'donorBloodGroup', 'donorRhFactor', 'consentWitness', 'administeredBy', 'witnessedBy', 'preVitals', 'monitoringVitals', 'postVitals', 'crossmatchBy'], labels: { hemoglobinLevel: 'Haemoglobin before' } },
    course: r => `Blood transfusion: ${s(r.productType) || 'blood'}${r.reactionOccurred ? ' (reaction)' : ''}` },
  { table: 'transfusionOrders', topic: 'blood', what: 'Transfusion order', at: ['orderDate', 'createdAt'], title: r => join([s(r.productType), r.numberOfUnits ? `${s(r.numberOfUnits)} unit(s)` : '', st(r).trim()]),
    describe: { only: ['indication', 'diagnosis', 'hemoglobinLevel', 'plateletCount', 'patientBloodGroup', 'patientGenotype', 'crossmatchResult', 'urgency'] } },
  { table: 'transfusionMonitoringCharts', topic: 'blood', what: 'Transfusion chart', at: ['chartDate', 'createdAt'], title: r => s(r.productType),
    describe: { only: ['startTime', 'endTime', 'totalVolumeTransfused', 'complications', 'outcome', 'doctorReview'] } },

  // ── Nutrition and fluids ──────────────────────────────────────────────────
  { table: 'nutritionAssessments', topic: 'nutrition', what: 'Nutrition assessment', at: ['assessedAt', 'assessmentDate', 'createdAt'], describe: { max: 10 } },
  { table: 'nutritionPlans', topic: 'nutrition', what: 'Nutrition plan', at: ['startDate', 'createdAt'], title: r => join([s(r.title ?? r.name), st(r).trim()]),
    describe: { skip: ['optimiser', 'title', 'name', 'status', 'meals', 'days', 'weekPlan'], max: 10 } },
  { table: 'nutritionMeasurements', topic: 'nutrition', what: 'Nutrition measurement', at: ['measuredAt', 'createdAt'],
    lines: r => [join([s(r.kind), `${s(r.value)}${r.unit ? ` ${s(r.unit)}` : ''}`, r.method ? `(${s(r.method).toLowerCase()})` : ''], ' '), ...(r.notes ? [`Notes: ${s(r.notes)}`] : [])] },
  { table: 'nutritionIntake', topic: 'nutrition', what: 'Food intake', at: ['date', 'createdAt'],
    lines: r => [join([n(r.kcal) != null ? `${n(r.kcal)} kcal` : '', n(r.proteinG) != null ? `protein ${n(r.proteinG)} g` : '']), ...(Array.isArray(r.items) && r.items.length ? [`Items: ${valueText(r.items)}`] : []), ...(r.notes ? [`Notes: ${s(r.notes)}`] : [])].filter(Boolean) },
  { table: 'nutritionApprovals', topic: 'nutrition', what: 'Nutrition plan decision', at: ['decidedAt', 'createdAt'], title: r => s(r.decision), describe: { only: ['reason'] } },
  { table: 'fluidBalanceEntries', topic: 'nutrition', what: 'Fluid balance', at: ['at', 'startedAt', 'createdAt'], include: r => !r.enteredInErrorAt, daily: fluidsDay },

  // ── Observations ──────────────────────────────────────────────────────────
  { table: 'vitalSigns', topic: 'observations', what: 'Vital signs', at: ['recordedAt'], daily: vitalsDay },
  { table: 'calculatorResults', topic: 'education', what: 'Score', at: ['calculatedAt', 'createdAt'], title: r => join([s(r.calculatorName || r.calculatorType), s(r.resultValue ?? r.score)], ': '),
    describe: { only: ['resultInterpretation', 'riskLevel', 'band', 'recommendations', 'notes'] } },

  // ── MDT, referrals, meetings ──────────────────────────────────────────────
  { table: 'mdtEntries', topic: 'mdt', what: 'Specialist review', at: ['reviewedAt', 'createdAt'], title: r => join([s(r.specialty), s(r.mdtDoctorDesignation)]),
    describe: { lead: ['reason', 'findings', 'impression', 'diagnoses', 'recommendations', 'investigations', 'prescriptions', 'followUp'], skip: ['specialty', 'mdtDoctorDesignation', 'setting', 'harmonisation', 'harmonisationStatus', 'authorRole'] },
    course: r => `${s(r.specialty) || 'Specialist'} review${r.impression ? `: ${s(r.impression)}` : ''}` },
  { table: 'mdtMeetings', topic: 'mdt', what: 'MDT meeting', at: ['scheduledDate', 'createdAt'], title: r => join([s(r.title), st(r).trim()]),
    describe: { only: ['agenda', 'minutes', 'decisions', 'nextMeetingDate'] },
    course: r => `MDT meeting${r.title ? `: ${s(r.title)}` : ''}` },
  { table: 'meetingMinutes', topic: 'mdt', what: 'Meeting minutes', at: ['meetingDate', 'createdAt'], title: r => s(r.title),
    describe: { only: ['clinicalNotes', 'decisionsReached', 'keyPoints', 'actionItems', 'nextSteps'] } },
  { table: 'referrals', topic: 'mdt', what: 'Referral', at: ['referralDate', 'createdAt'], title: r => join([s(r.toSpecialty), r.toSpecialistName ? s(r.toSpecialistName) : '', r.toHospitalName ? s(r.toHospitalName) : '', st(r).trim()]),
    describe: { only: ['reason', 'referralQuestions', 'currentDiagnosis', 'clinicalSummary', 'priority', 'responseNotes', 'declineReason'] },
    course: r => `Referred to ${join([s(r.toSpecialty), s(r.toSpecialistName), s(r.toHospitalName)]) || 'a specialist'}${r.status ? ` (${s(r.status).toLowerCase()})` : ''}` },

  // ── Tumour board ──────────────────────────────────────────────────────────
  { table: 'tumourBoardCases', topic: 'cancer', what: 'Tumour board case', at: ['dateOfDiagnosis', 'createdAt'], title: r => join([s(r.diagnosis), s(r.currentStageFormatted)]),
    describe: { only: ['primarySite', 'laterality', 'histologicType', 'treatmentIntent', 'performanceStatus', 'comorbidities', 'status', 'lastBoardDate'] },
    course: r => `Cancer diagnosis: ${join([s(r.diagnosis), s(r.currentStageFormatted)])}` },
  { table: 'tumourBoardAssessments', topic: 'cancer', what: 'Staging', at: ['assessedAt', 'createdAt'], title: r => join([s(r.stagingSystem), s(r.stageFormatted)]),
    describe: { only: ['stageDescription', 'tCategory', 'nCategory', 'mCategory', 'histologicType', 'histologicGrade', 'margins', 'localSpread', 'regionalSpread', 'metastaticSpread', 'molecularFindings', 'notes'] } },
  { table: 'tumourBoardPlans', topic: 'cancer', what: 'Tumour board plan', at: ['boardDate', 'createdAt'], title: r => join([s(r.intent), r.ratified ? 'ratified' : 'not yet ratified']),
    describe: { only: ['summary', 'items', 'specialties', 'caveats', 'boardMembers'] },
    course: r => `Tumour board plan${r.intent ? ` (${s(r.intent).toLowerCase()})` : ''}` },
  { table: 'tumourBoardReferrals', topic: 'cancer', what: 'Tumour board referral', at: ['sentAt', 'createdAt'], title: r => join([s(r.specialtyLabel || r.specialty), st(r).trim()]),
    describe: { only: ['subject', 'body', 'requestedItems', 'urgency'] } },
  { table: 'tumourBoardSurveillance', topic: 'cancer', what: 'Surveillance', at: ['dueDate', 'createdAt'], title: r => join([s(r.title), st(r).trim()]),
    describe: { only: ['detail', 'findings', 'completedAt'] } },

  // ── Substance use (sensitive) ─────────────────────────────────────────────
  { table: 'substanceUseAssessments', topic: 'substance', what: 'Substance use assessment', at: ['assessmentDate', 'createdAt'], title: r => join([s(r.primarySubstance), st(r).trim()]), sensitive: true,
    describe: { only: ['substances', 'polySubstanceUse', 'addictionSeverityScore', 'withdrawalRiskPrediction', 'careSettingDecision', 'relevantComorbidities', 'psychiatricHistory', 'clinicalSummary', 'nextReviewDate'] } },
  { table: 'substanceUseClinicalSummaries', topic: 'substance', what: 'Substance use summary', at: ['generatedAt', 'assessmentDate'], sensitive: true,
    describe: { only: ['riskClassification', 'recommendedPathway', 'keyFindings', 'recommendedInterventions', 'monitoringChecklist', 'followUpSchedule'] } },
  { table: 'detoxEpisodes', topic: 'substance', what: 'Detoxification episode', at: ['startedAt', 'createdAt'], title: r => join([s(r.substanceName || r.substanceCategory), st(r).trim()]), sensitive: true,
    describe: { only: ['protocol', 'protocolNotes', 'setting', 'closedAt', 'outcome', 'referredTo', 'summary'] } },
  { table: 'detoxMonitoringRecords', topic: 'substance', what: 'Withdrawal monitoring', at: ['recordedAt', 'createdAt'], sensitive: true,
    describe: { lead: ['scaleType', 'scaleTotal', 'ciwaScore', 'cowsScore', 'withdrawalSymptoms', 'redFlags', 'medicationsGiven', 'interventions', 'notes'], skip: ['scaleItems', 'entryKind'] },
    daily: dailyGeneric(() => TABLES.find(t => t.table === 'detoxMonitoringRecords')!) },
  { table: 'detoxFollowUps', topic: 'substance', what: 'Substance use follow-up', at: ['actualDate', 'scheduledDate', 'createdAt'], title: r => join([s(r.followUpType), st(r).trim()]), sensitive: true,
    describe: { only: ['currentStatus', 'relapseRiskLevel', 'adherenceToRecommendations', 'clinicalNotes', 'nextSteps'] } },

  // ── Home care ─────────────────────────────────────────────────────────────
  { table: 'homeCareEnrolments', topic: 'home_care', what: 'Home care enrolment', at: ['activatedAt', 'createdAt'], title: st,
    describe: { only: ['coordinatorName', 'notes', 'completedAt', 'withdrawnAt', 'withdrawnReason'] },
    course: r => (r.activatedAt ? 'Home care started' : null) },
  { table: 'homeCareVisits', topic: 'home_care', what: 'Home visit', at: ['submittedAt', 'createdAt'], title: r => join([s(r.memberRole), r.urgent ? 'urgent' : '', r.durationMinutes ? `${s(r.durationMinutes)} min` : '']),
    describe: { only: ['services', 'vitals', 'wound', 'medicines', 'redFlags', 'notes', 'handover', 'reviewNote'] } },
  { table: 'homeCareReports', topic: 'home_care', what: 'Home care report', at: ['approvedAt', 'createdAt'], title: r => join([`${fmtDate(r.periodStart)} to ${fmtDate(r.periodEnd)}`, st(r).trim()]),
    include: r => r.status === 'approved' || r.status === 'sent',
    describe: { only: ['body'], labels: { body: 'Report' } } },

  // ── Education ─────────────────────────────────────────────────────────────
  { table: 'patientEducationRecords', topic: 'education', what: 'Education', at: ['deliveredAt', 'createdAt'], title: r => s(r.topicTitle),
    describe: { only: ['deliveryMethod', 'comprehensionLevel', 'teachBackSuccessful', 'barriers', 'materialsProvided', 'familyMemberPresent', 'followUpNotes', 'notes'] } },

  // ── Appointments ──────────────────────────────────────────────────────────
  { table: 'appointments', topic: 'appointments', what: 'Appointment', at: ['appointmentDate', 'createdAt'],
    title: r => join([r.appointmentTime ? s(r.appointmentTime) : '', s(r.type), r.clinicianName ? `with ${s(r.clinicianName)}` : '', st(r).trim()]),
    describe: { only: ['reasonForVisit', 'location', 'priority', 'outcomeNotes', 'notes'] } },
];

/** Kept out on purpose: not part of the patient's care. */
export const NOT_CLINICAL = ['invoices', 'activityBillingRecords', 'consumableBOMs', 'consumableRequests', 'chatRooms', 'videoConferences',
  'appointmentReminders', 'treatmentReminders', 'npwtNotifications', 'investigationApprovalLogs', 'scanJobs', 'shoppingChecklists',
  'homeCareDutyEvents', 'doctorAssignments', 'nurseAssignments', 'staffPatientAssignments', 'nursePatientAssignments',
  'scribePlanAttachments', 'substanceUseConsents'];

/** Shown in their own slides (reports, documents, photographs). */
export const OWN_SLIDES = ['patientPhotos', 'scannedDocuments', 'homeCareVisitPhotos'];

export const fmtEntryDate = fmtDate;
export { word };
