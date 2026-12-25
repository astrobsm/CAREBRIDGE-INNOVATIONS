/**
 * "Not available" / "Request" in the clinical calculators (the critical care
 * tools), owner 25 Dec 2026: every lab value box gets "Not available"; tests in
 * the investigations catalogue also get "Request", but only when the
 * calculator is open for a patient (a request belongs to a patient). The
 * page shows the "Tests requested (N)" panel under the calculator.
 *
 * A calculation is not saved as a record, so the marks are kept for the
 * browser session, per patient and per calculator (sessionStorage), with a
 * session id that becomes the requests' source key
 * ("calc:<calculator>:<session>"), so the panel lists what it already made.
 * Without a patient the marks are kept in memory only.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { MapFieldChips, type StatusMap } from '../../investigations/components/MapFieldChips';

interface CalcRequestState {
  patientId: string | null;
  calculator: string;
  map: StatusMap;
  setMap: (next: StatusMap) => void;
  /** "calc:<calculator>:<session id>". */
  sourceKey: string;
}

const Ctx = createContext<CalcRequestState | null>(null);

interface Stored { sid: string; map: StatusMap }

const storageKey = (patientId: string, calculator: string) => `calc-fs:${patientId}:${calculator}`;

function load(patientId: string | null, calculator: string): Stored {
  if (patientId) {
    try {
      const raw = sessionStorage.getItem(storageKey(patientId, calculator));
      if (raw) {
        const s = JSON.parse(raw) as Partial<Stored>;
        if (typeof s.sid === 'string' && s.map && typeof s.map === 'object') return { sid: s.sid, map: s.map as StatusMap };
      }
    } catch { /* storage unavailable: start afresh */ }
  }
  return { sid: uuidv4(), map: {} };
}

/** The marks for one calculator and one patient (or none). */
export function useCalcRequestState(patientId: string | null, calculator: string): CalcRequestState {
  const [state, setState] = useState<Stored>(() => load(patientId, calculator));
  useEffect(() => { setState(load(patientId, calculator)); }, [patientId, calculator]);
  const setMap = useCallback((map: StatusMap) => {
    setState(prev => {
      const next = { ...prev, map };
      if (patientId) {
        try { sessionStorage.setItem(storageKey(patientId, calculator), JSON.stringify(next)); } catch { /* ignore */ }
      }
      return next;
    });
  }, [patientId, calculator]);
  return useMemo(() => ({ patientId, calculator, map: state.map, setMap, sourceKey: `calc:${calculator}:${state.sid}` }),
    [patientId, calculator, state, setMap]);
}

export const CalcRequestProvider: React.FC<{ value: CalcRequestState; children: React.ReactNode }> = ({ value, children }) =>
  <Ctx.Provider value={value}>{children}</Ctx.Provider>;

export const useCalcRequests = () => useContext(Ctx);

/**
 * Under a calculator's lab value box. Renders nothing outside the calculators
 * page (a calculator embedded elsewhere has no panel to collect requests).
 */
export const CalcFieldChips: React.FC<{
  /** "<field>" — the calculator's id is added ("calc.<calculator>.<field>"). */
  id: string;
  /** Plain label naming the test ("Sodium", "Creatinine"). */
  label: string;
  value: unknown;
  /** Empty the box when "Not available" is chosen. */
  onClear: () => void;
}> = ({ id, label, value, onClear }) => {
  const ctx = useContext(Ctx);
  if (!ctx) return null;
  const hasValue = value !== undefined && value !== null && String(value).trim() !== '';
  return (
    <MapFieldChips map={ctx.map} onMap={ctx.setMap}
      field={{ id: `calc.${ctx.calculator}.${id}`, label, kind: 'number' }}
      hasValue={hasValue} onClearValue={onClear} allowRequest={!!ctx.patientId} />
  );
};
