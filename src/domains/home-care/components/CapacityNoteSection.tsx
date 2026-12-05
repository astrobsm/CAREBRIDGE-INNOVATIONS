/**
 * Agreement v3, "Adults who cannot make their own decisions": a doctor
 * records why an adult patient cannot decide — who assessed them, when, and
 * why. When the agreement was signed by someone other than the patient and no
 * note exists, a clear warning prompts a doctor to record one (a warning, not
 * a block: care may already be under way).
 *
 * The note lives in plan.capacityNote (the enrolment's plan JSON): no server
 * change, and no link document reads it, so it never alters what was signed.
 */

import { useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { capacityNoteNeeded } from '../lifecycle';
import { capacityNoteProblem, recordCapacityNote, type Actor } from '../model';
import { NEXT_OF_KIN_ORDER, SIGNER_CAPACITY_LABEL, type HomeCareEnrolment } from '../types';
import type { HomeCareAgeGroup } from '../ageProfile';
import { Area, Section, Text, btnPrimary } from './ui';

export default function CapacityNoteSection({ e, ageGroup, canRecord, actor, dirty, onAct }: {
  e: HomeCareEnrolment; ageGroup: HomeCareAgeGroup; canRecord: boolean; actor: Actor; dirty: boolean;
  onAct: (fn: () => HomeCareEnrolment, ok: string) => void;
}) {
  const [who, setWho] = useState(actor.name ?? '');
  const [on, setOn] = useState(new Date().toISOString().slice(0, 10));
  const [why, setWhy] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  if (ageGroup === 'child') return null;
  const note = e.plan?.capacityNote;
  const signer = e.agreement?.signer;
  const needed = capacityNoteNeeded(e, ageGroup);
  const representative = !!signer && signer.capacity !== 'patient';
  if (!note && !representative) return null;

  const save = () => {
    const p = capacityNoteProblem({ assessedByName: who, assessedOn: on, reason: why });
    if (p) { setProblem(p); return; }
    setProblem(null);
    onAct(() => recordCapacityNote(e, { assessedByName: who, assessedOn: on, reason: why }, actor, new Date()), 'Capacity note recorded');
  };

  return (
    <Section title="Capacity (signed for the patient)" summary={note ? 'note recorded' : 'no note'} open={needed} tone={needed ? 'amber' : undefined} id="capacity">
      {needed && (
        <p role="alert" className="flex gap-2 rounded-lg border-2 border-amber-400 bg-amber-50 p-2.5 text-sm text-amber-950" data-testid="hc-capacity-warning">
          <AlertTriangle size={18} className="flex-none" aria-hidden="true" />
          <span>
            This adult&apos;s agreement was signed by {signer?.name} ({SIGNER_CAPACITY_LABEL[signer!.capacity] ?? signer?.capacity}{signer?.relationship ? `, ${signer.relationship}` : ''}), not by the patient, and no capacity note is recorded.
            A doctor should record who assessed the patient&apos;s ability to decide, when, and why they cannot.
          </span>
        </p>
      )}
      {signer && representative && (
        <ul className="text-sm text-gray-800 list-disc pl-5">
          {signer.reasonPatientNotSigning && <li>Why the patient did not sign (signer): {signer.reasonPatientNotSigning}</li>}
          {signer.patientLacksCapacity != null && <li>Patient unable to decide (signer&apos;s view): {signer.patientLacksCapacity ? `yes${signer.capacityConcern ? ` — ${signer.capacityConcern}` : ''}` : 'no — asked the signer to sign'}</li>}
          {signer.kinRank && <li>Next-of-kin order: {NEXT_OF_KIN_ORDER.find(k => k.id === signer.kinRank)?.label}{signer.noHigherKin ? '; no one higher available (confirmed)' : ''}</li>}
        </ul>
      )}
      {note && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 p-2.5 text-sm" data-testid="hc-capacity-note">
          <p><span className="font-medium">Assessed by</span> {note.assessedByName} on {note.assessedOn}</p>
          <p className="whitespace-pre-line">{note.reason}</p>
          <p className="text-xs text-gray-600">Recorded by {note.recordedByName || note.recordedBy} · {new Date(note.recordedAt).toLocaleString('en-GB')}</p>
        </div>
      )}
      {canRecord ? (
        <fieldset className="space-y-2" disabled={dirty}>
          <p className="text-xs text-gray-600">{note ? 'Record a new note to replace this one.' : 'For a doctor to complete.'}{dirty ? ' Save your other changes first.' : ''}</p>
          <div className="grid grid-cols-2 gap-2">
            <Text label="Assessed by (doctor)" value={who} onChange={setWho} />
            <Text label="Date assessed" type="date" value={on} onChange={setOn} />
          </div>
          <Area label="Why the patient cannot make this decision" value={why} onChange={setWhy} rows={3} placeholder="e.g. advanced dementia: could not retain or weigh the information about home care when assessed" />
          {problem && <p role="alert" className="text-sm text-red-800">{problem}</p>}
          <button type="button" className={btnPrimary} onClick={save} data-testid="hc-capacity-save">Record capacity note</button>
        </fieldset>
      ) : !note && <p className="text-xs text-gray-600">Only a doctor can record a capacity note.</p>}
    </Section>
  );
}
