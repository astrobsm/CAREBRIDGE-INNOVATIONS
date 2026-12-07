/**
 * Discharge, from the patient's page: one place for the discharge
 * assessment, take-home medicines, the care plan (instructions) and the
 * follow-up appointments. Each opens the same forms the Discharge page uses,
 * at the right step; after discharge it shows what was given.
 */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { format, differenceInCalendarDays } from 'date-fns';
import {
  X, ClipboardCheck, Pill, ClipboardList, CalendarCheck, FileText, BookOpen, ChevronRight, LogOut,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { Sheet } from '../../../components/motion';
import type { Admission, Appointment, DischargeSummary, Patient } from '../../../types';
import DischargeReadinessAssessment from './DischargeReadinessAssessment';
import DischargeChecklist from './DischargeChecklist';
import DischargeFormModal from './DischargeFormModal';
import DischargeSummaryView from './DischargeSummaryView';
import PatientEducationSheet from './PatientEducationSheet';
import { dischargeHubState } from '../utils/dischargeHub';

interface Props {
  open: boolean;
  onClose: () => void;
  patient: Patient;
  admissions: Admission[];
  dischargeSummaries: DischargeSummary[];
  appointments: Appointment[];
}

type Open =
  | { kind: 'assessment' }
  | { kind: 'checklist' }
  | { kind: 'form'; step: number }
  | { kind: 'summary'; summary: DischargeSummary }
  | { kind: 'education'; summary: DischargeSummary }
  | null;

export default function PatientDischargeSheet({ open, onClose, patient, admissions, dischargeSummaries, appointments }: Props) {
  const [child, setChild] = useState<Open>(null);
  const [lastScore, setLastScore] = useState<{ score: number; maxScore: number } | null>(null);
  const hub = dischargeHubState({ admissions, dischargeSummaries, appointments, now: new Date() });
  const active = hub.activeAdmission;
  const summary = hub.latestSummary;

  const openForm = (step: number) => setChild({ kind: 'form', step });

  const Row = ({ icon, title, detail, onClick, tone = 'gray' }: {
    icon: React.ReactNode; title: string; detail: string; onClick: () => void; tone?: 'gray' | 'emerald' | 'indigo' | 'amber' | 'sky';
  }) => (
    <button
      type="button"
      onClick={onClick}
      className={`w-full flex items-center gap-3 p-3 rounded-xl border text-left hover:shadow-sm transition ${{
        gray: 'border-gray-200 bg-white',
        emerald: 'border-emerald-200 bg-emerald-50',
        indigo: 'border-indigo-200 bg-indigo-50',
        amber: 'border-amber-200 bg-amber-50',
        sky: 'border-sky-200 bg-sky-50',
      }[tone]}`}
    >
      <span className="flex-none w-10 h-10 rounded-lg bg-white/80 flex items-center justify-center">{icon}</span>
      <span className="flex-1 min-w-0">
        <span className="block font-medium text-gray-900">{title}</span>
        <span className="block text-sm text-gray-600">{detail}</span>
      </span>
      <ChevronRight className="w-5 h-5 text-gray-400 flex-none" />
    </button>
  );

  return (
    <>
      <Sheet open={open && !child} onClose={onClose} label="Discharge" size="lg" scroll="content" dragToDismiss>
        <div className="flex items-center justify-between px-4 sm:px-6 pt-4 pb-2">
          <h2 className="text-lg font-semibold text-gray-900 flex items-center gap-2">
            <LogOut className="w-5 h-5 text-emerald-600" /> Discharge
          </h2>
          <button type="button" onClick={onClose} className="p-2 -mr-2 rounded-full hover:bg-gray-100" aria-label="Close"><X size={20} /></button>
        </div>

        <div className="px-4 sm:px-6 pb-6 space-y-4">
          {active ? (
            <p className="text-sm text-gray-600">
              Admitted {format(new Date(active.admissionDate), 'd MMM yyyy')}
              {' · '}{differenceInCalendarDays(new Date(), new Date(active.admissionDate))} day(s)
              {active.wardName ? ` · ${active.wardName}` : ''}{active.bedNumber ? ` · Bed ${active.bedNumber}` : ''}
            </p>
          ) : summary ? (
            <p className="text-sm text-gray-600">Discharged {format(new Date(summary.dischargeDate), 'd MMM yyyy')}</p>
          ) : (
            <p className="text-sm text-gray-600">This patient is not admitted and has no discharge on record.</p>
          )}

          {active && (
            <div className="space-y-2">
              <Row
                tone="emerald"
                icon={<ClipboardCheck className="w-5 h-5 text-emerald-600" />}
                title="Discharge assessment"
                detail={lastScore
                  ? `Last score ${lastScore.score}/${lastScore.maxScore} (${Math.round((lastScore.score / lastScore.maxScore) * 100)}%)`
                  : 'Is the patient ready to go home? Vitals, pain, mobility, wound, understanding'}
                onClick={() => setChild({ kind: 'assessment' })}
              />
              <Row
                tone="indigo"
                icon={<Pill className="w-5 h-5 text-indigo-600" />}
                title="Take-home medications"
                detail="Bring in the current medicines, set doses and durations, safety-checked"
                onClick={() => openForm(3)}
              />
              <Row
                tone="amber"
                icon={<ClipboardList className="w-5 h-5 text-amber-600" />}
                title="Care plan and instructions"
                detail="Diet, activity, wound care, warning signs, who to call"
                onClick={() => openForm(4)}
              />
              <Row
                tone="sky"
                icon={<CalendarCheck className="w-5 h-5 text-sky-600" />}
                title="Follow-up appointments"
                detail="Clinic reviews booked into the diary on discharge"
                onClick={() => openForm(5)}
              />
              <button
                type="button"
                onClick={() => setChild({ kind: 'checklist' })}
                className="w-full btn btn-primary justify-center"
              >
                <LogOut size={18} /> Start full discharge (checklist, then summary)
              </button>
            </div>
          )}

          {summary && (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Last discharge</p>
              <Row
                icon={<FileText className="w-5 h-5 text-gray-600" />}
                title="Discharge summary"
                detail={`${format(new Date(summary.dischargeDate), 'd MMM yyyy')} · ${summary.finalDiagnosis?.[0] || summary.admittingDiagnosis || ''}`}
                onClick={() => setChild({ kind: 'summary', summary })}
              />
              <Row
                icon={<BookOpen className="w-5 h-5 text-gray-600" />}
                title="Patient education sheet"
                detail="Care plan and medicines in plain words, to print or share"
                onClick={() => setChild({ kind: 'education', summary })}
              />
              {summary.dischargeMedications?.length > 0 && (
                <div className="rounded-xl border border-gray-200 p-3">
                  <p className="text-sm font-medium text-gray-800 mb-1">Take-home medications</p>
                  <ul className="text-sm text-gray-700 space-y-0.5">
                    {summary.dischargeMedications.map((m, i) => (
                      <li key={i}>{[m.name, m.dose, m.route, m.frequency, m.duration && `for ${m.duration}`].filter(Boolean).join(' · ')}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-gray-400">Follow-up appointments</p>
              <Link to={`/appointments/new?patientId=${encodeURIComponent(patient.id)}`} onClick={onClose} className="text-sm text-sky-700 font-medium">
                Book appointment
              </Link>
            </div>
            {hub.upcoming.length === 0 ? (
              <p className="text-sm text-gray-500">No upcoming appointments.</p>
            ) : (
              <ul className="space-y-1.5">
                {hub.upcoming.map(a => (
                  <li key={a.id} className="flex items-center justify-between gap-2 text-sm rounded-lg bg-gray-50 px-3 py-2">
                    <span className="text-gray-900">{format(new Date(a.date), 'EEE d MMM yyyy')}{a.time ? ` · ${a.time}` : ''}</span>
                    <span className="text-gray-600 truncate">{a.label}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </Sheet>

      <AnimatePresence>
        {child?.kind === 'assessment' && active && (
          <DischargeReadinessAssessment
            admission={active}
            patient={patient}
            onComplete={(a) => {
              setLastScore({ score: a.score, maxScore: a.maxScore });
              if (a.score / a.maxScore >= 0.7) toast.success('Meets discharge criteria');
              else toast.error('Does not meet discharge criteria yet');
              setChild(null);
            }}
            onClose={() => setChild(null)}
          />
        )}
        {child?.kind === 'checklist' && active && (
          <DischargeChecklist
            admission={active}
            patient={patient}
            onComplete={() => setChild({ kind: 'form', step: 1 })}
            onClose={() => setChild(null)}
          />
        )}
        {child?.kind === 'form' && active && (
          <DischargeFormModal
            admission={active}
            patient={patient}
            initialStep={child.step}
            onClose={() => setChild(null)}
            onComplete={() => {
              setChild(null);
              toast.success('Patient discharged successfully!');
            }}
          />
        )}
        {child?.kind === 'summary' && (
          <DischargeSummaryView summary={child.summary} patient={patient} onClose={() => setChild(null)} />
        )}
        {child?.kind === 'education' && (
          <PatientEducationSheet summary={child.summary} patient={patient} onClose={() => setChild(null)} />
        )}
      </AnimatePresence>
    </>
  );
}
