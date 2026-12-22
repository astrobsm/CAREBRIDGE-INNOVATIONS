/**
 * "Upload scan report": an ultrasound, Doppler, X-ray, CT, MRI, echo or ECG
 * report onto the patient's record.
 *
 *   1. The study: a requested one still waiting for its report (it is then
 *      completed), any study in the request catalogue, or a typed name.
 *   2. The pages: photographed one after another, or photos / PDFs chosen
 *      from the phone (each PDF page becomes a page).
 *   3. The report: typed, or "Read the report" (Claude transcribes the
 *      findings and the conclusion, without names or identifiers) and then
 *      checked and corrected by the clinician.
 *
 * Saved into the existing `investigations` store (results Findings /
 * Impression / Reported by) with the pages as the patient's document photos
 * linked to it. Nothing Claude reads is saved until the clinician saves.
 */
import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, FolderOpen, Sparkles, Trash2 } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet } from '../../../components/motion';
import { aiFailureReason } from '../../../services/aiProxy';
import type { Investigation, Patient } from '../../../types';
import { capturePhoto, photoRows, type CapturedPhoto } from '../../photos/photoService';
import { filesToSlips } from '../slipFiles';
import { readImagingReport, saveResults } from '../resultsService';
import { awaitingReport, reportCategory, reportResults, reportStudies } from '../imagingReport';

export const MAX_REPORT_PAGES = 9;
const OTHER = '__other__';
const today = () => new Date().toISOString().slice(0, 10);
const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

interface Props {
  patient: Patient;
  investigations: Investigation[];
  admissionId?: string;
  onClose: () => void;
}

export function ImagingReportSheet({ patient, investigations, admissionId, onClose }: Props) {
  const { user } = useAuth();
  const studies = useMemo(() => reportStudies(), []);
  const sections = useMemo(() => [...new Set(studies.map(s => s.sectionTitle))], [studies]);
  const waiting = useMemo(() => awaitingReport(investigations.filter(i => i.patientId === patient.id)), [investigations, patient.id]);

  // The study: "req:<investigation id>", a catalogue code, or OTHER.
  const [study, setStudy] = useState('');
  const [otherName, setOtherName] = useState('');
  const [date, setDate] = useState(today());
  const [pages, setPages] = useState<CapturedPhoto[]>([]);
  const [adding, setAdding] = useState(false);
  const [findings, setFindings] = useState('');
  const [impression, setImpression] = useState('');
  const [reportedBy, setReportedBy] = useState('');
  const [reading, setReading] = useState(false);
  const [readNote, setReadNote] = useState<string | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [read, setRead] = useState(false);
  const [saving, setSaving] = useState(false);

  const requested = study.startsWith('req:') ? waiting.find(w => `req:${w.id}` === study) : undefined;
  const picked = studies.find(s => s.code === study);
  const studyName = requested ? (requested.name || requested.typeName || 'Requested study') : picked ? picked.name : study === OTHER ? otherName.trim() : '';
  const category = requested ? requested.category : reportCategory(picked?.section);

  const takePhoto = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (pages.length >= MAX_REPORT_PAGES) { toast.error(`Up to ${MAX_REPORT_PAGES} pages`); return; }
    try { const c = await capturePhoto(f); setPages(ps => [...ps, c]); }
    catch (e) { toast.error(messageOf(e, 'The photo could not be read')); }
  };
  const choosePages = async (files: FileList | null) => {
    const list = files ? Array.from(files) : [];
    if (!list.length) return;
    if (pages.length >= MAX_REPORT_PAGES) { toast.error(`Up to ${MAX_REPORT_PAGES} pages`); return; }
    setAdding(true);
    try {
      const out = await filesToSlips(list, MAX_REPORT_PAGES - pages.length);
      if (out.slips.length) setPages(ps => [...ps, ...out.slips]);
      if (out.skipped.length) toast.error(`Not added: ${out.skipped.join('; ')}`);
      if (out.truncated) toast(`Only the first ${MAX_REPORT_PAGES} pages are kept`);
    } finally { setAdding(false); }
  };

  const readReport = async () => {
    if (!pages.length) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setReadError('No network: type the findings and the conclusion. The pages are still saved with the report.');
      return;
    }
    setReading(true); setReadError(null); setReadNote(null);
    try {
      const r = await readImagingReport(pages.map(p => p.dataUrl));
      if (!r.findings && !r.impression) {
        setReadError(r.unreadable.length ? `Nothing could be read: ${r.unreadable.join('; ')}. Type the report instead.` : 'Nothing could be read from these pages. Type the report instead.');
        return;
      }
      setFindings(r.findings);
      setImpression(r.impression);
      if (r.date) setDate(r.date.slice(0, 10));
      if (!studyName && r.study) { setStudy(OTHER); setOtherName(r.study); }
      setRead(true);
      setReadNote(r.unreadable.length ? `Could not read: ${r.unreadable.join('; ')}` : null);
    } catch (e) {
      setReadError(`${aiFailureReason(e)} Type the findings and the conclusion instead.`);
    } finally { setReading(false); }
  };

  const problem = !studyName ? 'Choose the study (or type its name)'
    : !findings.trim() && !impression.trim() && !pages.length ? 'Add the report pages, or type the findings'
      : !date ? 'Enter the date of the study' : null;

  const save = async () => {
    if (!user || problem) { if (problem) toast.error(problem); return; }
    setSaving(true);
    try {
      const at = new Date(`${date}T12:00:00`);
      const results = reportResults({ findings, impression, reportedBy }, at);
      const rows = photoRows(pages, {
        patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId || user.hospitalId || undefined,
        takenAt: at.toISOString(), kind: 'document', consentForPhotography: false,
        caption: `${studyName} report`,
      }, user).map((r, i, all) => ({ ...r, caption: all.length > 1 ? `${studyName} report, page ${i + 1} of ${all.length}` : r.caption }));
      await saveResults({
        patient, testName: studyName, catalogCode: picked?.code,
        // A report with only its pages: the record still shows it, with "see the attached pages".
        results: results.length ? results : [{ parameter: 'Report', parameterName: 'Report', value: 'See the attached pages', resultDate: at, recordedAt: at }],
        at, mode: read ? 'scan' : 'typed', investigationId: requested?.id, slips: rows, admissionId,
        report: { category, impression },
      }, user);
      toast.success(`${studyName} report saved`);
      onClose();
    } catch (e) {
      toast.error(messageOf(e, 'The report could not be saved'));
    } finally { setSaving(false); }
  };

  return (
    <Sheet open onClose={onClose} label="Upload scan report" size="2xl" scroll="content" closeOnBackdrop={false}>
      {() => (
        <div className="p-4 sm:p-6 space-y-4" data-testid="imaging-report-sheet">
          <div>
            <h2 className="text-lg font-bold text-gray-900">Upload scan report</h2>
            <p className="text-sm text-gray-600">Ultrasound, Doppler, X-ray, CT, MRI, echo or ECG: photograph the report or choose the photos / PDF.</p>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
            <label className="block">
              <span className="label">Study *</span>
              <select className="input" value={study} onChange={e => setStudy(e.target.value)} data-testid="ir-report-study">
                <option value="">Choose the study…</option>
                {waiting.length > 0 && (
                  <optgroup label="Requested, waiting for the report">
                    {waiting.map(w => <option key={w.id} value={`req:${w.id}`}>{w.name || w.typeName} (requested {new Date(w.requestedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})</option>)}
                  </optgroup>
                )}
                {sections.map(sec => (
                  <optgroup key={sec} label={sec}>
                    {studies.filter(s => s.sectionTitle === sec).map(s => <option key={s.code} value={s.code}>{s.name}</option>)}
                  </optgroup>
                ))}
                <option value={OTHER}>Other (type the name)</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Date of the study *</span>
              <input type="date" className="input" value={date} max={today()} onChange={e => setDate(e.target.value)} data-testid="ir-report-date" />
            </label>
          </div>
          {study === OTHER && (
            <input className="input" value={otherName} onChange={e => setOtherName(e.target.value)} placeholder="e.g. Ultrasound of the neck swelling" data-testid="ir-report-other" aria-label="Study name" />
          )}

          <div className="space-y-2">
            <p className="label">Report pages ({pages.length}/{MAX_REPORT_PAGES})</p>
            <div className="flex flex-wrap gap-2">
              <label className="btn btn-secondary text-sm cursor-pointer">
                <Camera size={16} /> Take photo
                <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={e => { void takePhoto(e.target.files); e.target.value = ''; }} data-testid="ir-report-camera" />
              </label>
              <label className="btn btn-secondary text-sm cursor-pointer">
                <FolderOpen size={16} /> {adding ? 'Adding…' : 'Choose photos or PDF'}
                <input type="file" accept="image/*,application/pdf,.pdf" multiple className="sr-only" onChange={e => { void choosePages(e.target.files); e.target.value = ''; }} data-testid="ir-report-files" />
              </label>
            </div>
            {pages.length > 0 && (
              <div className="flex flex-wrap gap-2" data-testid="ir-report-pages">
                {pages.map((p, i) => (
                  <div key={p.id} className="relative">
                    <img src={p.thumbDataUrl} alt={`Page ${i + 1}`} className="h-24 w-20 object-cover rounded border border-gray-200" />
                    <button type="button" onClick={() => { setPages(ps => ps.filter(x => x.id !== p.id)); }} aria-label={`Remove page ${i + 1}`}
                      className="absolute -top-2 -right-2 rounded-full bg-white border border-gray-300 p-1 text-gray-700"><Trash2 size={12} /></button>
                  </div>
                ))}
              </div>
            )}
            {pages.length > 0 && (
              <AsyncButton type="button" status={reading ? 'working' : 'idle'} workingLabel="Claude is reading…" onClick={readReport} disabled={reading}
                className="btn btn-secondary text-sm !border-indigo-600 !text-indigo-700" data-testid="ir-report-read">
                <Sparkles size={16} /> Read the report with Claude
              </AsyncButton>
            )}
            {readError && <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded p-2" data-testid="ir-report-read-error">{readError}</p>}
            {read && <p className="text-xs text-indigo-900 bg-indigo-50 rounded p-2">Read by Claude: check every line against the report before saving.{readNote ? ` ${readNote}` : ''}</p>}
          </div>

          <label className="block">
            <span className="label">Findings</span>
            <textarea className="input min-h-[140px]" value={findings} onChange={e => setFindings(e.target.value)} placeholder="The body of the report (optional when the pages are attached)" data-testid="ir-report-findings" />
          </label>
          <label className="block">
            <span className="label">Impression / conclusion</span>
            <textarea className="input min-h-[70px]" value={impression} onChange={e => setImpression(e.target.value)} placeholder="e.g. Hepatomegaly with no focal lesion" data-testid="ir-report-impression" />
          </label>
          <label className="block">
            <span className="label">Reported by (optional)</span>
            <input className="input" value={reportedBy} onChange={e => setReportedBy(e.target.value)} placeholder="Radiologist, sonographer or cardiologist" data-testid="ir-report-by" />
          </label>
          {requested && <p className="text-xs text-gray-600">This completes the request for {studyName}.</p>}

          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost">Cancel</button>
            <AsyncButton type="button" status={saving ? 'working' : 'idle'} workingLabel="Saving…" onClick={save} disabled={saving || !!problem}
              className="btn btn-primary" data-testid="ir-report-save">
              {problem ?? 'Save report'}
            </AsyncButton>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export default ImagingReportSheet;
