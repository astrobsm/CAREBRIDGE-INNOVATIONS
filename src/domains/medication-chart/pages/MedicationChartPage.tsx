/**
 * Medication Chart (MAR) Page
 * AstroHEALTH Innovations in Healthcare
 * 
 * Comprehensive medication administration record for nurses
 * to track and document medication administration.
 */

import { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { format } from 'date-fns';
import {
  Pill,
  Plus,
  Search,
  User,
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Activity,
  Users,
  Minus,
  PauseCircle,
} from 'lucide-react';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import type { Patient, Admission } from '../../../types';
import type {
  DailyMedicationChart,
  MedicationAdministration,
  ScheduledMedication,
  AdministrationStatus,
} from '../types';
import { ADMINISTRATION_STATUSES } from '../types';
import { Sheet } from '../../../components/motion';
import { confirmedReactions } from '../../riskScores/adverseEvents';
import { ageInYears } from '../../../utils/safeDate';
// The chart is kept in step with the prescriptions, and doses are recorded, by the shared medication module
// (src/domains/medications): the same engine as the patient's Medications tab.
import { syncDayChart } from '../../medications/service';
import { pickDayChart } from '../../medications/chart';
import { chartDoses } from '../../medications/doses';
import AdministerDoseForm from '../../medications/components/AdministerDoseForm';
import ReactionBanner from '../../medications/components/ReactionBanner';
import { patientFullName } from '../../../utils/patientName';
// Result warnings on each charted medicine (kidney, potassium, clotting, liver, glucose): the same rules as the Medications tab.
import toast from 'react-hot-toast';
import { continueDespiteResult } from '../../medications/service';
import { lineRefOfMed } from '../../medications/withdrawal';
import { resultFlags } from '../../medications/safety/resultRules';
import { useResultFacts } from '../../medications/safety/useResultFacts';
import { abxFlags } from '../../medications/safety/antibioticRules';
import { comboFlags } from '../../medications/safety/antibioticCombos';
import { useAbxFacts } from '../../medications/safety/useAbxFacts';
import { AbxReviewControl, isAbxLine } from '../../medications/safety/components/AbxStewardship';
import ResultRxWarnings, { openResultFlags } from '../../medications/safety/components/ResultRxWarnings';
import type { SafetyFlag } from '../../mdt/records';
import type { Medication, Prescription } from '../../../types';
import { patientLines, type RxLine } from '../../medications/lines';
import type { DraftLine, Replaces } from '../../medications/prescribe';
import { ChangeForm, WithholdForm } from '../../medications/components/ChangeStopForm';
import PrescribeForm from '../../medications/components/PrescribeForm';
import { canSign } from '../../clinical/clerking/lifecycle';
import { actorOf } from '../../clinical/services/clerkingService';

// Standard medication times
const MEDICATION_TIMES = [
  { label: '06:00', period: 'morning' },
  { label: '08:00', period: 'morning' },
  { label: '10:00', period: 'morning' },
  { label: '12:00', period: 'afternoon' },
  { label: '14:00', period: 'afternoon' },
  { label: '16:00', period: 'afternoon' },
  { label: '18:00', period: 'afternoon' },
  { label: '20:00', period: 'night' },
  { label: '22:00', period: 'night' },
];

export default function MedicationChartPage() {
  const { user } = useAuth();
  const [selectedPatient, setSelectedPatient] = useState<(Patient & { admission?: Admission }) | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDate, setSelectedDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [selectedMedication, setSelectedMedication] = useState<ScheduledMedication | null>(null);
  const [selectedTime, setSelectedTime] = useState<string>('');
  const navigate = useNavigate();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 60_000); return () => clearInterval(t); }, []);

  // Use useLiveQuery for reactive data - admitted patients
  const activeAdmissions = useLiveQuery(
    () => db.admissions.filter(a => a.status === 'active').toArray(),
    []
  );

  const patientIds = useMemo(
    () => activeAdmissions?.map(a => a.patientId) || [],
    [activeAdmissions]
  );

  const patients = useLiveQuery(
    async () => {
      if (patientIds.length === 0) return [];
      return db.patients.filter(p => patientIds.includes(p.id)).toArray();
    },
    [patientIds]
  );

  // Combine patients with their admissions reactively
  const admittedPatients = useMemo(() => {
    if (!patients || !activeAdmissions) return [];
    return patients.map((p: Patient) => ({
      ...p,
      admission: activeAdmissions.find(a => a.patientId === p.id),
    }));
  }, [patients, activeAdmissions]);

  // Use useLiveQuery for medication charts - reactive updates
  const medicationCharts = useLiveQuery(
    () => db.medicationCharts.toArray(),
    []
  );

  const isLoading = activeAdmissions === undefined || patients === undefined || medicationCharts === undefined;

  // Opened for one patient (?patientId=): open their chart once the admitted
  // list has loaded. The chart is for inpatients, so a patient who is not
  // admitted is reported rather than silently ignored.
  const [searchParams] = useSearchParams();
  const linkedPatientId = searchParams.get('patientId');
  const linkedApplied = useRef(false);
  const [linkedNotAdmitted, setLinkedNotAdmitted] = useState(false);
  useEffect(() => {
    if (!linkedPatientId || linkedApplied.current || isLoading) return;
    linkedApplied.current = true;
    const match = admittedPatients.find(p => p.id === linkedPatientId);
    if (match) setSelectedPatient(cur => cur ?? match);
    else setLinkedNotAdmitted(true);
  }, [linkedPatientId, isLoading, admittedPatients]);

  // The selected day's chart, kept in step with the prescriptions by the shared medication module: a
  // medicine prescribed later in the day appears, a withdrawn or replaced one is ended (never deleted).
  const selectedDay = useMemo(() => { const [y, m, d] = selectedDate.split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }, [selectedDate]);
  const currentChart: DailyMedicationChart | null = useMemo(
    () => (selectedPatient && medicationCharts ? pickDayChart(medicationCharts, selectedPatient.id, selectedDay) : null),
    [selectedPatient, medicationCharts, selectedDay],
  );
  const selectedPatientId = selectedPatient?.id;
  const rxSig = useLiveQuery(
    async () => (selectedPatientId ? (await db.prescriptions.where('patientId').equals(selectedPatientId).toArray())
      .map(p => `${p.id}:${p.status}:${p.supersededAt ?? ''}:${(p.medications ?? []).map(m => `${m.id}${m.withdrawnAt ?? ''}${m.heldAt ?? ''}${m.completedAt ?? ''}`).join(',')}`).join('|') : ''),
    [selectedPatientId],
  );
  useEffect(() => {
    if (!selectedPatientId || rxSig === undefined) return;
    void syncDayChart(selectedPatientId, user ?? null, { day: selectedDay }).catch(error => console.error('Error preparing the medication chart:', error));
  }, [selectedPatientId, rxSig, selectedDay, user]);

  const chartPatientId = currentChart?.patientId;
  const chartReactions = confirmedReactions(useLiveQuery(
    () => (chartPatientId ? db.adverseEvents.where('patientId').equals(chartPatientId).toArray() : []), [chartPatientId],
  ) ?? []);
  const doses = useMemo(() => chartDoses(currentChart, now), [currentChart, now]);
  // The grid's columns: the standard times and any other time on the chart (a stat dose, 00:00 / 02:00).
  const columns = useMemo(() => {
    const extra = (currentChart?.scheduledMedications ?? []).flatMap(m => m.scheduledTimes ?? []);
    const order = (t: string) => (t === '00:00' ? '24:00' : t);
    return [...new Set([...MEDICATION_TIMES.map(t => t.label), ...extra])].sort((a, b) => order(a).localeCompare(order(b)));
  }, [currentChart]);
  const slotOf = (medicationId: string, time: string) => doses.rows.find(r => r.row.id === medicationId)?.slots.find(s => s.time === time);

  // Result warnings per charted medicine (owner 30 Dec 2026): held and ended rows are skipped; a doctor can continue with a
  // reason saved on the prescription line, exactly as on the Medications tab.
  const doctor = canSign(user ? actorOf(user) : null);
  const chartPrescriptions = useLiveQuery(
    () => (chartPatientId ? db.prescriptions.where('patientId').equals(chartPatientId).toArray() : Promise.resolve([] as Prescription[])), [chartPatientId],
  );
  const resultFactsNow = useResultFacts(chartPatientId);
  const lineOfRow = (m: ScheduledMedication): { rx: Prescription; med: Medication } | null => {
    const rx = (chartPrescriptions ?? []).find(p => p.id === m.prescriptionId);
    const name = (m.medicationName || '').trim().toLowerCase();
    const med = rx?.medications?.find(x => (m.medicationId ? x.id === m.medicationId : (x.name || '').trim().toLowerCase() === name));
    return rx && med ? { rx, med } : null;
  };
  const resultsByRow = useMemo(() => {
    const out = new Map<string, SafetyFlag[]>();
    if (!resultFactsNow || !currentChart) return out;
    const running = currentChart.scheduledMedications.filter(m => !m.heldAt && (!m.endDate || new Date(m.endDate).getTime() > now.getTime()));
    const flags = resultFlags(running.map(m => ({ lineId: `mar:${m.id}`, name: m.medicationName, route: m.route })), resultFactsNow);
    for (const fl of flags) for (const id of fl.lineIds) out.set(id, [...(out.get(id) ?? []), fl]);
    return out;
  }, [resultFactsNow, currentChart, now]);
  // A result warning's Withhold and Change / stop (doctors; owner 30 Dec 2026): the Medications tab's own forms.
  const chartLines = useMemo(() => patientLines(chartPrescriptions ?? [], now).active, [chartPrescriptions, now]);
  const rxLineOfRow = (m: ScheduledMedication): RxLine | null => {
    const line = lineOfRow(m);
    return line ? chartLines.find(l => l.prescription.id === line.rx.id && lineRefOfMed(l.med) === lineRefOfMed(line.med)) ?? null : null;
  };
  // Antibiotic stewardship per charted antibiotic (owner 30 Dec 2026): culture against the drug, IV to oral, prophylaxis beyond 24 hours.
  const abxFactsNow = useAbxFacts(chartPatientId);
  const abxByRow = useMemo(() => {
    const out = new Map<string, SafetyFlag[]>();
    if (!abxFactsNow || !currentChart) return out;
    const running = currentChart.scheduledMedications.filter(m => !m.heldAt && (!m.endDate || new Date(m.endDate).getTime() > now.getTime()));
    const flags = abxFlags(running.map(m => {
      const rx = rxLineOfRow(m);
      return {
        lineId: `mar:${m.id}`, name: m.medicationName, route: m.route, frequency: rx?.med.frequency, instructions: rx?.med.instructions,
        duration: rx?.med.duration, startedAt: rx?.startedAt ?? new Date(now.getTime()), indication: rx?.med.abxIndication,
      };
    }), abxFactsNow);
    // Antimicrobial combinations across the charted medicines (owner 30 Dec 2026, DRAFT).
    const combos = comboFlags(running.map(m => ({ lineId: `mar:${m.id}`, name: m.medicationName, route: m.route, indication: rxLineOfRow(m)?.med.abxIndication })), abxFactsNow);
    for (const fl of [...flags, ...combos]) for (const id of fl.lineIds) out.set(id, [...(out.get(id) ?? []), fl]);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abxFactsNow, currentChart, chartLines, chartPrescriptions, now]);
  type RowAction = { kind: 'withhold' | 'change'; line: RxLine } | { kind: 'prescribe'; initial: DraftLine[]; replaces: Replaces };
  const [rowAction, setRowAction] = useState<RowAction | null>(null);
  const continueResult = async (m: ScheduledMedication, fl: SafetyFlag, why: string) => {
    const line = lineOfRow(m);
    if (!user || !line) return;
    try {
      await continueDespiteResult(line.rx.id, lineRefOfMed(line.med), fl, why, user);
      toast.success(`${m.medicationName}: continued, reason saved`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Could not save the reason');
    }
  };

  // Open the dose sheet (time empty: a dose outside the schedule, e.g. when needed)
  const openAdminModal = (medication: ScheduledMedication, time: string) => {
    setSelectedMedication(medication);
    setSelectedTime(time);
    setShowAdminModal(true);
  };

  const closeAdminModal = () => {
    setShowAdminModal(false);
    setSelectedMedication(null);
    setSelectedTime('');
  };

  // Get administration status for a medication at a specific time
  const getAdministrationStatus = (medicationId: string, time: string): MedicationAdministration | undefined => {
    return currentChart?.administrations.find(
      a => a.scheduledMedicationId === medicationId && a.scheduledTime === time && !a.unscheduled
    );
  };

  // Filter patients
  const filteredPatients = admittedPatients.filter(patient =>
    !searchTerm ||
    (patient.firstName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (patient.lastName || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
    (patient.hospitalNumber || '').toLowerCase().includes(searchTerm.toLowerCase())
  );

  // Get status icon
  const getStatusIcon = (status: AdministrationStatus) => {
    switch (status) {
      case 'given':
        return <CheckCircle2 className="w-5 h-5 text-green-600" />;
      case 'withheld':
        return <Minus className="w-5 h-5 text-yellow-600" />;
      case 'refused':
        return <XCircle className="w-5 h-5 text-orange-600" />;
      case 'not_available':
        return <AlertTriangle className="w-5 h-5 text-red-600" />;
      default:
        return <Clock className="w-5 h-5 text-gray-400" />;
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-sky-600" />
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 mb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-gray-900 flex items-center gap-3">
            <Pill className="w-7 h-7 text-emerald-600" />
            Medication Chart
          </h1>
          <p className="text-sm sm:text-base text-gray-600 mt-1">
            Medication Administration Record (MAR) for admitted patients
          </p>
        </div>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2 text-sm text-gray-600">
            <User size={16} />
            <span>Nurse: {user?.firstName} {user?.lastName}</span>
          </div>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-emerald-100 rounded-lg">
              <Users className="w-5 h-5 text-emerald-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">{admittedPatients.length}</p>
              <p className="text-xs text-gray-500">Admitted Patients</p>
            </div>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-blue-100 rounded-lg">
              <Pill className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {medicationCharts.filter(c => format(new Date(c.chartDate), 'yyyy-MM-dd') === selectedDate).length}
              </p>
              <p className="text-xs text-gray-500">Charts Today</p>
            </div>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-green-100 rounded-lg">
              <CheckCircle2 className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {medicationCharts
                  .filter(c => format(new Date(c.chartDate), 'yyyy-MM-dd') === selectedDate)
                  .reduce((sum, c) => sum + c.totalAdministered, 0)}
              </p>
              <p className="text-xs text-gray-500">Doses Given</p>
            </div>
          </div>
        </div>
        <div className="card p-4">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-100 rounded-lg">
              <Activity className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-gray-900">
                {medicationCharts.length > 0 
                  ? Math.round(medicationCharts
                      .filter(c => format(new Date(c.chartDate), 'yyyy-MM-dd') === selectedDate)
                      .reduce((sum, c) => sum + c.complianceRate, 0) / 
                      Math.max(medicationCharts.filter(c => format(new Date(c.chartDate), 'yyyy-MM-dd') === selectedDate).length, 1))
                  : 0}%
              </p>
              <p className="text-xs text-gray-500">Compliance Rate</p>
            </div>
          </div>
        </div>
      </div>

      {/* Search and Date Filter */}
      <div className="flex flex-col gap-4 sm:flex-row">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            placeholder="Search patients by name or hospital number..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="input pl-10"
            title="Search patients"
          />
        </div>
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-gray-400" />
          <input
            type="date"
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="input w-48"
            title="Select date"
          />
        </div>
      </div>

      {/* Main Content */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Patient List */}
        <div className="lg:col-span-1">
          <div className="card">
            <div className="p-4 border-b border-gray-100">
              <h2 className="font-semibold text-gray-900">Admitted Patients</h2>
              {linkedNotAdmitted && (
                <p className="mt-1 text-xs text-amber-700">
                  This patient is not currently admitted, so there is no inpatient medication chart for them.
                </p>
              )}
            </div>
            <div className="divide-y divide-gray-100 max-h-[600px] overflow-y-auto">
              {filteredPatients.length === 0 ? (
                <div className="p-8 text-center">
                  <Users className="w-12 h-12 mx-auto text-gray-300 mb-4" />
                  <p className="text-gray-500">No admitted patients found</p>
                </div>
              ) : (
                filteredPatients.map(patient => {
                  const patientChart = medicationCharts.find(
                    c => c.patientId === patient.id && 
                    format(new Date(c.chartDate), 'yyyy-MM-dd') === selectedDate
                  );
                  
                  return (
                    <div
                      key={patient.id}
                      className={`p-4 cursor-pointer hover:bg-gray-50 transition-colors ${
                        selectedPatient?.id === patient.id ? 'bg-emerald-50 border-l-4 border-l-emerald-500' : ''
                      }`}
                      onClick={() => setSelectedPatient(patient)}
                    >
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-medium text-gray-900">
                            {patientFullName(patient)}
                          </p>
                          <p className="text-sm text-gray-500">{patient.hospitalNumber}</p>
                          {patient.admission && (
                            <p className="text-xs text-gray-400 mt-1">
                              Ward: {patient.admission.wardName || 'N/A'}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          {patientChart ? (
                            <div className="flex items-center gap-1">
                              <span className={`text-sm font-medium ${
                                patientChart.complianceRate >= 80 ? 'text-green-600' :
                                patientChart.complianceRate >= 50 ? 'text-amber-600' :
                                'text-red-600'
                              }`}>
                                {patientChart.complianceRate}%
                              </span>
                              <Activity className="w-4 h-4 text-gray-400" />
                            </div>
                          ) : (
                            <span className="text-xs text-gray-400">No chart</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Medication Chart */}
        <div className="lg:col-span-2">
          {selectedPatient && currentChart ? (
            <div className="card">
              <div className="p-4 border-b border-gray-100">
                <div className="flex items-center justify-between">
                  <div>
                    <h2 className="font-semibold text-gray-900">
                      {patientFullName(selectedPatient)}
                    </h2>
                    <p className="text-sm text-gray-500">
                      {selectedPatient.hospitalNumber} • {format(new Date(selectedDate), 'MMMM d, yyyy')}
                    </p>
                    {/* Allergies and drug reactions, before any dose is given. */}
                    <ReactionBanner patient={selectedPatient} compact className="mt-1" />
                  </div>
                  <div className="flex items-center gap-4">
                    <div className="text-right">
                      <p className="text-sm text-gray-500">Compliance</p>
                      <p className={`text-lg font-bold ${
                        currentChart.complianceRate >= 80 ? 'text-green-600' :
                        currentChart.complianceRate >= 50 ? 'text-amber-600' :
                        'text-red-600'
                      }`}>
                        {currentChart.complianceRate}%
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Medication Grid */}
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-gray-50">
                    <tr>
                      <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">
                        Medication
                      </th>
                      {columns.map(time => (
                        <th key={time} className="px-2 py-3 text-center text-xs font-medium text-gray-500 uppercase tracking-wider">
                          {time}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {currentChart.scheduledMedications.map(medication => (
                      <tr key={medication.id} className="hover:bg-gray-50">
                        <td className="px-4 py-3">
                          <div>
                            <p className="font-medium text-gray-900 text-sm">{medication.medicationName}</p>
                            <p className="text-xs text-gray-500">{medication.dosage} - {medication.route.toUpperCase()}</p>
                            {medication.endDate && new Date(medication.endDate).getTime() <= now.getTime() && (
                              <p className="text-xs text-gray-500">Ended {format(new Date(medication.endDate), 'HH:mm')}</p>
                            )}
                            {medication.heldAt && <p className="text-xs text-purple-700">On hold — awaiting senior review</p>}
                            {(() => {
                              const line = lineOfRow(medication);
                              const flags = openResultFlags([...(resultsByRow.get(`mar:${medication.id}`) ?? []), ...(abxByRow.get(`mar:${medication.id}`) ?? [])], line?.med.safetyOverrides);
                              return flags.length ? (
                                <div className="mt-1 max-w-xs">
                                  <ResultRxWarnings flags={flags} doctor={doctor && !!line} onContinue={(fl, why) => continueResult(medication, fl, why)} />
                                  {doctor && (() => {
                                    const rx = rxLineOfRow(medication);
                                    return rx ? (
                                      <div className="mt-1 flex flex-wrap gap-1.5">
                                        {!medication.heldAt && <button type="button" onClick={() => setRowAction({ kind: 'withhold', line: rx })} data-testid="chart-result-withhold"
                                          className="text-xs px-2 py-0.5 rounded border border-purple-300 text-purple-800 bg-purple-50">Withhold</button>}
                                        <button type="button" onClick={() => setRowAction({ kind: 'change', line: rx })} data-testid="chart-result-change"
                                          className="text-xs px-2 py-0.5 rounded border border-sky-300 text-sky-800 bg-sky-50">Change / stop</button>
                                      </div>
                                    ) : null;
                                  })()}
                                </div>
                              ) : null;
                            })()}
                            {(() => {
                              const rx = rxLineOfRow(medication);
                              return rx && isAbxLine(rx) ? <div className="max-w-xs"><AbxReviewControl line={rx} doctor={doctor} user={user} now={now} /></div> : null;
                            })()}
                            {(medication.frequency === 'as_needed' || !medication.scheduledTimes.length) && !medication.heldAt
                              && (!medication.endDate || new Date(medication.endDate).getTime() > now.getTime()) && (
                              <button type="button" onClick={() => openAdminModal(medication, '')} className="mt-1 text-xs px-2 py-0.5 rounded border border-sky-300 text-sky-800 bg-sky-50">
                                Give a dose{(() => { const last = doses.rows.find(r => r.row.id === medication.id)?.lastGiven; return last ? ` · last ${last.actualTime}` : ''; })()}
                              </button>
                            )}
                          </div>
                        </td>
                        {columns.map(label => {
                          const isScheduled = medication.scheduledTimes.includes(label);
                          const administration = getAdministrationStatus(medication.id, label);
                          const slot = slotOf(medication.id, label);

                          if (!isScheduled || (!slot && !administration)) {
                            return (
                              <td key={label} className="px-2 py-3 text-center">
                                <span className="text-gray-300">—</span>
                              </td>
                            );
                          }

                          return (
                            <td key={label} className="px-2 py-3 text-center">
                              {administration ? (
                                <button
                                  onClick={() => openAdminModal(medication, label)}
                                  className="p-1 rounded hover:bg-gray-100"
                                  title={`${administration.status} at ${administration.actualTime}`}
                                >
                                  {getStatusIcon(administration.status)}
                                </button>
                              ) : slot?.status === 'held' ? (
                                <span className="inline-flex p-1" title="On hold: awaiting senior review"><PauseCircle className="w-5 h-5 text-purple-500" /></span>
                              ) : (
                                <button
                                  onClick={() => openAdminModal(medication, label)}
                                  className={`p-2 border-2 border-dashed rounded-lg transition-colors ${slot?.status === 'overdue' ? 'border-red-400 bg-red-50' : slot?.status === 'due' ? 'border-amber-400 bg-amber-50' : 'border-gray-300 hover:border-emerald-400 hover:bg-emerald-50'}`}
                                  title={slot?.status === 'overdue' ? 'Overdue: record the dose' : slot?.status === 'due' ? 'Due now: record the dose' : 'Record administration'}
                                >
                                  <Plus className={`w-4 h-4 ${slot?.status === 'overdue' ? 'text-red-500' : 'text-gray-400'}`} />
                                </button>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Legend */}
              <div className="p-4 border-t border-gray-100 bg-gray-50">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <span className="font-medium text-gray-500">Legend:</span>
                  {ADMINISTRATION_STATUSES.map(status => (
                    <div key={status.value} className="flex items-center gap-1">
                      {getStatusIcon(status.value)}
                      <span className="text-gray-600">{status.label}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Chart Notes */}
              {currentChart.generalNotes && (
                <div className="p-4 border-t border-gray-100">
                  <p className="text-sm text-gray-600">
                    <span className="font-medium">Notes:</span> {currentChart.generalNotes}
                  </p>
                </div>
              )}
            </div>
          ) : (
            <div className="card p-8 text-center">
              <Pill className="w-16 h-16 mx-auto text-gray-300 mb-4" />
              <h3 className="text-lg font-medium text-gray-600">Select a Patient</h3>
              <p className="text-gray-500 mt-1">
                Choose a patient from the list to view or record medication administration
              </p>
            </div>
          )}
        </div>
      </div>

      {/* Administration Modal */}
      <Sheet open={!!(showAdminModal && selectedMedication)} onClose={closeAdminModal} label="Record administration" size="md" scroll="content">
        {() => showAdminModal && selectedMedication && currentChart && (
          <AdministerDoseForm
            chartId={currentChart.id}
            patientId={currentChart.patientId}
            row={selectedMedication}
            scheduledTime={selectedTime || undefined}
            reactions={chartReactions}
            ageYears={selectedPatient ? ageInYears(selectedPatient.dateOfBirth) : null}
            onDone={closeAdminModal}
            onCancel={closeAdminModal}
            // A doctor's Stop now / a remedy: prescribe from the patient's Medications tab, prefilled.
            onPrescribe={r => {
              const q = new URLSearchParams({ tab: 'medications', prescribe: '1' });
              if (r.suggestion) { q.set('rxDrug', r.suggestion.drug); q.set('rxDose', r.suggestion.dosage); q.set('rxRoute', r.suggestion.route); q.set('rxFreq', r.suggestion.frequency); }
              if (r.note) q.set('rxNote', r.note);
              navigate(`/patients/${encodeURIComponent(currentChart.patientId)}?${q.toString()}`);
            }}
          />
        )}
      </Sheet>

      {/* A result warning's Withhold / Change / stop: the Medications tab's own forms. */}
      <Sheet open={!!rowAction} onClose={() => setRowAction(null)} label={rowAction?.kind === 'withhold' ? 'Withhold a medicine' : rowAction?.kind === 'prescribe' ? 'New prescription' : 'Change or stop a medicine'}
        size={rowAction?.kind === 'prescribe' ? '3xl' : 'md'} scroll="content" closeOnBackdrop={false}>
        {() => (
          <>
            {rowAction?.kind === 'withhold' && chartPatientId && (
              <WithholdForm patientId={chartPatientId} line={rowAction.line} onDone={() => setRowAction(null)} onCancel={() => setRowAction(null)} />
            )}
            {rowAction?.kind === 'change' && (
              <ChangeForm line={rowAction.line} onCancel={() => setRowAction(null)} onDone={() => setRowAction(null)}
                onPrescribe={(initial, replaces) => setRowAction({ kind: 'prescribe', initial, replaces })} />
            )}
            {rowAction?.kind === 'prescribe' && selectedPatient && selectedPatient.id === chartPatientId && (
              <PrescribeForm patient={selectedPatient} active={chartLines} initial={rowAction.initial} replaces={rowAction.replaces}
                onDone={() => setRowAction(null)} onCancel={() => setRowAction(null)} />
            )}
          </>
        )}
      </Sheet>
    </div>
  );
}
