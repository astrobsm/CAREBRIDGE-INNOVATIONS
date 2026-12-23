/**
 * Before joining: see yourself, check the microphone moves, pick a camera.
 * Asks the browser for the camera and microphone here, so a "blocked"
 * answer is explained before the call, not during it. Everything stops when
 * this screen closes; nothing is sent anywhere.
 */

import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Video, VideoOff } from 'lucide-react';

export interface DeviceChoice {
  audioOnly: boolean;
  cameraId?: string;
  microphoneId?: string;
}

const btnPrimary = 'min-h-[48px] px-4 rounded-xl bg-teal-700 text-white font-semibold disabled:opacity-50';
const btnPlain = 'min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-gray-900 font-medium disabled:opacity-50';

type Problem = 'blocked' | 'no_camera' | 'no_devices' | 'busy' | 'insecure' | 'unsupported' | null;

export function problemText(p: Exclude<Problem, null>): string {
  switch (p) {
    case 'blocked': return 'The browser was not allowed to use the camera or microphone. Tap the lock or camera sign beside the web address, choose Allow for camera and microphone, then tap Try again.';
    case 'no_camera': return 'No camera was found. You can still join with sound only.';
    case 'no_devices': return 'No microphone was found. Connect earphones with a microphone, or ask the doctor to phone you.';
    case 'busy': return 'The camera or microphone is being used by another app (a call or the camera app). Close it, then tap Try again.';
    case 'insecure': return 'This page must be opened with https:// for the camera to work. Open the link exactly as it was sent to you.';
    default: return 'This browser cannot make video calls. Open the link in Chrome, Safari or Firefox, or ask the doctor to phone you.';
  }
}

function classify(err: unknown, wantedVideo: boolean): Exclude<Problem, null> {
  const name = (err as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError' || name === 'PermissionDeniedError') return 'blocked';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') return wantedVideo ? 'no_camera' : 'no_devices';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
  return 'unsupported';
}

export default function DeviceCheck({ onReady, onCancel, allowAudioOnly = true, testId = 'tc-device-check' }: {
  onReady: (c: DeviceChoice) => void; onCancel: () => void; allowAudioOnly?: boolean; testId?: string;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [level, setLevel] = useState(0);
  const [heard, setHeard] = useState(false);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [cameraId, setCameraId] = useState('');
  const [audioOnly, setAudioOnly] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    let raf = 0;
    let ctx: AudioContext | null = null;
    setReady(false); setProblem(null);
    const stop = () => { stream.current?.getTracks().forEach(t => t.stop()); stream.current = null; };
    (async () => {
      if (typeof window !== 'undefined' && window.isSecureContext === false) { setProblem('insecure'); return; }
      if (!navigator.mediaDevices?.getUserMedia) { setProblem('unsupported'); return; }
      const wantVideo = !audioOnly;
      let s: MediaStream;
      try {
        s = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
          video: wantVideo ? { deviceId: cameraId ? { exact: cameraId } : undefined, width: { ideal: 640 }, height: { ideal: 360 }, facingMode: cameraId ? undefined : 'user' } : false,
        });
      } catch (err) {
        if (!live) return;
        const p = classify(err, wantVideo);
        setProblem(p);
        if (p === 'no_camera' && allowAudioOnly) setAudioOnly(true);
        return;
      }
      if (!live) { s.getTracks().forEach(t => t.stop()); return; }
      stream.current = s;
      if (video.current) { video.current.srcObject = s; void video.current.play().catch(() => undefined); }
      try {
        const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        if (live) setCameras(list);
      } catch { /* the list is optional */ }
      try {
        const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AC) {
          ctx = new AC();
          const an = ctx.createAnalyser();
          an.fftSize = 512;
          ctx.createMediaStreamSource(s).connect(an);
          const buf = new Uint8Array(an.frequencyBinCount);
          const tick = () => {
            an.getByteTimeDomainData(buf);
            let peak = 0;
            for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
            const l = Math.min(1, peak / 64);
            setLevel(l);
            if (l > 0.15) setHeard(true);
            raf = requestAnimationFrame(tick);
          };
          tick();
        }
      } catch { /* the meter is optional */ }
      setReady(true);
    })();
    return () => {
      live = false;
      cancelAnimationFrame(raf);
      void ctx?.close().catch(() => undefined);
      stop();
    };
  }, [attempt, cameraId, audioOnly, allowAudioOnly]);

  const join = () => {
    const mic = stream.current?.getAudioTracks()[0]?.getSettings().deviceId;
    // Release the camera first: some phones cannot open it twice.
    stream.current?.getTracks().forEach(t => t.stop());
    stream.current = null;
    onReady({ audioOnly, cameraId: cameraId || undefined, microphoneId: mic || undefined });
  };

  return (
    <section className="rounded-xl border border-gray-200 p-3 space-y-3" data-testid={testId}>
      <h2 className="text-base font-semibold">Check your camera and microphone</h2>
      <div className="relative w-full overflow-hidden rounded-lg bg-gray-900 aspect-video">
        <video ref={video} muted playsInline autoPlay className={`h-full w-full object-cover ${audioOnly ? 'hidden' : ''}`} style={{ transform: 'scaleX(-1)' }} data-testid="tc-preview" />
        {audioOnly && <p className="absolute inset-0 flex items-center justify-center gap-2 text-white text-sm"><VideoOff size={20} aria-hidden="true" /> Sound only</p>}
      </div>
      <div className="flex items-center gap-2">
        {ready ? <Mic size={18} className="text-teal-700" aria-hidden="true" /> : <MicOff size={18} className="text-gray-400" aria-hidden="true" />}
        <div className="h-2 flex-1 rounded bg-gray-200" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(level * 100)} data-testid="tc-mic-meter">
          <div className="h-2 rounded bg-teal-600 transition-[width] motion-reduce:transition-none" style={{ width: `${Math.round(level * 100)}%` }} data-testid="tc-mic-level" />
        </div>
      </div>
      {ready && <p className="text-sm text-gray-700" role="status" data-testid="tc-mic-hint">{heard ? 'Your microphone is working.' : 'Say something: the bar should move.'}</p>}
      {problem && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm" role="alert" data-testid="tc-device-problem">{problemText(problem)}</p>}
      {cameras.length > 1 && !audioOnly && (
        <label className="block text-sm">
          <span className="font-medium">Camera</span>
          <select className="mt-1 w-full min-h-[44px] rounded-lg border border-gray-300 px-2" value={cameraId} onChange={e => setCameraId(e.target.value)} data-testid="tc-camera-select">
            <option value="">Front camera</option>
            {cameras.map((c, i) => <option key={c.deviceId || i} value={c.deviceId}>{c.label || `Camera ${i + 1}`}</option>)}
          </select>
        </label>
      )}
      {allowAudioOnly && (
        <label className="flex items-center gap-2 text-sm min-h-[44px]">
          <input type="checkbox" checked={audioOnly} onChange={e => setAudioOnly(e.target.checked)} className="h-5 w-5" data-testid="tc-audio-only" />
          Join with sound only (better on a weak network)
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={btnPlain} onClick={onCancel}>Back</button>
        {problem && problem !== 'no_camera' && <button type="button" className={btnPlain} onClick={() => setAttempt(a => a + 1)} data-testid="tc-device-retry">Try again</button>}
        <button type="button" className={`${btnPrimary} flex-1 inline-flex items-center justify-center gap-2`} onClick={join} disabled={!ready} data-testid="tc-device-ready">
          <Video size={18} aria-hidden="true" /> I am ready
        </button>
      </div>
    </section>
  );
}
