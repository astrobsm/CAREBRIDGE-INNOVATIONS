/**
 * The prescriptions and test requests the doctor released to the patient's
 * private page (20270125100000). Each paper prints on its own (the phone's
 * print dialog can save it as a PDF), with the patient's name, the doctor and
 * the consultation reference, so a pharmacy or laboratory can read it.
 * No PDF library: the patient's pages stay small.
 */

import { FileText, Printer } from 'lucide-react';
import { PAPER_KIND_LABEL, PAPERS_HEADING, PAPERS_PATIENT_NOTE, PRESCRIPTION_PATIENT_NOTE } from '../content/papers';
import type { PapersResult } from './api';
import { lagosLongDate, lagosTime } from '../timezone';

const btnPlain = 'min-h-[48px] px-4 rounded-xl border border-gray-300 bg-white text-gray-900 font-medium disabled:opacity-50';

/** Only the chosen paper is shown on paper; the class and mark are removed after printing. */
export const PAPER_PRINT_CSS = '@media print { body.tc-printing-paper * { visibility: hidden; } '
  + 'body.tc-printing-paper [data-print-target], body.tc-printing-paper [data-print-target] * { visibility: visible; } '
  + 'body.tc-printing-paper [data-print-target] { position: absolute; left: 0; top: 0; width: 100%; border: 0; background: #fff; } }';

export function printPaper(el: HTMLElement | null) {
  if (!el) return;
  const body = document.body;
  el.setAttribute('data-print-target', '');
  body.classList.add('tc-printing-paper');
  const done = () => {
    body.classList.remove('tc-printing-paper');
    el.removeAttribute('data-print-target');
    window.removeEventListener('afterprint', done);
  };
  window.addEventListener('afterprint', done);
  window.print();
}

type Papers = Extract<PapersResult, { ok: true }>;

export default function PatientPapers({ data, fallbackReference }: { data: Papers; fallbackReference: string }) {
  if (!data.papers.length) return null;
  const doctor = [data.clinician_name, data.clinician_title].filter(Boolean).join(', ');
  return (
    <section className="rounded-xl border border-teal-300 bg-teal-50 p-3 space-y-3" data-testid="tc-patient-papers">
      <style>{PAPER_PRINT_CSS}</style>
      <h2 className="flex items-center gap-2 text-base font-semibold"><FileText size={18} aria-hidden="true" /> {PAPERS_HEADING}</h2>
      <p className="text-xs text-gray-700" data-testid="tc-patient-papers-note">{PAPERS_PATIENT_NOTE}</p>
      {data.papers.map(p => (
        <article key={p.key} className="rounded-lg border border-gray-200 bg-white p-3 space-y-2 text-sm" data-testid="tc-patient-paper" aria-labelledby={`paper-${p.key}`}>
          <h3 id={`paper-${p.key}`} className="font-semibold">{PAPER_KIND_LABEL[p.kind]}{p.content.date ? `, ${p.content.date}` : ''}</h3>
          <p className="text-xs text-gray-700">
            For {data.patient_name}{data.date_of_birth ? ` (born ${lagosLongDate(`${data.date_of_birth}T12:00:00Z`)})` : ''}.
            {' '}From {doctor}{data.mdcn_number ? `, MDCN registration ${data.mdcn_number}` : ''}.
            {' '}Video consultation {data.reference || fallbackReference}. Released {lagosLongDate(p.released_at)} at {lagosTime(p.released_at)}.
          </p>
          <ul className="space-y-1.5">
            {p.content.items.map((it, i) => (
              <li key={i} data-testid="tc-patient-paper-item">
                <span className="font-medium">{it.name}</span>
                {it.detail && <span className="block text-gray-800">{it.detail}</span>}
                {it.plain && <span className="block text-gray-600">{it.plain}</span>}
              </li>
            ))}
          </ul>
          {p.content.note && <p className="whitespace-pre-wrap break-words text-gray-800">{p.content.note}</p>}
          {p.kind === 'prescription' && <p className="text-xs text-gray-700">{PRESCRIPTION_PATIENT_NOTE}</p>}
          {p.sha256 && <p className="text-xs text-gray-500">Check code {p.sha256.slice(0, 12)}</p>}
          <button type="button" className={`${btnPlain} print:hidden`}
            onClick={e => printPaper((e.currentTarget as HTMLElement).closest('article'))} data-testid="tc-patient-paper-print">
            <Printer size={16} className="inline mr-1" aria-hidden="true" />Print or save as PDF
          </button>
        </article>
      ))}
      <p className="text-xs text-gray-700">If the doctor corrects a paper, the new version replaces it here.</p>
    </section>
  );
}
