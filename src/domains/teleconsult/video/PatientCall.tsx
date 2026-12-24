/**
 * The patient joins: camera check → the recording question → waiting room →
 * the call (with a button to stop the recording) → ended.
 * Loaded only when the patient presses Join (VisitApp lazy-loads it), and the
 * video library only once the call itself starts.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Clock, Phone } from 'lucide-react';
import DeviceCheck, { type DeviceChoice } from './DeviceCheck';
import CallView, { type TokenAnswer } from './CallView';
import { createCallApi, patientRefusalText, CallApiError, type CallApi, type PatientCallResult } from './callApi';
import { livekitProvider } from './livekitProvider';
import type { VideoProvider } from './VideoProvider';
import { RECORDING_CONSENT_VERSION, RecordingBar, RecordingQuestion, type RecordingControls } from './RecordingChoice';
import { captionCredential } from './captions';
import type { CaptionEnv } from './captionStream';

type Step =
  | { s: 'check' }
  | { s: 'consent' }
  | { s: 'waiting'; clinicianHere: boolean }
  | { s: 'call'; first: { url: string; token: string } }
  | { s: 'phone' }
  | { s: 'stopped'; words: string }
  | { s: 'left' }
  | { s: 'ended' };

const btnPrimary = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50';
const btnPlain = 'min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-gray-900 font-medium disabled:opacity-50';

export default function PatientCall({ token, pin, clinicianName, clock, onClose, api: injectedApi, provider = livekitProvider, recording, captionEnv, waitingExtra }: {
  token: string; pin: string; clinicianName: string;
  /** "10:45" in clinic time. */
  clock: (iso: string) => string;
  /** Back to the booking page (reloads it). */
  onClose: () => void;
  api?: CallApi; provider?: VideoProvider;
  /** The recording question (absent: not asked, nothing recorded). */
  recording?: RecordingControls;
  /** Tests only: a fake captions stream. */
  captionEnv?: CaptionEnv | null;
  /** Shown in the waiting room only (the "running late" notice). */
  waitingExtra?: ReactNode;
}) {
  const api = useMemo(() => injectedApi ?? createCallApi(), [injectedApi]);
  const [step, setStepRaw] = useState<Step>({ s: 'check' });
  // The token that came with "you are admitted" is used for the first connect.
  const firstToken = useRef<{ url: string; token: string } | null>(null);
  const setStep = useCallback((next: Step) => {
    if (next.s === 'call') firstToken.current = next.first;
    setStepRaw(next);
  }, []);
  const stepBox = useRef<HTMLDivElement>(null);
  const shownStep = useRef(step.s);
  useEffect(() => {
    if (shownStep.current === step.s) return;
    shownStep.current = step.s;
    stepBox.current?.focus({ preventScroll: true });
  }, [step.s]);
  const [choice, setChoice] = useState<DeviceChoice>({ audioOnly: false });
  const [note, setNote] = useState('');
  const [recChoice, setRecChoice] = useState<boolean | null>(null);
  const [recBusy, setRecBusy] = useState(false);
  const [recProblem, setRecProblem] = useState('');

  const apply = useCallback((r: PatientCallResult): Step | null => {
    if (r.ok && r.state === 'admitted') return { s: 'call', first: { url: r.url, token: r.token } };
    if (r.ok && r.state === 'waiting') return { s: 'waiting', clinicianHere: r.clinician_here };
    if (r.ok && r.state === 'phone') return { s: 'phone' };
    if (!r.ok && r.error === 'ended') return { s: 'ended' };
    if (!r.ok && (r.error === 'server' || r.error === 'not_configured')) return null; // keep trying
    if (!r.ok) return { s: 'stopped', words: patientRefusalText(r, clock) };
    return null;
  }, [clock]);

  // The waiting room asks every 5 seconds whether the doctor has let them in.
  useEffect(() => {
    if (step.s !== 'waiting') return;
    let live = true;
    const ask = async () => {
      try {
        const r = await api.patient(token, pin);
        if (!live) return;
        setNote('');
        const next = apply(r);
        if (next && !(next.s === 'waiting' && next.clinicianHere === step.clinicianHere)) setStep(next);
      } catch (e) {
        if (live) setNote(e instanceof CallApiError ? e.message : 'No connection. This page keeps trying.');
      }
    };
    const t = setInterval(() => void ask(), 5000);
    return () => { live = false; clearInterval(t); };
  }, [step, api, token, pin, apply, setStep]);

  const ready = async (c: DeviceChoice) => {
    setChoice(c);
    if (recording) {
      try { setRecChoice(await recording.ask()); } catch { /* asked again below */ }
      setRecProblem('');
      setStep({ s: 'consent' });
      return;
    }
    await join();
  };

  const answer = async (allow: boolean) => {
    if (!recording) return;
    setRecBusy(true);
    setRecProblem('');
    try {
      setRecChoice(await recording.set(allow, RECORDING_CONSENT_VERSION));
      await join();
    } catch {
      setRecProblem('Your answer could not be saved. Check the connection and try again.');
    } finally {
      setRecBusy(false);
    }
  };

  const join = async () => {
    setNote('');
    try {
      const r = await api.patient(token, pin);
      setStep(apply(r) ?? { s: 'waiting', clinicianHere: false });
    } catch (e) {
      setStep({ s: 'waiting', clinicianHere: false });
      setNote(e instanceof CallApiError ? e.message : 'No connection. This page keeps trying.');
    }
  };

  // After a drop: a fresh token, or the reason to stop (ended, phone, refused).
  const getToken = useCallback(async (): Promise<TokenAnswer> => {
    const first = firstToken.current;
    if (first) { firstToken.current = null; return first; }
    const r = await api.patient(token, pin);
    if (r.ok && r.state === 'admitted') return { url: r.url, token: r.token };
    if (r.ok && r.state === 'phone') return { stop: 'phone' };
    if (!r.ok && r.error === 'ended') return { stop: 'ended' };
    if (!r.ok && r.error !== 'server' && r.error !== 'not_configured') return { stop: patientRefusalText(r, clock) };
    throw new Error('retry');
  }, [api, token, pin, clock]);

  // The call closed under us: ask the server why (ended, or moved to the phone).
  const settle = useCallback(async () => {
    try {
      const r = await api.patient(token, pin);
      const next = apply(r);
      setStep(next && next.s !== 'call' ? next : { s: 'ended' });
    } catch {
      setStep({ s: 'ended' });
    }
  }, [api, token, pin, apply, setStep]);

  // While on the phone, watch in case the doctor goes back to video.
  useEffect(() => {
    if (step.s !== 'phone') return;
    let live = true;
    const t = setInterval(() => {
      void api.patient(token, pin).then(r => {
        if (!live) return;
        const next = apply(r);
        if (next && next.s !== 'phone') setStep(next);
      }).catch(() => undefined);
    }, 10_000);
    return () => { live = false; clearInterval(t); };
  }, [step, api, token, pin, apply, setStep]);

  const phoneWords = `Stay by your phone: ${clinicianName} will call you on the number you gave when you booked.`;

  // Each step's screen takes the focus when it appears, so a screen reader
  // reads it (the button that was pressed has gone).
  const view = (() => {
    if (step.s === 'check') {
      return <DeviceCheck onReady={c => void ready(c)} onCancel={onClose} />;
    }
    if (step.s === 'consent') {
      return <RecordingQuestion current={recChoice} onAnswer={a => void answer(a)} onSkip={() => void join()} busy={recBusy} problem={recProblem} />;
    }
    if (step.s === 'waiting') {
      return (
        <section className="rounded-xl border border-teal-200 bg-teal-50 p-4 space-y-2" data-testid="tc-waiting-room" aria-live="polite">
          <p className="flex items-center gap-2 text-base font-semibold"><Clock size={20} aria-hidden="true" /> You are in the waiting room</p>
          <p className="text-sm" data-testid="tc-waiting-words">
            {step.clinicianHere ? `${clinicianName} is online and will let you in shortly.` : `${clinicianName} will let you in when they are ready. Please keep this page open.`}
          </p>
          {waitingExtra}
          <p className="text-xs text-gray-600">Find a quiet, private place with good light. You can leave and come back with the same link.</p>
          {note && <p className="text-sm text-amber-900" role="status" data-testid="tc-waiting-note">{note}</p>}
          <button type="button" className={btnPlain} onClick={onClose}>Leave the waiting room</button>
        </section>
      );
    }
    if (step.s === 'call') {
      return (
        <>
        {recording && (
          <RecordingBar recording={recChoice} onChange={async allow => {
            try { setRecChoice(await recording.set(allow, RECORDING_CONSENT_VERSION)); } catch { setNote('The change could not be saved. Check the connection and try again.'); }
          }} />
        )}
        {note && <p className="text-sm text-amber-900" role="status">{note}</p>}
        <CallView
          provider={provider}
          getToken={getToken}
          audioOnly={choice.audioOnly}
          cameraId={choice.cameraId}
          microphoneId={choice.microphoneId}
          peerLabel={clinicianName}
          waitingFor={`Waiting for ${clinicianName} to join…`}
          onLeave={() => setStep({ s: 'left' })}
          onEnded={why => { if (why === 'phone') setStep({ s: 'phone' }); else if (why && why !== 'ended') setStep({ s: 'stopped', words: why }); else void settle(); }}
          fallback={<p className="text-sm" data-testid="tc-patient-fallback"><Phone size={16} className="inline mr-1" aria-hidden="true" />{phoneWords}</p>}
          captions={recording ? {
            consent: recChoice,
            patient: true,
            peerShort: 'Doctor',
            getCredential: async () => captionCredential(await api.patientCaptions(token, pin)),
            env: captionEnv,
          } : undefined}
        />
        </>
      );
    }
    if (step.s === 'phone') {
      return (
        <section className="rounded-xl border border-teal-300 bg-teal-50 p-4 space-y-2" data-testid="tc-phone-mode" role="status">
          <p className="flex items-center gap-2 text-base font-semibold"><Phone size={20} aria-hidden="true" /> The consultation continues by phone</p>
          <p className="text-sm">{phoneWords}</p>
          <button type="button" className={btnPlain} onClick={onClose}>Back to my booking</button>
        </section>
      );
    }
    if (step.s === 'left') {
      return (
        <section className="rounded-xl border border-gray-200 p-4 space-y-2" data-testid="tc-left" role="status">
          <p className="text-base font-semibold">You left the call</p>
          <p className="text-sm">The consultation has not been ended. You can go back in.</p>
          <div className="flex gap-2">
            <button type="button" className={btnPlain} onClick={onClose}>Back to my booking</button>
            <button type="button" className={`${btnPrimary} flex-1`} onClick={() => setStep({ s: 'check' })} data-testid="tc-rejoin">Join again</button>
          </div>
        </section>
      );
    }
    if (step.s === 'stopped') {
      return (
        <section className="rounded-xl border border-amber-300 bg-amber-50 p-4 space-y-2" role="alert" data-testid="tc-join-refused">
          <p className="text-sm">{step.words}</p>
          <button type="button" className={btnPlain} onClick={onClose}>Back to my booking</button>
        </section>
      );
    }
    return (
      <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 space-y-2" data-testid="tc-call-ended" role="status">
        <p className="text-base font-semibold">The consultation has ended</p>
        <p className="text-sm">Thank you. The clinic will contact you about any prescriptions, tests or follow-up. If you become very unwell, go to the nearest emergency department.</p>
        <button type="button" className={btnPlain} onClick={onClose}>Back to my booking</button>
      </section>
    );
  })();
  return <div ref={stepBox} tabIndex={-1} className="outline-none" data-testid="tc-patient-step" data-step={step.s}>{view}</div>;
}
