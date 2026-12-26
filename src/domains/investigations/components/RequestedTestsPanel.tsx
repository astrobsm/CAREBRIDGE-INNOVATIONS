/**
 * "Tests requested (N)" — on the last step of a review or clerking.
 *
 * Lists every test the clinician pressed "Request" for, each with a tick,
 * routine / urgent and an optional note. "Create requests and print" saves the
 * review first (so the requests link to it), creates real investigation
 * requests (reviewRequests.ts) and downloads the existing A4 request PDF for
 * the patient to take to the laboratory or the scan: one request for the whole
 * review, urgent tests marked URGENT beside them. A test still open for
 * this patient is shown as already requested, with its date, and is not
 * requested again. Afterwards the requests made from this review are listed,
 * each with a reprint button. Once the review is signed the panel only
 * reprints: new requests are made before signing.
 *
 * A form that saves once, as completed (the encounter page, a transfusion
 * request), passes `requestOn` with the name of its own save button: the
 * panel then has no button of its own, and hands the ticked lines up
 * (`onLines`) for the form to request when it saves (requestAndPrint).
 */
import React, { useEffect, useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { FlaskConical, Loader2, Printer } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { db } from '../../../database';
import type { InvestigationRequestBundle, Patient, User } from '../../../types';
import { catalogEntry } from '../fieldRequests';
import { collectRequested } from '../fieldStatus';
import { bundlesForSource, createRequestsFromReview, openRequestsFor, type CreateRequestsInput, type CreateRequestsResult, type OpenRequest, type RequestLine } from '../reviewRequests';
import { buildInvestigationRequestPdf, investigationRequestFileName } from '../requestPdf';

export interface SavedSource { encounterId?: string; sourceKey: string }

/** The request PDF for a bundle, downloaded; false when it could not be made. */
export async function printRequestBundle(b: InvestigationRequestBundle, patientId: string, opts: { patient?: Patient; hospitalName?: string } = {}): Promise<boolean> {
  try {
    const p = opts.patient ?? await db.patients.get(patientId);
    if (!p) { toast.error('The patient record is not on this device, so the PDF could not be made'); return false; }
    buildInvestigationRequestPdf(b, p, { hospitalName: opts.hospitalName }).save(investigationRequestFileName(p, b));
    return true;
  } catch (e) {
    console.error(e);
    toast.error('Could not make the request PDF');
    return false;
  }
}

/** Create the requests, download the PDF and say what happened (the panel's button, or a form's own save). */
export async function requestAndPrint(input: CreateRequestsInput, user: User, opts: { patient?: Patient; hospitalName?: string } = {}): Promise<CreateRequestsResult> {
  const res = await createRequestsFromReview(input, user);
  for (const b of res.bundles) await printRequestBundle(b, input.patientId, opts);
  const n = res.bundles.reduce((k, b) => k + b.items.length, 0);
  const u = res.bundles.reduce((k, b) => k + b.items.filter(i => i.priority === 'urgent').length, 0);
  if (n) toast.success(`${n} test${n === 1 ? '' : 's'} requested${u ? ` (${u} urgent)` : ''}; the request PDF is downloading`);
  if (res.skipped.length) toast(`${res.skipped.length} already requested, not requested again`);
  return res;
}

const day = (d: Date) => d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export const RequestedTestsPanel: React.FC<{
  patientId: string;
  /** The patient, for the PDF; read from the record when not given. */
  patient?: Patient;
  /** The answers to collect from (any nesting). */
  answers: unknown;
  /** The review's source key when it has been saved, else null. */
  sourceKey: string | null;
  /** Save the review (or clerking) and return its ids; null when it could not be saved. Not used with requestOn. */
  ensureSaved?: () => Promise<SavedSource | null>;
  /**
   * The form's own save button ("Save Encounter"): no button here; the ticked
   * lines go to onLines and the form requests them when it saves.
   */
  requestOn?: string;
  onLines?: (lines: RequestLine[]) => void;
  /** Printed as the request's clinical notes, e.g. "Requested during: Wound review". */
  context: string;
  diagnosis?: string;
  hospitalId?: string;
  hospitalName?: string;
  disabled?: boolean;
  /** The review or clerking is signed: reprint only, no new requests. */
  signed?: boolean;
  /** The request's source module (limb salvage keeps its own); 'general' when not given. */
  sourceModule?: InvestigationRequestBundle['sourceModule'];
  /** What the form is called in the panel's lines ("review", "assessment", "calculation"). */
  sourceLabel?: string;
}> = ({ patientId, patient, answers, sourceKey, ensureSaved, context, diagnosis, hospitalId, hospitalName, disabled, signed, sourceModule, sourceLabel = 'review', requestOn, onLines }) => {
  const { user } = useAuth();
  const requested = useMemo(() => collectRequested(answers), [answers]);
  const codesKey = requested.map(r => r.code).join(',');
  const [untick, setUntick] = useState<Set<string>>(new Set());
  const [urgent, setUrgent] = useState<Set<string>>(new Set());
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [open, setOpen] = useState<Map<string, OpenRequest>>(new Map());
  const [made, setMade] = useState<InvestigationRequestBundle[]>([]);
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    let live = true;
    void openRequestsFor(patientId, requested.map(r => r.code)).then(m => { if (live) setOpen(m); });
    if (sourceKey) void bundlesForSource(patientId, sourceKey).then(b => { if (live) setMade(b); });
    else setMade([]);
    return () => { live = false; };
  }, [patientId, codesKey, sourceKey, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const pending = requested.filter(r => !open.has(r.code));
  const chosen = pending.filter(r => !untick.has(r.code));
  const lines: RequestLine[] = chosen.map(r => ({ code: r.code, priority: urgent.has(r.code) ? 'urgent' : 'routine', note: notes[r.code], fieldIds: r.fieldIds }));
  const linesKey = JSON.stringify(lines);
  useEffect(() => { if (requestOn) onLines?.(signed ? [] : lines); }, [linesKey, requestOn, signed]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!requested.length && !made.length) return null;

  const print = (b: InvestigationRequestBundle) => printRequestBundle(b, patientId, { patient, hospitalName });

  const create = async () => {
    if (!user || !chosen.length || signed || !ensureSaved) return;
    setBusy(true);
    try {
      const saved = await ensureSaved();
      if (!saved) return;
      await requestAndPrint({
        patientId, hospitalId, encounterId: saved.encounterId, sourceKey: saved.sourceKey,
        diagnosis, context, sourceModule, lines,
      }, user, { patient, hospitalName });
      setRefresh(x => x + 1);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : 'Could not create the requests');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-white rounded-xl border border-teal-200 p-4 space-y-3" data-testid="requested-tests-panel">
      <p className="text-sm font-semibold text-gray-900 flex items-center gap-1.5">
        <FlaskConical className="w-4 h-4 text-teal-700" /> Tests requested ({requested.length})
      </p>
      {requested.length > 0 && (
        <ul className="space-y-2">
          {requested.map(r => {
            const name = catalogEntry(r.code)?.item.name ?? r.code;
            const already = open.get(r.code);
            const done = made.some(b => b.items.some(i => i.code === r.code));
            return (
              <li key={r.code} className="border rounded-lg p-2" data-testid={`rq-line-${r.code}`}>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-sm text-gray-800 min-w-0 flex-1">
                    <input type="checkbox" disabled={!!already || disabled || signed} checked={!already && !signed && !untick.has(r.code)}
                      onChange={() => setUntick(s => { const n = new Set(s); if (n.has(r.code)) n.delete(r.code); else n.add(r.code); return n; })} />
                    <span className="break-words">{name}</span>
                  </label>
                  {already ? (
                    <span className="text-[11px] text-gray-500" data-testid={`rq-already-${r.code}`}>
                      {done ? `Requested from this ${sourceLabel}` : 'Already requested'} on {day(already.at)}
                    </span>
                  ) : signed ? (
                    <span className="text-[11px] text-gray-500">Not requested</span>
                  ) : (
                    <select aria-label={`Urgency for ${name}`} disabled={disabled} value={urgent.has(r.code) ? 'urgent' : 'routine'}
                      onChange={e => setUrgent(s => { const n = new Set(s); if (e.target.value === 'urgent') n.add(r.code); else n.delete(r.code); return n; })}
                      className="border rounded-md px-2 py-1 text-xs bg-white">
                      <option value="routine">Routine</option>
                      <option value="urgent">Urgent</option>
                    </select>
                  )}
                </div>
                {!already && !signed && (
                  <input type="text" aria-label={`Note for ${name}`} placeholder="Note (optional)" disabled={disabled}
                    value={notes[r.code] ?? ''} onChange={e => setNotes(m => ({ ...m, [r.code]: e.target.value }))}
                    className="mt-1.5 w-full border rounded-md px-2 py-1 text-xs" maxLength={200} />
                )}
              </li>
            );
          })}
        </ul>
      )}
      {pending.length > 0 && signed && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5" data-testid="rq-signed">
          Create requests before signing. This one is signed, so it can only reprint the requests it made.
        </p>
      )}
      {pending.length > 0 && !signed && requestOn && (
        <p className="text-xs text-teal-900 bg-teal-50 border border-teal-200 rounded-lg px-2 py-1.5" data-testid="rq-on-save">
          The ticked tests ({chosen.length}) are requested, and the request PDF downloads, when you press &ldquo;{requestOn}&rdquo;.
        </p>
      )}
      {pending.length > 0 && !signed && !requestOn && (
        <button type="button" onClick={() => { void create(); }} disabled={busy || disabled || !chosen.length || !user}
          className="px-4 py-2 bg-teal-700 text-white rounded-lg text-sm flex items-center gap-2 disabled:opacity-50" data-testid="rq-create">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Printer className="w-4 h-4" />} Create requests and print ({chosen.length})
        </button>
      )}
      {made.length > 0 && (
        <div className="space-y-1.5" data-testid="rq-made">
          <p className="text-xs font-medium text-gray-700">Requests made from this {sourceLabel}</p>
          {made.map(b => (
            <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 text-xs bg-teal-50 rounded-lg px-2 py-1.5">
              <span className="text-teal-900">
                {day(new Date(b.requestDate))} · {b.items.filter(i => i.ticked).map(i => (i.priority ?? b.priority) === 'urgent' ? `${i.name} (urgent)` : i.name).join(', ')}
              </span>
              <button type="button" onClick={() => { void print(b); }} className="px-2 py-1 rounded-md border border-teal-300 bg-white text-teal-800 flex items-center gap-1" data-testid="rq-reprint">
                <Printer className="w-3 h-3" /> Reprint
              </button>
            </div>
          ))}
        </div>
      )}
      <p className="text-[11px] text-gray-400">Requests appear on the Investigations page, where results are entered against them.</p>
    </div>
  );
};

export default RequestedTestsPanel;
