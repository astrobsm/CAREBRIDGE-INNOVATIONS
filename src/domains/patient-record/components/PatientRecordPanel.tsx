/**
 * A compact, read-only "From the patient's record" panel: allergies, current
 * medicines, latest results, latest vital signs, comorbidities, risks. Every
 * value shows where it came from and when. Pick the sections with `sections`.
 *
 * Reads live from the device database (patient-record hooks), so it works
 * offline and updates when something is saved elsewhere.
 */
import type { ReactNode } from 'react';
import { differenceInYears } from 'date-fns';
import { AlertTriangle, ClipboardList } from 'lucide-react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { bandLabel } from '../../riskScores/scoring';
import { useLatestRisks, useMedContext, usePatientFacts, usePatientLabs } from '../hooks';
import { BP_TEXT, labRows, PRE_ANAESTHETIC_LABS, shortDay } from '../summary';

export type RecordSection = 'allergies' | 'medicines' | 'labs' | 'vitals' | 'body' | 'comorbidities' | 'risks';
export const ALL_RECORD_SECTIONS: RecordSection[] = ['allergies', 'medicines', 'labs', 'vitals', 'body', 'comorbidities', 'risks'];

interface Props {
  patientId: string | undefined;
  sections?: RecordSection[];
  /** Analyte keys for the results section (default: the pre-anaesthetic set). */
  labKeys?: string[];
  /** For the ASA: this surgery's own assessment first. */
  surgeryId?: string | null;
  title?: string;
  className?: string;
}

const FLAG_CLASS: Record<string, string> = {
  critical_low: 'text-red-700 font-semibold', critical_high: 'text-red-700 font-semibold', low: 'text-amber-700', high: 'text-amber-700',
};

function When({ at, source }: { at?: string; source?: string }) {
  const day = shortDay(at);
  if (!day && !source) return null;
  return <span className="text-xs text-gray-500">{[source, day].filter(Boolean).join(' · ')}</span>;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div>
      <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500 mb-1">{title}</h4>
      {children}
    </div>
  );
}

const None = ({ text }: { text: string }) => <p className="text-sm text-gray-400">{text}</p>;

export default function PatientRecordPanel({ patientId, sections = ALL_RECORD_SECTIONS, labKeys = PRE_ANAESTHETIC_LABS, surgeryId, title = "From the patient's record", className = '' }: Props) {
  const patient = useLiveQuery(() => (patientId ? db.patients.get(patientId) : undefined), [patientId]);
  const facts = usePatientFacts(patientId);
  const labs = usePatientLabs(patientId, patient?.gender ?? null, null, { anyAge: true });
  const meds = useMedContext(sections.includes('medicines') ? patientId : undefined);
  const risks = useLatestRisks(patientId, surgeryId);
  const show = (s: RecordSection) => sections.includes(s);
  const ageYears = patient?.dateOfBirth && Number.isFinite(new Date(patient.dateOfBirth).getTime()) ? differenceInYears(new Date(), new Date(patient.dateOfBirth)) : null;
  const rows = labRows(labs, labKeys, { ageYears, sex: patient?.gender });
  const loading = facts === undefined;

  return (
    <section className={`rounded-lg border border-slate-200 bg-slate-50 p-4 ${className}`} data-testid="patient-record-panel" aria-label={title}>
      <h3 className="text-sm font-bold text-gray-800 mb-1 flex items-center gap-2">
        <ClipboardList className="w-4 h-4 text-slate-600" aria-hidden="true" /> {title}
      </h3>
      <p className="text-xs text-gray-500 mb-3">Read-only. Each value shows where it was recorded and when; check anything old before relying on it.</p>
      {loading ? <None text="Loading the record…" /> : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {show('allergies') && (
            <Section title="Allergies">
              {facts.allergies.length ? (
                <ul className="flex flex-wrap gap-1.5">
                  {facts.allergies.map(a => (
                    <li key={a} className="inline-flex items-center gap-1 rounded-full bg-red-100 text-red-800 text-xs font-medium px-2 py-0.5">
                      <AlertTriangle className="w-3 h-3" aria-hidden="true" /> {a}
                    </li>
                  ))}
                </ul>
              ) : <None text="No allergy recorded (confirm with the patient)" />}
            </Section>
          )}

          {show('medicines') && (
            <Section title="Current medicines">
              {meds === undefined ? <None text="Loading…" /> : meds?.current.length ? (
                <ul className="text-sm space-y-0.5">
                  {meds.current.map(m => (
                    <li key={m.key}>
                      <span className="font-medium">{m.drug}</span>
                      {[m.dose, m.route, m.frequency].filter(Boolean).length ? ` ${[m.dose, m.route, m.frequency].filter(Boolean).join(' ')}` : ''}
                      {' '}<When source={m.sources.map(s => s.label).join('; ')} />
                      {m.conflicts.length > 0 && <span className="text-xs text-amber-700"> · recorded differently elsewhere</span>}
                    </li>
                  ))}
                </ul>
              ) : <None text="No current medicine recorded" />}
            </Section>
          )}

          {show('labs') && (
            <Section title="Latest results">
              {rows.length ? (
                <ul className="text-sm space-y-0.5">
                  {rows.map(r => (
                    <li key={r.key} className={r.stale ? 'text-gray-500' : ''}>
                      {r.label}: <span className={FLAG_CLASS[r.flag ?? ''] ?? 'font-medium'}>{r.text}</span>{' '}
                      <When at={r.at} source={r.source} />
                      {r.stale && <span className="text-xs text-amber-700"> · old</span>}
                    </li>
                  ))}
                </ul>
              ) : <None text="No results recorded" />}
            </Section>
          )}

          {show('vitals') && (
            <Section title="Latest vital signs">
              {facts.vitals ? (
                <p className="text-sm">
                  {[
                    BP_TEXT(facts.vitals.systolic, facts.vitals.diastolic) && `BP ${BP_TEXT(facts.vitals.systolic, facts.vitals.diastolic)} mmHg`,
                    facts.vitals.pulse && `Pulse ${facts.vitals.pulse}/min`,
                    facts.vitals.respiratoryRate && `RR ${facts.vitals.respiratoryRate}/min`,
                    facts.vitals.temperature && `Temp ${facts.vitals.temperature} °C`,
                    facts.vitals.spo2 && `SpO₂ ${facts.vitals.spo2}%`,
                  ].filter(Boolean).join(' · ')}{' '}
                  <When at={facts.vitals.at} source="Vital signs" />
                </p>
              ) : <None text="No vital signs recorded" />}
            </Section>
          )}

          {show('body') && (
            <Section title="Weight, BMI, blood group">
              <ul className="text-sm space-y-0.5">
                <li>Weight: {facts.weightKg ? <><span className="font-medium">{facts.weightKg.value} kg</span> <When at={facts.weightKg.at} source={facts.weightKg.source} /></> : <span className="text-gray-400">not recorded</span>}</li>
                <li>BMI: {facts.bmi ? <><span className="font-medium">{facts.bmi.value}</span> <When at={facts.bmi.at} source={facts.bmi.source} /></> : <span className="text-gray-400">not recorded</span>}</li>
                <li>Blood group: {facts.bloodGroup ? <><span className="font-medium">{facts.bloodGroup.value}</span> <When source={facts.bloodGroup.source} /></> : <span className="text-gray-400">not recorded</span>}</li>
              </ul>
            </Section>
          )}

          {show('comorbidities') && (
            <Section title="Comorbidities">
              {facts.comorbidities.length ? (
                <ul className="text-sm space-y-0.5">
                  {facts.comorbidities.map(c => <li key={c.label}>{c.label} <When at={c.at} source={c.source} /></li>)}
                </ul>
              ) : <None text="None recorded" />}
            </Section>
          )}

          {show('risks') && (
            <Section title="Risk assessments">
              <ul className="text-sm space-y-0.5">
                <li>Caprini: {risks?.caprini ? <><span className="font-medium">{risks.caprini.score} ({bandLabel('caprini', risks.caprini.band)})</span> <When at={risks.caprini.at} source="Risk history" /></> : <span className="text-gray-400">not assessed</span>}</li>
                <li>Braden: {risks?.braden ? <><span className="font-medium">{risks.braden.score} ({bandLabel('braden', risks.braden.band)})</span> <When at={risks.braden.at} source="Risk history" /></> : <span className="text-gray-400">not assessed</span>}</li>
                <li>ASA: {risks?.asa ? <><span className="font-medium">{risks.asa.value}{risks.asa.emergency ? 'E' : ''}</span> <When at={risks.asa.at} source={risks.asa.source} /></> : <span className="text-gray-400">not recorded</span>}</li>
              </ul>
            </Section>
          )}
        </div>
      )}
    </section>
  );
}
