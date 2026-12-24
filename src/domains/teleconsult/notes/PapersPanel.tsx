/**
 * Prescriptions and test requests for the patient's page (20270125100000).
 * After signing, the clinician who held the call sees the papers written in
 * this consultation (found on this device by the call's encounter id), picks
 * which to release, and can take one off the page again. Each release is a
 * frozen copy on the server; the history keeps every version.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileCheck2, RotateCcw, Send, XCircle } from 'lucide-react';
import { db } from '../../../database';
import { explainTeleconsultError, getPaperHistory, papersRefusal, releasePapers, withdrawPaper, type PaperRelease } from '../teleconsultService';
import type { TeleconsultBooking } from '../types';
import { lagosTime } from '../timezone';
import { PAPER_KIND_LABEL, PAPERS_PATIENT_NOTE, paperText, type ReleasePaper } from '../content/papers';
import { latestByKey, paperState, prescriptionPapers, testRequestPapers, type PaperState, type PrescriptionPaperSource, type TestRequestSource } from './papers';
import PaperHistory from './PaperHistory';

const btn = 'min-h-[44px] px-3 rounded-lg border border-gray-300 bg-white text-sm font-medium disabled:opacity-50 inline-flex items-center gap-1.5';
const btnTeal = 'min-h-[44px] px-4 rounded-lg bg-teal-700 text-white text-sm font-semibold disabled:opacity-50 inline-flex items-center gap-1.5';

const STATE_TEXT: Record<PaperState, string> = {
  new: 'Not on the patient\'s page yet',
  released: 'On the patient\'s page',
  changed: 'Changed since it was released',
  withdrawn: 'Taken off the patient\'s page',
};

export default function PapersPanel({ booking, encounterId }: { booking: TeleconsultBooking; encounterId: string }) {
  const [candidates, setCandidates] = useState<ReleasePaper[] | null>(null);
  const [current, setCurrent] = useState<PaperRelease[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [done, setDone] = useState('');
  const [stamp, setStamp] = useState<string | null>(null);

  const now = useMemo(() => latestByKey(current), [current]);

  const load = useCallback(async () => {
    setMessage('');
    let found: ReleasePaper[] = [];
    if (booking.patient_id) {
      try {
        const [rx, tests] = await Promise.all([
          db.prescriptions.where('patientId').equals(booking.patient_id).toArray(),
          db.investigationRequestBundles.where('patientId').equals(booking.patient_id).toArray(),
        ]);
        found = [
          ...prescriptionPapers(rx as unknown as PrescriptionPaperSource[], booking.patient_id, encounterId),
          ...testRequestPapers(tests as unknown as TestRequestSource[], booking.patient_id, encounterId),
        ];
      } catch { found = []; }
    }
    setCandidates(found);
    try {
      const versions = await getPaperHistory(booking.id);
      setCurrent(versions);
      const latest = latestByKey(versions);
      setPicked(new Set(found.filter(p => paperState(p, latest) !== 'released').map(p => p.key)));
    } catch (e) {
      setPicked(new Set(found.map(p => p.key)));
      setMessage(explainTeleconsultError(e).message);
    }
  }, [booking.id, booking.patient_id, encounterId]);
  useEffect(() => { void load(); }, [load]);

  const toggle = (key: string) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    return next;
  });

  const take = (r: Awaited<ReturnType<typeof releasePapers>>, ok: string) => {
    if (!r.ok) { setMessage(papersRefusal(r)); return; }
    // The server answers with the papers as they stand now (latest of each).
    setCurrent(prev => {
      const keep = prev.filter(v => !r.papers.some(p => p.key === v.key && p.version === v.version));
      return [...keep, ...r.papers];
    });
    setDone(ok);
    setStamp(new Date().toISOString());
  };

  const release = async () => {
    const chosen = (candidates ?? []).filter(p => picked.has(p.key));
    if (!chosen.length) { setMessage('Tick at least one paper to release.'); return; }
    setBusy(true); setMessage(''); setDone('');
    try {
      const r = await releasePapers(booking.id, chosen);
      take(r, r.ok ? (r.released ? `Released ${r.released === 1 ? '1 paper' : `${r.released} papers`} at ${lagosTime(new Date().toISOString())}. The patient sees them when they open their booking link.` : 'Those papers are already on the patient\'s page, unchanged.') : '');
      if (r.ok) setPicked(new Set());
    } catch (e) {
      setMessage(explainTeleconsultError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const withdraw = async (key: string) => {
    setBusy(true); setMessage(''); setDone('');
    try {
      take(await withdrawPaper(booking.id, key), 'Taken off the patient\'s page. The history keeps it.');
    } catch (e) {
      setMessage(explainTeleconsultError(e).message);
    } finally {
      setBusy(false);
    }
  };

  const onPage = [...now.values()].filter(v => !v.withdrawn && v.content);

  return (
    <div className="rounded-lg border border-teal-200 bg-teal-50 p-2.5 space-y-2" data-testid="tc-papers">
      <p className="text-sm font-medium">Prescriptions and test requests for the patient's page</p>
      <p className="text-xs text-gray-700">
        Papers written in this consultation on this device (prescriptions from <strong>Prescribe (opens a new tab)</strong>, test forms from <strong>Request tests (opens a new tab)</strong>).
        Nothing reaches the patient until you release it. The patient is told: "{PAPERS_PATIENT_NOTE}"
      </p>
      {message && <p className="rounded-lg border border-red-300 bg-red-50 p-2 text-sm text-red-900" role="alert" data-testid="tc-papers-error">{message}</p>}
      {done && <p className="text-sm text-emerald-800" role="status" data-testid="tc-papers-done">{done}</p>}
      {candidates === null && <p className="text-sm text-gray-600" role="status">Looking for papers…</p>}
      {candidates && candidates.length === 0 && (
        <p className="text-sm text-gray-700" data-testid="tc-papers-none">
          No prescription or test request for this consultation was found on this device{booking.patient_id ? '' : ' (this booking is not matched to a patient record)'}.
          If you wrote one on another device, wait for it to sync, then press <strong>Look again</strong>.
        </p>
      )}
      {candidates && candidates.length > 0 && (
        <fieldset className="space-y-2">
          <legend className="sr-only">Papers to release</legend>
          {candidates.map(p => {
            const st = paperState(p, now);
            return (
              <label key={p.key} className="flex items-start gap-2 rounded-lg border border-gray-200 bg-white p-2 text-sm" data-testid="tc-paper-candidate">
                <input type="checkbox" className="mt-1 h-5 w-5" checked={picked.has(p.key)} onChange={() => toggle(p.key)} disabled={busy} data-testid="tc-paper-pick" />
                <span className="min-w-0">
                  <span className="block font-medium">{PAPER_KIND_LABEL[p.kind]}{p.content.date ? `, ${p.content.date}` : ''} <span className="font-normal text-gray-600">({STATE_TEXT[st]})</span></span>
                  <span className="block whitespace-pre-wrap break-words text-gray-800">{paperText(p.content).split('\n').slice(1).join('\n')}</span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}
      <div className="flex flex-wrap gap-2">
        {candidates && candidates.length > 0 && (
          <button type="button" className={btnTeal} onClick={() => void release()} disabled={busy || picked.size === 0} data-testid="tc-papers-release">
            <Send size={18} aria-hidden="true" /> Release to the patient
          </button>
        )}
        <button type="button" className={btn} onClick={() => void load()} disabled={busy} data-testid="tc-papers-reload">
          <RotateCcw size={16} aria-hidden="true" /> Look again
        </button>
      </div>
      {onPage.length > 0 && (
        <div className="space-y-1" data-testid="tc-papers-onpage">
          <p className="flex items-center gap-1.5 text-sm font-medium"><FileCheck2 size={16} aria-hidden="true" /> On the patient's page now</p>
          <ul className="space-y-1">
            {onPage.map(v => (
              <li key={v.key} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white p-2 text-sm" data-testid="tc-paper-onpage">
                <span>{PAPER_KIND_LABEL[v.kind]}, version {v.version}: {v.content?.items.map(i => i.name).join(', ')}</span>
                <button type="button" className={btn} onClick={() => void withdraw(v.key)} disabled={busy} data-testid="tc-paper-withdraw">
                  <XCircle size={16} aria-hidden="true" /> Take off the patient's page
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {current.length > 0 && <PaperHistory bookingId={booking.id} refreshKey={stamp} />}
    </div>
  );
}
