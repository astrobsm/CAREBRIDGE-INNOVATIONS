/**
 * Runs the notes recorder on the clinician's call page: records while
 * `active` (the patient said yes, the call is on and not by phone, the note
 * not signed) and stops, sending the last piece, as soon as it is not.
 * When the patient withdraws, anything still waiting is dropped unsent.
 */

import { useEffect, useRef, useState } from 'react';
import { browserRecorderEnv, CallRecorder, type RecorderEnv, type Tracks } from './callRecorder';
import { TranscribeQueue, type QueueState, type TranscribeResult, type TranscriptLine } from './transcribeQueue';
import type { Slice } from './callRecorder';

export interface NotesRecorderState {
  recording: boolean;
  /** False: this browser cannot record (type the note instead). */
  supported: boolean;
  queue: QueueState;
  /** The latest lines turned into text (for the clinician to glance at). */
  lines: TranscriptLine[];
}

const EMPTY_QUEUE: QueueState = { sent: 0, lost: 0, waiting: 0, lastError: null };
const LIVE_LINES = 40;

export function useNotesRecorder(opts: {
  bookingId: string;
  active: boolean;
  /** The patient's yes was withdrawn: drop what is waiting. */
  withdrawn: boolean;
  getTracks: () => Tracks;
  /** Where numbering starts (after the minutes already on the server). */
  firstSeq: number;
  send: (bookingId: string, s: Slice) => Promise<TranscribeResult>;
  env?: RecorderEnv | null;
}): NotesRecorderState {
  const [recording, setRecording] = useState(false);
  const [supported, setSupported] = useState(true);
  const [queueState, setQueueState] = useState<QueueState>(EMPTY_QUEUE);
  const [lines, setLines] = useState<TranscriptLine[]>([]);
  const rec = useRef<CallRecorder | null>(null);
  const queue = useRef<TranscribeQueue | null>(null);
  const nextSeq = useRef(0);
  const latest = useRef(opts);
  latest.current = opts;

  if (!queue.current) {
    queue.current = new TranscribeQueue(opts.bookingId, (b, s) => latest.current.send(b, s), (st, newLines) => {
      setQueueState(st);
      if (newLines?.length) setLines(l => [...l, ...newLines].slice(-LIVE_LINES));
    });
  }

  useEffect(() => {
    if (opts.active) {
      if (rec.current) return;
      const env = opts.env === undefined ? browserRecorderEnv() : opts.env;
      if (!env) { setSupported(false); return; }
      const r = new CallRecorder(() => latest.current.getTracks(), s => queue.current?.push(s), env,
        { firstSeq: Math.max(opts.firstSeq, nextSeq.current) });
      if (!r.start()) { setSupported(false); return; }
      rec.current = r;
      setRecording(true);
    } else if (rec.current) {
      const r = rec.current;
      rec.current = null;
      setRecording(false);
      void r.stop().then(() => { nextSeq.current = Math.max(nextSeq.current, r.nextSeq); });
      nextSeq.current = Math.max(nextSeq.current, r.nextSeq);
    }
  }, [opts.active, opts.firstSeq, opts.env]);

  useEffect(() => {
    if (opts.withdrawn) queue.current?.clear();
  }, [opts.withdrawn]);

  // Leaving the page: stop recording (the sound is dropped with the page).
  useEffect(() => () => {
    void rec.current?.stop();
    rec.current = null;
    queue.current?.close();
  }, []);

  return { recording, supported, queue: queueState, lines };
}
