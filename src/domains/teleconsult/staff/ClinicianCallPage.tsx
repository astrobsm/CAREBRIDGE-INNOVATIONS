/**
 * /teleconsultations/call/:bookingId — the clinician holds the video
 * consultation. Only the booking's own clinician (the server checks too):
 * see whether the patient is in the waiting room, start the call, let the
 * patient in, switch to sound only or to a phone call, end the consultation.
 *
 * The note is written here (notes/TeleNotePanel): confirm the patient's
 * identity, write or fill the note, prescribe, sign it into the record and
 * release a summary. The video is never recorded. The SOUND is turned into
 * text for the note only when the patient said yes on their join screen,
 * and stops the moment they withdraw (notes/useNotesRecorder).
 */

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, Circle, Clock, MicOff, Phone, PhoneOff, UserCheck, Video } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { getAccessToken } from '../../../services/authToken';
import { clinicalState, getBookings, explainTeleconsultError, type ClinicalState } from '../teleconsultService';
import { CLINIC_ZONE_LABEL, lagosLongDate, lagosTime } from '../timezone';
import type { TeleconsultBooking } from '../types';
import { createCallApi, staffRefusalText, CallApiError, type CallApi, type StaffCallResult, type StaffCallView } from '../video/callApi';
import type { DeviceChoice } from '../video/DeviceCheck';
import type { TokenAnswer } from '../video/CallView';
import { captionCredential } from '../video/captions';
import type { VideoCall, VideoProvider } from '../video/VideoProvider';
import { useNotesRecorder, type NotesRecorderState } from '../notes/useNotesRecorder';
import RunningLateControls from './RunningLateControls';
import BookingPhotos from './BookingPhotos';
import { createTranscribeSender, transcribeProblemText } from '../notes/transcribeQueue';
import type { RecorderEnv } from '../notes/callRecorder';

// The camera check and the call (and with it the video library) load only when needed.
const DeviceCheck = lazy(() => import('../video/DeviceCheck'));
const CallView = lazy(() => import('../video/CallView'));
const TeleNotePanel = lazy(() => import('../notes/TeleNotePanel'));

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnTeal = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50 inline-flex items-center justify-center gap-2';
const clock = (iso: string) => `${lagosTime(iso)} (${CLINIC_ZONE_LABEL})`;

type Stage = 'lobby' | 'check' | 'call' | 'phone' | 'ended';

export default function ClinicianCallPage({ api: injectedApi, provider, recorderEnv }: { api?: CallApi; provider?: VideoProvider; recorderEnv?: RecorderEnv | null } = {}) {
  const { bookingId = '' } = useParams();
  const { user } = useAuth();
  const api = useMemo(() => injectedApi ?? createCallApi({ bearer: getAccessToken }), [injectedApi]);
  const [booking, setBooking] = useState<TeleconsultBooking | null | undefined>(undefined);
  const [loadError, setLoadError] = useState('');
  const [call, setCall] = useState<StaffCallView | null>(null);
  const [stage, setStage] = useState<Stage>('lobby');
  const [choice, setChoice] = useState<DeviceChoice>({ audioOnly: false });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [videoProvider, setVideoProvider] = useState<VideoProvider | null>(provider ?? null);
  const [clinical, setClinical] = useState<ClinicalState | null>(null);
  const [clinicalError, setClinicalError] = useState('');
  const liveCall = useRef<VideoCall | null>(null);
  const [hasLiveCall, setHasLiveCall] = useState(false);
  const sendMinute = useMemo(() => createTranscribeSender({ bearer: getAccessToken }), []);

  useEffect(() => {
    let live = true;
    getBookings([bookingId])
      .then(list => { if (live) setBooking(list[0] ?? null); })
      .catch(e => { if (live) { setBooking(null); setLoadError(explainTeleconsultError(e).message); } });
    return () => { live = false; };
  }, [bookingId]);

  const take = useCallback((r: StaffCallResult): boolean => {
    if ('call' in r && r.call) setCall(r.call);
    if (r.ok) { setMessage(''); return true; }
    setMessage(staffRefusalText(r, clock));
    return false;
  }, []);

  // Is the patient waiting? Asked every 5 seconds (also during the call).
  const mine = !!booking && !!user?.id && booking.clinician_id === user.id;
  useEffect(() => {
    if (!mine || stage === 'ended') return;
    let live = true;
    const ask = async () => {
      try {
        const r = await api.staff('state', bookingId);
        if (!live) return;
        if (r.ok) {
          setCall(r.call);
          if (r.call.call_status === 'ended') setStage('ended');
        }
      } catch { /* the next poll tries again */ }
    };
    void ask();
    const t = setInterval(() => void ask(), 5000);
    return () => { live = false; clearInterval(t); };
  }, [mine, stage, api, bookingId]);

  // The note's state (recording yes/no, draft, signed): every 5 seconds in the call, else every 15.
  const signedAndReleased = !!clinical?.signed_at && !!clinical?.summary_released_at;
  useEffect(() => {
    if (!mine || signedAndReleased) return;
    let live = true;
    const ask = async () => {
      try {
        const c = await clinicalState(bookingId);
        if (live) { setClinical(c); setClinicalError(''); }
      } catch (e) {
        if (live) setClinicalError(explainTeleconsultError(e).message);
      }
    };
    void ask();
    const t = setInterval(() => void ask(), stage === 'call' ? 5000 : 15000);
    return () => { live = false; clearInterval(t); };
  }, [mine, stage, bookingId, signedAndReleased]);

  const recordingOn = stage === 'call' && hasLiveCall && call?.call_status === 'in_progress' && call.call_mode !== 'phone'
    && clinical?.recording_consent === true && !clinical.signed_at;
  const recorder = useNotesRecorder({
    bookingId,
    active: recordingOn,
    withdrawn: clinical?.recording_consent === false,
    getTracks: () => liveCall.current?.audioTracks?.() ?? { local: null, remote: null },
    firstSeq: clinical?.transcript_next_seq ?? 0,
    send: sendMinute,
    ...(recorderEnv !== undefined ? { env: recorderEnv } : {}),
  });
  const onCall = useCallback((c: VideoCall | null) => { liveCall.current = c; setHasLiveCall(!!c); }, []);

  const run = async (action: 'admit' | 'end' | 'mode', mode?: 'video' | 'audio' | 'phone'): Promise<boolean> => {
    setBusy(true);
    try {
      return take(await api.staff(action, bookingId, mode));
    } catch (e) {
      setMessage(e instanceof CallApiError ? e.message : 'The call service did not answer. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const ready = async (c: DeviceChoice) => {
    setChoice(c);
    if (!videoProvider) {
      const m = await import('../video/livekitProvider');
      setVideoProvider(m.livekitProvider);
    }
    if (c.audioOnly && call?.call_mode !== 'audio') await run('mode', 'audio');
    setStage('call');
  };

  const getToken = useCallback(async (): Promise<TokenAnswer> => {
    const r = await api.staff('join', bookingId);
    if ('call' in r && r.call) setCall(r.call);
    if (r.ok && r.url && r.token) return { url: r.url, token: r.token };
    if (!r.ok && r.error === 'ended') return { stop: 'ended' };
    if (!r.ok && r.error !== 'server' && r.error !== 'not_configured') return { stop: staffRefusalText(r, clock) };
    throw new Error('retry');
  }, [api, bookingId]);

  const end = async () => {
    if (await run('end')) { setConfirmEnd(false); setStage('ended'); }
  };
  const toPhone = async () => {
    if (await run('mode', 'phone')) setStage('phone');
  };

  if (booking === undefined) return <p className="p-4 text-sm text-gray-600" role="status">Loading the booking…</p>;
  if (!booking) {
    return (
      <div className="p-4 space-y-2">
        <p className="text-sm" role="alert">{loadError || 'That booking was not found.'}</p>
        <Link to="/teleconsultations" className={btn}><ArrowLeft size={16} aria-hidden="true" /> Back to video consultations</Link>
      </div>
    );
  }

  const header = (
    <header className="space-y-1">
      <Link to="/teleconsultations" className="inline-flex items-center gap-1 text-sm text-teal-800 min-h-[44px]"><ArrowLeft size={16} aria-hidden="true" /> Video consultations</Link>
      <h1 className="flex items-center gap-2 text-xl font-bold"><Video size={22} className="text-teal-700" aria-hidden="true" /> {booking.patient_name}</h1>
      <p className="text-sm text-gray-700">{booking.reference} · {lagosLongDate(booking.starts_at)}, {lagosTime(booking.starts_at)}–{lagosTime(booking.ends_at)} ({CLINIC_ZONE_LABEL})</p>
      <p className="text-sm text-gray-700 break-words">Reason: {booking.reason}</p>
      {booking.is_rehearsal && (
        <p className="rounded-lg border-2 border-dashed border-purple-400 bg-purple-50 p-2.5 text-sm font-semibold text-purple-900" role="note" data-testid="tc-call-practice">
          PRACTICE: staff training with a made-up patient. The note is not put in any patient record.
        </p>
      )}
    </header>
  );

  if (!mine) {
    return (
      <div className="mx-auto max-w-3xl w-full min-w-0 p-3 space-y-3" data-testid="tc-clinician-call">
        {header}
        <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="alert" data-testid="tc-not-your-call">Only {booking.clinician_name} can hold this video consultation.</p>
      </div>
    );
  }

  const tel = `tel:${booking.phone.replace(/[^\d+]/g, '')}`;
  const waiting = call?.call_status === 'patient_waiting';
  const inProgress = call?.call_status === 'in_progress';
  const status = !call ? 'Checking…'
    : call.call_status === 'not_started' ? 'The patient has not joined yet.'
    : waiting ? `The patient is in the waiting room (since ${clock(call.patient_waiting_at ?? call.server_now)}).`
    : inProgress ? 'The patient is in the call.'
    : 'The consultation has ended.';

  const admitButton = waiting && (
    <button type="button" className={btnTeal} onClick={() => void run('admit')} disabled={busy} data-testid="tc-admit">
      <UserCheck size={18} aria-hidden="true" /> Let the patient in
    </button>
  );
  const endControls = (
    <>
      {inProgress && !confirmEnd && (
        <button type="button" className={btn} onClick={() => setConfirmEnd(true)} data-testid="tc-end"><PhoneOff size={16} aria-hidden="true" /> End consultation</button>
      )}
      {confirmEnd && (
        <span className="inline-flex flex-wrap items-center gap-2 rounded-lg border border-red-300 bg-red-50 p-2" data-testid="tc-end-confirm">
          <span className="text-sm">End for both of you? The patient cannot rejoin.</span>
          <button type="button" className={btn} onClick={() => setConfirmEnd(false)} disabled={busy}>No</button>
          <button type="button" className="min-h-[44px] px-3 rounded-lg bg-red-700 text-white text-sm font-semibold" onClick={() => void end()} disabled={busy} data-testid="tc-end-yes">Yes, end it</button>
        </span>
      )}
    </>
  );

  return (
    <div className="mx-auto max-w-3xl w-full min-w-0 p-3 space-y-3" data-testid="tc-clinician-call">
      {header}
      <p className={`rounded-lg border p-2.5 text-sm ${waiting ? 'border-teal-300 bg-teal-50 font-semibold' : 'border-gray-200 bg-gray-50'}`} role="status" aria-live="polite" data-testid="tc-call-state">
        {waiting ? <UserCheck size={16} className="inline mr-1" aria-hidden="true" /> : <Clock size={16} className="inline mr-1" aria-hidden="true" />}{status}
      </p>
      {message && <p className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert" data-testid="tc-call-message">{message}</p>}

      {stage === 'lobby' && (
        <section className="space-y-2">
          {call?.refusal === 'too_early' && <p className="text-sm text-gray-700">The call opens at {clock(call.join_opens_at)}.</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={btnTeal} onClick={() => { setMessage(''); setStage('check'); }} disabled={!!call?.refusal} data-testid="tc-open-call">
              <Video size={18} aria-hidden="true" /> {inProgress ? 'Rejoin the call' : 'Start the call'}
            </button>
            {admitButton}
            {endControls}
            <a href={tel} className={btn} data-testid="tc-tel"><Phone size={16} aria-hidden="true" /> Phone {booking.phone}</a>
          </div>
          <p className="text-xs text-gray-600">The patient waits until you let them in. The video is never recorded; the sound is turned into text for the note only if the patient agrees.</p>
          {booking.booking_status === 'confirmed' && call && (call.call_status === 'not_started' || call.call_status === 'patient_waiting') && (
            <RunningLateControls bookingId={booking.id} hospitalId={booking.hospital_id} />
          )}
        </section>
      )}

      {stage === 'check' && (
        <Suspense fallback={<p className="text-sm text-gray-600" role="status">Loading…</p>}>
          <DeviceCheck onReady={c => void ready(c)} onCancel={() => setStage('lobby')} testId="tc-staff-device-check" />
        </Suspense>
      )}

      {stage === 'call' && videoProvider && (
        <Suspense fallback={<p className="text-sm text-gray-600" role="status">Loading…</p>}>
          {admitButton && <div className="flex justify-center">{admitButton}</div>}
          <CallView
            provider={videoProvider}
            getToken={getToken}
            audioOnly={choice.audioOnly}
            cameraId={choice.cameraId}
            microphoneId={choice.microphoneId}
            peerLabel={booking.patient_name}
            waitingFor={waiting ? 'The patient is in the waiting room: let them in.' : 'Waiting for the patient…'}
            staff
            onLeave={() => setStage('lobby')}
            onEnded={why => { if (why && why !== 'ended') setMessage(why); setStage(why && why !== 'ended' ? 'lobby' : 'ended'); }}
            onCall={onCall}
            captions={{
              consent: clinical?.recording_consent ?? null,
              phone: call?.call_mode === 'phone',
              peerShort: booking.patient_name.trim().split(/\s+/)[0] || 'Patient',
              getCredential: async () => captionCredential(await api.staffCaptions(bookingId)),
            }}
            fallback={
              <div className="flex flex-wrap gap-2">
                <a href={tel} className={btn} onClick={() => void toPhone()} data-testid="tc-fallback-tel"><Phone size={16} aria-hidden="true" /> Continue by phone: {booking.phone}</a>
              </div>
            }
            extra={
              <>
                <button type="button" className="inline-flex flex-col items-center justify-center gap-0.5 min-h-[56px] min-w-[64px] px-2 rounded-xl text-xs font-medium bg-gray-100 text-gray-900" onClick={() => void toPhone()} disabled={busy} data-testid="tc-to-phone">
                  <Phone size={20} aria-hidden="true" />Phone instead
                </button>
              </>
            }
          />
          <div className="flex flex-wrap justify-center gap-2">{endControls}</div>
        </Suspense>
      )}

      {mine && clinical && stage !== 'check' && <RecordingLine clinical={clinical} recorder={recorder} inCall={stage === 'call'} />}

      {stage === 'phone' && (
        <section className="rounded-xl border border-teal-300 bg-teal-50 p-3 space-y-2" data-testid="tc-staff-phone">
          <p className="font-semibold">Continue the consultation by phone</p>
          <p className="text-sm">The patient's page now tells them you will call. The video room stays closed to them.</p>
          <div className="flex flex-wrap gap-2">
            <a href={tel} className={btnTeal} data-testid="tc-phone-call"><Phone size={18} aria-hidden="true" /> Call {booking.phone}</a>
            <button type="button" className={btn} onClick={() => void run('mode', 'video').then(ok => ok && setStage('lobby'))} disabled={busy}>Back to video</button>
            {endControls}
          </div>
        </section>
      )}

      {stage === 'ended' && (
        <section className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 space-y-2" data-testid="tc-staff-ended">
          <p className="flex items-center gap-2 font-semibold"><CheckCircle2 size={18} aria-hidden="true" /> The consultation has ended{call?.call_mode && call.call_mode !== 'video' ? ` (${call.call_mode === 'phone' ? 'by phone' : 'sound only'})` : ''}.</p>
          <p className="text-sm">{clinical?.signed_at ? 'The note is signed and in the record.' : 'Finish the note below and sign it: only then is it saved to the record.'}</p>
          <div className="flex flex-wrap gap-2">
            {booking.patient_id && <Link to={`/patients/${booking.patient_id}`} className={btn} data-testid="tc-open-record">Open the patient's record</Link>}
            <Link to="/teleconsultations" className={btn}>Back to video consultations</Link>
          </div>
        </section>
      )}

      {/* Photos the patient sent before the visit (20270128100000): shown only if there are some. */}
      {mine && stage !== 'check' && <BookingPhotos bookingId={booking.id} quiet />}

      {clinicalError && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="alert" data-testid="tc-note-unavailable">The note cannot be opened here: {clinicalError}</p>}
      {clinical && stage !== 'check' && (
        <Suspense fallback={<p className="text-sm text-gray-600" role="status">Loading the note…</p>}>
          <TeleNotePanel
            booking={booking}
            clinical={clinical}
            onClinical={setClinical}
            callEnded={call?.call_status === 'ended' || stage === 'ended'}
            admitted={!!call?.admitted_at || call?.call_mode === 'phone'}
            callMode={call?.call_mode ?? 'video'}
            clinicianName={booking.clinician_name}
            userId={user?.id ?? ''}
          />
        </Suspense>
      )}
    </div>
  );
}

/** Is the conversation being turned into text? Always visible to the clinician. */
function RecordingLine({ clinical, recorder, inCall }: { clinical: ClinicalState; recorder: NotesRecorderState; inCall: boolean }) {
  const consent = clinical.recording_consent;
  const q = recorder.queue;
  const words = recorder.recording
    ? 'Recording the sound for the note (the patient agreed). The patient can stop it at any time.'
    : consent === true && clinical.signed_at ? 'The note is signed: nothing more is recorded.'
    : consent === true && !recorder.supported ? 'The patient agreed to recording, but this browser cannot record. Type the note.'
    : consent === true ? (inCall ? 'The patient agreed to recording; it starts when they are in the call.' : 'The patient agreed to recording for the note. It runs only during the video or sound call.')
    : consent === false ? 'Not recording: the patient said no (or stopped it). Type the note.'
    : 'Not recording: the patient has not answered the recording question.';
  const problem = q.lastError ? transcribeProblemText(q.lastError) : '';
  return (
    <div className={`rounded-lg border p-2.5 text-sm space-y-1 ${recorder.recording ? 'border-red-300 bg-red-50' : 'border-gray-200 bg-gray-50'}`} role="status" aria-live="polite" data-testid="tc-recording" data-recording={recorder.recording ? 'on' : 'off'}>
      <p className="flex items-start gap-2">{recorder.recording ? <Circle size={14} className="mt-0.5 shrink-0 fill-red-600 text-red-600" aria-hidden="true" /> : <MicOff size={16} className="mt-0.5 shrink-0" aria-hidden="true" />}<span>{words}</span></p>
      {(q.sent > 0 || clinical.transcript_parts > 0) && <p className="text-xs text-gray-700" data-testid="tc-recording-count">Turned into text: {Math.max(clinical.transcript_parts, q.sent)} minute{Math.max(clinical.transcript_parts, q.sent) === 1 ? '' : 's'}{q.waiting ? `; ${q.waiting} waiting` : ''}{q.lost ? `; ${q.lost} could not be` : ''}.</p>}
      {problem && <p className="text-xs text-red-800" data-testid="tc-recording-problem">{problem}</p>}
      {recorder.lines.length > 0 && inCall && <p className="text-xs text-gray-600 truncate" data-testid="tc-recording-last">Last heard: {recorder.lines[recorder.lines.length - 1].who === 'clinician' ? 'You' : 'Patient'}: {recorder.lines[recorder.lines.length - 1].text}</p>}
    </div>
  );
}
