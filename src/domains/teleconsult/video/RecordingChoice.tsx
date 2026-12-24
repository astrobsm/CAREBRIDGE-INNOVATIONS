/**
 * The patient's recording question (asked before joining) and, during the
 * call, the line that says whether the sound is being turned into text, with
 * a button to stop (or allow) it at any time.
 *
 * DRAFT wording: the owner (and the practice's lawyer, for the NDPA) must
 * approve it before launch. The version is stored with every "yes".
 */

import { useState } from 'react';
import { Circle, MicOff } from 'lucide-react';

export const RECORDING_CONSENT_VERSION = 'rec-v2-draft';

export const RECORDING_CONSENT_PARAGRAPHS = [
  'To help your doctor write accurate notes, the sound of this consultation can be recorded. The video is never recorded.',
  'The sound is sent securely to a transcription service outside Nigeria, which turns it into text. The sound is then deleted. Your doctor checks the notes before signing them. The text is kept until your doctor has signed the notes, and is deleted 30 days later; the signed notes stay in your medical record.',
  'You do not have to agree. If you say no, your consultation goes ahead in exactly the same way. You can stop the recording at any time during the call.',
  'If you are a parent or guardian joining for a child, you answer for them.',
];

export interface RecordingControls {
  /** The current choice (null: not answered). */
  ask: () => Promise<boolean | null>;
  /** Record the choice (with the wording's version); resolves to the choice now stored. */
  set: (allow: boolean, version: string) => Promise<boolean | null>;
}

const btnPrimary = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50';
const btnPlain = 'min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-gray-900 font-medium disabled:opacity-50';

export function RecordingQuestion({ current, onAnswer, onSkip, busy, problem }: {
  current: boolean | null;
  onAnswer: (allow: boolean) => void;
  /** Saving the answer failed: join anyway, unrecorded (only offered when not already a yes). */
  onSkip: () => void;
  busy: boolean;
  problem: string;
}) {
  return (
    <section className="rounded-xl border border-gray-200 p-4 space-y-3" data-testid="tc-recording-question">
      <h2 className="text-base font-semibold">Recording for your doctor's notes</h2>
      {RECORDING_CONSENT_PARAGRAPHS.map(p => <p key={p} className="text-sm">{p}</p>)}
      {current !== null && <p className="text-sm text-gray-700">Your last answer: <strong>{current ? 'yes, record' : 'no recording'}</strong>. You can change it.</p>}
      {problem && <p className="text-sm text-red-900" role="alert">{problem}</p>}
      {problem && current !== true && (
        <button type="button" className="min-h-[44px] text-sm underline" onClick={onSkip} disabled={busy} data-testid="tc-recording-skip">Join without recording</button>
      )}
      <div className="flex flex-col sm:flex-row gap-2">
        <button type="button" className={btnPrimary} onClick={() => onAnswer(true)} disabled={busy} data-testid="tc-recording-yes">Yes, record the sound for my notes</button>
        <button type="button" className={btnPlain} onClick={() => onAnswer(false)} disabled={busy} data-testid="tc-recording-no">No, do not record</button>
      </div>
    </section>
  );
}

/** During the call: is it being recorded, and the button to change that. */
export function RecordingBar({ recording, onChange }: { recording: boolean | null; onChange: (allow: boolean) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const flip = async (allow: boolean) => { setBusy(true); try { await onChange(allow); } finally { setBusy(false); } };
  return (
    <div className={`flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm ${recording ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50'}`}
      role="status" aria-live="polite" data-testid="tc-patient-recording" data-recording={recording ? 'on' : 'off'}>
      {recording
        ? <><Circle size={12} className="fill-red-600 text-red-600" aria-hidden="true" /><span className="flex-1 min-w-0">The sound is being recorded for your notes.</span>
            <button type="button" className="min-h-[44px] px-3 rounded-lg border border-red-300 bg-white font-medium" onClick={() => void flip(false)} disabled={busy} data-testid="tc-recording-stop">Stop recording</button></>
        : <><MicOff size={14} aria-hidden="true" /><span className="flex-1 min-w-0">Not recorded.</span>
            <button type="button" className="min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white" onClick={() => void flip(true)} disabled={busy} data-testid="tc-recording-allow">Allow recording</button></>}
    </div>
  );
}
