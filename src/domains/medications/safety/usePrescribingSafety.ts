/**
 * usePrescribingSafety(patientId, meds): the prescribing safety gate for one
 * prescribing session (a form, a plan editor). Every place a medicine is
 * prescribed or added to a treatment plan uses it with <PrescribingSafetyGate>
 * and <DrugSafetyBadges>, so each entry point is a small change:
 *
 *   const safety = usePrescribingSafety(patient.id, meds.map(m => ({ key: m.id, name: m.name, route: m.route })));
 *   <PrescribingSafetyGate safety={safety} />
 *   save: if (!safety.ready) { toast.error(safety.problems[0]); return; }
 *         line.safetyOverrides = safety.overridesFor(m.id)
 *
 * The confirmation tick is per session (this mount): it is not stored per
 * drug; the profile keeps lastConfirmedAt / By.
 */
import { useCallback, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../../database';
import { useAuth } from '../../../contexts/AuthContext';
import type { Patient, SafetyOverride } from '../../../types';
import { screenMedications, type ScreenMed, type ScreenResult } from './drugRules';
import { gateProblems, screenNote, screenOverrides } from './gate';
import { patientFacts, profileAlerts, type PatientFacts } from './safetyItems';
import { confirmSafetyProfile } from './service';

export interface PrescribingSafety {
  patientId?: string;
  patient: Patient | undefined;
  loading: boolean;
  facts: PatientFacts;
  result: ScreenResult;
  alerts: Array<{ id: string; text: string; uncertain?: boolean }>;
  /** Profile complete and confirmed this session (no per-drug checks). */
  checkDone: boolean;
  checkProblems: string[];
  /** Everything that still stops the save. */
  problems: string[];
  ready: boolean;
  confirmed: boolean;
  setConfirmed: (v: boolean) => Promise<void>;
  /** The checklist sheet. */
  sheetOpen: boolean;
  openSheet: () => void;
  closeSheet: () => void;
  /** After the sheet saved (it confirms too). */
  markConfirmed: () => void;
  reasons: Record<string, string>;
  setReason: (findingId: string, reason: string) => void;
  acknowledged: Set<string>;
  toggleAck: (findingId: string) => void;
  /** The override records for one medicine line (contraindications prescribed through). */
  overridesFor: (medKey: string) => SafetyOverride[];
  /** A one-line audit note for the prescription / plan notes. */
  note: () => string;
  /** A new prescribing session (the form closed or saved): confirm again, no reasons or ticks kept. */
  reset: () => void;
}

export function usePrescribingSafety(patientId: string | undefined | null, meds: ScreenMed[]): PrescribingSafety {
  const { user } = useAuth();
  const patient = useLiveQuery(() => (patientId ? db.patients.get(patientId) : undefined), [patientId]);
  const loading = !!patientId && patient === undefined;
  const [confirmed, setConfirmedState] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [acknowledged, setAck] = useState<Set<string>>(() => new Set());

  const sig = JSON.stringify(meds.map(m => [m.key, m.name, m.route ?? '']));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const result = useMemo(() => screenMedications(patient?.prescribingSafety, meds, patient), [patient, sig]);
  const facts = useMemo(() => patientFacts(patient), [patient]);
  const alerts = useMemo(() => profileAlerts(patient?.prescribingSafety, facts), [patient, facts]);

  const problems = gateProblems({ result, confirmed, reasons, acknowledged });
  const checkProblems = gateProblems({ result: { ...result, meds: [] }, confirmed, reasons, acknowledged });

  const setConfirmed = useCallback(async (v: boolean) => {
    setConfirmedState(v);
    if (v && user && patientId) {
      try { await confirmSafetyProfile(patientId, user); } catch (e) { console.error('Could not record the prescribing safety confirmation', e); }
    }
  }, [user, patientId]);

  const by = useMemo(() => (user ? { id: user.id, name: `${user.firstName || ''} ${user.lastName || ''}`.trim() || undefined, role: user.role } : { id: 'unknown' }), [user]);

  return {
    patientId: patientId || undefined,
    patient,
    loading,
    facts,
    result,
    alerts,
    checkDone: checkProblems.length === 0,
    checkProblems,
    problems,
    ready: !loading && problems.length === 0,
    confirmed,
    setConfirmed,
    sheetOpen,
    openSheet: () => setSheetOpen(true),
    closeSheet: () => setSheetOpen(false),
    markConfirmed: () => setConfirmedState(true),
    reasons,
    setReason: (id, r) => setReasons(prev => ({ ...prev, [id]: r })),
    acknowledged,
    toggleAck: id => setAck(prev => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; }),
    overridesFor: key => screenOverrides(key, result, reasons, by, new Date()),
    note: () => screenNote(result, alerts.filter(a => !a.uncertain).map(a => a.text), reasons),
    reset: () => { setConfirmedState(false); setReasons({}); setAck(new Set()); },
  };
}
