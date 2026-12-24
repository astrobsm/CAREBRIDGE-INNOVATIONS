/**
 * Loads a patient's video consultations for staff who may see teleconsultations
 * (canTeleconsult 'view'), only while the app is connected to the cloud. They
 * are kept online, never on this device, so offline the page says so instead
 * of failing.
 */
import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../../../contexts/AuthContext';
import { describeConnection } from '../../../components/pwa/connectionStatus';
import { isSupabaseConfigured } from '../../../services/supabaseClient';
import { canTeleconsult } from '../permissions';
import { TeleconsultError } from '../teleconsultService';
import { fetchPatientVisits, type PatientVideoVisit } from './patientVisits';

export type VideoVisitsState =
  /** Not for this user, or no cloud on this installation: show nothing. */
  | { kind: 'hidden' }
  | { kind: 'offline' }
  | { kind: 'loading' }
  | { kind: 'ready'; visits: PatientVideoVisit[] }
  /** notInstalled: the teleconsult SQL is not on the server (admins are told which file). */
  | { kind: 'error'; message: string; notInstalled: boolean };

function useNetworkOnline(): boolean {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);
  return online;
}

export function usePatientVideoVisits(patientId: string | null | undefined): { state: VideoVisitsState; reload: () => void; canManage: boolean } {
  const { user, sessionMode } = useAuth();
  const networkOnline = useNetworkOnline();
  const allowed = canTeleconsult(user?.role, 'view');
  const connection = describeConnection({ networkOnline, sessionMode, cloudConfigured: isSupabaseConfigured() });
  const [state, setState] = useState<VideoVisitsState>({ kind: 'loading' });
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick(t => t + 1), []);

  useEffect(() => {
    if (!allowed || !patientId || connection.kind === 'local') { setState({ kind: 'hidden' }); return; }
    if (connection.kind === 'offline') { setState({ kind: 'offline' }); return; }
    let live = true;
    setState(s => (s.kind === 'ready' ? s : { kind: 'loading' }));
    fetchPatientVisits(patientId)
      .then(visits => { if (live) setState({ kind: 'ready', visits }); })
      .catch((e: unknown) => {
        if (!live) return;
        if (e instanceof TeleconsultError && e.kind === 'offline') { setState({ kind: 'offline' }); return; }
        if (e instanceof TeleconsultError && e.kind === 'not_configured') { setState({ kind: 'hidden' }); return; }
        const err = e instanceof TeleconsultError ? e : null;
        setState({ kind: 'error', message: err?.message ?? 'Could not load the video consultations.', notInstalled: err?.kind === 'not_installed' });
      });
    return () => { live = false; };
  }, [allowed, patientId, connection.kind, tick]);

  return { state, reload, canManage: canTeleconsult(user?.role, 'manage') };
}

/** For the briefing: the visits once loaded, else none (the deck never waits for the network). */
export function useVideoVisitsForBriefing(patientId: string | null | undefined): PatientVideoVisit[] | undefined {
  const { state } = usePatientVideoVisits(patientId);
  return state.kind === 'ready' ? state.visits : undefined;
}
