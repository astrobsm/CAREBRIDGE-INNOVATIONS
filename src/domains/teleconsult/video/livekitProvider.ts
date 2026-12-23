/**
 * LiveKit, the video service. The only file that may import livekit-client,
 * and only dynamically, once the patient or clinician presses Join (a test
 * keeps it that way): the booking pages and the EMR never download it.
 */

import { CHAT_MAX, type CallElements, type CallHandlers, type CallOptions, type CallQuality, type VideoCall, type VideoProvider } from './VideoProvider';

const enc = new TextEncoder();
const dec = new TextDecoder();

export const livekitProvider: VideoProvider = {
  async connect(opts: CallOptions, el: CallElements, h: CallHandlers): Promise<VideoCall> {
    const lk = await import('livekit-client');
    const { Room, RoomEvent, Track, VideoPresets, DisconnectReason } = lk;

    const room = new Room({
      adaptiveStream: true,
      dynacast: true,
      disconnectOnPageLeave: true,
      // 360p keeps the call going on a weak mobile network; simulcast lets the
      // other side drop to 180p when its own network is poor.
      videoCaptureDefaults: { resolution: VideoPresets.h360.resolution, deviceId: opts.cameraId || undefined },
      audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, deviceId: opts.microphoneId || undefined },
      publishDefaults: { simulcast: true, videoSimulcastLayers: [VideoPresets.h180], dtx: true, red: true },
    });

    let facing: 'user' | 'environment' = 'user';
    let ended = false;

    const peerState = () => {
      const peer = [...room.remoteParticipants.values()][0];
      if (!peer) { h.onPeer(false, false); return; }
      const cam = peer.getTrackPublication(Track.Source.Camera);
      h.onPeer(true, !!cam && cam.isSubscribed && !cam.isMuted);
    };

    room
      .on(RoomEvent.TrackSubscribed, track => {
        if (track.kind === Track.Kind.Video) track.attach(el.remoteVideo);
        else if (track.kind === Track.Kind.Audio) el.audioSink.appendChild(track.attach());
        peerState();
      })
      .on(RoomEvent.TrackUnsubscribed, track => { track.detach().forEach(x => { if (x !== el.remoteVideo) x.remove(); }); peerState(); })
      .on(RoomEvent.TrackMuted, peerState)
      .on(RoomEvent.TrackUnmuted, peerState)
      .on(RoomEvent.ParticipantConnected, peerState)
      .on(RoomEvent.ParticipantDisconnected, peerState)
      .on(RoomEvent.LocalTrackPublished, pub => {
        if (pub.source === Track.Source.Camera && pub.videoTrack) pub.videoTrack.attach(el.localVideo);
      })
      .on(RoomEvent.Reconnecting, () => h.onState('reconnecting'))
      .on(RoomEvent.Reconnected, () => { h.onState('connected'); peerState(); })
      .on(RoomEvent.Disconnected, reason => {
        if (ended) return;
        // The clinician ended the consultation (the room was closed), or this
        // person was removed: over. Anything else is a dropped connection.
        const over = reason === DisconnectReason.ROOM_DELETED || reason === DisconnectReason.PARTICIPANT_REMOVED
          || reason === DisconnectReason.CLIENT_INITIATED || reason === DisconnectReason.DUPLICATE_IDENTITY;
        h.onState(over ? 'ended' : 'dropped');
      })
      .on(RoomEvent.ConnectionQualityChanged, (q, p) => {
        if (p.isLocal) h.onQuality((['excellent', 'good', 'poor', 'lost'].includes(q) ? q : 'unknown') as CallQuality);
      })
      .on(RoomEvent.DataReceived, (payload, _p, _kind, topic) => {
        if (topic !== 'chat') return;
        const text = dec.decode(payload).slice(0, CHAT_MAX).trim();
        if (text) h.onChat(text);
      })
      .on(RoomEvent.MediaDevicesError, () => h.onDeviceProblem('The camera or microphone stopped working. Check that no other app is using it.'));

    h.onState('connecting');
    await room.connect(opts.url, opts.token);
    h.onState('connected');
    peerState();
    const api: VideoCall = {
      async setMicrophone(on) {
        try { await room.localParticipant.setMicrophoneEnabled(on); return on; } catch { return !on; }
      },
      async setCamera(on) {
        try { await room.localParticipant.setCameraEnabled(on); return on; } catch { return !on; }
      },
      async flipCamera() {
        const track = room.localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
        if (!track) return;
        facing = facing === 'user' ? 'environment' : 'user';
        try {
          await track.restartTrack({ facingMode: facing, resolution: VideoPresets.h360.resolution });
        } catch {
          facing = facing === 'user' ? 'environment' : 'user';
          h.onDeviceProblem('The other camera could not be started.');
        }
      },
      async setScreenShare(on) {
        try { await room.localParticipant.setScreenShareEnabled(on); return on; } catch { return false; }
      },
      async sendChat(text) {
        const t = text.slice(0, CHAT_MAX).trim();
        if (t) await room.localParticipant.publishData(enc.encode(t), { reliable: true, topic: 'chat' });
      },
      async leave() {
        ended = true;
        await room.disconnect(true);
      },
      audioTracks() {
        const local = room.localParticipant.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
        const peer = [...room.remoteParticipants.values()][0];
        const remote = peer?.getTrackPublication(Track.Source.Microphone)?.track?.mediaStreamTrack ?? null;
        return { local, remote };
      },
    };
    // The page gets the call as soon as the room is joined. Starting the
    // microphone and camera (below) can take a while on a poor network, and
    // the clinician's notes recorder must not wait for the camera.
    h.onLive?.(api);
    // Only the error's name goes to the console (for support), never call details.
    const note = (what: string, err: unknown) => console.warn(`[call] ${what} could not start: ${(err as { name?: string })?.name ?? 'Error'}`);
    try {
      await room.localParticipant.setMicrophoneEnabled(true);
    } catch (err) {
      note('microphone', err);
      h.onDeviceProblem('Your microphone could not be started. The other person cannot hear you; use the chat or ask to continue by phone.');
    }
    if (!opts.audioOnly) {
      try {
        await room.localParticipant.setCameraEnabled(true);
      } catch (err) {
        note('camera', err);
        h.onDeviceProblem('Your camera could not be started. The call continues with sound only.');
      }
    }

    return api;
  },
};
