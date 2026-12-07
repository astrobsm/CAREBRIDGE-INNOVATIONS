/**
 * Choose documents and pictures already on the patient's record (scanned
 * reports, lab slips, clinical / wound photos, encounter photos) instead of
 * uploading them again. Searchable, filterable by type and date, with
 * previews that work on any device (a scanned document whose page images are
 * on another device shows its synced PDF). A sheet on phones, a dialog on
 * wider screens.
 *
 * Read-only: picking hands the documents to `onPick`; the caller decides what
 * linking them means.
 */
import { useMemo, useState } from 'react';
import { Check, FileText, Image as ImageIcon, Search, X, Eye, Link2 } from 'lucide-react';
import { Sheet } from '../../../components/motion';
import {
  DOCUMENT_GROUP_LABEL, DOCUMENT_GROUP_OF, DOCUMENT_KIND_LABEL, filterPatientDocuments, selectedDocuments, toggleSelection,
  type DocumentGroup, type PatientDocument, type PatientDocumentKind,
} from '../documents';
import { usePatientDocuments } from '../documentsService';
import { shortDay } from '../summary';

export interface PatientDocumentPickerProps {
  patientId: string;
  onPick: (docs: PatientDocument[]) => void;
  onClose: () => void;
  /** Only these kinds are offered (default: everything). */
  kinds?: PatientDocumentKind[];
  /** Pick several at once (default true). */
  multiple?: boolean;
  /** Mark items already linked to this surgery. */
  surgeryId?: string | null;
  title?: string;
  /** Text on the confirm button. */
  pickLabel?: string;
}

const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500';

/** Open a data-URL PDF in a new tab (a blob URL: phones will not open a long data: URL). */
export function openPdf(dataUrl: string) {
  try {
    const b64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch {
    window.open(dataUrl, '_blank', 'noopener');
  }
}

export function DocumentThumb({ doc, className = '' }: { doc: Pick<PatientDocument, 'preview' | 'title'>; className?: string }) {
  if (doc.preview.type === 'image') {
    return <img src={doc.preview.thumb} alt={doc.title} loading="lazy" className={`object-cover ${className}`} />;
  }
  return (
    <div className={`flex flex-col items-center justify-center bg-gray-100 text-gray-500 ${className}`}>
      <FileText className="w-8 h-8" aria-hidden="true" />
      <span className="text-[10px] font-semibold mt-1">{doc.preview.type === 'pdf' ? 'PDF' : 'No preview'}</span>
    </div>
  );
}

export default function PatientDocumentPicker({
  patientId, onPick, onClose, kinds, multiple = true, surgeryId, title = "Choose from the patient's documents", pickLabel = 'Attach',
}: PatientDocumentPickerProps) {
  const all = usePatientDocuments(patientId, { kinds, surgeryId });
  const [group, setGroup] = useState<DocumentGroup | ''>('');
  const [text, setText] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [viewing, setViewing] = useState<PatientDocument | null>(null);

  const groups = useMemo(() => {
    const offered = kinds?.length ? new Set(kinds.map(k => DOCUMENT_GROUP_OF[k])) : null;
    return (Object.keys(DOCUMENT_GROUP_LABEL) as DocumentGroup[]).filter(g => !offered || offered.has(g));
  }, [kinds]);
  const items = useMemo(() => filterPatientDocuments(all ?? [], { group, text, from, to }), [all, group, text, from, to]);
  const picked = selectedDocuments(all ?? [], selected);

  return (
    <Sheet onClose={onClose} label={title} size="3xl" scroll="content" className="h-[92vh] max-h-[92vh] sm:h-[85vh] sm:max-h-[85vh]" zClassName="z-[70]">
      {close => (
        <div className="flex flex-col h-full min-h-0" data-testid="patient-document-picker">
          <div className="p-3 sm:p-4 border-b space-y-2 shrink-0">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-gray-900">{title}</h3>
              <button type="button" onClick={close} aria-label="Close" className="p-2 -m-1 rounded-full hover:bg-gray-100"><X className="w-5 h-5" /></button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" aria-hidden="true" />
              <input value={text} onChange={e => setText(e.target.value)} placeholder="Search title, module or report text" aria-label="Search documents" className={`${field} pl-8`} />
            </div>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Type">
              {(['', ...groups] as Array<DocumentGroup | ''>).map(g => (
                <button key={g || 'all'} type="button" onClick={() => setGroup(g)} aria-pressed={group === g}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border ${group === g ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-gray-700 border-gray-300'}`}>
                  {g ? DOCUMENT_GROUP_LABEL[g] : 'All'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-gray-600">From<input type="date" value={from} onChange={e => setFrom(e.target.value)} className={field} /></label>
              <label className="text-xs text-gray-600">To<input type="date" value={to} onChange={e => setTo(e.target.value)} className={field} /></label>
            </div>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-4">
            {all === undefined ? (
              <p className="text-sm text-gray-500">Loading the patient's documents…</p>
            ) : !items.length ? (
              <p className="text-sm text-gray-500">{all.length ? 'Nothing matches the search.' : 'No documents or photos on this patient\'s record yet.'}</p>
            ) : (
              <ul className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 sm:gap-3">
                {items.map(d => {
                  const on = selected.includes(d.ref);
                  return (
                    <li key={d.ref} className={`relative rounded-lg border overflow-hidden bg-white ${on ? 'border-blue-600 ring-2 ring-blue-500' : 'border-gray-200'}`}>
                      <button type="button" onClick={() => setSelected(s => toggleSelection(s, d.ref, multiple))} aria-pressed={on}
                        className="block w-full text-left" data-testid="doc-item">
                        <DocumentThumb doc={d} className="w-full aspect-[4/3]" />
                        <div className="p-2 space-y-0.5">
                          <p className="text-xs font-medium text-gray-900 line-clamp-2 break-words">{d.title}</p>
                          <p className="text-[11px] text-gray-500">{DOCUMENT_KIND_LABEL[d.kind]} · {shortDay(d.at)}</p>
                          <p className="text-[11px] text-gray-500 truncate">{d.module}</p>
                          {d.linkedToSurgery && (
                            <p className="text-[11px] text-green-700 flex items-center gap-1"><Link2 className="w-3 h-3" aria-hidden="true" />Already with this operation</p>
                          )}
                        </div>
                      </button>
                      {on && <span className="absolute top-1.5 left-1.5 rounded-full bg-blue-600 text-white p-0.5"><Check className="w-3.5 h-3.5" aria-hidden="true" /></span>}
                      {d.preview.type !== 'none' && (
                        <button type="button" onClick={() => setViewing(d)} aria-label={`Preview ${d.title}`}
                          className="absolute top-1.5 right-1.5 rounded-full bg-white/90 border shadow p-1.5"><Eye className="w-3.5 h-3.5" /></button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="p-3 sm:p-4 border-t flex items-center justify-between gap-2 shrink-0 bg-white">
            <span className="text-xs text-gray-600">{picked.length ? `${picked.length} selected` : multiple ? 'Tap to select one or more' : 'Tap to select one'}</span>
            <div className="flex gap-2">
              <button type="button" onClick={close} className="px-4 py-2 rounded-lg border text-sm">Cancel</button>
              <button type="button" disabled={!picked.length} onClick={() => { onPick(picked); close(); }}
                className="px-4 py-2 rounded-lg bg-blue-600 text-white text-sm font-medium disabled:opacity-40">{pickLabel}{picked.length > 1 ? ` ${picked.length}` : ''}</button>
            </div>
          </div>

          {viewing && (
            <div className="fixed inset-0 z-[80] bg-black/90 flex flex-col" role="dialog" aria-label={`Preview ${viewing.title}`}>
              <div className="flex items-center justify-between gap-2 p-3 text-white">
                <p className="text-sm font-medium truncate flex items-center gap-2">
                  {viewing.preview.type === 'image' ? <ImageIcon className="w-4 h-4 shrink-0" /> : <FileText className="w-4 h-4 shrink-0" />}{viewing.title}
                </p>
                <button type="button" onClick={() => setViewing(null)} aria-label="Close preview" className="p-2 rounded-full bg-white/10"><X className="w-5 h-5" /></button>
              </div>
              <div className="flex-1 min-h-0 flex items-center justify-center p-2">
                {viewing.preview.type === 'image' ? (
                  <img src={viewing.preview.src} alt={viewing.title} className="max-w-full max-h-full object-contain" />
                ) : viewing.preview.type === 'pdf' ? (
                  <div className="w-full h-full flex flex-col gap-2">
                    <iframe title={viewing.title} src={viewing.preview.src} className="flex-1 w-full bg-white rounded" />
                    <button type="button" onClick={() => openPdf((viewing.preview as { src: string }).src)} className="self-center px-4 py-2 rounded-lg bg-white text-sm font-medium">Open the PDF</button>
                  </div>
                ) : null}
              </div>
            </div>
          )}
        </div>
      )}
    </Sheet>
  );
}
