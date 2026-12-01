/**
 * Export one request as one laboratory request form: choose the laboratory
 * (AstroHEALTH Laboratory Services in-house, or an outside laboratory by
 * name; the last few outside laboratories are remembered on this device),
 * then Download PDF, Print or Share.
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { FileDown, Printer, Share2 } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import { IN_HOUSE_LAB, priorityBanner, rememberLab } from '../labRequestForm';
import type { LabRequestFormDraft } from '../labRequestFormSource';
// Static, not lazy: Print opens a new tab, which browsers allow only straight from the tap.
import { downloadLabRequestPdf, printLabRequestPdf, shareLabRequestPdf } from '../labRequestFormPdf';

const RECENT_KEY = 'astrohealth.lab-request.recent-labs';
const CHOICE_KEY = 'astrohealth.lab-request.last-lab';

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}

function saveChoice(lab: string) {
  try {
    localStorage.setItem(CHOICE_KEY, lab);
    if (lab !== IN_HOUSE_LAB) localStorage.setItem(RECENT_KEY, JSON.stringify(rememberLab(loadRecent(), lab)));
  } catch { /* storage full or blocked: nothing to remember */ }
}

function lastChoice(): string {
  try { return localStorage.getItem(CHOICE_KEY) || IN_HOUSE_LAB; } catch { return IN_HOUSE_LAB; }
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** The request to print; null while it is being gathered. */
  draft: LabRequestFormDraft | null;
}

export default function LabRequestFormSheet({ open, onClose, draft }: Props) {
  const [mode, setMode] = useState<'inhouse' | 'outside'>('inhouse');
  const [outsideName, setOutsideName] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  // Start from the laboratory used last time.
  useEffect(() => {
    if (!open) return;
    const last = lastChoice();
    setRecent(loadRecent());
    if (last === IN_HOUSE_LAB) { setMode('inhouse'); setOutsideName(''); } else { setMode('outside'); setOutsideName(last); }
  }, [open]);

  const laboratory = mode === 'inhouse' ? IN_HOUSE_LAB : outsideName.trim();
  const ready = !!draft && draft.tests.length > 0 && !!laboratory;

  const go = async (action: 'download' | 'print' | 'share') => {
    if (!draft || !laboratory) return;
    setBusy(true);
    try {
      const input = { ...draft, laboratory };
      if (action === 'share') await shareLabRequestPdf(input);
      else if (action === 'print') { if (printLabRequestPdf(input) === 'downloaded') toast('Pop-up blocked: the form was downloaded instead'); }
      else downloadLabRequestPdf(input);
      saveChoice(laboratory);
      setRecent(loadRecent());
    } catch (e) {
      console.error('[lab request form] export failed:', e);
      toast.error(e instanceof Error ? e.message : 'Could not make the lab request form');
    } finally { setBusy(false); }
  };

  const banner = draft ? priorityBanner(draft.priority) : null;

  return (
    <Sheet open={open} onClose={onClose} label="Lab request form" size="lg" scroll="content">
      {() => (
        <div className="flex flex-col min-h-0 h-full">
          <div className="px-4 sm:px-6 pt-4 pb-2 border-b border-gray-100">
            <h2 className="text-lg font-bold text-gray-900">Lab request form</h2>
            <p className="text-xs text-gray-600">All the tests of this request on one form, for the laboratory you choose.</p>
          </div>
          <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-3 space-y-4">
            {!draft ? <p className="text-sm text-gray-500">Preparing the request…</p> : (
              <div className="rounded-lg border border-gray-200 p-3 text-sm">
                <p className="font-semibold text-gray-900">{draft.patient.name}
                  {draft.patient.hospitalNumber && <span className="font-normal text-gray-500"> · {draft.patient.hospitalNumber}</span>}
                </p>
                {banner && <p className={`mt-1 inline-block rounded px-2 py-0.5 text-xs font-bold text-white ${draft.priority === 'stat' ? 'bg-red-700' : 'bg-orange-600'}`}>{banner}</p>}
                <p className="mt-1 text-gray-700">{draft.tests.length} test{draft.tests.length === 1 ? '' : 's'}: {draft.tests.map(t => t.name).join(', ')}</p>
              </div>
            )}
            <fieldset>
              <legend className="text-sm font-semibold text-gray-900 mb-2">Send to</legend>
              <label className="flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2.5 cursor-pointer">
                <input type="radio" name="lab-choice" checked={mode === 'inhouse'} onChange={() => setMode('inhouse')} className="h-4 w-4" />
                <span className="text-sm text-gray-900">{IN_HOUSE_LAB} <span className="text-xs text-gray-500">(in-house)</span></span>
              </label>
              <label className="mt-2 flex items-start gap-3 rounded-lg border border-gray-200 px-3 py-2.5 cursor-pointer">
                <input type="radio" name="lab-choice" checked={mode === 'outside'} onChange={() => setMode('outside')} className="mt-1 h-4 w-4" />
                <span className="flex-1 min-w-0">
                  <span className="text-sm text-gray-900">Another laboratory</span>
                  <input
                    type="text"
                    value={outsideName}
                    onChange={(e) => { setOutsideName(e.target.value); setMode('outside'); }}
                    onFocus={() => setMode('outside')}
                    list="lab-request-recent-labs"
                    placeholder="Laboratory name"
                    className="input mt-1 w-full"
                  />
                  <datalist id="lab-request-recent-labs">
                    {recent.map(l => <option key={l} value={l} />)}
                  </datalist>
                  {recent.length > 0 && (
                    <span className="mt-2 flex flex-wrap gap-1">
                      {recent.map(l => (
                        <button key={l} type="button" onClick={() => { setOutsideName(l); setMode('outside'); }}
                          className="rounded-full bg-gray-100 px-2 py-0.5 text-xs text-gray-700 hover:bg-gray-200">{l}</button>
                      ))}
                    </span>
                  )}
                </span>
              </label>
            </fieldset>
          </div>
          <div className="px-4 sm:px-6 py-3 border-t border-gray-100 flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost">Close</button>
            <button type="button" onClick={() => void go('download')} disabled={busy || !ready} className="btn btn-secondary"><FileDown size={16} /> Download PDF</button>
            <button type="button" onClick={() => void go('print')} disabled={busy || !ready} className="btn btn-secondary"><Printer size={16} /> Print</button>
            <button type="button" onClick={() => void go('share')} disabled={busy || !ready} className="btn btn-primary"><Share2 size={16} /> Share</button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
