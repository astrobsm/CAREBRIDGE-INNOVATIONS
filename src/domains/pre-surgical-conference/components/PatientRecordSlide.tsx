import { AlertTriangle, Activity, Pill, ShieldAlert, TestTube2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ConferenceRecord, RecordLine } from '../recordSlides';

const TONE: Record<RecordLine['tone'], string> = {
  normal: 'text-white', abnormal: 'text-amber-300 font-semibold', critical: 'text-red-400 font-bold', muted: 'text-gray-500',
};

function Lines({ lines }: { lines: RecordLine[] }) {
  return (
    <ul className="space-y-1.5">
      {lines.map((l, i) => (
        <li key={`${l.label}-${i}`} className="text-base leading-snug">
          <span className="text-gray-300">{l.label}{l.value ? ':' : ''}</span>{' '}
          <span className={TONE[l.tone]}>{l.value}</span>
          {l.meta && <span className="block text-xs text-gray-500">{l.meta}</span>}
        </li>
      ))}
    </ul>
  );
}

function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <section className="bg-gray-800/60 rounded-xl p-5 border border-gray-700/50">
      <h3 className="text-lg font-bold text-white flex items-center gap-2 mb-3">{icon}{title}</h3>
      {children}
    </section>
  );
}

const More = ({ n }: { n: number }) => (n > 0 ? <p className="text-sm text-gray-400 mt-2">+{n} more</p> : null);

/** Allergies, shown on every conference slide when the patient has any. */
export function AllergyBanner({ allergies }: { allergies: string[] }) {
  if (!allergies.length) return null;
  return (
    <div className="flex items-center gap-2 bg-red-700 text-white px-4 py-2 text-sm font-semibold" role="alert" data-testid="conference-allergies">
      <AlertTriangle size={18} aria-hidden="true" /> ALLERGIES: {allergies.join(', ')}
    </div>
  );
}

/** The patient's record for the conference: read-only, every value with its source and date. */
export default function PatientRecordSlide({ record, patientName }: { record: ConferenceRecord; patientName: string }) {
  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className={`rounded-xl p-5 border ${record.allergies.length ? 'bg-red-900/50 border-red-600' : 'bg-gray-800/60 border-gray-700/50'}`}>
        <h2 className="text-2xl font-bold flex items-center gap-3">
          <ShieldAlert size={28} className={record.allergies.length ? 'text-red-400' : 'text-gray-400'} />
          {record.allergies.length ? `Allergies: ${record.allergies.join(', ')}` : 'No allergy recorded (confirm with the patient)'}
        </h2>
        <p className="text-sm text-gray-400 mt-1">From {patientName}'s record. Read-only; check anything old before relying on it.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Card title="Risk" icon={<ShieldAlert size={20} className="text-orange-400" />}><Lines lines={record.risks} /></Card>
        <Card title="Vitals, BMI, blood group" icon={<Activity size={20} className="text-emerald-400" />}><Lines lines={record.vitals} /></Card>
        <Card title="Current medicines" icon={<Pill size={20} className="text-sky-400" />}>
          {record.medicines.items.length ? <Lines lines={record.medicines.items} /> : <p className="text-gray-500">No current medicine recorded</p>}
          <More n={record.medicines.more} />
        </Card>
        <Card title="Key recent labs" icon={<TestTube2 size={20} className="text-violet-400" />}>
          {record.labs.items.length ? <Lines lines={record.labs.items} /> : <p className="text-gray-500">No results recorded</p>}
          <More n={record.labs.more} />
        </Card>
      </div>
    </div>
  );
}
