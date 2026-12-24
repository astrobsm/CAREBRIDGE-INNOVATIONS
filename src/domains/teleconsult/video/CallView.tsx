/**
 * The call screen, for the patient and the clinician alike: the other person
 * large, yourself small; mute, camera, flip, leave; a reconnecting banner;
 * the connection quality; a text chat that is not stored anywhere.
 *
 * When the connection drops, it keeps asking for a fresh token and rejoining
 * for up to 5 minutes; after that it shows `fallback` (continue by phone).
 *
 * Live captions (captions.ts): each person can turn them on for their own
 * screen, only while the patient's yes to turning the sound into text stands.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Mic, MicOff, MessageSquare, MonitorUp, PhoneOff, RefreshCw, Subtitles, SwitchCamera, Video, VideoOff, Wifi, WifiOff } from 'lucide-react';
import { CHAT_MAX, RECONNECT_GIVE_UP_MS, type CallQuality, type CallState, type VideoCall, type VideoProvider } from './VideoProvider';
import { captionAvailability, type CaptionCredential } from './captions';
import type { CaptionEnv } from './captionStream';
import { CaptionBox, useLiveCaptions } from './CaptionBox';

export type TokenAnswer = { url: string; token: string } | { stop: string };

export interface ChatLine { mine: boolean; text: string; at: number }

/** Live captions for this screen (absent: no captions button). */
export interface CallCaptions {
  /** The patient's yes to turning the sound into text (null: not answered). */
  consent: boolean | null | undefined;
  /** The consultation moved to the phone. */
  phone?: boolean;
  /** The patient's own screen (the reason is worded for them). */
  patient?: boolean;
  /** The other person, as the captions label them: "Doctor", or the patient's first name. */
  peerShort: string;
  /** A short-lived streaming token (the server checks the yes again). */
  getCredential: () => Promise<CaptionCredential>;
  /** Tests only. */
  env?: CaptionEnv | null;
}

const QUALITY_WORDS: Record<CallQuality, string> = {
  excellent: 'Connection: very good', good: 'Connection: good', poor: 'Connection: weak', lost: 'Connection lost', unknown: 'Connection: checking',
};

const ctl = 'inline-flex flex-col items-center justify-center gap-0.5 min-h-[56px] min-w-[64px] px-2 rounded-xl text-xs font-medium';

export default function CallView({ provider, getToken, audioOnly, cameraId, microphoneId, peerLabel, waitingFor, staff, onLeave, onEnded, fallback, extra, onCall, captions, testId = 'tc-call' }: {
  provider: VideoProvider;
  /** A fresh token (asked for again after a drop), or a reason to stop. */
  getToken: () => Promise<TokenAnswer>;
  audioOnly: boolean;
  cameraId?: string;
  microphoneId?: string;
  /** "Dr Ada Obi" / "the patient". */
  peerLabel: string;
  /** Shown while the other person is not in the call. */
  waitingFor: string;
  staff?: boolean;
  /** The person pressed Leave (the consultation goes on without them). */
  onLeave: () => void;
  /** The consultation was ended (the room closed) or the server said stop. */
  onEnded: (why?: string) => void;
  /** After 5 minutes without a connection: how to carry on by phone. */
  fallback: ReactNode;
  /** More buttons (the clinician: End consultation, Switch to phone). */
  extra?: ReactNode;
  /** The live call (null when there is none): the clinician's notes recorder listens to it. */
  onCall?: (c: VideoCall | null) => void;
  captions?: CallCaptions;
  testId?: string;
}) {
  const remote = useRef<HTMLVideoElement>(null);
  const local = useRef<HTMLVideoElement>(null);
  const sink = useRef<HTMLDivElement>(null);
  const call = useRef<VideoCall | null>(null);
  const onCallRef = useRef(onCall);
  onCallRef.current = onCall;
  const setLive = (c: VideoCall | null) => { call.current = c; onCallRef.current?.(c); };
  const droppedAt = useRef<number | null>(null);
  const alive = useRef(true);
  const [state, setState] = useState<CallState>('connecting');
  const [peer, setPeer] = useState({ present: false, video: false });
  const [quality, setQuality] = useState<CallQuality>('unknown');
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(!audioOnly);
  const [sharing, setSharing] = useState(false);
  const [problem, setProblem] = useState('');
  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState<ChatLine[]>([]);
  const [unread, setUnread] = useState(0);
  const [draft, setDraft] = useState('');
  const [gaveUp, setGaveUp] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const chatOpenRef = useRef(chatOpen);
  chatOpenRef.current = chatOpen;
  const [capOn, setCapOn] = useState(false);
  const [capReason, setCapReason] = useState('');
  const capRef = useRef(captions);
  capRef.current = captions;
  const capAvail = captions ? captionAvailability(captions) : null;
  const capAllowed = !!capAvail?.available;
  // The patient withdrew their yes, or the call went to the phone: captions stop at once.
  useEffect(() => {
    if (capOn && capAvail && !capAvail.available) { setCapOn(false); setCapReason(capAvail.reason); }
  }, [capOn, capAvail]);
  const live = useLiveCaptions({
    on: capOn && capAllowed,
    getTracks: () => call.current?.audioTracks?.() ?? { local: null, remote: null },
    getCredential: () => {
      const c = capRef.current;
      return c ? c.getCredential() : Promise.reject(new Error('no captions'));
    },
    env: captions?.env,
  });
  const toggleCaptions = () => {
    if (!capAvail) return;
    if (!capAvail.available) { setCapReason(capAvail.reason); return; }
    setCapReason('');
    setCapOn(o => !o);
  };

  const join = useCallback(async () => {
    if (!remote.current || !local.current || !sink.current) return;
    let t: TokenAnswer;
    try {
      t = await getToken();
    } catch {
      if (alive.current) setState('dropped');
      return;
    }
    if (!alive.current) return;
    if ('stop' in t) { onEnded(t.stop); return; }
    try {
      const c = await provider.connect(
        { url: t.url, token: t.token, audioOnly, cameraId, microphoneId },
        { remoteVideo: remote.current, localVideo: local.current, audioSink: sink.current },
        {
          onState: s => {
            if (!alive.current) return;
            setState(s);
            if (s === 'connected') { droppedAt.current = null; setGaveUp(false); }
            if (s === 'dropped' && droppedAt.current === null) droppedAt.current = Date.now();
            if (s === 'ended') onEnded();
          },
          onPeer: (present, video) => alive.current && setPeer({ present, video }),
          onQuality: q => alive.current && setQuality(q),
          onChat: text => {
            if (!alive.current) return;
            setChat(l => [...l.slice(-49), { mine: false, text, at: Date.now() }]);
            if (!chatOpenRef.current) setUnread(n => n + 1);
          },
          onDeviceProblem: w => alive.current && setProblem(w),
          onLive: c => { if (alive.current) setLive(c); },
        },
      );
      if (!alive.current) { void c.leave(); return; }
      setLive(c);
    } catch {
      if (!alive.current) return;
      if (droppedAt.current === null) droppedAt.current = Date.now();
      setState('dropped');
    }
  }, [getToken, provider, audioOnly, cameraId, microphoneId, onEnded]);

  useEffect(() => {
    alive.current = true;
    void join();
    return () => {
      alive.current = false;
      void call.current?.leave().catch(() => undefined);
      setLive(null);
    };
    // join once; rejoins are driven below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dropped: try again every 5 seconds, for up to 5 minutes.
  useEffect(() => {
    if (state !== 'dropped' || gaveUp) return;
    const since = droppedAt.current ?? Date.now();
    if (Date.now() - since > RECONNECT_GIVE_UP_MS) { setGaveUp(true); return; }
    const t = setTimeout(() => {
      void call.current?.leave().catch(() => undefined);
      setLive(null);
      setAttempt(a => a + 1);
      void join();
    }, 5000);
    return () => clearTimeout(t);
  }, [state, gaveUp, attempt, join]);

  const toggleMic = async () => { if (call.current) setMic(await call.current.setMicrophone(!mic)); };
  const toggleCam = async () => { if (call.current) setCam(await call.current.setCamera(!cam)); };
  const toggleShare = async () => { if (call.current?.setScreenShare) setSharing(await call.current.setScreenShare(!sharing)); };
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim().slice(0, CHAT_MAX);
    if (!text || !call.current) return;
    try {
      await call.current.sendChat(text);
      setChat(l => [...l.slice(-49), { mine: true, text, at: Date.now() }]);
      setDraft('');
    } catch {
      setProblem('The message was not sent. Check the connection.');
    }
  };
  const leave = async () => {
    alive.current = false;
    await call.current?.leave().catch(() => undefined);
    setLive(null);
    onLeave();
  };

  const banner = state === 'connecting' ? 'Connecting…'
    : state === 'reconnecting' ? 'The connection is weak. Reconnecting…'
    : state === 'dropped' && !gaveUp ? 'The call dropped. Trying to reconnect…' : '';

  return (
    <section className="space-y-2" data-testid={testId} data-state={state}>
      <div className="relative w-full overflow-hidden rounded-xl bg-gray-900 aspect-[3/4] sm:aspect-video">
        <video ref={remote} autoPlay playsInline aria-label={`Video of ${peerLabel}`} className={`h-full w-full object-contain ${peer.present && peer.video ? '' : 'invisible'}`} data-testid="tc-remote-video" />
        {(!peer.present || !peer.video) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-white" data-testid="tc-peer-status">
            <p className="text-base font-semibold">{peer.present ? peerLabel : waitingFor}</p>
            {peer.present && <p className="text-sm text-gray-300">Sound only</p>}
          </div>
        )}
        <video ref={local} autoPlay playsInline muted aria-label="Your camera"
          className={`absolute bottom-2 right-2 w-24 sm:w-40 aspect-video rounded-lg border-2 border-white/70 bg-black object-cover ${cam ? '' : 'hidden'}`}
          style={{ transform: 'scaleX(-1)' }} data-testid="tc-local-video" />
        {banner && <p className="absolute inset-x-0 top-0 bg-amber-500/95 px-3 py-2 text-sm font-semibold text-gray-900" role="status" data-testid="tc-call-banner">{banner}</p>}
        <p className="absolute left-2 bottom-2 inline-flex items-center gap-1 rounded bg-black/60 px-2 py-1 text-xs text-white" data-testid="tc-quality">
          {quality === 'lost' || quality === 'poor' ? <WifiOff size={14} aria-hidden="true" /> : <Wifi size={14} aria-hidden="true" />} {QUALITY_WORDS[quality]}
        </p>
      </div>
      {captions && capOn && capAllowed && (
        <CaptionBox captions={live.captions} status={live.status} label={who => (who === 'me' ? 'You' : captions.peerShort)} />
      )}
      <div ref={sink} className="hidden" aria-hidden="true" />
      {/* For screen readers: who is in the call, and new chat messages while the chat is closed. */}
      <p className="sr-only" role="status" data-testid="tc-call-announce">
        {state === 'connected' ? (peer.present ? `${peerLabel} is in the call${peer.video ? '' : ', sound only'}.` : waitingFor) : ''}
        {unread > 0 ? ` ${unread} new chat message${unread === 1 ? '' : 's'}.` : ''}
      </p>

      {gaveUp && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 space-y-2" role="alert" data-testid="tc-call-fallback">
          <p className="text-sm font-semibold">The video connection could not be restored.</p>
          {fallback}
          <button type="button" className="min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white font-medium inline-flex items-center gap-2"
            onClick={() => { droppedAt.current = Date.now(); setGaveUp(false); setAttempt(a => a + 1); void join(); }} data-testid="tc-call-retry">
            <RefreshCw size={16} aria-hidden="true" /> Try video again
          </button>
        </div>
      )}
      {problem && <p className="rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-sm" role="alert" data-testid="tc-call-problem">{problem}</p>}

      {/* A plain group, not role="toolbar": each control is its own Tab stop. The words
          on each button say what it will do, so there is no aria-pressed as well. */}
      <div className="flex flex-wrap items-stretch justify-center gap-2" role="group" aria-label="Call controls">
        <button type="button" className={`${ctl} ${mic ? 'bg-gray-100 text-gray-900' : 'bg-red-100 text-red-900'}`} onClick={() => void toggleMic()} data-testid="tc-mic">
          {mic ? <Mic size={20} aria-hidden="true" /> : <MicOff size={20} aria-hidden="true" />}{mic ? 'Mute' : 'Unmute'}
        </button>
        <button type="button" className={`${ctl} ${cam ? 'bg-gray-100 text-gray-900' : 'bg-red-100 text-red-900'}`} onClick={() => void toggleCam()} data-testid="tc-cam">
          {cam ? <Video size={20} aria-hidden="true" /> : <VideoOff size={20} aria-hidden="true" />}{cam ? 'Camera off' : 'Camera on'}
        </button>
        {cam && (
          <button type="button" className={`${ctl} bg-gray-100 text-gray-900`} onClick={() => void call.current?.flipCamera()} data-testid="tc-flip">
            <SwitchCamera size={20} aria-hidden="true" />Flip
          </button>
        )}
        {staff && (
          <button type="button" className={`${ctl} ${sharing ? 'bg-teal-100 text-teal-900' : 'bg-gray-100 text-gray-900'} hidden sm:inline-flex`} onClick={() => void toggleShare()} data-testid="tc-share">
            <MonitorUp size={20} aria-hidden="true" />{sharing ? 'Stop sharing' : 'Share screen'}
          </button>
        )}
        <button type="button" className={`${ctl} bg-gray-100 text-gray-900 relative`} onClick={() => { setChatOpen(o => !o); setUnread(0); }} aria-expanded={chatOpen} data-testid="tc-chat-toggle">
          <MessageSquare size={20} aria-hidden="true" />Chat
          {unread > 0 && <span className="absolute -top-1 -right-1 rounded-full bg-red-600 px-1.5 text-[11px] text-white" data-testid="tc-chat-unread"><span aria-hidden="true">{unread}</span><span className="sr-only">, {unread} new</span></span>}
        </button>
        {captions && (
          <button type="button" className={`${ctl} ${capOn ? 'bg-teal-100 text-teal-900' : 'bg-gray-100 text-gray-900'}`} onClick={toggleCaptions}
            aria-disabled={capAllowed ? undefined : true} data-testid="tc-captions-toggle" data-on={capOn ? 'yes' : 'no'}>
            <Subtitles size={20} aria-hidden="true" />{capOn ? 'Captions off' : 'Captions'}
          </button>
        )}
        <button type="button" className={`${ctl} bg-red-700 text-white`} onClick={() => void leave()} data-testid="tc-leave">
          <PhoneOff size={20} aria-hidden="true" />Leave
        </button>
        {extra}
      </div>

      {capReason && <p className="rounded-lg border border-gray-200 bg-gray-50 p-2.5 text-sm text-gray-900" role="status" data-testid="tc-captions-reason">{capReason}</p>}

      {chatOpen && (
        <div className="rounded-xl border border-gray-200 p-2 space-y-2" data-testid="tc-chat">
          <p className="text-xs text-gray-600">Messages are for this call only and are not saved. Anything clinical goes into the notes.</p>
          <ul className="max-h-48 overflow-y-auto space-y-1" aria-live="polite">
            {chat.map((m, i) => (
              <li key={i} className={`max-w-[85%] rounded-lg px-2.5 py-1.5 text-sm break-words ${m.mine ? 'ml-auto bg-teal-700 text-white' : 'bg-gray-100'}`} data-testid={m.mine ? 'tc-chat-mine' : 'tc-chat-theirs'}><span className="sr-only">{m.mine ? 'You: ' : `${peerLabel}: `}</span>{m.text}</li>
            ))}
          </ul>
          <form onSubmit={e => void send(e)} className="flex gap-2">
            <input value={draft} onChange={e => setDraft(e.target.value.slice(0, CHAT_MAX))} maxLength={CHAT_MAX} aria-label="Message"
              className="min-h-[44px] flex-1 min-w-0 rounded-lg border border-gray-300 px-2" data-testid="tc-chat-input" />
            <button type="submit" className="min-h-[44px] px-3 rounded-lg bg-teal-700 text-white font-semibold" data-testid="tc-chat-send">Send</button>
          </form>
        </div>
      )}
    </section>
  );
}
