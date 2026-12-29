/**
 * Entering lab results on the patient page — two ways, chosen each time:
 *
 *   Type results      pick a test (a common panel, or any catalogue test) →
 *                     a form of its components with units and the app's
 *                     reference ranges; the printed range may be typed too
 *   Paste results     results copied as text (a lab's message, email, portal
 *                     or PDF text) → identifiers removed on the device →
 *                     Claude reads them into the same editable tables, one per
 *                     test per date (pasteLab.ts); nothing is saved until the
 *                     clinician confirms. The text is kept on the device until
 *                     saved, so a reload does not lose it.
 *   Scan with Claude  photograph the slips one after another, or choose
 *                     several photos / PDFs from the phone → Claude reads
 *                     each page through the server proxy → pages of the same
 *                     test are joined, different tests become separate
 *                     EDITABLE tables; nothing is saved until the clinician
 *                     confirms. The pages are kept (patientPhotos, kind
 *                     lab_slip) linked to their test's results.
 *
 * Both save into the existing `investigations` store (one InvestigationResult
 * per component), optionally linked to a problem / plan item, or completing a
 * requested investigation. If Claude fails, the reason is shown and the
 * clinician can type the results instead.
 *
 * Offline-first (src/domains/scan-queue): "Read" first saves the pages (as the
 * patient's lab_slip photos) and a scan job on the device, then reads. When
 * the network is too slow or absent the sheet shows "Saved on this device";
 * the job is read in the background and waits, 'ready', until it is reviewed
 * here (earlier scans list, the Results banner, the header tray or the
 * toast's Open) and confirmed, which marks it applied.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { Camera, ClipboardPaste, FolderOpen, Keyboard, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { useAuth } from '../../../contexts/AuthContext';
import { AsyncButton, Sheet, useActionStatus } from '../../../components/motion';
import { INVESTIGATION_CATALOG } from '../../../services/investigationRequestService';
import type { Investigation, Patient } from '../../../types';
import type { ClinicalPlanItem, ClinicalProblem } from '../../clinical/clerking/records';
import { capturePhoto, photoRows, type CapturedPhoto } from '../../photos/photoService';
import { MAX_SLIP_PAGES, groupPages, pagesLabel, trayRoom, type PageRead } from '../multiSlip';
import { filesToSlips } from '../slipFiles';
import { nowLocalInput } from '../../photos/components/PhotoCapture';
import { LAB_PANELS, PANEL_BY_ID, buildResultRows, flagOfResult, panelRows, unitsFor, type EntryRow, type Flag, type Sex } from '../labPanels';
import { readPastedResults, saveResults } from '../resultsService';
import { loadPasteDraft, groupPasted, PASTE_MAX_CHARS, savePasteDraft } from '../pasteLab';
import { SCAN_DRAFT_PARAM, clearTrayDraft, loadTrayDraft, saveTrayDraft } from '../slipTrayDraft';
import { useSearchParams } from 'react-router-dom';
import { aiFailureReason } from '../../../services/aiProxy';
import { patientIdentifiers } from '../../clinical/services/clerkingService';
import { FLAG_LABEL } from './TrendChart';
import { enqueueScan, loadJobPages, markScanJobApplied, runScanJob, watchScanJob } from '../../scan-queue/queue';
import { useFormScanJobs } from '../../scan-queue/hooks';
import { asCaptured } from '../../scan-queue/capture';
import { EarlierScans, SavedOnDevice } from '../../scan-queue/components/ScanParts';
import type { ScanJob } from '../../scan-queue/records';
import type { LabSlipFields } from '../../scan-queue/readers';
import { db } from '../../../database';

type Mode = 'type' | 'scan' | 'paste';
interface Row extends EntryRow {
  id: string;
  units?: string[];
  rangeText?: string;
  hasRange?: boolean;
  options?: string[];
  multiline?: boolean;
  attention?: string;
  free?: boolean;
}

const toRows = (panelId: string): Row[] => panelRows(panelId).map((r, i) => ({ ...r, id: `${panelId}_${i}` }));
const blank = (n: number): Row => ({ id: `free_${Date.now()}_${n}`, name: '', value: '', unit: '', free: true });
const toLocalInput = (iso?: string) => {
  if (!iso) return nowLocalInput();
  const d = new Date(iso);
  d.setHours(9, 0, 0, 0);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
};
/** "12 Dec 2026" for a table's tab when it has no pages (pasted). */
const groupDateLabel = (local: string) => {
  const d = new Date(local);
  return Number.isNaN(d.getTime()) ? 'no date' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};
const messageOf = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);
/** FBC and E/U/Cr get an automatic review on the patient's Results page. */
const REVIEWED_TEST = /\b(fbc|full blood|blood count|e\s*\/?\s*u|electrolyte|urea|creatinine)/i;
const reviewNote = (panelId?: string, testName?: string) =>
  panelId === 'fbc' || panelId === 'eucr' || REVIEWED_TEST.test(testName ?? '') ? ' — review ready on the Results page' : '';

/** One test found on the scanned pages: its own table, date and links. */
interface GroupForm {
  key: string;
  testName: string;
  panelId: string;
  at: string;
  rows: Row[];
  unreadable: string[];
  slipIds: string[];
  pages: number[];
  planItemId: string;
  completePlanItem: boolean;
  requestedId: string;
}

interface Props {
  patient: Patient;
  problems: ClinicalProblem[];
  planItems: ClinicalPlanItem[];
  investigations: Investigation[];
  admissionId?: string;
  initialMode: Mode;
  /** Open this scan job for review (from the banner, the tray or the toast). */
  initialJobId?: string;
  onClose: () => void;
}

const CATALOG_ITEMS = INVESTIGATION_CATALOG.flatMap(c => c.groups.flatMap(g => g.items.map(i => ({ ...i, group: g.group }))));

export const ResultsEntrySheet: React.FC<Props> = ({ patient, problems, planItems, investigations, admissionId, initialMode, initialJobId, onClose }) => {
  const { user } = useAuth();
  const fx = useActionStatus();
  const sex: Sex = patient.gender === 'male' || patient.gender === 'female' ? patient.gender : 'unspecified';
  const [mode, setMode] = useState<Mode>(initialMode);
  const [panelId, setPanelId] = useState<string>(initialMode === 'type' ? 'fbc' : '');
  const [catalogCode, setCatalogCode] = useState('');
  const [testName, setTestName] = useState(initialMode === 'type' ? PANEL_BY_ID.fbc.label : '');
  const [rows, setRows] = useState<Row[]>(initialMode === 'type' ? toRows('fbc') : []);
  const [at, setAt] = useState(nowLocalInput);
  const [problemId, setProblemId] = useState('');
  const [planItemId, setPlanItemId] = useState('');
  const [completePlanItem, setCompletePlanItem] = useState(true);
  const [requestedId, setRequestedId] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Scan: the pages in the tray, and the tests Claude found on them.
  const [slips, setSlips] = useState<CapturedPhoto[]>([]);
  const [adding, setAdding] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [readProgress, setReadProgress] = useState<{ done: number; total: number } | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanned, setScanned] = useState(false);
  const [unreadable, setUnreadable] = useState<string[]>([]);
  const [groups, setGroups] = useState<GroupForm[]>([]);
  const [active, setActive] = useState(0);
  const [pageNotes, setPageNotes] = useState<string[]>([]);
  // The scan job on screen (being read, or opened for review), and a read
  // that had to wait for the network.
  const [jobId, setJobId] = useState<string | null>(null);
  const [deferred, setDeferred] = useState<{ reason: string | null; failed: boolean } | null>(null);
  const earlier = useFormScanJobs('lab_slip', { patientId: patient.id });
  // Paste: the text (kept on this device until saved) and its read.
  const pasteStore = typeof localStorage === 'undefined' ? null : localStorage;
  const [pasteText, setPasteText] = useState(() => loadPasteDraft(pasteStore, patient.id));
  const [pasting, setPasting] = useState(false);
  useEffect(() => { savePasteDraft(pasteStore, patient.id, pasteText); }, [pasteStore, patient.id, pasteText]);
  const readMode = mode === 'scan' || mode === 'paste';
  // Pages photographed but not yet read are kept on the device (slipTrayDraft.ts).
  const [restoredPages, setRestoredPages] = useState(0);
  const trayLoaded = useRef(false);
  const mounted = useRef(true);
  // While a read runs the sheet watches its job (no toast); closing the sheet
  // stops watching, so the toast announces the result instead.
  const unwatch = useRef<() => void>(() => {});
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; unwatch.current(); }; }, []);
  useEffect(() => {
    if (initialJobId) { trayLoaded.current = true; return; }
    let live = true;
    void loadTrayDraft(patient.id).then(kept => {
      if (live && kept.length) { setSlips(ss => (ss.length ? ss : kept)); setRestoredPages(kept.length); }
    }).finally(() => { trayLoaded.current = true; });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id]);
  const [, setParams] = useSearchParams();
  useEffect(() => {
    if (!trayLoaded.current) return;
    // Read (a scan job holds the pages now) or emptied: nothing to keep.
    if (jobId || !slips.length) void clearTrayDraft(patient.id);
    else void saveTrayDraft(patient.id, slips);
    // ?scanDraft=<patient> while pages wait: a reload reopens this sheet with them (16 Dec 2026).
    const want = jobId || !slips.length ? null : patient.id;
    setParams(prev => {
      if ((prev.get(SCAN_DRAFT_PARAM) ?? null) === want) return prev;
      const next = new URLSearchParams(prev);
      if (want) next.set(SCAN_DRAFT_PARAM, want); else next.delete(SCAN_DRAFT_PARAM);
      return next;
    }, { replace: true });
  }, [slips, jobId, patient.id, setParams]);

  const offered = problems.filter(p => p.status !== 'withdrawn' && p.status !== 'ruled_out');
  const openItems = planItems.filter(i => i.kind === 'investigation' && (i.status === 'pending' || i.status === 'in_progress') && (!problemId || !i.problemId || i.problemId === problemId));
  const requested = investigations.filter(i => !['completed', 'cancelled'].includes(i.status));

  const choosePanel = (id: string) => {
    setPanelId(id);
    setCatalogCode('');
    if (id === 'other') { setTestName(''); setRows([blank(0), blank(1), blank(2)]); }
    else { setTestName(PANEL_BY_ID[id]?.label ?? ''); setRows(toRows(id)); }
  };
  const chooseCatalog = (code: string) => {
    setCatalogCode(code);
    const item = CATALOG_ITEMS.find(i => i.code === code);
    const panel = LAB_PANELS.find(p => p.catalogCodes.includes(code));
    if (panel) { setPanelId(panel.id); setRows(toRows(panel.id)); setTestName(item?.name ?? panel.label); }
    else { setTestName(item?.name ?? ''); if (!rows.some(r => r.free)) setRows([blank(0), blank(1), blank(2)]); }
  };
  const setRow = (id: string, patch: Partial<Row>) => setRows(rs => rs.map(r => (r.id === id ? { ...r, ...patch, attention: patch.value !== undefined ? undefined : r.attention } : r)));

  const atDate = useMemo(() => new Date(at), [at]);
  // Live preview: what each row would save as, and its flag.
  const preview = useMemo(() => new Map(rows.map(r => [r.id, buildResultRows([r], { sex, at: Number.isNaN(atDate.getTime()) ? new Date() : atDate })])), [rows, sex, atDate]);

  // Any change to the pages means they have to be read again.
  const resetRead = () => { setScanned(false); setScanError(null); setRows([]); setGroups([]); setActive(0); setPageNotes([]); setUnreadable([]); setJobId(null); setDeferred(null); };

  /** A photo from the camera: added to the tray, so several can be taken before reading. */
  const takePhoto = async (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (slips.length >= MAX_SLIP_PAGES) { toast.error(`Up to ${MAX_SLIP_PAGES} pages at a time`); return; }
    try {
      const c = await capturePhoto(f);
      setSlips(ss => [...ss, c]);
      resetRead();
    } catch (e) { toast.error(messageOf(e, 'The photo could not be read')); }
  };

  /** Photos and PDFs chosen from the phone: every photo, every PDF page. */
  const choosePages = async (files: FileList | null) => {
    const list = files ? Array.from(files) : [];
    if (!list.length) return;
    const { take } = trayRoom(slips.length, 1);
    if (!take) { toast.error(`Up to ${MAX_SLIP_PAGES} pages at a time`); return; }
    setAdding(true);
    try {
      const out = await filesToSlips(list, MAX_SLIP_PAGES - slips.length);
      if (out.slips.length) { setSlips(ss => [...ss, ...out.slips]); resetRead(); }
      if (out.skipped.length) toast.error(`Not added: ${out.skipped.join('; ')}`);
      if (out.truncated) toast(`Only the first ${MAX_SLIP_PAGES} pages are read at a time`);
    } finally {
      setAdding(false);
    }
  };

  const removeSlip = (id: string) => { setSlips(ss => ss.filter(x => x.id !== id)); resetRead(); };

  const formOf = (g: ReturnType<typeof groupPages>['groups'][number]): GroupForm => ({
    key: g.key,
    testName: g.testName || (g.panelId ? PANEL_BY_ID[g.panelId]?.label : '') || '',
    panelId: g.panelId,
    at: g.sampleDate ? toLocalInput(g.sampleDate) : nowLocalInput(),
    rows: g.rows.map(r => ({ ...r, units: r.key ? unitsFor(r.key) : undefined, free: true })),
    unreadable: g.unreadable,
    slipIds: g.slipIds,
    pages: g.pages,
    planItemId: '', completePlanItem: true, requestedId: '',
  });
  const loadGroup = (g: GroupForm) => {
    setTestName(g.testName); setPanelId(g.panelId); setAt(g.at); setRows(g.rows); setUnreadable(g.unreadable);
    setPlanItemId(g.planItemId); setCompletePlanItem(g.completePlanItem); setRequestedId(g.requestedId);
  };
  /** The test on screen, with what has been edited. */
  const current = (): GroupForm => ({ ...groups[active], testName, panelId, at, rows, unreadable, planItemId, completePlanItem, requestedId });
  const allGroups = (): GroupForm[] => groups.map((g, i) => (i === active ? current() : g));
  const showGroup = (list: GroupForm[], i: number) => { setGroups(list); setActive(i); loadGroup(list[i]); };
  const switchGroup = (i: number) => { if (i !== active) showGroup(allGroups(), i); };
  const dropGroup = (i: number) => {
    const list = allGroups().filter((_, j) => j !== i);
    if (!list.length) { resetRead(); return; }
    showGroup(list, Math.min(i, list.length - 1));
  };

  /**
   * Save the pages and a scan job on the device, then read them. A read that
   * cannot happen now (offline, too slow, Claude busy) leaves the scan saved
   * and shows "Saved on this device"; if the sheet is closed while reading,
   * the toast says when it is ready.
   */
  const readSlips = async () => {
    if (!slips.length) return;
    if (!user) { toast.error('Sign in to scan'); return; }
    setScanning(true); setScanError(null); setPageNotes([]); setDeferred(null);
    try {
      const job = await enqueueScan({
        target: 'lab_slip', label: slips.length > 1 ? `Lab slip, ${slips.length} pages` : 'Lab slip', documentType: 'lab_slip',
        patient, returnPath: `/patients/${encodeURIComponent(patient.id)}?tab=results&scanJob=:jobId`, pages: slips, user,
        photoKind: 'lab_slip', caption: `Lab slip${slips.length > 1 ? ` (${slips.length} pages)` : ''}, scanned for reading`,
      });
      if (!mounted.current) return;
      setJobId(job.id);
      unwatch.current = watchScanJob(job.id);
      const after = await runScanJob(job.id);
      unwatch.current();
      if (!mounted.current) return; // closed while reading: the toast announces it
      if (after?.status === 'ready') { showReads(((after.fields ?? {}) as LabSlipFields).reads ?? []); return; }
      setDeferred({ reason: after?.lastError ?? null, failed: after?.status === 'failed' });
    } catch (e) {
      setScanError(messageOf(e, 'The scan could not be saved'));
    } finally {
      if (mounted.current) { unwatch.current(); setReadProgress(null); setScanning(false); }
    }
  };

  /** The pasted text → Claude → one editable table per test per date. */
  const readPasted = async () => {
    const text = pasteText.trim();
    if (!text) return;
    setScanError(null); setPageNotes([]); setUnreadable([]); setScanned(false); setGroups([]); setRows([]);
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setScanError('You are offline. The pasted text is kept on this device: read it when the network returns, or type the results.');
      return;
    }
    setPasting(true);
    try {
      const { scans, notes } = await readPastedResults(text, patientIdentifiers(patient));
      if (!mounted.current) return;
      const found = groupPasted(scans);
      if (!found.length) {
        setScanError(notes.length ? `Claude found no results: ${notes.join('; ')}` : 'Claude found no results in the pasted text. Check that it holds the results, or type them.');
        return;
      }
      setPageNotes(notes);
      showGroup(found.map(formOf), 0);
      setScanned(true);
    } catch (e) {
      if (mounted.current) setScanError(`${aiFailureReason(e)} The pasted text is kept here.`);
    } finally {
      if (mounted.current) setPasting(false);
    }
  };

  const pasteFromClipboard = async () => {
    try {
      const t = await navigator.clipboard.readText();
      if (t.trim()) { setPasteText(t.slice(0, PASTE_MAX_CHARS)); resetRead(); }
      else toast.error('The clipboard is empty');
    } catch {
      toast.error('The app may not read the clipboard here: long-press the box and choose Paste');
    }
  };

  /** Open an earlier scan that has been read: its pages back in the tray, its tables to check. */
  const reviewJob = async (job: ScanJob) => {
    const pages = await loadJobPages(job);
    if (!mounted.current) return;
    if (!pages.length) { toast.error('The scanned pages are not on this device yet. Try again after the next sync.'); return; }
    setMode('scan');
    setSlips(pages.map(asCaptured));
    setDeferred(null); setScanError(null);
    setJobId(job.id);
    showReads(((job.fields ?? {}) as LabSlipFields).reads ?? []);
  };

  useEffect(() => {
    if (!initialJobId) return;
    void db.scanJobs.get(initialJobId).then(j => { if (j && j.status === 'ready' && j.patientId === patient.id) void reviewJob(j); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialJobId]);

  /** The pages' reads → one editable table per test found (several tests: tabs). */
  const showReads = (reads: PageRead[]) => {
    const { groups: found, notes } = groupPages(reads);
    if (!found.length) {
      setScanned(false); setRows([]); setGroups([]);
      const only = reads.length === 1 ? reads[0] : undefined;
      setScanError(only?.error
        ?? (only ? 'Claude found no results on this photo. Retake it closer and in good light, or type the results.'
          : 'Claude found no results on these pages. Retake them closer and in good light, or type the results.'));
      if (!only) setPageNotes(notes);
      return;
    }
    setPageNotes(notes);
    const forms = found.map(formOf);
    showGroup(forms, 0);
    setScanned(true);
  };

  /** Every test found on the pages, each with its own pages, saved together. */
  const saveScanned = async (close: () => void) => {
    if (!user) { toast.error('Sign in to save results'); return; }
    const list = allGroups();
    const ready: { g: GroupForm; d: Date; results: ReturnType<typeof buildResultRows>['results'] }[] = [];
    for (let i = 0; i < list.length; i++) {
      const g = list[i];
      const where = list.length > 1 ? ` (${g.testName.trim() || pagesLabel(g.pages)})` : '';
      const fail = (msg: string) => { showGroup(list, i); setError(msg + where); fx.error(); };
      if (!g.testName.trim()) { fail('Name the test'); return; }
      const d = new Date(g.at);
      if (Number.isNaN(d.getTime()) || d.getTime() > Date.now() + 5 * 60_000) { fail('Give the date the sample was taken (not in the future)'); return; }
      const built = buildResultRows(g.rows, { sex, at: d });
      if (built.problems.length) { fail(built.problems.map(p => `${p.name}: ${p.problem}`).join(' · ')); return; }
      if (!built.results.length) { fail('Enter at least one result'); return; }
      ready.push({ g, d, results: built.results });
    }
    const req = list.map(g => g.requestedId).filter(Boolean);
    if (new Set(req).size !== req.length) { setError('Two tests are set to complete the same requested investigation'); fx.error(); return; }
    fx.start();
    let saved = 0;
    let count = 0;
    try {
      for (const { g, d, results } of ready) {
        const pages = slips.filter(x => g.slipIds.includes(x.id));
        const slipRows = pages.length
          ? photoRows(pages, { patientId: patient.id, hospitalId: patient.hospitalId || patient.registeredHospitalId, kind: 'lab_slip', takenAt: d.toISOString(), consentForPhotography: false, caption: `Lab slip: ${g.testName.trim()}${pages.length > 1 ? ` (${pages.length} pages)` : ''}`, problemId: problemId || undefined }, user)
          : [];
        await saveResults({
          patient, testName: g.testName.trim(), panelId: g.panelId && g.panelId !== 'other' ? g.panelId : undefined,
          results, at: d, mode: mode === 'paste' ? 'paste' : 'scan',
          problemId: problemId || undefined, planItemId: g.planItemId || undefined, completePlanItem: !!g.planItemId && g.completePlanItem,
          investigationId: g.requestedId || undefined, slips: slipRows, admissionId,
        }, user);
        saved++;
        count += results.length;
      }
      if (jobId) await markScanJobApplied(jobId, user);
      if (mode === 'paste') { savePasteDraft(pasteStore, patient.id, ''); setPasteText(''); }
      fx.done();
      const reviewed = ready.map(r => reviewNote(r.g.panelId, r.g.testName)).find(Boolean) ?? '';
      toast.success((ready.length > 1
        ? `${count} results from ${ready.length} tests saved`
        : `${count} result${count === 1 ? '' : 's'} saved`) + reviewed);
      close();
    } catch (e) {
      // Keep only what was not saved, so trying again does not save twice.
      const rest = list.slice(saved);
      if (rest.length) showGroup(rest, 0);
      setError(`${saved ? `${saved} test${saved === 1 ? '' : 's'} saved. ` : ''}${messageOf(e, 'Could not save')}`);
      fx.error();
    }
  };

  const save = async (close: () => void) => {
    if (readMode) { await saveScanned(close); return; }
    if (!user) { toast.error('Sign in to save results'); return; }
    if (!testName.trim()) { setError('Name the test'); fx.error(); return; }
    if (Number.isNaN(atDate.getTime()) || atDate.getTime() > Date.now() + 5 * 60_000) { setError('Give the date the sample was taken (not in the future)'); fx.error(); return; }
    const built = buildResultRows(rows, { sex, at: atDate });
    if (built.problems.length) { setError(built.problems.map(p => `${p.name}: ${p.problem}`).join(' · ')); fx.error(); return; }
    if (!built.results.length) { setError('Enter at least one result'); fx.error(); return; }
    fx.start();
    try {
      await saveResults({
        patient, testName: testName.trim(), panelId: panelId && panelId !== 'other' ? panelId : undefined, catalogCode: catalogCode || undefined,
        results: built.results, at: atDate, mode: 'typed',
        problemId: problemId || undefined, planItemId: planItemId || undefined, completePlanItem: !!planItemId && completePlanItem,
        investigationId: requestedId || undefined, admissionId,
      }, user);
      fx.done();
      toast.success(`${built.results.length} result${built.results.length === 1 ? '' : 's'} saved${reviewNote(panelId, testName)}`);
      close();
    } catch (e) {
      setError(messageOf(e, 'Could not save'));
      fx.error();
    }
  };

  const field = 'w-full rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm';
  const cell = 'w-full rounded border border-gray-300 px-1.5 py-1 text-sm';
  const flagChip = (f?: Flag) => f && f !== 'normal'
    ? <span className={`text-[10px] font-semibold uppercase ${f.startsWith('critical') ? 'text-red-700' : 'text-amber-700'}`}>{FLAG_LABEL[f]}</span>
    : f === 'normal' ? <span className="text-[10px] text-gray-500">normal</span> : null;

  const showForm = mode === 'type' || scanned;

  return (
    <Sheet onClose={onClose} label="Enter results" size="3xl" closeOnBackdrop={false}>
      {close => (
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-gray-900">Enter results</h3>
            <div role="tablist" aria-label="How to enter the results" className="inline-flex rounded-lg border overflow-hidden text-sm">
              <button type="button" role="tab" aria-selected={mode === 'type'} onClick={() => { setMode('type'); if (!rows.length) choosePanel('fbc'); }}
                className={`px-3 py-1.5 inline-flex items-center gap-1 ${mode === 'type' ? 'bg-sky-700 text-white' : 'bg-white text-gray-700'}`}><Keyboard size={14} /> Type results</button>
              <button type="button" role="tab" aria-selected={mode === 'scan'} onClick={() => { setMode('scan'); resetRead(); }}
                className={`px-3 py-1.5 inline-flex items-center gap-1 ${mode === 'scan' ? 'bg-sky-700 text-white' : 'bg-white text-gray-700'}`}><Sparkles size={14} /> Scan with Claude</button>
              <button type="button" role="tab" aria-selected={mode === 'paste'} onClick={() => { setMode('paste'); resetRead(); }}
                className={`px-3 py-1.5 inline-flex items-center gap-1 ${mode === 'paste' ? 'bg-sky-700 text-white' : 'bg-white text-gray-700'}`}><ClipboardPaste size={14} /> Paste results</button>
            </div>
          </div>

          {mode === 'type' && (
            <div className="grid sm:grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-gray-600">Test
                <select className={field} value={panelId} onChange={e => choosePanel(e.target.value)}>
                  {LAB_PANELS.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                  <option value="other">Other test from the catalogue…</option>
                </select>
              </label>
              {panelId === 'other' && (
                <label className="block text-xs font-medium text-gray-600">Catalogue test
                  <select className={field} value={catalogCode} onChange={e => chooseCatalog(e.target.value)}>
                    <option value="">Choose…</option>
                    {CATALOG_ITEMS.map(i => <option key={i.code} value={i.code}>{i.name}</option>)}
                  </select>
                </label>
              )}
            </div>
          )}

          {mode === 'scan' && (
            <div className="rounded-lg border border-dashed border-gray-300 p-3 space-y-2">
              <EarlierScans jobs={earlier} exceptId={jobId} onReview={j => void reviewJob(j)} />
              {restoredPages > 0 && slips.length > 0 && !jobId && (
                <p className="rounded bg-sky-50 border border-sky-200 p-2 text-xs text-sky-900" data-testid="tray-restored">
                  {restoredPages === 1 ? 'The page you photographed earlier was kept' : `The ${restoredPages} pages you photographed earlier were kept`} on this device. Add more, or read them with Claude.
                </p>
              )}
              <p className="text-xs text-gray-600">Add every page: photograph the slips one after another, or choose several photos or PDFs from the phone. Photograph each page whole, flat and in good light. The pages are saved on this device first; Claude reads the results only (no patient details are sent with the pages), and no result is saved until you confirm the tables.</p>
              {slips.length > 0 && (
                <ol className="flex flex-wrap gap-3 pt-1" aria-label="Pages to read">
                  {slips.map((p, i) => (
                    <li key={p.id} className="relative">
                      <img src={p.thumbDataUrl} alt={`Page ${i + 1}`} className="h-24 w-[4.5rem] sm:h-28 sm:w-20 rounded border object-cover bg-white" />
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1 text-[10px] font-medium text-white">{i + 1}</span>
                      <button type="button" aria-label={`Remove page ${i + 1}`} disabled={scanning} onClick={() => removeSlip(p.id)}
                        className="absolute -top-2 -right-2 flex h-7 w-7 items-center justify-center rounded-full border bg-white text-gray-600 shadow disabled:opacity-50">
                        <X size={14} />
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <label className={`btn btn-secondary text-sm cursor-pointer inline-flex items-center justify-center gap-1 ${scanning || slips.length >= MAX_SLIP_PAGES ? 'pointer-events-none opacity-50' : ''}`}>
                  <Camera size={16} /> {slips.length ? 'Take another photo' : 'Take photo'}
                  <input type="file" accept="image/*" capture="environment" className="hidden" data-testid="slip-camera"
                    onChange={e => { void takePhoto(e.target.files); e.target.value = ''; }} />
                </label>
                <label className={`btn btn-secondary text-sm cursor-pointer inline-flex items-center justify-center gap-1 ${scanning || adding || slips.length >= MAX_SLIP_PAGES ? 'pointer-events-none opacity-50' : ''}`}>
                  <FolderOpen size={16} /> {adding ? 'Adding…' : 'Choose files'}
                  <input type="file" accept="image/*,application/pdf,.pdf" multiple className="hidden" data-testid="slip-files"
                    onChange={e => { void choosePages(e.target.files); e.target.value = ''; }} />
                </label>
                <AsyncButton type="button" status={scanning ? 'working' : 'idle'}
                  workingLabel={readProgress && readProgress.total > 1 ? `Reading page ${readProgress.done + 1} of ${readProgress.total}…` : 'Claude is reading…'}
                  disabled={!slips.length || scanning || adding || !!deferred} onClick={readSlips}
                  className="col-span-2 px-3 py-2 text-sm rounded-lg bg-indigo-700 text-white disabled:opacity-50">
                  {slips.length > 1 ? `Read ${slips.length} pages with Claude` : 'Read with Claude'}
                </AsyncButton>
              </div>
              {slips.length > 0 && <p className="text-[11px] text-gray-500">{slips.length} of up to {MAX_SLIP_PAGES} pages</p>}
              {deferred && (
                <SavedOnDevice reason={deferred.reason} failed={deferred.failed} onClose={close}
                  extra={<button type="button" className="px-3 py-1.5 rounded-lg border text-sm" onClick={() => { setDeferred(null); setMode('type'); choosePanel('fbc'); }}>Type the results instead</button>} />
              )}
              {scanError && (
                <div className="rounded bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900 space-y-1">
                  <p>{scanError}</p>
                  <button type="button" className="underline" onClick={() => { setMode('type'); choosePanel(panelId && panelId !== 'other' && PANEL_BY_ID[panelId] ? panelId : 'fbc'); }}>Type the results instead</button>
                </div>
              )}
              {pageNotes.length > 0 && <p className="text-xs text-amber-800">{pageNotes.join(' · ')}</p>}
              {unreadable.length > 0 && <p className="text-xs text-amber-800">Could not read: {unreadable.join('; ')}</p>}
            </div>
          )}

          {mode === 'paste' && (
            <div className="rounded-lg border border-dashed border-gray-300 p-3 space-y-2">
              <p className="text-xs text-gray-600">Paste the results as text: from the lab's WhatsApp message, an email, a portal page or a PDF. Several tests and several dates are fine; each date is saved as its own result, so the trends get every point. The patient's name, hospital number and phone are removed on this device before Claude reads it, and no result is saved until you confirm the tables.</p>
              <textarea aria-label="Pasted results" data-testid="paste-text" rows={8} maxLength={PASTE_MAX_CHARS} value={pasteText}
                onChange={e => { setPasteText(e.target.value); if (scanned) resetRead(); }}
                placeholder={'e.g.\nFBC 12/12/2026\nHb 10.2 g/dL (12-16)\nWBC 14.5 x10^9/L H\nPlatelets 320'}
                className="w-full rounded-lg border border-gray-300 px-2.5 py-2 text-sm font-mono" />
              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <button type="button" onClick={() => void pasteFromClipboard()} disabled={pasting} className="btn btn-secondary text-sm inline-flex items-center justify-center gap-1 disabled:opacity-50">
                  <ClipboardPaste size={16} /> Paste from clipboard
                </button>
                {pasteText && (
                  <button type="button" onClick={() => { setPasteText(''); resetRead(); }} disabled={pasting} className="btn btn-secondary text-sm disabled:opacity-50">Clear</button>
                )}
                <AsyncButton type="button" status={pasting ? 'working' : 'idle'} workingLabel="Claude is reading…"
                  disabled={!pasteText.trim() || pasting} onClick={readPasted}
                  className="col-span-2 px-3 py-2 text-sm rounded-lg bg-indigo-700 text-white disabled:opacity-50">Read with Claude</AsyncButton>
              </div>
              <p className="text-[11px] text-gray-500">{pasteText.length.toLocaleString()} of {PASTE_MAX_CHARS.toLocaleString()} characters · kept on this device until saved</p>
              {scanError && (
                <div className="rounded bg-amber-50 border border-amber-200 p-2 text-xs text-amber-900 space-y-1">
                  <p>{scanError}</p>
                  <button type="button" className="underline" onClick={() => { setMode('type'); choosePanel('fbc'); }}>Type the results instead</button>
                </div>
              )}
              {pageNotes.length > 0 && <p className="text-xs text-amber-800">Claude's notes: {pageNotes.join(' · ')}</p>}
            </div>
          )}

          {readMode && scanned && groups.length > 1 && (
            <div className="space-y-2">
              <p className="text-xs text-gray-600">{mode === 'paste'
                ? `Claude found ${groups.length} tables (a test on a date each). Check each one; they are saved together.`
                : `Claude found ${groups.length} tests. Check each one; they are saved together, each with its own pages.`}</p>
              <div role="tablist" aria-label="Tests found" className="flex flex-wrap gap-2">
                {groups.map((g, i) => (
                  <button key={g.key} type="button" role="tab" aria-selected={i === active} onClick={() => switchGroup(i)}
                    className={`rounded-full border px-3 py-1.5 text-xs ${i === active ? 'border-sky-700 bg-sky-700 text-white' : 'border-gray-300 bg-white text-gray-700'}`}>
                    {(i === active ? testName : g.testName) || 'Unnamed test'} · {g.pages.length ? pagesLabel(g.pages) : groupDateLabel(i === active ? at : g.at)}
                  </button>
                ))}
              </div>
              <button type="button" onClick={() => dropGroup(active)} className="text-xs text-red-700 underline">Don't save this test</button>
            </div>
          )}

          {showForm && (<>
            <div className="grid sm:grid-cols-2 gap-2">
              <label className="block text-xs font-medium text-gray-600">Test name on the record
                <input className={field} value={testName} onChange={e => setTestName(e.target.value)} />
              </label>
              <label className="block text-xs font-medium text-gray-600">Sample taken
                <input type="datetime-local" className={field} value={at} max={nowLocalInput()} onChange={e => setAt(e.target.value)} />
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-[11px] text-gray-500 text-left">
                  <tr><th className="py-1 pr-2 font-medium">Component</th><th className="py-1 pr-2 font-medium">Value</th><th className="py-1 pr-2 font-medium">Unit</th><th className="py-1 pr-2 font-medium">Reference range</th><th className="py-1 font-medium">Flag</th><th /></tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {rows.map(r => {
                    const p = preview.get(r.id);
                    const res = p?.results[0];
                    const prob = p?.problems[0]?.problem;
                    return (
                      <tr key={r.id} className={r.attention || prob ? 'bg-amber-50' : ''}>
                        <td className="py-1 pr-2 align-top min-w-[8rem]">
                          {r.free ? <input aria-label="Component name" className={cell} value={r.name} onChange={e => setRow(r.id, { name: e.target.value, key: undefined })} /> : <span className="text-gray-800">{r.name}</span>}
                          {r.attention && <span className="block text-[10px] text-amber-800">{r.attention}</span>}
                          {prob && <span className="block text-[10px] text-red-700">{prob}</span>}
                        </td>
                        <td className="py-1 pr-2 align-top min-w-[6rem]">
                          {r.options ? (
                            <select aria-label={`${r.name} value`} className={cell} value={r.value} onChange={e => setRow(r.id, { value: e.target.value })}>
                              <option value="" />
                              {r.options.map(o => <option key={o} value={o}>{o}</option>)}
                            </select>
                          ) : r.multiline ? (
                            <textarea aria-label={`${r.name} value`} rows={2} className={cell} value={r.value} onChange={e => setRow(r.id, { value: e.target.value })} />
                          ) : (
                            <input aria-label={`${r.name} value`} className={cell} inputMode={r.key && !r.free ? 'decimal' : undefined} value={r.value} onChange={e => setRow(r.id, { value: e.target.value })} />
                          )}
                        </td>
                        <td className="py-1 pr-2 align-top min-w-[5rem]">
                          {r.units && r.units.length > 1 && !r.free ? (
                            <select aria-label={`${r.name} unit`} className={cell} value={r.unit} onChange={e => setRow(r.id, { unit: e.target.value })}>
                              {r.units.map(u => <option key={u} value={u}>{u || '—'}</option>)}
                            </select>
                          ) : r.options || r.multiline ? <span className="text-gray-400">—</span> : (
                            <input aria-label={`${r.name} unit`} className={cell} value={r.unit ?? ''} onChange={e => setRow(r.id, { unit: e.target.value })} />
                          )}
                        </td>
                        <td className="py-1 pr-2 align-top min-w-[7rem]">
                          {r.options || r.multiline ? <span className="text-gray-400">—</span> : (<>
                            <input aria-label={`${r.name} printed range`} className={cell} value={r.referenceRange ?? ''} placeholder={r.rangeText ? `app: ${r.rangeText}` : 'printed range'} onChange={e => setRow(r.id, { referenceRange: e.target.value })} />
                            {!r.free && r.hasRange === false && <span className="block text-[10px] text-amber-700">No app range: type the printed one</span>}
                          </>)}
                        </td>
                        <td className="py-1 pr-2 align-top whitespace-nowrap">{res ? flagChip(flagOfResult(res)) : null}</td>
                        <td className="py-1 align-top">
                          {r.free && <button type="button" aria-label="Remove row" onClick={() => setRows(rs => rs.filter(x => x.id !== r.id))} className="p-1 text-gray-400 hover:text-red-600"><Trash2 size={14} /></button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {(panelId === 'other' || readMode) && (
                <button type="button" onClick={() => setRows(rs => [...rs, blank(rs.length)])} className="mt-1 text-xs text-sky-700 inline-flex items-center gap-1"><Plus size={12} /> Add a row</button>
              )}
            </div>

            <div className="grid sm:grid-cols-2 gap-2">
              {offered.length > 0 && (
                <label className="block text-xs font-medium text-gray-600">For problem (optional)
                  <select className={field} value={problemId} onChange={e => setProblemId(e.target.value)}>
                    <option value="">Not linked</option>
                    {offered.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
                  </select>
                </label>
              )}
              {openItems.length > 0 && (
                <label className="block text-xs font-medium text-gray-600">Answers plan item (optional)
                  <select className={field} value={planItemId} onChange={e => { setPlanItemId(e.target.value); const it = openItems.find(i => i.id === e.target.value); if (it?.problemId && !problemId) setProblemId(it.problemId); }}>
                    <option value="">—</option>
                    {openItems.map(i => <option key={i.id} value={i.id}>{i.text}</option>)}
                  </select>
                  {planItemId && <span className="mt-1 flex items-center gap-1 font-normal"><input type="checkbox" checked={completePlanItem} onChange={e => setCompletePlanItem(e.target.checked)} /> Mark the plan item done</span>}
                </label>
              )}
              {requested.length > 0 && (
                <label className="block text-xs font-medium text-gray-600">Completes a requested investigation (optional)
                  <select className={field} value={requestedId} onChange={e => setRequestedId(e.target.value)}>
                    <option value="">No — save as a new result</option>
                    {requested.map(i => <option key={i.id} value={i.id}>{i.typeName || i.name || String(i.type)} · requested {new Date(i.requestedAt).toLocaleDateString()}</option>)}
                  </select>
                </label>
              )}
            </div>
          </>)}

          {error && <p className="text-xs text-red-700">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={close} className="px-3 py-2 text-sm rounded-lg border">Cancel</button>
            {showForm && (
              <AsyncButton type="button" status={fx.status} workingLabel="Saving…" doneLabel="Saved" onClick={() => save(close)}
                className="px-4 py-2 text-sm rounded-lg bg-sky-700 text-white">{readMode ? 'Confirm and save' : 'Save results'}</AsyncButton>
            )}
          </div>
        </div>
      )}
    </Sheet>
  );
};

export default ResultsEntrySheet;
