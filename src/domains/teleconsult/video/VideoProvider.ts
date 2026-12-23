/**
 * The video call, behind a small interface so the screens never touch the
 * video service directly (LiveKit today: livekitProvider.ts, loaded only when
 * a call starts). Nothing is recorded; the text chat lives only in the two
 * open pages.
 */

export type CallState = 'connecting' | 'connected' | 'reconnecting' | 'dropped' | 'ended';
export type CallQuality = 'excellent' | 'good' | 'poor' | 'lost' | 'unknown';

export interface CallElements {
  remoteVideo: HTMLVideoElement;
  localVideo: HTMLVideoElement;
  /** Where the other person's audio element goes (kept hidden). */
  audioSink: HTMLElement;
}

export interface CallHandlers {
  onState: (s: CallState) => void;
  /** Is the other person in the call, and are they sending video? */
  onPeer: (present: boolean, video: boolean) => void;
  onQuality: (q: CallQuality) => void;
  onChat: (text: string) => void;
  /** A camera or microphone problem, in words to show. */
  onDeviceProblem: (words: string) => void;
}

export interface CallOptions {
  url: string;
  token: string;
  audioOnly: boolean;
  cameraId?: string;
  microphoneId?: string;
}

export interface VideoCall {
  setMicrophone(on: boolean): Promise<boolean>;
  setCamera(on: boolean): Promise<boolean>;
  /** Front/back camera on a phone; the next camera elsewhere. */
  flipCamera(): Promise<void>;
  /** The clinician may show their screen (results, images). */
  setScreenShare?(on: boolean): Promise<boolean>;
  sendChat(text: string): Promise<void>;
  /** Leave without ending the consultation (the other person stays). */
  leave(): Promise<void>;
}

export interface VideoProvider {
  connect(opts: CallOptions, el: CallElements, handlers: CallHandlers): Promise<VideoCall>;
}

/** The chat is short notes, not a record: kept to this length. */
export const CHAT_MAX = 500;

/** How long to keep trying after the call drops before offering the phone. */
export const RECONNECT_GIVE_UP_MS = 5 * 60_000;
