import { useState } from 'react';
import { FileSearch, X, FileText } from 'lucide-react';
import { DOCUMENT_KIND_LABEL, type PatientDocument } from '../../patient-record/documents';
import { DocumentThumb, openPdf } from '../../patient-record/components/PatientDocumentPicker';
import { shortDay } from '../../patient-record/summary';
import type { Capped } from '../recordSlides';

/** Scanned investigation reports and lab slips on the patient's record (shared reader), newest first. */
export default function InvestigationReportsSlide({ reports, patientName }: { reports: Capped<PatientDocument>; patientName: string }) {
  const [open, setOpen] = useState<PatientDocument | null>(null);
  if (!reports.items.length) {
    return (
      <div className="max-w-4xl mx-auto flex flex-col items-center justify-center h-full">
        <FileSearch size={80} className="text-gray-600 mb-6" />
        <h2 className="text-3xl font-bold text-gray-400 mb-2">No Scanned Reports</h2>
        <p className="text-gray-500 text-lg">No investigation reports have been scanned or uploaded for {patientName}</p>
      </div>
    );
  }
  const view = (d: PatientDocument) => (d.preview.type === 'pdf' ? openPdf(d.preview.src) : d.preview.type === 'image' ? setOpen(d) : undefined);
  return (
    <div className="max-w-7xl mx-auto space-y-5">
      <div className="bg-gradient-to-r from-indigo-900/40 to-blue-900/40 rounded-xl p-5 border border-indigo-700/30">
        <h2 className="text-2xl font-bold text-white flex items-center gap-3"><FileSearch size={28} className="text-indigo-300" />Investigations &amp; Scans — {patientName}</h2>
        <p className="text-indigo-200/70 mt-1">Reports on the patient's record, wherever they were scanned. Values in a report are not entered as results: read the report.</p>
      </div>
      <ul className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {reports.items.map(d => (
          <li key={d.ref} className="bg-gray-800/60 rounded-xl overflow-hidden border border-gray-700/50">
            <button type="button" onClick={() => view(d)} className="block w-full text-left">
              <DocumentThumb doc={d} className="w-full aspect-[4/3]" />
              <div className="p-3 space-y-0.5">
                <p className="text-sm text-gray-100 font-medium line-clamp-2">{d.title}</p>
                <p className="text-xs text-gray-400">{DOCUMENT_KIND_LABEL[d.kind]} · {shortDay(d.at)}</p>
                <p className="text-xs text-indigo-300/80">{d.module}{d.linkedToSurgery ? ' · with the planned operation' : ''}</p>
              </div>
            </button>
          </li>
        ))}
      </ul>
      {reports.more > 0 && <p className="text-gray-400">+{reports.more} more on the patient's record</p>}
      {open && open.preview.type === 'image' && (
        <div className="fixed inset-0 z-[60] bg-black/95 flex flex-col items-center justify-center" onClick={() => setOpen(null)}>
          <button onClick={() => setOpen(null)} className="absolute top-4 right-4 p-2 bg-gray-800 rounded-full" title="Close"><X size={24} /></button>
          <img src={open.preview.src} alt={open.title} className="max-w-[92vw] max-h-[82vh] object-contain rounded-lg" onClick={e => e.stopPropagation()} />
          <p className="mt-3 text-white flex items-center gap-2"><FileText size={16} />{open.title} · {open.module} · {shortDay(open.at)}</p>
        </div>
      )}
    </div>
  );
}
